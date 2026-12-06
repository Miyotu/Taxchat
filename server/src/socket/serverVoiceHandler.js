// Voice rooms for community-server voice channels.
//
// Group voice (voiceHandler.js) keeps its state in voice_channels/voice_states,
// which require a conversation. Server voice channels live in server_channels,
// so their rooms are kept in memory here. The client keeps using the same
// VoiceChannelManager and the same `voice:*` events; server channels are
// addressed with the id `srv-<serverChannelId>` so they never collide with
// group voice channel ids.

const { ServerChannel, ServerMember, User } = require('../models');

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
        isMuted: !!state.isMuted,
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
        const members = await ServerMember.findAll({ where: { server_id: serverId }, attributes: ['user_id'] });
        const payload = { serverId, channelId, participants: roomParticipants(channelId) };
        members.forEach((member) => io.to(`user:${member.user_id}`).emit('srvvoice:presence', payload));
    } catch (error) {
        console.error('Server voice presence error:', error);
    }
}

function leaveCurrent(io, socket) {
    const channelId = userRoom.get(socket.userId);
    if (!channelId) return null;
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
    if (!state) return;
    Object.assign(state, patch);
    io.to(`srvvoice:${channelId}`).emit(event, { userId: socket.userId, [payloadKey]: patch[payloadKey] });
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
            const user = await User.findByPk(socket.userId, { attributes: ['id', 'username', 'display_name', 'avatar_url'] });
            if (!user) return;

            if (userRoom.get(socket.userId) !== channelId) leaveCurrent(io, socket);

            channelServer.set(channelId, channel.server_id);
            if (!rooms.has(channelId)) rooms.set(channelId, new Map());
            const state = {
                id: user.id,
                username: user.username,
                displayName: user.display_name || user.username,
                avatarUrl: user.avatar_url || '',
                isMuted: false,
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
            const channels = await ServerChannel.findAll({ where: { server_id: serverId, type: 'voice' }, attributes: ['id'] });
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

module.exports.isServerVoiceId = isServerVoiceId;
module.exports.getServerVoicePresence = getServerVoicePresence;
