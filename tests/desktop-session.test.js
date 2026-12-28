jest.mock('electron', () => ({
    dialog: { showMessageBox: jest.fn() },
    globalShortcut: { register: jest.fn(), unregister: jest.fn() }
}));
jest.mock('../services/desktop-device', () => jest.fn());
jest.mock('../services/desktop-vision', () => jest.fn());
jest.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));

const { dialog, globalShortcut } = require('electron');
const device = require('../services/desktop-device');
const planner = require('../services/desktop-vision');
const desktop = require('../main/desktop');

const window = { hide: jest.fn(), show: jest.fn(), isDestroyed: () => false };
const settings = { provider: 'google', model: 'test', apiKey: 'secret' };
const send = jest.fn();
const close = jest.fn();
const start = () => desktop.start(window, null, settings, 'Test task');

beforeEach(() => {
    jest.clearAllMocks();
    globalShortcut.register.mockReturnValue(true);
    device.mockReturnValue({ send, close });
    send.mockResolvedValue('test-image');
});

test('declining consent opens no device and releases shortcut', async () => {
    dialog.showMessageBox.mockResolvedValueOnce({ response: 0 });
    await expect(start()).rejects.toThrow('canceled');
    expect(device).not.toHaveBeenCalled();
    expect(globalShortcut.unregister).toHaveBeenCalled();
    expect(desktop.active()).toBe(false);
});

test('no stop controls prevents desktop access', async () => {
    globalShortcut.register.mockReturnValue(false);
    await expect(start()).rejects.toThrow('No stop control');
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(device).not.toHaveBeenCalled();
});

test('hotkey while confirming a key cancels input and restores Echo', async () => {
    planner.mockReturnValue(async () => ({ kind: 'key', key: 'enter', reason: 'Select' }));
    dialog.showMessageBox.mockResolvedValueOnce({ response: 1 }).mockImplementationOnce(async () => {
        const stop = globalShortcut.register.mock.calls[0][1];
        stop();
        return { response: 1 };
    });
    await expect(start()).rejects.toThrow('stopped');
    expect(send.mock.calls).toEqual([[{ kind: 'capture' }]]);
    expect(close).toHaveBeenCalled();
    expect(window.show).toHaveBeenCalled();
    expect(desktop.active()).toBe(false);
});

test('successful screen question closes device and never sends input', async () => {
    dialog.showMessageBox.mockResolvedValueOnce({ response: 1 });
    planner.mockReturnValue(async () => ({ kind: 'done', reason: 'An empty editor is open.' }));
    await expect(start()).resolves.toMatchObject({ success: true });
    expect(send.mock.calls).toEqual([[{ kind: 'capture' }]]);
    expect(close).toHaveBeenCalled();
});
