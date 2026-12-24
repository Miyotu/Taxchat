const { sendError } = require('../utils/accountState');
const { Op } = require('sequelize');
const { 
    Conversation, 
    ConversationMember, 
    Message, 
    MessageStatus, 
    MessageReaction,
    MessageStar,
    MessageEdit,
    Poll,
    PollOption,
    PollVote,
    User,
    BlockedUser,
    Contact,
    ContentFilter
} = require('../models');
const path = require('path');
const fs = require('fs');
const { sanitizeText } = require('../utils/sanitize');
const { encryptMessage, decryptMessage } = require('../utils/messageEncryption');
const { scanFile } = require('../utils/virusScan');
const { getLinkWarnings } = require('../utils/linkScanner');
const { logAuditFromRequest } = require('../utils/audit');
const { getInteractionAssets } = require('../utils/interactionAssets');
const { normalizeStructuredShareMessage } = require('../utils/messageShares');
const { getIO } = require('../socket');
const { consumeMessageQuota } = require('../utils/messageRateLimit');
const configuredMessageSearchLimit = parseInt(process.env.MESSAGE_SEARCH_SCAN_LIMIT || '1000', 10);
const MESSAGE_SEARCH_SCAN_LIMIT = Number.isFinite(configuredMessageSearchLimit)
    ? Math.max(100, configuredMessageSearchLimit)
    : 1000;

function escapeRegex(value) {
    return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function findPlaintextMessageMatches({ conversationId, query, include, limit = 50 }) {
    const normalizedQuery = String(query || '').trim().toLocaleLowerCase('tr-TR');
    if (!normalizedQuery) return [];

    const resultLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 50));
    const candidates = await Message.findAll({
        where: {
            conversation_id: conversationId,
            is_deleted: false,
            content: { [Op.ne]: null }
        },
        include,
        order: [['created_at', 'DESC']],
        limit: Math.max(resultLimit, MESSAGE_SEARCH_SCAN_LIMIT)
    });

    return candidates
        .map((message) => ({ message, plaintext: String(decryptMessage(message.content) || '') }))
        .filter(({ plaintext }) => plaintext.toLocaleLowerCase('tr-TR').includes(normalizedQuery))
        .slice(0, resultLimit);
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

const FILE_TYPES = new Set(['image', 'video', 'audio', 'file']);

// Get all conversations
exports.getConversations = async (req, res) => {
    try {
        const memberships = await ConversationMember.findAll({
            where: { 
                user_id: req.userId,
                left_at: null
            },
            include: [{
                model: Conversation,
                where: { is_active: true },
                include: [
                    {
                        model: ConversationMember,
                        where: { left_at: null },
                        include: [{
                            model: User,
                            attributes: ['id', 'username', 'display_name', 'avatar_url', 'status', 'is_verified']
                        }]
                    },
                    {
                        model: Message,
                        limit: 1,
                        order: [['created_at', 'DESC']],
                        include: [{
                            model: User,
                            as: 'Sender',
                            attributes: ['id', 'username', 'display_name']
                        }]
                    }
                ]
            }]
        });

        const conversations = await Promise.all(memberships.map(async (m) => {
            const conv = m.Conversation;
            const lastMessage = conv.Messages?.[0];
            
            // For private chats, get the other user
            let otherUser = null;
            if (conv.type === 'private') {
                const otherMember = conv.ConversationMembers.find(
                    cm => cm.user_id !== req.userId
                );
                otherUser = otherMember?.User;
            }

            // Calculate unread count for this conversation
            let unreadCount = 0;
            try {
                unreadCount = await MessageStatus.count({
                    where: {
                        user_id: req.userId,
                        status: { [Op.ne]: 'read' }
                    },
                    include: [{
                        model: Message,
                        as: 'Message',
                        where: {
                            conversation_id: conv.id,
                            sender_id: { [Op.ne]: req.userId }
                        },
                        required: true
                    }]
                });
            } catch (countError) {
                // Fallback: count messages without read status
                unreadCount = await Message.count({
                    where: {
                        conversation_id: conv.id,
                        sender_id: { [Op.ne]: req.userId },
                        created_at: { [Op.gt]: m.last_read_at || new Date(0) }
                    }
                });
            }

            return {
                id: conv.id,
                type: conv.type,
                name: conv.type === 'group' ? conv.name : otherUser?.display_name || otherUser?.username,
                avatarUrl: conv.type === 'group' ? conv.avatar_url : otherUser?.avatar_url,
                description: conv.description,
                isShareable: !!conv.is_shareable,
                lastMessage: lastMessage ? {
                    id: lastMessage.id,
                    content: lastMessage.is_deleted ? 'Bu mesaj silindi' : decryptMessage(lastMessage.content),
                    type: lastMessage.message_type,
                    senderId: lastMessage.sender_id,
                    senderName: lastMessage.Sender?.display_name || lastMessage.Sender?.username,
                    createdAt: lastMessage.created_at
                } : null,
                lastMessageAt: conv.last_message_at,
                isMuted: m.is_muted,
                memberCount: conv.ConversationMembers.length,
                unreadCount: unreadCount,
                otherUser: otherUser ? {
                    id: otherUser.id,
                    username: otherUser.username,
                    displayName: otherUser.display_name,
                    avatarUrl: otherUser.avatar_url,
                    status: otherUser.status,
                    isVerified: !!otherUser.is_verified
                } : null
            };
        }));

        // Sort by lastMessageAt (newest first, null values last)
        conversations.sort((a, b) => {
            if (!a.lastMessageAt && !b.lastMessageAt) return 0;
            if (!a.lastMessageAt) return 1;
            if (!b.lastMessageAt) return -1;
            return new Date(b.lastMessageAt) - new Date(a.lastMessageAt);
        });

        res.json({
            success: true,
            data: conversations
        });
    } catch (error) {
        console.error('Get conversations error:', error);
        res.status(500).json({
            success: false,
            message: 'Sohbetler yüklenirken hata oluştu'
        });
    }
};

// Create private conversation
exports.createConversation = async (req, res) => {
    try {
        const { userId } = req.body;
        
        if (!userId) {
            return res.status(400).json({
                success: false,
                message: 'Kullanıcı ID gerekli'
            });
        }

        // Check if blocked
        const blocked = await BlockedUser.findOne({
            where: {
                [Op.or]: [
                    { user_id: req.userId, blocked_user_id: userId },
                    { user_id: userId, blocked_user_id: req.userId }
                ]
            }
        });

        if (blocked) {
            return res.status(403).json({
                success: false,
                message: 'Bu kullanıcı ile sohbet başlatamazsınız'
            });
        }

        // Check if friends (arkadaşlık kontrolü)
        const areFriends = await Contact.findOne({
            where: {
                user_id: req.userId,
                contact_id: userId
            }
        });

        if (!areFriends) {
            return res.status(403).json({
                success: false,
                message: 'Sohbet başlatmak için önce arkadaş olmalısınız'
            });
        }

        // Check if private conversation already exists between these users
        const myConversations = await ConversationMember.findAll({
            where: { 
                user_id: req.userId,
                left_at: null
            },
            attributes: ['conversation_id']
        });
        
        const myConvIds = myConversations.map(m => m.conversation_id);
        
        let existingConversation = null;
        if (myConvIds.length > 0) {
            const otherMembership = await ConversationMember.findOne({
                where: {
                    user_id: userId,
                    conversation_id: { [Op.in]: myConvIds },
                    left_at: null
                },
                include: [{
                    model: Conversation,
                    where: { type: 'private' }
                }]
            });
            
            if (otherMembership) {
                existingConversation = otherMembership.Conversation;
            }
        }

        if (existingConversation) {
            return res.json({
                success: true,
                data: { id: existingConversation.id },
                message: 'Mevcut sohbet bulundu'
            });
        }

        // Create new conversation
        const conversation = await Conversation.create({
            type: 'private',
            created_by: req.userId
        });

        // Add members
        await ConversationMember.bulkCreate([
            { conversation_id: conversation.id, user_id: req.userId },
            { conversation_id: conversation.id, user_id: userId }
        ]);

        const otherUser = await User.findByPk(userId, {
            attributes: ['id', 'username', 'display_name', 'avatar_url', 'status']
        });

        res.status(201).json({
            success: true,
            message: 'Sohbet oluşturuldu',
            data: {
                id: conversation.id,
                type: 'private',
                otherUser: otherUser?.toPublicJSON()
            }
        });
    } catch (error) {
        console.error('Create conversation error:', error);
        res.status(500).json({
            success: false,
            message: 'Sohbet oluşturulurken hata oluştu'
        });
    }
};

// Get conversation by ID
exports.getConversation = async (req, res) => {
    try {
        const conversation = await Conversation.findByPk(req.params.id, {
            include: [{
                model: ConversationMember,
                where: { left_at: null },
                include: [{
                    model: User,
                    attributes: ['id', 'username', 'display_name', 'avatar_url', 'status', 'last_seen', 'is_verified']
                }]
            }]
        });

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: 'Sohbet bulunamadı'
            });
        }

        // Check if user is member
        const isMember = conversation.ConversationMembers.some(
            m => m.user_id === req.userId
        );

        if (!isMember) {
            return res.status(403).json({
                success: false,
                message: 'Bu sohbete erişim yetkiniz yok'
            });
        }

        let otherUser = null;
        let isBlocked = false;
        
        if (conversation.type === 'private') {
            const otherMember = conversation.ConversationMembers.find(
                m => m.user_id !== req.userId
            );
            otherUser = otherMember?.User;
            
            // Check if blocked (either direction)
            if (otherUser) {
                const blockRecord = await BlockedUser.findOne({
                    where: {
                        [Op.or]: [
                            { user_id: req.userId, blocked_user_id: otherUser.id },
                            { user_id: otherUser.id, blocked_user_id: req.userId }
                        ]
                    }
                });
                isBlocked = !!blockRecord;
            }
        }

        res.json({
            success: true,
            data: {
                id: conversation.id,
                type: conversation.type,
                name: conversation.type === 'group' ? conversation.name : otherUser?.display_name,
                avatarUrl: conversation.type === 'group' ? conversation.avatar_url : otherUser?.avatar_url,
                description: conversation.description,
                isShareable: !!conversation.is_shareable,
                isBlocked,
                members: conversation.ConversationMembers.map(m => ({
                    id: m.id,
                    userId: m.user_id,
                    role: m.role,
                    user: m.User?.toPublicJSON(),
                    joinedAt: m.joined_at
                })),
                otherUser: otherUser?.toPublicJSON(),
                createdAt: conversation.created_at
            }
        });
    } catch (error) {
        console.error('Get conversation error:', error);
        res.status(500).json({
            success: false,
            message: 'Sohbet yüklenirken hata oluştu'
        });
    }
};

// Get messages
exports.getMessages = async (req, res) => {
    try {
        const { id } = req.params;
        const { limit = 50, before } = req.query;

        // Verify membership
        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu sohbete erişim yetkiniz yok'
            });
        }

        const whereClause = { conversation_id: id };
        if (before) {
            whereClause.id = { [Op.lt]: parseInt(before) };
        }

        const messages = await Message.findAll({
            where: whereClause,
            include: [
                {
                    model: User,
                    as: 'Sender',
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                },
                {
                    model: MessageStatus,
                    attributes: ['user_id', 'status', 'read_at']
                },
                {
                    model: MessageReaction,
                    include: [{
                        model: User,
                        attributes: ['id', 'username']
                    }]
                },
                {
                    model: Message,
                    as: 'ReplyTo',
                    include: [{
                        model: User,
                        as: 'Sender',
                        attributes: ['id', 'username', 'display_name']
                    }]
                }
            ],
            order: [['created_at', 'DESC']],
            limit: parseInt(limit)
        });

        const pollMessageIds = messages.filter(m => m.message_type === 'poll').map(m => m.id);
        let pollsByMessageId = {};
        if (pollMessageIds.length > 0) {
            const polls = await Poll.findAll({
                where: { message_id: { [Op.in]: pollMessageIds } },
                include: [
                    { model: PollOption },
                    { model: PollVote }
                ]
            });
            pollsByMessageId = polls.reduce((acc, poll) => {
                acc[poll.message_id] = poll;
                return acc;
            }, {});
        }

        const messageIds = messages.map(m => m.id);
        let starredSet = new Set();
        if (messageIds.length > 0) {
            const stars = await MessageStar.findAll({
                where: { user_id: req.userId, message_id: { [Op.in]: messageIds } },
                attributes: ['message_id']
            });
            starredSet = new Set(stars.map(s => s.message_id));
        }

        // Mark messages as delivered
        const unreadMessageIds = messages
            .filter(m => m.sender_id !== req.userId)
            .map(m => m.id);

        if (unreadMessageIds.length > 0) {
            await MessageStatus.update(
                { status: 'delivered', delivered_at: new Date() },
                {
                    where: {
                        message_id: { [Op.in]: unreadMessageIds },
                        user_id: req.userId,
                        status: 'sent'
                    }
                }
            );
        }

        res.json({
            success: true,
            data: messages.reverse().map(m => ({
                id: m.id,
                conversationId: m.conversation_id,
                senderId: m.sender_id,
                sender: {
                    id: m.Sender?.id,
                    username: m.Sender?.username,
                    displayName: m.Sender?.display_name,
                    avatarUrl: m.Sender?.avatar_url
                },
                content: m.is_deleted ? null : decryptMessage(m.content),
                messageType: m.message_type,
                fileUrl: m.file_url,
                fileName: m.file_name,
                fileSize: m.file_size,
                isEdited: m.is_edited,
                isDeleted: m.is_deleted,
                deletedAt: m.deleted_at,
                isPinned: m.is_pinned,
                isStarred: starredSet.has(m.id),
                replyTo: m.ReplyTo ? {
                    id: m.ReplyTo.id,
                    content: decryptMessage(m.ReplyTo.content),
                    senderId: m.ReplyTo.sender_id,
                    senderName: m.ReplyTo.Sender?.display_name || m.ReplyTo.Sender?.username
                } : null,
                status: m.MessageStatuses?.length > 0 
                    ? m.MessageStatuses.every(s => s.status === 'read') ? 'read' 
                    : m.MessageStatuses.every(s => s.status === 'delivered') ? 'delivered' 
                    : 'sent'
                    : 'sent',
                reactions: m.MessageReactions?.reduce((acc, r) => {
                    if (!acc[r.emoji]) acc[r.emoji] = [];
                    acc[r.emoji].push({
                        userId: r.user_id,
                        username: r.User?.username
                    });
                    return acc;
                }, {}),
                poll: pollsByMessageId[m.id] ? {
                    id: pollsByMessageId[m.id].id,
                    question: pollsByMessageId[m.id].question,
                    allowMultiple: pollsByMessageId[m.id].allow_multiple,
                    expiresAt: pollsByMessageId[m.id].expires_at,
                    options: pollsByMessageId[m.id].PollOptions?.map(opt => ({
                        id: opt.id,
                        text: opt.option_text,
                        votes: pollsByMessageId[m.id].PollVotes?.filter(v => v.option_id === opt.id).length || 0,
                        votedByMe: pollsByMessageId[m.id].PollVotes?.some(v => v.option_id === opt.id && v.user_id === req.userId)
                    })) || []
                } : null,
                createdAt: m.created_at,
                editedAt: m.edited_at,
                linkWarnings: m.is_deleted ? [] : getLinkWarnings(decryptMessage(m.content))
            }))
        });
    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Mesajlar yüklenirken hata oluştu'
        });
    }
};

// Search messages in conversation
exports.searchMessages = async (req, res) => {
    try {
        const { id } = req.params;
        const { q } = req.query;

        // Verify membership
        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu sohbete erişiminiz yok'
            });
        }

        const matches = await findPlaintextMessageMatches({
            conversationId: id,
            query: q,
            include: [{
                model: User,
                as: 'Sender',
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            }]
        });

        res.json({
            success: true,
            data: matches.map(({ message: m, plaintext }) => ({
                id: m.id,
                content: plaintext,
                sender: m.Sender?.display_name || m.Sender?.username || 'Kullanıcı',
                senderId: m.sender_id,
                time: new Date(m.created_at).toLocaleString('tr-TR'),
                createdAt: m.created_at
            }))
        });
    } catch (error) {
        console.error('Search messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Arama yapılırken hata oluştu'
        });
    }
};

// Send message
exports.sendMessage = async (req, res) => {
    try {
        const { id } = req.params;
        const { content, messageType = 'text', replyToId, fileUrl, fileName, fileSize } = req.body;

        const rateLimitResult = consumeMessageQuota({
            userId: req.userId,
            conversationId: id,
            content: content || fileUrl || fileName || messageType,
            messageType
        });
        if (!rateLimitResult.allowed) {
            const retryAfterSeconds = Math.max(1, Math.ceil(rateLimitResult.retryAfterMs / 1000));
            res.set('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({
                success: false,
                code: rateLimitResult.code,
                retryAfterSeconds,
                message: `Çok hızlı mesaj gönderiyorsunuz. ${retryAfterSeconds} saniye sonra tekrar deneyin.`
            });
        }

        // Verify membership
        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu sohbete mesaj gönderemezsiniz'
            });
        }

        const blockedReason = await sendError(req.userId, id, { isFile: FILE_TYPES.has(messageType) || (!!fileUrl && messageType === 'text') });
        if (blockedReason) {
            return res.status(403).json({ success: false, code: 'SEND_BLOCKED', message: blockedReason });
        }

        const initialContent = messageType === 'text' ? sanitizeText(content) : content;
        const normalizedShare = messageType === 'text'
            ? await normalizeStructuredShareMessage(initialContent, req.userId)
            : { content: initialContent, isStructuredShare: false };
        const safeContent = normalizedShare.content;
        const contentFilterMatches = messageType === 'text' && !normalizedShare.isStructuredShare
            ? await evaluateContentFilters(safeContent)
            : { blocked: [], flagged: [] };

        if (contentFilterMatches.blocked.length > 0) {
            await logAuditFromRequest(req, 'message.content_filter_blocked', {
                targetType: 'conversation',
                targetId: id,
                metadata: {
                    filters: contentFilterMatches.blocked,
                    messageType
                }
            });

            return res.status(400).json({
                success: false,
                message: 'Mesaj, içerik filtresi nedeniyle engellendi',
                code: 'CONTENT_FILTER_BLOCKED',
                data: {
                    filters: contentFilterMatches.blocked
                }
            });
        }

        const storedContent = messageType === 'text' ? encryptMessage(safeContent) : safeContent;
        const linkWarnings = messageType === 'text' && !normalizedShare.isStructuredShare ? getLinkWarnings(safeContent) : [];

        const messageData = {
            conversation_id: id,
            sender_id: req.userId,
            content: storedContent,
            message_type: messageType,
            reply_to_id: replyToId
        };
        
        // Add file info if provided (for forwarding)
        if (fileUrl) {
            messageData.file_url = fileUrl;
        }
        if (fileName) {
            messageData.file_name = fileName;
        }
        if (fileSize) {
            messageData.file_size = fileSize;
        }

        const message = await Message.create(messageData);

        // Update conversation
        await Conversation.update(
            { last_message_at: new Date() },
            { where: { id } }
        );

        // Create message status for other members
        const members = await ConversationMember.findAll({
            where: { 
                conversation_id: id, 
                user_id: { [Op.ne]: req.userId },
                left_at: null 
            }
        });

        await MessageStatus.bulkCreate(
            members.map(m => ({
                message_id: message.id,
                user_id: m.user_id,
                status: 'sent'
            }))
        );

        const sender = await User.findByPk(req.userId, {
            attributes: ['id', 'username', 'display_name', 'avatar_url']
        });

        if (linkWarnings.length > 0) {
            await logAuditFromRequest(req, 'message.link_warning', {
                targetType: 'conversation',
                targetId: id,
                metadata: { warnings: linkWarnings }
            });
        }

        if (contentFilterMatches.flagged.length > 0) {
            await logAuditFromRequest(req, 'message.content_filter_flagged', {
                targetType: 'message',
                targetId: message.id,
                metadata: {
                    filters: contentFilterMatches.flagged,
                    conversationId: id
                }
            });
        }

        const normalizedConversationId = Number(id) || id;
        const responseMessageData = {
            id: message.id,
            conversationId: normalizedConversationId,
            senderId: req.userId,
            sender: sender?.toPublicJSON(),
            content: safeContent,
            messageType,
            fileUrl: message.file_url,
            fileName: message.file_name,
            fileSize: message.file_size,
            replyToId,
            status: 'sent',
            createdAt: message.created_at,
            linkWarnings,
            contentFilterFlags: contentFilterMatches.flagged
        };

        try {
            const io = getIO();
            io.to(`user:${req.userId}`).emit('message:sent', {
                conversationId: normalizedConversationId,
                message: responseMessageData
            });

            for (const m of members) {
                io.to(`user:${m.user_id}`).emit('message:new', {
                    conversationId: normalizedConversationId,
                    message: responseMessageData
                });

                io.to(`user:${m.user_id}`).emit('notification:message', {
                    conversationId: normalizedConversationId,
                    message: responseMessageData
                });
            }
        } catch (socketError) {
            console.warn('REST sendMessage socket broadcast failed:', socketError.message);
        }

        res.status(201).json({
            success: true,
            data: responseMessageData
        });
    } catch (error) {
        console.error('Send message error:', error);
        if (error.statusCode) {
            return res.status(error.statusCode).json({
                success: false,
                message: error.message
            });
        }
        res.status(500).json({
            success: false,
            message: 'Mesaj gönderilirken hata oluştu'
        });
    }
};

// Upload file
exports.uploadFile = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Dosya yüklenmedi'
            });
        }

        const { id } = req.params;
        const { replyToId } = req.body;

        const rateLimitResult = consumeMessageQuota({
            userId: req.userId,
            conversationId: id,
            content: req.file.originalname || req.file.filename || 'file',
            messageType: 'file'
        });
        if (!rateLimitResult.allowed) {
            if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            const retryAfterSeconds = Math.max(1, Math.ceil(rateLimitResult.retryAfterMs / 1000));
            res.set('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({
                success: false,
                code: rateLimitResult.code,
                retryAfterSeconds,
                message: `Çok hızlı mesaj gönderiyorsunuz. ${retryAfterSeconds} saniye sonra tekrar deneyin.`
            });
        }

        // Verify membership
        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu sohbete dosya gönderemezsiniz'
            });
        }

        const blockedReason = await sendError(req.userId, id, { isFile: true });
        if (blockedReason) {
            if (req.file.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
            return res.status(403).json({ success: false, code: 'SEND_BLOCKED', message: blockedReason });
        }

        const scanResult = await scanFile(req.file.path);
        if (scanResult.status === 'infected') {
            if (req.file.path && fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                success: false,
                message: 'Dosya güvenlik taramasından geçemedi'
            });
        }

        // Determine message type based on mime type
        let messageType = 'file';
        let fileUrlPath = '/files/';
        
        if (req.file.mimetype.startsWith('image/')) {
            messageType = 'image';
            fileUrlPath = '/media/';
        } else if (req.file.mimetype.startsWith('video/')) {
            messageType = 'video';
            fileUrlPath = '/media/';
        } else if (req.file.mimetype.startsWith('audio/')) {
            messageType = 'audio';
            fileUrlPath = '/media/';
        }

        const fileUrl = `${fileUrlPath}${req.file.filename}`;

        const message = await Message.create({
            conversation_id: id,
            sender_id: req.userId,
            message_type: messageType,
            file_url: fileUrl,
            file_name: req.file.originalname,
            file_size: req.file.size,
            file_mime_type: req.file.mimetype,
            reply_to_id: replyToId
        });

        // Update conversation
        await Conversation.update(
            { last_message_at: new Date() },
            { where: { id } }
        );

        const sender = await User.findByPk(req.userId, {
            attributes: ['id', 'username', 'display_name', 'avatar_url']
        });

        await logAuditFromRequest(req, 'message.file_upload', {
            targetType: 'conversation',
            targetId: id,
            metadata: { scan: scanResult, mime: req.file.mimetype, size: req.file.size }
        });

        res.status(201).json({
            success: true,
            data: {
                id: message.id,
                conversationId: id,
                senderId: req.userId,
                sender: sender?.toPublicJSON(),
                messageType,
                fileUrl,
                fileName: req.file.originalname,
                fileSize: req.file.size,
                status: 'sent',
                createdAt: message.created_at
            }
        });
    } catch (error) {
        console.error('Upload file error:', error);
        res.status(500).json({
            success: false,
            message: 'Dosya yüklenirken hata oluştu'
        });
    }
};

// Edit message
exports.editMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;
        const { content } = req.body;

        const message = await Message.findOne({
            where: {
                id: messageId,
                conversation_id: id,
                sender_id: req.userId,
                is_deleted: false
            }
        });

        if (!message) {
            return res.status(404).json({
                success: false,
                message: 'Mesaj bulunamadı veya düzenleme yetkiniz yok'
            });
        }

        const safeContent = sanitizeText(content);
        const storedContent = encryptMessage(safeContent);
        const oldContent = message.content;

        await message.update({
            content: storedContent,
            is_edited: true,
            edited_at: new Date()
        });

        await MessageEdit.create({
            message_id: message.id,
            conversation_id: message.conversation_id,
            editor_id: req.userId,
            old_content: oldContent,
            new_content: storedContent,
            edited_at: message.edited_at
        });

        res.json({
            success: true,
            message: 'Mesaj düzenlendi',
            data: {
                id: message.id,
                content: safeContent,
                isEdited: true,
                editedAt: message.edited_at
            }
        });
    } catch (error) {
        console.error('Edit message error:', error);
        res.status(500).json({
            success: false,
            message: 'Mesaj düzenlenirken hata oluştu'
        });
    }
};

// Delete message
exports.deleteMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;

        const message = await Message.findOne({
            where: {
                id: messageId,
                conversation_id: id,
                sender_id: req.userId
            }
        });

        if (!message) {
            return res.status(404).json({
                success: false,
                message: 'Mesaj bulunamadı veya silme yetkiniz yok'
            });
        }

        const deletedAt = new Date();

        // Icerik DB'de tutulmaz: hem content hem deleted_content temizlenir.
        // Sadece "silindi" tombstone'u kalir (okundu/yanit butunlugu icin).
        await message.update({
            is_deleted: true,
            deleted_at: deletedAt,
            deleted_content: null,
            content: null
        });

        // Karsi tarafta da anlik silinsin: tum uyelere ve sohbet odasina yayinla.
        try {
            const io = getIO();
            const payload = {
                messageId,
                conversationId: id,
                deletedAt
            };
            io.to(`conversation:${id}`).emit('message:deleted', payload);

            const members = await ConversationMember.findAll({
                where: { conversation_id: id, left_at: null },
                attributes: ['user_id']
            });
            for (const member of members) {
                io.to(`user:${member.user_id}`).emit('message:deleted', payload);
            }
        } catch (socketError) {
            console.warn('REST deleteMessage socket broadcast failed:', socketError.message);
        }

        res.json({
            success: true,
            message: 'Mesaj silindi'
        });
    } catch (error) {
        console.error('Delete message error:', error);
        res.status(500).json({
            success: false,
            message: 'Mesaj silinirken hata oluştu'
        });
    }
};

exports.getInteractionAssets = async (req, res) => {
    try {
        const data = await getInteractionAssets();
        res.json({
            success: true,
            data
        });
    } catch (error) {
        console.error('Get interaction assets error:', error);
        res.status(500).json({
            success: false,
            message: 'İfade katalogu yüklenemedi'
        });
    }
};

// Undo delete message (within window)
exports.undoDeleteMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;
        const windowMinutes = parseInt(process.env.MESSAGE_UNDO_MINUTES || '5', 10);

        const message = await Message.findOne({
            where: {
                id: messageId,
                conversation_id: id,
                sender_id: req.userId,
                is_deleted: true
            }
        });

        if (!message || !message.deleted_at || !message.deleted_content) {
            return res.status(404).json({
                success: false,
                message: 'Geri alınacak mesaj bulunamadı'
            });
        }

        const ageMs = Date.now() - new Date(message.deleted_at).getTime();
        if (ageMs > windowMinutes * 60 * 1000) {
            return res.status(400).json({
                success: false,
                message: 'Geri alma süresi geçti'
            });
        }

        await message.update({
            is_deleted: false,
            deleted_at: null,
            content: message.deleted_content,
            deleted_content: null
        });

        res.json({
            success: true,
            message: 'Mesaj geri alındı',
            data: {
                id: message.id,
                content: decryptMessage(message.content)
            }
        });
    } catch (error) {
        console.error('Undo message error:', error);
        res.status(500).json({
            success: false,
            message: 'Mesaj geri alınamadı'
        });
    }
};

// Mark as read
exports.markAsRead = async (req, res) => {
    try {
        const { id } = req.params;
        const messageIds = Array.isArray(req.body?.messageIds)
            ? [...new Set(req.body.messageIds.map((messageId) => parseInt(messageId, 10)).filter(Boolean))]
            : [];

        if (messageIds.length === 0) {
            return res.json({
                success: true,
                message: 'Okunacak mesaj yok'
            });
        }

        await MessageStatus.update(
            { status: 'read', read_at: new Date() },
            {
                where: {
                    message_id: { [Op.in]: messageIds },
                    user_id: req.userId
                }
            }
        );

        const messages = await Message.findAll({
            where: {
                id: { [Op.in]: messageIds },
                conversation_id: id
            },
            attributes: ['id', 'sender_id']
        });

        const senderIds = [...new Set(
            messages
                .map((message) => Number(message.sender_id))
                .filter((senderId) => senderId && senderId !== Number(req.userId))
        )];

        if (senderIds.length > 0) {
            try {
                const io = getIO();
                const readAt = new Date();
                senderIds.forEach((senderId) => {
                    io.to(`user:${senderId}`).emit('message:read', {
                        conversationId: id,
                        messageIds,
                        readBy: req.userId,
                        readAt
                    });
                });
            } catch (socketError) {
                console.warn('Mark as read socket emit skipped:', socketError.message || socketError);
            }
        }

        res.json({
            success: true,
            message: 'Mesajlar okundu olarak işaretlendi'
        });
    } catch (error) {
        console.error('Mark as read error:', error);
        res.status(500).json({
            success: false,
            message: 'İşlem sırasında hata oluştu'
        });
    }
};

// Search messages
exports.searchMessages = async (req, res) => {
    try {
        const { id } = req.params;
        const { q, limit = 50 } = req.query;

        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });
        if (!member) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişiminiz yok' });
        }

        const matches = await findPlaintextMessageMatches({
            conversationId: id,
            query: q,
            include: [{
                model: User,
                as: 'Sender',
                attributes: ['id', 'username', 'display_name']
            }],
            limit
        });

        res.json({
            success: true,
            data: matches.map(({ message: m, plaintext }) => ({
                id: m.id,
                content: plaintext,
                senderId: m.sender_id,
                senderName: m.Sender?.display_name || m.Sender?.username,
                createdAt: m.created_at
            }))
        });
    } catch (error) {
        console.error('Search messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Arama yapılırken hata oluştu'
        });
    }
};

// Pin message
exports.pinMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;

        await Message.update(
            { is_pinned: true, pinned_at: new Date(), pinned_by: req.userId },
            { where: { id: messageId, conversation_id: id } }
        );

        res.json({ success: true, message: 'Mesaj sabitlendi' });
    } catch (error) {
        console.error('Pin message error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Unpin message
exports.unpinMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;

        await Message.update(
            { is_pinned: false, pinned_at: null, pinned_by: null },
            { where: { id: messageId, conversation_id: id } }
        );

        res.json({ success: true, message: 'Sabitleme kaldırıldı' });
    } catch (error) {
        console.error('Unpin message error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Get pinned messages
exports.getPinnedMessages = async (req, res) => {
    try {
        const messages = await Message.findAll({
            where: { conversation_id: req.params.id, is_pinned: true },
            include: [{
                model: User,
                as: 'Sender',
                attributes: ['id', 'username', 'display_name']
            }],
            order: [['pinned_at', 'DESC']]
        });

        res.json({
            success: true,
            data: messages.map(m => ({
                id: m.id,
                content: decryptMessage(m.content),
                senderId: m.sender_id,
                senderName: m.Sender?.display_name || m.Sender?.username,
                pinnedAt: m.pinned_at
            }))
        });
    } catch (error) {
        console.error('Get pinned error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Add reaction
exports.addReaction = async (req, res) => {
    try {
        const { messageId } = req.params;
        const { emoji } = req.body;

        await MessageReaction.findOrCreate({
            where: {
                message_id: messageId,
                user_id: req.userId,
                emoji
            }
        });

        res.json({ success: true, message: 'Tepki eklendi' });
    } catch (error) {
        console.error('Add reaction error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Remove reaction
exports.removeReaction = async (req, res) => {
    try {
        const { messageId, emoji } = req.params;

        await MessageReaction.destroy({
            where: {
                message_id: messageId,
                user_id: req.userId,
                emoji
            }
        });

        res.json({ success: true, message: 'Tepki kaldırıldı' });
    } catch (error) {
        console.error('Remove reaction error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Mute conversation
exports.muteConversation = async (req, res) => {
    try {
        const { until } = req.body;

        await ConversationMember.update(
            { 
                is_muted: true,
                muted_until: until ? new Date(until) : null
            },
            { where: { conversation_id: req.params.id, user_id: req.userId } }
        );

        res.json({ success: true, message: 'Sohbet susturuldu' });
    } catch (error) {
        console.error('Mute error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Unmute conversation
exports.unmuteConversation = async (req, res) => {
    try {
        await ConversationMember.update(
            { is_muted: false, muted_until: null },
            { where: { conversation_id: req.params.id, user_id: req.userId } }
        );

        res.json({ success: true, message: 'Susturma kaldırıldı' });
    } catch (error) {
        console.error('Unmute error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Get conversation media, files and links
exports.getConversationMedia = async (req, res) => {
    try {
        const conversationId = req.params.id;

        // Check membership
        const membership = await ConversationMember.findOne({
            where: { conversation_id: conversationId, user_id: req.userId, left_at: null }
        });

        if (!membership) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişim yetkiniz yok' });
        }

        // Get media (images and videos)
        const mediaMessages = await Message.findAll({
            where: {
                conversation_id: conversationId,
                message_type: { [Op.in]: ['image', 'video'] },
                is_deleted: false
            },
            order: [['created_at', 'DESC']],
            limit: 50
        });

        const media = mediaMessages.map(m => ({
            id: m.id,
            type: m.message_type,
            url: m.file_url,
            createdAt: m.created_at
        }));

        // Get files (documents, audio, etc.)
        const fileMessages = await Message.findAll({
            where: {
                conversation_id: conversationId,
                message_type: { [Op.in]: ['file', 'audio'] },
                is_deleted: false
            },
            order: [['created_at', 'DESC']],
            limit: 50
        });

        const files = fileMessages.map(m => ({
            id: m.id,
            name: m.file_name || 'Dosya',
            size: m.file_size || 0,
            url: m.file_url,
            createdAt: m.created_at
        }));

        // Get links from text messages
        const textMessages = await Message.findAll({
            where: {
                conversation_id: conversationId,
                message_type: 'text',
                is_deleted: false,
                content: { [Op.ne]: null }
            },
            order: [['created_at', 'DESC']],
            limit: 500
        });

        const urlRegex = /(https?:\/\/[^\s]+)/g;
        const links = [];
        textMessages.forEach(m => {
            const decrypted = decryptMessage(m.content);
            const matches = decrypted?.match(urlRegex);
            if (matches) {
                matches.forEach(url => {
                    if (links.length >= 50) return;
                    links.push({
                        id: m.id,
                        url: url,
                        title: '',
                        createdAt: m.created_at
                    });
                });
            }
        });

        res.json({ 
            success: true, 
            media, 
            files, 
            links 
        });
    } catch (error) {
        console.error('Get conversation media error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Star message
exports.starMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;

        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });
        if (!member) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişim yetkiniz yok' });
        }

        await MessageStar.findOrCreate({
            where: { message_id: messageId, user_id: req.userId }
        });

        res.json({ success: true, message: 'Mesaj yıldızlandı' });
    } catch (error) {
        console.error('Star message error:', error);
        res.status(500).json({ success: false, message: 'Yıldızlama başarısız' });
    }
};

// Unstar message
exports.unstarMessage = async (req, res) => {
    try {
        const { id, messageId } = req.params;

        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });
        if (!member) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişim yetkiniz yok' });
        }

        await MessageStar.destroy({
            where: { message_id: messageId, user_id: req.userId }
        });

        res.json({ success: true, message: 'Yıldız kaldırıldı' });
    } catch (error) {
        console.error('Unstar message error:', error);
        res.status(500).json({ success: false, message: 'Yıldız kaldırma başarısız' });
    }
};

// Get starred messages
exports.getStarredMessages = async (req, res) => {
    try {
        const { id } = req.params;

        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });
        if (!member) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişim yetkiniz yok' });
        }

        const stars = await MessageStar.findAll({
            where: { user_id: req.userId },
            include: [{
                model: Message,
                where: { conversation_id: id }
            }],
            order: [['created_at', 'DESC']],
            limit: 100
        });

        res.json({
            success: true,
            data: stars.map(s => ({
                id: s.Message?.id,
                content: decryptMessage(s.Message?.content),
                messageType: s.Message?.message_type,
                createdAt: s.Message?.created_at
            })).filter(Boolean)
        });
    } catch (error) {
        console.error('Get starred messages error:', error);
        res.status(500).json({ success: false, message: 'Yıldızlı mesajlar yüklenemedi' });
    }
};

// Create poll
exports.createPoll = async (req, res) => {
    try {
        const { id } = req.params;
        const { question, options = [], allowMultiple = false, expiresAt } = req.body;
        const cleanedQuestion = sanitizeText(question || '');
        const cleanedOptions = [...new Set(
            (Array.isArray(options) ? options : [])
                .map((option) => sanitizeText(String(option || '').trim()))
                .filter(Boolean)
        )];

        if (!cleanedQuestion || cleanedOptions.length < 2) {
            return res.status(400).json({
                success: false,
                message: 'Anket için en az 2 seçenek gerekli'
            });
        }

        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });
        if (!member) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişim yetkiniz yok' });
        }

        const blockedReason = await sendError(req.userId, id);
        if (blockedReason) {
            return res.status(403).json({ success: false, code: 'SEND_BLOCKED', message: blockedReason });
        }

        const poll = await Poll.create({
            conversation_id: id,
            created_by: req.userId,
            question: cleanedQuestion,
            allow_multiple: !!allowMultiple,
            expires_at: expiresAt ? new Date(expiresAt) : null
        });

        const pollOptions = await PollOption.bulkCreate(
            cleanedOptions.map(opt => ({
                poll_id: poll.id,
                option_text: opt
            }))
        );

        const messagePayload = {
            conversation_id: id,
            sender_id: req.userId,
            content: encryptMessage(cleanedQuestion),
            message_type: 'poll'
        };
        let message;

        try {
            message = await Message.create(messagePayload);
        } catch (messageError) {
            const rawError = String(messageError?.message || '').toLowerCase();
            const shouldFallbackToText = rawError.includes('message_type')
                || rawError.includes('enum')
                || rawError.includes('data truncated');

            if (!shouldFallbackToText) {
                throw messageError;
            }

            console.warn('Poll message type fallback applied:', messageError.message || messageError);
            message = await Message.create({
                ...messagePayload,
                message_type: 'text'
            });
        }

        await poll.update({ message_id: message.id });

        const recipients = await ConversationMember.findAll({
            where: {
                conversation_id: id,
                user_id: { [Op.ne]: req.userId },
                left_at: null
            },
            attributes: ['user_id']
        });

        if (recipients.length > 0) {
            await MessageStatus.bulkCreate(
                recipients.map((recipient) => ({
                    message_id: message.id,
                    user_id: recipient.user_id,
                    status: 'sent'
                }))
            );
        }

        // Update conversation
        await Conversation.update(
            { last_message_at: new Date() },
            { where: { id } }
        );

        try {
            const io = getIO();
            const sender = await User.findByPk(req.userId, {
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            });
            const messageData = {
                id: message.id,
                conversationId: Number(id),
                senderId: req.userId,
                sender: {
                    id: sender?.id || req.userId,
                    username: sender?.username,
                    displayName: sender?.display_name || sender?.username,
                    avatarUrl: sender?.avatar_url
                },
                content: cleanedQuestion,
                messageType: 'poll',
                createdAt: message.created_at,
                status: 'sent',
                poll: {
                    id: poll.id,
                    question: poll.question,
                    allowMultiple: poll.allow_multiple,
                    expiresAt: poll.expires_at,
                    options: pollOptions.map(option => ({
                        id: option.id,
                        text: option.option_text,
                        votes: 0,
                        votedByMe: false
                    }))
                }
            };

            io.to(`conversation:${id}`).emit('message:new', {
                conversationId: Number(id),
                message: messageData
            });

            recipients.forEach((recipient) => {
                io.to(`user:${recipient.user_id}`).emit('notification:message', {
                    conversationId: Number(id),
                    message: messageData
                });
            });
        } catch (socketError) {
            console.warn('Poll socket emit skipped:', socketError.message || socketError);
        }

        res.status(201).json({
            success: true,
            message: 'Anket oluşturuldu',
            data: {
                pollId: poll.id,
                messageId: message.id,
                question: poll.question,
                options: pollOptions.map(o => ({ id: o.id, text: o.option_text }))
            }
        });
    } catch (error) {
        console.error('Create poll error:', error);
        res.status(500).json({ success: false, message: 'Anket oluşturulamadı' });
    }
};

// Vote poll
exports.votePoll = async (req, res) => {
    try {
        const { id, pollId } = req.params;
        const { optionIds = [] } = req.body;
        const poll = await Poll.findOne({ where: { id: pollId, conversation_id: id } });

        if (!poll) {
            return res.status(404).json({ success: false, message: 'Anket bulunamadı' });
        }

        if (poll.expires_at && new Date(poll.expires_at) < new Date()) {
            return res.status(400).json({ success: false, message: 'Anket süresi doldu' });
        }

        const member = await ConversationMember.findOne({
            where: { conversation_id: id, user_id: req.userId, left_at: null }
        });
        if (!member) {
            return res.status(403).json({ success: false, message: 'Bu sohbete erişim yetkiniz yok' });
        }

        const selected = [...new Set(optionIds.map(o => parseInt(o, 10)).filter(Boolean))];
        if (selected.length === 0) {
            return res.status(400).json({ success: false, message: 'Seçim gerekli' });
        }

        const validOptions = await PollOption.findAll({
            where: {
                poll_id: poll.id,
                id: { [Op.in]: selected }
            },
            attributes: ['id']
        });

        if (validOptions.length !== selected.length) {
            return res.status(400).json({ success: false, message: 'Geçersiz anket seçeneği' });
        }

        if (!poll.allow_multiple) {
            await PollVote.destroy({
                where: { poll_id: poll.id, user_id: req.userId }
            });
            const optionId = selected[0];
            await PollVote.findOrCreate({
                where: { poll_id: poll.id, option_id: optionId, user_id: req.userId }
            });
        } else {
            await PollVote.destroy({
                where: { poll_id: poll.id, user_id: req.userId }
            });
            await PollVote.bulkCreate(
                selected.map(optionId => ({
                    poll_id: poll.id,
                    option_id: optionId,
                    user_id: req.userId
                }))
            );
        }

        res.json({ success: true, message: 'Oyunuz kaydedildi' });
    } catch (error) {
        console.error('Vote poll error:', error);
        res.status(500).json({ success: false, message: 'Oy kullanılamadı' });
    }
};
