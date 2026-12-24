// Keeps a conversation going while the user moves around the app.
//
// DM and group calls run in a frame on top of the main page (call.html?embed=1). It can
// be minimised: the frame stays alive, only hidden, and a small bar shows the call.
// Server voice already lives in the main page (voice.js); it gets the same bar whenever
// its own controls are not on screen.
(function () {
'use strict';

const LOAD_LIMIT_MS = 20000;
const LEAVE_LIMIT_MS = 3000;

const bar = document.getElementById('call-bar');
const layer = document.getElementById('call-window');
const app = document.querySelector('.app-container');
const settingsFrame = document.getElementById('settings-frame');
if (!bar || !layer) return;

let frame = null;
let state = { phase: 'loading' }; // last 'aethro-call-state' of the frame
let minimized = false;
let barTimer = null;
let loadTimer = null;
let leaveTimer = null;

const el = (id) => document.getElementById(id);
const isLive = () => !!frame && state.phase !== 'ended';
const voice = () => (joinedVoiceChannelId() ? voiceManager() : null);

function callFrameUrl() {
    return window.location.protocol === 'file:' ? 'call.html?embed=1' : '/call?embed=1';
}

function send(message) {
    frame?.contentWindow?.postMessage(message, '*');
}

function command(name, extra = {}) {
    send({ type: 'aethro-call-command', command: name, ...extra });
}

function setMinimized(value) {
    minimized = !!frame && value;
    layer.classList.toggle('is-open', !!frame && !minimized);
    if (app) app.inert = !!frame && !minimized;
    if (frame && !minimized) frame.focus();
    else if (document.activeElement === frame) frame.blur();
    render();
}

/** Opens the call page for the call that was just stored. Check isBusy() first. */
function open() {
    remove();
    state = { phase: 'loading' };
    frame = document.createElement('iframe');
    frame.title = 'Arama';
    // '*' because file: pages (desktop app) never count as the same origin. The page's CSP
    // allows only our own pages in frames.
    frame.allow = 'microphone *; camera *; display-capture *; autoplay *; fullscreen *';
    frame.src = callFrameUrl();
    layer.appendChild(frame);
    loadTimer = setTimeout(() => {
        if (state.phase !== 'loading') return;
        remove();
        showToast('Arama ekranı açılamadı', 'error');
    }, LOAD_LIMIT_MS);
    setMinimized(false);
}

function remove() {
    clearTimeout(loadTimer);
    clearTimeout(leaveTimer);
    const had = !!frame;
    // Leaving the page hangs up (pagehide in call.js), so no call survives its frame.
    frame?.remove();
    frame = null;
    setMinimized(false);
    if (had) announce();
}

/** For the keys and the group call strip: a conversation began, changed or ended. */
function announce() {
    window.dispatchEvent(new Event('aethro:conversation'));
}

function leave() {
    if (!frame) return;
    if (state.phase === 'loading') {
        remove();
        return;
    }
    command('leave');
    const leaving = frame;
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => { if (frame === leaving && isLive()) remove(); }, LEAVE_LIMIT_MS);
}

function onCallState(next) {
    const joinedNow = next.joined && !state.joined;
    const changed = next.phase !== state.phase;
    state = next;
    clearTimeout(loadTimer);
    if (changed) announce();
    // One microphone, one conversation.
    if (joinedNow && voice()) {
        leaveServerVoice();
        showToast('Aramaya geçtin, ses kanalından ayrıldın', 'info');
    }
    if (state.phase === 'ended' && minimized) {
        const message = state.message || 'Arama sonlandı';
        remove();
        showToast(escapeHtml(message), 'info');
        return;
    }
    render();
}

// ---- The bar ----------------------------------------------------------------

function clock(startedAt) {
    const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const pad = (value) => String(value).padStart(2, '0');
    const hours = Math.floor(seconds / 3600);
    return `${hours ? `${hours}:` : ''}${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}

function onScreen(id) {
    return !!el(id)?.getClientRects().length;
}

function voiceControlsVisible() {
    if (!el('settings-modal')?.classList.contains('hidden')) return false;
    return onScreen('srv-voice-bar') || onScreen('vc-controls');
}

function barContent() {
    if (frame) {
        if (!minimized) return null;
        const status = {
            loading: 'Bağlanıyor…',
            incoming: 'Seni arıyor',
            outgoing: 'Aranıyor…',
            active: state.startedAt ? clock(state.startedAt) : 'Görüşmede'
        }[state.phase] || '';
        const people = state.isGroup && state.phase === 'active' ? ` · ${state.people} kişi` : '';
        return {
            name: state.name || 'Arama',
            status: `${state.isGroup ? 'Grup araması' : 'Arama'} · ${status}${people}${state.sharing ? ' · Ekranın paylaşılıyor' : ''}`,
            muted: state.muted,
            noise: state.noiseSuppression,
            controls: state.phase === 'active'
        };
    }
    const manager = voice();
    if (!manager || voiceControlsVisible()) return null;
    const info = joinedVoiceInfo || {};
    return {
        name: info.channel || manager.channelInfo?.name || 'Ses kanalı',
        status: `${info.server ? `${info.server} · ` : ''}Ses bağlandı · ${Math.max(1, manager.participants.size)} kişi${manager.isStreaming ? ' · Ekranın paylaşılıyor' : ''}`,
        muted: manager.isMuted,
        noise: manager.noiseSuppression,
        controls: true
    };
}

function setText(id, text) {
    const node = el(id);
    if (node && node.textContent !== text) node.textContent = text;
}

function render() {
    const content = barContent();
    bar.classList.toggle('hidden', !content);
    document.documentElement.classList.toggle('has-call-bar', !!content);
    if (content) {
        setText('call-bar-name', content.name);
        setText('call-bar-status', content.status);
        const mic = el('call-bar-mic');
        mic.classList.toggle('hidden', !content.controls);
        mic.classList.toggle('is-off', !!content.muted);
        mic.setAttribute('aria-pressed', String(!!content.muted));
        mic.title = content.muted ? 'Mikrofonu aç' : 'Mikrofonu kapat';
        mic.setAttribute('aria-label', mic.title);
        const noise = el('call-bar-noise');
        noise.classList.toggle('hidden', !content.controls);
        noise.classList.toggle('is-on', !!content.noise);
        noise.setAttribute('aria-pressed', String(!!content.noise));
        noise.title = `Gürültü engelleme: ${content.noise ? 'açık' : 'kapalı'}`;
    }
    // Also follows tab changes, which nobody announces.
    const needed = !!frame || !!voice();
    if (needed && !barTimer) barTimer = setInterval(render, 400);
    if (!needed && barTimer) {
        clearInterval(barTimer);
        barTimer = null;
    }
}

async function returnToConversation() {
    if (frame) {
        setMinimized(false);
        return;
    }
    closeSettingsModal();
    try {
        await openJoinedServerVoice();
    } catch (error) {
        showToast(escapeHtml(error.message || 'Ses kanalı açılamadı'), 'error');
    }
    render();
}

el('call-bar-info').addEventListener('click', returnToConversation);
el('call-bar-return').addEventListener('click', returnToConversation);
el('call-bar-mic').addEventListener('click', () => (frame ? command('mic') : voice()?.toggleMute()));
el('call-bar-leave').addEventListener('click', () => (frame ? leave() : leaveServerVoice()));
el('call-bar-noise').addEventListener('click', () => {
    if (frame) command('noise', { value: !state.noiseSuppression });
    else toggleServerNoiseSuppression();
});
el('vc-noise-btn')?.addEventListener('click', toggleServerNoiseSuppression);

function toggleServerNoiseSuppression() {
    const manager = voice();
    if (!manager) return;
    const value = !manager.noiseSuppression;
    manager.setNoiseSuppression(value);
    tellSettings('voiceNoiseSuppression', value);
}

// ---- Messages between the pages ---------------------------------------------

function tellSettings(key, value) {
    settingsFrame?.contentWindow?.postMessage({ type: 'aethro-voice-setting', key, value }, '*');
}

window.addEventListener('message', (event) => {
    const message = event.data;
    if (!message?.type) return;
    if (frame && event.source === frame.contentWindow) {
        if (message.type === 'aethro-call-state') onCallState(message);
        if (message.type === 'aethro-call-minimize') setMinimized(true);
        if (message.type === 'aethro-call-close') remove();
        if (message.type === 'aethro-voice-setting') tellSettings(message.key, message.value);
        if (message.type === 'aethro-voice-sound') window.VoiceSounds?.play(message.name);
        return;
    }
    if (!settingsFrame || event.source !== settingsFrame.contentWindow) return;
    if (message.type === 'aethro-theme') send({ type: 'aethro-theme', theme: message.theme });
    // Saved on the settings page: applies to the conversation that is going on.
    if (message.type === 'aethro-voice-setting' && message.key === 'voiceNoiseSuppression') {
        command('noise', { value: message.value, save: false });
        voice()?.setNoiseSuppression(message.value, false);
    }
    if (message.type === 'aethro-voice-setting' && message.key === 'voiceNoiseMode') {
        if (frame) command('noise-mode', { value: message.value });
        else voice()?.setNoiseMode(message.value);
    }
    if (message.type === 'aethro-voice-setting' && message.key === 'voicePushToTalk') {
        command('push-to-talk', { value: message.value });
        voice()?.setPushToTalk(message.value);
    }
});

window.addEventListener('aethro:voice-state', render);

window.callDock = {
    open,
    leave,
    isBusy: isLive,
    show: () => setMinimized(false),
    /** A key of voice-keys.js: 'talk', 'mute' or 'deafen'. */
    key(name, down) {
        const manager = frame ? null : voice();
        if (name === 'talk') {
            command('talk', { value: down });
            manager?.setTalking(down);
        } else if (down) {
            command(name === 'mute' ? 'mic' : 'deafen');
            if (name === 'mute') manager?.toggleMute();
            else manager?.toggleDeafen();
        }
    },
    /** Somebody has to know before the whole page is replaced (admin panel). */
    inConversation: () => isLive() || !!voice()
};
})();
