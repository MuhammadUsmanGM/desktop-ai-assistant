const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const path = require('node:path');

module.exports = function openDevice(signal) {
    signal.throwIfAborted();
    const python = process.env.ECHO_PYTHON || (process.platform === 'win32' ? 'python'
        : process.platform === 'linux' ? '/usr/bin/python3' : 'python3');
    const child = spawn(python, ['-B', path.join(__dirname, '../scripts/desktop-device.py')], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
    });
    const lines = createInterface({ input: child.stdout });
    let pending, failure;
    function close(error = new Error('Desktop session ended.')) {
        failure ??= error;
        pending?.reject(failure);
        pending = null;
        if (!child.killed) child.kill();
        signal.removeEventListener('abort', abort);
    }
    const abort = () => close(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    child.on('error', () => close(new Error('Cannot launch Python. Check ECHO_PYTHON.')));
    child.stdin.on('error', () => close());
    child.on('exit', () => close());
    lines.on('line', line => {
        if (!pending) return;
        try {
            const { result, error } = JSON.parse(line);
            if (error) return close(new Error('Desktop access failed. ' + error));
            pending.resolve(result);
            pending = null;
        } catch {
            close(new Error('Invalid desktop helper response.'));
        }
    });

    return {
        close,
        async send(input) {
            if (failure) throw failure;
            if (pending) throw new Error('Desktop is busy.');
            const timer = setTimeout(() => close(new Error('Desktop access timed out.')), 90000);
            try {
                return await new Promise((resolve, reject) => {
                    pending = { resolve, reject };
                    child.stdin.write(JSON.stringify(input) + '\n');
                });
            } finally {
                clearTimeout(timer);
            }
        }
    };
};
