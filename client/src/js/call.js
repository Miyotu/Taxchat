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

// WebRTC Configuration with STUN and TURN servers
// TURN sunucuları NAT arkasındaki kullanıcıların bağlanabilmesi için gerekli
const rtcConfig = {
    iceServers: [
        // Google STUN sunucuları
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun3.l.google.com:19302' },
        { urls: 'stun:stun4.l.google.com:19302' },
        // OpenRelay ücretsiz TURN sunucuları
        {
            urls: 'turn:openrelay.metered.ca:80',
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        {
            urls: 'turn:openrelay.metered.ca:443',
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        {
            urls: 'turn:openrelay.metered.ca:443?transport=tcp',
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        // Metered.ca ücretsiz TURN (yedek)
        {
            urls: 'turn:a.relay.metered.ca:80',
            username: 'e8dd65f92c6f2ba8e6a22c8c',
            credential: 'uWdWNmkhvyqTmFSL'
        },
        {
            urls: 'turn:a.relay.metered.ca:443',
            username: 'e8dd65f92c6f2ba8e6a22c8c',
            credential: 'uWdWNmkhvyqTmFSL'
        },
        {
            urls: 'turn:a.relay.metered.ca:443?transport=tcp',
            username: 'e8dd65f92c6f2ba8e6a22c8c',
            credential: 'uWdWNmkhvyqTmFSL'
        }
    ],
    iceCandidatePoolSize: 10,
    iceTransportPolicy: 'all' // 'relay' olarak ayarlanırsa sadece TURN kullanır
};

// State
let currentUser = null;
let currentCall = null;
let remoteUser = null;
let peerConnection = null;
let localStream = null;
let remoteStream = null;
let remoteAudioStream = null;
let callTimer = null;
let callDuration = 0;
let pendingIceCandidates = []; // Queue for ICE candidates received before remote description
let videoTransceiver = null; // Global video transceiver reference
let remoteScreenShareActive = false;
let denoiseContext = null;
let denoiseNode = null;
let rawAudioTrack = null;
let processedAudioTrack = null;
let denoiseEnabled = true;
let preferredSpeakerId = null;
let remoteAudioVolume = 1;
let remotePlaybackContext = null;
let remotePlaybackSource = null;
let remotePlaybackGain = null;
let remotePlaybackMerger = null;
let remotePlaybackSinkId = null;
let speakingContext = null;
const speakingWatchers = new Map();
let screenShareStopping = false;

// Multiparty group-call mesh state (3+ participants)
// 1:1 calls keep using peerConnection/remoteUser above.
const callParticipants = new Map(); // userId -> { id, displayName, avatarUrl }
const peerConnections = new Map(); // userId -> RTCPeerConnection
const remoteStreamsByUser = new Map(); // userId -> MediaStream
const peerVideoTransceivers = new Map(); // userId -> RTCRtpTransceiver
const pendingIceByPeer = new Map(); // userId -> ICE candidates[]
const makingOfferForPeer = new Set(); // glare guard

function isGroupMode() {
    return !!(currentCall?.isGroupCall);
}

function enableGroupMode(reason = '') {
    if (!currentCall) return;
    if (!currentCall.isGroupCall) {
        console.log('📞 Enabling group/mesh call mode', reason || '');
        currentCall.isGroupCall = true;
    }
    // Drop leftover 1:1 peer — mesh uses peerConnections map only.
    if (peerConnection) {
        try { peerConnection.close(); } catch (_) {}
        peerConnection = null;
        videoTransceiver = null;
        pendingIceCandidates = [];
    }
    // Mesh uses per-peer <audio> elements. Both the shared element and the shared
    // Web Audio graph must be silenced, otherwise the first peer is played twice.
    teardownRemotePlaybackGraph();
    if (remoteAudioStream) {
        remoteAudioStream.getTracks().forEach(track => remoteAudioStream.removeTrack(track));
        remoteAudioStream = null;
    }
    remoteStream = null;
    if (elements.remoteAudio) {
        elements.remoteAudio.muted = true;
        elements.remoteAudio.volume = 0;
        elements.remoteAudio.srcObject = null;
    }
    if (elements.remoteVideo) {
        elements.remoteVideo.srcObject = null;
    }
    const staticRemote = document.getElementById('remote-tile');
    staticRemote?.classList.add('hidden');
}

function isSelfId(userId) {
    const a = normalizePeerId(userId);
    const b = normalizePeerId(currentUser?.id);
    return a != null && b != null && a === b;
}

function getMyPeerId() {
    return normalizePeerId(currentUser?.id);
}

/** Lower numeric user id always creates the offer (no glare, works for late joiners). */
function shouldOfferToPeer(remoteUserId) {
    const me = getMyPeerId();
    const them = normalizePeerId(remoteUserId);
    if (me == null || them == null) return false;
    return me < them;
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
    makingOfferForPeer.delete(userId);
    stopSpeakingMonitor(`remote-${userId}`);
    const pc = peerConnections.get(userId) || peerConnections.get(String(userId));
    if (pc) {
        try { pc.close(); } catch (_) {}
        peerConnections.delete(userId);
        peerConnections.delete(String(userId));
    }
    peerVideoTransceivers.delete(userId);
    remoteStreamsByUser.delete(userId);
    pendingIceByPeer.delete(userId);
    teardownMeshPlayback(userId);
    document.getElementById(`remote-tile-${userId}`)?.remove();
    if (normalizePeerId(remotePresenterId) === userId) {
        remoteScreenShareActive = false;
        remotePresenterId = null;
        hideRemoteScreenShare();
    }
    updateVideoGridLayout();
    applyOutgoingVideoQuality();
}

function updateVideoGridLayout() {
    const grid = elements.videoGrid || document.getElementById('video-grid');
    if (!grid) return;
    const remoteCount = isGroupMode()
        ? callParticipants.size
        : (remoteUser ? 1 : 0);
    const total = remoteCount + 1; // + local
    grid.classList.toggle('multiparty', isGroupMode() || total > 2);
    grid.dataset.participantCount = String(total);

    const staticRemote = document.getElementById('remote-tile');
    if (staticRemote) {
        // Group mode renders dynamic tiles; hide the static 1:1 remote tile.
        staticRemote.classList.toggle('hidden', isGroupMode());
    }
    applyStageLayout();
}

// --- Stage / grid layout ----------------------------------------------------
// Grid mode: every tile is 16:9 and the column count is chosen so tiles are as
// large as possible. Stage mode: one focused item (a screen share or a pinned
// participant) fills #stage-focus; the rest sit in a scrolling side column.
const GRID_GAP = 10;
let pinnedTileId = null;          // participant the user clicked to focus
let autoFocusScreen = true;       // put a new screen share on stage automatically
let remotePresenterId = null;     // userId of the remote participant streaming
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
    const screenTile = document.getElementById('screen-share-view');
    if (autoFocusScreen && isTileVisible(screenTile)) return 'screen-share-view';
    return null;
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
            if (pinnedTileId === tile.id) pinnedTileId = null;
            if (tile.id === 'screen-share-view') autoFocusScreen = false;
        } else if (tile.id === 'screen-share-view') {
            pinnedTileId = null;
            autoFocusScreen = true;
        } else {
            pinnedTileId = tile.id;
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
    if (isGroupMode()) {
        const id = normalizePeerId(userId);
        return id == null ? null : document.getElementById(`remote-tile-${id}`);
    }
    return document.getElementById('remote-tile');
}

function hasLiveVideo(stream) {
    return !!stream?.getVideoTracks?.().some((track) => track.readyState === 'live' && !track.muted);
}

function ensureRemoteTile(userId, displayName, avatarUrl) {
    const grid = elements.videoGrid || document.getElementById('video-grid');
    if (!grid) return null;
    userId = normalizePeerId(userId);

    let tile = document.getElementById(`remote-tile-${userId}`);
    if (tile) {
        const nameEl = tile.querySelector('.tile-name');
        const avatarEl = tile.querySelector('img.remote-avatar-dyn');
        if (nameEl && displayName) nameEl.textContent = displayName;
        if (avatarEl && avatarUrl) avatarEl.src = avatarUrl;
        return tile;
    }

    tile = document.createElement('div');
    tile.className = 'video-tile remote-dyn';
    tile.id = `remote-tile-${userId}`;
    dynamicTileSeq += 1;
    tile.dataset.order = String(10 + dynamicTileSeq);
    tile.innerHTML = `
        <video id="remote-video-${userId}" autoplay playsinline muted></video>
        <audio id="remote-audio-${userId}" class="mesh-audio-keepalive" autoplay playsinline muted></audio>
        <audio id="remote-audio-out-${userId}" class="mesh-audio-out" autoplay playsinline></audio>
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

// --- Mesh audio playback ----------------------------------------------------
// Remote voice arrives as a single mono channel. Played straight through an
// <audio> element it lands on channel 0 only, so listeners hear everyone in the
// left ear. The 1:1 path solved this with a channel merger; mesh needs the same.
//
// The upmixed audio is routed back into an <audio> element (rather than
// AudioContext.destination) so the browser still treats it as normal playout
// and keeps it as the echo-cancellation reference.
let meshPlaybackContext = null;
const meshPlaybackNodes = new Map(); // userId -> { source, gain, merger, destination }

function ensureMeshStereoOutput(userId, monoStream) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    const outEl = document.getElementById(`remote-audio-out-${userId}`);
    if (!outEl) return;

    if (!AudioContextClass) {
        // No Web Audio: fall back to direct playback (mono, but audible).
        outEl.srcObject = monoStream;
        outEl.muted = false;
        outEl.volume = remoteAudioVolume;
        playMediaElement(outEl, `🔊 Remote audio ${userId}`);
        return;
    }

    if (!meshPlaybackContext || meshPlaybackContext.state === 'closed') {
        meshPlaybackContext = new AudioContextClass();
    }

    teardownMeshPlayback(userId);

    try {
        const source = meshPlaybackContext.createMediaStreamSource(monoStream);
        const gain = meshPlaybackContext.createGain();
        gain.channelCount = 1;
        gain.channelCountMode = 'explicit';
        const merger = meshPlaybackContext.createChannelMerger(2);
        const destination = meshPlaybackContext.createMediaStreamDestination();

        source.connect(gain);
        gain.connect(merger, 0, 0);
        gain.connect(merger, 0, 1);
        merger.connect(destination);

        meshPlaybackNodes.set(userId, { source, gain, merger, destination });

        outEl.srcObject = destination.stream;
        outEl.muted = false;
        outEl.volume = remoteAudioVolume;
        if (preferredSpeakerId && typeof outEl.setSinkId === 'function') {
            outEl.setSinkId(preferredSpeakerId).catch(() => {});
        }
        playMediaElement(outEl, `🔊 Remote audio ${userId}`);
    } catch (error) {
        console.warn('Mesh stereo upmix failed, playing mono:', error);
        outEl.srcObject = monoStream;
        outEl.muted = false;
        outEl.volume = remoteAudioVolume;
        playMediaElement(outEl, `🔊 Remote audio ${userId}`);
    }

    if (meshPlaybackContext.state === 'suspended') {
        meshPlaybackContext.resume().catch(() => {});
    }
}

function teardownMeshPlayback(userId) {
    const nodes = meshPlaybackNodes.get(userId);
    if (!nodes) return;
    for (const node of [nodes.source, nodes.gain, nodes.merger, nodes.destination]) {
        try { node.disconnect(); } catch (_) {}
    }
    meshPlaybackNodes.delete(userId);
}

function teardownAllMeshPlayback() {
    for (const userId of [...meshPlaybackNodes.keys()]) {
        teardownMeshPlayback(userId);
    }
    if (meshPlaybackContext) {
        meshPlaybackContext.close().catch(() => {});
        meshPlaybackContext = null;
    }
}

function clearGroupCallState() {
    teardownAllMeshPlayback();
    for (const userId of [...peerConnections.keys()]) {
        try { peerConnections.get(userId)?.close(); } catch (_) {}
    }
    peerConnections.clear();
    peerVideoTransceivers.clear();
    remoteStreamsByUser.clear();
    pendingIceByPeer.clear();
    makingOfferForPeer.clear();
    callParticipants.clear();
    document.querySelectorAll('.video-tile.remote-dyn').forEach(el => el.remove());
    const staticRemote = document.getElementById('remote-tile');
    staticRemote?.classList.remove('hidden');
    elements.videoGrid?.classList.remove('multiparty');
    if (elements.remoteAudio) {
        elements.remoteAudio.muted = false;
        elements.remoteAudio.volume = remoteAudioVolume;
    }
}

function normalizePeerId(userId) {
    if (userId == null || userId === '') return null;
    return typeof userId === 'string' && /^\d+$/.test(userId) ? Number(userId) : userId;
}

// --- Mesh signal addressing -------------------------------------------------
// Servers that predate targeted routing broadcast offer/answer/ICE to the whole
// call room. Stamping the intended recipient inside the SDP/candidate payload
// (which every server forwards verbatim) lets receivers drop signals that are
// not meant for them, so the mesh works on old and new servers alike.
/**
 * RTCSessionDescription and RTCIceCandidate expose their fields as prototype
 * getters, so object spread yields an empty object and silently strips `type`
 * and `sdp`. Always serialize through toJSON()/explicit picks instead.
 */
function toPlainSignal(payload) {
    if (!payload || typeof payload !== 'object') return payload;
    if (typeof payload.toJSON === 'function') {
        const json = payload.toJSON();
        if (json && typeof json === 'object') return json;
    }
    if (typeof payload.type === 'string' || typeof payload.sdp === 'string') {
        return { type: payload.type, sdp: payload.sdp };
    }
    return { ...payload };
}

function stampSignalRecipient(payload, toUserId) {
    if (!payload || typeof payload !== 'object') return payload;
    return { ...toPlainSignal(payload), _to: normalizePeerId(toUserId), _from: getMyPeerId() };
}

/** Returns false when the signal is explicitly addressed to somebody else. */
function isSignalForMe(payload) {
    const to = payload && typeof payload === 'object' ? payload._to : undefined;
    if (to == null) return true; // unaddressed (legacy / 1:1) → accept
    return normalizePeerId(to) === getMyPeerId();
}

function stripSignalMeta(payload) {
    if (!payload || typeof payload !== 'object') return payload;
    const { _to, _from, ...clean } = payload;
    return clean;
}

function sendMeshOffer(callId, offer, toUserId) {
    window.socketManager.sendOffer(callId, stampSignalRecipient(offer, toUserId), toUserId);
}

function sendMeshAnswer(callId, answer, toUserId) {
    window.socketManager.sendAnswer(callId, stampSignalRecipient(answer, toUserId), toUserId);
}

/**
 * Broadcasts the roster to every known participant over the legacy `call:signal`
 * relay.
 *
 * Some servers only announce a new participant to the caller, so the other
 * members never learn about each other and the mesh stays a star around the
 * caller. The caller sees everyone, so it relays the full roster to all peers;
 * this needs no server change because `call:signal` is routed per user.
 */
function broadcastRoster(reason = '') {
    if (!currentCall?.id || !isGroupMode()) return;
    if (!window.socketManager?.sendCallSignal) return;

    const me = getMyPeerId();
    if (me == null) return;

    const roster = [...callParticipants.values()].map(p => ({
        id: p.id,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl
    }));
    roster.push({
        id: me,
        displayName: currentUser?.displayName || currentUser?.display_name || currentUser?.username || 'Katılımcı',
        avatarUrl: currentUser?.avatarUrl || currentUser?.avatar_url || DEFAULT_AVATAR
    });
    if (roster.length < 3) return; // nothing to teach anyone in a 1:1

    console.log('📇 Relaying roster', reason, roster.map(r => r.id));
    for (const peer of callParticipants.values()) {
        window.socketManager.sendCallSignal(currentCall.id, peer.id, {
            type: 'mesh-roster',
            participants: roster
        });
    }
}

async function handleRosterSignal(participants) {
    for (const raw of participants || []) {
        const id = normalizePeerId(raw?.id ?? raw?.userId);
        if (id == null || isSelfId(id)) continue;
        if (peerConnections.has(id) || peerConnections.has(String(id))) continue;
        // Both sides learn about each other at the same moment here, so fall back
        // to the lower-id-offers tie-break.
        await ensureMeshLink(raw, 'mesh-roster', 'auto');
    }
    updateParticipantsList();
    updateVideoGridLayout();
}

function sendMeshIce(callId, candidate, toUserId) {
    window.socketManager.sendIceCandidate(callId, stampSignalRecipient(candidate, toUserId), toUserId);
}

/**
 * Ensure a mesh link to remoteUserId exists.
 *
 * Offer polarity: whoever was already in the call offers to the newcomer.
 * Existing members always learn about a newcomer through the room-wide
 * `call:accepted` broadcast, so this works even on servers that don't send a
 * participant roster. `shouldOfferToPeer` (lower id wins) only breaks ties when
 * both sides discover each other at the same time.
 */
async function ensureMeshLink(remoteUser, reason = '', offerPreference = 'auto') {
    const p = typeof remoteUser === 'object' ? upsertCallParticipant(remoteUser) : null;
    const userId = p?.id ?? normalizePeerId(remoteUser);
    if (!userId || isSelfId(userId)) return null;
    if (!currentCall?.id) {
        console.warn('🔗 ensureMeshLink: no call id yet for', userId);
        return null;
    }
    if (!localStream) {
        console.warn('🔗 ensureMeshLink: no local stream for', userId);
        return null;
    }

    enableGroupMode(reason || 'ensureMeshLink');
    const displayName = p?.displayName || callParticipants.get(userId)?.displayName || 'Katılımcı';
    const avatarUrl = p?.avatarUrl || callParticipants.get(userId)?.avatarUrl || DEFAULT_AVATAR;
    if (!callParticipants.has(userId)) {
        callParticipants.set(userId, { id: userId, displayName, avatarUrl });
    }
    ensureRemoteTile(userId, displayName, avatarUrl);

    const shouldOffer =
        offerPreference === 'offer' ? true :
        offerPreference === 'wait' ? false :
        shouldOfferToPeer(userId);

    let pc = peerConnections.get(userId) || peerConnections.get(String(userId));
    if (!pc) {
        pc = await createMeshPeer(userId, shouldOffer);
        return pc;
    }

    // Peer exists but never exchanged SDP (e.g. race) — offer if we should.
    if (
        shouldOffer &&
        pc.signalingState === 'stable' &&
        !pc.currentRemoteDescription &&
        !makingOfferForPeer.has(userId)
    ) {
        try {
            makingOfferForPeer.add(userId);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendMeshOffer(currentCall.id, offer, userId);
        } catch (error) {
            console.error('ensureMeshLink re-offer failed:', error);
        } finally {
            makingOfferForPeer.delete(userId);
        }
    }
    return pc;
}

async function createMeshPeer(userId, isInitiator) {
    userId = normalizePeerId(userId);
    if (!userId || isSelfId(userId)) return null;
    if (peerConnections.has(userId)) {
        console.log('🔗 Mesh peer already exists for', userId);
        return peerConnections.get(userId);
    }
    const stringKey = String(userId);
    if (peerConnections.has(stringKey)) {
        return peerConnections.get(stringKey);
    }
    if (!currentCall?.id) {
        console.warn('🔗 Cannot create mesh peer without call id');
        return null;
    }

    console.log('🔗 Creating mesh peer for', userId, 'initiator:', isInitiator);
    const pc = new RTCPeerConnection(rtcConfig);
    peerConnections.set(userId, pc);

    if (localStream) {
        localStream.getTracks().forEach(track => {
            // Never double-add the same track
            const already = pc.getSenders().some(s => s.track && s.track.id === track.id);
            if (!already) pc.addTrack(track, localStream);
        });
    }

    // Only the offerer creates extra m-lines. A transceiver added with
    // addTransceiver() on the answering side is never matched to the remote
    // offer, so the answerer would end up with a second, unused video line and
    // its camera/screen would never reach anyone (voice-only group calls).
    const hasVideoTrack = localStream?.getVideoTracks().length > 0;
    let transceiver = pc.getTransceivers().find(t => t.sender.track?.kind === 'video') || null;
    if (isInitiator) {
        const hasAudio = pc.getTransceivers().some(t => t.sender?.track?.kind === 'audio');
        if (!hasAudio) pc.addTransceiver('audio', { direction: 'sendrecv' });
        if (!transceiver) {
            // sendrecv even without a camera: camera/screen can be attached later with replaceTrack
            transceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        }
    }
    if (transceiver) peerVideoTransceivers.set(userId, transceiver);

    const screenTrack = screenStream?.getVideoTracks?.()[0];
    if (screenTrack && transceiver?.sender) {
        try {
            transceiver.direction = 'sendrecv';
            await transceiver.sender.replaceTrack(screenTrack);
        } catch (error) {
            console.warn('Could not send screen share to new peer', userId, error);
        }
    }

    pc.onicecandidate = (event) => {
        if (event.candidate && currentCall?.id) {
            sendMeshIce(currentCall.id, event.candidate, userId);
        }
    };

    pc.ontrack = (event) => {
        console.log('🎥 Mesh remote track from', userId, event.track.kind);
        // Ignore own local tracks if browser ever surfaces them
        if (localStream?.getTracks?.().some(t => t.id === event.track.id)) {
            console.warn('Skipping local track echo on mesh peer', userId);
            return;
        }
        handleMeshRemoteTrack(userId, event);
    };

    pc.onconnectionstatechange = () => {
        console.log('🔗 Mesh connection state for', userId, ':', pc.connectionState);
        if (pc.connectionState === 'connected') {
            applyOutgoingVideoQuality();
            if (screenStream && currentCall?.id) {
                // Tell the newcomer that what they receive is a stream, not a camera.
                window.socketManager.socket?.emit('call:screen-share-start', { callId: currentCall.id });
            }
            announceLocalMediaState();
        }
        if (pc.connectionState === 'failed') {
            console.warn('Mesh peer failed — attempting ICE restart:', userId);
            try {
                if (shouldOfferToPeer(userId) && pc.signalingState === 'stable') {
                    pc.restartIce();
                    pc.createOffer().then(async (offer) => {
                        await pc.setLocalDescription(offer);
                        window.socketManager.sendOffer(currentCall.id, offer, userId);
                    }).catch(() => {});
                }
            } catch (_) {}
        }
    };

    if (isInitiator) {
        try {
            makingOfferForPeer.add(userId);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendMeshOffer(currentCall.id, offer, userId);
        } catch (error) {
            console.error('Error creating mesh offer:', error);
        } finally {
            makingOfferForPeer.delete(userId);
        }
    }

    return pc;
}

function handleMeshRemoteTrack(userId, event) {
    userId = normalizePeerId(userId);
    const participant = callParticipants.get(userId) || { id: userId, displayName: 'Katılımcı', avatarUrl: DEFAULT_AVATAR };
    ensureRemoteTile(userId, participant.displayName, participant.avatarUrl);

    let stream = remoteStreamsByUser.get(userId);
    if (event.streams && event.streams[0]) {
        stream = event.streams[0];
        remoteStreamsByUser.set(userId, stream);
    } else {
        if (!stream) {
            stream = new MediaStream();
            remoteStreamsByUser.set(userId, stream);
        }
        if (!stream.getTracks().some(t => t.id === event.track.id)) {
            stream.addTrack(event.track);
        }
    }

    // Drop any accidental local tracks from "remote" stream
    if (localStream) {
        stream.getTracks().forEach(track => {
            if (localStream.getTracks().some(lt => lt.id === track.id)) {
                stream.removeTrack(track);
            }
        });
    }

    if (event.track.kind === 'audio') {
        const audioEl = document.getElementById(`remote-audio-${userId}`);
        if (audioEl) {
            const remoteAudioTracks = stream.getAudioTracks().filter(t =>
                !localStream?.getTracks?.().some(lt => lt.id === t.id)
            );
            if (remoteAudioTracks.length === 0) return;

            const audioOnly = new MediaStream(remoteAudioTracks);
            // Silent element keeps the remote track pumping; Chromium can deliver
            // silence to a Web Audio source whose stream is not attached anywhere.
            audioEl.srcObject = audioOnly;
            audioEl.autoplay = true;
            audioEl.muted = true;
            audioEl.volume = 0;
            playMediaElement(audioEl, `🔇 Remote audio keepalive ${userId}`);
            // Audible playback happens on the upmixed stereo output element.
            ensureMeshStereoOutput(userId, audioOnly);
        }
        startSpeakingMonitor(`remote-${userId}`, stream, `remote-tile-${userId}`);
    }

    if (event.track.kind === 'video') {
        const videoEl = document.getElementById(`remote-video-${userId}`);
        const placeholder = document.getElementById(`remote-placeholder-${userId}`);
        if (videoEl) {
            const videoOnly = new MediaStream(stream.getVideoTracks());
            videoEl.srcObject = videoOnly;
            videoEl.muted = true; // video element must never play audio (echo source)
            playMediaElement(videoEl, `📹 Remote video ${userId}`);
            if (stream.getVideoTracks().some(t => t.readyState === 'live' && !t.muted)) {
                placeholder?.classList.add('hidden');
            }
        }
        event.track.onunmute = () => {
            placeholder?.classList.add('hidden');
            const videoEl2 = document.getElementById(`remote-video-${userId}`);
            if (videoEl2) {
                videoEl2.srcObject = new MediaStream(stream.getVideoTracks());
                videoEl2.muted = true;
                playMediaElement(videoEl2, `📹 Remote video unmute ${userId}`);
            }
            if (normalizePeerId(remotePresenterId) === userId) refreshRemoteScreenShare();
        };
        event.track.onmute = () => {
            if (!hasLiveVideo(stream)) placeholder?.classList.remove('hidden');
        };
        event.track.onended = () => {
            if (!hasLiveVideo(stream)) placeholder?.classList.remove('hidden');
        };
        if (normalizePeerId(remotePresenterId) === userId) refreshRemoteScreenShare();
    }

    updateParticipantsList();
    updateVideoGridLayout();
}

async function handleMeshOffer(data) {
    const fromUserId = normalizePeerId(data.fromUserId ?? data.offer?._from);
    if (!fromUserId || isSelfId(fromUserId)) return;
    if (!isCurrentCall(data.callId)) return;
    // Legacy servers broadcast to the whole room; ignore offers meant for others.
    if (!isSignalForMe(data.offer)) return;

    enableGroupMode('mesh-offer');

    if (!localStream) {
        let waited = 0;
        while (!localStream && waited < 5000) {
            await new Promise(r => setTimeout(r, 100));
            waited += 100;
        }
        if (!localStream) return;
    }

    if (!callParticipants.has(fromUserId)) {
        upsertCallParticipant({ id: fromUserId, displayName: 'Katılımcı' });
        ensureRemoteTile(fromUserId, 'Katılımcı', DEFAULT_AVATAR);
    }

    let pc = peerConnections.get(fromUserId) || peerConnections.get(String(fromUserId));
    if (!pc) {
        // Receiver side of polarity — never offer here
        pc = await createMeshPeer(fromUserId, false);
    }
    if (!pc) return;

    const offerCollision =
        makingOfferForPeer.has(fromUserId) ||
        pc.signalingState !== 'stable';

    if (offerCollision) {
        // Perfect negotiation: polite peer (higher id) rolls back; impolite ignores remote offer.
        const polite = !shouldOfferToPeer(fromUserId); // higher id = polite
        console.warn('🔗 Offer collision with', fromUserId, 'polite=', polite, 'state=', pc.signalingState);
        if (!polite) {
            return;
        }
        try {
            await pc.setLocalDescription({ type: 'rollback' });
        } catch (e) {
            console.warn('rollback failed', e);
        }
    }

    try {
        await pc.setRemoteDescription(new RTCSessionDescription(stripSignalMeta(data.offer)));
        await adoptMeshTransceivers(fromUserId, pc);
        await processPendingIceForPeer(fromUserId);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendMeshAnswer(currentCall.id, answer, fromUserId);
    } catch (error) {
        console.error('Error handling mesh offer:', error);
    }
}

// After applying a remote offer, bind our outgoing audio/video to the m-lines
// the offer created, and open them for sending.
async function adoptMeshTransceivers(userId, pc) {
    const live = pc.getTransceivers().filter((t) => t.mid !== null && !t.stopped && t.currentDirection !== 'stopped');
    const video = live.find((t) => t.receiver?.track?.kind === 'video');
    if (video) {
        if (video.direction !== 'sendrecv') video.direction = 'sendrecv';
        peerVideoTransceivers.set(userId, video);
        const outgoing = screenStream?.getVideoTracks?.()[0] || localStream?.getVideoTracks?.()[0] || null;
        if (outgoing && video.sender.track !== outgoing) {
            try { await video.sender.replaceTrack(outgoing); } catch (error) { console.warn('adopt video failed', error); }
        }
    }
    const audio = live.find((t) => t.receiver?.track?.kind === 'audio');
    const micTrack = localStream?.getAudioTracks?.()[0] || null;
    if (audio && micTrack) {
        if (audio.direction !== 'sendrecv') audio.direction = 'sendrecv';
        if (!audio.sender.track) {
            try { await audio.sender.replaceTrack(micTrack); } catch (error) { console.warn('adopt audio failed', error); }
        }
    }
}

async function handleMeshAnswer(data) {
    const fromUserId = normalizePeerId(data.fromUserId ?? data.answer?._from);
    if (!fromUserId || isSelfId(fromUserId)) return;
    if (!isCurrentCall(data.callId)) return;
    if (!isSignalForMe(data.answer)) return;

    enableGroupMode('mesh-answer');

    const pc = peerConnections.get(fromUserId) || peerConnections.get(String(fromUserId));
    if (!pc) {
        console.warn('Mesh answer without peer for', fromUserId);
        return;
    }
    if (pc.signalingState !== 'have-local-offer') {
        console.log('Ignoring mesh answer - no pending local offer for', fromUserId, pc.signalingState);
        return;
    }

    try {
        await pc.setRemoteDescription(new RTCSessionDescription(stripSignalMeta(data.answer)));
        await processPendingIceForPeer(fromUserId);
    } catch (error) {
        console.error('Error handling mesh answer:', error);
    }
}

async function handleMeshIceCandidate(data) {
    const fromUserId = normalizePeerId(data.fromUserId ?? data.candidate?._from);
    if (!fromUserId || !data.candidate || isSelfId(fromUserId)) return;
    if (!isCurrentCall(data.callId)) return;
    if (!isSignalForMe(data.candidate)) return;

    const candidate = stripSignalMeta(data.candidate);
    const pc = peerConnections.get(fromUserId) || peerConnections.get(String(fromUserId));
    if (!pc || !pc.remoteDescription) {
        const queue = pendingIceByPeer.get(fromUserId) || [];
        queue.push(candidate);
        pendingIceByPeer.set(fromUserId, queue);
        return;
    }
    try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (error) {
        console.error('Error adding mesh ICE:', error);
    }
}

async function processPendingIceForPeer(userId) {
    userId = normalizePeerId(userId);
    const queue = pendingIceByPeer.get(userId);
    if (!queue?.length) return;
    const pc = peerConnections.get(userId) || peerConnections.get(String(userId));
    if (!pc || !pc.remoteDescription) return;

    pendingIceByPeer.set(userId, []);
    for (const candidate of queue) {
        try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (error) {
            console.error('Error adding pending mesh ICE:', error);
        }
    }
}

async function replaceTrackOnAllPeers(kind, track) {
    if (isGroupMode()) {
        for (const [userId, pc] of peerConnections.entries()) {
            try {
                if (kind === 'video') {
                    const transceiver = peerVideoTransceivers.get(userId);
                    if (transceiver?.sender) {
                        if (track && transceiver.direction !== 'sendrecv' && !transceiver.stopped) {
                            transceiver.direction = 'sendrecv'; // callers renegotiate afterwards
                        }
                        await transceiver.sender.replaceTrack(track);
                    } else {
                        const sender = pc.getSenders().find(s => s.track?.kind === 'video' || s.track === null);
                        if (sender) await sender.replaceTrack(track);
                    }
                } else {
                    const sender = pc.getSenders().find(s => s.track?.kind === kind);
                    if (sender) await sender.replaceTrack(track);
                }
            } catch (error) {
                console.warn('replaceTrack failed for peer', userId, error);
            }
        }
        return;
    }

    if (!peerConnection) return;
    if (kind === 'video' && videoTransceiver?.sender) {
        await videoTransceiver.sender.replaceTrack(track);
        return;
    }
    const sender = peerConnection.getSenders().find(s => s.track?.kind === kind);
    if (sender) await sender.replaceTrack(track);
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

function playRemoteAudioWhenReady() {
    if (!elements.remoteAudio) return;

    const audioElement = elements.remoteAudio;
    const readyNow = audioElement.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;

    if (readyNow) {
        playMediaElement(audioElement, '🔊 Remote audio');
        return;
    }

    const handleReady = () => {
        audioElement.removeEventListener('loadedmetadata', handleReady);
        audioElement.removeEventListener('canplay', handleReady);
        playMediaElement(audioElement, '🔊 Remote audio');
    };

    audioElement.addEventListener('loadedmetadata', handleReady, { once: true });
    audioElement.addEventListener('canplay', handleReady, { once: true });
}

async function ensureRemotePlaybackGraph() {
    if (!remoteAudioStream) return;

    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
        return;
    }

    if (!remotePlaybackContext || remotePlaybackContext.state === 'closed') {
        remotePlaybackContext = new AudioContextClass();
    }

    if (!remotePlaybackGain) {
        remotePlaybackGain = remotePlaybackContext.createGain();
        remotePlaybackGain.channelCount = 1;
        remotePlaybackGain.channelCountMode = 'explicit';
        remotePlaybackMerger = remotePlaybackContext.createChannelMerger(2);
        // Voice is captured as mono. Explicitly copy it to both output channels
        // so Chromium/audio-driver combinations cannot leave it on channel 0.
        remotePlaybackGain.connect(remotePlaybackMerger, 0, 0);
        remotePlaybackGain.connect(remotePlaybackMerger, 0, 1);
        remotePlaybackMerger.connect(remotePlaybackContext.destination);
    }

    remotePlaybackGain.gain.value = remoteAudioVolume;

    if (!remotePlaybackSource) {
        remotePlaybackSource = remotePlaybackContext.createMediaStreamSource(remoteAudioStream);
        remotePlaybackSource.connect(remotePlaybackGain);
    }

    if (remotePlaybackContext.state === 'suspended') {
        await remotePlaybackContext.resume();
    }
}

function teardownRemotePlaybackGraph() {
    if (remotePlaybackSource) {
        try {
            remotePlaybackSource.disconnect();
        } catch (error) {
            // ignore
        }
    }
    remotePlaybackSource = null;

    if (remotePlaybackGain) {
        try {
            remotePlaybackGain.disconnect();
        } catch (error) {
            // ignore
        }
    }
    remotePlaybackGain = null;

    if (remotePlaybackMerger) {
        try {
            remotePlaybackMerger.disconnect();
        } catch (error) {
            // ignore
        }
    }
    remotePlaybackMerger = null;

    if (remotePlaybackContext) {
        remotePlaybackContext.close().catch(() => {});
    }
    remotePlaybackContext = null;
    remotePlaybackSinkId = null;
}

async function syncRemoteAudioOutputMode() {
    if (!elements.remoteAudio) return;

    if (isGroupMode()) {
        // Mesh plays each peer through its own <audio> element. The shared Web Audio
        // graph would replay the 1:1 peer on top of that (double playback => comb
        // filtering / "robotic" voice), so it must stay torn down here.
        teardownRemotePlaybackGraph();
        applySpeakerSinkToMeshAudio();
        return;
    }

    if (preferredSpeakerId) {
        await ensureRemotePlaybackGraph();
        if (typeof remotePlaybackContext?.setSinkId === 'function') {
            await remotePlaybackContext.setSinkId(preferredSpeakerId);
            remotePlaybackSinkId = preferredSpeakerId;
            elements.remoteAudio.muted = true;
            elements.remoteAudio.volume = 0;
            return;
        }

        teardownRemotePlaybackGraph();
        elements.remoteAudio.muted = false;
        elements.remoteAudio.volume = remoteAudioVolume;
        await applySpeakerSink();
        playRemoteAudioWhenReady();
        return;
    }

    // Default output path: use Web Audio directly to the system output.
    if (remotePlaybackSinkId) teardownRemotePlaybackGraph();
    elements.remoteAudio.muted = true;
    elements.remoteAudio.volume = 0;
    await ensureRemotePlaybackGraph();
}

function bindRemoteAudio(fallbackTrack = null) {
    if (!elements.remoteAudio) return;

    const audioTrack = (remoteStream?.getAudioTracks?.()
        ?.find(track => track.readyState === 'live')) ||
        (fallbackTrack?.readyState === 'live' ? fallbackTrack : null);

    if (!audioTrack) {
        console.warn('🔊 No remote audio tracks available to bind');
        return;
    }

    if (!remoteAudioStream) {
        remoteAudioStream = new MediaStream();
    }

    remoteAudioStream.getAudioTracks().forEach(existingTrack => {
        if (existingTrack.id !== audioTrack.id) {
            remoteAudioStream.removeTrack(existingTrack);
        }
    });

    if (!remoteAudioStream.getAudioTracks().some(existingTrack => existingTrack.id === audioTrack.id)) {
        remoteAudioStream.addTrack(audioTrack);
    }

    if (elements.remoteAudio.srcObject !== remoteAudioStream) {
        elements.remoteAudio.srcObject = remoteAudioStream;
    }

    elements.remoteAudio.autoplay = true;
    elements.remoteAudio.muted = false;
    elements.remoteAudio.defaultMuted = false;
    elements.remoteAudio.setAttribute('playsinline', 'true');
    elements.remoteAudio.volume = remoteAudioVolume;
    startSpeakingMonitor('remote', remoteAudioStream, 'remote-tile');

    syncRemoteAudioOutputMode().catch(error => {
        console.warn('🔊 Remote audio output sync failed:', error);
    });
}

/** Applies the chosen speaker + volume to every per-peer mesh output element. */
function applySpeakerSinkToMeshAudio() {
    document.querySelectorAll('audio.mesh-audio-out').forEach(audioEl => {
        audioEl.muted = false;
        audioEl.volume = remoteAudioVolume;
        if (preferredSpeakerId && typeof audioEl.setSinkId === 'function') {
            audioEl.setSinkId(preferredSpeakerId).catch(() => {});
        }
    });
    document.querySelectorAll('audio.mesh-audio-keepalive').forEach(audioEl => {
        audioEl.muted = true;
        audioEl.volume = 0;
    });
}

async function applySpeakerSink() {
    const audioElement = elements.remoteAudio;
    if (!audioElement || typeof audioElement.setSinkId !== 'function') {
        return;
    }

    const sinkId = preferredSpeakerId;
    if (!sinkId) {
        return;
    }

    try {
        await audioElement.setSinkId(sinkId);
    } catch (error) {
        if (error.name === 'AbortError') {
            // The element may still be rebinding srcObject; retry once shortly after.
            setTimeout(() => {
                if (elements.remoteAudio && typeof elements.remoteAudio.setSinkId === 'function') {
                    elements.remoteAudio.setSinkId(sinkId).catch(retryError => {
                        console.warn('🔊 Speaker sink retry failed:', retryError);
                    });
                }
            }, 250);
            return;
        }

        if (error.name === 'NotFoundError' && sinkId !== 'default') {
            preferredSpeakerId = null;
            return;
        }

        throw error;
    }
}

function bindRemoteVideo(fallbackTrack = null) {
    if (!elements.remoteVideo) return;

    const videoTracks = remoteStream?.getVideoTracks?.()
        ?.filter(track => track.readyState === 'live') || [];

    if (videoTracks.length === 0 && fallbackTrack) {
        videoTracks.push(fallbackTrack);
    }

    if (videoTracks.length === 0) {
        return;
    }

    elements.remoteVideo.srcObject = new MediaStream(videoTracks);
    elements.remoteVideo.muted = true;
    elements.remotePlaceholder?.classList.add('hidden');
    playMediaElement(elements.remoteVideo, '📹 Remote video');

    if (remoteScreenShareActive) refreshRemoteScreenShare();
}

async function handleRemoteAnswer(data) {
    console.log('📨 WebRTC Answer received');

    if (!isCurrentCall(data.callId)) return;

    if (!peerConnection) {
        console.warn('📨 Answer received without an active peer connection');
        return;
    }

    if (peerConnection.signalingState !== 'have-local-offer') {
        console.log('📨 Ignoring answer - no local offer is pending');
        return;
    }

    try {
        await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));

        // Process any pending ICE candidates
        await processPendingIceCandidates();
    } catch (e) {
        console.error('Error handling answer:', e);
    }
}

function getDenoiseWorkletUrl() {
    return new URL('../../assets/audio/denoise-worklet.js', window.location.href).toString();
}

function getDenoiseWasmUrl() {
    return new URL('../../assets/audio/rnnoise.wasm', window.location.href).toString();
}

function ensureSpeakingContext() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!speakingContext || speakingContext.state === 'closed') {
        speakingContext = new AudioContextClass();
    }
    if (speakingContext.state === 'suspended') {
        speakingContext.resume().catch(() => {});
    }
    return speakingContext;
}

function stopSpeakingMonitor(key) {
    const watcher = speakingWatchers.get(key);
    if (!watcher) return;
    cancelAnimationFrame(watcher.frameId);
    clearInterval(watcher.timer);
    try { watcher.source?.disconnect(); } catch (error) {}
    try { watcher.analyser?.disconnect(); } catch (error) {}
    document.getElementById(watcher.tileId)?.classList.remove('speaking');
    speakingWatchers.delete(key);
}

// Finds the RTCRtpReceiver playing a remote track (1:1 or mesh).
function receiverForTrack(track) {
    const pcs = [peerConnection, ...peerConnections.values()].filter(Boolean);
    for (const pc of pcs) {
        const receiver = pc.getReceivers?.().find((item) => item.track && item.track.id === track.id);
        if (receiver) return receiver;
    }
    return null;
}

function remoteAudioLevel(track) {
    const receiver = receiverForTrack(track);
    const sources = receiver?.getSynchronizationSources?.() || [];
    if (!sources.length) return null;
    // Sources stop updating while the peer is silent (DTX): treat stale ones as quiet.
    const fresh = sources.filter((source) => {
        const now = source.timestamp > 1e12 ? Date.now() : performance.now();
        return now - source.timestamp < 1000;
    });
    return Math.max(0, ...fresh.map((source) => source.audioLevel || 0));
}

function startSpeakingMonitor(key, stream, tileId) {
    const audioTrack = stream?.getAudioTracks?.().find((track) => track.readyState === 'live');
    if (!audioTrack) return;

    stopSpeakingMonitor(key);
    const isRemote = String(key).startsWith('remote');
    const context = ensureSpeakingContext();

    try {
        let analyser = null;
        let source = null;
        if (context) {
            source = context.createMediaStreamSource(new MediaStream([audioTrack]));
            analyser = context.createAnalyser();
            analyser.fftSize = 512;
            analyser.smoothingTimeConstant = 0.72;
            source.connect(analyser);
        }
        const samples = new Uint8Array(512);
        const watcher = { source, analyser, frameId: 0, timer: 0, tileId, speaking: false, quietFrames: 0 };
        const setSpeaking = (value) => {
            watcher.speaking = value;
            document.getElementById(watcher.tileId)?.classList.toggle('speaking', value);
        };
        const update = () => {
            // Remote tracks: WebRTC's own level works even when Web Audio is suspended
            // or the window is in the background (requestAnimationFrame stops there).
            let loud = false;
            const level = isRemote ? remoteAudioLevel(audioTrack) : null;
            if (level != null) {
                loud = level >= 0.02;
            } else if (analyser) {
                if (context.state === 'suspended') context.resume().catch(() => {});
                analyser.getByteTimeDomainData(samples);
                let energy = 0;
                for (let index = 0; index < samples.length; index += 1) {
                    const centered = (samples[index] - 128) / 128;
                    energy += centered * centered;
                }
                loud = Math.sqrt(energy / samples.length) >= 0.035;
            }
            if (loud && audioTrack.enabled && (isRemote || !audioTrack.muted)) {
                watcher.quietFrames = 0;
                if (!watcher.speaking) setSpeaking(true);
            } else if (watcher.speaking) {
                watcher.quietFrames += 1;
                if (watcher.quietFrames >= 6) {
                    watcher.quietFrames = 0;
                    setSpeaking(false);
                }
            }
        };

        watcher.timer = setInterval(update, 100);
        speakingWatchers.set(key, watcher);
        update();
    } catch (error) {
        console.warn('Speaking monitor could not be started:', error);
    }
}

function teardownSpeakingMonitors() {
    Array.from(speakingWatchers.keys()).forEach(stopSpeakingMonitor);
    if (speakingContext) speakingContext.close().catch(() => {});
    speakingContext = null;
}

async function renegotiateCall(reason = 'media-change') {
    if (!currentCall?.id) return;

    if (isGroupMode()) {
        for (const [userId, pc] of peerConnections.entries()) {
            if (pc.signalingState !== 'stable') {
                console.log('Skipping mesh renegotiation for', userId, pc.signalingState);
                continue;
            }
            try {
                console.log('🔁 Renegotiating mesh peer', userId, reason);
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                window.socketManager.sendOffer(currentCall.id, offer, userId);
            } catch (error) {
                console.error('Mesh renegotiation failed for', userId, error);
            }
        }
        return;
    }

    if (!peerConnection) return;
    if (peerConnection.signalingState !== 'stable') {
        console.log('Skipping renegotiation, signaling state:', peerConnection.signalingState);
        return;
    }

    try {
        console.log('🔁 Renegotiating call:', reason);
        const offer = await peerConnection.createOffer();
        await peerConnection.setLocalDescription(offer);
        window.socketManager.sendOffer(currentCall.id, offer);
    } catch (error) {
        console.error('Renegotiation failed:', error);
    }
}

// Initialize
async function init() {
    console.log('=== CALL.JS INIT ===');
    
    // Cache DOM elements
    cacheElements();
    
    // Hide loading
    hideLoading();
    
    // Initialize draggable floating video
    initDraggableFloatingVideo();

    try {
        const storedNoise = await window.electronAPI.store.get('voiceNoiseSuppression');
        if (storedNoise === false) {
            denoiseEnabled = false;
            document.getElementById('noise-toggle')?.classList.remove('active');
        }
    } catch (error) {
        // ignore
    }
    
    try {
        // Get current user
        currentUser = await window.electronAPI.store.get('user');
        if (!currentUser) {
            window.electronAPI.navigate('login');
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
        remoteVideo: document.getElementById('remote-video'),
        remoteAudio: document.getElementById('remote-audio'),
        callTimer: document.getElementById('call-timer'),
        remoteName: document.getElementById('remote-name'),
        localPlaceholder: document.getElementById('local-placeholder'),
        remotePlaceholder: document.getElementById('remote-placeholder'),
        remoteAvatar: document.getElementById('remote-avatar'),
        localAvatar: document.getElementById('local-avatar'),
        
        // Screen share
        screenShareVideo: document.getElementById('screen-share-video'),
        screenShareView: document.getElementById('screen-share-view'),
        screenShareLabel: document.getElementById('screen-share-label'),
        screenShareUser: document.getElementById('screen-share-user'),
        streamInfo: document.getElementById('stream-info'),
        
        // Floating video
        floatingVideo: document.getElementById('floating-video'),
        floatingLocalVideo: document.getElementById('floating-local-video'),
        floatingPlaceholder: document.getElementById('floating-placeholder'),
        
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
    document.getElementById('close-btn')?.addEventListener('click', () => {
        endCall();
        window.electronAPI.window.close();
    });
    
    // Incoming call buttons
    document.getElementById('accept-call-btn')?.addEventListener('click', acceptCall);
    document.getElementById('decline-call-btn')?.addEventListener('click', declineCall);
    
    // Outgoing call buttons
    document.getElementById('cancel-call-btn')?.addEventListener('click', cancelCall);
    
    // Active call buttons
    document.getElementById('toggle-mic-btn')?.addEventListener('click', toggleMicrophone);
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
        if (currentCall) {
            currentCall.id = data.callId;
            if (data.isGroupCall || currentCall.targetUserIds?.length > 1) {
                enableGroupMode('call-initiated');
            }
        }
    });
    
    // Call accepted (other person answered) / participant joined in group calls
    window.socketManager.on('call-accepted', async (data) => {
        console.log('📞 Call accepted:', data);
        stopRingtone();
        
        if (currentCall) {
            currentCall.id = data.callId || currentCall.id;
        }

        const acceptedUser = data.user;
        // Second remote while already in a 1:1 PC → upgrade to multiparty mesh.
        const acceptedId = normalizePeerId(acceptedUser?.id);
        const existingRemoteId = normalizePeerId(remoteUser?.id);
        const secondRemoteJoining =
            !!peerConnection &&
            acceptedId != null &&
            existingRemoteId != null &&
            acceptedId !== existingRemoteId &&
            !isSelfId(acceptedId);

        if (
            data.isGroupCall ||
            currentCall?.targetUserIds?.length > 1 ||
            callParticipants.size > 0 ||
            peerConnections.size > 0 ||
            secondRemoteJoining
        ) {
            enableGroupMode('call-accepted');
        }

        // Self-ack: confirm UI only, never open a peer to self
        if (acceptedUser && isSelfId(acceptedUser.id)) {
            showActiveCall();
            updateParticipantsList();
            return;
        }

        // Multiparty as soon as we know about another remote (or group flag).
        if (isGroupMode() || peerConnections.size > 0 || callParticipants.size > 0 || secondRemoteJoining) {
            enableGroupMode('call-accepted-mesh');
            // Preserve original remote as mesh peer when upgrading from 1:1
            if (remoteUser?.id && !isSelfId(remoteUser.id)) {
                await ensureMeshLink(remoteUser, 'upgrade-from-1to1');
            }
            if (acceptedUser) {
                // We were already in the call, the accepting user is the newcomer.
                await ensureMeshLink(acceptedUser, 'call-accepted', 'offer');
            }
            showActiveCall();
            updateParticipantsList();
            updateVideoGridLayout();
            broadcastRoster('call-accepted');
            return;
        }
        
        // 1:1 path
        if (acceptedUser) {
            remoteUser = {
                id: acceptedUser.id,
                displayName: acceptedUser.displayName || acceptedUser.display_name || acceptedUser.username,
                avatarUrl: getAvatarUrl(acceptedUser.avatarUrl || acceptedUser.avatar_url)
            };
        }
        
        showActiveCall();
        
        if (currentCall?.isInitiator && !peerConnection) {
            await startPeerConnection(true);
        }
    });

    // Multiparty: full list of participants already in the call (received by joiner)
    window.socketManager.on('call-participants', async (data) => {
        console.log('📞 Call participants list:', data);
        if (!isCurrentCall(data.callId)) return;

        // Any roster from server means multiparty/group mesh path.
        enableGroupMode('call-participants');

        const list = data.participants || [];
        for (const raw of list) {
            if (isSelfId(raw.id || raw.userId)) continue;
            // We are the newcomer here; existing members send the offers.
            await ensureMeshLink(raw, 'call-participants', 'wait');
        }
        showActiveCall();
        updateParticipantsList();
        updateVideoGridLayout();
        broadcastRoster('call-participants');
    });

    // Roster relayed by another participant (works on servers without call:participants)
    window.socketManager.on('call-signal', async (data) => {
        if (!isCurrentCall(data?.callId)) return;
        const signal = data?.signalData;
        if (signal?.type !== 'mesh-roster') return;
        console.log('📇 Roster received from', data.fromUserId, signal.participants?.map(p => p.id));
        enableGroupMode('mesh-roster');
        await handleRosterSignal(signal.participants);
    });
    
    // Call declined
    window.socketManager.on('call-declined', (data) => {
        console.log('📞 Call declined:', data);
        if (!isCurrentCall(data.callId)) return;
        // In group calls one person declining shouldn't end the whole conference.
        if (isGroupMode()) {
            if (callParticipants.size > 0 || peerConnections.size > 0) return;
            return;
        }
        showCallEnded('Arama reddedildi');
    });
    
    // Call ended
    window.socketManager.on('call-ended', (data) => {
        console.log('📞 Call ended:', data);
        if (!isCurrentCall(data.callId)) return;
        showCallEnded('Arama sonlandırıldı');
    });
    
    // Call timeout
    window.socketManager.on('call-timeout', (data) => {
        console.log('📞 Call timeout:', data);
        if (!isCurrentCall(data.callId)) return;
        // Don't kill a live group conference if someone already joined.
        if (isGroupMode() && (callParticipants.size > 0 || peerConnections.size > 0)) return;
        showCallEnded('Arama yanıtlanmadı');
    });
    
    // Participant left
    window.socketManager.on('participant-left', (data) => {
        console.log('📞 Participant left:', data);
        if (!isCurrentCall(data.callId)) return;

        if (isGroupMode()) {
            const leftId = normalizePeerId(data.userId);
            removeCallParticipant(leftId);
            updateParticipantsList();
            if (callParticipants.size === 0) {
                showCallEnded('Tüm katılımcılar ayrıldı');
            } else {
                const first = callParticipants.values().next().value;
                if (first) remoteUser = first;
            }
            return;
        }

        showCallEnded('Karşı taraf aramadan ayrıldı');
    });
    
    // WebRTC: ICE Candidate
    window.socketManager.on('ice-candidate', async (data) => {
        console.log('🧊 ICE candidate received', data.fromUserId || '');
        if (!data.candidate) return;

        if (isGroupMode() || peerConnections.size > 0) {
            await handleMeshIceCandidate(data);
            return;
        }
        
        // If no peer connection or no remote description yet, queue the candidate
        if (!peerConnection || !peerConnection.remoteDescription) {
            console.log('🧊 Queuing ICE candidate (no remote description yet)');
            pendingIceCandidates.push(data.candidate);
            return;
        }
        
        try {
            await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
            console.log('🧊 ICE candidate added');
        } catch (e) {
            console.error('Error adding ICE candidate:', e);
        }
    });
    
    // WebRTC: Offer
    window.socketManager.on('offer', async (data) => {
        console.log('📨 Offer received', data.fromUserId || '');

        if (isGroupMode() || peerConnections.size > 0) {
            await handleMeshOffer(data);
            return;
        }
        
        // If connection is failed or closed, ignore
        if (peerConnection && (peerConnection.connectionState === 'failed' || peerConnection.connectionState === 'closed')) {
            console.log('📨 Ignoring offer - connection is failed/closed');
            return;
        }

        let rolledBack = false;
        if (peerConnection && peerConnection.signalingState !== 'stable') {
            // Both sides renegotiated at once (e.g. both started sharing). The answerer is
            // the polite peer: it drops its own offer, answers, then offers again.
            if (isCallOfferer || peerConnection.signalingState !== 'have-local-offer') {
                console.log('📨 Ignoring offer - signaling state is not stable:', peerConnection.signalingState);
                return;
            }
            try {
                await peerConnection.setLocalDescription({ type: 'rollback' });
                rolledBack = true;
            } catch (error) {
                console.warn('Rollback failed:', error);
                return;
            }
        }
        
        // Wait for local stream if not available yet (max 5 seconds)
        if (!localStream) {
            console.log('📨 Waiting for local stream before processing offer...');
            let waited = 0;
            while (!localStream && waited < 5000) {
                await new Promise(r => setTimeout(r, 100));
                waited += 100;
            }
            if (!localStream) {
                console.error('📨 Local stream not available after waiting');
                return;
            }
        }
        
        if (!peerConnection) {
            await startPeerConnection(false);
        }
        
        try {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
            await adoptCallTransceivers();
            
            // Process any pending ICE candidates
            await processPendingIceCandidates();
            
            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);
            window.socketManager.sendAnswer(currentCall.id, answer);
            if (rolledBack) setTimeout(() => renegotiateCall('glare-retry'), 300);
        } catch (e) {
            console.error('Error handling offer:', e);
        }
    });
    
    // WebRTC: Answer
    window.socketManager.on('webrtc-answer', async (data) => {
        if (isGroupMode() || peerConnections.size > 0) {
            await handleMeshAnswer(data);
            return;
        }
        await handleRemoteAnswer(data);
    });
    
    // Screen share started by remote user
    window.socketManager.on('screen-share-started', (data) => {
        console.log('📺 Remote user started screen share:', data);
        const presenter = normalizePeerId(data?.userId) ?? normalizePeerId(remoteUser?.id);
        if (presenter != null && isSelfId(presenter)) return;
        // The presenter re-announces when someone joins; only a new share grabs the stage.
        const isNewShare = !remoteScreenShareActive || normalizePeerId(remotePresenterId) !== presenter;
        remoteScreenShareActive = true;
        remotePresenterId = presenter;
        showRemoteScreenShare(presenter, data?.userName, isNewShare);
    });

    // Screen share stopped by remote user
    window.socketManager.on('screen-share-stopped', (data) => {
        console.log('📺 Remote user stopped screen share:', data);
        const presenter = normalizePeerId(data?.userId);
        if (presenter != null && remotePresenterId != null && presenter !== normalizePeerId(remotePresenterId)) return;
        remoteScreenShareActive = false;
        remotePresenterId = null;
        hideRemoteScreenShare();
    });

    // Remote microphone / camera state (keeps tiles honest even before RTP notices)
    window.socketManager.on('audio-toggled', (data) => {
        const tile = getTileForUser(data?.userId);
        tile?.classList.toggle('is-muted', !!data?.isMuted);
        updateParticipantsList();
    });

    window.socketManager.on('video-toggled', (data) => {
        const tile = getTileForUser(data?.userId);
        if (!tile) return;
        const placeholder = tile.querySelector('.video-placeholder');
        if (data?.isVideoOff) {
            placeholder?.classList.remove('hidden');
        } else {
            const video = tile.querySelector('video');
            if (hasLiveVideo(video?.srcObject)) placeholder?.classList.add('hidden');
        }
    });
}

// Process queued ICE candidates
async function processPendingIceCandidates() {
    if (pendingIceCandidates.length === 0) return;
    if (!peerConnection || !peerConnection.remoteDescription) {
        console.log('🧊 Cannot process pending ICE candidates - no peer connection or remote description');
        return;
    }
    
    console.log(`🧊 Processing ${pendingIceCandidates.length} pending ICE candidates`);
    
    const candidates = [...pendingIceCandidates];
    pendingIceCandidates = [];
    
    for (const candidate of candidates) {
        try {
            await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
            console.log('🧊 Pending ICE candidate added');
        } catch (e) {
            console.error('Error adding pending ICE candidate:', e);
        }
    }
}

// Check if event is for current call
function isCurrentCall(callId) {
    if (!currentCall) return false;
    if (!callId) return true; // No callId means apply to current
    return currentCall.id === callId;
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
        
        try {
            // Get media
            localStream = await getMedia(currentCall.callType === 'video');
            
        if (elements.localVideo) {
            elements.localVideo.srcObject = localStream;
        }

        if (!await ensureCallSocketReady()) {
            showError('Arama sunucusuna bağlanılamadı');
            return;
        }
            
        // Initiate group call via socket - tüm kullanıcıları aynı anda ara
        window.socketManager.initiateGroupCall(targetUserIds, currentCall.callType, conversationId);
            
            // Play ringtone
            playRingtone();
            
        } catch (error) {
            console.error('Error starting group call:', error);
            showError('Medya erişimi başarısız');
        }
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
        isInitiator: true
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
    
    try {
        // Get media
        localStream = await getMedia(currentCall.callType === 'video');
        
        if (elements.localVideo) {
            elements.localVideo.srcObject = localStream;
        }

        if (!await ensureCallSocketReady()) {
            showError('Arama sunucusuna bağlanılamadı');
            return;
        }
        
        // Initiate call via socket
        window.socketManager.initiateCall(targetUser.id, currentCall.callType, conversationId);
        
        // Play ringtone
        playRingtone();
        
    } catch (error) {
        console.error('Error starting call:', error);
        showError('Medya erişimi başarısız');
    }
}

function cancelCall() {
    console.log('📞 Cancelling call');
    if (currentCall?.id) {
        window.socketManager.endCall(currentCall.id);
    }
    showCallEnded('Arama iptal edildi');
}

// ============ INCOMING CALL ============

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

    // Seed call participants for group mode (caller is remote party at least)
    callParticipants.clear();
    if (currentCall.isGroupCall && remoteUser?.id) {
        upsertCallParticipant(remoteUser);
    }
    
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
}

async function acceptCall() {
    console.log('📞 Accepting call');
    stopRingtone();
    
    if (!currentCall) return;
    
    try {
        // Get media FIRST before accepting via socket
        localStream = await getMedia(currentCall.callType === 'video');
        console.log('📞 Got local stream:', localStream.getTracks().map(t => `${t.kind}:${t.enabled}`));
        
        if (elements.localVideo) {
            elements.localVideo.srcObject = localStream;
            // Prevent local playback of mic (echo)
            elements.localVideo.muted = true;
            elements.localVideo.volume = 0;
        }
        
        // Show active call
        showActiveCall();

        // Prefer mesh whenever this is a group call (flagged) or we already know it's multiparty.
        // Also: if isGroupCall arrives later via call:participants we switch then.
        if (isGroupMode()) {
            if (remoteUser?.id) {
                // Seed tile for the known caller; ensureMeshLink completes after we have call id.
                upsertCallParticipant(remoteUser);
                ensureRemoteTile(remoteUser.id, remoteUser.displayName, remoteUser.avatarUrl);
            }
            updateParticipantsList();
            updateVideoGridLayout();
            window.socketManager.acceptCall(currentCall.id);
            // We just joined; the caller was already in the call and will offer.
            if (remoteUser?.id && localStream) {
                await ensureMeshLink(remoteUser, 'accept-call', 'wait');
            }
            return;
        }
        
        // 1:1: Start peer connection (we're receiver) - now we have localStream ready
        await startPeerConnection(false);
        
        // Accept via socket AFTER peer connection is ready
        // This way when the offer arrives, we already have tracks added
        window.socketManager.acceptCall(currentCall.id);
        
    } catch (error) {
        console.error('Error accepting call:', error);
        showError('Medya erişimi başarısız');
    }
}

function declineCall() {
    console.log('📞 Declining call');
    stopRingtone();
    
    if (currentCall?.id) {
        window.socketManager.declineCall(currentCall.id);
    }
    closeWindow();
}

// ============ ACTIVE CALL ============

function showActiveCall() {
    console.log('📞 Showing active call');
    console.log('📞 Remote user:', remoteUser);
    console.log('📞 Current user:', currentUser);
    
    // Update remote user name
    if (elements.remoteName) {
        elements.remoteName.textContent = remoteUser?.displayName || 'Katılımcı';
    }
    
    // Set avatars for placeholders - düzgün URL'ler oluştur
    const remoteAvatarUrl = remoteUser?.avatarUrl || DEFAULT_AVATAR;
    const localAvatarUrl = getAvatarUrl(currentUser?.avatarUrl || currentUser?.avatar_url) || DEFAULT_AVATAR;
    
    console.log('📞 Remote avatar URL:', remoteAvatarUrl);
    console.log('📞 Local avatar URL:', localAvatarUrl);
    
    if (elements.remoteAvatar) {
        elements.remoteAvatar.src = remoteAvatarUrl;
        elements.remoteAvatar.onerror = () => {
            elements.remoteAvatar.src = DEFAULT_AVATAR;
        };
    }
    if (elements.localAvatar) {
        elements.localAvatar.src = localAvatarUrl;
        elements.localAvatar.onerror = () => {
            elements.localAvatar.src = DEFAULT_AVATAR;
        };
    }
    
    // Floating video avatar
    const floatingAvatar = document.getElementById('floating-avatar');
    if (floatingAvatar) {
        floatingAvatar.src = localAvatarUrl;
        floatingAvatar.onerror = () => {
            floatingAvatar.src = DEFAULT_AVATAR;
        };
    }
    
    // Show/hide video placeholders based on call type
    if (currentCall?.callType !== 'video') {
        elements.localPlaceholder?.classList.remove('hidden');
        elements.remotePlaceholder?.classList.remove('hidden');
    }
    const ownCameraLive = !!localStream?.getVideoTracks?.().some((track) => track.readyState === 'live' && track.enabled);
    elements.localPlaceholder?.classList.toggle('hidden', ownCameraLive);
    if (ownCameraLive && elements.localVideo && localStream) {
        elements.localVideo.srcObject = localStream;
        playMediaElement(elements.localVideo, '📹 Local preview');
    }
    
    // Update floating video
    updateFloatingVideo();
    
    // Initialize control button states
    initControlButtons();
    
    // Show active screen
    showScreen('active');
    startSpeakingMonitor('local', localStream, 'local-tile');
    
    // Start timer
    startCallTimer();
    updateParticipantsList();
    updateVideoGridLayout();
}

// Initialize control button states
function initControlButtons() {
    const micBtn = document.getElementById('toggle-mic-btn');
    const cameraBtn = document.getElementById('toggle-camera-btn');
    
    // Mic is ON by default
    if (micBtn) {
        micBtn.classList.remove('muted');
        micBtn.querySelector('.mic-on')?.classList.remove('hidden');
        micBtn.querySelector('.mic-off')?.classList.add('hidden');
    }
    
    // Camera depends on call type
    if (cameraBtn) {
        if (currentCall?.callType === 'video') {
            cameraBtn.classList.remove('muted');
            cameraBtn.querySelector('.camera-on')?.classList.remove('hidden');
            cameraBtn.querySelector('.camera-off')?.classList.add('hidden');
        } else {
            cameraBtn.classList.add('muted');
            cameraBtn.querySelector('.camera-on')?.classList.add('hidden');
            cameraBtn.querySelector('.camera-off')?.classList.remove('hidden');
        }
    }
}

let isCallOfferer = false;

// After applying a remote offer, send our camera/screen on the offer's video m-line.
async function adoptCallTransceivers() {
    if (!peerConnection) return;
    const live = peerConnection.getTransceivers().filter((t) => t.mid !== null && !t.stopped && t.currentDirection !== 'stopped');
    const video = live.find((t) => t.receiver?.track?.kind === 'video');
    if (video) {
        if (video.direction !== 'sendrecv') video.direction = 'sendrecv';
        videoTransceiver = video;
        const outgoing = screenStream?.getVideoTracks?.()[0] || localStream?.getVideoTracks?.()[0] || null;
        if (outgoing && video.sender.track !== outgoing) {
            try { await video.sender.replaceTrack(outgoing); } catch (error) { console.warn('adopt video failed', error); }
        }
    }
}

async function startPeerConnection(isInitiator) {
    console.log('🔗 Starting peer connection, initiator:', isInitiator);
    
    // Prevent duplicate peer connections
    if (peerConnection) {
        console.log('🔗 Peer connection already exists, skipping creation');
        return;
    }
    
    // Create peer connection
    peerConnection = new RTCPeerConnection(rtcConfig);
    
    // Add local tracks with detailed logging
    if (localStream) {
        const tracks = localStream.getTracks();
        console.log('🔗 Adding local tracks:', tracks.map(t => `${t.kind}:${t.enabled}`));
        tracks.forEach(track => {
            const sender = peerConnection.addTrack(track, localStream);
            console.log(`🔗 Added ${track.kind} track, sender:`, sender);
        });
    } else {
        console.warn('🔗 No local stream available!');
    }
    
    // Always add a video transceiver with sendrecv so we can add video later
    // Direction changes require renegotiation, but replaceTrack doesn't
    isCallOfferer = !!isInitiator;
    const hasVideoTrack = localStream?.getVideoTracks().length > 0;
    if (!isInitiator) {
        // The answerer must not add its own transceiver: Chromium would not pair it with
        // the offer's video m-line, so our camera/screen would never reach the caller.
        // adoptCallTransceivers() binds to the offer's m-line once it is applied.
        videoTransceiver = null;
    } else if (!hasVideoTrack) {
        // Add sendrecv video transceiver with null track - can replace later without renegotiation
        videoTransceiver = peerConnection.addTransceiver('video', { direction: 'sendrecv' });
        console.log('🔗 Added sendrecv video transceiver (for future video), mid:', videoTransceiver.mid);
    } else {
        // Find the video transceiver we added with track
        const transceivers = peerConnection.getTransceivers();
        videoTransceiver = transceivers.find(t => t.sender.track?.kind === 'video');
        console.log('🔗 Using existing video transceiver');
    }
    
    // Log all transceivers
    console.log('🔗 All transceivers:', peerConnection.getTransceivers().map(t => ({
        mid: t.mid,
        kind: t.receiver.track?.kind,
        direction: t.direction,
        senderTrack: t.sender.track?.kind
    })));
    
    // Handle ICE candidates
    peerConnection.onicecandidate = (event) => {
        if (event.candidate && currentCall?.id) {
            window.socketManager.sendIceCandidate(currentCall.id, event.candidate);
        }
    };
    
    // Handle ICE connection state for better debugging
    peerConnection.oniceconnectionstatechange = () => {
        if (!peerConnection) return;
        console.log('🧊 ICE connection state:', peerConnection.iceConnectionState);
        
        if (peerConnection.iceConnectionState === 'connected') {
            console.log('✅ ICE connected - media should flow now');
        } else if (peerConnection.iceConnectionState === 'failed') {
            console.error('❌ ICE connection failed');
            // Try to restart ICE
            peerConnection.restartIce();
        }
    };
    
    // Handle remote stream - separate audio and video handling
    peerConnection.ontrack = (event) => {
        console.log('🎥 Remote track received:', event.track.kind, 'enabled:', event.track.enabled, 'muted:', event.track.muted, 'readyState:', event.track.readyState);
        
        // Always update remoteStream reference
        if (event.streams && event.streams[0]) {
            remoteStream = event.streams[0];
        } else {
            // Create stream if not exists
            if (!remoteStream) {
                remoteStream = new MediaStream();
            }
            remoteStream.addTrack(event.track);
        }
        
        // Handle audio track separately for better reliability
        if (event.track.kind === 'audio') {
            console.log('🔊 Setting up remote audio');
            bindRemoteAudio(event.track);
            event.track.onunmute = () => {
                console.log('🔊 Remote audio track unmuted');
                bindRemoteAudio(event.track);
            };
        }
        
        // Handle video track
        if (event.track.kind === 'video') {
            console.log('📹 Setting up remote video');
            if (currentCall?.callType === 'video' || remoteScreenShareActive || !event.track.muted) {
                bindRemoteVideo(event.track);
            }
            event.track.onunmute = () => {
                console.log('📹 Remote video track unmuted');
                bindRemoteVideo(event.track);
            };
            event.track.onmute = () => {
                if (!hasLiveVideo(remoteStream)) elements.remotePlaceholder?.classList.remove('hidden');
            };
        }
        
        // Log track info for debugging
        console.log('🎥 Remote stream tracks:', remoteStream.getTracks().map(t => ({
            kind: t.kind,
            enabled: t.enabled,
            muted: t.muted,
            readyState: t.readyState
        })));
    };
    
    // Handle connection state
    peerConnection.onconnectionstatechange = () => {
        if (!peerConnection) return;
        console.log('🔗 Connection state:', peerConnection.connectionState);
        if (peerConnection.connectionState === 'failed') {
            showCallEnded('Bağlantı kesildi');
        } else if (peerConnection.connectionState === 'connected') {
            console.log('✅ Peer connection fully connected');
        }
    };
    
    // If initiator, create offer
    if (isInitiator) {
        try {
            const offer = await peerConnection.createOffer();
            await peerConnection.setLocalDescription(offer);
            window.socketManager.sendOffer(currentCall.id, offer);
        } catch (e) {
            console.error('Error creating offer:', e);
        }
    }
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
    console.log('📞 Call ended:', message);
    
    stopRingtone();
    cleanup();
    
    // Update UI
    if (elements.endedText) elements.endedText.textContent = message;
    if (elements.endedDuration) elements.endedDuration.textContent = `Süre: ${formatDuration(callDuration)}`;
    if (elements.endedAvatar) elements.endedAvatar.src = remoteUser?.avatarUrl || DEFAULT_AVATAR;
    
    // Show ended screen
    showScreen('ended');
}

function showError(message) {
    showCallEnded(message);
}

function callAgain() {
    if (remoteUser && currentCall) {
        // The callee never got targetUserIds; rebuild them from who was in the call.
        const groupTargets = currentCall.targetUserIds?.length
            ? currentCall.targetUserIds
            : [...callParticipants.keys()].filter((id) => !isSelfId(id));
        const callData = currentCall.isGroupCall && groupTargets.length
            ? {
                isGroupCall: true,
                targetUserIds: groupTargets,
                groupName: remoteUser.displayName,
                type: currentCall.callType,
                conversationId: currentCall.conversationId
            }
            : {
                targetUser: remoteUser,
                type: currentCall.callType,
                conversationId: currentCall.conversationId
            };
        cleanup();
        startOutgoingCall(callData);
    }
}

function closeWindow() {
    cleanup();
    window.electronAPI.navigate('main');
}

// ============ MEDIA CONTROLS ============

function toggleMicrophone() {
    if (!localStream) {
        console.log('No local stream for mic toggle');
        return;
    }
    
    const audioTrack = localStream.getAudioTracks()[0];
    if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        console.log('Microphone:', audioTrack.enabled ? 'ON' : 'OFF');
        
        const btn = document.getElementById('toggle-mic-btn');
        const micOn = btn?.querySelector('.mic-on');
        const micOff = btn?.querySelector('.mic-off');
        
        if (audioTrack.enabled) {
            btn?.classList.remove('muted');
            micOn?.classList.remove('hidden');
            micOff?.classList.add('hidden');
        } else {
            btn?.classList.add('muted');
            micOn?.classList.add('hidden');
            micOff?.classList.remove('hidden');
        }
        document.getElementById('local-tile')?.classList.toggle('is-muted', !audioTrack.enabled);
        emitMediaState('audio');
        updateParticipantsList();
    }
}

// Let the other participants know when our mic / camera changes, so their
// tiles switch to the avatar right away instead of freezing on the last frame.
function emitMediaState(kind) {
    const socket = window.socketManager?.socket;
    if (!socket || !currentCall?.id) return;
    if (kind === 'audio') {
        const audioTrack = localStream?.getAudioTracks?.()[0];
        socket.emit('call:toggle-audio', { callId: currentCall.id, isMuted: !!audioTrack && !audioTrack.enabled });
    } else {
        const cameraOn = !!localStream?.getVideoTracks?.().some((track) => track.readyState === 'live');
        socket.emit('call:toggle-video', { callId: currentCall.id, isVideoOff: !cameraOn && !screenStream });
    }
}

function announceLocalMediaState() {
    emitMediaState('audio');
    emitMediaState('video');
}

async function toggleCamera() {
    if (!localStream) {
        console.log('No local stream for camera toggle');
        return;
    }
    
    let videoTrack = localStream.getVideoTracks()[0];
    
    if (videoTrack) {
        if (videoTrack.enabled) {
            // Kamerayı kapat - track'i durdur (fiziksel olarak kapatır)
            videoTrack.stop();
            localStream.removeTrack(videoTrack);
            
            // Peer connection'dan da kaldır (ekran paylaşımı sürüyorsa yayına dokunma)
            if (!screenStream) {
                await replaceTrackOnAllPeers('video', null);
                if (!isGroupMode() && peerConnection && videoTransceiver && videoTransceiver.sender) {
                    await renegotiateCall('camera-disabled');
                } else if (isGroupMode()) {
                    await renegotiateCall('camera-disabled');
                }
            }
            
            // Local video'yu temizle
            if (elements.localVideo) {
                elements.localVideo.srcObject = localStream;
            }
            
            console.log('Camera: OFF (track stopped)');
            updateCameraUI(false);
        } else {
            // Bu duruma düşmemeli çünkü track durmuş olmalı
            addCameraTrack();
        }
    } else {
        // No video track - need to add one (voice call -> video)
        console.log('No video track, attempting to add camera...');
        addCameraTrack();
    }
}

async function addCameraTrack() {
    try {
        // First check if we have permission
        const permissionStatus = await navigator.permissions.query({ name: 'camera' }).catch(() => null);
        
        if (permissionStatus && permissionStatus.state === 'denied') {
            console.error('Camera permission denied');
            alert('Kamera izni verilmedi. Lütfen tarayıcı ayarlarından kamera iznini etkinleştirin.');
            return;
        }
        
        const videoStream = await navigator.mediaDevices.getUserMedia({
            video: getCameraConstraints()
        });
        
        const videoTrack = videoStream.getVideoTracks()[0];
        
        if (!videoTrack) {
            console.error('No video track available');
            return;
        }
        
        // Add to local stream
        if (localStream) {
            localStream.addTrack(videoTrack);
        }
        
        // Update local video
        if (elements.localVideo) {
            elements.localVideo.srcObject = localStream;
        }
        
        // Add to peer connection(s) — 1:1 and group mesh. While screen sharing the
        // video sender carries the stream, so the camera stays a local preview.
        if (screenStream) {
            console.log('Camera enabled locally while screen sharing');
        } else if (isGroupMode() && peerConnections.size > 0) {
            await replaceTrackOnAllPeers('video', videoTrack);
            await renegotiateCall('camera-enabled');
        } else if (peerConnection) {
            console.log('📡 Using global videoTransceiver:', videoTransceiver ? {
                mid: videoTransceiver.mid,
                direction: videoTransceiver.direction
            } : 'NONE');
            
            if (videoTransceiver && videoTransceiver.sender) {
                // Use existing transceiver - just replace track
                await videoTransceiver.sender.replaceTrack(videoTrack);
                console.log('✅ Video track replaced on videoTransceiver');
            } else {
                // No video transceiver, add track directly (this creates a new transceiver)
                const sender = peerConnection.addTrack(videoTrack, localStream);
                // Find the new transceiver for this sender
                videoTransceiver = peerConnection.getTransceivers().find(t => t.sender === sender);
                console.log('✅ Video track added directly');
            }

            await renegotiateCall('camera-enabled');
        }
        
        updateCameraUI(true);
        await applyOutgoingVideoQuality();
        console.log('Camera track added successfully');
    } catch (error) {
        console.error('Error adding camera:', error);
        
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
            alert('Kamera izni verilmedi. Lütfen sistem ayarlarından kamera iznini etkinleştirin.');
        } else if (error.name === 'NotFoundError') {
            alert('Kamera bulunamadı. Lütfen bir kamera bağlayın.');
        } else {
            alert('Kamera açılırken bir hata oluştu: ' + error.message);
        }
    }
}

function updateCameraUI(isOn) {
    const btn = document.getElementById('toggle-camera-btn');
    const cameraOn = btn?.querySelector('.camera-on');
    const cameraOff = btn?.querySelector('.camera-off');
    
    if (isOn) {
        btn?.classList.remove('muted');
        cameraOn?.classList.remove('hidden');
        cameraOff?.classList.add('hidden');
        elements.localPlaceholder?.classList.add('hidden');
        if (elements.localVideo && localStream) {
            elements.localVideo.srcObject = localStream;
            playMediaElement(elements.localVideo, '📹 Local preview');
        }
    } else {
        btn?.classList.add('muted');
        cameraOn?.classList.add('hidden');
        cameraOff?.classList.remove('hidden');
        elements.localPlaceholder?.classList.remove('hidden');
    }
    emitMediaState('video');
    scheduleGridLayout();
}

// Screen share state
let screenStream = null;

// Toggle screen share
async function toggleScreenShare() {
    const btn = document.getElementById('toggle-screen-share-btn');
    
    if (screenStream) {
        // Stop screen share
        screenShareStopping = true;
        screenStream.getTracks().forEach(track => track.stop());
        screenStream = null;
        
        // Restore original camera track if available (1:1 + group mesh)
        const cameraTrack = localStream?.getVideoTracks()[0] || null;
        if (isGroupMode() || peerConnection) {
            await replaceTrackOnAllPeers('video', cameraTrack);
            await renegotiateCall('screen-share-stopped');
            console.log('✅ Restored camera track (or null)');
        }
        
        // Notify remote user that screen share stopped
        window.socketManager.socket?.emit('call:screen-share-stop', { callId: currentCall?.id });
        
        btn?.classList.remove('active');
        btn?.classList.remove('screen-sharing');
        // Update icon
        btn?.querySelector('.icon-on')?.classList.remove('hidden');
        btn?.querySelector('.icon-off')?.classList.add('hidden');
        hideScreenShare();
        screenShareStopping = false;
        await applyOutgoingVideoQuality();
        emitMediaState('video');
        
        console.log('Screen share stopped');
    } else {
        // Start screen share using Electron API
        try {
            // Show screen picker dialog
            await showScreenPicker();
        } catch (error) {
            console.error('Error starting screen share:', error);
        }
    }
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

// Start screen share with selected source
async function startScreenShare(sourceId) {
    try {
        const btn = document.getElementById('toggle-screen-share-btn');
        
        // Get quality settings
        const quality = streamQualitySettings || { width: 1920, height: 1080, frameRate: 30 };
        
        try {
            screenStream = await captureDesktopSource(sourceId, quality);
        } catch (captureError) {
            console.error('Screen capture failed:', captureError);
            alert('Bu ekran paylaşılamadı (' + (captureError?.name || 'hata') + '). Başka bir ekran veya pencere deneyin.');
            return;
        }
        
        // Show screen share view
        showScreenShare(sourceId);
        
        btn?.classList.add('active');
        btn?.classList.add('screen-sharing');
        // Update icon
        btn?.querySelector('.icon-on')?.classList.add('hidden');
        btn?.querySelector('.icon-off')?.classList.remove('hidden');
        
        // Handle stream end
        screenStream.getVideoTracks()[0].onended = () => {
            if (!screenShareStopping && screenStream) {
                toggleScreenShare();
            }
        };
        
        // Send screen share to all peers
        if ((peerConnection || peerConnections.size > 0) && screenStream) {
            const screenVideoTrack = screenStream.getVideoTracks()[0];
            
            if (isGroupMode() && peerConnections.size > 0) {
                await replaceTrackOnAllPeers('video', screenVideoTrack);
            } else if (peerConnection) {
                console.log('📡 Using global videoTransceiver for screen share:', videoTransceiver ? {
                    mid: videoTransceiver.mid,
                    direction: videoTransceiver.direction
                } : 'NONE');
                
                if (!videoTransceiver) await adoptCallTransceivers();
                if (videoTransceiver && videoTransceiver.sender) {
                    if (videoTransceiver.direction !== 'sendrecv') videoTransceiver.direction = 'sendrecv';
                    await videoTransceiver.sender.replaceTrack(screenVideoTrack);
                    console.log('✅ Screen share track replaced');
                } else {
                    const sender = peerConnection.addTrack(screenVideoTrack, screenStream);
                    videoTransceiver = peerConnection.getTransceivers().find(t => t.sender === sender);
                    console.log('✅ Screen share track added');
                }
            }
            await applyStreamQualityToActiveShare();
            await renegotiateCall('screen-share-started');
            
            // Notify remote user that screen share started
            window.socketManager.socket?.emit('call:screen-share-start', { callId: currentCall?.id });
        }
        
        console.log('Screen share started');
    } catch (error) {
        console.error('Error starting screen share:', error);
    }
}

// --- Screen share on stage -------------------------------------------------
function setScreenTile({ stream = null, ownerName = 'Sen' } = {}) {
    const tile = elements.screenShareView;
    const video = elements.screenShareVideo;
    if (!tile || !video) return;
    const nameEl = document.getElementById('screen-share-tile-user');
    if (nameEl) nameEl.textContent = ownerName;
    if (stream) {
        const tracks = stream.getVideoTracks();
        video.srcObject = tracks.length ? new MediaStream(tracks) : null;
        video.muted = true;
        if (video.srcObject) playMediaElement(video, '📺 Screen share');
        tile.classList.remove('hidden');
    } else {
        video.srcObject = null;
        tile.classList.add('hidden');
    }
}

function setStreamHeader(ownerName, qualityText) {
    const label = document.getElementById('screen-share-label');
    const live = !!ownerName;
    label?.classList.toggle('hidden', !live);
    if (elements.screenShareUser) {
        // No Turkish suffix guessing ("Alice'nın"): use a neutral phrase instead.
        elements.screenShareUser.textContent = !ownerName ? ''
            : ownerName === 'Sen' ? 'Ekranını paylaşıyorsun' : `${ownerName} ekranını paylaşıyor`;
    }
    elements.streamInfo?.classList.toggle('hidden', !live);
    const qualityDisplay = document.getElementById('stream-quality');
    if (qualityDisplay) {
        qualityDisplay.textContent = qualityText || '';
        qualityDisplay.classList.toggle('hidden', !qualityText);
    }
}

function localStreamQualityText() {
    const q = streamQualitySettings || { height: 1080, frameRate: 30 };
    return `${q.height}p ${q.frameRate} FPS`;
}

// Local screen share: stream on stage, own camera stays in the side column.
function showScreenShare() {
    autoFocusScreen = true;
    setScreenTile({ stream: screenStream, ownerName: 'Sen' });
    document.getElementById('local-tile')?.classList.add('is-presenting');
    setStreamHeader('Sen', localStreamQualityText());
    applyStageLayout();
    updateParticipantsList();
    console.log('📺 Screen share shown');
}

function hideScreenShare() {
    document.getElementById('local-tile')?.classList.remove('is-presenting');

    // Local preview goes back to the camera (or the avatar when there is none).
    if (elements.localVideo && localStream) {
        elements.localVideo.srcObject = localStream;
    }
    const hasVideo = localStream?.getVideoTracks().some((track) => track.readyState === 'live' && track.enabled);
    elements.localPlaceholder?.classList.toggle('hidden', !!hasVideo);

    if (remoteScreenShareActive) {
        refreshRemoteScreenShare();
    } else {
        setScreenTile({ stream: null });
        setStreamHeader(null);
        applyStageLayout();
    }
    updateParticipantsList();
    console.log('📺 Screen share hidden');
}

function remotePresenterStream() {
    if (isGroupMode()) {
        const id = normalizePeerId(remotePresenterId);
        return id == null ? null : remoteStreamsByUser.get(id) || null;
    }
    return remoteStream;
}

function remotePresenterName(fallback) {
    if (isGroupMode()) {
        const id = normalizePeerId(remotePresenterId);
        return callParticipants.get(id)?.displayName || fallback || 'Katılımcı';
    }
    return remoteUser?.displayName || fallback || 'Katılımcı';
}

function clearPresentingTiles() {
    document.querySelectorAll('.video-tile.is-presenting:not(.local)')
        .forEach((tile) => tile.classList.remove('is-presenting'));
}

// Remote screen share: their stream on stage, their camera slot shows "YAYINDA".
function showRemoteScreenShare(userId = remotePresenterId, userName = '', grabStage = true) {
    clearPresentingTiles();
    getTileForUser(userId)?.classList.add('is-presenting');
    if (grabStage) autoFocusScreen = true;
    if (!screenStream) {
        const name = remotePresenterName(userName);
        setScreenTile({ stream: remotePresenterStream() || new MediaStream(), ownerName: name });
        setStreamHeader(name, '');
    }
    applyStageLayout();
    updateParticipantsList();
}

// Re-attach the presenter's video once the track actually arrives or changes.
function refreshRemoteScreenShare() {
    if (!remoteScreenShareActive || screenStream) return;
    const name = remotePresenterName();
    setScreenTile({ stream: remotePresenterStream() || new MediaStream(), ownerName: name });
    setStreamHeader(name, '');
    getTileForUser(remotePresenterId)?.classList.add('is-presenting');
    applyStageLayout();
}

function hideRemoteScreenShare() {
    clearPresentingTiles();
    if (screenStream) {
        // Our own share keeps the stage.
        setScreenTile({ stream: screenStream, ownerName: 'Sen' });
        setStreamHeader('Sen', localStreamQualityText());
    } else {
        setScreenTile({ stream: null });
        setStreamHeader(null);
    }
    applyStageLayout();
    updateParticipantsList();
}

// The old floating self-view overlapped the stage; the local tile now lives in
// the side column instead, so this only makes sure the overlay stays hidden.
function updateFloatingVideo() {
    elements.floatingVideo?.classList.add('hidden');
}

// Initialize draggable floating video
function initDraggableFloatingVideo() {
    const floating = elements.floatingVideo;
    if (!floating) return;
    
    let isDragging = false;
    let startX, startY, initialX, initialY;
    
    floating.addEventListener('mousedown', (e) => {
        isDragging = true;
        startX = e.clientX;
        startY = e.clientY;
        const rect = floating.getBoundingClientRect();
        initialX = rect.left;
        initialY = rect.top;
        floating.style.cursor = 'grabbing';
    });
    
    document.addEventListener('mousemove', (e) => {
        if (!isDragging) return;
        
        const deltaX = e.clientX - startX;
        const deltaY = e.clientY - startY;
        
        let newX = initialX + deltaX;
        let newY = initialY + deltaY;
        
        // Constrain to window bounds
        const maxX = window.innerWidth - floating.offsetWidth;
        const maxY = window.innerHeight - floating.offsetHeight;
        
        newX = Math.max(0, Math.min(newX, maxX));
        newY = Math.max(0, Math.min(newY, maxY));
        
        floating.style.left = newX + 'px';
        floating.style.top = newY + 'px';
        floating.style.right = 'auto';
        floating.style.bottom = 'auto';
    });
    
    document.addEventListener('mouseup', () => {
        if (isDragging) {
            isDragging = false;
            floating.style.cursor = 'grab';
        }
    });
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

    if (isGroupMode() && callParticipants.size > 0) {
        for (const p of callParticipants.values()) {
            participants.push({
                id: p.id,
                name: p.displayName,
                avatar: p.avatarUrl,
                isSelf: false
            });
        }
    } else if (remoteUser) {
        participants.push({
            id: remoteUser.id,
            name: remoteUser.displayName,
            avatar: remoteUser.avatarUrl,
            isSelf: false
        });
    }
    
    // Update count badges
    if (countBadge) {
        countBadge.textContent = participants.length;
    }
    const panelCount = document.getElementById('participants-panel-count');
    if (panelCount) panelCount.textContent = String(participants.length);

    const presenter = normalizePeerId(remotePresenterId);
    list.innerHTML = participants.map((p) => {
        const live = p.isSelf ? !!screenStream : (remoteScreenShareActive && normalizePeerId(p.id) === presenter)
            || (!isGroupMode() && !p.isSelf && remoteScreenShareActive);
        const muted = p.isSelf
            ? document.getElementById('local-tile')?.classList.contains('is-muted')
            : getTileForUser(p.id)?.classList.contains('is-muted');
        return `
            <div class="participant-item ${p.isSelf ? 'self' : ''}">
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

    updateVideoGridLayout();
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

// Toggle video fullscreen
let fullscreenElement = null;

function toggleVideoFullscreen(elementId) {
    const element = document.getElementById(elementId);
    if (!element) return;
    
    if (fullscreenElement === element) {
        // Exit fullscreen
        element.classList.remove('fullscreen');
        fullscreenElement = null;
        document.body.classList.remove('call-fullscreen-active');
    } else {
        // Exit previous fullscreen if any
        if (fullscreenElement) {
            fullscreenElement.classList.remove('fullscreen');
        }
        // Enter fullscreen
        element.classList.add('fullscreen');
        fullscreenElement = element;
        document.body.classList.add('call-fullscreen-active');
    }
}

// Exit fullscreen on ESC key
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && fullscreenElement) {
        fullscreenElement.classList.remove('fullscreen');
        fullscreenElement = null;
        document.body.classList.remove('call-fullscreen-active');
    }
});

// Toggle noise suppression
function toggleNoiseSuppression() {
    const toggle = document.getElementById('noise-toggle');
    toggle?.classList.toggle('active');
    
    // Apply to audio track
    if (localStream) {
        const audioTrack = rawAudioTrack || localStream.getAudioTracks()[0];
        if (audioTrack) {
            const isActive = toggle?.classList.contains('active');
            denoiseEnabled = !!isActive;
            if (denoiseEnabled) {
                applyDenoiseToStream(localStream);
            } else {
                teardownDenoise(true);
            }
            audioTrack.applyConstraints({
                noiseSuppression: isActive,
                advanced: [{
                    googNoiseSuppression: isActive,
                    googHighpassFilter: isActive,
                    googTypingNoiseDetection: isActive
                }]
            }).catch(e => console.warn('Noise suppression not supported:', e));
        }
    }
}

// Toggle echo cancellation
function toggleEchoCancellation() {
    const toggle = document.getElementById('echo-toggle');
    toggle?.classList.toggle('active');
    
    // Apply to audio track
    if (localStream) {
        const audioTrack = rawAudioTrack || localStream.getAudioTracks()[0];
        if (audioTrack) {
            const isActive = toggle?.classList.contains('active');
            audioTrack.applyConstraints({
                echoCancellation: isActive,
                advanced: [{
                    googEchoCancellation: isActive
                }]
            }).catch(e => console.warn('Echo cancellation not supported:', e));
        }
    }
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
            if (peerConnection) {
                const stats = await peerConnection.getStats();
                let html = '<strong>WebRTC Stats</strong><br>';
                stats.forEach(report => {
                    if (report.type === 'inbound-rtp' || report.type === 'outbound-rtp') {
                        html += `${report.kind}: ${report.bytesReceived || report.bytesSent || 0} bytes<br>`;
                    }
                });
                overlay.innerHTML = html;
            }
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

// Every RTCRtpSender that currently carries our video (1:1 or one per mesh peer).
function getVideoSenders() {
    if (isGroupMode()) {
        return [...peerVideoTransceivers.values()].map((t) => t?.sender).filter(Boolean);
    }
    if (videoTransceiver?.sender) return [videoTransceiver.sender];
    return peerConnection?.getSenders?.().filter((sender) => sender.track?.kind === 'video') || [];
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
    const peers = isGroupMode() ? Math.max(1, peerVideoTransceivers.size) : 1;
    return Math.round((base * fpsFactor) / Math.sqrt(peers));
}

async function applyOutgoingVideoQuality() {
    const isScreen = !!screenStream;
    const settings = isScreen ? streamQualitySettings : cameraQualitySettings;
    const maxBitrate = targetBitrate(settings, isScreen);
    await Promise.all(getVideoSenders().map(async (sender) => {
        if (!sender?.getParameters || !sender?.setParameters || !sender.track) return;
        try {
            const parameters = sender.getParameters();
            parameters.encodings = parameters.encodings?.length ? parameters.encodings : [{}];
            parameters.encodings[0].maxBitrate = maxBitrate;
            parameters.encodings[0].maxFramerate = settings.frameRate;
            parameters.degradationPreference = isScreen ? 'maintain-resolution' : 'balanced';
            await sender.setParameters(parameters);
        } catch (error) {
            console.warn('Video sender quality update failed:', error);
        }
    }));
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
        setStreamHeader('Sen', localStreamQualityText());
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
    if (!screenStream) await applyOutgoingVideoQuality();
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
        micSelect?.addEventListener('change', (e) => switchAudioInput(e.target.value));
        speakerSelect?.addEventListener('change', (e) => switchAudioOutput(e.target.value));
        cameraSelect?.addEventListener('change', (e) => switchVideoInput(e.target.value));
        
        // Add volume slider event listeners
        const micVolume = document.getElementById('mic-volume');
        const speakerVolume = document.getElementById('speaker-volume');
        
        micVolume?.addEventListener('input', (e) => {
            const volume = e.target.value / 100;
            setMicVolume(volume);
        });
        
        speakerVolume?.addEventListener('input', (e) => {
            const volume = e.target.value / 100;
            setSpeakerVolume(volume);
        });
        
    } catch (error) {
        console.error('Error loading media devices:', error);
    }
}

// Set microphone gain/volume
function setMicVolume(volume) {
    // Note: We can't directly set mic volume, but we can use a GainNode
    // This would require creating an AudioContext for the local stream
    console.log('Mic volume set to:', volume);
    
    // Store the volume for later use if needed
    window.micVolume = volume;
}

// Set speaker volume
function setSpeakerVolume(volume) {
    remoteAudioVolume = volume;

    if (elements.remoteAudio) {
        elements.remoteAudio.volume = preferredSpeakerId ? volume : 0;
    }
    if (elements.remoteVideo && !elements.remoteVideo.muted) {
        elements.remoteVideo.volume = volume;
    }
    if (remotePlaybackGain) {
        remotePlaybackGain.gain.value = volume;
    }
    applySpeakerSinkToMeshAudio();
    console.log('Speaker volume set to:', volume);
}

// Switch audio input device (microphone)
async function switchAudioInput(deviceId) {
    try {
        const newStream = await navigator.mediaDevices.getUserMedia({
            audio: { deviceId: { exact: deviceId } }
        });
        
        const newAudioTrack = newStream.getAudioTracks()[0];
        
        // Replace track in local stream
        if (localStream) {
            const oldTrack = localStream.getAudioTracks()[0];
            if (oldTrack) {
                localStream.removeTrack(oldTrack);
                oldTrack.stop();
            }
            localStream.addTrack(newAudioTrack);
        }
        
        // Replace track in peer connection(s)
        await replaceTrackOnAllPeers('audio', newAudioTrack);

        rawAudioTrack = newAudioTrack;
        processedAudioTrack = null;
        await applyDenoiseToStream(localStream);
        startSpeakingMonitor('local', localStream, 'local-tile');
        
        console.log('Switched to microphone:', deviceId);
        closeAllDropdowns();
    } catch (error) {
        console.error('Error switching microphone:', error);
    }
}

// Switch audio output device (speaker)
async function switchAudioOutput(deviceId) {
    try {
        preferredSpeakerId = deviceId || null;

        if (!elements.remoteAudio) {
            closeAllDropdowns();
            return;
        }

        if (preferredSpeakerId && typeof elements.remoteAudio.setSinkId !== 'function') {
            console.warn('setSinkId not supported on this browser');
            closeAllDropdowns();
            return;
        }

        await syncRemoteAudioOutputMode();
        console.log('Switched to speaker:', preferredSpeakerId || 'default');
        closeAllDropdowns();
    } catch (error) {
        console.error('Error switching speaker:', error);
    }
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
        
        // Update local video preview
        if (elements.localVideo) {
            elements.localVideo.srcObject = localStream;
        }
        
        // Replace track in peer connection(s) unless a screen share owns the sender
        if (!screenStream) {
            await replaceTrackOnAllPeers('video', newVideoTrack);
            await renegotiateCall('camera-switched');
            await applyOutgoingVideoQuality();
        }
        
        console.log('Switched to camera:', deviceId);
        closeAllDropdowns();
    } catch (error) {
        console.error('Error switching camera:', error);
    }
}

// ============ HELPERS ============

async function applyDenoiseToStream(stream) {
    if (!denoiseEnabled) return stream;
    if (!stream) return stream;
    if (!window.AudioWorkletNode) return stream;

    const audioTrack = stream.getAudioTracks()[0];
    if (!audioTrack) return stream;

    try {
        teardownDenoise(false);

        rawAudioTrack = audioTrack;
        denoiseContext = new (window.AudioContext || window.webkitAudioContext)();
        await denoiseContext.audioWorklet.addModule(getDenoiseWorkletUrl());

        denoiseNode = new AudioWorkletNode(denoiseContext, 'rnnoise-processor', {
            processorOptions: { wasmUrl: getDenoiseWasmUrl() }
        });

        const source = denoiseContext.createMediaStreamSource(new MediaStream([audioTrack]));
        const destination = denoiseContext.createMediaStreamDestination();
        source.connect(denoiseNode).connect(destination);

        processedAudioTrack = destination.stream.getAudioTracks()[0];
        if (!processedAudioTrack) return stream;

        stream.removeTrack(audioTrack);
        stream.addTrack(processedAudioTrack);

        await replaceTrackOnAllPeers('audio', processedAudioTrack);
    } catch (error) {
        console.warn('Denoise setup failed:', error);
    }

    return stream;
}

function teardownDenoise(restoreTrack = true) {
    if (denoiseNode) {
        try {
            denoiseNode.disconnect();
        } catch (e) {}
    }
    denoiseNode = null;

    if (denoiseContext) {
        denoiseContext.close().catch(() => {});
        denoiseContext = null;
    }

    if (restoreTrack && rawAudioTrack && localStream) {
        if (processedAudioTrack) {
            localStream.removeTrack(processedAudioTrack);
        }
        if (!localStream.getAudioTracks().includes(rawAudioTrack)) {
            localStream.addTrack(rawAudioTrack);
        }
    }

    processedAudioTrack = null;
    rawAudioTrack = null;
}

async function getMedia(withVideo = false) {
    const constraints = {
        audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
            advanced: [{
                googEchoCancellation: true,
                googNoiseSuppression: true,
                googAutoGainControl: true,
                googHighpassFilter: true,
                googTypingNoiseDetection: true
            }]
        },
        video: withVideo ? getCameraConstraints() : false
    };
    
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    return await applyDenoiseToStream(stream);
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
}

function startCallTimer() {
    callDuration = 0;
    if (callTimer) clearInterval(callTimer);
    
    callTimer = setInterval(() => {
        callDuration++;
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

    teardownDenoise(false);
    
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
    
    // Close peer connection(s)
    if (peerConnection) {
        peerConnection.close();
        peerConnection = null;
    }
    clearGroupCallState();
    
    // Clear video transceiver reference
    videoTransceiver = null;
    fullscreenElement?.classList.remove('fullscreen');
    fullscreenElement = null;
    document.body.classList.remove('call-fullscreen-active');
    
    // Clear pending ICE candidates
    pendingIceCandidates = [];
    
    // Clear video elements
    if (elements.localVideo) elements.localVideo.srcObject = null;
    if (elements.remoteVideo) elements.remoteVideo.srcObject = null;
    if (elements.remoteAudio) elements.remoteAudio.srcObject = null;
    
    const screenVideo = document.getElementById('screen-share-video');
    if (screenVideo) screenVideo.srcObject = null;
    remoteScreenShareActive = false;
    remotePresenterId = null;
    pinnedTileId = null;
    autoFocusScreen = true;
    clearPresentingTiles();
    document.getElementById('local-tile')?.classList.remove('is-presenting', 'is-muted');
    document.getElementById('remote-tile')?.classList.remove('is-muted');
    setScreenTile({ stream: null });
    setStreamHeader(null);
    applyStageLayout();
    
    remoteStream = null;
    remoteAudioStream = null;
    teardownRemotePlaybackGraph();
}

// Start when DOM is ready
document.addEventListener('DOMContentLoaded', init);
