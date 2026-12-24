// Shared WebRTC layer for DM calls, group calls and server voice channels.
//
// PeerMesh keeps one RTCPeerConnection per remote user with a fixed layout:
//   audio | camera | screen | data channel (mute/camera/screen state)
// The layout is negotiated once. Turning a camera or a share on or off only swaps
// the track on its sender, so two people pressing a button at the same moment can
// never collide. (Chromium silences received audio after an SDP rollback, which is
// why a collision of the first offers replaces the connection instead.)
//
// Older desktop versions and the mobile app know a single video line. They are
// detected after negotiation ("legacy") and get the share or the camera on it.
(function () {
'use strict';

const WAIT_FOR_OFFER_MS = 3000;
const UNANSWERED_MS = 5000;
const CONNECTING_MS = 25000;
const DISCONNECTED_MS = 5000;

const RTC_CONFIG = {
    iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        {
            urls: [
                'turn:openrelay.metered.ca:80',
                'turn:openrelay.metered.ca:443',
                'turn:openrelay.metered.ca:443?transport=tcp'
            ],
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        {
            urls: [
                'turn:a.relay.metered.ca:80',
                'turn:a.relay.metered.ca:443',
                'turn:a.relay.metered.ca:443?transport=tcp'
            ],
            username: 'e8dd65f92c6f2ba8e6a22c8c',
            credential: 'uWdWNmkhvyqTmFSL'
        }
    ],
    iceCandidatePoolSize: 2
};

function normalizeId(id) {
    if (id == null || id === '') return null;
    return typeof id === 'string' && /^\d+$/.test(id) ? Number(id) : id;
}

// The SDP session id is constant for the life of one RTCPeerConnection, so it tells
// a renegotiation apart from a brand-new connection of the same user.
function sdpSession(description) {
    return /^o=\S+ (\S+)/m.exec(description?.sdp || '')?.[1] || null;
}

// Speech is mono; what goes with a screen share (music, games) wants stereo and more bits.
// It is always the second audio line.
function stereoShareAudio(sdp) {
    let audioLines = 0;
    return sdp.split(/(?=^m=)/m).map((section) => {
        if (!section.startsWith('m=audio') || ++audioLines !== 2) return section;
        const opus = /^a=rtpmap:(\d+) opus\/48000/im.exec(section)?.[1];
        if (!opus || /stereo=1/.test(section)) return section;
        return section.replace(new RegExp(`^(a=fmtp:${opus} [^\\r\\n]*)`, 'm'), '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000');
    }).join('');
}

class PeerMesh {
    /**
     * @param {object} o
     * @param {() => any} o.selfId
     * @param {(userId, offer) => void} o.sendOffer
     * @param {(userId, answer) => void} o.sendAnswer
     * @param {(userId, candidate) => void} o.sendIce
     * @param {(userId, kind: 'audio'|'camera'|'screen'|'screenAudio', track) => void} o.onTrack
     * @param {(userId, state) => void} o.onState        remote mute/camera/screen state
     * @param {(userId, connectionState) => void} o.onConnection
     */
    constructor(o) {
        this.o = o;
        this.peers = new Map();
        this.local = { audio: null, camera: null, screen: null, screenAudio: null };
        this.state = {};
        this.timer = null;
    }

    // ---- public -------------------------------------------------------------

    /** offer=true: we were here first and call the newcomer. offer=false: wait for their offer. */
    connect(userId, offer) {
        const id = normalizeId(userId);
        if (id == null || id === normalizeId(this.o.selfId())) return;
        let peer = this.peers.get(id);
        if (peer?.pc && ['connected', 'connecting'].includes(peer.pc.connectionState)) return;
        if (!peer) {
            peer = this.createPeer(id);
        }
        this.startWatchdog();
        if (offer && !peer.pc) this.enqueue(peer, () => this.offer(peer));
    }

    drop(userId) {
        const id = normalizeId(userId);
        const peer = this.peers.get(id);
        if (!peer) return;
        this.peers.delete(id);
        this.closeConnection(peer);
    }

    close() {
        [...this.peers.keys()].forEach((id) => this.drop(id));
        this.local = { audio: null, camera: null, screen: null, screenAudio: null };
        this.state = {};
        clearInterval(this.timer);
        this.timer = null;
    }

    has(userId) {
        return this.peers.has(normalizeId(userId));
    }

    isLegacy(userId) {
        return !!this.peers.get(normalizeId(userId))?.legacy;
    }

    async setTrack(kind, track) {
        this.local[kind] = track || null;
        await Promise.all([...this.peers.values()].map((peer) => this.applyTracks(peer)));
    }

    /** Tells everyone about our mic, camera and share; newcomers get it when they connect. */
    setState(patch) {
        Object.assign(this.state, patch);
        this.peers.forEach((peer) => this.sendState(peer));
    }

    /** WebRTC's own level (0..1) of what this user sends; null while unknown. */
    audioLevel(userId) {
        const receiver = this.peers.get(normalizeId(userId))?.lines?.audio?.receiver;
        const sources = receiver?.getSynchronizationSources?.() || [];
        if (!sources.length) return null;
        let level = 0;
        for (const source of sources) {
            const now = source.timestamp > 1e12 ? Date.now() : performance.now();
            // Sources stop updating while the peer is silent: treat stale ones as quiet.
            if (now - source.timestamp < 1000) level = Math.max(level, source.audioLevel || 0);
        }
        return level;
    }

    senders(kind) {
        const list = [];
        this.peers.forEach((peer) => {
            const line = kind === 'screen' && peer.legacy ? peer.lines?.camera : peer.lines?.[kind];
            if (line?.sender?.track && line.sender.track === this.local[kind]) list.push(line.sender);
        });
        return list;
    }

    connections() {
        return [...this.peers.values()].filter((peer) => peer.pc).map((peer) => [peer.id, peer.pc]);
    }

    handleOffer(fromUserId, offer) {
        const id = normalizeId(fromUserId);
        if (id == null || !offer?.sdp) return;
        const peer = this.peers.get(id) || this.createPeer(id);
        this.startWatchdog();
        // Candidates that arrived earlier belong to a previous connection.
        if (sdpSession(offer) !== peer.remoteSession) peer.pendingIce = [];
        this.enqueue(peer, () => this.acceptOffer(peer, offer));
    }

    handleAnswer(fromUserId, answer) {
        const peer = this.peers.get(normalizeId(fromUserId));
        if (!peer || !answer?.sdp) return;
        this.enqueue(peer, async () => {
            if (peer.pc?.signalingState !== 'have-local-offer') return;
            // A late answer to an offer we gave up on would wedge the new connection.
            if (answer.answers && answer.answers !== sdpSession(peer.pc.localDescription)) return;
            await peer.pc.setRemoteDescription({ type: 'answer', sdp: answer.sdp });
            peer.remoteSession = sdpSession(answer);
            // A client with one video line declines to send on the second one.
            peer.legacy = !/recv$/.test(peer.lines.screen?.currentDirection || '');
            await this.flushIce(peer);
            await this.applyTracks(peer);
            // They know the line for share sound: open it in our direction as well.
            const share = peer.lines.screenAudio;
            if (answer.shareAudio && share?.direction === 'recvonly') {
                share.direction = 'sendrecv';
                await this.sendOffer(peer);
            }
        });
    }

    handleIce(fromUserId, candidate) {
        const id = normalizeId(fromUserId);
        if (id == null || !candidate) return;
        const peer = this.peers.get(id);
        if (!peer) return;
        peer.pendingIce.push(candidate);
        this.enqueue(peer, () => this.flushIce(peer));
    }

    // ---- connection ---------------------------------------------------------

    createPeer(id) {
        const peer = {
            id,
            pc: null,
            lines: null,
            channel: null,
            legacy: false,
            remoteSession: null,
            pendingIce: [],
            queue: Promise.resolve(),
            since: Date.now(),
            attempts: 0
        };
        this.peers.set(id, peer);
        return peer;
    }

    // Signalling steps of one peer never overlap.
    enqueue(peer, step) {
        peer.queue = peer.queue.then(async () => {
            if (this.peers.get(peer.id) !== peer) return;
            try {
                await step();
            } catch (error) {
                console.warn('🔗 Signalling step failed for', peer.id, error);
            }
        });
        return peer.queue;
    }

    openConnection(peer) {
        const pc = new RTCPeerConnection(RTC_CONFIG);
        peer.pc = pc;
        peer.lines = { audio: null, camera: null, screen: null, screenAudio: null };
        peer.legacy = false;
        peer.remoteSession = null;
        peer.since = Date.now();

        pc.onicecandidate = (event) => {
            if (event.candidate && peer.pc === pc) this.o.sendIce(peer.id, event.candidate.toJSON());
        };
        pc.ontrack = (event) => {
            if (peer.pc !== pc) return;
            if (event.track.kind === 'audio') {
                const audio = this.linesOf(pc, 'audio');
                this.o.onTrack(peer.id, audio.indexOf(event.transceiver) > 0 ? 'screenAudio' : 'audio', event.track);
                return;
            }
            const video = this.linesOf(pc, 'video');
            this.o.onTrack(peer.id, video.indexOf(event.transceiver) > 0 ? 'screen' : 'camera', event.track);
        };
        pc.onconnectionstatechange = () => {
            if (peer.pc !== pc) return;
            console.log('🔗 Connection state for', peer.id, ':', pc.connectionState);
            peer.since = Date.now();
            if (pc.connectionState === 'connected') peer.attempts = 0;
            this.o.onConnection?.(peer.id, pc.connectionState);
            if (pc.connectionState === 'failed') this.restart(peer);
        };

        const channel = pc.createDataChannel('state', { negotiated: true, id: 0 });
        peer.channel = channel;
        channel.onopen = () => this.sendState(peer);
        channel.onmessage = (event) => {
            if (peer.pc !== pc) return;
            try {
                const state = JSON.parse(event.data);
                if (state && typeof state === 'object') this.o.onState?.(peer.id, state);
            } catch (_) {
                // Not ours.
            }
        };
        return pc;
    }

    closeConnection(peer) {
        const pc = peer.pc;
        peer.pc = null;
        peer.lines = null;
        peer.channel = null;
        if (!pc) return;
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        try { pc.close(); } catch (_) {}
    }

    linesOf(pc, kind) {
        return pc.getTransceivers().filter((line) => line.receiver?.track?.kind === kind);
    }

    async offer(peer) {
        if (peer.pc) return;
        const pc = this.openConnection(peer);
        peer.lines.audio = pc.addTransceiver('audio', { direction: 'sendrecv' });
        peer.lines.camera = pc.addTransceiver('video', { direction: 'sendrecv' });
        peer.lines.screen = pc.addTransceiver('video', { direction: 'sendrecv' });
        // Receive only at first: older clients play whatever audio is offered to them last
        // as the voice. Whoever knows this line says so in the answer.
        peer.lines.screenAudio = pc.addTransceiver('audio', { direction: 'recvonly' });
        await this.applyTracks(peer);
        await this.sendOffer(peer);
    }

    async sendOffer(peer) {
        const { pc } = peer;
        const offer = await pc.createOffer();
        peer.since = Date.now();
        await pc.setLocalDescription({ type: 'offer', sdp: stereoShareAudio(offer.sdp) });
        this.o.sendOffer(peer.id, { type: 'offer', sdp: pc.localDescription.sdp });
    }

    async acceptOffer(peer, offer) {
        const session = sdpSession(offer);
        if (peer.pc?.signalingState === 'have-local-offer') {
            // Both offered at once: the lower id's offer wins, the other side starts over.
            if (normalizeId(this.o.selfId()) < peer.id) return;
            this.closeConnection(peer);
        } else if (peer.pc && peer.remoteSession && peer.remoteSession !== session) {
            this.closeConnection(peer); // the other side started a new connection
        }
        const pc = peer.pc || this.openConnection(peer);
        await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
        peer.remoteSession = session;

        const audio = this.linesOf(pc, 'audio');
        const video = this.linesOf(pc, 'video');
        peer.lines = { audio: audio[0] || null, camera: video[0] || null, screen: video[1] || null, screenAudio: audio[1] || null };
        // Older clients copy our second video line when they renegotiate: once legacy, always legacy.
        peer.legacy = peer.legacy || !video[1];
        Object.values(peer.lines).forEach((line) => {
            if (line && line.direction !== 'sendrecv') line.direction = 'sendrecv';
        });
        await this.applyTracks(peer);
        await this.flushIce(peer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription({ type: 'answer', sdp: stereoShareAudio(answer.sdp) });
        this.o.sendAnswer(peer.id, { type: 'answer', sdp: pc.localDescription.sdp, answers: session, shareAudio: true });
    }

    async flushIce(peer) {
        if (!peer.pc?.remoteDescription) return;
        const candidates = peer.pendingIce;
        peer.pendingIce = [];
        for (const candidate of candidates) {
            try {
                await peer.pc.addIceCandidate(candidate);
            } catch (error) {
                console.warn('🧊 ICE candidate skipped for', peer.id, error?.message);
            }
        }
    }

    async applyTracks(peer) {
        const lines = peer.lines;
        if (!lines) return;
        const { audio, camera, screen, screenAudio } = this.local;
        const wanted = [
            [lines.audio, audio],
            [lines.camera, peer.legacy ? (screen || camera) : camera],
            [lines.screen, peer.legacy ? null : screen],
            [lines.screenAudio, screenAudio]
        ];
        await Promise.all(wanted.map(async ([line, track]) => {
            if (!line || line.stopped || line.sender.track === track) return;
            try {
                await line.sender.replaceTrack(track);
            } catch (error) {
                console.warn('🔗 Could not switch track for', peer.id, error);
            }
        }));
        this.o.onSendersChanged?.();
    }

    sendState(peer) {
        if (peer.channel?.readyState !== 'open') return;
        try { peer.channel.send(JSON.stringify(this.state)); } catch (_) {}
    }

    restart(peer) {
        peer.attempts += 1;
        console.warn('🔗 Restarting connection to', peer.id, 'attempt', peer.attempts);
        peer.since = Date.now();
        this.enqueue(peer, async () => {
            this.closeConnection(peer);
            peer.pendingIce = [];
            await this.offer(peer);
        });
    }

    // An offer can get lost (other side still joining, server restart, dropped socket).
    // The lower id retries first so both sides do not keep restarting each other.
    startWatchdog() {
        if (this.timer) return;
        this.timer = setInterval(() => {
            if (this.o.canSignal && !this.o.canSignal()) return;
            const self = normalizeId(this.o.selfId());
            this.peers.forEach((peer) => {
                const age = Date.now() - peer.since;
                const pc = peer.pc;
                const patience = (self < peer.id ? 1 : 1.6) * Math.min(1 + peer.attempts * 0.5, 4);
                let limit = Infinity;
                if (!pc) limit = WAIT_FOR_OFFER_MS * patience;
                else if (!pc.remoteDescription || pc.signalingState !== 'stable') limit = UNANSWERED_MS * patience;
                else if (pc.connectionState === 'disconnected') limit = DISCONNECTED_MS * patience;
                else if (pc.connectionState !== 'connected') limit = CONNECTING_MS * patience;
                if (age > limit) this.restart(peer);
            });
        }, 500);
    }
}

// --- Volume per person ----------------------------------------------------------
// What this user chose for somebody else, kept on this device: { volume: 0..2, muted }.
const USER_VOLUMES_KEY = 'aethrowire.userVolumes';

function readUserVolumes() {
    try { return JSON.parse(localStorage.getItem(USER_VOLUMES_KEY)) || {}; } catch (_) { return {}; }
}

function getUserVolume(userId) {
    const saved = readUserVolumes()[String(userId)] || {};
    const volume = Number(saved.volume ?? 1);
    return { volume: Number.isFinite(volume) ? Math.max(0, Math.min(2, volume)) : 1, muted: !!saved.muted };
}

function setUserVolume(userId, patch) {
    const all = readUserVolumes();
    const next = { ...getUserVolume(userId), ...patch };
    if (next.volume === 1 && !next.muted) delete all[String(userId)];
    else all[String(userId)] = next;
    try { localStorage.setItem(USER_VOLUMES_KEY, JSON.stringify(all)); } catch (_) {}
}

// --- Remote audio playback ----------------------------------------------------
// Each voice is copied to both output channels and played through its own <audio>
// element. If Web Audio is not delivering (suspended context, driver trouble) while
// WebRTC says the person is talking, the element plays the track directly instead.
const shareKey = (userId) => `share-${normalizeId(userId)}`;

class RemoteAudio {
    constructor(levelOf) {
        this.levelOf = levelOf;
        this.voices = new Map();
        this.shares = new Set(); // people whose share has sound right now
        this.silenced = new Set(); // muted for everyone by a moderator
        this.context = null;
        this.volume = 1;
        this.muted = false;
        this.sinkId = '';
        this.timer = null;
    }

    /** Sound of somebody's screen share. Its volume is kept apart from the voice. */
    playShare(userId, track) {
        this.play(shareKey(userId), track, true);
    }

    setSharing(userId, hasSound) {
        this.shares[hasSound ? 'add' : 'delete'](normalizeId(userId));
    }

    hasShareSound(userId) {
        const id = normalizeId(userId);
        return this.shares.has(id) && this.voices.has(shareKey(id));
    }

    play(userId, track, share = false) {
        const id = normalizeId(userId);
        this.stopPlaying(id);
        const stream = new MediaStream([track]);
        // A remote track must be attached to an element or Chromium feeds Web Audio silence.
        const feed = new Audio();
        feed.muted = true;
        feed.srcObject = stream;
        feed.play().catch(() => {});
        const out = new Audio();
        out.autoplay = true;
        out.dataset.voiceUser = String(id);
        const voice = { id, stream, feed, out, nodes: null, direct: false, silentFor: 0 };
        this.voices.set(id, voice);
        feed.hidden = out.hidden = true;
        document.body.append(feed, out);
        // Share sound keeps its two channels and needs no watching.
        if (share) this.playDirect(voice);
        else this.route(voice);
        this.apply(voice);
        if (!this.timer) this.timer = setInterval(() => this.check(), 250);
    }

    route(voice) {
        try {
            if (!this.context || this.context.state === 'closed') this.context = new AudioContext();
            this.context.resume().catch(() => {});
            const source = this.context.createMediaStreamSource(voice.stream);
            const mono = this.context.createGain();
            mono.channelCount = 1;
            mono.channelCountMode = 'explicit';
            // After the meter: a person turned down here still counts as speaking.
            const personal = this.context.createGain();
            const both = this.context.createChannelMerger(2);
            const meter = this.context.createAnalyser();
            meter.fftSize = 1024;
            const destination = this.context.createMediaStreamDestination();
            source.connect(mono);
            mono.connect(meter);
            mono.connect(personal);
            personal.connect(both, 0, 0);
            personal.connect(both, 0, 1);
            both.connect(destination);
            voice.nodes = { source, mono, personal, both, meter, destination };
            voice.out.srcObject = destination.stream;
        } catch (error) {
            console.warn('🔊 Web Audio playback unavailable:', error);
            this.playDirect(voice);
        }
        voice.out.play().catch((error) => console.warn('🔊 Playback failed:', error?.name));
    }

    playDirect(voice) {
        if (voice.direct) return;
        voice.direct = true;
        Object.values(voice.nodes || {}).forEach((node) => {
            try { node.disconnect(); } catch (_) {}
        });
        voice.nodes = null;
        voice.out.srcObject = voice.stream;
        this.apply(voice);
        voice.out.play().catch(() => {});
    }

    check() {
        this.voices.forEach((voice, id) => {
            if (voice.out.paused && voice.out.srcObject) voice.out.play().catch(() => {});
            if (voice.direct || !voice.nodes) return;
            if (this.context.state === 'suspended') this.context.resume().catch(() => {});
            const samples = new Float32Array(voice.nodes.meter.fftSize);
            voice.nodes.meter.getFloatTimeDomainData(samples);
            const heard = this.context.state === 'running' && samples.some((value) => Math.abs(value) > 0.0005);
            const talking = (this.levelOf(id) || 0) > 0.01;
            if (heard) voice.silentFor = 0;
            else if (talking) voice.silentFor += 1;
            if (voice.silentFor >= 4) {
                console.warn('🔊 Web Audio is silent while', id, 'is talking; playing directly');
                this.playDirect(voice);
            }
        });
    }

    apply(voice) {
        const own = getUserVolume(voice.id);
        const gain = own.muted || this.silenced.has(voice.id) ? 0 : own.volume;
        voice.out.muted = this.muted;
        if (voice.nodes) voice.nodes.personal.gain.value = gain;
        // Without Web Audio an element cannot go above 100%.
        voice.out.volume = voice.nodes ? this.volume : Math.min(1, this.volume * gain);
        if (typeof voice.out.setSinkId === 'function' && (voice.out.sinkId || '') !== this.sinkId) {
            voice.out.setSinkId(this.sinkId).catch((error) => {
                // Unplugged headset: keep talking on the default output.
                console.warn('🔊 Speaker not available:', error?.name);
            });
        }
    }

    set({ volume, muted, sinkId } = {}) {
        if (volume !== undefined) this.volume = Math.max(0, Math.min(1, volume));
        if (muted !== undefined) this.muted = !!muted;
        if (sinkId !== undefined) this.sinkId = sinkId || '';
        this.voices.forEach((voice) => this.apply(voice));
    }

    /** Muted for everyone: not played either, whatever their app sends. */
    setSilenced(userId, silenced) {
        const id = normalizeId(userId);
        if (this.silenced.has(id) === !!silenced) return;
        if (silenced) this.silenced.add(id);
        else this.silenced.delete(id);
        this.refresh(id);
    }

    /** After setUserVolume(). */
    refresh(userId) {
        const voice = this.voices.get(normalizeId(userId));
        if (voice) this.apply(voice);
    }

    /** Somebody left: voice and share sound. */
    stop(userId) {
        const id = normalizeId(userId);
        this.shares.delete(id);
        this.stopPlaying(id);
        this.stopPlaying(shareKey(id));
    }

    stopPlaying(id) {
        const voice = this.voices.get(id);
        if (!voice) return;
        this.voices.delete(id);
        Object.values(voice.nodes || {}).forEach((node) => {
            try { node.disconnect(); } catch (_) {}
        });
        [voice.feed, voice.out].forEach((element) => {
            element.srcObject = null;
            element.remove();
        });
    }

    close() {
        [...this.voices.keys()].forEach((id) => this.stopPlaying(id));
        this.shares.clear();
        clearInterval(this.timer);
        this.timer = null;
        this.context?.close().catch(() => {});
        this.context = null;
    }
}

// --- Microphone -----------------------------------------------------------------
// Two ways out of the microphone:
//   noise suppression on:  microphone -> RNNoise (noise-worklet.js) -> sent track
//     "strong" mode:       microphone -> DeepFilterNet -> noise-worklet.js (level only) -> sent track
//   noise suppression off: the microphone's own track is sent as is
// Switching only swaps the sent track. If the worklet cannot run, the browser's weaker
// noise suppression takes over, so nobody is ever muted by a broken audio graph.
// (An old volume gate muted people with a quiet microphone. RNNoise is no such gate.)
const NOISE_WORKLET_URL = new URL('noise-worklet.js?v=20261224.5', document.currentScript.src).href;
// About 22 MB, so it is loaded only for people who chose "strong" in the settings.
const STRONG_SUPPRESSOR_URL = new URL('vendor/deepfilternet/deepfilternet.js', document.currentScript.src).href;
const SUPPRESSOR_START_MS = 4000;
const SUPPRESSOR_SILENT_TICKS = 12; // 3 s without a sign of life

class Microphone {
    constructor({ onTrack, onProblem, onTick } = {}) {
        this.onTrack = onTrack;
        this.onProblem = onProblem;
        this.onTick = onTick; // about every 60 ms, also while the window is in the background
        this.track = null; // what is sent
        this.raw = null; // what the device gives
        this.options = {};
        this.context = null;
        this.meter = null;
        this.probe = null;
        this.source = null;
        this.suppressor = null; // { node, destination, level, beats }
        this.suppressorFailed = false;
        this.strong = null; // { context, worklet, ready }, see prepareStrong()
        this.strongFailed = false;
        this.samples = new Float32Array(1024);
        this.heardSignal = false;
        this.timer = null;
        this.generation = 0;
    }

    get label() {
        return this.raw?.label || '';
    }

    get wantsSuppressor() {
        return this.options.noiseSuppression !== false && !this.suppressorFailed;
    }

    get wantsStrong() {
        return this.options.noiseMode === 'strong' && this.wantsSuppressor && !this.strongFailed;
    }

    get usesStrong() {
        return this.wantsStrong && !!this.strong?.ready && this.strong.context === this.context;
    }

    constraints() {
        const { deviceId, echoCancellation = true, noiseSuppression = true, autoGainControl = true } = this.options;
        return {
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            echoCancellation,
            // Only as the fallback: two suppressors in a row make a voice sound thin.
            noiseSuppression: noiseSuppression && this.suppressorFailed,
            autoGainControl,
            channelCount: { ideal: 1 }
        };
    }

    async capture(strict) {
        try {
            return await navigator.mediaDevices.getUserMedia({ audio: this.constraints(), video: false });
        } catch (error) {
            if (strict || !this.options.deviceId) throw error;
            console.warn('🎤 Chosen microphone unavailable, using the default one:', error?.name);
            this.options.deviceId = '';
            return navigator.mediaDevices.getUserMedia({ audio: this.constraints(), video: false });
        }
    }

    async open(options = {}, strict = false) {
        Object.assign(this.options, options);
        const generation = ++this.generation;
        const wanted = this.constraints();
        const browserSuppresses = wanted.noiseSuppression;
        const processing = [wanted.echoCancellation, wanted.noiseSuppression, wanted.autoGainControl].join();
        // While a microphone is open Chromium hands out the same processing again,
        // whatever is asked for: a changed setting needs it closed first.
        if (this.raw && this.processing !== processing) {
            this.stopWatching();
            this.raw.onended = null;
            this.raw.stop();
        }
        const stream = await this.capture(strict);
        const raw = stream.getAudioTracks()[0];
        const replaced = () => {
            raw?.stop();
            return new DOMException('Microphone request replaced', 'AbortError');
        };
        if (!raw || generation !== this.generation) throw replaced();
        if (this.wantsSuppressor && !this.suppressor) await this.startSuppressor();
        if (generation !== this.generation) throw replaced();
        if (this.suppressorFailed && this.options.noiseSuppression !== false && !browserSuppresses) {
            // It just failed for the first time: ask again, now with the browser's own.
            raw.stop();
            return this.open();
        }
        const previous = this.raw;
        this.raw = raw;
        this.processing = processing;
        this.selectTrack();
        this.prepareStrong();
        if (previous) {
            previous.onended = null;
            previous.stop();
        }
        raw.onended = () => {
            if (this.raw !== raw) return;
            this.onProblem?.('ended', raw.label);
            this.options.deviceId = '';
            this.open().then(() => this.onTrack?.(this.track)).catch(() => {});
        };
        this.watch(raw);
        return this.track;
    }

    /** Changes device or processing while in a call. */
    async change(options) {
        const onlyNoise = Object.keys(options).every((key) => key === 'noiseSuppression' || key === 'noiseMode');
        if (onlyNoise && !this.raw) {
            Object.assign(this.options, options); // still opening: open() picks it up
            return;
        }
        if (onlyNoise && !this.suppressorFailed) {
            // Same microphone, other track: no gap and nothing to reconnect.
            Object.assign(this.options, options);
            const generation = this.generation;
            if (this.wantsSuppressor && !this.suppressor) await this.startSuppressor();
            if (generation !== this.generation || !this.raw) return;
            if (!this.suppressorFailed) {
                this.connectSuppressor();
                this.selectTrack();
                this.prepareStrong();
                await this.onTrack?.(this.track);
                return;
            }
        }
        // A device picked by hand must really open; on failure the current one goes on.
        const before = { ...this.options };
        try {
            await this.open(options, !!options.deviceId);
        } catch (error) {
            this.options = before;
            throw error;
        }
        await this.onTrack?.(this.track);
    }

    // The mute state lives on the sent track and moves with it.
    selectTrack() {
        const enabled = this.track ? this.track.enabled : true;
        const suppressing = this.wantsSuppressor && !!this.suppressor;
        this.suppressor?.node.port.postMessage({ enabled: suppressing && !this.usesStrong, direct: this.usesStrong });
        this.track = suppressing ? this.suppressor.destination.stream.getAudioTracks()[0] : this.raw;
        this.track.enabled = enabled;
    }

    ensureContext() {
        if (!this.context || this.context.state === 'closed') {
            // Firefox refuses a microphone in a context with another rate: then use its own.
            this.context = new AudioContext(this.suppressorFailed ? {} : { sampleRate: 48000, latencyHint: 'interactive' });
        }
        this.context.resume().catch(() => {});
        return this.context;
    }

    async startSuppressor() {
        let timer = null;
        try {
            const context = this.ensureContext();
            const late = new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error('timed out')), SUPPRESSOR_START_MS);
            });
            await Promise.race([context.audioWorklet.addModule(NOISE_WORKLET_URL), late]);
            if (context !== this.context || this.suppressor) return; // closed, or started twice
            const node = new AudioWorkletNode(context, 'noise-suppressor', {
                numberOfInputs: 1,
                numberOfOutputs: 1,
                outputChannelCount: [1],
                channelCount: 1,
                channelCountMode: 'explicit',
                processorOptions: { enabled: this.options.noiseSuppression !== false }
            });
            const destination = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
            destination.stream.getAudioTracks()[0].contentHint = 'speech';
            const suppressor = { node, destination, level: 0, beats: 0, missed: 0 };
            node.port.onmessage = ({ data }) => {
                suppressor.level = data.level;
                suppressor.beats += 1;
                this.onTick?.();
            };
            node.onprocessorerror = () => this.dropSuppressor('processor error');
            node.connect(destination);
            this.suppressor = suppressor;
        } catch (error) {
            console.warn('🎤 Noise suppression is unavailable, using the browser\'s own:', error);
            this.suppressorFailed = true;
        } finally {
            clearTimeout(timer);
        }
    }

    connectSuppressor() {
        if (!this.suppressor || !this.source) return;
        const { node } = this.suppressor;
        const strong = this.usesStrong;
        this.suppressor.missed = 0;
        // Only one way in, otherwise the voice is sent twice.
        for (const other of [node, this.strong?.worklet?.node]) {
            try { if (other) this.source.disconnect(other); } catch (_) {} // was not connected
        }
        this.source.connect(strong ? this.strong.worklet.node : node);
        node.port.postMessage({ enabled: this.wantsSuppressor && !strong, direct: strong });
    }

    // Loads DeepFilterNet in the background; until it is ready RNNoise does the work.
    // It stays loaded until the microphone closes, so switching back and forth is free.
    async prepareStrong() {
        const { context, suppressor } = this;
        if (!this.wantsStrong || !suppressor || !context || this.strong?.context === context) return;
        const strong = this.strong = { context, worklet: null, ready: false };
        const current = () => this.strong === strong && this.context === context && this.suppressor === suppressor;
        try {
            const { createDeepFilterNetAudioWorklet } = await import(STRONG_SUPPRESSOR_URL);
            if (!current()) return;
            const worklet = await createDeepFilterNetAudioWorklet(context, {
                pauseGateLookaheadFrames: 1, // 20 ms less delay
                onOverload: () => current() && this.dropStrong('slow')
            });
            if (!current()) {
                worklet.dispose();
                return;
            }
            strong.worklet = worklet;
            await worklet.ready;
            if (!current()) return;
            worklet.node.port.addEventListener('message', ({ data }) => {
                if (data.type === 'error' && current()) this.dropStrong(data.message);
            });
            worklet.node.onprocessorerror = () => current() && this.dropStrong('processor error');
            worklet.node.connect(suppressor.node);
            strong.ready = true;
            this.connectSuppressor();
        } catch (error) {
            if (current()) this.dropStrong(error);
        }
    }

    // Too slow or broken: RNNoise goes on, without a gap.
    dropStrong(reason) {
        console.warn('🎤 Strong noise suppression stopped:', reason);
        this.strongFailed = true;
        this.connectSuppressor();
        this.disposeStrong();
        this.onProblem?.(reason === 'slow' ? 'strong-slow' : 'strong-failed');
    }

    disposeStrong() {
        this.strong?.worklet?.dispose();
        this.strong = null;
    }

    disposeSuppressor() {
        const suppressor = this.suppressor;
        this.suppressor = null;
        this.disposeStrong();
        if (!suppressor) return;
        suppressor.node.port.onmessage = null;
        suppressor.node.onprocessorerror = null;
        suppressor.node.port.postMessage({ close: true });
        suppressor.node.disconnect();
        suppressor.destination.stream.getTracks().forEach((track) => track.stop());
    }

    // The audio graph died during a call: go on with the browser's own suppression.
    dropSuppressor(reason) {
        if (!this.suppressor) return;
        console.warn('🎤 Noise suppression stopped:', reason);
        const sending = this.track !== this.raw;
        this.suppressorFailed = true;
        this.selectTrack(); // back to the plain microphone at once
        this.disposeSuppressor();
        if (!sending) return;
        this.onTrack?.(this.track);
        this.open().then(() => this.onTrack?.(this.track)).catch(() => {});
    }

    watch(track) {
        this.stopWatching();
        try {
            // Measure a clone: the sent track is disabled while muted and would read as silence.
            this.probe = track.clone();
            this.probe.enabled = true;
            const context = this.ensureContext();
            this.source = context.createMediaStreamSource(new MediaStream([this.probe]));
            this.meter = context.createAnalyser();
            this.meter.fftSize = this.samples.length;
            this.source.connect(this.meter);
        } catch (error) {
            console.warn('🎤 Microphone level is unavailable:', error);
            this.meter = null;
            if (!this.source && !this.suppressorFailed) {
                const sending = this.track !== this.raw;
                this.context?.close().catch(() => {});
                this.context = null;
                this.dropSuppressor('no input'); // opens the microphone again when it was in use
                this.suppressorFailed = true;
                if (!sending) this.watch(track);
                return;
            }
        }
        this.connectSuppressor();
        this.heardSignal = false;
        let silentTicks = 0;
        this.timer = setInterval(() => {
            this.checkSuppressor();
            if (this.heardSignal || !this.meter || this.context.state !== 'running') return;
            this.level();
            if (this.heardSignal) return;
            silentTicks += 1;
            // Even a quiet room is not digital silence: wrong device or blocked by the system.
            if (silentTicks === 24) this.onProblem?.('silent', track.label);
        }, 250);
    }

    checkSuppressor() {
        const { suppressor } = this;
        if (!suppressor || this.track === this.raw) return;
        if (this.context.state !== 'running') this.context.resume().catch(() => {});
        suppressor.missed = suppressor.beats ? 0 : suppressor.missed + 1;
        suppressor.beats = 0;
        if (suppressor.missed >= SUPPRESSOR_SILENT_TICKS) this.dropSuppressor('no audio');
    }

    stopWatching() {
        clearInterval(this.timer);
        this.timer = null;
        try { this.source?.disconnect(); } catch (_) {}
        this.probe?.stop();
        this.source = null;
        this.probe = null;
        this.meter = null;
    }

    /** RMS of the raw microphone (0..1), or null when it cannot be measured. */
    level() {
        if (!this.meter || this.context?.state !== 'running') return null;
        this.meter.getFloatTimeDomainData(this.samples);
        let sum = 0;
        let peak = 0;
        for (const value of this.samples) {
            sum += value * value;
            peak = Math.max(peak, Math.abs(value));
        }
        if (peak > 0.00002) this.heardSignal = true;
        return Math.sqrt(sum / this.samples.length);
    }

    /** Level of what the others hear: without the noise that was taken out. */
    voiceLevel() {
        return this.suppressor && this.track !== this.raw ? this.suppressor.level : this.level();
    }

    close() {
        this.generation += 1;
        this.stopWatching();
        this.disposeSuppressor();
        if (this.raw) {
            this.raw.onended = null;
            this.raw.stop();
        }
        this.raw = null;
        this.track = null;
        this.context?.close().catch(() => {});
        this.context = null;
    }
}

async function loadAudioPreferences() {
    const store = window.electronAPI?.store;
    const read = async (key, fallback) => {
        try { return (await store?.get(key)) ?? fallback; } catch (_) { return fallback; }
    };
    return {
        microphone: {
            deviceId: await read('voiceInputDeviceId', ''),
            echoCancellation: !!(await read('voiceEchoCancellation', true)),
            noiseSuppression: !!(await read('voiceNoiseSuppression', true)),
            noiseMode: (await read('voiceNoiseMode', 'standard')) === 'strong' ? 'strong' : 'standard',
            autoGainControl: !!(await read('voiceAutoGain', true))
        },
        speakerId: await read('voiceOutputDeviceId', ''),
        pushToTalk: !!(await read('voicePushToTalk', false))
    };
}

/** Remembers a switch made during a call, here and in the account's settings. */
async function saveVoicePreference(key, value) {
    const store = window.electronAPI?.store;
    await store?.set(key, value);
    try {
        const token = await store?.get('token');
        const origin = window.location.protocol === 'file:' ? 'https://api.aethrowire.com' : window.location.origin;
        // The settings page loads the account's values, so the server has to know as well.
        const response = await fetch(`${origin}/api/users/me/settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ [key]: value })
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
        console.warn('Voice setting was kept on this device only:', error);
    }
}

function microphoneProblemText(kind, label) {
    if (kind === 'strong-slow') return 'Bilgisayarın Güçlü gürültü engellemeye yetişemedi, bu görüşmede Standart kullanılıyor.';
    if (kind === 'strong-failed') return 'Güçlü gürültü engelleme açılamadı, bu görüşmede Standart kullanılıyor.';
    const name = label ? ` (${label})` : '';
    return kind === 'ended'
        ? `Mikrofon bağlantısı kesildi${name}. Varsayılan mikrofona geçildi.`
        : `Mikrofonundan ses gelmiyor${name}. Ses ayarlarından doğru mikrofonu seç ve Windows mikrofon iznini kontrol et.`;
}

window.PeerMesh = PeerMesh;
window.RemoteAudio = RemoteAudio;
window.Microphone = Microphone;
/** Said when a conversation starts: an open microphone that stays silent looks broken. */
async function pushToTalkHint() {
    const key = (await window.VoiceKeys?.load())?.talk;
    return key
        ? `Bas-konuş açık: konuşurken ${window.VoiceKeys.describe(key)} tuşunu basılı tut.`
        : 'Bas-konuş açık ama tuş atanmadı. Ses ayarlarından bir tuş seç.';
}

window.CallAudio = {
    pushToTalkHint,
    TALK_RELEASE_MS: 200,
    shareKey,
    loadAudioPreferences,
    saveVoicePreference,
    getUserVolume,
    setUserVolume,
    microphoneProblemText,
    // Level (0..1) above which somebody counts as speaking. Quiet speech is about 0.01.
    SPEAKING_LEVEL: 0.008
};
})();
