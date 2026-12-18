const { sendError } = require('../utils/accountState');
const crypto = require('crypto');
const { Message, Conversation, ConversationMember, User, MessageStatus, BlockedUser, UserSettings, ContentFilter } = require('../models');
const { Op } = require('sequelize');
const { sanitizeText } = require('../utils/sanitize');
const { encryptMessage, decryptMessage } = require('../utils/messageEncryption');
const { getLinkWarnings } = require('../utils/linkScanner');
const { logAudit } = require('../utils/audit');
const { normalizeStructuredShareMessage } = require('../utils/messageShares');
const { consumeMessageQuota } = require('../utils/messageRateLimit');

function escapeRegex(value) {
    return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function evaluateContentFilters(content) {
    if (!content || typeof content !== 'string') {
        return { blocked: [], flagged: [] };
    }

    const filters = await ContentFilter.findAll({
        order: [['created_at', 'DESC']]
    });

    const matches = [];

    for (const filter of filters) {
        const pattern = String(filter.pattern || '').trim();
        if (!pattern) continue;

        try {
            const source = filter.filter_type === 'regex'
                ? pattern
                : escapeRegex(pattern);
            const flags = filter.case_sensitive ? '' : 'i';
            const regex = new RegExp(source, flags);

            if (regex.test(content)) {
                matches.push({
                    id: filter.id,
                    pattern,
                    filterType: filter.filter_type,
                    actionType: filter.action_type,
                    caseSensitive: !!filter.case_sensitive
                });
            }
        } catch (error) {
            console.warn(`Skipping invalid content filter ${filter.id}:`, error.message);
        }
    }

    return {
        blocked: matches.filter((match) => match.actionType === 'block'),
        flagged: matches.filter((match) => match.actionType === 'flag')
    };
}

module.exports = (io, socket) => {
    // Join conversation room
    socket.on('conversation:join', async (conversationId) => {
        try {
            // Verify user is member of conversation
            const member = await ConversationMember.findOne({
                where: {
                    conversation_id: conversationId,
                    user_id: socket.userId,
                    left_at: null
                }
            });

            if (!member) {
                socket.emit('error', { message: 'Not a member of this conversation' });
                return;
            }

            socket.join(`conversation:${conversationId}`);
            console.log(`User ${socket.userId} joined conversation ${conversationId}`);
        } catch (error) {
            console.error('Error joining conversation:', error);
            socket.emit('error', { message: 'Failed to join conversation' });
        }
    });

    // Leave conversation room
    socket.on('conversation:leave', (conversationId) => {
        socket.leave(`conversation:${conversationId}`);
        console.log(`User ${socket.userId} left conversation ${conversationId}`);
    });

    // Send message
    socket.on('message:send', async (data) => {
        try {
            const { conversationId, content, messageType = 'text', fileUrl, fileName, fileSize, fileMimeType, replyToId } = data;

            const rateLimitResult = consumeMessageQuota({
                userId: socket.userId,
                conversationId,
                content: content || fileUrl || fileName || messageType,
                messageType
            });
            if (!rateLimitResult.allowed) {
                const retryAfterSeconds = Math.max(1, Math.ceil(rateLimitResult.retryAfterMs / 1000));
                socket.emit('error', {
                    code: rateLimitResult.code,
                    retryAfterSeconds,
                    message: `Çok hızlı mesaj gönderiyorsunuz. ${retryAfterSeconds} saniye sonra tekrar deneyin.`
                });
                return;
            }

            // Verify user is member
            const member = await ConversationMember.findOne({
                where: {
                    conversation_id: conversationId,
                    user_id: socket.userId,
                    left_at: null
                }
            });

            if (!member) {
                socket.emit('error', { message: 'Not a member of this conversation' });
                return;
            }

            const blockedReason = await sendError(socket.userId, conversationId, { isFile: ['image', 'video', 'audio', 'file'].includes(messageType) || (!!fileUrl && messageType === 'text') });
            if (blockedReason) {
                socket.emit('error', { code: 'SEND_BLOCKED', message: blockedReason });
                return;
            }

            // Check if this is a private conversation and user is blocked
            const conversation = await Conversation.findByPk(conversationId);
            if (conversation && conversation.type === 'private') {
                // Find the other member
                const otherMember = await ConversationMember.findOne({
                    where: {
                        conversation_id: conversationId,
                        user_id: { [Op.ne]: socket.userId },
                        left_at: null
                    }
                });
                
                if (otherMember) {
                    // Check if sender is blocked by receiver OR receiver is blocked by sender
                    const isBlocked = await BlockedUser.findOne({
                        where: {
                            [Op.or]: [
                                { user_id: otherMember.user_id, blocked_user_id: socket.userId },
                                { user_id: socket.userId, blocked_user_id: otherMember.user_id }
                            ]
                        }
                    });
                    
                    if (isBlocked) {
                        socket.emit('error', { message: 'Bu kullanıcıya mesaj gönderemezsiniz' });
                        return;
                    }
                }
            }

            const initialContent = messageType === 'text' ? sanitizeText(content) : content;
            const normalizedShare = messageType === 'text'
                ? await normalizeStructuredShareMessage(initialContent, socket.userId)
                : { content: initialContent, isStructuredShare: false };
            const safeContent = normalizedShare.content;
            const contentFilterMatches = messageType === 'text' && !normalizedShare.isStructuredShare
                ? await evaluateContentFilters(safeContent)
                : { blocked: [], flagged: [] };

            if (contentFilterMatches.blocked.length > 0) {
                await logAudit({
                    userId: socket.userId,
                    action: 'message.content_filter_blocked',
                    targetType: 'conversation',
                    targetId: conversationId,
                    ipAddress: socket.handshake.address,
                    userAgent: socket.handshake.headers['user-agent'],
                    metadata: {
                        filters: contentFilterMatches.blocked,
                        messageType
                    }
                });
                socket.emit('error', { message: 'Mesaj, içerik filtresi nedeniyle engellendi', code: 'CONTENT_FILTER_BLOCKED' });
                return;
            }

            const storedContent = messageType === 'text' ? encryptMessage(safeContent) : safeContent;
            const linkWarnings = messageType === 'text' && !normalizedShare.isStructuredShare ? getLinkWarnings(safeContent) : [];

            // Create message
            const message = await Message.create({
                conversation_id: conversationId,
                sender_id: socket.userId,
                content: storedContent,
                message_type: messageType,
                file_url: fileUrl,
                file_name: fileName,
                file_size: fileSize,
                file_mime_type: fileMimeType,
                reply_to_id: replyToId
            });

            // Get sender info
            const sender = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            });

            // Get all members for status tracking
            const members = await ConversationMember.findAll({
                where: {
                    conversation_id: conversationId,
                    user_id: { [Op.ne]: socket.userId },
                    left_at: null
                }
            });

            // Create message status for all members
            await Promise.all(members.map(m => 
                MessageStatus.create({
                    message_id: message.id,
                    user_id: m.user_id,
                    status: 'sent'
                })
            ));

            // Update conversation last message time
            await Conversation.update(
                { last_message_at: new Date() },
                { where: { id: conversationId } }
            );

            // Get reply-to message info if exists
            let replyToData = null;
            if (replyToId) {
                const replyToMessage = await Message.findByPk(replyToId, {
                    include: [{
                        model: User,
                        as: 'Sender',
                        attributes: ['id', 'username', 'display_name']
                    }]
                });
                if (replyToMessage) {
                    replyToData = {
                        id: replyToMessage.id,
                        content: decryptMessage(replyToMessage.content)?.substring(0, 100),
                        senderId: replyToMessage.sender_id,
                        sender: {
                            displayName: replyToMessage.Sender?.display_name || replyToMessage.Sender?.username
                        }
                    };
                }
            }

            // Prepare message data
            const messageData = {
                id: message.id,
                conversationId,
                senderId: socket.userId,
                sender: {
                    id: sender.id,
                    username: sender.username,
                    displayName: sender.display_name,
                    avatarUrl: sender.avatar_url
                },
                content: safeContent,
                messageType,
                fileUrl,
                fileName,
                fileSize,
                fileMimeType,
                replyToId,
                replyTo: replyToData,
                createdAt: message.created_at,
                status: 'sent',
                linkWarnings,
                contentFilterFlags: contentFilterMatches.flagged
            };

            if (linkWarnings.length > 0) {
                await logAudit({
                    userId: socket.userId,
                    action: 'message.link_warning',
                    targetType: 'conversation',
                    targetId: conversationId,
                    ipAddress: socket.handshake.address,
                    userAgent: socket.handshake.headers['user-agent'],
                    metadata: { warnings: linkWarnings }
                });
            }

            if (contentFilterMatches.flagged.length > 0) {
                await logAudit({
                    userId: socket.userId,
                    action: 'message.content_filter_flagged',
                    targetType: 'message',
                    targetId: message.id,
                    ipAddress: socket.handshake.address,
                    userAgent: socket.handshake.headers['user-agent'],
                    metadata: {
                        filters: contentFilterMatches.flagged,
                        conversationId
                    }
                });
            }

            // Emit to conversation room (for other users)
            socket.to(`conversation:${conversationId}`).emit('message:new', {
                conversationId,
                message: messageData
            });

            // Emit to sender (confirmation)
            socket.emit('message:sent', {
                conversationId,
                message: messageData
            });

            // Çoklu cihaz: gönderenin DİĞER cihazlarına da mesajı ilet.
            // (Örn. telefondan atınca laptopta da anlık görünsün.) İstemciler
            // mesajı id'ye göre tekilleştirdiği için sohbet odasındaki cihazda
            // çift kayıt oluşmaz.
            socket.to(`user:${socket.userId}`).emit('message:new', {
                conversationId,
                message: messageData
            });

            // Send notification to offline members (skip users in 'busy' mode)
            for (const m of members) {
                // Check if user is in "busy" (do not disturb) mode
                const recipientUser = await User.findByPk(m.user_id, {
                    attributes: ['status']
                });
                
                // Skip notification if user is in busy mode
                if (recipientUser?.status === 'busy') {
                    continue;
                }
                
                io.to(`user:${m.user_id}`).emit('notification:message', {
                    conversationId,
                    message: messageData
                });
            }

        } catch (error) {
            console.error('Error sending message:', error);
            socket.emit('error', { message: error.statusCode ? error.message : 'Failed to send message' });
        }
    });

    // Typing indicator
    socket.on('typing:start', async (conversationId) => {
        try {
            const user = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name']
            });

            socket.to(`conversation:${conversationId}`).emit('typing:start', {
                conversationId,
                userId: socket.userId,
                username: user.display_name || user.username
            });
        } catch (error) {
            console.error('Error with typing indicator:', error);
        }
    });

    socket.on('typing:stop', (conversationId) => {
        socket.to(`conversation:${conversationId}`).emit('typing:stop', {
            conversationId,
            userId: socket.userId
        });
    });

    // Mark messages as read
    socket.on('message:read', async (data) => {
        try {
            const { conversationId, messageIds } = data;

            await MessageStatus.update(
                { 
                    status: 'read',
                    read_at: new Date()
                },
                {
                    where: {
                        message_id: { [Op.in]: messageIds },
                        user_id: socket.userId
                    }
                }
            );

            // Get message senders
            const messages = await Message.findAll({
                where: { id: { [Op.in]: messageIds } },
                attributes: ['id', 'sender_id']
            });

            const readAt = new Date();

            // Notify senders that their messages were read (tüm cihazlarına)
            const senderIds = [...new Set(messages.map(m => m.sender_id))];
            senderIds.forEach(senderId => {
                io.to(`user:${senderId}`).emit('message:read', {
                    conversationId,
                    messageIds,
                    readBy: socket.userId,
                    readAt
                });
            });

            // Çoklu cihaz: okuyanın DİĞER cihazlarına da "okundu" bilgisini gönder,
            // böylece diğer cihazda okunmamış rozeti anında temizlenir.
            socket.to(`user:${socket.userId}`).emit('conversation:read-sync', {
                conversationId,
                messageIds,
                readAt
            });

        } catch (error) {
            console.error('Error marking messages as read:', error);
        }
    });

    // Edit message
    socket.on('message:edit', async (data) => {
        try {
            const { messageId, content } = data;

            const message = await Message.findOne({
                where: {
                    id: messageId,
                    sender_id: socket.userId,
                    is_deleted: false
                }
            });

            if (!message) {
                socket.emit('error', { message: 'Message not found or not authorized' });
                return;
            }

            const safeContent = sanitizeText(content);
            const storedContent = encryptMessage(safeContent);

            await message.update({
                content: storedContent,
                is_edited: true,
                edited_at: new Date()
            });

            io.to(`conversation:${message.conversation_id}`).emit('message:edited', {
                messageId,
                content: safeContent,
                editedAt: message.edited_at
            });

        } catch (error) {
            console.error('Error editing message:', error);
            socket.emit('error', { message: 'Failed to edit message' });
        }
    });

    // Delete message
    socket.on('message:delete', async (messageId) => {
        try {
            const message = await Message.findOne({
                where: {
                    id: messageId,
                    sender_id: socket.userId
                }
            });

            if (!message) {
                socket.emit('error', { message: 'Message not found or not authorized' });
                return;
            }

            const deletedAt = new Date();
            await message.update({
                is_deleted: true,
                deleted_at: deletedAt,
                deleted_content: null,
                content: null
            });

            const payload = {
                messageId,
                conversationId: message.conversation_id,
                deletedAt
            };
            io.to(`conversation:${message.conversation_id}`).emit('message:deleted', payload);

            // Uyeler sohbet odasinda olmayabilir; kisisel odalarina da yayinla.
            try {
                const members = await ConversationMember.findAll({
                    where: { conversation_id: message.conversation_id, left_at: null },
                    attributes: ['user_id']
                });
                for (const member of members) {
                    io.to(`user:${member.user_id}`).emit('message:deleted', payload);
                }
            } catch (memberError) {
                console.warn('socket message:delete member broadcast failed:', memberError.message);
            }

        } catch (error) {
            console.error('Error deleting message:', error);
            socket.emit('error', { message: 'Failed to delete message' });
        }
    });

    // ---- Gizli (tek görüntülemelik) mesaj ----
    // Bu mesaj HİÇBİR yere kaydedilmez; yalnızca anlık olarak alıcı(lar)a iletilir.
    // Alıcı 1 kez görüntüler, ardından belirlenen süre sonunda istemcide silinir.
    socket.on('secret:send', async (payload) => {
        try {
            const { conversationId, text, durationSeconds } = payload || {};
            if (!conversationId || !text || !String(text).trim()) return;

            // Şimdilik yalnızca adminler gönderebilir
            const sender = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name', 'is_admin', 'role']
            });
            const senderIsAdmin = sender && (sender.is_admin || ['admin', 'superadmin'].includes(sender.role));
            if (!senderIsAdmin) {
                socket.emit('secret:error', { message: 'Bu özellik için admin yetkisi gerekli' });
                return;
            }

            // Gönderen sohbetin aktif üyesi mi?
            const member = await ConversationMember.findOne({
                where: { conversation_id: conversationId, user_id: socket.userId, left_at: null }
            });
            if (!member) {
                socket.emit('secret:error', { message: 'Bu sohbete erişiminiz yok' });
                return;
            }

            // Süre 3-300 sn arası; varsayılan 10
            let duration = parseInt(durationSeconds, 10);
            if (!Number.isFinite(duration) || duration <= 0) duration = 10;
            duration = Math.min(Math.max(duration, 3), 300);

            const cleanText = String(text).slice(0, 4000);
            const secretId = typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : crypto.randomBytes(16).toString('hex');
            const senderName = sender.display_name || sender.username;

            const members = await ConversationMember.findAll({
                where: { conversation_id: conversationId, left_at: null },
                attributes: ['user_id']
            });

            for (const m of members) {
                if (String(m.user_id) === String(socket.userId)) continue;
                io.to(`user:${m.user_id}`).emit('secret:receive', {
                    secretId,
                    conversationId,
                    senderId: socket.userId,
                    senderName,
                    durationSeconds: duration,
                    text: cleanText
                });
            }

            socket.emit('secret:sent', { secretId, conversationId, durationSeconds: duration });
        } catch (error) {
            console.error('secret:send error:', error);
            socket.emit('secret:error', { message: 'Gizli mesaj gönderilemedi' });
        }
    });

    // Alıcı gizli mesajı görüntüledi -> gönderene ve diğer üyelere bildir
    socket.on('secret:view', async (payload) => {
        try {
            const { secretId, conversationId } = payload || {};
            if (!secretId || !conversationId) return;

            const viewer = await User.findByPk(socket.userId, {
                attributes: ['username', 'display_name']
            });
            const members = await ConversationMember.findAll({
                where: { conversation_id: conversationId, left_at: null },
                attributes: ['user_id']
            });
            for (const m of members) {
                io.to(`user:${m.user_id}`).emit('secret:viewed', {
                    secretId,
                    conversationId,
                    viewerId: socket.userId,
                    viewerName: viewer ? (viewer.display_name || viewer.username) : ''
                });
            }
        } catch (error) {
            console.error('secret:view error:', error);
        }
    });

    // Handle file upload broadcast (file already saved via HTTP, just notify others)
    socket.on('message:file-uploaded', async (data) => {
        try {
            const { conversationId, message } = data;
            
            if (!conversationId || !message) return;

            // Verify user is member of conversation
            const member = await ConversationMember.findOne({
                where: {
                    conversation_id: conversationId,
                    user_id: socket.userId,
                    left_at: null
                }
            });

            if (!member) return;

            // Broadcast to other users in conversation
            socket.to(`conversation:${conversationId}`).emit('message:new', {
                conversationId,
                message
            });

            // Also send notification to members
            const members = await ConversationMember.findAll({
                where: {
                    conversation_id: conversationId,
                    user_id: { [Op.ne]: socket.userId },
                    left_at: null
                }
            });

            members.forEach(m => {
                io.to(`user:${m.user_id}`).emit('notification:message', {
                    conversationId,
                    message
                });
            });

        } catch (error) {
            console.error('Error broadcasting file upload:', error);
        }
    });
};
