// Call.js - Voice/Video Call Logic
console.log('=== CALL.JS LOADED ===');

const API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;
const BASE_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com'
    : window.location.origin;
const DEFAULT_AVATAR = '../../assets/images/default-avatar.svg';
const SERVER_IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp|gif|svg)$/i;

// Inside the main page (call-dock.js) the call runs in a frame that can be minimised
// while the user goes on chatting. Opened on its own, this page works as before.
const callEmbedded = new URLSearchParams(window.location.search).has('embed') && window.parent !== window;

function tellCallHost(message) {
    if (callEmbedded) window.parent.postMessage(message, '*');
}

// State
let currentUser = null;
let currentCall = null;
let remoteUser = null;
let localStream = null; // what we send: microphone + camera
let callTimer = null;
let callDuration = 0;
let callStartedAt = 0;
let microphone = null;
let micMuted = false; // by the microphone button
let deafened = false;
let mutedByDeafen = false;
let pushToTalk = false;
let talking = false; // the push-to-talk key is down
let talkTimer = null;
let mesh = null; // PeerMesh: one connection per remote participant, 1:1 calls included
let remoteAudio = null;
let remoteAudioVolume = 1;
let preferredSpeakerId = '';
let callBusy = { camera: false, screen: false };
let socketWasDown = false;
const speakingWatchers = new Map();
const callParticipants = new Map(); // userId -> { id, displayName, avatarUrl }
// userId -> { camera, screen: MediaStreamTrack, state: { muted, camera, screen } }
const remoteMedia = new Map();
let presenters = []; // remote userIds who are sharing, newest last

let callPhase = 'loading'; // 'incoming' | 'outgoing' | 'active' | 'ended'
let endedMessage = '';

/** What the bar outside this frame shows. */
function publishCallState() {
    tellCallHost({
        type: 'aethro-call-state',
        phase: callPhase,
        joined: !!currentCall?.joined && !currentCall.over,
        name: remoteUser?.displayName || '',
        isGroup: isGroupMode(),
        people: callParticipants.size + 1,
        muted: micMuted,
        deafened,
        sharing: !!screenStream,
        noiseSuppression: !!document.getElementById('noise-toggle')?.classList.contains('active'),
        startedAt: callPhase === 'active' ? callStartedAt : null,
        message: endedMessage
    });
}

function setupCallHost() {
    if (!callEmbedded) return;
    document.documentElement.classList.add('call-embedded');
    document.getElementById('minimize-call-btn')?.addEventListener('click', () => {
        if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        tellCallHost({ type: 'aethro-call-minimize' });
    });
    window.addEventListener('message', (event) => {
        if (event.source !== window.parent) return;
        const { type, command, value } = event.data || {};
        if (type === 'aethro-theme') {
            document.getElementById('theme-style').href = `../css/themes/${encodeURIComponent(event.data.theme)}.css?v=20261205.1`;
            return;
        }
        if (type !== 'aethro-call-command') return;
        if (command === 'mic') toggleMicrophone();
        if (command === 'deafen') toggleDeafen();
        if (command === 'talk') setTalking(!!value);
        if (command === 'push-to-talk') setPushToTalk(!!value);
        if (command === 'noise') applyNoiseSuppression(!!value, event.data.save !== false);
        if (command === 'leave') leaveFromHost();
    });
}

/** The leave button of the bar: hangs up, cancels or declines, whichever fits. */
function leaveFromHost() {
    if (!currentCall || currentCall.over) closeWindow();
    else if (callPhase === 'incoming' && !currentCall.joined) declineCall();
    else if (callPhase === 'outgoing') cancelCall();
    else endCall();
}

function isGroupMode() {
    return !!(currentCall?.isGroupCall);
}

function isSelfId(userId) {
    const a = normalizePeerId(userId);
    const b = normalizePeerId(currentUser?.id);
    return a != null && b != null && a === b;
}

function toParticipant(user) {
    if (!user) return null;
    const rawId = user.id ?? user.userId;
    if (rawId == null || rawId === '') return null;
    // Normalize id so socket numbers/strings don't create duplicate map entries.
    const id = typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number(rawId) : rawId;
    return {
        id,
        displayName: user.displayName || user.display_name || user.username || 'Katılımcı',
        avatarUrl: getAvatarUrl(user.avatarUrl || user.avatar_url) || DEFAULT_AVATAR
    };
}

function upsertCallParticipant(user) {
    const p = toParticipant(user);
    if (!p || isSelfId(p.id)) return null;
    callParticipants.set(p.id, p);
    return p;
}

function removeCallParticipant(userId) {
    userId = normalizePeerId(userId);
    if (userId == null) return;
    callParticipants.delete(userId);
    remoteMedia.delete(userId);
    presenters = presenters.filter((id) => id !== userId);
    stopSpeakingMonitor(`remote-${userId}`);
    mesh?.drop(userId);
    remoteAudio?.stop(userId);
    document.getElementById(`remote-tile-${userId}`)?.remove();
    document.getElementById(`screen-tile-${userId}`)?.remove();
    updateStreamHeader();
    updateVideoGridLayout();
    applyOutgoingVideoQuality();
}

function updateVideoGridLayout() {
    const grid = elements.videoGrid || document.getElementById('video-grid');
    if (!grid) return;
    const total = callParticipants.size + 1; // + local
    grid.classList.toggle('multiparty', total > 2);
    grid.dataset.participantCount = String(total);
    applyStageLayout();
}

// --- Stage / grid layout ----------------------------------------------------
// Grid mode: every tile is 16:9 and the column count is chosen so tiles are as
// large as possible. Stage mode: one focused item (a screen share or a pinned
// participant) fills #stage-focus; the rest sit in a scrolling side column.
const GRID_GAP = 10;
let pinnedTileId = null;          // participant the user clicked to focus
let autoFocusScreen = true;       // put a new screen share on stage automatically
let dynamicTileSeq = 0;
let stageResizeObserver = null;
let layoutFrame = 0;

function isTileVisible(tile) {
    return !!tile && !tile.classList.contains('hidden');
}

function currentFocusId() {
    if (pinnedTileId) {
        const pinned = document.getElementById(pinnedTileId);
        if (isTileVisible(pinned)) return pinnedTileId;
        pinnedTileId = null;
    }
    if (!autoFocusScreen) return null;
    // The newest share of someone else comes first, our own only when nobody else shares.
    for (const id of [...presenters].reverse()) {
        if (isTileVisible(document.getElementById(`screen-tile-${id}`))) return `screen-tile-${id}`;
    }
    return isTileVisible(document.getElementById('screen-share-view')) ? 'screen-share-view' : null;
}

function resumeTileVideos(tile) {
    tile?.querySelectorAll('video').forEach((video) => {
        if (video.srcObject) video.play().catch(() => {});
    });
}

function insertTileSorted(tile) {
    const grid = elements.videoGrid || document.getElementById('video-grid');
    if (!grid || !tile) return;
    const order = Number(tile.dataset.order || 500);
    const next = [...grid.children].find((child) => Number(child.dataset.order || 500) > order);
    if (next) grid.insertBefore(tile, next);
    else grid.appendChild(tile);
}

function applyStageLayout() {
    const area = document.getElementById('main-video-area');
    const focusSlot = document.getElementById('stage-focus');
    if (!area || !focusSlot) return;
    const focusId = currentFocusId();

    [...focusSlot.children].forEach((child) => {
        if (child.id !== focusId) {
            insertTileSorted(child);
            resumeTileVideos(child);
        }
    });
    if (focusId) {
        const focused = document.getElementById(focusId);
        if (focused && focused.parentElement !== focusSlot) {
            focusSlot.appendChild(focused);
            resumeTileVideos(focused);
        }
    }
    area.classList.toggle('is-stage', !!focusId);
    scheduleGridLayout();
}

function scheduleGridLayout() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(() => {
        layoutFrame = 0;
        layoutVideoGrid();
    });
}

function layoutVideoGrid() {
    const grid = elements.videoGrid || document.getElementById('video-grid');
    const area = document.getElementById('main-video-area');
    if (!grid || !area) return;
    if (area.classList.contains('is-stage')) {
        grid.style.removeProperty('--tile-w');
        return;
    }
    const tiles = [...grid.children].filter((tile) => tile.classList.contains('video-tile') && isTileVisible(tile));
    const count = Math.max(tiles.length, 1);
    const width = grid.clientWidth;
    const height = grid.clientHeight;
    if (!width || !height) return;

    let best = 0;
    for (let cols = 1; cols <= count; cols += 1) {
        const rows = Math.ceil(count / cols);
        const byWidth = (width - GRID_GAP * (cols - 1)) / cols;
        const byHeight = ((height - GRID_GAP * (rows - 1)) / rows) * (16 / 9);
        best = Math.max(best, Math.min(byWidth, byHeight));
    }
    grid.style.setProperty('--tile-w', `${Math.max(120, Math.floor(best))}px`);
}

function initStageLayout() {
    const area = document.getElementById('main-video-area');
    if (!area || area.dataset.stageReady) return;
    area.dataset.stageReady = '1';

    if (window.ResizeObserver) {
        stageResizeObserver = new ResizeObserver(() => scheduleGridLayout());
        stageResizeObserver.observe(area);
    } else {
        window.addEventListener('resize', scheduleGridLayout);
    }

    // Click a tile to put it on stage; click the stage again to go back to the grid.
    area.addEventListener('click', (event) => {
        const tile = event.target.closest('.video-tile');
        if (!tile || !tile.id) return;
        const focused = currentFocusId();
        if (tile.id === focused) {
            pinnedTileId = null;
            autoFocusScreen = false;
        } else {
            pinnedTileId = tile.id;
            autoFocusScreen = true;
        }
        applyStageLayout();
    });

    area.addEventListener('dblclick', (event) => {
        if (!event.target.closest('.video-tile')) return;
        toggleStageFullscreen();
    });
}

function toggleStageFullscreen() {
    const area = document.getElementById('main-video-area');
    if (!area) return;
    if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
    } else {
        area.requestFullscreen?.().catch((error) => console.warn('Fullscreen failed:', error));
    }
}

function getTileForUser(userId) {
    const id = normalizePeerId(userId);
    return id == null ? null : document.getElementById(`remote-tile-${id}`);
}

function ensureRemoteTile(userId, displayName, avatarUrl) {
    const grid = elements.videoGrid || document.getElementById('video-grid');
    if (!grid) return null;
    userId = normalizePeerId(userId);

    let tile = document.getElementById(`remote-tile-${userId}`);
    if (tile) {
        const nameEl = tile.querySelector('.tile-name');
        const avatarEl = tile.querySelector('img.remote-avatar-dyn');
        if (nameEl && displayName) nameEl.textContent = tile.dataset.voiceName = displayName;
        if (avatarEl && avatarUrl) avatarEl.src = avatarUrl;
        return tile;
    }

    tile = document.createElement('div');
    tile.className = 'video-tile remote-dyn';
    tile.id = `remote-tile-${userId}`;
    tile.dataset.voicePerson = String(userId); // voice-user-menu.js
    tile.dataset.voiceName = displayName || 'Katılımcı';
    dynamicTileSeq += 1;
    tile.dataset.order = String(10 + dynamicTileSeq);
    tile.innerHTML = `
        <video id="remote-video-${userId}" autoplay playsinline muted></video>
        <div class="video-placeholder" id="remote-placeholder-${userId}">
            <div class="avatar-wrapper">
                <img class="remote-avatar-dyn" alt="Avatar">
            </div>
        </div>
        <div class="tile-live-badge">YAYINDA</div>
        <div class="tile-info">
            <span class="tile-name"></span>
            <div class="tile-indicators">
                <svg class="indicator muted-indicator hidden" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-label="Mikrofon kapalı"><path d="M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z"/></svg>
            </div>
        </div>
    `;
    // Names come from other users: set as text, never as HTML.
    tile.querySelector('.tile-name').textContent = displayName || 'Katılımcı';
    const avatarImg = tile.querySelector('img.remote-avatar-dyn');
    avatarImg.onerror = () => { avatarImg.onerror = null; avatarImg.src = DEFAULT_AVATAR; };
    avatarImg.src = avatarUrl || DEFAULT_AVATAR;
    insertTileSorted(tile);
    updateVideoGridLayout();
    return tile;
}

function normalizePeerId(userId) {
    if (userId == null || userId === '') return null;
    return typeof userId === 'string' && /^\d+$/.test(userId) ? Number(userId) : userId;
}

// --- Signal addressing ------------------------------------------------------
// Servers that predate targeted routing broadcast offer/answer/ICE to the whole
// call room. Stamping the recipient into the payload (forwarded verbatim by every
// server) lets receivers drop signals that are not meant for them.
function stampSignalRecipient(payload, toUserId) {
    return { ...payload, _to: normalizePeerId(toUserId), _from: normalizePeerId(currentUser?.id) };
}

/** Returns the signal without its stamp, or null when it is addressed to somebody else. */
function openSignal(payload) {
    if (!payload || typeof payload !== 'object') return null;
    const { _to, _from, ...signal } = payload;
    return _to == null || isSelfId(_to) ? signal : null;
}

// --- Connections and remote media -------------------------------------------
function ensureMesh() {
    if (mesh) return mesh;
    remoteAudio = new window.RemoteAudio((userId) => mesh?.audioLevel(userId));
    remoteAudio.set({ volume: remoteAudioVolume, sinkId: preferredSpeakerId, muted: deafened });
    const callId = () => currentCall?.id;
    mesh = new window.PeerMesh({
        selfId: () => currentUser?.id,
        canSignal: () => !!callId() && !!window.socketManager?.connected,
        sendOffer: (to, offer) => window.socketManager.sendOffer(callId(), stampSignalRecipient(offer, to), to),
        sendAnswer: (to, answer) => window.socketManager.sendAnswer(callId(), stampSignalRecipient(answer, to), to),
        sendIce: (to, candidate) => window.socketManager.sendIceCandidate(callId(), stampSignalRecipient(candidate, to), to),
        onTrack: handleRemoteTrack,
        onState: (userId, state) => {
            const media = mediaOf(userId);
            if (state.screen && !media.state.screen) playCallSound('share');
            remoteAudio?.setSharing(userId, !!state.screen && !!state.screenAudio);
            media.direct = true; // comes from the peer itself: outranks the server's relay
            media.state = { ...media.state, ...state };
            renderRemoteMedia(userId);
        },
        onConnection: (userId, state) => {
            getTileForUser(userId)?.classList.toggle('is-connecting', state !== 'connected');
            if (state === 'connected') {
                renderRemoteMedia(userId);
                applyOutgoingVideoQuality();
                announceLocalMediaState();
            }
        }
    });
    syncLocalTracks();
    mesh.setState(localMediaState());
    return mesh;
}

function mediaOf(userId) {
    const id = normalizePeerId(userId);
    if (!remoteMedia.has(id)) remoteMedia.set(id, { camera: null, screen: null, direct: false, state: {} });
    return remoteMedia.get(id);
}

function localMediaState() {
    return {
        muted: micMuted,
        camera: !!localCameraTrack(),
        screen: !!screenStream,
        screenAudio: shareAudio.on
    };
}

function localCameraTrack() {
    return localStream?.getVideoTracks?.().find((track) => track.readyState === 'live') || null;
}

async function syncLocalTracks() {
    if (!mesh) return;
    await Promise.all([
        mesh.setTrack('audio', microphone?.track || null),
        mesh.setTrack('camera', localCameraTrack()),
        mesh.setTrack('screen', screenStream?.getVideoTracks?.()[0] || null),
        mesh.setTrack('screenAudio', shareAudio.track)
    ]);
}

/** Adds somebody to the call. offer=true when we were in the call before them. */
function addCallParticipant(user, offer) {
    const known = callParticipants.has(normalizePeerId(user?.id));
    const participant = upsertCallParticipant(user);
    // The first one is covered by showActiveCall().
    if (participant && !known && offer && currentCall?.active) playCallSound('join');
    if (!participant || !currentCall?.id || !microphone?.track) return;
    ensureRemoteTile(participant.id, participant.displayName, participant.avatarUrl);
    (currentCall.seen ||= new Set()).add(participant.id);
    ensureMesh().connect(participant.id, offer);
    updateParticipantsList();
}

function handleRemoteTrack(userId, kind, track) {
    if (!callParticipants.has(userId)) {
        upsertCallParticipant({ id: userId, displayName: 'Katılımcı' });
        ensureRemoteTile(userId, 'Katılımcı', DEFAULT_AVATAR);
    }
    if (kind === 'audio') {
        remoteAudio.play(userId, track);
        startSpeakingMonitor(`remote-${userId}`, `remote-tile-${userId}`, () => mesh?.audioLevel(userId));
        return;
    }
    if (kind === 'screenAudio') {
        remoteAudio.playShare(userId, track);
        return;
    }
    mediaOf(userId)[kind] = track;
    track.onunmute = track.onmute = track.onended = () => renderRemoteMedia(userId);
    renderRemoteMedia(userId);
}

function showTrack(video, track) {
    if (!video) return;
    if (!track) {
        if (video.srcObject) video.srcObject = null;
        return;
    }
    if (video.srcObject?.getVideoTracks?.()[0] !== track) {
        video.srcObject = new MediaStream([track]);
        playMediaElement(video, '📹 Video');
    }
}

// Draws one participant from what they say they send. Clients with a single video
// line (older desktop, mobile) put the share on the camera line.
function renderRemoteMedia(userId) {
    const id = normalizePeerId(userId);
    const tile = getTileForUser(id);
    if (!tile) return;
    const media = mediaOf(id);
    const legacy = !!mesh?.isLegacy(id);
    const sharing = !!media.state.screen;
    const screenTrack = sharing ? (legacy ? media.camera : media.screen) : null;
    const cameraOn = media.state.camera ?? (!!media.camera && !media.camera.muted);
    const cameraTrack = cameraOn && !(legacy && sharing) ? media.camera : null;

    showTrack(tile.querySelector('video'), cameraTrack);
    tile.querySelector('.video-placeholder')?.classList.toggle('hidden', !!cameraTrack);
    tile.classList.toggle('is-muted', !!media.state.muted);
    tile.classList.toggle('is-presenting', sharing);

    let screenTile = document.getElementById(`screen-tile-${id}`);
    if (sharing) {
        if (!screenTile) screenTile = createScreenTile(id);
        screenTile.querySelector('.tile-name').textContent = `${callParticipants.get(id)?.displayName || 'Katılımcı'} · Ekran`;
        showTrack(screenTile.querySelector('video'), screenTrack);
        if (!presenters.includes(id)) {
            presenters.push(id);
            autoFocusScreen = true;
        }
    } else {
        screenTile?.remove();
        presenters = presenters.filter((other) => other !== id);
    }
    updateStreamHeader();
    updateParticipantsList();
}

function createScreenTile(userId) {
    const tile = document.createElement('div');
    tile.className = 'video-tile screen-tile';
    tile.id = `screen-tile-${userId}`;
    tile.dataset.voicePerson = String(userId);
    tile.dataset.voiceName = callParticipants.get(userId)?.displayName || 'Katılımcı';
    tile.dataset.order = '1';
    tile.innerHTML = `
        <video autoplay playsinline muted></video>
        <div class="tile-live-badge">CANLI</div>
        <div class="tile-info"><span class="tile-name"></span></div>
    `;
    insertTileSorted(tile);
    return tile;
}

// DOM Elements
let screens = {};
let elements = {};

function normalizeServerAssetPath(value, fallbackDir = '') {
    const rawPath = String(value || '').trim();
    if (!rawPath) return '';

    let normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    normalized = normalized.replace(/^api\/+/i, '');

    const cleanFallbackDir = fallbackDir.replace(/^\/+|\/+$/g, '');
    if (cleanFallbackDir && !normalized.includes('/') && SERVER_IMAGE_FILE_PATTERN.test(normalized)) {
        normalized = `${cleanFallbackDir}/${normalized}`;
    }

    return normalized ? `/${normalized}` : '';
}

function shouldRewriteAssetHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return !host
        || host.startsWith('.')
        || host === 'aethrowire.com'
        || host === 'api.aethrowire.com'
        || host.endsWith('.aethrowire.com');
}

function resolveServerAssetUrl(url, fallbackDir = '') {
    if (!url) return '';
    const value = String(url).trim();
    if (!value) return '';
    if (value.startsWith('data:') || value.startsWith('blob:') || value.startsWith('file:')) return value;
    if (/^[A-Za-z]:[\\/]/.test(value)) {
        return `file:///${value.replace(/\\/g, '/')}`;
    }

    if (value.startsWith('//')) {
        const protocolRelativePath = value.replace(/^\/+/, '');
        if (!protocolRelativePath.includes('/') || /^api\//i.test(protocolRelativePath) || /^avatars\//i.test(protocolRelativePath)) {
            const assetPath = normalizeServerAssetPath(protocolRelativePath, fallbackDir);
            return assetPath ? `${BASE_URL}${assetPath}` : '';
        }

        try {
            const parsed = new URL(`https:${value}`);
            if (shouldRewriteAssetHost(parsed.hostname)) {
                const assetPath = normalizeServerAssetPath(parsed.pathname, fallbackDir);
                return assetPath ? `${BASE_URL}${assetPath}${parsed.search || ''}` : BASE_URL;
            }
            return `https:${value}`;
        } catch (e) {
            const assetPath = normalizeServerAssetPath(protocolRelativePath, fallbackDir);
            return assetPath ? `${BASE_URL}${assetPath}` : '';
        }
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
        try {
            const parsed = new URL(value);
            if (shouldRewriteAssetHost(parsed.hostname)) {
                const assetPath = normalizeServerAssetPath(parsed.pathname, fallbackDir);
                return assetPath ? `${BASE_URL}${assetPath}${parsed.search || ''}` : BASE_URL;
            }
        } catch (e) {
            const fallbackPath = value.replace(/^https?:\/\/\.?[^/]*\/?/i, '');
            const assetPath = normalizeServerAssetPath(fallbackPath || value, fallbackDir);
            return assetPath ? `${BASE_URL}${assetPath}` : '';
        }
        return value;
    }

    const assetPath = normalizeServerAssetPath(value, fallbackDir);
    return assetPath ? `${BASE_URL}${assetPath}` : '';
}

// Helper: Get avatar URL
function getAvatarUrl(url) {
    if (!url || url === DEFAULT_AVATAR || /^(\.\.\/|data:|blob:)/.test(String(url))) return url || DEFAULT_AVATAR;
    return resolveServerAssetUrl(url, 'avatars') || DEFAULT_AVATAR;
}

async function ensureCallSocketReady() {
    if (window.socketManager?.isConnected?.()) {
        return true;
    }

    try {
        const socket = await window.socketManager?.connect?.();
        return !!socket && window.socketManager?.isConnected?.();
    } catch (error) {
        console.error('Call socket connection failed:', error);
        return false;
    }
}

// Helper: Format duration
function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function playMediaElement(element, label, retries = 2) {
    if (!element) return;

    const attemptPlay = (remainingRetries) => {
        const playPromise = element.play();
        if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(error => {
                const message = String(error?.message || '');
                const interrupted = error?.name === 'AbortError' || message.includes('interrupted by a new load request');
                if (interrupted && remainingRetries > 0) {
                    setTimeout(() => attemptPlay(remainingRetries - 1), 150);
                    return;
                }
                console.warn(`${label} auto-play failed:`, error);
            });
        }
    };

    setTimeout(() => attemptPlay(retries), 0);
}

function stopSpeakingMonitor(key) {
    const watcher = speakingWatchers.get(key);
    if (!watcher) return;
    clearInterval(watcher.timer);
    document.getElementById(watcher.tileId)?.classList.remove('speaking');
    speakingWatchers.delete(key);
}

/** Green ring: lights up as soon as the level passes, stays on through short pauses. */
function startSpeakingMonitor(key, tileId, level) {
    stopSpeakingMonitor(key);
    let quietTicks = 0;
    const timer = setInterval(() => {
        const tile = document.getElementById(tileId);
        if (!tile) return;
        if ((level() || 0) >= window.CallAudio.SPEAKING_LEVEL && !tile.classList.contains('is-muted')) {
            quietTicks = 0;
            tile.classList.add('speaking');
        } else if (tile.classList.contains('speaking') && (++quietTicks >= 5 || tile.classList.contains('is-muted'))) {
            tile.classList.remove('speaking');
        }
    }, 100);
    speakingWatchers.set(key, { timer, tileId });
}

function monitorLocalSpeaking() {
    startSpeakingMonitor('local', 'local-tile', () => (microphone?.track?.enabled ? microphone.voiceLevel() : 0));
}

function teardownSpeakingMonitors() {
    Array.from(speakingWatchers.keys()).forEach(stopSpeakingMonitor);
}

// Initialize
async function init() {
    console.log('=== CALL.JS INIT ===');
    
    // Cache DOM elements
    cacheElements();
    setupCallHost();
    
    // Hide loading
    hideLoading();
    
    try {
        // Get current user
        currentUser = await window.electronAPI.store.get('user');
        if (!currentUser) {
            if (callEmbedded) tellCallHost({ type: 'aethro-call-close' });
            else window.electronAPI.navigate('login');
            return;
        }
        
        // Connect socket
        await window.socketManager.connect();
        
        // Setup listeners
        setupEventListeners();
        setupSocketListeners();
        
        // Check for call data
        await checkCallData();
        
    } catch (error) {
        console.error('Init error:', error);
        showError('Başlatma hatası: ' + error.message);
    }
}

// Cache DOM elements
function cacheElements() {
    screens = {
        incoming: document.getElementById('incoming-call'),
        outgoing: document.getElementById('outgoing-call'),
        active: document.getElementById('active-call'),
        ended: document.getElementById('call-ended')
    };
    
    elements = {
        // Incoming
        callerAvatar: document.getElementById('caller-avatar'),
        callerName: document.getElementById('caller-name'),
        incomingCallType: document.getElementById('incoming-call-type'),
        
        // Outgoing
        calleeAvatar: document.getElementById('callee-avatar'),
        calleeName: document.getElementById('callee-name'),
        outgoingStatus: document.getElementById('outgoing-call-status'),
        
        // Active - Discord style
        localVideo: document.getElementById('local-video'),
        callTimer: document.getElementById('call-timer'),
        localPlaceholder: document.getElementById('local-placeholder'),
        localAvatar: document.getElementById('local-avatar'),
        
        // Screen share
        screenShareVideo: document.getElementById('screen-share-video'),
        screenShareView: document.getElementById('screen-share-view'),
        screenShareLabel: document.getElementById('screen-share-label'),
        screenShareUser: document.getElementById('screen-share-user'),
        streamInfo: document.getElementById('stream-info'),
        
        // Participants strip
        participantsStrip: document.getElementById('participants-strip'),
        videoGrid: document.getElementById('video-grid'),
        
        // Ended
        endedText: document.getElementById('ended-text'),
        endedDuration: document.getElementById('ended-duration'),
        endedAvatar: document.getElementById('ended-avatar')
    };
}

// Hide loading screen
function hideLoading() {
    const loading = document.getElementById('call-loading');
    if (loading) loading.style.display = 'none';
}

// Check for incoming/outgoing call data
async function checkCallData() {
    // Check outgoing call first
    const outgoingCall = await window.electronAPI.store.get('outgoingCall');
    if (outgoingCall) {
        console.log('Found outgoing call:', outgoingCall);
        await window.electronAPI.store.delete('outgoingCall');
        startOutgoingCall(outgoingCall);
        return;
    }
    
    // Check incoming call
    const incomingCall = await window.electronAPI.store.get('incomingCall');
    if (incomingCall) {
        console.log('Found incoming call:', incomingCall);
        await window.electronAPI.store.delete('incomingCall');
        if (incomingCall.join) {
            joinOngoingCall(incomingCall);
            return;
        }
        showIncomingCall(incomingCall);
        return;
    }
    
    // No call data
    showError('Arama verisi bulunamadı');
}

// Setup button event listeners
function setupEventListeners() {
    // Title bar
    document.getElementById('minimize-btn')?.addEventListener('click', () => {
        window.electronAPI.window.minimize();
    });
    document.getElementById('maximize-btn')?.addEventListener('click', () => {
        window.electronAPI.window.maximize();
    });
    document.getElementById('close-btn')?.addEventListener('click', async () => {
        if (currentCall?.id && !currentCall.joined && !currentCall.over) {
            // Still ringing: closing the window means no.
            const told = window.socketManager.declineCall(currentCall.id);
            showCallEnded('Arama reddedildi');
            await told;
        } else if (!currentCall?.over) {
            endCall();
        }
        window.electronAPI.window.close();
    });
    
    // Incoming call buttons
    document.getElementById('accept-call-btn')?.addEventListener('click', acceptCall);
    document.getElementById('decline-call-btn')?.addEventListener('click', declineCall);
    
    // Outgoing call buttons
    document.getElementById('cancel-call-btn')?.addEventListener('click', cancelCall);
    
    // Active call buttons
    document.getElementById('toggle-mic-btn')?.addEventListener('click', toggleMicrophone);
    document.getElementById('toggle-deafen-btn')?.addEventListener('click', toggleDeafen);
    document.getElementById('share-audio-toggle')?.addEventListener('click', toggleShareAudio);
    document.getElementById('toggle-camera-btn')?.addEventListener('click', toggleCamera);
    document.getElementById('toggle-screen-share-btn')?.addEventListener('click', toggleScreenShare);
    document.getElementById('toggle-participants-btn')?.addEventListener('click', toggleParticipantsPanel);
    document.getElementById('end-call-btn')?.addEventListener('click', endCall);
    
    // Dropdown toggles - btn-arrow elementleri
    document.getElementById('mic-dropdown-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleDropdown('mic-dropdown');
    });
    document.getElementById('camera-dropdown-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleDropdown('camera-dropdown');
    });
    document.getElementById('screen-dropdown-btn')?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleDropdown('screen-dropdown');
    });
    document.getElementById('more-options-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleDropdown('more-dropdown');
    });
    
    // Close dropdowns when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.control-dropdown') && !e.target.closest('.btn-arrow') && !e.target.closest('#more-options-btn')) {
            closeAllDropdowns();
        }
    });
    
    // Tiles: click = focus on stage, double click = fullscreen (see initStageLayout)
    initStageLayout();
    document.getElementById('fullscreen-btn')?.addEventListener('click', toggleStageFullscreen);
    
    // Participants panel close
    document.getElementById('close-participants-btn')?.addEventListener('click', () => {
        document.getElementById('participants-panel')?.classList.add('hidden');
        document.getElementById('toggle-participants-btn')?.classList.remove('active');
        scheduleGridLayout();
    });
    
    // More options dropdown items
    document.getElementById('noise-suppression-toggle')?.addEventListener('click', toggleNoiseSuppression);
    document.getElementById('echo-cancel-toggle')?.addEventListener('click', toggleEchoCancellation);
    document.getElementById('stats-toggle')?.addEventListener('click', toggleStats);
    
    // Stream + camera quality change
    document.getElementById('stream-quality-select')?.addEventListener('change', updateStreamQuality);
    document.getElementById('stream-fps-select')?.addEventListener('change', updateStreamQuality);
    document.getElementById('camera-resolution-select')?.addEventListener('change', updateCameraQuality);
    document.getElementById('camera-fps-select')?.addEventListener('change', updateCameraQuality);
    loadQualityPreferences();
    
    // Ended call buttons
    document.getElementById('call-again-btn')?.addEventListener('click', callAgain);
    document.getElementById('close-call-btn')?.addEventListener('click', closeWindow);
    
    // Load media devices
    loadMediaDevices();
}

// Setup socket event listeners
function setupSocketListeners() {
    // Call initiated (we started a call)
    window.socketManager.on('call-initiated', (data) => {
        console.log('📞 Call initiated:', data);
        if (!currentCall) return;
        currentCall.id = data.callId;
        if (data.isGroupCall) currentCall.isGroupCall = true;
        if (currentCall.cancelled) window.socketManager.endCall(data.callId);
    });

    // Called again while the previous call's end screen is still open
    window.socketManager.on('incoming-call', (data) => {
        // Embedded, the main page opens a fresh frame for it.
        if (currentCall?.over && !callEmbedded) showIncomingCall(data);
    });

    // Somebody joined (or the server confirmed that we did)
    window.socketManager.on('call-accepted', (data) => {
        console.log('📞 Call accepted:', data);
        if (!isCurrentCall(data.callId) || currentCall.over || !currentCall.joined) return;
        stopRingtone();
        if (data.isGroupCall) currentCall.isGroupCall = true;
        const user = data.user;
        if (user && !isSelfId(user.id)) {
            if (!isGroupMode()) remoteUser = toParticipant(user);
            addCallParticipant(user, true); // we were here first
        }
        if (callParticipants.size > 0) showActiveCall();
    });

    // Everybody who is already in the call (received by the one who joins)
    window.socketManager.on('call-participants', (data) => {
        console.log('📞 Call participants list:', data);
        if (!isCurrentCall(data.callId) || currentCall.over) return;
        if (data.isGroupCall) currentCall.isGroupCall = true;
        const present = data.participants || [];
        if (currentCall.resync) {
            // Back after a dropped connection: whoever left meanwhile is still on our screen.
            currentCall.resync = false;
            const ids = new Set(present.map((user) => normalizePeerId(user.id)));
            const gone = [...callParticipants.keys()].filter((id) => !ids.has(id));
            gone.forEach(removeCallParticipant);
            if (gone.length && !present.length) {
                endBecauseAlone();
                return;
            }
        }
        present.forEach((user) => addCallParticipant(user, false));
        if (callParticipants.size > 0) showActiveCall();
    });

    // After a dropped connection the server may have taken us out of the call: join again.
    window.socketManager.on('connection-status', (status) => {
        if (!status?.connected) {
            socketWasDown = true;
            return;
        }
        if (socketWasDown && currentCall?.id && currentCall.joined && !currentCall.over) {
            currentCall.resync = true;
            window.socketManager.acceptCall(currentCall.id);
            announceLocalMediaState();
        } else if (socketWasDown && currentCall?.id && !currentCall.joined && !currentCall.over) {
            checkStillRinging();
        }
        socketWasDown = false;
    });

    // The call was gone before we could join it
    window.socketManager.on('socket-error', (error) => {
        if (/call not found/i.test(error?.message || '') && currentCall?.joined && !currentCall.over) {
            showCallEnded('Arama sona ermiş');
        }
    });

    // Call declined
    window.socketManager.on('call-declined', (data) => {
        console.log('📞 Call declined:', data);
        if (!isCurrentCall(data.callId)) return;
        // In group calls one person declining shouldn't end the whole conference.
        if (isGroupMode()) return;
        showCallEnded('Arama reddedildi');
    });
    
    // Call ended
    window.socketManager.on('call-ended', (data) => {
        console.log('📞 Call ended:', data);
        if (!isCurrentCall(data.callId)) return;
        const reasons = { declined: 'Kimse aramaya katılmadı', expired: 'Arama sona ermiş', elsewhere: 'Arama başka bir cihazda yanıtlandı' };
        // Answered on another device: only the ringing windows stop.
        if (data.reason === 'elsewhere' && currentCall.joined) return;
        showCallEnded(reasons[data.reason] || data.message || 'Arama sonlandırıldı');
    });
    
    // Call timeout
    window.socketManager.on('call-timeout', (data) => {
        console.log('📞 Call timeout:', data);
        if (!isCurrentCall(data.callId)) return;
        // Don't kill a live group conference if someone already joined.
        if (callParticipants.size > 0) return;
        showCallEnded('Arama yanıtlanmadı');
    });
    
    // Participant left
    window.socketManager.on('participant-left', (data) => {
        console.log('📞 Participant left:', data);
        if (!isCurrentCall(data.callId)) return;

        const leftId = normalizePeerId(data.userId);
        if (!currentCall.joined) {
            // Still ringing: only the caller hanging up matters.
            if (!isGroupMode()) showCallEnded('Arayan vazgeçti');
            return;
        }
        if (!callParticipants.has(leftId)) return;
        removeCallParticipant(leftId);
        if (callParticipants.size) playCallSound('leave');
        updateParticipantsList();
        if (callParticipants.size === 0) {
            endBecauseAlone();
        }
    });

    // WebRTC signalling
    window.socketManager.on('offer', async (data) => {
        const offer = openSignal(data.offer);
        const from = normalizePeerId(data.fromUserId);
        if (!offer || from == null || isSelfId(from) || !isCurrentCall(data.callId) || !currentCall.joined || currentCall.over) return;
        if (!callParticipants.has(from)) addCallParticipant({ id: from, displayName: 'Katılımcı' }, false);
        mesh?.handleOffer(from, offer);
    });
    window.socketManager.on('webrtc-answer', (data) => {
        const answer = openSignal(data.answer);
        if (answer && isCurrentCall(data.callId)) mesh?.handleAnswer(data.fromUserId, answer);
    });
    window.socketManager.on('ice-candidate', (data) => {
        const candidate = openSignal(data.candidate);
        if (candidate && isCurrentCall(data.callId)) mesh?.handleIce(data.fromUserId, candidate);
    });

    // State relayed by the server: needed for clients without a state channel.
    const relayed = (data, patch) => {
        const id = normalizePeerId(data?.userId);
        if (id == null || isSelfId(id) || !callParticipants.has(id)) return;
        const media = mediaOf(id);
        if (media.direct) return;
        Object.assign(media.state, patch);
        renderRemoteMedia(id);
    };
    window.socketManager.on('screen-share-started', (data) => relayed(data, { screen: true }));
    window.socketManager.on('screen-share-stopped', (data) => relayed(data, { screen: false }));
    window.socketManager.on('audio-toggled', (data) => relayed(data, { muted: !!data?.isMuted }));
    window.socketManager.on('video-toggled', (data) => relayed(data, { camera: !data?.isVideoOff }));
}

function endBecauseAlone() {
    window.socketManager.endCall(currentCall.id); // nobody left: close it on the server too
    showCallEnded(isGroupMode() ? 'Tüm katılımcılar ayrıldı' : 'Karşı taraf aramadan ayrıldı');
}

// Check if event is for current call
function isCurrentCall(callId) {
    if (!currentCall) return false;
    if (!callId) return true; // No callId means apply to current
    return String(currentCall.id) === String(callId);
}

// ============ OUTGOING CALL ============

async function startOutgoingCall(callData) {
    console.log('📞 Starting outgoing call:', callData);
    
    const { targetUser, type: callType, conversationId, isGroupCall, groupName, targetUserIds } = callData;
    
    // Grup araması mı kontrol et
    if (isGroupCall && targetUserIds?.length > 0) {
        // Grup araması
        currentCall = {
            targetUserIds: targetUserIds,
            callType: callType || 'voice',
            conversationId,
            isInitiator: true,
            joined: true,
            isGroupCall: true
        };
        
        // UI'da grup bilgisi göster
        remoteUser = {
            id: null,
            displayName: groupName || 'Grup Araması',
            avatarUrl: DEFAULT_AVATAR
        };
        
        // Update UI
        if (elements.calleeAvatar) elements.calleeAvatar.src = DEFAULT_AVATAR;
        if (elements.calleeName) elements.calleeName.textContent = `${groupName || 'Grup'} (${targetUserIds.length} kişi)`;
        if (elements.outgoingStatus) elements.outgoingStatus.textContent = 'Grup aranıyor...';
        
        // Show outgoing screen
        showScreen('outgoing');
        
        await placeCall(currentCall, () => window.socketManager.initiateGroupCall(targetUserIds, callType || 'voice', conversationId));
        return;
    }
    
    // Özel arama (1-1)
    if (!targetUser?.id) {
        showError('Kullanıcı bilgisi eksik');
        return;
    }
    
    // Store call info
    currentCall = {
        targetUserId: targetUser.id,
        callType: callType || 'voice',
        conversationId,
        isInitiator: true,
        joined: true
    };
    
    // Store remote user
    remoteUser = {
        id: targetUser.id,
        displayName: targetUser.displayName || targetUser.display_name || targetUser.username || 'Kullanıcı',
        avatarUrl: getAvatarUrl(targetUser.avatarUrl || targetUser.avatar_url)
    };
    
    // Update UI
    if (elements.calleeAvatar) elements.calleeAvatar.src = remoteUser.avatarUrl;
    if (elements.calleeName) elements.calleeName.textContent = remoteUser.displayName;
    if (elements.outgoingStatus) elements.outgoingStatus.textContent = 'Aranıyor...';
    
    // Show outgoing screen
    showScreen('outgoing');
    
    await placeCall(currentCall, () => window.socketManager.initiateCall(targetUser.id, callType || 'voice', conversationId));
}

/** Opens our media, then rings the others, unless the call was cancelled meanwhile. */
async function placeCall(call, ring) {
    const stale = () => currentCall !== call || !!call.over;
    try {
        const stream = await getMedia(call);
        if (!stream) return;
        localStream = stream;
        if (elements.localVideo) elements.localVideo.srcObject = stream;

        const ready = await ensureCallSocketReady();
        if (stale()) return;
        if (!ready) {
            showError('Arama sunucusuna bağlanılamadı');
            return;
        }
        ring();
        playRingtone();
    } catch (error) {
        console.error('Error starting call:', error);
        if (!stale()) showError('Medya erişimi başarısız');
    }
}

function cancelCall() {
    console.log('📞 Cancelling call');
    if (currentCall?.id) window.socketManager.endCall(currentCall.id);
    else if (currentCall) currentCall.cancelled = true; // the id is still on its way
    showCallEnded('Arama iptal edildi');
}

// ============ INCOMING CALL ============

const RING_LIMIT_MS = 65000; // the server gives up after 60 s

function showIncomingCall(callData) {
    console.log('📞 Showing incoming call:', callData);
    
    // Store call info
    currentCall = {
        id: callData.callId,
        callerId: callData.caller?.id || callData.callerId,
        callType: callData.callType || 'voice',
        conversationId: callData.conversationId || null,
        isInitiator: false,
        isGroupCall: !!callData.isGroupCall
    };
    
    // Store remote user (caller)
    remoteUser = {
        id: callData.caller?.id || callData.callerId,
        displayName: callData.caller?.displayName || callData.caller?.display_name || callData.caller?.username || 'Arayan',
        avatarUrl: getAvatarUrl(callData.caller?.avatarUrl || callData.caller?.avatar_url)
    };

    callParticipants.clear();

    // Update UI
    if (elements.callerAvatar) elements.callerAvatar.src = remoteUser.avatarUrl;
    if (elements.callerName) elements.callerName.textContent = remoteUser.displayName;
    if (elements.incomingCallType) {
        const groupLabel = currentCall.isGroupCall ? 'Grup ' : '';
        elements.incomingCallType.textContent = currentCall.callType === 'video'
            ? `${groupLabel}Görüntülü Arama`
            : `${groupLabel}Sesli Arama`;
    }
    
    // Show incoming screen
    showScreen('incoming');
    
    // Play ringtone
    playRingtone();

    checkStillRinging();
    const call = currentCall;
    setTimeout(() => {
        if (currentCall === call && !call.joined) showCallEnded('Arama yanıtlanmadı');
    }, RING_LIMIT_MS);
}

// The caller may have hung up while this page was loading or the connection was down.
async function checkStillRinging() {
    const call = currentCall;
    if (!await ensureCallSocketReady()) return;
    const ringing = await window.socketManager.isCallRinging(call.id);
    if (ringing === false && currentCall === call && !call.joined) showCallEnded('Arayan vazgeçti');
}

/** A group call that is going on already (group-calls.js): straight in, without ringing. */
function joinOngoingCall(data) {
    currentCall = {
        id: data.callId,
        callType: data.callType || 'voice',
        conversationId: data.conversationId || null,
        isInitiator: false,
        isGroupCall: true
    };
    remoteUser = { id: null, displayName: data.groupName || 'Grup araması', avatarUrl: data.groupAvatarUrl ? getAvatarUrl(data.groupAvatarUrl) : DEFAULT_AVATAR };
    acceptCall();
}

async function acceptCall() {
    console.log('📞 Accepting call');
    stopRingtone();
    if (!currentCall || currentCall.joined) return;
    const call = currentCall;
    call.joined = true;
    const acceptBtn = document.getElementById('accept-call-btn');
    if (acceptBtn) acceptBtn.disabled = true;

    try {
        // Microphone first: people connect to us as soon as the server announces us.
        const stream = await getMedia(call);
        if (!stream) return;
        localStream = stream;
        const ready = await ensureCallSocketReady();
        if (currentCall !== call || call.over) return;
        if (!ready) {
            showError('Arama sunucusuna bağlanılamadı');
            return;
        }
        showActiveCall();
        window.socketManager.acceptCall(call.id);
    } catch (error) {
        console.error('Error accepting call:', error);
        if (currentCall === call && !call.over) showError('Medya erişimi başarısız');
    } finally {
        if (acceptBtn) acceptBtn.disabled = false;
    }
}

async function declineCall() {
    console.log('📞 Declining call');
    stopRingtone();
    if (!currentCall || currentCall.over) return;
    currentCall.over = true;
    // Leaving the page at once could drop the message and the caller would ring on.
    if (currentCall.id) await window.socketManager.declineCall(currentCall.id);
    closeWindow();
}

// ============ ACTIVE CALL ============

function showActiveCall() {
    if (currentCall?.active) {
        updateParticipantsList();
        return;
    }
    console.log('📞 Showing active call');
    currentCall.active = true;
    playCallSound('join');
    if (pushToTalk) window.CallAudio.pushToTalkHint().then(showCallNotice);

    const localAvatarUrl = getAvatarUrl(currentUser?.avatarUrl || currentUser?.avatar_url) || DEFAULT_AVATAR;
    if (elements.localAvatar) {
        elements.localAvatar.onerror = () => {
            elements.localAvatar.onerror = null;
            elements.localAvatar.src = DEFAULT_AVATAR;
        };
        elements.localAvatar.src = localAvatarUrl;
    }

    showScreen('active');
    updateCameraUI(!!localCameraTrack());
    updateMicrophoneUI();
    monitorLocalSpeaking();
    startCallTimer();
    updateParticipantsList();
}

function endCall() {
    console.log('📞 Ending call');
    if (currentCall?.id) {
        window.socketManager.endCall(currentCall.id);
    }
    showCallEnded('Arama sonlandırıldı');
}

// ============ CALL ENDED ============

function showCallEnded(message = 'Arama Sonlandı') {
    if (currentCall?.over) return;
    console.log('📞 Call ended:', message);

    stopRingtone();
    if (currentCall?.active) playCallSound('leave');
    const others = [...callParticipants.keys()];
    if (currentCall) {
        currentCall.over = true;
        currentCall.others = others;
    }
    cleanup();

    // Update UI
    if (elements.endedText) elements.endedText.textContent = message;
    if (elements.endedDuration) elements.endedDuration.textContent = `Süre: ${formatDuration(callDuration)}`;
    if (elements.endedAvatar) elements.endedAvatar.src = remoteUser?.avatarUrl || DEFAULT_AVATAR;
    const againBtn = document.getElementById('call-again-btn');
    if (againBtn) againBtn.textContent = canRejoinCall() ? 'Aramaya Geri Dön' : 'Tekrar Ara';

    // Show ended screen
    endedMessage = message;
    showScreen('ended');
}

/** We left a group call that others are still in. */
function canRejoinCall() {
    return !!(currentCall?.over && currentCall.isGroupCall && currentCall.id && currentCall.others?.length);
}

function showError(message) {
    showCallEnded(message);
}

function callAgain() {
    if (!currentCall) return;
    if (canRejoinCall()) {
        const { id, callType, conversationId, targetUserIds } = currentCall;
        currentCall = { id, callType, conversationId, targetUserIds, isInitiator: false, isGroupCall: true };
        acceptCall();
        return;
    }
    const groupTargets = currentCall.targetUserIds || [...(currentCall.seen || [])];
    if (currentCall.isGroupCall && groupTargets.length) {
        startOutgoingCall({
            isGroupCall: true,
            targetUserIds: groupTargets,
            groupName: remoteUser?.displayName,
            type: currentCall.callType,
            conversationId: currentCall.conversationId
        });
    } else if (remoteUser?.id) {
        startOutgoingCall({
            targetUser: remoteUser,
            type: currentCall.callType,
            conversationId: currentCall.conversationId
        });
    }
}

function closeWindow() {
    cleanup();
    if (callEmbedded) tellCallHost({ type: 'aethro-call-close' });
    else window.electronAPI.navigate('main');
}

// ============ MEDIA CONTROLS ============

function toggleMicrophone() {
    if (!microphone?.track) return;
    micMuted = !micMuted;
    mutedByDeafen = false;
    // Talking without hearing anyone is never what the button press meant.
    if (!micMuted && deafened) {
        deafened = false;
        remoteAudio?.set({ muted: false });
    }
    playCallSound(micMuted ? 'mute' : 'unmute');
    publishMicrophone();
}

function toggleDeafen() {
    if (!microphone?.track) return;
    deafened = !deafened;
    if (deafened && !micMuted) micMuted = mutedByDeafen = true;
    else if (!deafened && mutedByDeafen) micMuted = mutedByDeafen = false;
    remoteAudio?.set({ muted: deafened });
    playCallSound(deafened ? 'deafen' : 'undeafen');
    publishMicrophone();
}

function publishMicrophone() {
    updateMicrophoneUI();
    emitMediaState('audio');
    updateParticipantsList();
}

function setPushToTalk(enabled) {
    pushToTalk = enabled;
    setTalking(false, 0);
}

function setTalking(down, delay = window.CallAudio.TALK_RELEASE_MS) {
    clearTimeout(talkTimer);
    if (!down && delay) {
        talkTimer = setTimeout(() => setTalking(false, 0), delay); // the last syllable
        return;
    }
    talking = down;
    applyMicrophoneState();
}

function applyMicrophoneState() {
    if (microphone?.track) microphone.track.enabled = !micMuted && (!pushToTalk || talking);
}

/** The main page plays it when we are its frame, which is gone right after hanging up. */
function playCallSound(name) {
    if (deafened && ['join', 'leave', 'share'].includes(name) && !currentCall?.over) return;
    if (callEmbedded) tellCallHost({ type: 'aethro-voice-sound', name });
    else window.VoiceSounds?.play(name);
}

function updateMicrophoneUI() {
    applyMicrophoneState();
    const muted = micMuted;
    const deafenBtn = document.getElementById('toggle-deafen-btn');
    deafenBtn?.classList.toggle('muted', deafened);
    deafenBtn?.setAttribute('aria-pressed', String(deafened));
    document.getElementById('toggle-mic-btn')?.classList.toggle('muted', muted);
    document.getElementById('local-tile')?.classList.toggle('is-muted', muted);
    publishCallState();
}

function emitMediaState(kind) {
    const state = localMediaState();
    mesh?.setState(state);
    const socket = window.socketManager?.socket;
    if (!socket || !currentCall?.id || currentCall.over) return;
    if (kind === 'audio') {
        socket.emit('call:toggle-audio', { callId: currentCall.id, isMuted: state.muted });
    } else {
        socket.emit('call:toggle-video', { callId: currentCall.id, isVideoOff: !state.camera && !state.screen });
        if (state.screen) socket.emit('call:screen-share-start', { callId: currentCall.id });
    }
}

function announceLocalMediaState() {
    emitMediaState('audio');
    emitMediaState('video');
}

async function toggleCamera() {
    if (!localStream || callBusy.camera) return;
    callBusy.camera = true;
    try {
        if (localCameraTrack()) {
            localStream.getVideoTracks().forEach((track) => {
                track.stop();
                localStream.removeTrack(track);
            });
            await syncLocalTracks();
            updateCameraUI(false);
        } else {
            await addCameraTrack();
        }
    } finally {
        callBusy.camera = false;
    }
}

async function addCameraTrack() {
    try {
        // First check if we have permission
        const permissionStatus = await navigator.permissions.query({ name: 'camera' }).catch(() => null);
        
        if (permissionStatus && permissionStatus.state === 'denied') {
            console.error('Camera permission denied');
            showCallNotice('Kamera izni verilmedi. Lütfen tarayıcı ayarlarından kamera iznini etkinleştirin.');
            return;
        }
        
        const call = currentCall;
        const videoStream = await navigator.mediaDevices.getUserMedia({ video: getCameraConstraints() });
        const videoTrack = videoStream.getVideoTracks()[0];
        if (!videoTrack || !localStream || currentCall !== call || call.over) {
            videoStream.getTracks().forEach((track) => track.stop()); // the call ended meanwhile
            return;
        }
        videoTrack.onended = () => {
            // Unplugged, or taken by the system.
            if (!localStream?.getVideoTracks().includes(videoTrack)) return;
            localStream.removeTrack(videoTrack);
            syncLocalTracks();
            updateCameraUI(false);
        };
        localStream.addTrack(videoTrack);
        await syncLocalTracks();
        updateCameraUI(true);
        await applyOutgoingVideoQuality();
        console.log('Camera track added successfully');
    } catch (error) {
        console.error('Error adding camera:', error);
        
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
            showCallNotice('Kamera izni verilmedi. Lütfen sistem ayarlarından kamera iznini etkinleştirin.');
        } else if (error.name === 'NotFoundError') {
            showCallNotice('Kamera bulunamadı. Lütfen bir kamera bağlayın.');
        } else {
            showCallNotice('Kamera açılırken bir hata oluştu: ' + error.message);
        }
    }
}

function updateCameraUI(isOn) {
    document.getElementById('toggle-camera-btn')?.classList.toggle('muted', !isOn);
    elements.localPlaceholder?.classList.toggle('hidden', isOn);
    showTrack(elements.localVideo, isOn ? localCameraTrack() : null);
    emitMediaState('video');
    scheduleGridLayout();
}

// Screen share state
let screenStream = null;
const shareAudio = new window.ShareAudio({
    onChange: publishShareAudio,
    onProblem: (text) => showCallNotice(text)
});

async function publishShareAudio() {
    updateShareAudioUI();
    await syncLocalTracks();
    mesh?.setState(localMediaState());
}

function toggleShareAudio() {
    if (screenStream) shareAudio.toggle();
    else {
        window.ShareAudio.wanted = !window.ShareAudio.wanted; // for the next share
        updateShareAudioUI();
    }
}

function updateShareAudioUI() {
    const on = screenStream ? shareAudio.on : window.ShareAudio.wanted;
    document.getElementById('share-audio-switch')?.classList.toggle('active', on);
    document.getElementById('share-audio-toggle')?.setAttribute('aria-checked', String(on));
    updateStreamHeader();
}

async function toggleScreenShare() {
    if (callBusy.screen) return;
    callBusy.screen = true;
    try {
        if (screenStream) await stopScreenShare();
        else if (window.ShareAudio.inBrowser) await shareFromBrowser();
        else await showScreenPicker();
    } catch (error) {
        console.error('Screen share failed:', error);
        if (window.ShareAudio.inBrowser) {
            showCallNotice(error?.name === 'NotSupportedError'
                ? 'Bu tarayıcı ekran paylaşımını desteklemiyor.'
                : 'Ekran paylaşılamadı. Başka bir ekran veya sekme deneyin.');
        }
    } finally {
        callBusy.screen = false;
    }
}

async function stopScreenShare() {
    if (!screenStream) return;
    screenStream.getTracks().forEach((track) => track.stop());
    screenStream = null;
    shareAudio.stop();
    updateScreenShareUI();
    window.socketManager.socket?.emit('call:screen-share-stop', { callId: currentCall?.id });
    emitMediaState('video');
    await syncLocalTracks();
    await applyOutgoingVideoQuality();
}

// Our own share: a tile for ourselves, next to our camera tile.
function updateScreenShareUI() {
    const live = !!screenStream;
    const btn = document.getElementById('toggle-screen-share-btn');
    btn?.classList.toggle('active', live);
    btn?.classList.toggle('screen-sharing', live);
    btn?.querySelector('.icon-on')?.classList.toggle('hidden', live);
    btn?.querySelector('.icon-off')?.classList.toggle('hidden', !live);
    document.getElementById('local-tile')?.classList.toggle('is-presenting', live);
    showTrack(elements.screenShareVideo, screenStream?.getVideoTracks()[0] || null);
    elements.screenShareView?.classList.toggle('hidden', !live);
    updateShareAudioUI();
    updateParticipantsList();
}

// Show screen picker dialog (sources + stream quality, Discord style)
function escapeCallText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
}

async function showScreenPicker() {
    let sources = [];
    try {
        sources = await window.electronAPI.getDesktopSources();
    } catch (error) {
        console.error('Error loading screen sources:', error);
    }
    if (currentCall?.over) return false; // ended while the list was loading
    if (!sources || sources.length === 0) {
        console.error('No screen sources available');
        return false;
    }

    document.querySelector('.screen-picker-modal')?.remove();
    const screensList = sources.filter((source) => String(source.id).startsWith('screen:'));
    const windowsList = sources.filter((source) => !String(source.id).startsWith('screen:'));
    let activeTab = screensList.length ? 'screens' : 'windows';
    let selectedId = null;
    const draft = { height: streamQualitySettings.height, frameRate: streamQualitySettings.frameRate };

    const modal = document.createElement('div');
    modal.className = 'screen-picker-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.innerHTML = `
        <div class="screen-picker-content">
            <div class="screen-picker-header">
                <h3>Ekran paylaş</h3>
                <button class="modal-close" type="button" data-action="cancel" aria-label="Kapat">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>
                </button>
            </div>
            <div class="screen-picker-tabs" role="tablist">
                <button class="screen-picker-tab" type="button" data-tab="screens">Ekranlar (${screensList.length})</button>
                <button class="screen-picker-tab" type="button" data-tab="windows">Uygulamalar (${windowsList.length})</button>
            </div>
            <div class="screen-picker-grid" id="screen-picker-grid"></div>
            <div class="screen-picker-footer">
                <div class="screen-picker-quality">
                    <div>
                        <label>Çözünürlük</label>
                        <div class="quality-chips" data-kind="height">
                            ${[720, 1080, 1440, 2160].map((h) => `<button class="quality-chip" type="button" data-value="${h}">${h === 2160 ? '4K' : `${h}p`}</button>`).join('')}
                        </div>
                    </div>
                    <div>
                        <label>Kare hızı</label>
                        <div class="quality-chips" data-kind="frameRate">
                            ${[15, 30, 60].map((fps) => `<button class="quality-chip" type="button" data-value="${fps}">${fps} FPS</button>`).join('')}
                        </div>
                    </div>
                </div>
                ${window.ShareAudio.desktop ? `<label class="share-audio-choice"><input type="checkbox" ${window.ShareAudio.wanted ? 'checked' : ''}><span>Sesi de paylaş<small></small></span></label>` : ''}
                <div class="screen-picker-actions">
                    <button class="picker-btn" type="button" data-action="cancel">İptal</button>
                    <button class="picker-btn primary" type="button" data-action="start" disabled>Yayına başla</button>
                </div>
            </div>
        </div>
    `;

    const grid = modal.querySelector('#screen-picker-grid');
    const startBtn = modal.querySelector('[data-action="start"]');

    const renderSources = () => {
        const list = activeTab === 'screens' ? screensList : windowsList;
        modal.querySelectorAll('.screen-picker-tab').forEach((tab) => {
            tab.classList.toggle('active', tab.dataset.tab === activeTab);
        });
        const hint = modal.querySelector('.share-audio-choice small');
        if (hint) {
            hint.textContent = activeTab === 'screens'
                ? 'Bilgisayarın sesi gider, aramadaki sesler gitmez.'
                : 'Yalnızca seçtiğin uygulamanın sesi gider.';
        }
        grid.innerHTML = list.length
            ? list.map((source) => `
                <button class="screen-picker-item${source.id === selectedId ? ' selected' : ''}" type="button" data-source-id="${escapeCallText(source.id)}">
                    <img src="${escapeCallText(source.thumbnail)}" alt="">
                    <span>${escapeCallText(source.name)}</span>
                </button>
            `).join('')
            : '<p class="dropdown-hint">Paylaşılabilecek kaynak bulunamadı.</p>';
    };

    const renderQuality = () => {
        modal.querySelectorAll('.quality-chips').forEach((group) => {
            const current = draft[group.dataset.kind];
            group.querySelectorAll('.quality-chip').forEach((chip) => {
                chip.classList.toggle('active', Number(chip.dataset.value) === current);
            });
        });
    };

    renderSources();
    renderQuality();
    document.body.appendChild(modal);

    return new Promise((resolve) => {
        const close = (result) => {
            document.removeEventListener('keydown', onKey);
            modal.remove();
            resolve(result);
        };
        const start = async () => {
            if (!selectedId) return;
            const [width, height] = STREAM_RESOLUTIONS[draft.height] || STREAM_RESOLUTIONS[1080];
            streamQualitySettings = { width, height, frameRate: draft.frameRate };
            const qualitySelect = document.getElementById('stream-quality-select');
            const fpsSelect = document.getElementById('stream-fps-select');
            if (qualitySelect) qualitySelect.value = String(height);
            if (fpsSelect) fpsSelect.value = String(draft.frameRate);
            saveQualityPreferences();
            const sourceId = selectedId;
            const audioChoice = modal.querySelector('.share-audio-choice input');
            if (audioChoice) window.ShareAudio.wanted = audioChoice.checked;
            close(true);
            await startScreenShare(sourceId);
        };
        const onKey = (event) => {
            if (event.key === 'Escape') close(false);
            if (event.key === 'Enter' && selectedId) start();
        };
        document.addEventListener('keydown', onKey);

        modal.addEventListener('click', (event) => {
            if (event.target === modal) return close(false);
            const action = event.target.closest('[data-action]')?.dataset.action;
            if (action === 'cancel') return close(false);
            if (action === 'start') return start();

            const tab = event.target.closest('.screen-picker-tab');
            if (tab) {
                activeTab = tab.dataset.tab;
                renderSources();
                return;
            }
            const chip = event.target.closest('.quality-chip');
            if (chip) {
                draft[chip.parentElement.dataset.kind] = Number(chip.dataset.value);
                renderQuality();
                return;
            }
            const item = event.target.closest('.screen-picker-item');
            if (item) {
                selectedId = item.dataset.sourceId;
                startBtn.disabled = false;
                renderSources();
            }
        });
        modal.addEventListener('dblclick', (event) => {
            const item = event.target.closest('.screen-picker-item');
            if (!item) return;
            selectedId = item.dataset.sourceId;
            start();
        });
    });
}

// Capture a screen/window. Monitors differ in size, orientation and scaling, so
// strict min/max limits can make Chromium refuse one monitor ("could not start
// video source") while another works. Try progressively looser constraints;
// the stream quality is applied afterwards with applyConstraints anyway.
async function captureDesktopSource(sourceId, quality) {
    const attempts = [
        { maxWidth: quality.width, maxHeight: quality.height, maxFrameRate: quality.frameRate },
        { maxFrameRate: quality.frameRate },
        {}
    ];
    let lastError = null;
    for (const limits of attempts) {
        try {
            return await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, ...limits } }
            });
        } catch (error) {
            lastError = error;
            console.warn('Desktop capture attempt failed:', sourceId, limits, error?.name, error?.message);
        }
    }
    throw lastError || new Error('Ekran yakalanamadı');
}

/** Browsers show a picker of their own. */
async function shareFromBrowser() {
    const call = currentCall;
    const stream = await window.ShareAudio.captureInBrowser(streamQualitySettings);
    if (stream) await publishScreenShare(call, stream, { track: stream.getAudioTracks()[0] || null });
}

async function startScreenShare(sourceId) {
    const quality = streamQualitySettings || { width: 1920, height: 1080, frameRate: 30 };
    const call = currentCall;
    let stream;
    try {
        stream = await captureDesktopSource(sourceId, quality);
    } catch (captureError) {
        console.error('Screen capture failed:', captureError);
        showCallNotice('Bu ekran paylaşılamadı (' + (captureError?.name || 'hata') + '). Başka bir ekran veya pencere deneyin.');
        return;
    }
    await publishScreenShare(call, stream, { sourceId });
}

async function publishScreenShare(call, stream, audioSource) {
    if (!call || currentCall !== call || call.over) {
        stream.getTracks().forEach((track) => track.stop()); // the call ended while picking
        return;
    }
    screenStream = stream;
    autoFocusScreen = true;
    stream.getVideoTracks()[0].onended = () => {
        if (screenStream === stream) stopScreenShare();
    };
    updateScreenShareUI();
    await syncLocalTracks();
    emitMediaState('video');
    playCallSound('share');
    await applyStreamQualityToActiveShare();
    if (screenStream !== stream) return;
    await shareAudio.start(audioSource, window.ShareAudio.wanted || !!audioSource.track);
    await publishShareAudio();
}

// --- Screen share header ---------------------------------------------------
function updateStreamHeader() {
    const names = presenters.map((id) => callParticipants.get(id)?.displayName || 'Katılımcı');
    // No Turkish suffix guessing ("Alice'nın"): use a neutral phrase instead.
    let text = '';
    if (screenStream && names.length) text = `Sen ve ${names.join(', ')} ekran paylaşıyor`;
    else if (screenStream) text = 'Ekranını paylaşıyorsun';
    else if (names.length) text = `${names.join(', ')} ekranını paylaşıyor`;
    document.getElementById('screen-share-label')?.classList.toggle('hidden', !text);
    elements.streamInfo?.classList.toggle('hidden', !text);
    if (elements.screenShareUser) elements.screenShareUser.textContent = text;
    const qualityDisplay = document.getElementById('stream-quality');
    if (qualityDisplay) {
        qualityDisplay.textContent = screenStream ? `${localStreamQualityText()}${shareAudio.on ? '' : ' · sessiz'}` : '';
        qualityDisplay.classList.toggle('hidden', !screenStream);
    }
}

function localStreamQualityText() {
    const q = streamQualitySettings || { height: 1080, frameRate: 30 };
    return `${q.height}p ${q.frameRate} FPS`;
}

// Toggle participants panel
function toggleParticipantsPanel() {
    const panel = document.getElementById('participants-panel');
    panel?.classList.toggle('hidden');
    document.getElementById('toggle-participants-btn')?.classList.toggle('active', !panel?.classList.contains('hidden'));
    scheduleGridLayout();
    
    // Update participants list
    updateParticipantsList();
}

// Update participants list
function updateParticipantsList() {
    const list = document.getElementById('participants-list');
    const countBadge = document.getElementById('participants-count');
    
    if (!list) return;
    
    const participants = [];
    
    if (currentUser) {
        participants.push({
            id: currentUser.id,
            name: 'Sen',
            avatar: getAvatarUrl(currentUser.avatarUrl || currentUser.avatar_url),
            isSelf: true
        });
    }

    for (const p of callParticipants.values()) {
        participants.push({ id: p.id, name: p.displayName, avatar: p.avatarUrl, isSelf: false });
    }

    // Update count badges
    if (countBadge) {
        countBadge.textContent = participants.length;
    }
    const panelCount = document.getElementById('participants-panel-count');
    if (panelCount) panelCount.textContent = String(participants.length);

    list.innerHTML = participants.map((p) => {
        const live = p.isSelf ? !!screenStream : presenters.includes(p.id);
        const muted = p.isSelf
            ? document.getElementById('local-tile')?.classList.contains('is-muted')
            : getTileForUser(p.id)?.classList.contains('is-muted');
        return `
            <div class="participant-item ${p.isSelf ? 'self' : ''}"${p.isSelf ? '' : ` data-voice-person="${escapeCallText(p.id)}" data-voice-name="${escapeCallText(p.name || 'Katılımcı')}"`}>
                <div class="avatar avatar-sm">
                    <img src="${escapeCallText(p.avatar || DEFAULT_AVATAR)}" alt="">
                </div>
                <span class="participant-name">${escapeCallText(p.name || 'Katılımcı')}</span>
                ${muted ? '<span class="participant-badge" title="Mikrofon kapalı">🔇</span>' : ''}
                ${live ? '<span class="participant-badge live">CANLI</span>' : ''}
                ${p.isSelf ? '<span class="participant-badge">Sen</span>' : ''}
            </div>
        `;
    }).join('');

    window.voiceUserMenu?.mark();
    updateVideoGridLayout();
    publishCallState();
}

// Dropdown functions
function toggleDropdown(dropdownId) {
    const dropdown = document.getElementById(dropdownId);
    const isHidden = dropdown?.classList.contains('hidden');
    
    // Close all dropdowns first
    closeAllDropdowns();
    
    // Toggle this dropdown
    if (isHidden) {
        dropdown?.classList.remove('hidden');
    }
}

function closeAllDropdowns() {
    document.querySelectorAll('.control-dropdown').forEach(dropdown => {
        dropdown.classList.add('hidden');
    });
}

async function toggleNoiseSuppression() {
    await applyNoiseSuppression(!document.getElementById('noise-toggle')?.classList.contains('active'));
}

async function applyNoiseSuppression(enabled, save = true) {
    await applyMicrophoneProcessing('noise-toggle', 'noiseSuppression', 'voiceNoiseSuppression', enabled, save);
}

// Noise suppression switches on the spot. Chromium applies the echo setting only when
// a microphone is opened, so that one reopens it.
async function applyMicrophoneProcessing(toggleId, option, storeKey, enabled, save) {
    document.getElementById(toggleId)?.classList.toggle('active', enabled);
    if (save) {
        window.CallAudio.saveVoicePreference(storeKey, enabled);
        tellCallHost({ type: 'aethro-voice-setting', key: storeKey, value: enabled });
    }
    publishCallState();
    try {
        await microphone?.change({ [option]: enabled });
    } catch (error) {
        console.warn('Microphone processing change failed:', error);
    }
}

async function toggleEchoCancellation() {
    const enabled = !document.getElementById('echo-toggle')?.classList.contains('active');
    await applyMicrophoneProcessing('echo-toggle', 'echoCancellation', 'voiceEchoCancellation', enabled, true);
}

// Toggle stats display
let statsInterval = null;
function toggleStats() {
    if (statsInterval) {
        clearInterval(statsInterval);
        statsInterval = null;
        // Remove stats display
        document.getElementById('stats-overlay')?.remove();
    } else {
        // Create stats overlay
        const overlay = document.createElement('div');
        overlay.id = 'stats-overlay';
        overlay.style.cssText = `
            position: fixed;
            top: 50px;
            left: 10px;
            background: rgba(0,0,0,0.8);
            color: #0f0;
            font-family: monospace;
            font-size: 12px;
            padding: 10px;
            border-radius: 4px;
            z-index: 2000;
        `;
        document.body.appendChild(overlay);
        
        statsInterval = setInterval(async () => {
            let html = '<strong>Bağlantı</strong><br>';
            const mic = microphone?.level();
            html += `mikrofon: ${mic == null ? 'ölçülemiyor' : `%${(mic * 100).toFixed(1)}`}<br>`;
            for (const [userId, pc] of mesh?.connections() || []) {
                html += `<br>${escapeCallText(callParticipants.get(userId)?.displayName || userId)}: ${pc.connectionState}<br>`;
                const stats = await pc.getStats();
                stats.forEach((report) => {
                    if (report.type === 'inbound-rtp') html += `gelen ${report.kind}: ${Math.round((report.bytesReceived || 0) / 1024)} KB<br>`;
                    if (report.type === 'outbound-rtp') html += `giden ${report.kind}: ${Math.round((report.bytesSent || 0) / 1024)} KB<br>`;
                });
            }
            overlay.innerHTML = html;
        }, 1000);
    }
    closeAllDropdowns();
}

// --- Video quality -----------------------------------------------------------
const STREAM_RESOLUTIONS = { 720: [1280, 720], 1080: [1920, 1080], 1440: [2560, 1440], 2160: [3840, 2160] };
const CAMERA_RESOLUTIONS = { 360: [640, 360], 480: [854, 480], 720: [1280, 720], 1080: [1920, 1080] };
const QUALITY_STORE_KEY = 'aethrowire.callQuality';

let streamQualitySettings = { width: 1920, height: 1080, frameRate: 30 };
let cameraQualitySettings = { width: 1280, height: 720, frameRate: 30 };
let preferredCameraId = null;

function loadQualityPreferences() {
    try {
        const saved = JSON.parse(localStorage.getItem(QUALITY_STORE_KEY) || '{}');
        const stream = STREAM_RESOLUTIONS[saved.streamHeight];
        if (stream) streamQualitySettings = { width: stream[0], height: stream[1], frameRate: [15, 30, 60].includes(saved.streamFps) ? saved.streamFps : 30 };
        const camera = CAMERA_RESOLUTIONS[saved.cameraHeight];
        if (camera) cameraQualitySettings = { width: camera[0], height: camera[1], frameRate: [15, 24, 30, 60].includes(saved.cameraFps) ? saved.cameraFps : 30 };
    } catch (_) {
        // Corrupt preference: keep defaults.
    }
    const set = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.value = String(value);
    };
    set('stream-quality-select', streamQualitySettings.height);
    set('stream-fps-select', streamQualitySettings.frameRate);
    set('camera-resolution-select', cameraQualitySettings.height);
    set('camera-fps-select', cameraQualitySettings.frameRate);
}

function saveQualityPreferences() {
    try {
        localStorage.setItem(QUALITY_STORE_KEY, JSON.stringify({
            streamHeight: streamQualitySettings.height,
            streamFps: streamQualitySettings.frameRate,
            cameraHeight: cameraQualitySettings.height,
            cameraFps: cameraQualitySettings.frameRate
        }));
    } catch (_) {
        // Storage unavailable: preference lasts for this call only.
    }
}

function getCameraConstraints() {
    const { width, height, frameRate } = cameraQualitySettings;
    const constraints = {
        width: { ideal: width },
        height: { ideal: height },
        frameRate: { ideal: frameRate, max: frameRate }
    };
    if (preferredCameraId) constraints.deviceId = { exact: preferredCameraId };
    return constraints;
}

function targetBitrate({ width, height, frameRate }, isScreen) {
    const pixels = width * height;
    let base;
    if (isScreen) {
        base = pixels >= 3840 * 2160 ? 20000000 : pixels >= 2560 * 1440 ? 10000000 : pixels >= 1920 * 1080 ? 6000000 : 3000000;
    } else {
        base = pixels >= 1920 * 1080 ? 3500000 : pixels >= 1280 * 720 ? 1800000 : pixels >= 854 * 480 ? 900000 : 500000;
    }
    const fpsFactor = frameRate >= 60 ? 1.5 : frameRate <= 15 ? 0.6 : 1;
    // In a mesh every peer gets its own copy; share the uplink between them.
    const peers = Math.max(1, callParticipants.size);
    return Math.round((base * fpsFactor) / Math.sqrt(peers));
}

async function applyOutgoingVideoQuality() {
    const apply = async (sender, settings, isScreen) => {
        try {
            const parameters = sender.getParameters();
            if (!parameters.encodings?.length) return; // not negotiated yet; runs again when connected
            parameters.encodings[0].maxBitrate = targetBitrate(settings, isScreen);
            parameters.encodings[0].maxFramerate = settings.frameRate;
            parameters.degradationPreference = isScreen ? 'maintain-resolution' : 'balanced';
            await sender.setParameters(parameters);
        } catch (error) {
            console.warn('Video sender quality update failed:', error);
        }
    };
    await Promise.all([
        ...(mesh?.senders('camera') || []).map((sender) => apply(sender, cameraQualitySettings, false)),
        ...(mesh?.senders('screen') || []).map((sender) => apply(sender, streamQualitySettings, true))
    ]);
}

async function applyStreamQualityToActiveShare() {
    const track = screenStream?.getVideoTracks?.()[0];
    if (track?.applyConstraints) {
        try {
            await track.applyConstraints({
                width: { ideal: streamQualitySettings.width, max: streamQualitySettings.width },
                height: { ideal: streamQualitySettings.height, max: streamQualitySettings.height },
                frameRate: { ideal: streamQualitySettings.frameRate, max: streamQualitySettings.frameRate }
            });
        } catch (error) {
            console.warn('Active screen quality update failed:', error);
        }
    }
    await applyOutgoingVideoQuality();
}

async function updateStreamQuality() {
    const height = Number(document.getElementById('stream-quality-select')?.value || 1080);
    const fps = Number(document.getElementById('stream-fps-select')?.value || 30);
    const [width, resolvedHeight] = STREAM_RESOLUTIONS[height] || STREAM_RESOLUTIONS[1080];
    streamQualitySettings = { width, height: resolvedHeight, frameRate: fps };
    saveQualityPreferences();
    if (screenStream) {
        updateStreamHeader();
        await applyStreamQualityToActiveShare();
    }
}

async function updateCameraQuality() {
    const height = Number(document.getElementById('camera-resolution-select')?.value || 720);
    const fps = Number(document.getElementById('camera-fps-select')?.value || 30);
    const [width, resolvedHeight] = CAMERA_RESOLUTIONS[height] || CAMERA_RESOLUTIONS[720];
    cameraQualitySettings = { width, height: resolvedHeight, frameRate: fps };
    saveQualityPreferences();

    const track = localStream?.getVideoTracks?.()[0];
    if (track?.applyConstraints) {
        try {
            await track.applyConstraints({
                width: { ideal: width },
                height: { ideal: resolvedHeight },
                frameRate: { ideal: fps, max: fps }
            });
        } catch (error) {
            console.warn('Camera quality update failed:', error);
        }
    }
    await applyOutgoingVideoQuality();
}

// Load available media devices
async function loadMediaDevices() {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        
        const micSelect = document.getElementById('mic-select');
        const speakerSelect = document.getElementById('speaker-select');
        const cameraSelect = document.getElementById('camera-select');
        
        // Clear existing options except default
        if (micSelect) micSelect.innerHTML = '<option value="">Varsayılan</option>';
        if (speakerSelect) speakerSelect.innerHTML = '<option value="">Varsayılan</option>';
        if (cameraSelect) cameraSelect.innerHTML = '<option value="">Varsayılan</option>';
        
        devices.forEach(device => {
            const option = document.createElement('option');
            option.value = device.deviceId;
            option.textContent = device.label || `${device.kind} (${device.deviceId.slice(0, 5)}...)`;
            
            if (device.kind === 'audioinput' && micSelect) {
                micSelect.appendChild(option.cloneNode(true));
            } else if (device.kind === 'audiooutput' && speakerSelect) {
                speakerSelect.appendChild(option.cloneNode(true));
            } else if (device.kind === 'videoinput' && cameraSelect) {
                cameraSelect.appendChild(option.cloneNode(true));
            }
        });
        
        // Add change event listeners for device selection
        // Remember the devices chosen earlier (shared with the voice settings)
        if (micSelect) micSelect.value = (await window.electronAPI.store.get('voiceInputDeviceId')) || '';
        if (speakerSelect) speakerSelect.value = (await window.electronAPI.store.get('voiceOutputDeviceId')) || '';
        // A device that is gone leaves the select empty: show the default one.
        [micSelect, speakerSelect].forEach((select) => { if (select && select.selectedIndex < 0) select.value = ''; });

        micSelect?.addEventListener('change', (e) => switchAudioInput(e.target.value));
        speakerSelect?.addEventListener('change', (e) => switchAudioOutput(e.target.value));
        cameraSelect?.addEventListener('change', (e) => switchVideoInput(e.target.value));
        
        const speakerVolume = document.getElementById('speaker-volume');
        speakerVolume?.addEventListener('input', (e) => {
            const volume = e.target.value / 100;
            setSpeakerVolume(volume);
        });
        
    } catch (error) {
        console.error('Error loading media devices:', error);
    }
}

function setSpeakerVolume(volume) {
    remoteAudioVolume = volume;
    remoteAudio?.set({ volume });
}

async function switchAudioInput(deviceId) {
    try {
        await microphone?.change({ deviceId });
        await window.electronAPI.store.set('voiceInputDeviceId', deviceId || '');
        console.log('Switched to microphone:', microphone?.label);
        closeAllDropdowns();
    } catch (error) {
        console.error('Error switching microphone:', error);
        showCallNotice('Bu mikrofon açılamadı. Başka bir uygulama kullanıyor olabilir.');
    }
}

async function switchAudioOutput(deviceId) {
    preferredSpeakerId = deviceId || '';
    await window.electronAPI.store.set('voiceOutputDeviceId', preferredSpeakerId);
    remoteAudio?.set({ sinkId: preferredSpeakerId });
    closeAllDropdowns();
}

// Switch video input device (camera)
async function switchVideoInput(deviceId) {
    try {
        preferredCameraId = deviceId || null;
        if (!localStream?.getVideoTracks?.().length) {
            // Camera is off: just remember the choice for the next time it turns on.
            closeAllDropdowns();
            return;
        }
        const newStream = await navigator.mediaDevices.getUserMedia({
            video: getCameraConstraints()
        });
        
        const newVideoTrack = newStream.getVideoTracks()[0];
        
        // Replace track in local stream
        if (localStream) {
            const oldTrack = localStream.getVideoTracks()[0];
            if (oldTrack) {
                localStream.removeTrack(oldTrack);
                oldTrack.stop();
            }
            localStream.addTrack(newVideoTrack);
        }
        
        showTrack(elements.localVideo, newVideoTrack);
        await syncLocalTracks();
        await applyOutgoingVideoQuality();
        
        console.log('Switched to camera:', deviceId);
        closeAllDropdowns();
    } catch (error) {
        console.error('Error switching camera:', error);
    }
}

// ============ HELPERS ============

/** Opens microphone (and camera). Null when the call ended while they were opening. */
async function getMedia(call) {
    const withVideo = call.callType === 'video';
    const stale = () => currentCall !== call || !!call.over;
    const preferences = await window.CallAudio.loadAudioPreferences();
    if (stale()) return null;
    preferredSpeakerId = preferences.speakerId;
    pushToTalk = preferences.pushToTalk;
    document.getElementById('noise-toggle')?.classList.toggle('active', preferences.microphone.noiseSuppression);
    document.getElementById('echo-toggle')?.classList.toggle('active', preferences.microphone.echoCancellation);

    microphone?.close();
    const opening = microphone = new window.Microphone({
        onTrack: async () => {
            await syncLocalTracks();
            updateMicrophoneUI();
        },
        onProblem: (kind, label) => showCallNotice(window.CallAudio.microphoneProblemText(kind, label))
    });
    const giveUp = () => {
        opening.close();
        if (microphone === opening) microphone = null;
        return null;
    };
    try {
        await opening.open(preferences.microphone);
    } catch (error) {
        if (stale()) return giveUp();
        throw error;
    }
    if (stale()) return giveUp();
    applyMicrophoneState();

    // The microphone track lives in `microphone`; this stream holds the camera.
    const stream = new MediaStream();
    if (withVideo) {
        try {
            const camera = await navigator.mediaDevices.getUserMedia({ video: getCameraConstraints() });
            camera.getVideoTracks().forEach((track) => stream.addTrack(track));
        } catch (error) {
            console.warn('Camera could not be opened, continuing with voice:', error);
            if (!stale()) showCallNotice('Kamera açılamadı, görüşme sesli devam ediyor.');
        }
    }
    if (stale()) {
        stream.getTracks().forEach((track) => track.stop());
        return giveUp();
    }
    return stream;
}

let callNoticeTimer = null;
function showCallNotice(message) {
    let notice = document.getElementById('call-notice');
    if (!notice) {
        notice = document.createElement('div');
        notice.id = 'call-notice';
        notice.className = 'call-notice';
        notice.setAttribute('role', 'status');
        document.body.appendChild(notice);
    }
    notice.textContent = message;
    notice.classList.add('show');
    clearTimeout(callNoticeTimer);
    callNoticeTimer = setTimeout(() => notice.classList.remove('show'), 10000);
}

function showScreen(screenName) {
    // Hide all screens
    Object.values(screens).forEach(screen => {
        if (screen) {
            screen.classList.add('hidden');
            screen.style.display = 'none';
        }
    });
    
    // Show target screen
    const screen = screens[screenName];
    if (screen) {
        screen.classList.remove('hidden');
        screen.style.display = 'flex';
        console.log(`📺 Showing screen: ${screenName}`);
    }
    callPhase = screenName;
    publishCallState();
}

function startCallTimer() {
    callDuration = 0;
    callStartedAt = Date.now();
    if (callTimer) clearInterval(callTimer);
    publishCallState();
    
    callTimer = setInterval(() => {
        // From the clock: timers run late while the window is in the background.
        callDuration = Math.floor((Date.now() - callStartedAt) / 1000);
        if (elements.callTimer) {
            elements.callTimer.textContent = formatDuration(callDuration);
        }
    }, 1000);
}

let ringtoneContext = null;
let ringtoneOscillator = null;
let ringtoneGain = null;
let ringtoneInterval = null;

function playRingtone() {
    try {
        // Use Web Audio API to generate ringtone
        ringtoneContext = new (window.AudioContext || window.webkitAudioContext)();
        ringtoneGain = ringtoneContext.createGain();
        ringtoneGain.connect(ringtoneContext.destination);
        ringtoneGain.gain.value = 0.3;
        
        let isPlaying = false;
        
        // Play tone pattern: beep-beep, pause, beep-beep
        const playTone = () => {
            if (!ringtoneContext) return;
            
            ringtoneOscillator = ringtoneContext.createOscillator();
            ringtoneOscillator.type = 'sine';
            ringtoneOscillator.frequency.value = 440; // A4 note
            ringtoneOscillator.connect(ringtoneGain);
            ringtoneOscillator.start();
            
            setTimeout(() => {
                if (ringtoneOscillator) {
                    ringtoneOscillator.stop();
                    ringtoneOscillator = null;
                }
            }, 200);
        };
        
        // Ring pattern
        const ringPattern = () => {
            playTone();
            setTimeout(playTone, 300);
        };
        
        ringPattern();
        ringtoneInterval = setInterval(ringPattern, 2000);
        
    } catch (e) {
        console.log('Could not play ringtone:', e);
    }
}

function stopRingtone() {
    if (ringtoneInterval) {
        clearInterval(ringtoneInterval);
        ringtoneInterval = null;
    }
    if (ringtoneOscillator) {
        try { ringtoneOscillator.stop(); } catch(e) {}
        ringtoneOscillator = null;
    }
    if (ringtoneContext) {
        try { ringtoneContext.close(); } catch(e) {}
        ringtoneContext = null;
    }
    ringtoneGain = null;
}

function cleanup() {
    stopRingtone();
    teardownSpeakingMonitors();

    // Stop timer
    if (callTimer) {
        clearInterval(callTimer);
        callTimer = null;
    }
    
    // Stop local stream
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        localStream = null;
    }
    
    // Stop screen share stream
    if (screenStream) {
        screenStream.getTracks().forEach(track => track.stop());
        screenStream = null;
    }
    shareAudio.stop();
    clearTimeout(talkTimer);
    micMuted = deafened = mutedByDeafen = talking = false;
    
    // Microphone, connections and playback
    mesh?.close();
    mesh = null;
    remoteAudio?.close();
    remoteAudio = null;
    microphone?.close();
    microphone = null;

    document.querySelector('.screen-picker-modal [data-action="cancel"]')?.click();
    callParticipants.clear();
    remoteMedia.clear();
    presenters = [];
    pinnedTileId = null;
    autoFocusScreen = true;
    document.querySelectorAll('.video-tile.remote-dyn, .video-tile.screen-tile:not(#screen-share-view)').forEach((tile) => tile.remove());
    document.getElementById('local-tile')?.classList.remove('is-presenting', 'is-muted');
    showTrack(elements.localVideo, null);
    updateScreenShareUI();
}

// Closing the window ends the call for real instead of leaving a frozen tile behind.
window.addEventListener('pagehide', () => {
    if (!currentCall?.id || currentCall.over) return;
    if (currentCall.joined) window.socketManager?.endCall(currentCall.id);
    else window.socketManager?.declineCall(currentCall.id);
});

// Start when DOM is ready
document.addEventListener('DOMContentLoaded', init);
