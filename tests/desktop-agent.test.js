const { runDesktop, validate } = require('../services/desktop-agent');
const planner = require('../services/desktop-vision');

const click = { kind: 'click', x: 200, y: 600, reason: 'Select the search field' };
const done = { kind: 'done', reason: 'The results page is visible.' };
function setup(...steps) {
    const controller = new AbortController();
    let frame = 0;
    return {
        goal: 'Search for cats', checkTarget: jest.fn(), controller, signal: controller.signal,
        device: { send: jest.fn(async a => a.kind === 'capture' ? 'image' + ++frame : true) },
        decide: jest.fn(async () => steps.shift()), approve: jest.fn(async () => true),
        pause: jest.fn(async () => {})
    };
}

test('observes after each input and verifies the final outcome', async () => {
    const task = setup(click, { kind: 'type', text: 'cats', reason: 'Enter query' },
        { kind: 'key', key: 'enter', reason: 'Search' }, done);
    await expect(runDesktop(task)).resolves.toEqual({ success: true, text: done.reason });
    expect(task.device.send.mock.calls.map(([a]) => a.kind)).toEqual(
        ['capture', 'capture', 'click', 'capture', 'type', 'capture', 'key', 'capture']);
    expect(task.approve).toHaveBeenCalledTimes(3);
    expect(task.decide.mock.calls[3][0]).toMatchObject({ image: 'image5', history: [
        { kind: 'click', x: 200, y: 600 }, { kind: 'type', text: 'cats' }, { kind: 'key', key: 'enter' }
    ] });
});

test.each([{ ...click, x: -1 }, { ...click, y: 1001 }, { ...click, kind: 'drag' },
    { kind: 'key', key: 'ctrl+;rm' }, { kind: 'type', text: 'a\nb' },
    { ...click, kind: 'scroll', steps: 500 }, { kind: 'shell' }, null])('rejects unsafe input %j', step => {
    expect(() => validate(step && { reason: 'act', ...step })).toThrow();
});

test('approval denied prevents dispatch', async () => {
    const task = setup(click);
    task.approve.mockResolvedValue(false);
    await expect(runDesktop(task)).rejects.toThrow('canceled');
    expect(task.device.send).toHaveBeenCalledTimes(1);
});

test('stop during model request discards late actions', async () => {
    const task = setup(click);
    task.decide.mockImplementation(() => { task.controller.abort(new Error('stopped')); return click; });
    await expect(runDesktop(task)).rejects.toThrow('stopped');
    expect(task.approve).not.toHaveBeenCalled();
    expect(task.device.send).toHaveBeenCalledTimes(1);
});

test('stops a stuck loop even if the model changes explanations', async () => {
    const task = setup(click, click, click, { ...click, reason: 'again' });
    await expect(runDesktop(task)).rejects.toThrow('repeated');
    expect(task.approve).toHaveBeenCalledTimes(3);
});

test('step limit allows final verification but no further input', async () => {
    const task = setup(...Array.from({ length: 17 }, (_, x) => ({ ...click, kind: 'move', x })));
    await expect(runDesktop(task)).rejects.toThrow('16-step');
    expect(task.device.send).toHaveBeenCalledTimes(33);
});

test.each([
    ['google', { candidates: [{ content: { parts: [{ text: JSON.stringify(done) }] } }] }],
    ['openai', { choices: [{ message: { content: JSON.stringify(done) } }] }],
    ['anthropic', { content: [{ type: 'text', text: JSON.stringify(done) }] }]
])('sends one frame to %s and parses the action', async (provider, response) => {
    const request = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => response });
    try {
        const decide = planner({ provider, apiKey: 'fake-secret', model: 'fake' });
        await expect(decide({ goal: 'test', history: [], image: 'jpeg-data', signal: new AbortController().signal }))
            .resolves.toEqual(done);
        const [url, { body }] = request.mock.calls[0];
        expect(body).toContain('jpeg-data');
        expect(url + body).not.toContain('fake-secret');
    } finally {
        request.mockRestore();
    }
});

test('unsupported provider fails before capture', () => {
    expect(() => planner({ provider: 'deepseek' })).toThrow('vision model');
});

test('changed target after approval prevents clicking', async () => {
    const task = setup(click);
    task.checkTarget.mockImplementation(() => { throw new Error('changed'); });
    await expect(runDesktop(task)).rejects.toThrow('changed');
    expect(task.checkTarget).toHaveBeenCalledWith(click, 'image1', 'image2');
    expect(task.device.send.mock.calls.every(([step]) => step.kind === 'capture')).toBe(true);
});
