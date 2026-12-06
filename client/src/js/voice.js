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
        this.peerConnections = new Map();
        this.videoTransceivers = new Map();
        this.remoteStreams = new Map();
        this.localStream = null;
        this.screenStream = null;
        this.screenOverlay = null;
        this.screenVideo = null;
        this.screenTitle = null;
        this.isMuted = false;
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
        this.channelInfo = null;
        this.currentConversationId = null;
        this.voiceStats = new Map();
        this.speakingUsers = new Set();
        this.remoteSpeakingWatchers = new Map();
        this.speakingAudioContext = null;
        this.statsTimer = null;
        this.vadTimer = null;
        this.audioContext = null;
        this.denoiseContext = null;
        this.denoiseNode = null;
        this.rawAudioTrack = null;
        this.processedAudioTrack = null;
        this.vadActive = true;
        this.pttActive = false;
        this.lobbyEnabled = false;
        this.waitingUsers = new Map();

        // WebRTC config with TURN servers for NAT traversal
        this.rtcConfig = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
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
                }
            ],
            iceTransportPolicy: 'all'
        };

        this.setupEventListeners();
    }

    setupEventListeners() {
        // Voice channel events
        window.socketManager.on('voice-user-joined', (data) => this.handleUserJoined(data));
        window.socketManager.on('voice-user-left', (data) => this.handleUserLeft(data));
        window.socketManager.on('voice-user-updated', (data) => this.handleUserUpdated(data));
        window.socketManager.on('voice-participants', (data) => this.handleParticipantsList(data));
        window.socketManager.on('voice-offer', (data) => this.handleOffer(data));
        window.socketManager.on('voice-answer', (data) => this.handleAnswer(data));
        window.socketManager.on('voice-ice-candidate', (data) => this.handleIceCandidate(data));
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

    // The server drops us from the room when the socket dies; join again and let
    // the members re-offer, with fresh peer connections.
    rejoinAfterReconnect() {
        this.peerConnections.forEach((pc) => {
            try { pc.close(); } catch (_) {}
        });
        this.peerConnections.clear();
        this.videoTransceivers.clear();
        this.remoteStreams.clear();
        Array.from(this.remoteSpeakingWatchers.keys()).forEach((userId) => this.stopRemoteSpeaking(userId));
        document.querySelectorAll('[id^="voice-audio-"]').forEach((el) => el.remove());
        this.participants.clear();
        this.pendingJoin = true;
        window.socketManager.joinVoiceChannel(this.currentChannel, this.currentConversationId);
        if (this.isMuted) window.socketManager.toggleVoiceMute(true);
        if (this.isDeafened) window.socketManager.toggleVoiceDeafen(true);
        if (this.isVideoOn) window.socketManager.toggleVoiceVideo(true);
        if (this.isStreaming) window.socketManager.toggleVoiceStream(true);
        this.notifyState();
    }

    async loadVoiceSettings() {
        try {
            const store = window.electronAPI?.store;
            if (!store) return;
            this.voiceSettings = {
                pushToTalk: await store.get('voicePushToTalk') ?? this.voiceSettings.pushToTalk,
                activationThreshold: await store.get('voiceActivationThreshold') ?? this.voiceSettings.activationThreshold,
                bitrate: await store.get('voiceBitrate') ?? this.voiceSettings.bitrate,
                echoCancellation: await store.get('voiceEchoCancellation') ?? this.voiceSettings.echoCancellation,
                noiseSuppression: await store.get('voiceNoiseSuppression') ?? this.voiceSettings.noiseSuppression,
                autoGain: await store.get('voiceAutoGain') ?? this.voiceSettings.autoGain
            };
        } catch (error) {
            console.warn('Voice settings load failed:', error);
        }
    }

    buildAudioConstraints() {
        const echoCancellation = !!this.voiceSettings.echoCancellation;
        const noiseSuppression = !!this.voiceSettings.noiseSuppression;
        const autoGainControl = !!this.voiceSettings.autoGain;
        return {
            echoCancellation,
            noiseSuppression,
            autoGainControl,
            channelCount: 1,
            advanced: [
                {
                    googEchoCancellation: echoCancellation,
                    googNoiseSuppression: noiseSuppression,
                    googAutoGainControl: autoGainControl,
                    googHighpassFilter: true,
                    googTypingNoiseDetection: noiseSuppression
                }
            ]
        };
    }

    async applyAudioConstraints() {
        try {
            const track = this.rawAudioTrack || this.localStream?.getAudioTracks?.()[0];
            if (!track) return;
            await track.applyConstraints(this.buildAudioConstraints());
        } catch (error) {
            console.warn('Audio constraints update failed:', error);
        }
    }

    getDenoiseWorkletUrl() {
        return new URL('../../assets/audio/denoise-worklet.js', window.location.href).toString();
    }

    getDenoiseWasmUrl() {
        return new URL('../../assets/audio/rnnoise.wasm', window.location.href).toString();
    }

    async setupDenoise() {
        if (!this.voiceSettings.noiseSuppression) return;
        if (!this.localStream) return;
        if (!window.AudioWorkletNode) return;
        if (this.denoiseNode) return;

        const audioTrack = this.localStream.getAudioTracks()[0];
        if (!audioTrack) return;

        try {
            this.rawAudioTrack = audioTrack;

            this.denoiseContext = new (window.AudioContext || window.webkitAudioContext)();
            await this.denoiseContext.audioWorklet.addModule(this.getDenoiseWorkletUrl());

            this.denoiseNode = new AudioWorkletNode(this.denoiseContext, 'rnnoise-processor', {
                processorOptions: { wasmUrl: this.getDenoiseWasmUrl() }
            });

            const source = this.denoiseContext.createMediaStreamSource(new MediaStream([audioTrack]));
            const destination = this.denoiseContext.createMediaStreamDestination();
            source.connect(this.denoiseNode).connect(destination);

            const processedTrack = destination.stream.getAudioTracks()[0];
            if (!processedTrack) return;

            this.processedAudioTrack = processedTrack;
            this.localStream.removeTrack(audioTrack);
            this.localStream.addTrack(processedTrack);

            this.peerConnections.forEach((pc) => {
                const sender = pc.getSenders().find(s => s.track && s.track.kind === 'audio');
                if (sender) {
                    sender.replaceTrack(processedTrack).catch(() => {});
                }
            });
        } catch (error) {
            console.warn('Denoise setup failed:', error);
        }
    }

    teardownDenoise() {
        if (this.denoiseNode) {
            try {
                this.denoiseNode.disconnect();
            } catch (e) {}
        }
        this.denoiseNode = null;

        if (this.denoiseContext) {
            this.denoiseContext.close().catch(() => {});
            this.denoiseContext = null;
        }

        if (this.rawAudioTrack && this.localStream) {
            if (this.processedAudioTrack) {
                this.localStream.removeTrack(this.processedAudioTrack);
            }
            if (!this.localStream.getAudioTracks().includes(this.rawAudioTrack)) {
                this.localStream.addTrack(this.rawAudioTrack);
            }
        }

        this.processedAudioTrack = null;
        this.rawAudioTrack = null;
    }

    async joinChannel(conversationId, channelId = null) {
        console.log('🎤 Joining voice channel:', conversationId, channelId);
        if (this.currentChannel && this.currentChannel !== channelId) {
            this.leaveChannel();
        } else if (this.currentChannel && this.currentChannel === channelId) {
            return;
        }
        
        try {
            await this.loadVoiceSettings();

            // Get microphone access
            this.localStream = await navigator.mediaDevices.getUserMedia({
                audio: this.buildAudioConstraints(),
                video: false
            });

            await this.setupDenoise();
            
            this.currentChannel = channelId;
            this.currentConversationId = conversationId;
            this.pendingJoin = true;
            window.socketManager.joinVoiceChannel(channelId, conversationId);
            
            // Update UI
            this.showVoicePanel();

            this.setupPushToTalk();
            this.setupVoiceActivation();
            this.startStatsLoop();
            
            console.log('🎤 Successfully joined voice channel');
        } catch (error) {
            console.error('🔴 Error joining voice channel:', error);
            this.showError('Mikrofon erişimi sağlanamadı');
        }
    }

    leaveChannel() {
        this.teardownDenoise();
        console.log('🎤 Leaving voice channel');
        
        // Stop local stream
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => track.stop());
            this.localStream = null;
        }

        if (this.screenStream) {
            this.screenStream.getTracks().forEach(track => track.stop());
            this.screenStream = null;
        }
        
        // Close all peer connections
        this.peerConnections.forEach((pc, odId) => {
            pc.close();
        });
        this.peerConnections.clear();
        this.videoTransceivers.clear();
        this.remoteStreams.clear();
        this.participants.clear();
        Array.from(this.remoteSpeakingWatchers.keys()).forEach((userId) => this.stopRemoteSpeaking(userId));
        this.speakingUsers.clear();
        if (this.speakingAudioContext) {
            this.speakingAudioContext.close().catch(() => {});
            this.speakingAudioContext = null;
        }
        
        // Notify server
        window.socketManager.leaveVoiceChannel();
        
        this.currentChannel = null;
        this.currentConversationId = null;
        this.isMuted = false;
        this.isDeafened = false;
        this.isVideoOn = false;
        this.isStreaming = false;
        this.channelInfo = null;
        this.lobbyEnabled = false;
        this.waitingUsers.clear();
        this.stopStatsLoop();
        this.stopVoiceActivation();
        this.teardownPushToTalk();
        
        // Update UI
        this.hideVoicePanel();
        this.notifyState();
    }

    toggleMute() {
        this.isMuted = !this.isMuted;
        this.mutedByDeafen = false;
        this.applyLocalMuteState();
        
        window.socketManager.toggleVoiceMute(this.isMuted);
        this.updateVoiceControls();
        
        console.log('🎤 Mute toggled:', this.isMuted);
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
        
        // Mute/unmute remote audio
        this.peerConnections.forEach((pc) => {
            const receivers = pc.getReceivers();
            receivers.forEach(receiver => {
                if (receiver.track && receiver.track.kind === 'audio') {
                    receiver.track.enabled = !this.isDeafened;
                }
            });
        });
        
        window.socketManager.toggleVoiceDeafen(this.isDeafened);
        window.socketManager.toggleVoiceMute(this.isMuted);
        this.updateVoiceControls();
        
        console.log('🎤 Deafen toggled:', this.isDeafened);
    }

    setupPushToTalk() {
        if (!this.voiceSettings.pushToTalk) return;
        this.isMuted = true;
        this.applyLocalMuteState();
        window.socketManager.toggleVoiceMute(true);

        this.handlePttKeyDown = (e) => {
            if (!this.currentChannel) return;
            if (e.repeat) return;
            if (e.key?.toLowerCase() !== 'v') return;
            if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
            this.pttActive = true;
            this.isMuted = false;
            this.applyLocalMuteState();
            window.socketManager.toggleVoiceMute(false);
        };

        this.handlePttKeyUp = (e) => {
            if (!this.currentChannel) return;
            if (e.key?.toLowerCase() !== 'v') return;
            this.pttActive = false;
            this.isMuted = true;
            this.applyLocalMuteState();
            window.socketManager.toggleVoiceMute(true);
        };

        document.addEventListener('keydown', this.handlePttKeyDown);
        document.addEventListener('keyup', this.handlePttKeyUp);
    }

    teardownPushToTalk() {
        if (this.handlePttKeyDown) {
            document.removeEventListener('keydown', this.handlePttKeyDown);
            this.handlePttKeyDown = null;
        }
        if (this.handlePttKeyUp) {
            document.removeEventListener('keyup', this.handlePttKeyUp);
            this.handlePttKeyUp = null;
        }
        this.pttActive = false;
    }

    setupVoiceActivation() {
        if (this.voiceSettings.pushToTalk) return;
        if (!this.localStream) return;

        const threshold = parseInt(this.voiceSettings.activationThreshold, 10);
        if (!Number.isFinite(threshold) || threshold <= 0) {
            this.vadActive = true;
            return;
        }

        try {
            // Analyse a clone of the raw microphone. The sending track gets disabled
            // while quiet; measuring that track would hear silence forever and
            // never open the mic again.
            const micTrack = this.rawAudioTrack || this.localStream.getAudioTracks()[0];
            if (!micTrack) return;
            this.vadTrack = micTrack.clone();
            this.vadTrack.enabled = true;
            this.audioContext = new (window.AudioContext || window.webkitAudioContext)();
            this.audioContext.resume?.().catch(() => {});
            const source = this.audioContext.createMediaStreamSource(new MediaStream([this.vadTrack]));
            const analyser = this.audioContext.createAnalyser();
            analyser.fftSize = 512;
            source.connect(analyser);
            const data = new Uint8Array(analyser.fftSize);
            // Settings slider is 0-100; speech RMS is roughly 2-20 on this scale.
            const level = threshold / 10;
            const HANG_MS = 600;
            let lastVoiceAt = 0;

            this.vadTimer = setInterval(() => {
                analyser.getByteTimeDomainData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) {
                    const v = (data[i] - 128) / 128;
                    sum += v * v;
                }
                const rms = Math.sqrt(sum / data.length) * 100;
                const now = Date.now();
                if (rms >= level) lastVoiceAt = now;
                const isActive = now - lastVoiceAt < HANG_MS;
                if (isActive === this.vadActive) return;
                this.vadActive = isActive;
                this.setSpeakingState(this.getCurrentUserId(), isActive && !this.isMuted);
                this.applyLocalMuteState();
            }, 100);
        } catch (error) {
            console.warn('Voice activation setup failed:', error);
        }
    }

    stopVoiceActivation() {
        if (this.vadTimer) {
            clearInterval(this.vadTimer);
            this.vadTimer = null;
        }
        if (this.vadTrack) {
            this.vadTrack.stop();
            this.vadTrack = null;
        }
        if (this.audioContext) {
            this.audioContext.close().catch(() => {});
            this.audioContext = null;
        }
        this.vadActive = true;
        this.setSpeakingState(this.getCurrentUserId(), false);
    }

    applyLocalMuteState() {
        if (!this.localStream) return;
        const shouldEnable = !this.isMuted && this.vadActive;
        this.localStream.getAudioTracks().forEach(track => {
            track.enabled = shouldEnable;
        });
        if (this.isMuted) {
            this.setSpeakingState(this.getCurrentUserId(), false);
        }
        this.updateVoiceControls();
    }

    ensureSpeakingAudioContext() {
        if (!this.speakingAudioContext || this.speakingAudioContext.state === 'closed') {
            this.speakingAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        }
        if (this.speakingAudioContext.state === 'suspended') {
            this.speakingAudioContext.resume().catch(() => {});
        }
        return this.speakingAudioContext;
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

    watchRemoteSpeaking(userId, stream) {
        if (!userId || !stream?.getAudioTracks?.().length) return;
        this.stopRemoteSpeaking(userId);

        try {
            const context = this.ensureSpeakingAudioContext();
            const source = context.createMediaStreamSource(stream);
            const analyser = context.createAnalyser();
            const playbackGain = context.createGain();
            const playbackMerger = context.createChannelMerger(2);
            analyser.fftSize = 512;
            source.connect(analyser);
            playbackGain.channelCount = 1;
            playbackGain.channelCountMode = 'explicit';
            source.connect(playbackGain);
            playbackGain.connect(playbackMerger, 0, 0);
            playbackGain.connect(playbackMerger, 0, 1);
            playbackMerger.connect(context.destination);

            const data = new Uint8Array(analyser.fftSize);
            const interval = setInterval(() => {
                analyser.getByteTimeDomainData(data);
                let sum = 0;
                for (let i = 0; i < data.length; i++) {
                    const v = (data[i] - 128) / 128;
                    sum += v * v;
                }
                const rms = Math.sqrt(sum / data.length) * 100;
                this.setSpeakingState(userId, rms >= 3);
            }, 140);

            this.remoteSpeakingWatchers.set(String(userId), {
                interval,
                source,
                analyser,
                playbackGain,
                playbackMerger
            });
        } catch (error) {
            console.warn('Remote speaking watcher failed:', error);
        }
    }

    stopRemoteSpeaking(userId) {
        const id = String(userId);
        const watcher = this.remoteSpeakingWatchers.get(id);
        if (!watcher) return;

        clearInterval(watcher.interval);
        try {
            watcher.source.disconnect();
        } catch (e) {}
        try {
            watcher.analyser?.disconnect();
            watcher.playbackGain?.disconnect();
            watcher.playbackMerger?.disconnect();
        } catch (e) {}
        this.remoteSpeakingWatchers.delete(id);
        this.setSpeakingState(id, false);
    }

    async toggleVideo() {
        this.isVideoOn = !this.isVideoOn;
        
        try {
            if (this.isVideoOn) {
                // Add video track
                const videoStream = await navigator.mediaDevices.getUserMedia({
                    video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
                });
                const videoTrack = videoStream.getVideoTracks()[0];

                if (!this.screenStream) {
                    this.peerConnections.forEach((pc, id) => {
                        let transceiver = this.videoTransceivers.get(id);
                        if (!transceiver) {
                            transceiver = pc.getTransceivers().find(t => t.mid !== null && t.receiver?.track?.kind === 'video') || null;
                            if (transceiver) this.videoTransceivers.set(id, transceiver);
                        }
                        if (transceiver?.sender) {
                            transceiver.sender.replaceTrack(videoTrack).catch(() => {});
                        }
                    });
                }

                this.localStream.addTrack(videoTrack);
            } else {
                // Remove video track
                const videoTracks = this.localStream.getVideoTracks();
                videoTracks.forEach(track => {
                    track.stop();
                    this.localStream.removeTrack(track);
                });

                if (!this.screenStream) {
                    this.peerConnections.forEach((pc, id) => {
                        const transceiver = this.videoTransceivers.get(id);
                        if (transceiver?.sender) {
                            transceiver.sender.replaceTrack(null).catch(() => {});
                        }
                    });
                }
            }
            
            window.socketManager.toggleVoiceVideo(this.isVideoOn);
            this.updateVoiceControls();
            
            console.log('📹 Video toggled:', this.isVideoOn);
        } catch (error) {
            console.error('🔴 Error toggling video:', error);
            this.isVideoOn = false;
        }
    }

    // WebRTC Signaling
    async handleUserJoined(data) {
        console.log('🎤 User joined voice channel:', data);
        
        const user = data.user || data;
        const userId = data.userId || user?.id;
        if (userId) {
            this.participants.set(userId, {
                id: userId,
                username: user.username,
                displayName: user.displayName || user.display_name,
                avatar: getAvatarUrl(user.avatarUrl || user.avatar_url),
                isMuted: user.isMuted,
                isDeafened: user.isDeafened,
                isVideoOn: user.isVideoOn,
                isStreaming: user.isStreaming
            });
        }
        
        // Create peer connection for new user
        if (this.localStream && userId !== this.getCurrentUserId()) {
            await this.createPeerConnection(userId, true);
        }
        
        this.updateParticipantsUI();
    }

    handleUserLeft(data) {
        console.log('🎤 User left voice channel:', data);
        
        const { userId } = data;
        this.participants.delete(userId);
        document.getElementById(`voice-audio-${userId}`)?.remove();
        this.videoTransceivers.delete(userId);
        this.remoteStreams.delete(userId);
        this.stopRemoteSpeaking(userId);
        
        // Close peer connection
        const pc = this.peerConnections.get(userId);
        if (pc) {
            pc.close();
            this.peerConnections.delete(userId);
        }
        
        this.updateParticipantsUI();
        this.updateScreenShareView();
    }

    handleUserUpdated(data) {
        console.log('🎤 User state updated:', data);
        
        const { userId, isMuted, isDeafened, isVideoOn, isStreaming } = data;
        const participant = this.participants.get(userId);
        if (participant) {
            if (isMuted !== undefined) participant.isMuted = isMuted;
            if (isDeafened !== undefined) participant.isDeafened = isDeafened;
            if (isVideoOn !== undefined) participant.isVideoOn = isVideoOn;
            if (isStreaming !== undefined) participant.isStreaming = isStreaming;
        }
        
        this.updateParticipantsUI();
        if (isStreaming !== undefined) {
            this.updateScreenShareView();
        }
    }

    handleParticipantsList(data) {
        console.log('🎤 Received participants list:', data);
        
        const { participants } = data;
        this.participants.clear();
        
        participants.forEach(p => {
            const userId = p.userId || p.id;
            if (!userId) return;
            this.participants.set(userId, {
                id: userId,
                username: p.username,
                displayName: p.displayName || p.display_name,
                avatar: getAvatarUrl(p.avatarUrl || p.avatar_url),
                isMuted: p.isMuted,
                isDeafened: p.isDeafened,
                isVideoOn: p.isVideoOn,
                isStreaming: p.isStreaming
            });
            
            // Create peer connections for existing users
            if (this.localStream && userId !== this.getCurrentUserId()) {
                this.createPeerConnection(userId, false);
            }
        });
        
        this.updateParticipantsUI();
        this.updateScreenShareView();
    }

    async createPeerConnection(userId, isInitiator) {
        console.log('🔗 Creating peer connection for user:', userId, 'isInitiator:', isInitiator);
        
        const pc = new RTCPeerConnection(this.rtcConfig);
        this.peerConnections.set(userId, pc);
        
        // Add local tracks
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => {
                pc.addTrack(track, this.localStream);
            });
        }

        // Only the offerer adds a video m-line. One added on the answering side is
        // never matched to the remote offer, so camera/screen would not be sent.
        let videoTransceiver = pc.getTransceivers().find(t => t.sender.track?.kind === 'video') || null;
        if (!videoTransceiver && isInitiator) {
            videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        }
        if (videoTransceiver) {
            this.videoTransceivers.set(userId, videoTransceiver);
            const outgoing = this.screenStream?.getVideoTracks?.()[0] || null;
            if (outgoing) videoTransceiver.sender.replaceTrack(outgoing).catch(() => {});
        }

        if (!this.currentBitrate) {
            this.currentBitrate = Math.min(
                parseInt(this.voiceSettings.bitrate, 10) || 64000,
                parseInt(this.channelInfo?.bitrate, 10) || 64000
            );
        }
        this.applySenderBitrate(this.currentBitrate);
        
        // Handle ICE candidates
        pc.onicecandidate = (event) => {
            if (event.candidate) {
                window.socketManager.sendVoiceIceCandidate(userId, event.candidate);
            }
        };
        
        // Handle remote tracks
        pc.ontrack = (event) => {
            console.log('🎵 Received remote track from user:', userId);
            this.handleRemoteTrack(userId, event.streams?.[0], event.track);
        };
        
        // Connection state change
        pc.onconnectionstatechange = () => {
            console.log('🔗 Connection state for', userId, ':', pc.connectionState);
        };
        
        // If initiator, create and send offer
        if (isInitiator) {
            try {
                const offer = await pc.createOffer();
                await pc.setLocalDescription(offer);
                window.socketManager.sendVoiceOffer(userId, offer);
            } catch (error) {
                console.error('🔴 Error creating offer:', error);
            }
        }
        
        return pc;
    }

    async handleOffer(data) {
        const { fromUserId, offer } = data;
        console.log('🔗 Received offer from:', fromUserId);
        
        let pc = this.peerConnections.get(fromUserId);
        if (!pc) {
            pc = await this.createPeerConnection(fromUserId, false);
        }
        
        try {
            await pc.setRemoteDescription(new RTCSessionDescription(offer));
            // Bind our outgoing video to the offer's video line and open it for sending.
            const video = pc.getTransceivers().find(t => t.mid !== null && !t.stopped && t.receiver?.track?.kind === 'video');
            if (video) {
                if (video.direction !== 'sendrecv') video.direction = 'sendrecv';
                this.videoTransceivers.set(fromUserId, video);
                const outgoing = this.screenStream?.getVideoTracks?.()[0]
                    || (this.isVideoOn ? this.localStream?.getVideoTracks?.()[0] : null)
                    || null;
                if (outgoing && video.sender.track !== outgoing) {
                    await video.sender.replaceTrack(outgoing).catch(() => {});
                }
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            window.socketManager.sendVoiceAnswer(fromUserId, answer);
        } catch (error) {
            console.error('🔴 Error handling offer:', error);
        }
    }

    async handleAnswer(data) {
        const { fromUserId, answer } = data;
        console.log('🔗 Received answer from:', fromUserId);
        
        const pc = this.peerConnections.get(fromUserId);
        if (pc) {
            try {
                await pc.setRemoteDescription(new RTCSessionDescription(answer));
            } catch (error) {
                console.error('🔴 Error handling answer:', error);
            }
        }
    }

    async handleIceCandidate(data) {
        const { fromUserId, candidate } = data;
        
        const pc = this.peerConnections.get(fromUserId);
        if (pc && candidate) {
            try {
                await pc.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (error) {
                console.error('🔴 Error adding ICE candidate:', error);
            }
        }
    }

    handleRemoteTrack(userId, stream, track) {
        let targetStream = stream;
        if (!targetStream) {
            targetStream = this.remoteStreams.get(userId);
            if (!targetStream) {
                targetStream = new MediaStream();
                this.remoteStreams.set(userId, targetStream);
            }
            if (track && !targetStream.getTracks().some(t => t.id === track.id)) {
                targetStream.addTrack(track);
            }
        } else {
            this.remoteStreams.set(userId, targetStream);
        }

        const audioTrack = track?.kind === 'audio'
            ? track
            : targetStream?.getAudioTracks?.()[0];

        if (audioTrack) {
            if (this.isDeafened) audioTrack.enabled = false;
            let audioElement = document.getElementById(`voice-audio-${userId}`);
            if (!audioElement) {
                audioElement = document.createElement('audio');
                audioElement.id = `voice-audio-${userId}`;
                audioElement.autoplay = true;
                audioElement.muted = true;
                document.body.appendChild(audioElement);
            }

            const audioStream = new MediaStream([audioTrack]);
            audioElement.srcObject = audioStream;
            audioElement.volume = 0;
            this.watchRemoteSpeaking(userId, audioStream);
        }

        const videoTrack = track?.kind === 'video'
            ? track
            : targetStream?.getVideoTracks?.()[0];

        if (videoTrack) {
            videoTrack.onunmute = () => this.notifyState();
            videoTrack.onmute = () => this.notifyState();
            this.updateScreenShareView();
        }
        this.notifyState();
    }

    startStatsLoop() {
        if (this.statsTimer) return;
        this.statsTimer = setInterval(() => this.collectStats(), 2000);
    }

    stopStatsLoop() {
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

        for (const [userId, pc] of this.peerConnections.entries()) {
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
                        packetLoss = report.packetsLost || 0;
                        received = report.packetsReceived || 0;
                    }
                    if (report.type === 'outbound-rtp' && report.kind === 'audio') {
                        bytesNow = report.bytesSent || 0;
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
        this.currentChannel = data.channelId || this.currentChannel;
        this.channelInfo = data.channel || this.channelInfo;
        this.lobbyEnabled = !!this.channelInfo?.lobbyEnabled;
        const participants = data.participants || [];
        this.participants.clear();
        participants.forEach(p => {
            this.participants.set(p.id, {
                id: p.id,
                username: p.username,
                displayName: p.displayName,
                avatar: getAvatarUrl(p.avatarUrl),
                isMuted: p.isMuted,
                isDeafened: p.isDeafened,
                isVideoOn: p.isVideoOn,
                isStreaming: p.isStreaming
            });
        });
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
        if (!this.localStream) return;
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
        if (!this.currentChannel) return;
        if (!this.localStream) return;

        try {
            const displayStream = await this.getDisplayStream();
            if (!displayStream) return;

            const screenTrack = displayStream.getVideoTracks?.()[0];
            if (!screenTrack) return;

            this.screenStream = displayStream;
            this.isStreaming = true;

            screenTrack.onended = () => {
                this.stopScreenShare();
            };

            this.peerConnections.forEach((pc, id) => {
                let transceiver = this.videoTransceivers.get(id);
                if (!transceiver) {
                    transceiver = pc.getTransceivers().find(t => t.mid !== null && t.receiver?.track?.kind === 'video') || null;
                    if (transceiver) this.videoTransceivers.set(id, transceiver);
                }
                if (transceiver?.sender) {
                    transceiver.sender.replaceTrack(screenTrack).catch(() => {});
                }
            });

            window.socketManager.toggleVoiceStream(true);
            this.updateVoiceControls();
            this.updateScreenShareView();
        } catch (error) {
            console.error('Screen share start failed:', error);
            this.isStreaming = false;
        }
    }

    stopScreenShare() {
        if (!this.screenStream) return;

        this.screenStream.getTracks().forEach(track => track.stop());
        this.screenStream = null;
        this.isStreaming = false;

        const cameraTrack = this.localStream?.getVideoTracks?.()[0] || null;

        this.peerConnections.forEach((pc, id) => {
            const transceiver = this.videoTransceivers.get(id);
            if (transceiver?.sender) {
                transceiver.sender.replaceTrack(this.isVideoOn ? cameraTrack : null).catch(() => {});
            }
        });

        window.socketManager.toggleVoiceStream(false);
        this.updateVoiceControls();
        this.updateScreenShareView();
    }

    async getDisplayStream() {
        if (navigator.mediaDevices?.getDisplayMedia) {
            try {
                return await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
            } catch (error) {
                console.warn('getDisplayMedia failed:', error);
            }
        }

        if (!window.electronAPI?.getDesktopSources) return null;

        const sourceId = await this.pickDesktopSource();
        if (!sourceId) return null;

        return navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
                mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: sourceId
                }
            }
        });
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
                        <button class="voice-screen-picker-cancel">İptal</button>
                    </div>
                `;

                const cleanup = (value) => {
                    modal.remove();
                    resolve(value || null);
                };

                modal.querySelectorAll('.voice-screen-picker-item').forEach(btn => {
                    btn.addEventListener('click', () => cleanup(btn.dataset.sourceId));
                });
                modal.querySelector('.voice-screen-picker-cancel')?.addEventListener('click', () => cleanup(null));
                modal.addEventListener('click', (e) => {
                    if (e.target === modal) cleanup(null);
                });

                document.body.appendChild(modal);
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

        const remoteStream = this.remoteStreams.get(remoteStreamerId);
        const hasVideo = remoteStream?.getVideoTracks?.().length > 0;
        if (!remoteStream || !hasVideo) {
            this.screenOverlay?.classList.add('hidden');
            if (this.screenVideo) this.screenVideo.srcObject = null;
            return;
        }

        const participant = this.participants.get(remoteStreamerId);
        if (this.screenVideo) {
            this.screenVideo.srcObject = remoteStream;
            this.screenVideo.play().catch(() => {});
        }
        if (this.screenTitle) {
            this.screenTitle.textContent = `${participant?.displayName || participant?.username || 'Katılımcı'} • Ekran Paylaşımı`;
        }
        this.screenOverlay?.classList.remove('hidden');
    }

    applySenderBitrate(targetBitrate) {
        this.peerConnections.forEach((pc) => {
            const sender = pc.getSenders().find(s => s.track && s.track.kind === 'audio');
            if (!sender) return;
            const params = sender.getParameters();
            if (!params.encodings) params.encodings = [{}];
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
        
        // Remove all audio elements
        document.querySelectorAll('[id^="voice-audio-"]').forEach(el => el.remove());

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
