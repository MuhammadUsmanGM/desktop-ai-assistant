"""Offline checks. Never connect to the display or dispatch real input."""
import runpy
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

module = runpy.run_path(str(Path(__file__).parents[1] / 'scripts' / 'desktop-device.py'))
Portal = module['Portal']


class DeviceTests(unittest.TestCase):
    def setUp(self):
        self.device = Portal.__new__(Portal)
        self.device.stream = 42
        self.device.size = (1920, 1080)
        self.device.notify = Mock()

    def test_scroll(self):
        self.device.act(dict(kind='scroll', x=1000, y=0, steps=-3))
        move, scroll = self.device.notify.call_args_list
        self.assertEqual(move.args, ('PointerMotionAbsolute', 'udd', 42, 1919, 0))
        self.assertEqual(scroll.args, ('PointerAxisDiscrete', 'ui', 0, -3))

    def test_drag(self):
        with patch('time.sleep'):
            self.device.act(dict(kind='drag', x=0, y=0, toX=1000, toY=1000))
        calls = self.device.notify.call_args_list
        self.assertEqual(calls[1].args, ('PointerButton', 'iu', 272, 1))
        self.assertEqual(calls[-2].args[-2:], (1919, 1079))
        self.assertEqual(calls[-1].args, ('PointerButton', 'iu', 272, 0))

    def test_shortcut(self):
        self.device.act(dict(kind='key', key='ctrl+l'))
        self.assertEqual([c.args[-2:] for c in self.device.notify.call_args_list],
                         [(65507, 1), (108, 1), (108, 0), (65507, 0)])

    def test_synthetic_capture(self):
        import gi
        gi.require_version('Gst', '1.0')
        gi.require_version('GstVideo', '1.0')
        from gi.repository import Gst, GstVideo
        Gst.init(None)
        d = self.device
        d.Gst, d.GstVideo = Gst, GstVideo
        pipeline = Gst.parse_launch('videotestsrc ! video/x-raw,width=1920,height=1080 ! fakesink name=screen sync=true')
        d.sink = pipeline.get_by_name('screen')
        d.messages = pipeline.get_bus()
        d.errors = Gst.MessageType.ERROR | Gst.MessageType.EOS
        try:
            pipeline.set_state(Gst.State.PLAYING)
            pipeline.get_state(3 * Gst.SECOND)
            self.assertTrue(d.capture().startswith(b'\xff\xd8'))
        finally:
            pipeline.set_state(Gst.State.NULL)


if __name__ == '__main__':
    unittest.main()
