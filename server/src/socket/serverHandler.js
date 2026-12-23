const { saveChannelMessage, membership } = require('../controllers/serverController');
const { channelAccess, permissionsOf, timeoutOf } = require('../utils/serverAccess');
const { ServerChannel } = require('../models');

const TYPING_EVERY_MS = 2500;

module.exports = (io, socket) => {
    let lastTyping = 0;
    socket.on('server:join', async ({ channelId } = {}) => {
        const channel = await ServerChannel.findByPk(channelId);
        if (!channel) return;
        const member = await membership(channel.server_id, socket.userId);
        if (!channelAccess(member, await permissionsOf(member), channel).viewChannel) return;
        socket.join(`server-channel:${channel.id}`);
    });

    socket.on('server:leave', ({ channelId } = {}) => {
        if (channelId) socket.leave(`server-channel:${channelId}`);
    });

    // Goes only to people who have the channel open, and only from those who may write in it.
    socket.on('server:typing', async ({ channelId } = {}) => {
        const room = `server-channel:${Number(channelId)}`;
        if (!socket.rooms.has(room) || Date.now() - lastTyping < TYPING_EVERY_MS) return;
        lastTyping = Date.now();
        try {
            const channel = await ServerChannel.findByPk(Number(channelId));
            const member = channel && await membership(channel.server_id, socket.userId);
            if (!member || timeoutOf(member)) return;
            if (!channelAccess(member, await permissionsOf(member), channel).sendMessages) return;
            socket.to(room).emit('server:typing', { channelId: channel.id, userId: socket.userId });
        } catch (error) {
            console.error('Server typing error:', error);
        }
    });

    socket.on('server:message', async (payload = {}, ack) => {
        try {
            const { channelId, content } = payload || {};
            const result = await saveChannelMessage(socket.userId, channelId, content, payload || {});
            if (result.error) {
                if (typeof ack === 'function') ack({ success: false, message: result.error, retryAfter: result.retryAfter });
                return;
            }
            if (typeof ack === 'function') ack({ success: true, data: result.message });
        } catch (error) {
            console.error('Server channel message error:', error);
            if (typeof ack === 'function') ack({ success: false, message: 'Mesaj gönderilemedi' });
        }
    });
};
