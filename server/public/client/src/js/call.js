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
    updateVideoGridLayout();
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
    tile.innerHTML = `
        <video id="remote-video-${userId}" autoplay playsinline muted></video>
        <audio id="remote-audio-${userId}" class="mesh-audio-keepalive" autoplay playsinline muted></audio>
        <audio id="remote-audio-out-${userId}" class="mesh-audio-out" autoplay playsinline></audio>
        <div class="video-placeholder" id="remote-placeholder-${userId}">
            <div class="avatar-wrapper">
                <img class="remote-avatar-dyn" src="${avatarUrl || DEFAULT_AVATAR}" alt="Avatar" onerror="this.src='${DEFAULT_AVATAR}'">
            </div>
        </div>
        <div class="tile-info">
            <span class="tile-name">${displayName || 'Katılımcı'}</span>
            <div class="tile-indicators"></div>
        </div>
    `;

    const localTile = document.getElementById('local-tile');
    if (localTile) {
        grid.insertBefore(tile, localTile);
    } else {
        grid.appendChild(tile);
    }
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

    // Ensure bidirectional audio receiving even if only audio call
    const hasAudioSender = pc.getTransceivers().some(t => t.receiver?.track?.kind === 'audio' || t.sender?.track?.kind === 'audio');
    if (!hasAudioSender && !localStream?.getAudioTracks()?.length) {
        pc.addTransceiver('audio', { direction: 'recvonly' });
    }

    const hasVideoTrack = localStream?.getVideoTracks().length > 0;
    let transceiver = pc.getTransceivers().find(t => t.sender.track?.kind === 'video') || null;
    if (!transceiver && hasVideoTrack) {
        transceiver = pc.getTransceivers().find(t => t.receiver?.track?.kind === 'video') || null;
    }
    if (!transceiver) {
        // Keep a video m-line for later camera/screen share without needing full renegotiation glitches
        transceiver = pc.addTransceiver('video', { direction: hasVideoTrack ? 'sendrecv' : 'recvonly' });
    }
    peerVideoTransceivers.set(userId, transceiver);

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
        };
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
        await processPendingIceForPeer(fromUserId);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendMeshAnswer(currentCall.id, answer, fromUserId);
    } catch (error) {
        console.error('Error handling mesh offer:', error);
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

    if (remoteScreenShareActive && elements.screenShareVideo) {
        elements.screenShareVideo.srcObject = new MediaStream(videoTracks);
        playMediaElement(elements.screenShareVideo, '📺 Remote screen share');
    }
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
    try { watcher.source.disconnect(); } catch (error) {}
    try { watcher.analyser.disconnect(); } catch (error) {}
    document.getElementById(watcher.tileId)?.classList.remove('speaking');
    speakingWatchers.delete(key);
}

function startSpeakingMonitor(key, stream, tileId) {
    const audioTrack = stream?.getAudioTracks?.().find((track) => track.readyState === 'live');
    if (!audioTrack) return;

    stopSpeakingMonitor(key);
    const context = ensureSpeakingContext();
    if (!context) return;

    try {
        const source = context.createMediaStreamSource(new MediaStream([audioTrack]));
        const analyser = context.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        const samples = new Uint8Array(analyser.fftSize);
        const watcher = { source, analyser, frameId: 0, tileId, speaking: false, quietFrames: 0 };
        const update = () => {
            analyser.getByteTimeDomainData(samples);
            let energy = 0;
            for (let index = 0; index < samples.length; index += 1) {
                const centered = (samples[index] - 128) / 128;
                energy += centered * centered;
            }
            const rms = Math.sqrt(energy / samples.length);
            if (rms >= 0.035 && audioTrack.enabled && !audioTrack.muted) {
                watcher.quietFrames = 0;
                if (!watcher.speaking) {
                    watcher.speaking = true;
                    document.getElementById(tileId)?.classList.add('speaking');
                }
            } else if (watcher.speaking) {
                watcher.quietFrames += 1;
                if (watcher.quietFrames >= 10) {
                    watcher.speaking = false;
                    watcher.quietFrames = 0;
                    document.getElementById(tileId)?.classList.remove('speaking');
                }
            }
            watcher.frameId = requestAnimationFrame(update);
        };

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
    
    // Video tile click for fullscreen toggle
    document.getElementById('remote-tile')?.addEventListener('click', () => {
        toggleVideoFullscreen('remote-tile');
    });
    document.getElementById('local-tile')?.addEventListener('click', () => {
        toggleVideoFullscreen('local-tile');
    });
    document.getElementById('screen-share-view')?.addEventListener('click', () => {
        toggleVideoFullscreen('screen-share-view');
    });
    document.getElementById('fullscreen-btn')?.addEventListener('click', () => {
        const targetId = elements.screenShareView?.classList.contains('active')
            ? 'screen-share-view'
            : 'remote-tile';
        toggleVideoFullscreen(targetId);
    });
    
    // Participants panel close
    document.getElementById('close-participants-btn')?.addEventListener('click', () => {
        document.getElementById('participants-panel')?.classList.add('hidden');
    });
    
    // More options dropdown items
    document.getElementById('noise-suppression-toggle')?.addEventListener('click', toggleNoiseSuppression);
    document.getElementById('echo-cancel-toggle')?.addEventListener('click', toggleEchoCancellation);
    document.getElementById('stats-toggle')?.addEventListener('click', toggleStats);
    
    // Stream quality change
    document.getElementById('stream-quality-select')?.addEventListener('change', updateStreamQuality);
    document.getElementById('stream-fps-select')?.addEventListener('change', updateStreamQuality);
    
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

        if (peerConnection && peerConnection.signalingState !== 'stable') {
            console.log('📨 Ignoring offer - signaling state is not stable:', peerConnection.signalingState);
            return;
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
            
            // Process any pending ICE candidates
            await processPendingIceCandidates();
            
            const answer = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(answer);
            window.socketManager.sendAnswer(currentCall.id, answer);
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
        remoteScreenShareActive = true;
        showRemoteScreenShare();
        // Show indicator that remote user is sharing screen
        const remoteIndicator = document.getElementById('remote-screen-share-indicator');
        if (remoteIndicator) {
            remoteIndicator.classList.remove('hidden');
        }
        // Update remote name to show screen sharing
        if (elements.remoteName) {
            elements.remoteName.innerHTML = `${remoteUser?.displayName || 'Katılımcı'} <span class="screen-share-badge">📺 Ekran Paylaşıyor</span>`;
        }
    });
    
    // Screen share stopped by remote user
    window.socketManager.on('screen-share-stopped', (data) => {
        console.log('📺 Remote user stopped screen share:', data);
        remoteScreenShareActive = false;
        hideRemoteScreenShare();
        const remoteIndicator = document.getElementById('remote-screen-share-indicator');
        if (remoteIndicator) {
            remoteIndicator.classList.add('hidden');
        }
        // Restore remote name
        if (elements.remoteName) {
            elements.remoteName.textContent = remoteUser?.displayName || 'Katılımcı';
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
    const hasVideoTrack = localStream?.getVideoTracks().length > 0;
    if (!hasVideoTrack) {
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
        const callData = {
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
    }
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
            
            // Peer connection'dan da kaldır
            await replaceTrackOnAllPeers('video', null);
            if (!isGroupMode() && peerConnection && videoTransceiver && videoTransceiver.sender) {
                await renegotiateCall('camera-disabled');
            } else if (isGroupMode()) {
                await renegotiateCall('camera-disabled');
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
            video: {
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: 30 }
            }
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
        
        // Add to peer connection(s) — 1:1 and group mesh
        if (isGroupMode() && peerConnections.size > 0) {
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
    } else {
        btn?.classList.add('muted');
        cameraOn?.classList.add('hidden');
        cameraOff?.classList.remove('hidden');
        elements.localPlaceholder?.classList.remove('hidden');
    }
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

// Show screen picker dialog
async function showScreenPicker() {
    try {
        // Get available sources from Electron
        const sources = await window.electronAPI.getDesktopSources();
        
        if (!sources || sources.length === 0) {
            console.error('No screen sources available');
            return;
        }
        
        // Create screen picker modal
        const modal = document.createElement('div');
        modal.className = 'screen-picker-modal';
        modal.innerHTML = `
            <div class="screen-picker-content">
                <h3>Paylaşılacak Ekranı Seçin</h3>
                <div class="screen-picker-grid">
                    ${sources.map(source => `
                        <div class="screen-picker-item" data-source-id="${source.id}">
                            <img src="${source.thumbnail}" alt="${source.name}">
                            <span>${source.name}</span>
                        </div>
                    `).join('')}
                </div>
                <button class="screen-picker-cancel">İptal</button>
            </div>
        `;
        
        // Add styles if not exists
        if (!document.getElementById('screen-picker-styles')) {
            const style = document.createElement('style');
            style.id = 'screen-picker-styles';
            style.textContent = `
                .screen-picker-modal {
                    position: fixed;
                    top: 0;
                    left: 0;
                    right: 0;
                    bottom: 0;
                    background: rgba(0, 0, 0, 0.8);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    z-index: 10000;
                }
                .screen-picker-content {
                    background: var(--bg-secondary, #1a1a2e);
                    border-radius: 12px;
                    padding: 20px;
                    max-width: 80%;
                    max-height: 80%;
                    overflow: auto;
                }
                .screen-picker-content h3 {
                    color: white;
                    margin-bottom: 20px;
                    text-align: center;
                }
                .screen-picker-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
                    gap: 15px;
                    margin-bottom: 20px;
                }
                .screen-picker-item {
                    cursor: pointer;
                    border: 2px solid transparent;
                    border-radius: 8px;
                    padding: 10px;
                    transition: all 0.2s;
                    text-align: center;
                }
                .screen-picker-item:hover {
                    border-color: var(--accent-color, #6c5ce7);
                    background: rgba(108, 92, 231, 0.2);
                }
                .screen-picker-item img {
                    width: 100%;
                    border-radius: 4px;
                    margin-bottom: 8px;
                }
                .screen-picker-item span {
                    color: white;
                    font-size: 12px;
                    display: block;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }
                .screen-picker-cancel {
                    display: block;
                    width: 100%;
                    padding: 10px;
                    background: #444;
                    color: white;
                    border: none;
                    border-radius: 8px;
                    cursor: pointer;
                }
                .screen-picker-cancel:hover {
                    background: #555;
                }
            `;
            document.head.appendChild(style);
        }
        
        document.body.appendChild(modal);
        
        // Handle source selection
        return new Promise((resolve) => {
            modal.querySelectorAll('.screen-picker-item').forEach(item => {
                item.addEventListener('click', async () => {
                    const sourceId = item.dataset.sourceId;
                    modal.remove();
                    await startScreenShare(sourceId);
                    resolve(true);
                });
            });
            
            modal.querySelector('.screen-picker-cancel').addEventListener('click', () => {
                modal.remove();
                resolve(false);
            });
            
            modal.addEventListener('click', (e) => {
                if (e.target === modal) {
                    modal.remove();
                    resolve(false);
                }
            });
        });
    } catch (error) {
        console.error('Error showing screen picker:', error);
    }
}

// Start screen share with selected source
async function startScreenShare(sourceId) {
    try {
        const btn = document.getElementById('toggle-screen-share-btn');
        
        // Get quality settings
        const quality = streamQualitySettings || { width: 1920, height: 1080, frameRate: 30 };
        
        // Use getUserMedia with chromeMediaSource for Electron
        screenStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
                mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: sourceId,
                    minWidth: 640,
                    maxWidth: quality.width,
                    minHeight: 360,
                    maxHeight: quality.height,
                    minFrameRate: 5,
                    maxFrameRate: quality.frameRate
                }
            }
        });
        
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
                
                if (videoTransceiver && videoTransceiver.sender) {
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

// Show screen share view (Discord style) - ekran Sen kısmında gösterilir
function showScreenShare(sourceName) {
    if (elements.screenShareVideo && screenStream) {
        elements.screenShareVideo.srcObject = screenStream;
        elements.screenShareVideo.play().catch(() => {});
    }

    elements.screenShareView?.classList.add('active');
    elements.videoGrid?.classList.add('screen-sharing');
    elements.participantsStrip?.classList.remove('hidden');

    // Local placeholder'ı gizle
    elements.localPlaceholder?.classList.add('hidden');

    // Header'daki label'ları güncelle
    const screenShareLabel = document.getElementById('screen-share-label');
    if (screenShareLabel) {
        screenShareLabel.classList.remove('hidden');
    }
    if (elements.screenShareUser) {
        elements.screenShareUser.textContent = 'Sen';
    }
    if (elements.streamInfo) {
        elements.streamInfo.classList.remove('hidden');
    }

    // Update quality display
    const qualityDisplay = document.getElementById('stream-quality');
    if (qualityDisplay) {
        const quality = streamQualitySettings || { width: 1920, height: 1080, frameRate: 30 };
        qualityDisplay.textContent = `${quality.height}p ${quality.frameRate} FPS`;
    }

    updateFloatingVideo();
    console.log('📺 Screen share shown');
}

// Hide screen share view
function hideScreenShare() {
    if (!remoteScreenShareActive) {
        elements.screenShareView?.classList.remove('active');
        elements.videoGrid?.classList.remove('screen-sharing');
        elements.participantsStrip?.classList.add('hidden');

        if (elements.screenShareVideo) {
            elements.screenShareVideo.srcObject = null;
        }
    } else if (elements.screenShareVideo && remoteStream) {
        elements.screenShareVideo.srcObject = remoteStream;
    }

    // Local video'yu kamera stream'ine geri döndür
    if (elements.localVideo && localStream) {
        elements.localVideo.srcObject = localStream;
    }

    // Kamera yoksa placeholder göster
    const hasVideo = localStream?.getVideoTracks().some(t => t.enabled);
    if (!hasVideo) {
        elements.localPlaceholder?.classList.remove('hidden');
    }

    // Header label'ları gizle (remote paylaşım yoksa)
    if (!remoteScreenShareActive) {
        const screenShareLabel = document.getElementById('screen-share-label');
        if (screenShareLabel) {
            screenShareLabel.classList.add('hidden');
        }
        if (elements.streamInfo) {
            elements.streamInfo.classList.add('hidden');
        }
    }

    updateFloatingVideo();
    console.log('📺 Screen share hidden');
}

function showRemoteScreenShare() {
    elements.screenShareView?.classList.add('active');
    elements.videoGrid?.classList.add('screen-sharing');
    elements.participantsStrip?.classList.remove('hidden');

    if (elements.screenShareVideo && remoteStream) {
        elements.screenShareVideo.srcObject = remoteStream;
        elements.screenShareVideo.play().catch(() => {});
    }

    const screenShareLabel = document.getElementById('screen-share-label');
    if (screenShareLabel) {
        screenShareLabel.classList.remove('hidden');
    }
    if (elements.screenShareUser) {
        elements.screenShareUser.textContent = remoteUser?.displayName || 'Katılımcı';
    }
    if (elements.streamInfo) {
        elements.streamInfo.classList.remove('hidden');
    }
}

function hideRemoteScreenShare() {
    if (screenStream) return; // Local paylaşım aktifse görünümü kapatma

    elements.screenShareView?.classList.remove('active');
    elements.videoGrid?.classList.remove('screen-sharing');
    elements.participantsStrip?.classList.add('hidden');

    if (elements.screenShareVideo) {
        elements.screenShareVideo.srcObject = null;
    }

    const screenShareLabel = document.getElementById('screen-share-label');
    if (screenShareLabel) {
        screenShareLabel.classList.add('hidden');
    }
    if (elements.streamInfo) {
        elements.streamInfo.classList.add('hidden');
    }
}

// Update floating video (shows local video when screen sharing)
function updateFloatingVideo() {
    if (!elements.floatingVideo) return;
    
    if (screenStream) {
        // When screen sharing, show local video in floating window
        elements.floatingVideo.classList.remove('hidden');
        
        if (elements.floatingLocalVideo && localStream) {
            elements.floatingLocalVideo.srcObject = localStream;
        }
        
        // Show placeholder if no video track
        const hasVideo = localStream?.getVideoTracks().some(t => t.enabled);
        if (elements.floatingPlaceholder) {
            if (hasVideo) {
                elements.floatingPlaceholder.classList.add('hidden');
            } else {
                elements.floatingPlaceholder.classList.remove('hidden');
                // Set avatar
                const avatar = elements.floatingPlaceholder.querySelector('img');
                if (avatar) {
                    avatar.src = getAvatarUrl(currentUser?.avatarUrl || currentUser?.avatar_url);
                }
            }
        }
    } else {
        elements.floatingVideo.classList.add('hidden');
    }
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
    
    // Update count badge
    if (countBadge) {
        countBadge.textContent = participants.length;
    }
    
    // Render list
    list.innerHTML = participants.map(p => `
        <div class="participant-item ${p.isSelf ? 'self' : ''}">
            <div class="avatar avatar-sm">
                <img src="${p.avatar || DEFAULT_AVATAR}" alt="${p.name}">
            </div>
            <span class="participant-name">${p.name || 'Katılımcı'}</span>
            ${p.isSelf ? '<span class="participant-badge">Sen</span>' : ''}
        </div>
    `).join('');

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

// Stream quality settings
let streamQualitySettings = {
    width: 1920,
    height: 1080,
    frameRate: 30
};

async function applyStreamQualityToActiveShare() {
    const track = screenStream?.getVideoTracks?.()[0];
    if (!track?.applyConstraints) return;

    try {
        await track.applyConstraints({
            width: { ideal: streamQualitySettings.width, max: streamQualitySettings.width },
            height: { ideal: streamQualitySettings.height, max: streamQualitySettings.height },
            frameRate: { ideal: streamQualitySettings.frameRate, max: streamQualitySettings.frameRate }
        });

        const pixels = streamQualitySettings.width * streamQualitySettings.height;
        const fpsMultiplier = streamQualitySettings.frameRate >= 60 ? 1.55 : 1;
        const baseBitrate = pixels >= 3840 * 2160
            ? 24000000
            : pixels >= 2560 * 1440
                ? 12000000
                : pixels >= 1920 * 1080
                    ? 6500000
                    : 3500000;

        const screenSender = videoTransceiver?.sender
            || peerConnection?.getSenders?.().find((sender) => sender.track === track);
        if (screenSender?.getParameters && screenSender?.setParameters) {
            const parameters = screenSender.getParameters();
            parameters.encodings = parameters.encodings?.length ? parameters.encodings : [{}];
            parameters.encodings[0].maxBitrate = Math.round(baseBitrate * fpsMultiplier);
            parameters.encodings[0].maxFramerate = streamQualitySettings.frameRate;
            parameters.degradationPreference = 'maintain-resolution';
            await screenSender.setParameters(parameters);
        }
    } catch (error) {
        console.warn('Active screen quality update failed:', error);
    }
}

async function updateStreamQuality(event) {
    const qualitySelect = document.getElementById('stream-quality-select');
    const fpsSelect = document.getElementById('stream-fps-select');
    
    const quality = qualitySelect?.value || '1080p30';
    const qualityFps = quality.endsWith('60') ? 60 : 30;
    if (event?.target === qualitySelect && fpsSelect) {
        fpsSelect.value = String(qualityFps);
    }
    const fps = parseInt(fpsSelect?.value || String(qualityFps));
    
    switch (quality) {
        case '720p30':
        case '720p60':
            streamQualitySettings.width = 1280;
            streamQualitySettings.height = 720;
            break;
        case '1080p30':
        case '1080p60':
            streamQualitySettings.width = 1920;
            streamQualitySettings.height = 1080;
            break;
        case '1440p30':
        case '1440p60':
            streamQualitySettings.width = 2560;
            streamQualitySettings.height = 1440;
            break;
        case '2160p30':
        case '2160p60':
            streamQualitySettings.width = 3840;
            streamQualitySettings.height = 2160;
            break;
    }
    streamQualitySettings.frameRate = fps;
    
    console.log('Stream quality updated:', streamQualitySettings);

    const qualityDisplay = document.getElementById('stream-quality');
    if (qualityDisplay) {
        qualityDisplay.textContent = `${streamQualitySettings.height}p ${streamQualitySettings.frameRate} FPS`;
    }

    await applyStreamQualityToActiveShare();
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
        const newStream = await navigator.mediaDevices.getUserMedia({
            video: { deviceId: { exact: deviceId } }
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
        
        // Replace track in peer connection(s)
        await replaceTrackOnAllPeers('video', newVideoTrack);
        await renegotiateCall('camera-switched');
        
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
        video: withVideo ? {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 }
        } : false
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
    
    remoteStream = null;
    remoteAudioStream = null;
    teardownRemotePlaybackGraph();
}

// Start when DOM is ready
document.addEventListener('DOMContentLoaded', init);
