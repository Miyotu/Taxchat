// Push to talk and the keys for microphone and deafen.
//
// The main page owns them. On Windows the desktop app reports the keys also while another
// program (a game) is in front; elsewhere they work while our page has the focus, and the
// call page, a frame of its own, passes its keys on.
(function () {
'use strict';

const STORE_KEY = 'voiceKeybinds';
const DEFAULTS = {
    talk: { keyCode: 86, code: 'KeyV', label: 'V' },
    mute: { keyCode: 77, code: 'KeyM', label: 'M', ctrl: true, shift: true },
    deafen: { keyCode: 68, code: 'KeyD', label: 'D', ctrl: true, shift: true }
};
const MODIFIERS = ['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'];
const NAMES = {
    ' ': 'Boşluk', Control: 'Ctrl', AltGraph: 'Alt Gr', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    CapsLock: 'Caps Lock', PageUp: 'Page Up', PageDown: 'Page Down'
};

/** A key or mouse event as a binding; null when it cannot be one. */
function fromEvent(event) {
    const held = { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey };
    if (event.type.startsWith('mouse')) {
        if (![1, 3, 4].includes(event.button)) return null; // left and right stay what they are
        return { mouse: event.button, label: `Fare ${event.button === 1 ? 3 : event.button + 1}`, ...held };
    }
    if (!event.keyCode || event.key === 'Meta' || event.key === 'Dead') return null;
    if (MODIFIERS.includes(event.key)) return { keyCode: event.keyCode, code: event.code, label: NAMES[event.key] || event.key };
    const numpad = event.code.startsWith('Numpad') ? 'Num ' : '';
    const name = NAMES[event.key] || (event.key.length === 1 ? event.key.toLocaleUpperCase('tr') : event.key);
    // With Shift "1" reads "!": show what is printed on the key.
    const digit = /^Digit(\d)$/.exec(event.code)?.[1];
    return { keyCode: event.keyCode, code: event.code, label: numpad + (digit || name), ...held };
}

function describe(binding) {
    if (!binding) return 'Atanmadı';
    return [binding.ctrl && 'Ctrl', binding.alt && 'Alt', binding.shift && 'Shift', binding.label].filter(Boolean).join(' + ');
}

/** null for a key that was taken away on purpose. */
async function load() {
    const saved = (await window.electronAPI?.store?.get(STORE_KEY)) || {};
    return Object.fromEntries(Object.keys(DEFAULTS).map((name) => [name, saved[name] === undefined ? DEFAULTS[name] : saved[name]]));
}

async function save(name, binding) {
    const saved = (await window.electronAPI.store.get(STORE_KEY)) || {};
    await window.electronAPI.store.set(STORE_KEY, { ...saved, [name]: binding });
}

window.VoiceKeys = { DEFAULTS, load, save, fromEvent, describe };

function isTextField(element) {
    if (!element) return false;
    if (element.isContentEditable || ['TEXTAREA', 'SELECT'].includes(element.tagName)) return true;
    return element.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button'].includes(element.type);
}

function plain(event) {
    const { type, code, button, repeat, ctrlKey, altKey, shiftKey } = event;
    return { type, code, button, repeat, ctrlKey, altKey, shiftKey, typing: isTextField(document.activeElement) };
}

const LISTEN = ['keydown', 'keyup', 'mousedown', 'mouseup'];
const embeddedCall = new URLSearchParams(window.location.search).has('embed') && window.parent !== window;
if (embeddedCall) {
    LISTEN.forEach((type) => window.addEventListener(type, (event) => {
        if (event.repeat || (type.startsWith('mouse') && ![1, 3, 4].includes(event.button))) return;
        window.parent.postMessage({ type: 'aethro-voice-key-event', event: plain(event) }, '*');
    }, true));
    window.addEventListener('blur', () => window.parent.postMessage({ type: 'aethro-voice-key-event', event: { type: 'blur' } }, '*'));
}

// ---- Owner (main page) ----------------------------------------------------------

if (!document.getElementById('call-bar')) return;

let bindings = null;
let listening = false;
let native = false; // the desktop app reports the keys
let suspended = false; // a new key is being chosen in the settings
let run = 0;
const held = new Set();

function press(name, down, typing) {
    if (!listening || suspended && down) return;
    // A letter that is being typed into our own chat is text, not a command.
    const binding = bindings?.[name];
    if (down && typing && !binding?.ctrl && !binding?.alt && binding?.mouse === undefined && !/^F\d+$/.test(binding?.label || '')) return;
    window.callDock.key(name, down);
}

function release() {
    [...held].forEach((name) => press(name, false));
    held.clear();
}

/** Starts and stops with the conversation. */
async function sync(reload = false) {
    const needed = !!window.callDock?.inConversation();
    if (needed === listening && !reload) return;
    const current = ++run;
    listening = needed;
    if (!needed) {
        release();
        window.electronAPI?.voiceKeys?.stop();
        native = false;
        return;
    }
    bindings = await load();
    if (current !== run) return;
    const active = Object.fromEntries(Object.entries(bindings).filter(([, binding]) => binding));
    const works = await window.electronAPI?.voiceKeys?.watch(active).catch(() => false);
    if (current === run) native = !!works;
}

window.electronAPI?.voiceKeys?.onKey((name, down) => {
    if (!native) return;
    // Text fields of the settings are in a frame we cannot look into.
    const focused = document.activeElement;
    const typing = document.hasFocus() && (isTextField(focused) || focused?.id === 'settings-frame');
    press(name, down, typing);
});

function onEvent(event) {
    if (!listening || native || event.repeat) return false;
    if (event.type === 'blur') {
        release();
        return false;
    }
    let used = false;
    const mouse = event.type.startsWith('mouse');
    const down = event.type.endsWith('down');
    Object.entries(bindings || {}).forEach(([name, binding]) => {
        if (!binding || (mouse ? binding.mouse !== event.button : !binding.code || binding.code !== event.code)) return;
        if (!down) {
            if (held.delete(name)) press(name, false);
            return;
        }
        if (binding.ctrl && !event.ctrlKey || binding.alt && !event.altKey || binding.shift && !event.shiftKey) return;
        held.add(name);
        press(name, true, event.typing);
        used = used || !!(binding.ctrl || binding.alt);
    });
    return used;
}

LISTEN.forEach((type) => window.addEventListener(type, (event) => {
    if (onEvent(plain(event))) event.preventDefault();
}, true));
window.addEventListener('blur', () => onEvent({ type: 'blur' }));

window.addEventListener('message', ({ data }) => {
    if (data?.type === 'aethro-voice-key-event') onEvent(data.event || {});
    if (data?.type === 'aethro-voice-keys-choosing') suspended = !!data.value;
    if (data?.type === 'aethro-voice-keys-changed' && listening) sync(true);
});
window.addEventListener('aethro:conversation', () => sync());
window.addEventListener('aethro:voice-state', () => sync());
})();
