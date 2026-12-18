// Voice Channel Handler - Discord-style voice rooms
const { groupCallError } = require('../utils/moderationRules');
const { VoiceChannel, VoiceState, User, Conversation, ConversationMember } = require('../models');
const { isServerVoiceId, voiceSocketOf } = require('./serverVoiceHandler');

// Aktif ses kanallarındaki kullanıcıları takip et
const voiceRooms = new Map(); // channelId -> Set<userId>
const waitingRooms = new Map(); // channelId -> Map<userId, user>
const approvedRooms = new Map(); // channelId -> Set<userId>

const addWaitingUser = (channelId, user) => {
    if (!waitingRooms.has(channelId)) {
        waitingRooms.set(channelId, new Map());
    }
    waitingRooms.get(channelId).set(user.id, user);
};

const removeWaitingUser = (channelId, userId) => {
    const room = waitingRooms.get(channelId);
    if (!room) return null;
    const user = room.get(userId);
    room.delete(userId);
    if (room.size === 0) waitingRooms.delete(channelId);
    return user || null;
};

const approveUserForChannel = (channelId, userId) => {
    if (!approvedRooms.has(channelId)) {
        approvedRooms.set(channelId, new Set());
    }
    approvedRooms.get(channelId).add(userId);
};

const consumeApproval = (channelId, userId) => {
    const room = approvedRooms.get(channelId);
    if (!room) return false;
    const allowed = room.has(userId);
    if (allowed) {
        room.delete(userId);
        if (room.size === 0) approvedRooms.delete(channelId);
    }
    return allowed;
};

module.exports = (io, socket) => {
    
    // Ses kanalına katıl
    socket.on('voice:join', async (data) => {
        try {
            let { channelId, conversationId } = data || {};
            if (isServerVoiceId(channelId)) return; // community-server voice: serverVoiceHandler.js
            if (!conversationId && channelId) {
                const existingChannel = await VoiceChannel.findByPk(channelId);
                if (existingChannel) {
                    conversationId = existingChannel.conversation_id;
                }
            }
            
            // Kullanıcının grupta olup olmadığını kontrol et
            const member = await ConversationMember.findOne({
                where: {
                    conversation_id: conversationId,
                    user_id: socket.userId,
                    left_at: null
                }
            });
            
            if (!member) {
                socket.emit('error', { message: 'Bu gruba erişiminiz yok' });
                return;
            }
            
            const callError = await groupCallError(conversationId);
            if (callError) {
                socket.emit('error', { message: callError });
                return;
            }

            // Ses kanalını bul veya oluştur
            let channel = await VoiceChannel.findOne({
                where: { conversation_id: conversationId, is_active: true }
            });
            
            if (!channel) {
                // İlk kez ses kanalına giriliyor, kanal oluştur
                channel = await VoiceChannel.create({
                    conversation_id: conversationId,
                    name: 'Ses Kanalı',
                    created_by: socket.userId
                });
            }

            const isOwner = channel.created_by === socket.userId;
            const isApproved = consumeApproval(channel.id, socket.userId);

            if (channel.lobby_enabled && !isOwner && !isApproved) {
                const waitingUser = await User.findByPk(socket.userId, {
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                });
                if (waitingUser) {
                    const payload = {
                        id: waitingUser.id,
                        username: waitingUser.username,
                        displayName: waitingUser.display_name,
                        avatarUrl: waitingUser.avatar_url
                    };
                    addWaitingUser(channel.id, payload);
                    socket.emit('voice:lobby-wait', {
                        channelId: channel.id,
                        conversationId
                    });
                    if (channel.created_by) {
                        io.to(`user:${channel.created_by}`).emit('voice:lobby-request', {
                            channelId: channel.id,
                            conversationId,
                            user: payload
                        });
                    }
                    return;
                }
            }
            
            // Kullanıcı limiti kontrolü
            if (channel.user_limit > 0) {
                const currentCount = await VoiceState.count({
                    where: { channel_id: channel.id }
                });
                
                if (currentCount >= channel.user_limit) {
                    socket.emit('voice:error', { message: 'Ses kanalı dolu' });
                    return;
                }
            }
            
            // Önceki ses kanalından çık
            await VoiceState.destroy({
                where: { user_id: socket.userId }
            });
            
            // Yeni kanalın durumunu kaydet
            await VoiceState.create({
                channel_id: channel.id,
                user_id: socket.userId
            });
            
            // Socket room'a katıl
            socket.join(`voice:${channel.id}`);
            
            // Kullanıcı bilgisini al
            const user = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            });
            
            // Kanaldaki diğer kullanıcılara bildir
            socket.to(`voice:${channel.id}`).emit('voice:user-joined', {
                channelId: channel.id,
                conversationId,
                user: {
                    id: user.id,
                    username: user.username,
                    displayName: user.display_name,
                    avatarUrl: user.avatar_url
                }
            });
            
            // Kendine kanaldaki kullanıcıları gönder
            const participants = await VoiceState.findAll({
                where: { channel_id: channel.id },
                include: [{
                    model: User,
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                }]
            });
            
            socket.emit('voice:joined', {
                channelId: channel.id,
                conversationId,
                channel: {
                    id: channel.id,
                    name: channel.name,
                    bitrate: channel.bitrate,
                    lobbyEnabled: channel.lobby_enabled,
                    createdBy: channel.created_by
                },
                participants: participants.map(p => ({
                    id: p.User.id,
                    username: p.User.username,
                    displayName: p.User.display_name,
                    avatarUrl: p.User.avatar_url,
                    isMuted: p.is_self_muted,
                    isDeafened: p.is_self_deafened,
                    isStreaming: p.is_streaming,
                    isVideoOn: p.is_video_on
                }))
            });
            
            // Gruba ses kanalının aktif olduğunu bildir
            io.to(`conversation:${conversationId}`).emit('voice:channel-active', {
                conversationId,
                channelId: channel.id,
                participantCount: participants.length
            });
            
            console.log(`User ${socket.userId} joined voice channel ${channel.id}`);
            
        } catch (error) {
            console.error('Voice join error:', error);
            socket.emit('voice:error', { message: 'Ses kanalına katılınamadı' });
        }
    });
    
    // Ses kanalından ayrıl
    socket.on('voice:leave', async (data) => {
        try {
            const { channelId } = data || {};
            
            // Voice state'i sil
            const voiceState = await VoiceState.findOne({
                where: { user_id: socket.userId }
            });
            
            if (voiceState) {
                const channel = await VoiceChannel.findByPk(voiceState.channel_id);
                
                await voiceState.destroy();
                
                // Socket room'dan ayrıl
                socket.leave(`voice:${voiceState.channel_id}`);
                
                // Diğer kullanıcılara bildir
                io.to(`voice:${voiceState.channel_id}`).emit('voice:user-left', {
                    channelId: voiceState.channel_id,
                    userId: socket.userId
                });
                
                // Kanaldaki kalan kullanıcı sayısını kontrol et
                const remainingCount = await VoiceState.count({
                    where: { channel_id: voiceState.channel_id }
                });
                
                if (channel) {
                    // Gruba güncel durumu bildir
                    io.to(`conversation:${channel.conversation_id}`).emit('voice:channel-update', {
                        conversationId: channel.conversation_id,
                        channelId: voiceState.channel_id,
                        participantCount: remainingCount
                    });
                }
                
                console.log(`User ${socket.userId} left voice channel ${voiceState.channel_id}`);
            }
            
        } catch (error) {
            console.error('Voice leave error:', error);
        }
    });

    // Lobby approve
    socket.on('voice:lobby-approve', async (data) => {
        try {
            const { channelId, userId } = data || {};
            if (!channelId || !userId) return;
            const channel = await VoiceChannel.findByPk(channelId);
            if (!channel || channel.created_by !== socket.userId) return;

            approveUserForChannel(channelId, userId);
            removeWaitingUser(channelId, userId);
            io.to(`user:${userId}`).emit('voice:lobby-approved', {
                channelId,
                conversationId: channel.conversation_id
            });
        } catch (error) {
            console.error('Lobby approve error:', error);
        }
    });

    // Lobby deny
    socket.on('voice:lobby-deny', async (data) => {
        try {
            const { channelId, userId } = data || {};
            if (!channelId || !userId) return;
            const channel = await VoiceChannel.findByPk(channelId);
            if (!channel || channel.created_by !== socket.userId) return;

            removeWaitingUser(channelId, userId);
            io.to(`user:${userId}`).emit('voice:lobby-denied', {
                channelId,
                conversationId: channel.conversation_id
            });
        } catch (error) {
            console.error('Lobby deny error:', error);
        }
    });

    // Lobby toggle
    socket.on('voice:lobby-toggle', async (data) => {
        try {
            const { channelId, enabled } = data || {};
            const channel = await VoiceChannel.findByPk(channelId);
            if (!channel || channel.created_by !== socket.userId) return;

            await channel.update({ lobby_enabled: !!enabled });
            io.to(`voice:${channelId}`).emit('voice:lobby-updated', {
                channelId,
                enabled: !!enabled
            });
        } catch (error) {
            console.error('Lobby toggle error:', error);
        }
    });
    
    // Mikrofon durumu değişti
    socket.on('voice:toggle-mute', async (data) => {
        try {
            const { isMuted } = data;
            
            await VoiceState.update(
                { is_self_muted: isMuted },
                { where: { user_id: socket.userId } }
            );
            
            const voiceState = await VoiceState.findOne({
                where: { user_id: socket.userId }
            });
            
            if (voiceState) {
                io.to(`voice:${voiceState.channel_id}`).emit('voice:user-mute-changed', {
                    userId: socket.userId,
                    isMuted
                });
            }
        } catch (error) {
            console.error('Toggle mute error:', error);
        }
    });
    
    // Kulaklık durumu değişti
    socket.on('voice:toggle-deafen', async (data) => {
        try {
            const { isDeafened } = data;
            
            await VoiceState.update(
                { is_self_deafened: isDeafened },
                { where: { user_id: socket.userId } }
            );
            
            const voiceState = await VoiceState.findOne({
                where: { user_id: socket.userId }
            });
            
            if (voiceState) {
                io.to(`voice:${voiceState.channel_id}`).emit('voice:user-deafen-changed', {
                    userId: socket.userId,
                    isDeafened
                });
            }
        } catch (error) {
            console.error('Toggle deafen error:', error);
        }
    });
    
    // Ekran paylaşımı durumu
    socket.on('voice:toggle-stream', async (data) => {
        try {
            const { isStreaming } = data;
            
            await VoiceState.update(
                { is_streaming: isStreaming },
                { where: { user_id: socket.userId } }
            );
            
            const voiceState = await VoiceState.findOne({
                where: { user_id: socket.userId }
            });
            
            if (voiceState) {
                io.to(`voice:${voiceState.channel_id}`).emit('voice:user-stream-changed', {
                    userId: socket.userId,
                    isStreaming
                });
            }
        } catch (error) {
            console.error('Toggle stream error:', error);
        }
    });
    
    // Video durumu
    socket.on('voice:toggle-video', async (data) => {
        try {
            const { isVideoOn } = data;
            
            await VoiceState.update(
                { is_video_on: isVideoOn },
                { where: { user_id: socket.userId } }
            );
            
            const voiceState = await VoiceState.findOne({
                where: { user_id: socket.userId }
            });
            
            if (voiceState) {
                io.to(`voice:${voiceState.channel_id}`).emit('voice:user-video-changed', {
                    userId: socket.userId,
                    isVideoOn
                });
            }
        } catch (error) {
            console.error('Toggle video error:', error);
        }
    });
    
    // Aynı hesabın başka pencereleri sinyali almasın: sunucu kanalında yalnızca kanaldaki bağlantıya gider.
    // Only people who share a voice channel with us: nobody can offer a connection from outside.
    const signalRoom = (targetUserId) => {
        const serverVoice = voiceSocketOf(socket.userId, targetUserId);
        if (serverVoice) return serverVoice;
        for (const room of socket.rooms) {
            if (!room.startsWith('voice:')) continue;
            for (const id of io.sockets.adapter.rooms.get(room) || []) {
                if (Number(io.sockets.sockets.get(id)?.userId) === Number(targetUserId)) return id;
            }
        }
        return null;
    };
    const relaySignal = (event, targetUserId, payload) => {
        const room = signalRoom(targetUserId);
        if (room) io.to(room).emit(event, { ...payload, fromUserId: socket.userId });
    };

    // WebRTC sinyalleri - ses kanalı için
    socket.on('voice:offer', (data) => {
        const { channelId, targetUserId, offer } = data;
        relaySignal('voice:offer', targetUserId, { channelId, offer });
    });
    
    socket.on('voice:answer', (data) => {
        const { channelId, targetUserId, answer } = data;
        relaySignal('voice:answer', targetUserId, { channelId, answer });
    });
    
    socket.on('voice:ice-candidate', (data) => {
        const { channelId, targetUserId, candidate } = data;
        relaySignal('voice:ice-candidate', targetUserId, { channelId, candidate });
    });
    
    // Disconnect olduğunda ses kanalından otomatik çık
    socket.on('disconnect', async () => {
        try {
            const voiceState = await VoiceState.findOne({
                where: { user_id: socket.userId }
            });
            
            if (voiceState) {
                const channel = await VoiceChannel.findByPk(voiceState.channel_id);
                
                await voiceState.destroy();
                
                io.to(`voice:${voiceState.channel_id}`).emit('voice:user-left', {
                    channelId: voiceState.channel_id,
                    userId: socket.userId
                });
                
                if (channel) {
                    const remainingCount = await VoiceState.count({
                        where: { channel_id: voiceState.channel_id }
                    });
                    
                    io.to(`conversation:${channel.conversation_id}`).emit('voice:channel-update', {
                        conversationId: channel.conversation_id,
                        channelId: voiceState.channel_id,
                        participantCount: remainingCount
                    });
                }
            }
        } catch (error) {
            console.error('Voice disconnect cleanup error:', error);
        }
    });
    
    // Ses kanalındaki kullanıcıları getir
    socket.on('voice:get-participants', async (data) => {
        try {
            let { conversationId, channelId } = data || {};
            if (isServerVoiceId(channelId)) return;
            if (!conversationId && channelId) {
                const existingChannel = await VoiceChannel.findByPk(channelId);
                if (existingChannel) {
                    conversationId = existingChannel.conversation_id;
                }
            }
            
            const channel = await VoiceChannel.findOne({
                where: { conversation_id: conversationId, is_active: true }
            });
            
            if (!channel) {
                socket.emit('voice:participants', {
                    conversationId,
                    participants: []
                });
                return;
            }
            
            const participants = await VoiceState.findAll({
                where: { channel_id: channel.id },
                include: [{
                    model: User,
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                }]
            });
            
            socket.emit('voice:participants', {
                conversationId,
                channelId: channel.id,
                participants: participants.map(p => ({
                    id: p.User.id,
                    username: p.User.username,
                    displayName: p.User.display_name,
                    avatarUrl: p.User.avatar_url,
                    isMuted: p.is_self_muted,
                    isDeafened: p.is_self_deafened,
                    isStreaming: p.is_streaming,
                    isVideoOn: p.is_video_on
                }))
            });
            
        } catch (error) {
            console.error('Get participants error:', error);
        }
    });
};
