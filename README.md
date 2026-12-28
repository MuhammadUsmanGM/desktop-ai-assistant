# Echo

**A desktop assistant you can speak or type to.**

Ask a question, open an app, search the web, or set a reminder from a floating orb. Echo uses an API key from Google Gemini, OpenAI, Anthropic Claude, or DeepSeek.

## Get started

Use Node.js 22.13 or later in the Node 22 line, or Node.js 24 or later.

```bash
npm install -g echo-ai-agent
echo-ai start
```

On first launch, Echo asks you to choose a provider, enter your API key, and pick a voice engine.

To run from source:

```bash
git clone https://github.com/MuhammadUsmanGM/desktop-ai-assistant.git
cd desktop-ai-assistant
npm ci
node cli.js start
```

## Use Echo

- **Speak.** Click the orb to start or stop listening.
- **Type.** Hover over the orb and choose the keyboard icon, or press Ctrl+K (Cmd+K on macOS) while Echo is focused. Press Esc to return to the orb.
- **Move it.** Drag the orb. Echo remembers its position when the desktop supports window positioning.
- **Show or hide it.** Press Ctrl+Shift+E (Cmd+Shift+E on macOS).

Echo can open apps, search the web, work with files, and run terminal commands. Model-requested terminal commands ask for confirmation before they run.

## Desktop mode

In this checkout, run `node cli.js start`. Choose **Desktop** in the message box for one request, or start a spoken or typed request with **Desktop,**. Try “Desktop, describe what is on my screen” with a blank editor open. Then try “Desktop, type Hello Echo in this editor and verify the text.”

Echo asks before sharing. It hides its window, sends a screenshot to the configured vision model, performs one action at a time and checks the screen again. It can move, scroll, click, double-click, right-click, drag, type and use shortcuts in apps and browsers. It can wait for a page or try another route. Completion is the model’s assessment and can be wrong.

- **Privacy.** Hide private windows and notifications first. Up to 17 images of the whole selected monitor, the task and earlier inputs go to the provider per task. API charges may apply. Desktop mode keeps images in memory and skips Echo’s chat history. Ordinary chat does not start the screen loop.
- **Approval.** Movement and scrolling are automatic. Check the target, active window and exact input before allowing each click, drag, text entry or shortcut. Stop if an app changes unexpectedly. The local image comparison can miss changes. Never approve passwords, payments, or unexpected commands.
- **Stop.** Use Ctrl+Shift+X (Cmd+Shift+X on macOS) when available, select **Stop desktop task** from the tray, or choose **Stop** in an approval dialog. On Wayland, use the system sharing control if global shortcuts are unavailable. Stopping cannot undo completed actions. A task ends after 16 actions, five minutes or repeated identical steps.

### Desktop mode requirements

Use a Gemini, OpenAI or Anthropic model with image input. The OpenAI adapter uses Chat Completions with JSON mode. DeepSeek is available for normal chat. Use one display and leave focus on the intended app.

| Desktop | Setup |
| --- | --- |
| Linux Wayland | Use a desktop portal with RemoteDesktop and ScreenCast support, PipeWire, system Python 3 with PyGObject, GStreamer and GstVideo bindings, the PipeWire plugin and JPEG encoder. Share one monitor and grant keyboard and pointer access when prompted. |
| Linux X11 | Install PyAutoGUI and Pillow in a Python environment with screenshot support, such as scrot. Use the primary monitor. |
| Windows or macOS | Install Python 3, PyAutoGUI and Pillow. Use the primary monitor. On macOS grant Screen Recording and Accessibility permissions when prompted. |

Set `ECHO_PYTHON` to the Python executable if needed. Echo defaults to `/usr/bin/python3` on Linux, `python` on Windows and `python3` on macOS. With a virtual environment, install the non-Wayland dependencies using `python -m pip install pyautogui pillow`. That backend accepts ASCII text only. Keyboard layout and OS restrictions may affect input.

For offline tests run `npm test -- --runInBand` and, on Linux with the above GStreamer bindings and videotestsrc, `/usr/bin/python3 -B tests/test_desktop_device.py`.

## Voice input

| Engine | Requirements |
| --- | --- |
| Browser speech recognition | Available on supported Electron builds and platforms |
| Whisper Cloud | OpenAI API key and an internet connection |
| Whisper Local | Install whisper.cpp with `whisper-cli` on PATH, then select Whisper Local during setup or in settings |

Whisper Local transcribes audio on your machine. Echo sends the resulting text to your selected AI provider to answer the request.

## Commands

| Command | What it does |
| --- | --- |
| `echo-ai setup` | Choose a provider and configure Echo |
| `echo-ai config` | Open settings |
| `echo-ai memory` | Manage local conversation history |
| `echo-ai reminders` | Manage reminders and scheduled tasks |
| `echo-ai workflows` | Create shortcuts for a sequence of actions |
| `echo-ai plugins` | Manage plugins |
| `echo-ai startup` | Manage launch at login |
| `echo-ai update --check` | Check for updates |
| `echo-ai docs` | Open the local docs |
| `echo-ai --help` | List commands and options |

## Project files

- [Desktop window and Electron integration](main/)
- [Orb and message interface](ui/)
- [Model, voice, and desktop services](services/)
- [Documentation site](echo-docs/)

Built by [Muhammad Usman](https://github.com/MuhammadUsmanGM). [Report an issue](https://github.com/MuhammadUsmanGM/desktop-ai-assistant/issues) or see the [MIT license](LICENSE).
