const { User, ConversationMember, Conversation, UserSettings, ServerMember } = require('../models');
const { Op } = require('sequelize');
const callHandler = require('./callHandler');

// Track online users and their manual status preferences
const onlineUsers = new Map();
const manualStatusUsers = new Map(); // Users who manually set their status

module.exports = (io, socket) => {
    // Set user online (only if not manually set to busy/away)
    setUserOnline(io, socket.userId);

    // Update status
    socket.on('status:update', async (status) => {
        try {
            const validStatuses = ['online', 'offline', 'busy', 'away', 'invisible'];
            if (!validStatuses.includes(status)) {
                socket.emit('error', { message: 'Invalid status' });
                return;
            }

            // "online" dışındaki tüm seçimler manuel kabul edilir ve yeniden
            // bağlanma/aktiflik durumunda korunur (ör. kullanıcı kendini çevrimdışı
            // yapabilsin diye).
            if (status === 'online') {
                manualStatusUsers.delete(socket.userId);
            } else {
                manualStatusUsers.set(socket.userId, status);
            }

            await User.update(
                { status, last_seen: new Date() },
                { where: { id: socket.userId } }
            );

            // "invisible" seçildiğinde diğer kullanıcılar çevrimdışı görür.
            const broadcastStatus = status === 'invisible' ? 'offline' : status;
            broadcastStatusChange(io, socket.userId, broadcastStatus);
        } catch (error) {
            console.error('Error updating status:', error);
        }
    });

    // Custom status message
    socket.on('status:custom', async (customStatus) => {
        try {
            await User.update(
                { custom_status: customStatus },
                { where: { id: socket.userId } }
            );

            broadcastStatusChange(io, socket.userId, null, customStatus);
        } catch (error) {
            console.error('Error updating custom status:', error);
        }
    });

    // Get online status of users
    socket.on('status:get', async (userIds) => {
        try {
            const users = await User.findAll({
                where: { id: { [Op.in]: userIds } },
                attributes: ['id', 'status', 'custom_status', 'last_seen']
            });

            const statusMap = {};
            users.forEach(user => {
                statusMap[user.id] = {
                    status: user.status,
                    customStatus: user.custom_status,
                    lastSeen: user.last_seen,
                    isOnline: onlineUsers.has(user.id)
                };
            });

            socket.emit('status:list', statusMap);
        } catch (error) {
            console.error('Error getting status:', error);
        }
    });

    // Ping to keep connection alive
    socket.on('status:ping', async () => {
        await User.update(
            { last_seen: new Date() },
            { where: { id: socket.userId } }
        );
        socket.emit('status:pong', { timestamp: new Date() });
    });
};

// Set user online (respects manual status)
async function setUserOnline(io, userId) {
    onlineUsers.set(userId, {
        connectedAt: new Date(),
        socketIds: [...(onlineUsers.get(userId)?.socketIds || []), userId]
    });

    // Also check from database if user was busy/away before disconnect
    const user = await User.findByPk(userId, { attributes: ['status'] });
    const previousStatus = user?.status;

    // Read the manual status after the lookup: the client re-sends its saved
    // choice right after connecting and that may have arrived meanwhile.
    const manualStatus = manualStatusUsers.get(userId);

    // "offline" is not sticky here: a normal quit also stores "offline", so
    // keeping it would hide everyone who simply restarted the app. A chosen
    // "Görünmez" comes back through manualStatus / the client's status:update.
    const stickyStatuses = ['busy', 'away', 'invisible'];
    if (manualStatus || stickyStatuses.includes(previousStatus)) {
        const statusToKeep = manualStatus || previousStatus;
        manualStatusUsers.set(userId, statusToKeep);
        // Don't change status, just update last_seen
        await User.update(
            { last_seen: new Date() },
            { where: { id: userId } }
        );
        broadcastStatusChange(io, userId, statusToKeep === 'invisible' ? 'offline' : statusToKeep);
    } else {
        // Set to online
        await User.update(
            { status: 'online', last_seen: new Date() },
            { where: { id: userId } }
        );
        broadcastStatusChange(io, userId, 'online');
    }
}

// Handle disconnect
module.exports.handleDisconnect = async (io, socket) => {
    try {
        // Handle call disconnection
        if (callHandler.handleCallDisconnect) {
            await callHandler.handleCallDisconnect(io, socket);
        }

        // Another window or device of this user is still connected (a call that just
        // closed has a connection of its own): the user has not gone offline.
        if (io.sockets.adapter.rooms.get(`user:${socket.userId}`)?.size) return;

        // Check if user had manual status (busy/away)
        const manualStatus = manualStatusUsers.get(socket.userId);
        
        if (manualStatus) {
            // Keep manual status, just update last_seen
            await User.update(
                { last_seen: new Date() },
                { where: { id: socket.userId } }
            );
            // Don't broadcast offline, keep their status
        } else {
            // Update user status to offline
            await User.update(
                { status: 'offline', last_seen: new Date() },
                { where: { id: socket.userId } }
            );
            // Broadcast offline status
            broadcastStatusChange(io, socket.userId, 'offline');
        }

        // Remove from online users
        onlineUsers.delete(socket.userId);
    } catch (error) {
        console.error('Error handling disconnect:', error);
    }
};

// Broadcast status change to relevant users
async function broadcastStatusChange(io, userId, status, customStatus = null) {
    try {
        // Find all conversations this user is part of
        const memberships = await ConversationMember.findAll({
            where: { user_id: userId, left_at: null },
            include: [{
                model: Conversation,
                include: [{
                    model: ConversationMember,
                    where: { 
                        user_id: { [Op.ne]: userId },
                        left_at: null 
                    },
                    required: false
                }]
            }]
        });

        // Get unique user IDs from all conversations
        const notifyUserIds = new Set();
        memberships.forEach(membership => {
            if (membership.Conversation?.ConversationMembers) {
                membership.Conversation.ConversationMembers.forEach(member => {
                    notifyUserIds.add(member.user_id);
                });
            }
        });

        // Members of the community servers this user is in see the change too.
        const serverRows = await ServerMember.findAll({ where: { user_id: userId }, attributes: ['server_id'] });
        if (serverRows.length) {
            const coMembers = await ServerMember.findAll({
                where: { server_id: serverRows.map((row) => row.server_id), user_id: { [Op.ne]: userId } },
                attributes: ['user_id']
            });
            coMembers.forEach((row) => notifyUserIds.add(row.user_id));
        }

        // Broadcast to each user
        notifyUserIds.forEach(notifyUserId => {
            io.to(`user:${notifyUserId}`).emit('status:changed', {
                userId,
                status,
                customStatus,
                lastSeen: new Date()
            });
        });
    } catch (error) {
        console.error('Error broadcasting status change:', error);
    }
}

// Export online users for other modules
module.exports.getOnlineUsers = () => onlineUsers;
module.exports.getOnlineUserIds = () => [...new Set([...onlineUsers.keys()].map(Number))];
module.exports.isUserOnline = (userId) => onlineUsers.has(userId) || onlineUsers.has(Number(userId)) || onlineUsers.has(String(userId));
