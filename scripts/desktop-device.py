"""One supervised desktop session. Only JSON requests and responses use stdio."""
import base64
import io
import json
import os
import sys
import time
import uuid


def point(action, size, prefix=""):
    x, y = ("toX", "toY") if prefix else ("x", "y")
    return round(action[x] * (size[0] - 1) / 1000), round(action[y] * (size[1] - 1) / 1000)


class Local:
    def __init__(self):
        import pyautogui
        self.gui = pyautogui
        self.size = self.gui.size()

    def capture(self):
        image = self.gui.screenshot().convert("RGB")
        image.thumbnail((1440, 1440))
        data = io.BytesIO()
        image.save(data, format="JPEG", quality=85)
        return data.getvalue()

    def act(self, action):
        gui = self.gui
        kind = action["kind"]
        if gui.size() != self.size:
            raise RuntimeError("Display changed. Restart the task.")
        if kind == "key":
            aliases = {"super": "win" if sys.platform == "win32" else "command", "cmd": "command"}
            gui.hotkey(*(aliases.get(k, k) for k in action["key"].split("+")))
        elif kind == "type":
            if not action["text"].isascii():
                raise ValueError("This keyboard backend supports ASCII only.")
            for char in action["text"]:
                if char.isupper():
                    gui.hotkey("shift", char.lower(), _pause=False)
                else:
                    gui.write(char, _pause=False)
        else:
            gui.moveTo(*point(action, self.size))
            if kind == "drag":
                gui.dragTo(*point(action, self.size, "to"), duration=0.4)
            elif kind == "scroll":
                gui.scroll(-action["steps"])
            elif kind != "move":
                gui.click(clicks=2 if kind == "double_click" else 1,
                          button="right" if kind == "right_click" else "left", interval=0.08)


class Portal:
    bus = "org.freedesktop.portal.Desktop"
    root = "/org/freedesktop/portal/desktop"
    remote = "org.freedesktop.portal.RemoteDesktop"
    cast = "org.freedesktop.portal.ScreenCast"

    def __init__(self):
        import gi
        gi.require_version("Gst", "1.0")
        gi.require_version("GstVideo", "1.0")
        from gi.repository import Gio, GLib, Gst, GstVideo
        self.Gst, self.GstVideo = Gst, GstVideo
        self.GLib, self.Gio = GLib, Gio
        Gst.init(None)
        self.conn = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        variant = GLib.Variant
        session = self.request(self.remote, "CreateSession", "", (), {
            "session_handle_token": variant("s", "echo" + uuid.uuid4().hex)
        })["session_handle"]
        self.session = session
        self.request(self.remote, "SelectDevices", "o", (session,), {"types": variant("u", 3)})
        self.request(self.cast, "SelectSources", "o", (session,), {
            "types": variant("u", 1), "multiple": variant("b", False)
        })
        result = self.request(self.remote, "Start", "os", (session, ""))
        if result.get("devices", 0) & 3 != 3 or len(result.get("streams", [])) != 1:
            raise RuntimeError("Share one monitor and allow both pointer and keyboard access.")
        self.stream, properties = result["streams"][0]
        self.size = properties.get("logical_size") or properties.get("size")
        if not self.size or min(self.size) <= 0:
            raise RuntimeError("The portal did not supply display coordinates.")
        reply, fds = self.conn.call_with_unix_fd_list_sync(
            self.bus, self.root, self.cast, "OpenPipeWireRemote",
            variant("(oa{sv})", (session, {})), None, 0, 5000, None, None)
        fd = fds.get(reply.unpack()[0])
        # Keep the most recent frame even when a static desktop stops producing
        # updates. Encode only on request, never retain a recording.
        self.pipeline = Gst.parse_launch(
            f"pipewiresrc fd={fd} path={self.stream} ! video/x-raw ! fakesink name=screen sync=false")
        self.sink = self.pipeline.get_by_name("screen")
        self.pipeline.set_state(Gst.State.PLAYING)
        self.pipeline.get_state(5 * Gst.SECOND)
        self.messages = self.pipeline.get_bus()
        self.errors = Gst.MessageType.ERROR | Gst.MessageType.EOS

    def call(self, interface, method, signature, args):
        return self.conn.call_sync(self.bus, self.root, interface, method,
                                   self.GLib.Variant("(" + signature + ")", args), None, 0, 8000, None)

    def request(self, interface, method, signature, args, options):
        # Subscribe before calling to avoid losing immediate permission responses.
        token = "echo" + uuid.uuid4().hex
        sender = self.conn.get_unique_name()[1:].replace(".", "_")
        path = f"{self.root}/request/{sender}/{token}"
        options["handle_token"] = self.GLib.Variant("s", token)
        loop = self.GLib.MainLoop()
        result = []

        def receive(conn, bus, obj, iface, name, params):
            result.extend(params.unpack())
            loop.quit()

        subscription = self.conn.signal_subscribe(self.bus, "org.freedesktop.portal.Request",
            "Response", path, None, self.Gio.DBusSignalFlags.NONE, receive)
        try:
            self.call(interface, method, signature + "a{sv}", args + (options,))
            loop.run()
        finally:
            self.conn.signal_unsubscribe(subscription)
        if result[0]:
            raise RuntimeError("Desktop sharing was declined or unavailable.")
        return result[1]

    def capture(self):
        if self.messages.pop_filtered(self.errors):
            raise RuntimeError("Screen sharing ended.")
        sample = self.sink.get_property("last-sample")
        if not sample:
            raise RuntimeError("No screen image received from PipeWire.")
        caps = sample.get_caps().get_structure(0)
        dimensions = caps.get_value("width"), caps.get_value("height")
        scale = min(1, 1440 / max(dimensions))
        width, height = (max(2, round(n * scale / 2) * 2) for n in dimensions)
        target = self.Gst.Caps.from_string(f"image/jpeg,width={width},height={height}")
        converted = self.GstVideo.video_convert_sample(sample, target, 3 * self.Gst.SECOND)
        buf = converted.get_buffer()
        return buf.extract_dup(0, buf.get_size())

    def notify(self, method, signature, *args):
        self.call(self.remote, "Notify" + method, "oa{sv}" + signature, (self.session, {}, *args))

    def keys(self, codes):
        held = []
        try:
            for code in codes:
                self.notify("KeyboardKeysym", "iu", code, 1)
                held.append(code)
        finally:
            for code in reversed(held):
                self.notify("KeyboardKeysym", "iu", code, 0)

    def act(self, action):
        kind = action["kind"]
        if kind == "type":
            for char in action["text"]:
                code = ord(char)
                self.keys([code if code <= 255 else 0x01000000 + code])
            return
        if kind == "key":
            symbols = dict(ctrl=0xffe3, alt=0xffe9, shift=0xffe1, super=0xffeb, cmd=0xffeb,
                           enter=0xff0d, escape=0xff1b, tab=0xff09, backspace=0xff08, delete=0xffff,
                           home=0xff50, left=0xff51, up=0xff52, right=0xff53, down=0xff54,
                           pageup=0xff55, pagedown=0xff56, end=0xff57, space=32)
            symbols.update({f"f{i}": 0xffbd + i for i in range(1, 13)})
            self.keys([ord(k) if len(k) == 1 else symbols[k] for k in action["key"].split("+")])
            return
        x, y = point(action, self.size)
        self.notify("PointerMotionAbsolute", "udd", self.stream, x, y)
        if kind == "move":
            return
        if kind == "scroll":
            self.notify("PointerAxisDiscrete", "ui", 0, action["steps"])
            return
        button = 273 if kind == "right_click" else 272
        for _ in range(2 if kind == "double_click" else 1):
            self.notify("PointerButton", "iu", button, 1)
            try:
                if kind == "drag":
                    tx, ty = point(action, self.size, "to")
                    for i in range(1, 21):
                        self.notify("PointerMotionAbsolute", "udd", self.stream,
                                    x + (tx-x)*i/20, y + (ty-y)*i/20)
                        time.sleep(0.016)
            finally:
                self.notify("PointerButton", "iu", button, 0)
            time.sleep(0.06)


def main():
    device = None
    for line in sys.stdin:
        try:
            action = json.loads(line)
            if device is None:
                wayland = os.environ.get("WAYLAND_DISPLAY") or os.environ.get("XDG_SESSION_TYPE") == "wayland"
                device = Portal() if wayland else Local()
            if action["kind"] == "capture":
                result = base64.b64encode(device.capture()).decode("ascii")
            else:
                device.act(action)
                result = True
            print(json.dumps({"result": result}), flush=True)
        except Exception as error:
            print(json.dumps({"error": str(error)[:300]}), flush=True)
            return


if __name__ == "__main__":
    main()
