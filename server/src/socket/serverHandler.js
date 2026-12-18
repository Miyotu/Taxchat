const { saveChannelMessage, membership } = require('../controllers/serverController');
const { channelAccess, permissionsOf } = require('../utils/serverAccess');
const { ServerChannel } = require('../models');

module.exports = (io, socket) => {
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
