// Socket.js - Socket.IO Client Connection

const SOCKET_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com'
    : window.location.origin;
const AUTH_API_URL = `${SOCKET_URL}/api`;

class SocketManager {
    constructor() {
        this.socket = null;
        this.connected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.listeners = new Map();
        this.refreshTimer = null;
        this.refreshInProgress = false;
        this.refreshPromise = null;
        this.lastRefreshFailure = null;
        this.authErrorEmitted = false;
        this.socketAuthToken = null;
    }

    async fetchSocketToken(accessToken) {
        try {
            const response = await fetch(`${AUTH_API_URL}/auth/socket-token`, {
                headers: { 'Authorization': `Bearer ${accessToken}` }
            });
            const data = await response.json();
            if (data.success && data.token) {
                this.socketAuthToken = data.token;
                return data.token;
            }
        } catch (error) {
            console.warn('Socket token fetch failed:', error.message);
        }
        return accessToken;
    }

    async connect() {
        console.log('🔵 SocketManager.connect() called');
        
        // If already connected and socket is valid, return existing socket
        if (this.socket && this.socket.connected && this.connected) {
            console.log('🔵 Socket already connected, reusing existing connection');
            return this.socket;
        }

        // Disconnect existing socket if any
        if (this.socket) {
            console.log('🔵 Disconnecting existing socket');
            this.socket.disconnect();
            this.socket = null;
            this.connected = false;
        }

        let token = await window.electronAPI.store.get('token');
        if (!token) {
            console.error('🔴 No token found for socket connection');
            return null;
        }

        // Check if access token is expired, try refresh first
        const payload = this.decodeToken(token);
        if (payload && payload.exp && payload.exp * 1000 < Date.now()) {
            console.log('🟡 Access token expired, attempting refresh before connect...');
            const newToken = await this.refreshToken();
            if (newToken) {
                token = newToken;
                console.log('🟢 Token refreshed successfully before socket connect');
            } else {
                if (this.lastRefreshFailure?.definitive) {
                    console.error('🔴 Token refresh was rejected, redirecting to login');
                    this.emitDefinitiveAuthError(this.lastRefreshFailure.reason || 'Token expired and refresh failed');
                } else {
                    console.warn('🟡 Token refresh is temporarily unavailable; keeping the local session');
                    this.emit('connection-status', { connected: false, reason: 'temporary-auth-refresh-failure' });
                }
                return null;
            }
        }

        const authToken = await this.fetchSocketToken(token);
        // If fetchSocketToken returned the same expired token, don't proceed
        if (authToken === token && this.socketAuthToken === null) {
            console.warn('🟡 Socket token fetch failed, trying with access token directly');
        }
        console.log('🔵 Token found, connecting to:', SOCKET_URL);
        this.scheduleTokenRefresh(token);

        return new Promise((resolve, reject) => {
            // Timeout for connection - increased to 30 seconds
            const connectionTimeout = setTimeout(() => {
                console.error('🔴 Socket connection timeout');
                // Don't reject, just resolve with null and let app continue
                this.connected = false;
                resolve(null);
            }, 30000); // 30 seconds timeout
            
            this.socket = io(SOCKET_URL, {
                auth: { token: authToken },
                transports: ['polling', 'websocket'], // Try polling first, then websocket
                reconnection: true,
                reconnectionDelay: 1000,
                reconnectionDelayMax: 3000,
                reconnectionAttempts: Infinity, // a long outage must not end the session for good
                timeout: 20000 // Socket.IO connection timeout
            });

            this.socket.on('connect', () => {
                clearTimeout(connectionTimeout);
                console.log('🟢 Socket connected:', this.socket.id);
                this.connected = true;
                this.reconnectAttempts = 0;
                this.emit('connection-status', { connected: true });
                this.restorePreferredStatus();
                resolve(this.socket);
            });

            this.socket.on('disconnect', (reason) => {
                console.log('🟠 Socket disconnected:', reason);
                this.connected = false;
                this.emit('connection-status', { connected: false, reason });
            });

            this.socket.on('connect_error', (error) => {
                console.error('🔴 Socket connection error:', error.message);
                this.reconnectAttempts++;

                if (this.shouldRefreshToken(error.message)) {
                    this.handleAuthError(error.message);
                }

                if (this.reconnectAttempts >= this.maxReconnectAttempts) {
                    clearTimeout(connectionTimeout);
                    reject(error);
                }
            });

            this.socket.on('error', (error) => {
                console.error('🔴 Socket error:', error);
                this.emit('socket-error', error);
            });

            // Setup default event handlers
            this.setupEventHandlers();
        });
    }

    setupEventHandlers() {
        console.log('🔵 Setting up socket event handlers');
        
        // Message events
        this.socket.on('message:new', (data) => {
            console.log('🔴 SOCKET message:new received:', data);
            this.emit('new-message', data);
        });

        this.socket.on('message:sent', (data) => {
            console.log('🔵 SOCKET message:sent received:', data);
            this.emit('message-sent', data);
        });

        this.socket.on('message:updated', (data) => {
            this.emit('message-updated', data);
        });

        this.socket.on('message:deleted', (data) => {
            this.emit('message-deleted', data);
        });

        // Gizli (tek görüntülemelik) mesaj olayları
        this.socket.on('secret:receive', (data) => {
            this.emit('secret-receive', data);
        });

        this.socket.on('secret:sent', (data) => {
            this.emit('secret-sent', data);
        });

        this.socket.on('secret:viewed', (data) => {
            this.emit('secret-viewed', data);
        });

        this.socket.on('secret:error', (data) => {
            this.emit('secret-error', data);
        });

        this.socket.on('message:read', (data) => {
            this.emit('message-read', data);
        });

        // Çoklu cihaz: başka bir cihazda okundu işaretlenince bu cihaz da senkronlanır
        this.socket.on('conversation:read-sync', (data) => {
            this.emit('conversation-read-sync', data);
        });

        this.socket.on('message:reaction', (data) => {
            this.emit('reaction-added', data);
        });

        this.socket.on('reaction:removed', (data) => {
            this.emit('reaction-removed', data);
        });

        // Typing events
        this.socket.on('typing:start', (data) => {
            this.emit('user-typing', data);
        });

        this.socket.on('typing:stop', (data) => {
            this.emit('user-stopped-typing', data);
        });

        // Status events
        this.socket.on('user:online', (data) => {
            this.emit('user-online', data);
        });

        this.socket.on('user:offline', (data) => {
            this.emit('user-offline', data);
        });

        this.socket.on('user:status', (data) => {
            this.emit('user-status-changed', data);
        });

        // Status change from backend (for friend status updates)
        this.socket.on('status:changed', (data) => {
            console.log('🔵 status:changed received:', data);
            this.emit('user-status-changed', data);
        });

        // Call events
        this.socket.on('call:incoming', (data) => {
            this.emit('incoming-call', data);
        });

        this.socket.on('call:initiated', (data) => {
            this.emit('call-initiated', data);
        });

        this.socket.on('call:user-joined', (data) => {
            this.emit('call-accepted', data);
            this.emit('participant-joined', data);
        });

        // Call accepted (new handler)
        this.socket.on('call:accepted', (data) => {
            this.emit('call-accepted', data);
        });

        // Group calls that are going on in our groups (group-calls.js)
        this.socket.on('call:group-state', (data) => {
            this.emit('group-call-state', data);
        });

        // Full participant list for multiparty/group calls (sent to joiner)
        this.socket.on('call:participants', (data) => {
            this.emit('call-participants', data);
        });

        // Generic per-user relay. Used to distribute the mesh roster on servers
        // that only announce new participants to the caller.
        this.socket.on('call:signal', (data) => {
            this.emit('call-signal', data);
        });

        this.socket.on('call:declined', (data) => {
            this.emit('call-declined', data);
        });

        this.socket.on('call:ended', (data) => {
            this.emit('call-ended', data);
        });

        this.socket.on('call:user-left', (data) => {
            this.emit('participant-left', data);
        });

        this.socket.on('call:timeout', (data) => {
            this.emit('call-timeout', data);
        });

        this.socket.on('call:ice-candidate', (data) => {
            this.emit('ice-candidate', data);
        });

        this.socket.on('call:offer', (data) => {
            this.emit('offer', data);
        });

        // Legacy servers may still forward answers as call:answer.
        this.socket.on('call:answer', (data) => {
            this.emit('webrtc-answer', data);
        });

        // Current direct-call flow forwards WebRTC answers here.
        this.socket.on('call:webrtc-answer', (data) => {
            this.emit('webrtc-answer', data);
        });

        this.socket.on('call:audio-toggled', (data) => {
            this.emit('audio-toggled', data);
        });

        this.socket.on('call:video-toggled', (data) => {
            this.emit('video-toggled', data);
        });

        this.socket.on('call:screen-share-started', (data) => {
            this.emit('screen-share-started', data);
        });

        this.socket.on('call:screen-share-stopped', (data) => {
            this.emit('screen-share-stopped', data);
        });

        // Group events
        this.socket.on('member-added', (data) => {
            this.emit('member-added', data);
        });

        this.socket.on('member-removed', (data) => {
            this.emit('member-removed', data);
        });

        this.socket.on('group-updated', (data) => {
            this.emit('group-updated', data);
        });

        // New group events for real-time updates
        this.socket.on('group:joined', (data) => {
            console.log('🔵 group:joined event received:', data);
            this.emit('group-joined', data);
        });

        this.socket.on('group:member-added', (data) => {
            console.log('🔵 group:member-added event received:', data);
            this.emit('group-member-added', data);
        });

        // Friend request events
        this.socket.on('friend:request', (data) => {
            console.log('🔵 friend:request event received:', data);
            this.emit('friend-request', data);
        });

        this.socket.on('friend:accepted', (data) => {
            console.log('🔵 friend:accepted event received:', data);
            this.emit('friend-accepted', data);
        });

        // Notification events
        this.socket.on('notification', (data) => {
            this.emit('notification', data);
        });

        // Voice channel events (Discord-style)
        this.socket.on('voice:user-joined', (data) => {
            console.log('🔵 voice:user-joined event received:', data);
            this.emit('voice-user-joined', data);
        });

        this.socket.on('voice:user-left', (data) => {
            console.log('🔵 voice:user-left event received:', data);
            this.emit('voice-user-left', data);
        });

        this.socket.on('voice:user-updated', (data) => {
            console.log('🔵 voice:user-updated event received:', data);
            this.emit('voice-user-updated', data);
        });

        this.socket.on('voice:user-mute-changed', (data) => {
            this.emit('voice-user-updated', { userId: data.userId, isMuted: data.isMuted, serverMuted: data.serverMuted });
        });

        this.socket.on('voice:user-deafen-changed', (data) => {
            this.emit('voice-user-updated', { userId: data.userId, isDeafened: data.isDeafened });
        });

        this.socket.on('voice:user-stream-changed', (data) => {
            this.emit('voice-user-updated', { userId: data.userId, isStreaming: data.isStreaming });
        });

        this.socket.on('voice:user-video-changed', (data) => {
            this.emit('voice-user-updated', { userId: data.userId, isVideoOn: data.isVideoOn });
        });

        this.socket.on('voice:participants', (data) => {
            console.log('🔵 voice:participants event received:', data);
            this.emit('voice-participants', data);
        });

        this.socket.on('voice:offer', (data) => {
            console.log('🔵 voice:offer event received');
            this.emit('voice-offer', data);
        });

        this.socket.on('voice:answer', (data) => {
            console.log('🔵 voice:answer event received');
            this.emit('voice-answer', data);
        });

        this.socket.on('voice:ice-candidate', (data) => {
            console.log('🔵 voice:ice-candidate event received');
            this.emit('voice-ice-candidate', data);
        });

        this.socket.on('voice:error', (data) => {
            console.error('🔴 voice:error:', data);
            this.emit('voice-error', data);
        });

        this.socket.on('voice:joined', (data) => {
            this.emit('voice-joined', data);
        });

        this.socket.on('voice:lobby-request', (data) => {
            this.emit('voice-lobby-request', data);
        });

        this.socket.on('voice:lobby-approved', (data) => {
            this.emit('voice-lobby-approved', data);
        });

        this.socket.on('voice:lobby-denied', (data) => {
            this.emit('voice-lobby-denied', data);
        });

        this.socket.on('voice:lobby-wait', (data) => {
            this.emit('voice-lobby-wait', data);
        });

        this.socket.on('voice:lobby-updated', (data) => {
            this.emit('voice-lobby-updated', data);
        });
    }

    decodeToken(token) {
        try {
            const payload = token.split('.')[1];
            if (!payload) return null;
            const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
            const json = decodeURIComponent(atob(base64).split('').map((c) => {
                return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
            }).join(''));
            return JSON.parse(json);
        } catch (error) {
            return null;
        }
    }

    scheduleTokenRefresh(token) {
        if (this.refreshTimer) {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = null;
        }

        const payload = this.decodeToken(token);
        if (!payload || !payload.exp) return;

        const expiresAt = payload.exp * 1000;
        const refreshAt = expiresAt - 60 * 1000;
        const delay = Math.max(refreshAt - Date.now(), 0);

        this.refreshTimer = setTimeout(async () => {
            const refreshedToken = await this.refreshToken();
            if (!refreshedToken && this.lastRefreshFailure?.definitive) {
                this.emitDefinitiveAuthError(this.lastRefreshFailure.reason || 'Session expired');
            }
        }, delay);
    }

    shouldRefreshToken(message) {
        if (!message) return false;
        const lowered = message.toLowerCase();
        return lowered.includes('invalid token')
            || lowered.includes('session expired')
            || lowered.includes('authentication required')
            || lowered.includes('token');
    }

    async refreshToken() {
        if (this.refreshPromise) return this.refreshPromise;
        this.refreshInProgress = true;
        this.lastRefreshFailure = null;
        this.refreshPromise = (async () => {
            const accessTokenBeforeRefresh = await window.electronAPI.store.get('token');
            const performRefresh = async () => {
                const refreshToken = await window.electronAPI.store.get('refreshToken');
                if (!refreshToken) {
                    this.lastRefreshFailure = { definitive: true, reason: 'Refresh token is missing' };
                    return null;
                }

                const response = await fetch(`${AUTH_API_URL}/auth/refresh-token`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ refreshToken })
                });
                const data = await response.json().catch(() => ({}));
                if (response.ok && data.success && data.data?.token) {
                    await window.electronAPI.store.set('token', data.data.token);
                    if (data.data.refreshToken) {
                        await window.electronAPI.store.set('refreshToken', data.data.refreshToken);
                    }
                    this.authErrorEmitted = false;
                    this.scheduleTokenRefresh(data.data.token);
                    const socketToken = await this.fetchSocketToken(data.data.token);
                    if (this.socket) {
                        this.socket.auth = { token: socketToken };
                    }
                    return data.data.token;
                }

                // Only our own 401 ends the session. A 403 or 429 comes from something
                // in between (proxy, rate limit) and passes.
                const definitive = response.status === 401 && data.success === false;
                this.lastRefreshFailure = {
                    definitive,
                    status: response.status,
                    reason: data.message || `Token refresh failed (${response.status})`
                };
                return null;
            };

            const performCoordinatedRefresh = async () => {
                const latestAccessToken = await window.electronAPI.store.get('token');
                const latestPayload = this.decodeToken(latestAccessToken);
                const anotherContextAlreadyRefreshed = latestAccessToken
                    && latestAccessToken !== accessTokenBeforeRefresh
                    && latestPayload?.exp * 1000 > Date.now() + 30 * 1000;
                if (anotherContextAlreadyRefreshed) {
                    this.lastRefreshFailure = null;
                    this.authErrorEmitted = false;
                    this.scheduleTokenRefresh(latestAccessToken);
                    return latestAccessToken;
                }
                return performRefresh();
            };

            try {
                if (globalThis.navigator?.locks?.request) {
                    return await globalThis.navigator.locks.request(
                        'aethrowire-auth-token-refresh',
                        { mode: 'exclusive' },
                        performCoordinatedRefresh
                    );
                }
                return await performCoordinatedRefresh();
            } catch (error) {
                this.lastRefreshFailure = {
                    definitive: false,
                    reason: error?.message || 'Token refresh request failed'
                };
                console.error('🔴 Token refresh error:', error);
                return null;
            }
        })();

        try {
            return await this.refreshPromise;
        } finally {
            this.refreshPromise = null;
            this.refreshInProgress = false;
        }
    }

    async handleAuthError(reason) {
        const newToken = await this.refreshToken();
        if (newToken && this.socket) {
            this.socket.disconnect();
            this.socket.connect();
        } else if (this.lastRefreshFailure?.definitive) {
            this.emitDefinitiveAuthError(this.lastRefreshFailure.reason || reason);
        } else {
            this.emit('connection-status', { connected: false, reason: 'temporary-auth-refresh-failure' });
        }
    }

    emitDefinitiveAuthError(reason) {
        if (this.authErrorEmitted) return;
        this.authErrorEmitted = true;
        this.emit('auth-error', { reason });
    }

    disconnect() {
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
            this.connected = false;
        }
    }

    // Socket emit methods
    sendMessage(conversationId, content, replyToId = null, messageType = 'text') {
        if (this.socket) {
            this.socket.emit('message:send', {
                conversationId,
                content,
                messageType,
                replyToId
            });
        }
    }

    editMessage(messageId, newContent) {
        if (this.socket) {
            this.socket.emit('message:edit', { messageId, content: newContent });
        }
    }

    deleteMessage(messageId) {
        if (this.socket) {
            this.socket.emit('message:delete', { messageId });
        }
    }

    // Gizli mesaj gönder (DB'ye yazılmaz, sadece anlık iletilir)
    sendSecretMessage(conversationId, text, durationSeconds) {
        if (this.socket) {
            this.socket.emit('secret:send', { conversationId, text, durationSeconds });
        }
    }

    // Gizli mesajı görüntülediğimizi bildir (gönderene "görüldü" için)
    viewSecretMessage(secretId, conversationId) {
        if (this.socket) {
            this.socket.emit('secret:view', { secretId, conversationId });
        }
    }

    markAsRead(conversationId, messageIds) {
        if (this.socket) {
            this.socket.emit('message:read', { conversationId, messageIds });
        }
    }

    addReaction(messageId, emoji) {
        if (this.socket) {
            this.socket.emit('message:react', { messageId, emoji });
        }
    }

    removeReaction(messageId, emoji) {
        if (this.socket) {
            this.socket.emit('message:unreact', { messageId, emoji });
        }
    }

    // "Yazıyor bilgisini göster" in the privacy settings.
    async mayShowTyping() {
        return await window.electronAPI.store.get('showTyping') !== false;
    }

    async startTyping(conversationId) {
        if (this.socket && await this.mayShowTyping()) {
            this.socket.emit('typing:start', conversationId);
        }
    }

    stopTyping(conversationId) {
        if (this.socket) {
            this.socket.emit('typing:stop', conversationId);
        }
    }

    // Re-apply the status the user picked (Rahatsız etmeyin, Uzakta, Görünmez)
    // on every (re)connect, so restarting the app does not reset it to online.
    async restorePreferredStatus() {
        try {
            const saved = await window.electronAPI?.store?.get('preferredStatus');
            const status = ['online', 'away', 'busy', 'offline'].includes(saved) ? saved : 'online';
            this.socket?.emit('status:update', status);
        } catch (error) {
            console.warn('Could not restore status:', error);
        }
    }

    updateStatus(status) {
        if (this.socket) {
            // Backend expects just the status string, not an object
            this.socket.emit('status:update', status);
        }
    }

    joinConversation(conversationId) {
        if (this.socket) {
            this.socket.emit('conversation:join', conversationId);
        }
    }

    leaveConversation(conversationId) {
        if (this.socket) {
            this.socket.emit('conversation:leave', conversationId);
        }
    }

    // Call methods
    initiateCall(targetUserId, callType, conversationId = null) {
        if (this.socket) {
            this.socket.emit('call:initiate', { targetUserId, callType, conversationId });
        }
    }

    // Grup araması için - birden fazla kullanıcıyı aynı anda arar
    initiateGroupCall(targetUserIds, callType, conversationId) {
        if (this.socket) {
            this.socket.emit('call:initiate', { 
                targetUserIds, 
                callType, 
                conversationId,
                isGroupCall: true 
            });
        }
    }

    acceptCall(callId) {
        if (this.socket) {
            this.socket.emit('call:accept', { callId });
        }
    }

    /** Answered with a 'group-calls' event. */
    async requestGroupCalls() {
        const list = await this.ask('call:group-list', {}, 5000);
        if (Array.isArray(list)) this.emit('group-calls', list);
    }

    /** Resolves when the server has it (older servers never confirm, so wait only briefly). */
    declineCall(callId) {
        return this.ask('call:decline', { callId }, 1000);
    }

    /** true/false, or undefined when the server cannot tell. */
    isCallRinging(callId) {
        return this.ask('call:is-ringing', { callId }, 5000);
    }

    ask(event, data, timeoutMs) {
        return new Promise((resolve) => {
            if (!this.socket) {
                resolve(undefined);
                return;
            }
            this.socket.timeout(timeoutMs).emit(event, data, (error, reply) => resolve(error ? undefined : reply));
        });
    }

    endCall(callId) {
        if (this.socket) {
            this.socket.emit('call:end', { callId });
        }
    }

    sendIceCandidate(callId, candidate, targetUserId = null) {
        if (this.socket) {
            this.socket.emit('call:ice-candidate', { callId, candidate, targetUserId });
        }
    }

    sendOffer(callId, offer, targetUserId = null) {
        if (this.socket) {
            this.socket.emit('call:offer', { callId, offer, targetUserId });
        }
    }

    sendAnswer(callId, answer, targetUserId = null) {
        if (this.socket) {
            this.socket.emit('call:webrtc-answer', { callId, answer, targetUserId });
        }
    }

    sendCallSignal(callId, targetUserId, signalData) {
        if (this.socket) {
            this.socket.emit('call:signal', { callId, targetUserId, signalData });
        }
    }

    // Voice Channel methods (Discord-style)
    joinVoiceChannel(channelId, conversationId) {
        if (this.socket) {
            console.log('🔵 Joining voice channel:', channelId);
            this.socket.emit('voice:join', { channelId, conversationId });
        }
    }

    leaveVoiceChannel() {
        if (this.socket) {
            console.log('🔵 Leaving voice channel');
            this.socket.emit('voice:leave');
        }
    }

    toggleVoiceMute(isMuted) {
        if (this.socket) {
            this.socket.emit('voice:toggle-mute', { isMuted });
        }
    }

    toggleVoiceDeafen(isDeafened) {
        if (this.socket) {
            this.socket.emit('voice:toggle-deafen', { isDeafened });
        }
    }

    toggleVoiceVideo(isVideoOn) {
        if (this.socket) {
            this.socket.emit('voice:toggle-video', { isVideoOn });
        }
    }

    toggleVoiceStream(isStreaming) {
        if (this.socket) {
            this.socket.emit('voice:toggle-stream', { isStreaming });
        }
    }

    sendVoiceOffer(targetUserId, offer) {
        if (this.socket) {
            this.socket.emit('voice:offer', { targetUserId, offer });
        }
    }

    sendVoiceAnswer(targetUserId, answer) {
        if (this.socket) {
            this.socket.emit('voice:answer', { targetUserId, answer });
        }
    }

    sendVoiceIceCandidate(targetUserId, candidate) {
        if (this.socket) {
            this.socket.emit('voice:ice-candidate', { targetUserId, candidate });
        }
    }

    getVoiceParticipants(channelId, conversationId) {
        if (this.socket) {
            this.socket.emit('voice:get-participants', { channelId, conversationId });
        }
    }

    approveVoiceLobby(channelId, userId) {
        if (this.socket) {
            this.socket.emit('voice:lobby-approve', { channelId, userId });
        }
    }

    denyVoiceLobby(channelId, userId) {
        if (this.socket) {
            this.socket.emit('voice:lobby-deny', { channelId, userId });
        }
    }

    toggleVoiceLobby(channelId, enabled) {
        if (this.socket) {
            this.socket.emit('voice:lobby-toggle', { channelId, enabled });
        }
    }

    // Event listener management
    on(event, callback) {
        if (!this.listeners.has(event)) {
            this.listeners.set(event, []);
        }
        this.listeners.get(event).push(callback);
        console.log(`🔵 Listener added for event: ${event}, total listeners: ${this.listeners.get(event).length}`);
    }

    off(event, callback) {
        if (this.listeners.has(event)) {
            const callbacks = this.listeners.get(event);
            const index = callbacks.indexOf(callback);
            if (index !== -1) {
                callbacks.splice(index, 1);
            }
        }
    }

    emit(event, data) {
        const listeners = this.listeners.get(event);
        if (listeners && listeners.length > 0) {
            console.log(`🔵 Emitting ${event} to ${listeners.length} listeners`);
            listeners.forEach(callback => {
                try {
                    callback(data);
                } catch (error) {
                    console.error(`🔴 Error in event listener for ${event}:`, error);
                }
            });
        } else {
            console.log(`🟠 No listeners for event: ${event}`);
        }
    }

    isConnected() {
        return this.connected && this.socket?.connected;
    }
}

// Create global instance
window.socketManager = new SocketManager();
