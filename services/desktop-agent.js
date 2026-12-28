const { setTimeout: delay } = require('node:timers/promises');

const LIMIT = 16;
const POINTER = ['move', 'click', 'double_click', 'right_click', 'drag', 'scroll'];
const KEYS = /^(?:(?:ctrl|shift|alt|cmd|super)\+){0,3}(?:[a-z0-9]|enter|tab|escape|backspace|delete|space|up|down|left|right|home|end|pageup|pagedown|f[1-9]|f1[0-2])$/;

function validate(action) {
    const { kind, reason } = action ?? {};
    const clean = (s, max) => typeof s === 'string' && s.trim() && s.length <= max &&
        !/[\p{Cc}\p{Cf}]/u.test(s);
    const coordinate = n => Number.isInteger(n) && n >= 0 && n <= 1000;
    const invalid = () => { throw new Error('Invalid desktop action. Echo stopped before sending input.'); };
    if (!clean(reason, 600)) invalid();
    const step = { kind, reason };
    if (POINTER.includes(kind)) {
        for (const field of kind === 'drag' ? ['x', 'y', 'toX', 'toY'] : ['x', 'y']) {
            if (!coordinate(action[field])) invalid();
            step[field] = action[field];
        }
        if (kind === 'scroll') {
            if (!Number.isInteger(action.steps) || !action.steps || Math.abs(action.steps) > 8) invalid();
            step.steps = action.steps;
        }
    } else if (kind === 'type') {
        if (!clean(action.text, 300)) invalid();
        step.text = action.text;
    } else if (kind === 'key') {
        if (!clean(action.key, 40) || !KEYS.test(action.key)) invalid();
        step.key = action.key;
    } else if (!['done', 'blocked', 'wait'].includes(kind)) invalid();
    return step;
}

async function runDesktop({ goal, device, decide, approve, checkTarget, signal, pause = delay, progress = () => {} }) {
    const history = [];
    let previous;
    let repeated = 0;
    for (let i = 0; i <= LIMIT; i++) {
        signal.throwIfAborted();
        progress(i);
        const image = await device.send({ kind: 'capture' });
        signal.throwIfAborted();
        const step = validate(await decide({ goal, image, history: [...history], signal }));
        signal.throwIfAborted();
        if (step.kind === 'done' || step.kind === 'blocked') {
            return { success: step.kind === 'done', text: step.reason };
        }
        if (i === LIMIT) break;
        const { reason, ...input } = step;
        const signature = JSON.stringify(input);
        repeated = signature === previous ? repeated + 1 : 1;
        if (repeated > 3) throw new Error('Echo stopped after three repeated actions.');
        previous = signature;
        if (!['move', 'scroll', 'wait'].includes(step.kind)) {
            if (!await approve(step, image, i + 1)) throw new Error('Desktop task canceled.');
            await pause(450, undefined, { signal });
            signal.throwIfAborted();
            if (step.x !== undefined) checkTarget(step, image, await device.send({ kind: 'capture' }));
        }
        signal.throwIfAborted();
        if (step.kind !== 'wait') await device.send(input);
        history.push(input);
        await pause(step.kind === 'wait' ? 1500 : 800, undefined, { signal });
    }
    throw new Error('Echo reached the 16-step limit without verifying completion.');
}

module.exports = { runDesktop, validate };
