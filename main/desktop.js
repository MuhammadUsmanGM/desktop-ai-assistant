const { dialog, globalShortcut, nativeImage } = require('electron');
const { setTimeout: delay } = require('node:timers/promises');
const { runDesktop } = require('../services/desktop-agent');
const planner = require('../services/desktop-vision');
const openDevice = require('../services/desktop-device');

const shortcut = 'CommandOrControl+Shift+X';
let session;

function stop() {
    session?.abort(new Error('Desktop task stopped.'));
}

async function confirm(message, detail, button, icon) {
    const { response } = await dialog.showMessageBox({
        type: 'question', message, detail, buttons: ['Stop', button],
        defaultId: 0, cancelId: 0, noLink: true, ...(icon && { icon })
    });
    return response === 1;
}

function target(image, x, y) {
    const screen = nativeImage.createFromBuffer(Buffer.from(image, 'base64'));
    const { width, height } = screen.getSize();
    const size = Math.min(112, width, height);
    if (!size) throw new Error('Cannot inspect the target.');
    const offset = (n, length) => Math.max(0, Math.min(length - size, Math.round(n * (length - 1) / 1000 - size / 2)));
    return screen.crop({ x: offset(x, width), y: offset(y, height), width: size, height: size });
}

function checkTarget(action, before, after) {
    const points = [[action.x, action.y]];
    if (action.kind === 'drag') points.push([action.toX, action.toY]);
    for (const [x, y] of points) {
        const pixels = image => target(image, x, y).resize({ width: 32, height: 32 }).toBitmap();
        const a = pixels(before);
        const b = pixels(after);
        const delta = a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0);
        if (delta > 8 * a.length) throw new Error('The target changed. Echo stopped before clicking.');
    }
}

function approve({ reason, ...action }, image, index) {
    const icon = action.x === undefined ? undefined : target(image, action.x, action.y);
    return confirm(`Step ${index} of 16 · Allow ${action.kind.replaceAll('_', ' ')}?`,
        JSON.stringify(action) + '\n\nModel explanation\n' + reason +
        '\n\nCheck the target and current focus. Stop if anything looks unexpected.', 'Allow once', icon);
}

async function start(window, tray, settings, goal) {
    if (session) throw new Error('A desktop task is already running.');
    const decide = planner(settings);
    session = new AbortController();
    const { signal } = session;
    let device, registered, timer;
    try {
        registered = globalShortcut.register(shortcut, stop);
        if (!registered && !tray) throw new Error('No stop control available. Free Ctrl/Cmd+Shift+X and retry.');
        const controls = [registered && 'Ctrl/Cmd+Shift+X', tray && 'Stop desktop task in the Echo tray menu'].filter(Boolean);
        const approved = await confirm('Allow Echo to see and operate your desktop?',
            `Task: ${goal}\n\nEcho will send up to 17 full screenshots of one monitor, your goal and prior inputs to ${settings.provider} (${settings.model}). Hide private information now. API charges may apply.\n\nEcho will hide, move the pointer and scroll automatically. Each click, drag, key or text entry needs your approval. Avoid switching apps while Echo works.\n\nStop with ${controls.join(' or ')}. On Wayland you can also end sharing in system controls.`,
            'Start task');
        signal.throwIfAborted();
        if (!approved) throw new Error('Desktop task canceled.');
        timer = setTimeout(stop, 5 * 60 * 1000);
        window.hide();
        await delay(500, undefined, { signal });
        device = openDevice(signal);
        return await runDesktop({ goal, device, decide, approve, checkTarget, signal,
            progress: i => tray?.setToolTip(`Echo · Desktop task · ${i} of 16 actions used`) });
    } catch (error) {
        throw signal.aborted ? signal.reason : error;
    } finally {
        clearTimeout(timer);
        device?.close();
        if (registered) globalShortcut.unregister(shortcut);
        session = null;
        if (tray && !tray.isDestroyed()) tray.setToolTip('Echo');
        if (!window.isDestroyed()) window.show();
    }
}

module.exports = { start, stop, active: () => Boolean(session) };
