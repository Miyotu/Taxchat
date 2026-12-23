// Desktop side of voice: the sound of a screen share and keys that work in every program.
const { app, ipcMain } = require('electron');
const { spawn } = require('child_process');
const path = require('path');

const SHARE_START_LIMIT_MS = 6000;
const KEY_POLL_MS = 15;

// ---- Sound of a screen share ----------------------------------------------------
// native/share-audio.exe records everything except this app, so the voices of a call
// are not sent back to the people who are speaking. Chromium's own capture has them in.

let share = null; // { id, process, frame }
let shareId = 0;

function helperPath() {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'share-audio.exe')
        : path.join(__dirname, 'native', 'share-audio.exe');
}

function stopShare() {
    const current = share;
    share = null;
    if (!current) return;
    current.process.stdin.end();
    current.process.kill();
}

function ownWindowId(getWindow) {
    const handle = getWindow()?.getNativeWindowHandle();
    return handle ? String(handle.readUInt32LE(0)) : null;
}

function startShare(event, sourceId, getWindow) {
    stopShare();
    if (process.platform !== 'win32') return Promise.resolve(null);
    const windowId = /^window:(\d+):/.exec(String(sourceId || ''))?.[1];
    // Our own window has no sound of its own to share, only the call.
    const args = windowId && windowId !== ownWindowId(getWindow)
        ? ['window', windowId]
        : ['exclude', String(process.pid)];
    const id = ++shareId;
    const frame = event.senderFrame;

    return new Promise((resolve) => {
        const child = spawn(helperPath(), args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        const current = share = { id, process: child, frame };
        const timer = setTimeout(() => child.kill(), SHARE_START_LIMIT_MS);
        const send = (channel, ...values) => {
            try {
                frame.send(channel, ...values);
            } catch (_) {
                if (share === current) stopShare(); // the page is gone
            }
        };
        child.stdin.on('error', () => {});
        child.stderr.on('data', (data) => {
            const text = String(data);
            if (!text.startsWith('ready')) {
                console.warn('Share audio:', text.trim());
                return;
            }
            clearTimeout(timer);
            resolve(id);
        });
        child.stdout.on('data', (data) => {
            if (share === current) send('share-audio-data', id, data);
        });
        const ended = () => {
            clearTimeout(timer);
            resolve(null);
            if (share !== current) return;
            share = null;
            send('share-audio-ended', id);
        };
        child.on('error', (error) => {
            console.warn('Share audio could not start:', error.message);
            ended();
        });
        child.on('exit', ended);
    });
}

// ---- Keys ------------------------------------------------------------------------
// Looks only at the keys chosen in the settings and only during a conversation. The keys
// still reach the program in front, and letting go is noticed too (push to talk).

let keyState; // GetAsyncKeyState, null when it is unavailable
let keyTimer = null;

function loadKeyState() {
    if (keyState !== undefined) return keyState;
    keyState = null;
    if (process.platform === 'win32') {
        try {
            keyState = require('koffi').load('user32.dll').func('short __stdcall GetAsyncKeyState(int)');
        } catch (error) {
            console.warn('Global voice keys are unavailable:', error.message);
        }
    }
    return keyState;
}

const MOUSE_KEYS = { 1: 0x04, 3: 0x05, 4: 0x06 }; // DOM button -> Windows key

function stopKeys() {
    clearInterval(keyTimer);
    keyTimer = null;
}

/** bindings: { name: { keyCode | mouse, ctrl, alt, shift } }. False: the page has to listen itself. */
function watchKeys(event, bindings) {
    stopKeys();
    const read = loadKeyState();
    if (!read) return false;
    const isDown = (key) => (read(key) & 0x8000) !== 0;
    const keys = Object.entries(bindings || {}).map(([name, binding]) => ({
        name,
        key: binding.mouse === undefined ? Number(binding.keyCode) : MOUSE_KEYS[binding.mouse],
        modifiers: [binding.ctrl && 0x11, binding.alt && 0x12, binding.shift && 0x10].filter(Boolean),
        down: false
    })).filter(({ key }) => key > 0 && key < 256);
    if (!keys.length) return true;

    const { sender } = event;
    // A key that is held already while the watching starts is not a press.
    const pressed = (item) => isDown(item.key) && item.modifiers.every(isDown);
    keys.forEach((item) => { item.down = item.waiting = pressed(item); });
    keyTimer = setInterval(() => {
        if (sender.isDestroyed()) {
            stopKeys();
            return;
        }
        keys.forEach((item) => {
            const down = pressed(item);
            if (down === item.down) return;
            item.down = down;
            if (!item.waiting) sender.send('voice-key', item.name, down);
            item.waiting = false;
        });
    }, KEY_POLL_MS);
    return true;
}

module.exports = function setupVoice(getWindow) {
    ipcMain.handle('share-audio-start', (event, sourceId) => startShare(event, sourceId, getWindow));
    ipcMain.on('share-audio-stop', (event, id) => {
        if (share?.id === id) stopShare();
    });
    ipcMain.handle('voice-keys-watch', watchKeys);
    ipcMain.on('voice-keys-stop', stopKeys);
    app.on('will-quit', () => {
        stopShare();
        stopKeys();
    });
    /** The page was replaced or reloaded: nothing of the old one goes on. */
    return () => {
        stopShare();
        stopKeys();
    };
};
