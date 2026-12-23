// Voice rooms for community-server voice channels.
//
// Group voice (voiceHandler.js) keeps its state in voice_channels/voice_states,
// which require a conversation. Server voice channels live in server_channels,
// so their rooms are kept in memory here. The client keeps using the same
// VoiceChannelManager and the same `voice:*` events; server channels are
// addressed with the id `srv-<serverChannelId>` so they never collide with
// group voice channel ids.

const { ServerChannel, ServerMember, User } = require('../models');
const { serverRules } = require('../utils/moderationRules');
const { channelAccess, channelAudience, permissionsOf, timeoutOf } = require('../utils/serverAccess');

const PREFIX = 'srv-';
const rooms = new Map();        // serverChannelId -> Map<userId, state>
const userRoom = new Map();     // userId -> serverChannelId
const channelServer = new Map(); // serverChannelId -> serverId

function parseServerChannelId(value) {
    const raw = String(value ?? '');
    if (!raw.startsWith(PREFIX)) return null;
    const id = Number(raw.slice(PREFIX.length));
    return Number.isInteger(id) && id > 0 ? id : null;
}

function isServerVoiceId(value) {
    return parseServerChannelId(value) !== null;
}

function publicState(state) {
    return {
        id: state.id,
        username: state.username,
        displayName: state.displayName,
        avatarUrl: state.avatarUrl,
        // Apps that do not know serverMuted still show a closed microphone.
        isMuted: !!(state.isMuted || state.serverMuted),
        serverMuted: !!state.serverMuted,
        isDeafened: !!state.isDeafened,
        isVideoOn: !!state.isVideoOn,
        isStreaming: !!state.isStreaming
    };
}

function roomParticipants(channelId) {
    return [...(rooms.get(channelId)?.values() || [])].map(publicState);
}

// Presence for the channel list ("who is in which voice channel"), keyed by channel id.
function getServerVoicePresence(channelIds = []) {
    const result = {};
    channelIds.forEach((id) => {
        const list = roomParticipants(Number(id));
        if (list.length) result[id] = list;
    });
    return result;
}

async function broadcastPresence(io, channelId) {
    const serverId = channelServer.get(channelId);
    if (!serverId) return;
    try {
        const channel = await ServerChannel.findByPk(channelId);
        const members = channel ? await channelAudience(channel) : [];
        const payload = { serverId, channelId, participants: roomParticipants(channelId) };
        members.forEach((member) => io.to(`user:${member.user_id}`).emit('srvvoice:presence', payload));
    } catch (error) {
        console.error('Server voice presence error:', error);
    }
}

function leaveCurrent(io, socket) {
    const channelId = userRoom.get(socket.userId);
    if (!channelId || rooms.get(channelId)?.get(socket.userId)?.socketId !== socket.id) return null;
    userRoom.delete(socket.userId);
    const room = rooms.get(channelId);
    room?.delete(socket.userId);
    if (room && room.size === 0) rooms.delete(channelId);
    socket.leave(`srvvoice:${channelId}`);
    io.to(`srvvoice:${channelId}`).emit('voice:user-left', {
        channelId: `${PREFIX}${channelId}`,
        userId: socket.userId
    });
    broadcastPresence(io, channelId);
    return channelId;
}

function updateState(io, socket, patch, event, payloadKey) {
    const channelId = userRoom.get(socket.userId);
    if (!channelId) return;
    const state = rooms.get(channelId)?.get(socket.userId);
    if (!state || state.socketId !== socket.id) return;
    Object.assign(state, patch);
    io.to(`srvvoice:${channelId}`).emit(event, { userId: socket.userId, [payloadKey]: publicState(state)[payloadKey] });
    broadcastPresence(io, channelId);
}

module.exports = (io, socket) => {
    socket.on('voice:join', async (data = {}) => {
        const channelId = parseServerChannelId(data.channelId);
        if (!channelId) return; // group voice: handled by voiceHandler.js
        try {
            const channel = await ServerChannel.findByPk(channelId);
            if (!channel || channel.type !== 'voice') {
                socket.emit('voice:error', { message: 'Ses kanalı bulunamadı' });
                return;
            }
            const member = await ServerMember.findOne({ where: { server_id: channel.server_id, user_id: socket.userId } });
            if (!member) {
                socket.emit('voice:error', { message: 'Bu sunucuya erişiminiz yok' });
                return;
            }
            const perms = await permissionsOf(member);
            if (!channelAccess(member, perms, channel).connect) {
                socket.emit('voice:error', { message: 'Bu ses kanalına bağlanma yetkiniz yok' });
                return;
            }
            const rules = await serverRules(channel.server_id);
            if (rules.frozen || !rules.voice) {
                socket.emit('voice:error', { message: rules.frozenText || 'Bu sunucuda ses kanalları kapalı' });
                return;
            }
            if (timeoutOf(member)) {
                socket.emit('voice:error', { message: 'Zaman aşımındayken ses kanalına katılamazsınız' });
                return;
            }
            const user = await User.findByPk(socket.userId, { attributes: ['id', 'username', 'display_name', 'avatar_url'] });
            if (!user) return;
            // No await between this check and joining the room, so two people cannot take the last place.
            const occupants = rooms.get(channelId);
            if (channel.user_limit && !perms.manageChannels && !occupants?.has(user.id) && (occupants?.size || 0) >= channel.user_limit) {
                socket.emit('voice:error', { message: `Ses kanalı dolu (${channel.user_limit}/${channel.user_limit})` });
                return;
            }

            if (userRoom.get(socket.userId) !== channelId) leaveCurrent(io, socket);
            // Still listed through an older connection (dropped network, second window):
            // take that one out so the others connect to this one.
            const previousRoom = userRoom.get(user.id);
            const previous = previousRoom ? rooms.get(previousRoom)?.get(user.id) : null;
            if (previous && previous.socketId !== socket.id) {
                const oldSocket = io.sockets.sockets.get(previous.socketId);
                if (oldSocket) {
                    leaveCurrent(io, oldSocket);
                    oldSocket.emit('voice:removed', { channelId: `${PREFIX}${previousRoom}`, message: 'Ses kanalına başka bir pencereden bağlandın' });
                } else {
                    leaveCurrent(io, { id: previous.socketId, userId: user.id, leave: () => {} });
                }
            }

            channelServer.set(channelId, channel.server_id);
            if (!rooms.has(channelId)) rooms.set(channelId, new Map());
            const state = {
                id: user.id,
                username: user.username,
                displayName: member.nickname || user.display_name || user.username,
                avatarUrl: member.avatar_url || user.avatar_url || '',
                isMuted: false,
                serverMuted: !!member.voice_muted,
                isDeafened: false,
                isVideoOn: false,
                isStreaming: false,
                socketId: socket.id
            };
            const wasInRoom = rooms.get(channelId).has(user.id);
            rooms.get(channelId).set(user.id, state);
            userRoom.set(user.id, channelId);
            socket.join(`srvvoice:${channelId}`);

            const publicId = `${PREFIX}${channelId}`;
            if (!wasInRoom) {
                // Existing members create offers to the newcomer (VoiceChannelManager.handleUserJoined).
                socket.to(`srvvoice:${channelId}`).emit('voice:user-joined', {
                    channelId: publicId,
                    serverId: channel.server_id,
                    user: publicState(state)
                });
            }
            socket.emit('voice:joined', {
                channelId: publicId,
                serverId: channel.server_id,
                channel: {
                    id: publicId,
                    name: channel.name,
                    bitrate: 64000,
                    lobbyEnabled: false,
                    createdBy: null
                },
                participants: roomParticipants(channelId)
            });
            broadcastPresence(io, channelId);
        } catch (error) {
            console.error('Server voice join error:', error);
            socket.emit('voice:error', { message: 'Ses kanalına katılınamadı' });
        }
    });

    socket.on('voice:leave', () => {
        leaveCurrent(io, socket);
    });

    socket.on('voice:toggle-mute', (data = {}) => {
        updateState(io, socket, { isMuted: !!data.isMuted }, 'voice:user-mute-changed', 'isMuted');
    });
    socket.on('voice:toggle-deafen', (data = {}) => {
        updateState(io, socket, { isDeafened: !!data.isDeafened }, 'voice:user-deafen-changed', 'isDeafened');
    });
    socket.on('voice:toggle-stream', (data = {}) => {
        updateState(io, socket, { isStreaming: !!data.isStreaming }, 'voice:user-stream-changed', 'isStreaming');
    });
    socket.on('voice:toggle-video', (data = {}) => {
        updateState(io, socket, { isVideoOn: !!data.isVideoOn }, 'voice:user-video-changed', 'isVideoOn');
    });

    socket.on('srvvoice:presence-request', async ({ serverId } = {}) => {
        try {
            const member = await ServerMember.findOne({ where: { server_id: serverId, user_id: socket.userId } });
            if (!member) return;
            const perms = await permissionsOf(member);
            const channels = (await ServerChannel.findAll({ where: { server_id: serverId, type: 'voice' } }))
                .filter((channel) => channelAccess(member, perms, channel).viewChannel);
            channels.forEach((channel) => {
                socket.emit('srvvoice:presence', {
                    serverId: Number(serverId),
                    channelId: channel.id,
                    participants: roomParticipants(channel.id)
                });
            });
        } catch (error) {
            console.error('Server voice presence request error:', error);
        }
    });

    socket.on('disconnect', () => {
        // Only the socket that joined owns the voice session (other windows may stay open).
        const channelId = userRoom.get(socket.userId);
        const state = channelId ? rooms.get(channelId)?.get(socket.userId) : null;
        if (state && state.socketId === socket.id) leaveCurrent(io, socket);
    });
};

// Puts out everyone in a voice room who may no longer be there.
module.exports.evictWithoutAccess = (io, channelId, mayStay) => {
    [...(rooms.get(Number(channelId))?.values() || [])].filter((state) => !mayStay(state.id)).forEach((state) => {
        const socket = io.sockets.sockets.get(state.socketId);
        if (!socket) return;
        leaveCurrent(io, socket);
        socket.emit('voice:removed', { channelId: `${PREFIX}${channelId}`, message: 'Ses kanalından çıkarıldınız' });
    });
};

// ---- Moderation (serverFeaturesController.moderateVoice) ----------------------------
// The sound goes directly between the members, so their apps carry a mute out: the muted
// one stops sending and everybody else stops playing.

function occupant(serverId, userId) {
    const channelId = userRoom.get(Number(userId));
    if (!channelId || Number(channelServer.get(channelId)) !== Number(serverId)) return null;
    const state = rooms.get(channelId)?.get(Number(userId));
    return state ? { channelId, state } : null;
}

module.exports.voiceChannelOf = (serverId, userId) => occupant(serverId, userId)?.channelId || null;
module.exports.occupantsOf = (channelId) => rooms.get(Number(channelId))?.size || 0;

module.exports.setServerMute = (io, serverId, userId, muted) => {
    const found = occupant(serverId, userId);
    if (!found) return;
    found.state.serverMuted = !!muted;
    const { isMuted, serverMuted } = publicState(found.state);
    io.to(`srvvoice:${found.channelId}`).emit('voice:user-mute-changed', { userId: Number(userId), isMuted, serverMuted });
    broadcastPresence(io, found.channelId);
};

module.exports.disconnectMember = (io, serverId, userId, message) => {
    const found = occupant(serverId, userId);
    if (!found) return;
    const socket = io.sockets.sockets.get(found.state.socketId);
    leaveCurrent(io, socket || { id: found.state.socketId, userId: Number(userId), leave: () => {} });
    socket?.emit('voice:removed', { channelId: `${PREFIX}${found.channelId}`, message });
};

// The member's own app changes the channel; joining checks access and space again.
module.exports.moveMember = (io, serverId, userId, channel) => {
    const found = occupant(serverId, userId);
    if (!found) return;
    io.to(found.state.socketId).emit('voice:moved', {
        serverId: Number(serverId),
        fromChannelId: found.channelId,
        channelId: channel.id,
        channelName: channel.name
    });
};

// Socket of the target when both are in the same server voice channel.
module.exports.voiceSocketOf = (fromUserId, targetUserId) => {
    const channelId = userRoom.get(fromUserId);
    return channelId ? rooms.get(channelId)?.get(Number(targetUserId))?.socketId || null : null;
};

module.exports.isServerVoiceId = isServerVoiceId;
module.exports.getServerVoicePresence = getServerVoicePresence;
