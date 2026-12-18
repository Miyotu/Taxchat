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

class PeerMesh {
    /**
     * @param {object} o
     * @param {() => any} o.selfId
     * @param {(userId, offer) => void} o.sendOffer
     * @param {(userId, answer) => void} o.sendAnswer
     * @param {(userId, candidate) => void} o.sendIce
     * @param {(userId, kind: 'audio'|'camera'|'screen', track) => void} o.onTrack
     * @param {(userId, state) => void} o.onState        remote mute/camera/screen state
     * @param {(userId, connectionState) => void} o.onConnection
     */
    constructor(o) {
        this.o = o;
        this.peers = new Map();
        this.local = { audio: null, camera: null, screen: null };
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
        this.local = { audio: null, camera: null, screen: null };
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
        peer.lines = { audio: null, camera: null, screen: null };
        peer.legacy = false;
        peer.remoteSession = null;
        peer.since = Date.now();

        pc.onicecandidate = (event) => {
            if (event.candidate && peer.pc === pc) this.o.sendIce(peer.id, event.candidate.toJSON());
        };
        pc.ontrack = (event) => {
            if (peer.pc !== pc) return;
            if (event.track.kind === 'audio') {
                this.o.onTrack(peer.id, 'audio', event.track);
                return;
            }
            const video = this.videoLines(pc);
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

    videoLines(pc) {
        return pc.getTransceivers().filter((line) => line.receiver?.track?.kind === 'video');
    }

    async offer(peer) {
        if (peer.pc) return;
        const pc = this.openConnection(peer);
        peer.lines.audio = pc.addTransceiver('audio', { direction: 'sendrecv' });
        peer.lines.camera = pc.addTransceiver('video', { direction: 'sendrecv' });
        peer.lines.screen = pc.addTransceiver('video', { direction: 'sendrecv' });
        await this.applyTracks(peer);
        await pc.setLocalDescription(await pc.createOffer());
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

        const audio = pc.getTransceivers().find((line) => line.receiver?.track?.kind === 'audio');
        const video = this.videoLines(pc);
        peer.lines = { audio: audio || null, camera: video[0] || null, screen: video[1] || null };
        // Older clients copy our second video line when they renegotiate: once legacy, always legacy.
        peer.legacy = peer.legacy || !video[1];
        Object.values(peer.lines).forEach((line) => {
            if (line && line.direction !== 'sendrecv') line.direction = 'sendrecv';
        });
        await this.applyTracks(peer);
        await this.flushIce(peer);
        await pc.setLocalDescription(await pc.createAnswer());
        this.o.sendAnswer(peer.id, { type: 'answer', sdp: pc.localDescription.sdp, answers: session });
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
        const { audio, camera, screen } = this.local;
        const wanted = [
            [lines.audio, audio],
            [lines.camera, peer.legacy ? (screen || camera) : camera],
            [lines.screen, peer.legacy ? null : screen]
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

// --- Remote audio playback ----------------------------------------------------
// Each voice is copied to both output channels and played through its own <audio>
// element. If Web Audio is not delivering (suspended context, driver trouble) while
// WebRTC says the person is talking, the element plays the track directly instead.
class RemoteAudio {
    constructor(levelOf) {
        this.levelOf = levelOf;
        this.voices = new Map();
        this.context = null;
        this.volume = 1;
        this.muted = false;
        this.sinkId = '';
        this.timer = null;
    }

    play(userId, track) {
        const id = normalizeId(userId);
        this.stop(id);
        const stream = new MediaStream([track]);
        // A remote track must be attached to an element or Chromium feeds Web Audio silence.
        const feed = new Audio();
        feed.muted = true;
        feed.srcObject = stream;
        feed.play().catch(() => {});
        const out = new Audio();
        out.autoplay = true;
        out.dataset.voiceUser = String(id);
        const voice = { stream, feed, out, nodes: null, direct: false, silentFor: 0 };
        this.voices.set(id, voice);
        feed.hidden = out.hidden = true;
        document.body.append(feed, out);
        this.route(voice);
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
            const both = this.context.createChannelMerger(2);
            const meter = this.context.createAnalyser();
            meter.fftSize = 1024;
            const destination = this.context.createMediaStreamDestination();
            source.connect(mono);
            mono.connect(meter);
            mono.connect(both, 0, 0);
            mono.connect(both, 0, 1);
            both.connect(destination);
            voice.nodes = { source, mono, both, meter, destination };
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
        voice.out.muted = this.muted;
        voice.out.volume = this.volume;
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

    stop(userId) {
        const id = normalizeId(userId);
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
        [...this.voices.keys()].forEach((id) => this.stop(id));
        clearInterval(this.timer);
        this.timer = null;
        this.context?.close().catch(() => {});
        this.context = null;
    }
}

// --- Microphone -----------------------------------------------------------------
// The browser's own echo/noise/level processing is used and its track is sent as is.
// (The old extra noise gate muted people with a quiet microphone.)
class Microphone {
    constructor({ onTrack, onProblem } = {}) {
        this.onTrack = onTrack;
        this.onProblem = onProblem;
        this.track = null;
        this.options = {};
        this.context = null;
        this.meter = null;
        this.probe = null;
        this.source = null;
        this.samples = new Float32Array(1024);
        this.heardSignal = false;
        this.timer = null;
        this.generation = 0;
    }

    constraints() {
        const { deviceId, echoCancellation = true, noiseSuppression = true, autoGainControl = true } = this.options;
        return {
            ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
            echoCancellation, noiseSuppression, autoGainControl,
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
        const stream = await this.capture(strict);
        const track = stream.getAudioTracks()[0];
        if (!track || generation !== this.generation) {
            stream.getTracks().forEach((item) => item.stop());
            throw new DOMException('Microphone request replaced', 'AbortError');
        }
        const previous = this.track;
        track.enabled = previous ? previous.enabled : true;
        previous?.stop();
        this.track = track;
        track.onended = () => {
            if (this.track !== track) return;
            this.onProblem?.('ended', track.label);
            this.options.deviceId = '';
            this.open().then(() => this.onTrack?.(this.track)).catch(() => {});
        };
        this.watch(track);
        return track;
    }

    /** Changes device or processing while in a call. */
    async change(options) {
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

    watch(track) {
        this.stopWatching();
        try {
            // Measure a clone: the sent track is disabled while muted and would read as silence.
            this.probe = track.clone();
            this.probe.enabled = true;
            if (!this.context || this.context.state === 'closed') this.context = new AudioContext();
            this.context.resume().catch(() => {});
            this.source = this.context.createMediaStreamSource(new MediaStream([this.probe]));
            this.meter = this.context.createAnalyser();
            this.meter.fftSize = this.samples.length;
            this.source.connect(this.meter);
        } catch (error) {
            console.warn('🎤 Microphone level is unavailable:', error);
            this.meter = null;
        }
        this.heardSignal = false;
        let silentTicks = 0;
        this.timer = setInterval(() => {
            if (this.heardSignal || !this.meter || this.context.state !== 'running') return;
            this.level();
            if (this.heardSignal) return;
            silentTicks += 1;
            // Even a quiet room is not digital silence: wrong device or blocked by the system.
            if (silentTicks === 24) this.onProblem?.('silent', track.label);
        }, 250);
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

    close() {
        this.generation += 1;
        this.stopWatching();
        if (this.track) {
            this.track.onended = null;
            this.track.stop();
        }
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
            autoGainControl: !!(await read('voiceAutoGain', true))
        },
        speakerId: await read('voiceOutputDeviceId', '')
    };
}

function microphoneProblemText(kind, label) {
    const name = label ? ` (${label})` : '';
    return kind === 'ended'
        ? `Mikrofon bağlantısı kesildi${name}. Varsayılan mikrofona geçildi.`
        : `Mikrofonundan ses gelmiyor${name}. Ses ayarlarından doğru mikrofonu seç ve Windows mikrofon iznini kontrol et.`;
}

window.PeerMesh = PeerMesh;
window.RemoteAudio = RemoteAudio;
window.Microphone = Microphone;
window.CallAudio = {
    loadAudioPreferences,
    microphoneProblemText,
    // Level (0..1) above which somebody counts as speaking. Quiet speech is about 0.01.
    SPEAKING_LEVEL: 0.008
};
})();
