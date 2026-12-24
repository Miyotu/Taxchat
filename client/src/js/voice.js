// Voice.js - Discord-style Voice Channel Manager
(function () {

const BASE_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com'
    : window.location.origin;
const DEFAULT_AVATAR = '../../assets/images/default-avatar.svg';
const SERVER_IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp|gif|svg)$/i;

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

function getAvatarUrl(url) {
    return resolveServerAssetUrl(url, 'avatars') || DEFAULT_AVATAR;
}

function escapeVoiceHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]));
}

class VoiceChannelManager {
    constructor() {
        this.currentChannel = null;
        this.participants = new Map();
        this.mesh = null; // PeerMesh: one connection per person in the channel
        this.remoteAudio = null;
        this.microphone = null;
        this.remoteTracks = new Map(); // userId -> { camera, screen }
        this.joinToken = 0;
        this.cameraTrack = null;
        this.screenStream = null;
        this.shareAudio = new window.ShareAudio({
            onChange: () => this.publishShareAudio(),
            onProblem: (text) => window.showToast?.(text, 'warning')
        });
        this.screenOverlay = null;
        this.screenVideo = null;
        this.screenTitle = null;
        this.isMuted = false;
        this.serverMuted = false; // by a moderator, for everyone in this server
        this.isDeafened = false;
        this.isVideoOn = false;
        this.isStreaming = false;
        this.voiceSettings = {
            pushToTalk: false,
            activationThreshold: 35,
            bitrate: 64000,
            echoCancellation: true,
            noiseSuppression: true,
            autoGain: true
        };
        this.videoQuality = window.VideoOptions.load();
        this.cameraId = ''; // until the app closes, as in calls
        this.outputVolume = 1;
        this.channelInfo = null;
        this.currentConversationId = null;
        this.voiceStats = new Map();
        this.speakingUsers = new Set();
        this.statsTimer = null;
        this.vadTimer = null;
        this.vadActive = true;
        this.pttActive = false;
        this.lobbyEnabled = false;
        this.waitingUsers = new Map();

        this.setupEventListeners();
    }

    setupEventListeners() {
        // Voice channel events
        window.socketManager.on('voice-user-joined', (data) => this.handleUserJoined(data));
        window.socketManager.on('voice-user-left', (data) => this.handleUserLeft(data));
        window.socketManager.on('voice-user-updated', (data) => this.handleUserUpdated(data));
        window.socketManager.on('voice-participants', (data) => this.handleParticipantsList(data));
        window.socketManager.on('voice-offer', (data) => this.handleSignal('handleOffer', data, data?.offer));
        window.socketManager.on('voice-answer', (data) => this.handleSignal('handleAnswer', data, data?.answer));
        window.socketManager.on('voice-ice-candidate', (data) => this.handleSignal('handleIce', data, data?.candidate));
        window.socketManager.on('voice-error', (data) => this.handleError(data));
        window.socketManager.on('voice-joined', (data) => this.handleJoined(data));
        window.socketManager.on('voice-lobby-request', (data) => this.handleLobbyRequest(data));
        window.socketManager.on('voice-lobby-approved', (data) => this.handleLobbyApproved(data));
        window.socketManager.on('voice-lobby-denied', (data) => this.handleLobbyDenied(data));
        window.socketManager.on('voice-lobby-wait', (data) => this.handleLobbyWait(data));
        window.socketManager.on('voice-lobby-updated', (data) => this.handleLobbyUpdated(data));
        window.socketManager.on('connection-status', (status) => {
            if (!status?.connected) {
                if (this.currentChannel) this.socketDropped = true;
                return;
            }
            if (this.socketDropped && this.currentChannel) this.rejoinAfterReconnect();
            this.socketDropped = false;
        });
    }

    // The server drops us from the room when the socket dies: join again with fresh
    // connections. handleJoined() repeats our mute, camera and share state.
    rejoinAfterReconnect() {
        this.closeMedia();
        this.participants.clear();
        this.pendingJoin = true;
        window.socketManager.joinVoiceChannel(this.currentChannel, this.currentConversationId);
        this.notifyState();
    }

    closeMedia() {
        this.mesh?.close();
        this.mesh = null;
        this.remoteAudio?.close();
        this.remoteAudio = null;
        this.remoteTracks.clear();
        const me = String(this.getCurrentUserId());
        [...this.speakingUsers].filter((id) => id !== me).forEach((id) => this.setSpeakingState(id, false));
    }

    ensureMesh() {
        if (this.mesh) return this.mesh;
        this.remoteAudio = new window.RemoteAudio((userId) => this.mesh?.audioLevel(userId));
        this.remoteAudio.set({ sinkId: this.voiceSettings.speakerId, muted: this.isDeafened, volume: this.outputVolume });
        this.participants.forEach((person, id) => this.remoteAudio.setSilenced(id, !!person.serverMuted));
        this.mesh = new window.PeerMesh({
            selfId: () => this.getCurrentUserId(),
            canSignal: () => !!window.socketManager?.connected && !!this.currentChannel && !this.pendingJoin,
            sendOffer: (to, offer) => window.socketManager.sendVoiceOffer(to, offer),
            sendAnswer: (to, answer) => window.socketManager.sendVoiceAnswer(to, answer),
            sendIce: (to, candidate) => window.socketManager.sendVoiceIceCandidate(to, candidate),
            onTrack: (userId, kind, track) => this.handleRemoteTrack(userId, kind, track),
            onState: (userId, state) => this.applyPeerState(userId, state),
            onConnection: () => {
                this.applySenderBitrate(this.currentBitrate);
                this.applyVideoQuality();
                this.updateScreenShareView();
                this.notifyState();
            }
        });
        this.syncTracks();
        this.mesh.setState(this.mediaState());
        return this.mesh;
    }

    mediaState() {
        return {
            muted: this.isMuted || this.serverMuted,
            deafened: this.isDeafened,
            camera: !!this.cameraTrack,
            screen: !!this.screenStream,
            screenAudio: this.shareAudio.on
        };
    }

    async syncTracks() {
        if (!this.mesh) return;
        await Promise.all([
            this.mesh.setTrack('audio', this.microphone?.track || null),
            this.mesh.setTrack('camera', this.cameraTrack),
            this.mesh.setTrack('screen', this.screenStream?.getVideoTracks?.()[0] || null),
            this.mesh.setTrack('screenAudio', this.shareAudio.track)
        ]);
    }

    // Directly from the other person, so it survives reconnects and late joins.
    applyPeerState(userId, state) {
        this.remoteAudio?.setSharing(userId, !!state.screen && !!state.screenAudio);
        this.handleUserUpdated({
            userId,
            isMuted: state.muted,
            isDeafened: state.deafened,
            isVideoOn: state.camera,
            isStreaming: state.screen
        });
    }

    /** The video track of a participant, or null when they do not send that kind. */
    getVideoTrack(userId, kind) {
        const id = Number(userId);
        if (id === Number(this.getCurrentUserId())) {
            return kind === 'screen' ? this.screenStream?.getVideoTracks?.()[0] || null : this.cameraTrack;
        }
        const person = this.participants.get(id);
        const tracks = this.remoteTracks.get(id);
        if (!person || !tracks) return null;
        // Older clients and mobile have one video line: the share replaces the camera.
        const legacy = this.mesh?.isLegacy(id);
        if (kind === 'screen') return person.isStreaming ? (legacy ? tracks.camera : tracks.screen) || null : null;
        return person.isVideoOn && !(legacy && person.isStreaming) ? tracks.camera || null : null;
    }

    async loadVoiceSettings() {
        try {
            const store = window.electronAPI?.store;
            if (!store) return;
            this.voiceSettings = {
                pushToTalk: !!(await store.get('voicePushToTalk') ?? this.voiceSettings.pushToTalk),
                activationThreshold: await store.get('voiceActivationThreshold') ?? this.voiceSettings.activationThreshold,
                bitrate: await store.get('voiceBitrate') ?? this.voiceSettings.bitrate,
                echoCancellation: await store.get('voiceEchoCancellation') ?? this.voiceSettings.echoCancellation,
                noiseSuppression: await store.get('voiceNoiseSuppression') ?? this.voiceSettings.noiseSuppression,
                autoGain: await store.get('voiceAutoGain') ?? this.voiceSettings.autoGain,
                speakerId: await store.get('voiceOutputDeviceId') || ''
            };
        } catch (error) {
            console.warn('Voice settings load failed:', error);
        }
    }

    async joinChannel(conversationId, channelId = null) {
        console.log('🎤 Joining voice channel:', conversationId, channelId);
        if (this.joiningChannel !== undefined && this.joiningChannel === channelId) return; // double click
        if (this.currentChannel && this.currentChannel === channelId) return;
        // Switching channels must not open a muted microphone.
        const keep = this.currentChannel ? { muted: this.isMuted, deafened: this.isDeafened, byDeafen: this.mutedByDeafen } : null;
        if (this.currentChannel) this.leaveChannel();

        const token = ++this.joinToken;
        this.joiningChannel = channelId;
        if (keep) {
            this.isMuted = keep.muted;
            this.isDeafened = keep.deafened;
            this.mutedByDeafen = keep.byDeafen;
        }
        const microphone = new window.Microphone({
            onTrack: async () => {
                await this.syncTracks();
                this.applyLocalMuteState();
            },
            onTick: () => this.checkVoiceActivity?.(),
            onProblem: (kind, label) => {
                const message = window.CallAudio.microphoneProblemText(kind, label);
                window.showToast ? window.showToast(message, 'warning') : this.showError(message);
            }
        });
        try {
            await this.loadVoiceSettings();
            const preferences = await window.CallAudio.loadAudioPreferences();
            await microphone.open(preferences.microphone);
            if (token !== this.joinToken) {
                microphone.close(); // left, or picked another channel meanwhile
                return;
            }
            this.joiningChannel = undefined;
            this.microphone = microphone;
            this.currentChannel = channelId;
            this.currentConversationId = conversationId;
            this.currentBitrate = null;
            this.pendingJoin = true;
            this.applyLocalMuteState();
            window.socketManager.joinVoiceChannel(channelId, conversationId);

            // Update UI
            this.showVoicePanel();
            this.setupVoiceActivation();
            this.startStatsLoop();
        } catch (error) {
            microphone.close();
            if (token !== this.joinToken) return;
            this.joiningChannel = undefined;
            console.error('🔴 Error joining voice channel:', error);
            this.showError('Mikrofon erişimi sağlanamadı');
            window.showToast?.('Mikrofon erişimi sağlanamadı', 'error');
        }
    }

    leaveChannel() {
        console.log('🎤 Leaving voice channel');
        this.joinToken += 1; // cancels a join that is still opening the microphone
        if (this.announced) window.VoiceSounds?.play('leave');
        this.announced = false;
        this.joiningChannel = undefined;
        this.stopVoiceActivation();
        this.setTalking(false, 0);
        this.stopStatsLoop();
        document.querySelector('.voice-screen-picker-cancel')?.click();

        this.microphone?.close();
        this.microphone = null;
        this.cameraTrack?.stop();
        this.cameraTrack = null;
        this.screenStream?.getTracks().forEach(track => track.stop());
        this.screenStream = null;
        this.shareAudio.stop();
        this.closeMedia();
        this.participants.clear();
        this.speakingUsers.clear();

        // Notify server
        window.socketManager.leaveVoiceChannel();

        this.currentChannel = null;
        this.currentConversationId = null;
        this.pendingJoin = false;
        this.socketDropped = false;
        this.isMuted = false;
        this.serverMuted = false;
        this.isDeafened = false;
        this.mutedByDeafen = false;
        this.isVideoOn = false;
        this.isStreaming = false;
        this.channelInfo = null;
        this.lobbyEnabled = false;
        this.waitingUsers.clear();

        // Update UI
        this.hideVoicePanel();
        this.notifyState();
    }

    toggleMute() {
        if (this.serverMuted) {
            window.showToast?.('Bir yetkili seni bu sunucuda susturdu', 'warning');
            return;
        }
        this.isMuted = !this.isMuted;
        this.mutedByDeafen = false;
        // Talking without hearing anyone is never what the button press meant.
        if (!this.isMuted && this.isDeafened) {
            this.isDeafened = false;
            this.remoteAudio?.set({ muted: false });
            window.socketManager.toggleVoiceDeafen(false);
        }
        this.applyLocalMuteState();
        window.VoiceSounds?.play(this.isMuted ? 'mute' : 'unmute');
        
        window.socketManager.toggleVoiceMute(this.isMuted);
        this.updateVoiceControls();
        
        console.log('🎤 Mute toggled:', this.isMuted);
    }

    /** A moderator closed or opened our microphone. */
    setServerMuted(muted) {
        if (this.serverMuted === !!muted) return;
        this.serverMuted = !!muted;
        this.applyLocalMuteState();
        this.updateVoiceControls();
        window.VoiceSounds?.play(muted ? 'mute' : 'unmute');
        window.showToast?.(muted ? 'Bir yetkili seni bu sunucuda susturdu' : 'Yeniden konuşabilirsin', muted ? 'warning' : 'success');
        this.notifyState();
    }

    get noiseSuppression() {
        return this.voiceSettings.noiseSuppression !== false;
    }

    /** Works in the middle of a conversation. save=false when the setting is stored already. */
    async setNoiseSuppression(enabled, save = true) {
        this.voiceSettings.noiseSuppression = !!enabled;
        this.updateVoiceControls();
        if (save) window.CallAudio.saveVoicePreference('voiceNoiseSuppression', !!enabled);
        try {
            await this.microphone?.change({ noiseSuppression: !!enabled });
        } catch (error) {
            console.warn('Noise suppression change failed:', error);
        }
    }

    /** 'standard' or 'strong', chosen in the settings and already stored there. */
    setNoiseMode(noiseMode) {
        this.microphone?.change({ noiseMode }).catch((error) => console.warn('Noise mode change failed:', error));
    }

    toggleDeafen() {
        this.isDeafened = !this.isDeafened;
        
        // When deafened, also mute; undeafening gives the mic back if deafen took it
        if (this.isDeafened && !this.isMuted) {
            this.isMuted = true;
            this.mutedByDeafen = true;
            this.applyLocalMuteState();
        } else if (!this.isDeafened && this.mutedByDeafen) {
            this.isMuted = false;
            this.mutedByDeafen = false;
            this.applyLocalMuteState();
        }
        
        this.remoteAudio?.set({ muted: this.isDeafened });
        window.VoiceSounds?.play(this.isDeafened ? 'deafen' : 'undeafen');

        window.socketManager.toggleVoiceDeafen(this.isDeafened);
        window.socketManager.toggleVoiceMute(this.isMuted);
        this.updateVoiceControls();
        
        console.log('🎤 Deafen toggled:', this.isDeafened);
    }

    /** Works in the middle of a conversation as well. */
    setPushToTalk(enabled) {
        this.voiceSettings.pushToTalk = !!enabled;
        this.setTalking(false, 0);
    }

    /** The push-to-talk key goes down or up. */
    setTalking(down, delay = window.CallAudio.TALK_RELEASE_MS) {
        clearTimeout(this.talkTimer);
        if (!down && delay) {
            this.talkTimer = setTimeout(() => this.setTalking(false, 0), delay); // the last syllable
            return;
        }
        this.pttActive = !!down;
        this.applyLocalMuteState();
    }

    get isTransmitting() {
        return !this.isMuted && !this.serverMuted && this.vadActive && (!this.voiceSettings.pushToTalk || this.pttActive);
    }

    // Closes the microphone while nobody talks into it. When the level cannot be
    // measured the microphone stays open: being heard matters more than silence.
    setupVoiceActivation() {
        // With push-to-talk only the key decides; the loop then just drives the own ring.
        const threshold = Math.min(100, Math.max(0, parseInt(this.voiceSettings.activationThreshold, 10) || 0)) / 100;
        // Quadratic: the default 35 is about 0.5% level, well below quiet speech.
        const openAt = threshold * threshold * 0.04;
        const HANG_MS = 800;
        let lastVoiceAt = Date.now();
        let lastSpokeAt = 0;

        // The gate listens to the raw microphone, so noise suppression never makes it
        // stricter; the ring shows only what the others hear.
        this.checkVoiceActivity = () => {
            const level = this.microphone?.level();
            const now = Date.now();
            if (level == null || level >= openAt || this.voiceSettings.pushToTalk) lastVoiceAt = now;
            if ((this.microphone?.voiceLevel() || 0) >= window.CallAudio.SPEAKING_LEVEL) lastSpokeAt = now;
            const isActive = now - lastVoiceAt < HANG_MS;
            this.setSpeakingState(this.getCurrentUserId(), this.isTransmitting && now - lastSpokeAt < 400);
            if (isActive === this.vadActive) return;
            this.vadActive = isActive;
            this.applyLocalMuteState();
        };
        // Timers slow down to one per second while the window is in the background; the
        // microphone's own tick does not.
        this.vadTimer = setInterval(() => this.checkVoiceActivity?.(), 60);
    }

    stopVoiceActivation() {
        clearInterval(this.vadTimer);
        this.vadTimer = null;
        this.checkVoiceActivity = null;
        this.vadActive = true;
        this.setSpeakingState(this.getCurrentUserId(), false);
    }

    applyLocalMuteState() {
        const track = this.microphone?.track;
        if (!track) return;
        track.enabled = this.isTransmitting;
        if (this.isMuted || this.serverMuted) {
            this.setSpeakingState(this.getCurrentUserId(), false);
        }
        this.mesh?.setState(this.mediaState());
        this.updateVoiceControls();
    }

    setSpeakingState(userId, isSpeaking) {
        if (!userId) return;
        const id = String(userId);
        const wasSpeaking = this.speakingUsers.has(id);
        if (isSpeaking === wasSpeaking) return;
        queueMicrotask(() => this.notifyState());

        if (isSpeaking) {
            this.speakingUsers.add(id);
        } else {
            this.speakingUsers.delete(id);
        }

        const safeId = window.CSS?.escape
            ? CSS.escape(id)
            : id.replace(/["\\]/g, '\\$&');
        const item = document.querySelector(`[data-voice-user-id="${safeId}"]`);
        item?.classList.toggle('speaking', isSpeaking);
    }

    // Green ring for the others, from WebRTC's own audio level.
    updateRemoteSpeaking() {
        const now = Date.now();
        this.lastSpoke = this.lastSpoke || new Map();
        this.participants.forEach((person, id) => {
            if (Number(id) === Number(this.getCurrentUserId())) return;
            if ((this.mesh?.audioLevel(id) || 0) >= window.CallAudio.SPEAKING_LEVEL) this.lastSpoke.set(id, now);
            this.setSpeakingState(id, !person.isMuted && now - (this.lastSpoke.get(id) || 0) < 400);
        });
    }

    async toggleVideo() {
        if (!this.currentChannel || this.cameraBusy) return;
        this.cameraBusy = true;
        const channel = this.currentChannel;
        try {
            if (this.cameraTrack) {
                this.cameraTrack.stop();
                this.cameraTrack = null;
            } else {
                const track = await this.openCamera();
                if (this.currentChannel !== channel) {
                    track.stop(); // left while the camera was opening
                    return;
                }
                this.cameraTrack = track;
                this.watchCamera(track);
            }
            await this.publishVideoState();
        } catch (error) {
            console.error('🔴 Error toggling video:', error);
            window.showToast?.('Kamera açılamadı', 'error');
        } finally {
            this.cameraBusy = false;
        }
    }

    watchCamera(track) {
        track.onended = () => {
            if (this.cameraTrack === track) this.toggleVideo();
        };
    }

    async openCamera() {
        const { width, height, frameRate } = this.videoQuality.camera;
        const stream = await navigator.mediaDevices.getUserMedia({
            video: {
                ...(this.cameraId ? { deviceId: { exact: this.cameraId } } : {}),
                width: { ideal: width },
                height: { ideal: height },
                frameRate: { ideal: frameRate, max: frameRate }
            }
        });
        return stream.getVideoTracks()[0];
    }

    // --- Settings menu (voice-menu.js) ---

    async setInputDevice(deviceId) {
        await this.microphone?.change({ deviceId }); // throws when it cannot be opened: then nothing is stored
        await window.electronAPI.store.set('voiceInputDeviceId', deviceId || '');
    }

    async setOutputDevice(deviceId) {
        this.voiceSettings.speakerId = deviceId || '';
        this.remoteAudio?.set({ sinkId: this.voiceSettings.speakerId });
        await window.electronAPI.store.set('voiceOutputDeviceId', this.voiceSettings.speakerId);
    }

    setOutputVolume(volume) {
        this.outputVolume = volume;
        this.remoteAudio?.set({ volume });
    }

    async setEchoCancellation(enabled) {
        this.voiceSettings.echoCancellation = !!enabled;
        window.CallAudio.saveVoicePreference('voiceEchoCancellation', !!enabled);
        await this.microphone?.change({ echoCancellation: !!enabled });
    }

    async setCameraDevice(deviceId) {
        const before = this.cameraId;
        this.cameraId = deviceId || '';
        if (!this.cameraTrack || this.cameraBusy) return;
        this.cameraBusy = true;
        const old = this.cameraTrack;
        try {
            const track = await this.openCamera();
            if (this.cameraTrack !== old) {
                track.stop(); // turned off meanwhile
                return;
            }
            this.cameraTrack = track;
            this.watchCamera(track);
            old.onended = null;
            old.stop();
            await this.syncTracks();
            this.applyVideoQuality();
            this.notifyState();
        } catch (error) {
            this.cameraId = before;
            throw error;
        } finally {
            this.cameraBusy = false;
        }
    }

    async setVideoQuality(quality) {
        this.videoQuality = quality;
        window.VideoOptions.save(quality);
        await Promise.all([
            window.VideoOptions.limitTrack(this.cameraTrack, quality.camera, false),
            window.VideoOptions.limitTrack(this.screenStream?.getVideoTracks()[0], quality.stream, true)
        ]);
        await this.applyVideoQuality();
    }

    async applyVideoQuality() {
        const others = [...this.participants.keys()].filter((id) => id !== Number(this.getCurrentUserId())).length;
        await window.VideoOptions.applyToSenders(this.mesh, this.videoQuality, others);
    }

    async publishVideoState() {
        const cameraChanged = this.isVideoOn !== !!this.cameraTrack;
        const screenChanged = this.isStreaming !== !!this.screenStream;
        this.isVideoOn = !!this.cameraTrack;
        this.isStreaming = !!this.screenStream;
        await this.syncTracks();
        this.applyVideoQuality();
        this.mesh?.setState(this.mediaState());
        if (cameraChanged) window.socketManager.toggleVoiceVideo(this.isVideoOn);
        if (screenChanged) window.socketManager.toggleVoiceStream(this.isStreaming);
        this.updateVoiceControls();
        this.updateScreenShareView();
    }

    // WebRTC Signaling
    // Signals reach every window of this account: only the one in the channel answers.
    handleSignal(method, data, payload) {
        if (!this.currentChannel || this.pendingJoin || !this.microphone || !data?.fromUserId) return;
        this.ensureMesh()[method](data.fromUserId, payload);
    }

    /** What others do; silent while deafened and before we are in. */
    playForOthers(name) {
        if (this.currentChannel && !this.pendingJoin && !this.isDeafened) window.VoiceSounds?.play(name);
    }

    setParticipant(user) {
        const id = Number(user.userId || user.id);
        if (!id) return null;
        this.participants.set(id, {
            id,
            username: user.username,
            displayName: user.displayName || user.display_name,
            avatar: getAvatarUrl(user.avatarUrl || user.avatar_url),
            isMuted: user.isMuted,
            serverMuted: !!user.serverMuted,
            isDeafened: user.isDeafened,
            isVideoOn: user.isVideoOn,
            isStreaming: user.isStreaming
        });
        this.applyServerMute(id, !!user.serverMuted);
        return id;
    }

    applyServerMute(id, muted) {
        if (id === Number(this.getCurrentUserId())) {
            this.setServerMuted(muted);
            return;
        }
        this.remoteAudio?.setSilenced(id, muted); // a later player gets it in ensureMesh()
    }

    handleUserJoined(data) {
        console.log('🎤 User joined voice channel:', data);
        const known = this.participants.has(Number(data.userId || data.user?.id || data.id));
        const id = this.setParticipant({ ...(data.user || data), ...(data.userId ? { userId: data.userId } : {}) });
        if (!known && id !== Number(this.getCurrentUserId())) this.playForOthers('join');
        // We were here first, so we call the newcomer.
        if (id && this.microphone && !this.pendingJoin && id !== Number(this.getCurrentUserId())) this.ensureMesh().connect(id, true);
        this.updateParticipantsUI();
    }

    handleUserLeft(data) {
        console.log('🎤 User left voice channel:', data);
        const id = Number(data.userId);
        if (this.participants.has(id) && id !== Number(this.getCurrentUserId())) this.playForOthers('leave');
        this.participants.delete(id);
        this.remoteTracks.delete(id);
        this.mesh?.drop(id);
        this.remoteAudio?.stop(id);
        this.setSpeakingState(id, false);
        this.updateParticipantsUI();
        this.updateScreenShareView();
    }

    handleUserUpdated(data) {
        console.log('🎤 User state updated:', data);
        
        const { isMuted, isDeafened, isVideoOn, isStreaming } = data;
        const userId = Number(data.userId);
        const participant = this.participants.get(userId);
        if (participant) {
            if (isMuted !== undefined) participant.isMuted = isMuted;
            if (data.serverMuted !== undefined) {
                participant.serverMuted = data.serverMuted;
                this.applyServerMute(userId, data.serverMuted);
            }
            if (isDeafened !== undefined) participant.isDeafened = isDeafened;
            if (isVideoOn !== undefined) participant.isVideoOn = isVideoOn;
            if (isStreaming && !participant.isStreaming && userId !== Number(this.getCurrentUserId())) this.playForOthers('share');
            if (isStreaming !== undefined) participant.isStreaming = isStreaming;
        }
        
        this.updateParticipantsUI();
        if (isStreaming !== undefined) {
            this.updateScreenShareView();
        }
    }

    handleParticipantsList(data) {
        console.log('🎤 Received participants list:', data);
        this.setParticipants(data.participants);
    }

    // Everyone already in the channel calls us; PeerMesh calls them if that never comes.
    setParticipants(people = []) {
        this.participants.clear();
        people.forEach((person) => {
            const id = this.setParticipant(person);
            if (id && this.microphone && id !== Number(this.getCurrentUserId())) this.ensureMesh().connect(id, false);
        });
        this.updateParticipantsUI();
        this.updateScreenShareView();
    }

    handleRemoteTrack(userId, kind, track) {
        if (kind === 'audio') {
            this.remoteAudio.play(userId, track);
            return;
        }
        if (kind === 'screenAudio') {
            this.remoteAudio.playShare(userId, track);
            return;
        }
        this.remoteTracks.set(userId, { ...this.remoteTracks.get(userId), [kind]: track });
        track.onunmute = track.onmute = () => {
            this.updateScreenShareView();
            this.notifyState();
        };
        this.updateScreenShareView();
        this.notifyState();
    }

    startStatsLoop() {
        if (this.statsTimer) return;
        this.statsTimer = setInterval(() => this.collectStats(), 2000);
        this.speakingTimer = setInterval(() => this.updateRemoteSpeaking(), 120);
    }

    stopStatsLoop() {
        clearInterval(this.speakingTimer);
        if (this.statsTimer) {
            clearInterval(this.statsTimer);
            this.statsTimer = null;
        }
        this.voiceStats.clear();
    }

    async collectStats() {
        const maxBitrate = Math.min(
            parseInt(this.voiceSettings.bitrate, 10) || 64000,
            parseInt(this.channelInfo?.bitrate, 10) || 64000
        );

        for (const [userId, pc] of this.mesh?.connections() || []) {
            if (!pc) continue;
            try {
                const stats = await pc.getStats();
                let packetLoss = 0;
                let received = 0;
                let bitrateKbps = 0;
                let bytesNow = 0;
                let timestampNow = 0;

                stats.forEach(report => {
                    if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                        packetLoss += report.packetsLost || 0; // voice and share sound
                        received += report.packetsReceived || 0;
                    }
                    if (report.type === 'outbound-rtp' && report.kind === 'audio') {
                        bytesNow += report.bytesSent || 0;
                        timestampNow = report.timestamp || 0;
                    }
                });

                const key = `out-${userId}`;
                const prev = this.voiceStats.get(key);
                if (prev && timestampNow && bytesNow) {
                    const deltaBytes = bytesNow - prev.bytes;
                    const deltaTime = (timestampNow - prev.timestamp) / 1000;
                    if (deltaTime > 0) {
                        bitrateKbps = Math.round((deltaBytes * 8) / 1000 / deltaTime);
                    }
                }
                this.voiceStats.set(key, { bytes: bytesNow, timestamp: timestampNow });

                const total = packetLoss + received;
                const lossRatio = total > 0 ? packetLoss / total : 0;
                this.voiceStats.set(userId, {
                    packetLoss: lossRatio,
                    bitrateKbps
                });

                this.adjustBitrate(lossRatio, maxBitrate);
            } catch (error) {
                console.warn('Voice stats error:', error);
            }
        }

        this.updateParticipantsUI();
        this.updateScreenShareView();
    }

    handleJoined(data) {
        if (!data) return;
        this.pendingJoin = false;
        if (!this.announced) {
            this.announced = true; // not again after a dropped connection
            window.VoiceSounds?.play('join');
            if (this.voiceSettings.pushToTalk) window.CallAudio.pushToTalkHint().then((text) => window.showToast?.(text, 'info'));
        }
        this.currentChannel = data.channelId || this.currentChannel;
        this.channelInfo = data.channel || this.channelInfo;
        this.lobbyEnabled = !!this.channelInfo?.lobbyEnabled;
        this.currentBitrate = this.currentBitrate || Math.min(
            parseInt(this.voiceSettings.bitrate, 10) || 64000,
            parseInt(this.channelInfo?.bitrate, 10) || 64000
        );
        this.setParticipants(data.participants);
        // The server starts everybody unmuted and without video: repeat what is on.
        if (this.isMuted) window.socketManager.toggleVoiceMute(true);
        if (this.isDeafened) window.socketManager.toggleVoiceDeafen(true);
        if (this.isVideoOn) window.socketManager.toggleVoiceVideo(true);
        if (this.isStreaming) window.socketManager.toggleVoiceStream(true);
        this.updateParticipantsUI();
        this.updateVoicePanelHeader();
        this.updateLobbyUI();
        this.updateScreenShareView();
    }

    handleLobbyRequest(data) {
        if (!data?.user) return;
        this.waitingUsers.set(data.user.id, data.user);
        this.updateLobbyUI();
    }

    handleLobbyApproved(data) {
        if (!data?.channelId) return;
        if (data.channelId !== this.currentChannel) {
            this.currentChannel = data.channelId;
        }
        window.socketManager.joinVoiceChannel(data.channelId, data.conversationId || this.currentConversationId);
    }

    handleLobbyDenied() {
        this.showError('Lobi isteğiniz reddedildi');
    }

    handleLobbyWait() {
        this.showError('Lobi onayı bekleniyor');
    }

    handleLobbyUpdated(data) {
        if (!data) return;
        if (data.channelId && data.channelId !== this.currentChannel) return;
        this.lobbyEnabled = !!data.enabled;
        this.updateLobbyUI();
    }

    adjustBitrate(lossRatio, maxBitrate) {
        const current = this.currentBitrate || maxBitrate;
        let next = current;
        if (lossRatio > 0.1) {
            next = Math.max(16000, Math.floor(current * 0.8));
        } else if (lossRatio < 0.02 && current < maxBitrate) {
            next = Math.min(maxBitrate, Math.floor(current * 1.1));
        }

        if (next !== current) {
            this.currentBitrate = next;
            this.applySenderBitrate(next);
        }
    }

    async toggleScreenShare() {
        if (this.screenStream) {
            this.stopScreenShare();
            return;
        }
        await this.startScreenShare();
    }

    async startScreenShare() {
        if (!this.currentChannel || this.screenBusy) return;
        this.screenBusy = true;
        this.videoQuality = window.VideoOptions.load(); // may have been changed in a call
        const channel = this.currentChannel;
        try {
            const source = await this.getDisplayStream();
            const { stream } = source || {};
            const track = stream?.getVideoTracks?.()[0];
            if (!track) return;
            if (this.currentChannel !== channel) {
                stream.getTracks().forEach((item) => item.stop());
                return;
            }
            this.screenStream = stream;
            track.onended = () => {
                if (this.screenStream === stream) this.stopScreenShare();
            };
            await window.VideoOptions.limitTrack(track, this.videoQuality.stream, true);
            await this.publishVideoState();
            window.VoiceSounds?.play('share');
            await this.shareAudio.start({ sourceId: source.sourceId, track: stream.getAudioTracks()[0] || null }, source.withAudio);
            await this.publishShareAudio();
        } catch (error) {
            console.error('Screen share start failed:', error);
            window.showToast?.('Ekran paylaşılamadı', 'error');
        } finally {
            this.screenBusy = false;
        }
    }

    async stopScreenShare() {
        if (!this.screenStream) return;
        this.screenStream.getTracks().forEach(track => track.stop());
        this.screenStream = null;
        this.shareAudio.stop();
        await this.publishVideoState();
    }

    async publishShareAudio() {
        await this.syncTracks();
        this.mesh?.setState(this.mediaState());
        this.notifyState();
    }

    toggleShareAudio() {
        if (this.screenStream) this.shareAudio.toggle();
    }

    async getDisplayStream() {
        if (window.ShareAudio.inBrowser) {
            const stream = await window.ShareAudio.captureInBrowser(this.videoQuality.stream);
            return stream && { stream, withAudio: true };
        }

        const picked = await this.pickDesktopSource();
        if (!picked) return null;
        const { sourceId, withAudio } = picked;

        const stream = await window.VideoOptions.captureDesktop(sourceId, this.videoQuality.stream);
        return { stream, sourceId, withAudio };
    }

    async pickDesktopSource() {
        try {
            const sources = await window.electronAPI.getDesktopSources();
            if (!sources || sources.length === 0) return null;

            return await new Promise((resolve) => {
                const modal = document.createElement('div');
                modal.className = 'voice-screen-picker';
                modal.innerHTML = `
                    <div class="voice-screen-picker-content">
                        <div class="voice-screen-picker-header">Paylaşılacak ekranı seçin</div>
                        <div class="voice-screen-picker-grid">
                            ${sources.map(source => `
                                <button class="voice-screen-picker-item" data-source-id="${escapeVoiceHtml(source.id)}">
                                    <img src="${escapeVoiceHtml(source.thumbnail)}" alt="">
                                    <span>${escapeVoiceHtml(source.name)}</span>
                                </button>
                            `).join('')}
                        </div>
                        <div class="voice-screen-picker-footer">
                            ${window.ShareAudio.desktop ? `<label class="share-audio-choice"><input type="checkbox" ${window.ShareAudio.wanted ? 'checked' : ''}><span>Sesi de paylaş<small>Uygulama seçersen yalnızca onun sesi, ekran seçersen bilgisayarın sesi gider. Konuşmadaki sesler gitmez.</small></span></label>` : '<span></span>'}
                            <button class="voice-screen-picker-cancel">İptal</button>
                        </div>
                    </div>
                `;

                const cleanup = (value) => {
                    modal.remove();
                    resolve(value || null);
                };

                modal.querySelectorAll('.voice-screen-picker-item').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const withAudio = !!modal.querySelector('.share-audio-choice input')?.checked;
                        if (window.ShareAudio.desktop) window.ShareAudio.wanted = withAudio;
                        cleanup({ sourceId: btn.dataset.sourceId, withAudio });
                    });
                });
                modal.querySelector('.voice-screen-picker-cancel')?.addEventListener('click', () => cleanup(null));
                modal.addEventListener('click', (e) => {
                    if (e.target === modal) cleanup(null);
                });

                document.body.appendChild(modal);
                window.VideoOptions.missingScreensNote().then((note) => note && modal.querySelector('.voice-screen-picker-grid').before(note));
            });
        } catch (error) {
            console.error('Screen picker error:', error);
            return null;
        }
    }

    ensureScreenOverlay() {
        if (this.screenOverlay) return;

        const overlay = document.createElement('div');
        overlay.id = 'voice-screen-overlay';
        overlay.className = 'voice-screen-overlay hidden';
        overlay.innerHTML = `
            <div class="voice-screen-header">
                <span class="voice-screen-title">Ekran Paylaşımı</span>
            </div>
            <video class="voice-screen-video" autoplay playsinline></video>
        `;

        document.body.appendChild(overlay);
        this.screenOverlay = overlay;
        this.screenVideo = overlay.querySelector('.voice-screen-video');
        this.screenTitle = overlay.querySelector('.voice-screen-title');
    }

    updateScreenShareView() {
        this.ensureScreenOverlay();
        if (this.isServerVoice()) {
            this.screenOverlay?.classList.add('hidden');
            this.notifyState();
            return;
        }

        if (this.screenStream) {
            if (this.screenVideo) {
                this.screenVideo.srcObject = this.screenStream;
                this.screenVideo.play().catch(() => {});
            }
            if (this.screenTitle) this.screenTitle.textContent = 'Sen • Ekran Paylaşımı';
            this.screenOverlay?.classList.remove('hidden');
            return;
        }

        const remoteStreamerId = Array.from(this.participants.values())
            .find(p => p.id !== this.getCurrentUserId() && p.isStreaming)?.id;

        if (!remoteStreamerId) {
            this.screenOverlay?.classList.add('hidden');
            if (this.screenVideo) this.screenVideo.srcObject = null;
            return;
        }

        const screenTrack = this.getVideoTrack(remoteStreamerId, 'screen');
        if (!screenTrack) {
            this.screenOverlay?.classList.add('hidden');
            if (this.screenVideo) this.screenVideo.srcObject = null;
            return;
        }

        const participant = this.participants.get(remoteStreamerId);
        if (this.screenVideo && this.screenVideo.srcObject?.getVideoTracks?.()[0] !== screenTrack) {
            this.screenVideo.srcObject = new MediaStream([screenTrack]);
            this.screenVideo.play().catch(() => {});
        }
        if (this.screenTitle) {
            this.screenTitle.textContent = `${participant?.displayName || participant?.username || 'Katılımcı'} • Ekran Paylaşımı`;
        }
        this.screenOverlay?.classList.remove('hidden');
    }

    applySenderBitrate(targetBitrate) {
        if (!targetBitrate) return;
        (this.mesh?.senders('audio') || []).forEach((sender) => {
            const params = sender.getParameters();
            if (!params.encodings?.length) return;
            params.encodings[0].maxBitrate = targetBitrate;
            sender.setParameters(params).catch(() => {});
        });
    }

    handleError(data) {
        console.error('🔴 Voice error:', data);
        const message = data?.message || data?.error || 'Ses kanalı hatası';
        if (this.pendingJoin && this.currentChannel) {
            // The server refused the join: release the mic and drop the "connected" state.
            this.pendingJoin = false;
            this.leaveChannel();
        }
        this.showError(message);
        window.showToast?.(message, 'error');
    }

    // UI Methods
    isServerVoice() {
        return String(this.currentChannel || '').startsWith('srv-');
    }

    showVoicePanel() {
        if (this.isServerVoice()) {
            document.getElementById('voice-panel')?.classList.remove('active');
            this.notifyState();
            return;
        }
        let panel = document.getElementById('voice-panel');
        if (!panel) {
            panel = this.createVoicePanel();
            document.body.appendChild(panel);
        }
        panel.classList.add('active');
        this.updateVoicePanelHeader();
        this.updateLobbyUI();
    }

    hideVoicePanel() {
        const panel = document.getElementById('voice-panel');
        if (panel) {
            panel.classList.remove('active');
        }
        
        if (this.screenOverlay) {
            this.screenOverlay.classList.add('hidden');
        }
    }

    createVoicePanel() {
        const panel = document.createElement('div');
        panel.id = 'voice-panel';
        panel.className = 'voice-panel';
        panel.innerHTML = `
            <div class="voice-panel-header">
                <span class="voice-connected">🔊 Ses Bağlantısı</span>
                <span class="voice-channel-name"></span>
            </div>
            <div class="voice-lobby-toggle hidden" id="voice-lobby-toggle">
                <label class="toggle-wrapper">
                    <span>Lobi</span>
                    <input type="checkbox" id="voice-lobby-checkbox">
                    <span class="toggle-slider"></span>
                </label>
            </div>
            <div class="voice-lobby hidden" id="voice-lobby">
                <div class="voice-lobby-header">Bekleyenler</div>
                <div class="voice-lobby-list" id="voice-lobby-list"></div>
            </div>
            <div class="voice-participants" id="voice-participants-list"></div>
            <div class="voice-controls">
                <button id="voice-mute-btn" class="voice-control-btn" title="Sustur">
                    <svg viewBox="0 0 24 24" width="20" height="20">
                        <path fill="currentColor" d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z"/>
                        <path fill="currentColor" d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/>
                    </svg>
                </button>
                <button id="voice-deafen-btn" class="voice-control-btn" title="Sağırlaştır">
                    <svg viewBox="0 0 24 24" width="20" height="20">
                        <path fill="currentColor" d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z"/>
                    </svg>
                </button>
                <button id="voice-video-btn" class="voice-control-btn" title="Video">
                    <svg viewBox="0 0 24 24" width="20" height="20">
                        <path fill="currentColor" d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z"/>
                    </svg>
                </button>
                <button id="voice-stream-btn" class="voice-control-btn" title="Ekran Paylaş">
                    <svg viewBox="0 0 24 24" width="20" height="20">
                        <path fill="currentColor" d="M20 18c1.1 0 1.99-.9 1.99-2L22 6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z"/>
                    </svg>
                </button>
                <button id="voice-disconnect-btn" class="voice-control-btn voice-disconnect" title="Bağlantıyı Kes">
                    <svg viewBox="0 0 24 24" width="20" height="20">
                        <path fill="currentColor" d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08c-.18-.17-.29-.42-.29-.7 0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.68-1.36-2.66-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z"/>
                    </svg>
                </button>
            </div>
        `;
        
        // Add event listeners
        setTimeout(() => {
            document.getElementById('voice-mute-btn')?.addEventListener('click', () => this.toggleMute());
            document.getElementById('voice-deafen-btn')?.addEventListener('click', () => this.toggleDeafen());
            document.getElementById('voice-video-btn')?.addEventListener('click', () => this.toggleVideo());
            document.getElementById('voice-stream-btn')?.addEventListener('click', () => this.toggleScreenShare());
            document.getElementById('voice-disconnect-btn')?.addEventListener('click', () => this.leaveChannel());
            document.getElementById('voice-lobby-checkbox')?.addEventListener('change', (e) => {
                if (this.channelInfo?.createdBy) {
                    window.socketManager.toggleVoiceLobby(this.currentChannel, e.target.checked);
                }
            });
        }, 0);
        
        return panel;
    }

    updateVoicePanelHeader() {
        const nameEl = document.querySelector('#voice-panel .voice-channel-name');
        if (nameEl) {
            nameEl.textContent = this.channelInfo?.name || 'Ses Kanalı';
        }
    }

    updateLobbyUI() {
        const toggleWrap = document.getElementById('voice-lobby-toggle');
        const toggle = document.getElementById('voice-lobby-checkbox');
        const lobby = document.getElementById('voice-lobby');
        const list = document.getElementById('voice-lobby-list');

        const isOwner = this.channelInfo?.createdBy === this.getCurrentUserId();

        if (toggleWrap) toggleWrap.classList.toggle('hidden', !isOwner);
        if (toggle) toggle.checked = !!this.lobbyEnabled;

        if (!isOwner) {
            if (lobby) lobby.classList.add('hidden');
            return;
        }

        const waiting = Array.from(this.waitingUsers.values());
        if (lobby) lobby.classList.toggle('hidden', waiting.length === 0);
        if (list) {
            list.innerHTML = waiting.length
                ? waiting.map(user => `
                    <div class="voice-lobby-item">
                        <div class="voice-lobby-user">
                            <img src="${getAvatarUrl(user.avatarUrl || user.avatar)}" alt="" onerror="this.src='${DEFAULT_AVATAR}'">
                            <span>${escapeVoiceHtml(user.displayName || user.username)}</span>
                        </div>
                        <div class="voice-lobby-actions">
                            <button class="btn btn-sm" data-action="approve" data-user-id="${user.id}">Onayla</button>
                            <button class="btn btn-sm btn-danger" data-action="deny" data-user-id="${user.id}">Reddet</button>
                        </div>
                    </div>
                `).join('')
                : '';

            list.querySelectorAll('[data-action="approve"]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = parseInt(btn.dataset.userId, 10);
                    if (Number.isFinite(id)) {
                        window.socketManager.approveVoiceLobby(this.currentChannel, id);
                        this.waitingUsers.delete(id);
                        this.updateLobbyUI();
                    }
                });
            });
            list.querySelectorAll('[data-action="deny"]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const id = parseInt(btn.dataset.userId, 10);
                    if (Number.isFinite(id)) {
                        window.socketManager.denyVoiceLobby(this.currentChannel, id);
                        this.waitingUsers.delete(id);
                        this.updateLobbyUI();
                    }
                });
            });
        }
    }

    updateVoiceControls() {
        this.notifyState();
        const muteBtn = document.getElementById('voice-mute-btn');
        const deafenBtn = document.getElementById('voice-deafen-btn');
        const videoBtn = document.getElementById('voice-video-btn');
        const streamBtn = document.getElementById('voice-stream-btn');
        
        if (muteBtn) {
            muteBtn.classList.toggle('active', this.isMuted);
        }
        if (deafenBtn) {
            deafenBtn.classList.toggle('active', this.isDeafened);
        }
        if (videoBtn) {
            videoBtn.classList.toggle('active', this.isVideoOn);
        }
        if (streamBtn) {
            streamBtn.classList.toggle('active', this.isStreaming);
        }
    }

    updateParticipantsUI() {
        this.notifyState();
        const list = document.getElementById('voice-participants-list');
        if (!list) return;
        
        list.innerHTML = '';
        
        this.participants.forEach((participant, odId) => {
            const stats = this.voiceStats.get(participant.id) || {};
            const lossPercent = stats.packetLoss ? Math.round(stats.packetLoss * 100) : 0;
            const bitrate = stats.bitrateKbps || 0;
            let quality = 'good';
            if (lossPercent >= 10) quality = 'bad';
            else if (lossPercent >= 4) quality = 'ok';

            const item = document.createElement('div');
            item.className = `voice-participant${this.speakingUsers.has(String(participant.id)) ? ' speaking' : ''}`;
            item.dataset.voiceUserId = String(participant.id);
            item.innerHTML = `
                <div class="voice-participant-avatar">
                    ${participant.avatar ? 
                        `<img src="${escapeVoiceHtml(participant.avatar)}" alt="" onerror="this.src='${DEFAULT_AVATAR}'">` : 
                        `<span>${escapeVoiceHtml(participant.displayName?.charAt(0) || '?')}</span>`
                    }
                    ${participant.isMuted ? '<span class="muted-indicator">🔇</span>' : ''}
                </div>
                <span class="voice-participant-name">${escapeVoiceHtml(participant.displayName || participant.username)}</span>
                <span class="voice-participant-stats ${quality}">${bitrate} kbps • %${lossPercent}</span>
                ${participant.isMuted ? '<span class="status-icon muted">🔇</span>' : ''}
                ${participant.isDeafened ? '<span class="status-icon deafened">🔈</span>' : ''}
                ${participant.isVideoOn ? '<span class="status-icon video">📹</span>' : ''}
                ${participant.isStreaming ? '<span class="status-icon streaming">🖥️</span>' : ''}
            `;
            list.appendChild(item);
        });
    }

    notifyState() {
        window.dispatchEvent(new CustomEvent('aethro:voice-state', {
            detail: { channelId: this.currentChannel }
        }));
    }

    showError(message) {
        console.error('Voice Error:', message);
        // You can integrate with the notification system here
        if (typeof showInAppNotification === 'function') {
            showInAppNotification('Ses Kanalı Hatası', message, 'error');
        }
    }

    getCurrentUserId() {
        // Get current user ID from stored user data
        return window.currentUser?.id || null;
    }

    isInChannel() {
        return this.currentChannel !== null;
    }

    getCurrentChannel() {
        return this.currentChannel;
    }
}

// Create global instance
window.voiceChannelManager = new VoiceChannelManager();

// Export for module systems
if (typeof module !== 'undefined' && module.exports) {
    module.exports = VoiceChannelManager;
}

})();
