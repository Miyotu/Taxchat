// Right click on somebody in a conversation: their volume and "mute for me".
// Only this user hears the difference, nobody is told. Works on every element with
// data-voice-person="<user id>" (call tiles, participant list, voice channel, channel list).
(function () {
'use strict';

const NORMAL = 100;
const LIMIT = 200;
let menu = null;
let openFor = null;
let moderation = null;

function playback() {
    // The call page keeps its own player; in the main page it belongs to the voice channel.
    return typeof remoteAudio !== 'undefined' ? remoteAudio : window.voiceChannelManager?.remoteAudio;
}

function change(patch) {
    window.CallAudio.setUserVolume(openFor, patch);
    playback()?.refresh(openFor);
    mark();
    draw();
}

function build() {
    menu = document.createElement('div');
    menu.className = 'voice-user-menu hidden';
    menu.setAttribute('role', 'dialog');
    menu.innerHTML = `
        <strong class="voice-user-name"></strong>
        <label class="voice-user-volume">
            <span>Kullanıcı sesi <output></output></span>
            <input type="range" min="0" max="${LIMIT}" step="1" aria-label="Kullanıcı sesi">
        </label>
        <label class="voice-user-volume voice-user-share">
            <span>Yayın sesi <output></output></span>
            <input type="range" min="0" max="100" step="1" aria-label="Yayın sesi">
        </label>
        <button type="button" role="switch" class="voice-user-mute">${window.menuIcon('soundOff')}<span>Benim için sustur</span><i aria-hidden="true"></i></button>
        <button type="button" class="voice-user-reset">${window.menuIcon('undo')}Sesi sıfırla (%100)</button>
        <small>Yalnızca sen etkilenirsin.</small>
        <div class="voice-user-mod hidden">
            <h5>Yetkili</h5>
            <button type="button" role="switch" class="voice-user-mute" data-mod="mute">${window.menuIcon('micOff')}<span>Herkes için sustur</span><i aria-hidden="true"></i></button>
            <div class="voice-user-move"></div>
            <button type="button" class="voice-user-kick" data-mod="disconnect">${window.menuIcon('leave')}Sesten çıkar</button>
        </div>
    `;
    menu.querySelector('input').addEventListener('input', (event) => {
        const value = Number(event.target.value);
        change({ volume: (Math.abs(value - NORMAL) <= 3 ? NORMAL : value) / 100 }); // easy to find the middle
    });
    menu.querySelector('.voice-user-share input').addEventListener('input', (event) => {
        const key = window.CallAudio.shareKey(openFor);
        window.CallAudio.setUserVolume(key, { volume: Number(event.target.value) / 100 });
        playback()?.refresh(key);
        draw();
    });
    menu.querySelector('.voice-user-mute').addEventListener('click', () => {
        change({ muted: !window.CallAudio.getUserVolume(openFor).muted });
    });
    menu.querySelector('.voice-user-reset').addEventListener('click', () => change({ volume: 1 }));
    menu.querySelector('.voice-user-mod').addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (!button || !moderation) return;
        const { run, muted } = moderation;
        if (button.dataset.mod === 'mute') run(muted ? 'unmute' : 'mute');
        else if (button.dataset.mod === 'disconnect') run('disconnect');
        else run('move', Number(button.dataset.moveTo));
        close();
    });
    // Clicks in here must not reach the tile below or close the menu.
    menu.addEventListener('click', (event) => event.stopPropagation());
}

function draw() {
    const { volume, muted } = window.CallAudio.getUserVolume(openFor);
    const percent = Math.round(volume * 100);
    menu.querySelector('output').textContent = `%${percent}`;
    menu.querySelector('input').value = String(percent);
    menu.querySelector('.voice-user-mute').setAttribute('aria-checked', String(muted));
    menu.querySelector('.voice-user-reset').disabled = percent === NORMAL;
    menu.classList.toggle('is-muted', muted);
    const share = menu.querySelector('.voice-user-share');
    const sharePercent = Math.round(Math.min(1, window.CallAudio.getUserVolume(window.CallAudio.shareKey(openFor)).volume) * 100);
    share.classList.toggle('hidden', !playback()?.hasShareSound(openFor));
    share.querySelector('output').textContent = `%${sharePercent}`;
    share.querySelector('input').value = String(sharePercent);
}

// Only in a server's voice channel and only with the permission (server-features.js).
function drawModeration() {
    moderation = window.serverVoiceModeration?.(openFor) || null;
    const box = menu.querySelector('.voice-user-mod');
    box.classList.toggle('hidden', !moderation);
    if (!moderation) return;
    const mute = box.querySelector('[data-mod="mute"]');
    mute.classList.toggle('hidden', !moderation.mute);
    mute.setAttribute('aria-checked', String(moderation.muted));
    box.querySelector('[data-mod="disconnect"]').classList.toggle('hidden', !moderation.disconnect);
    const list = box.querySelector('.voice-user-move');
    list.classList.toggle('hidden', !moderation.channels.length);
    list.replaceChildren(...moderation.channels.map((channel) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.moveTo = channel.id;
        button.innerHTML = window.menuIcon('move');
        button.append(`${channel.name} kanalına taşı`);
        return button;
    }));
}

function close() {
    menu?.classList.add('hidden');
    openFor = null;
}

function open(target, x, y) {
    if (!menu) build();
    openFor = target.dataset.voicePerson;
    menu.querySelector('.voice-user-name').textContent = target.dataset.voiceName || 'Katılımcı';
    // Only the fullscreen element is visible while one is active.
    (document.fullscreenElement || document.body).appendChild(menu);
    draw();
    drawModeration();
    menu.classList.remove('hidden');
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
    menu.querySelector('input').focus({ preventScroll: true });
}

/** Shows on the tiles who is muted for me. */
function mark() {
    document.querySelectorAll('[data-voice-person]').forEach((element) => {
        const { volume, muted } = window.CallAudio.getUserVolume(element.dataset.voicePerson);
        element.classList.toggle('is-muted-for-me', muted || volume === 0);
    });
}

// First in line, so the channel menu does not open as well.
document.addEventListener('contextmenu', (event) => {
    if (menu?.contains(event.target)) return;
    const target = event.target.closest?.('[data-voice-person]');
    close();
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    open(target, event.clientX, event.clientY);
}, true);
document.addEventListener('pointerdown', (event) => {
    if (openFor && !menu.contains(event.target)) close();
}, true);
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openFor) close();
});
window.addEventListener('blur', close);
window.addEventListener('resize', close);

window.voiceUserMenu = { mark };
})();
