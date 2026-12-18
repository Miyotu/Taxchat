const { Op } = require('sequelize');
const { 
    Conversation, 
    ConversationMember, 
    GroupRole, 
    MemberRole,
    User,
    PremiumPlan,
    UserSubscription,
    Message,
    InviteLink
} = require('../models');
const { getIO } = require('../socket');
const { logAuditFromRequest } = require('../utils/audit');
const { sanitizeText } = require('../utils/sanitize');
const { getInteractionAssets, normalizeGroupCustomEmoji, safeParseJson } = require('../utils/interactionAssets');
const { normalizePlanKey } = require('../utils/premium');
const rules = require('../utils/moderationRules');
const crypto = require('crypto');
const { scanFile } = require('../utils/virusScan');
const fs = require('fs');
const path = require('path');

const DEFAULT_GROUP_CUSTOM_EMOJI_LIMIT = 10;
const GROUP_CUSTOM_EMOJI_LIMITS = Object.freeze({
    free: 10,
    basic: 20,
    pro: 35,
    ultimate: 60,
    'premium-basic': 20,
    'premium-pro': 35,
    'premium-ultimate': 60
});
const GROUP_CUSTOM_EMOJI_FEATURE_KEYS = [
    'groupCustomEmojiLimit',
    'group_custom_emoji_limit',
    'groupEmojiLimit',
    'group_emoji_limit'
];

function getConversationCustomEmojis(conversation) {
    const parsed = safeParseJson(conversation?.custom_emojis, []);
    return Array.isArray(parsed) ? parsed : [];
}

function getGroupCustomEmojiLimitFromPlan(plan) {
    const features = plan?.features && typeof plan.features === 'object' ? plan.features : {};

    for (const key of GROUP_CUSTOM_EMOJI_FEATURE_KEYS) {
        const parsedValue = Number.parseInt(features[key], 10);
        if (Number.isInteger(parsedValue) && parsedValue > 0) {
            return parsedValue;
        }
    }

    const normalizedTier = normalizePlanKey(plan?.slug || plan?.name || 'free') || 'free';
    return GROUP_CUSTOM_EMOJI_LIMITS[normalizedTier] ?? DEFAULT_GROUP_CUSTOM_EMOJI_LIMIT;
}

async function getActivePremiumPlanForUser(userId) {
    if (!userId) return null;

    const subscription = await UserSubscription.findOne({
        where: {
            user_id: userId,
            status: 'active',
            expires_at: { [Op.gt]: new Date() }
        },
        include: [{ model: PremiumPlan }],
        order: [['expires_at', 'DESC']]
    });

    return subscription?.PremiumPlan || null;
}

async function getGroupOwnerEmojiAccess(groupId) {
    const ownerMember = await ConversationMember.findOne({
        where: {
            conversation_id: groupId,
            role: 'owner',
            left_at: null
        },
        include: [{
            model: User,
            attributes: ['id', 'username', 'display_name']
        }]
    });

    const plan = ownerMember?.user_id ? await getActivePremiumPlanForUser(ownerMember.user_id) : null;
    return {
        owner: ownerMember?.User ? {
            id: ownerMember.User.id,
            username: ownerMember.User.username,
            displayName: ownerMember.User.display_name
        } : null,
        tier: normalizePlanKey(plan?.slug || plan?.name || 'free') || 'free',
        limit: (await rules.groupRules(groupId)).maxEmojis ?? getGroupCustomEmojiLimitFromPlan(plan)
    };
}

function removeFileIfExists(filePath) {
    if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
    }
}

function resolveGroupEmojiLocalPath(imageUrl) {
    if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/media/')) {
        return '';
    }

    return path.join(__dirname, '../../uploads/media', path.basename(imageUrl));
}

async function ensureUniqueCustomEmojiShortcode(shortcode) {
    const normalizedShortcode = String(shortcode || '').trim().toLowerCase();
    if (!normalizedShortcode) {
        return false;
    }

    const assets = await getInteractionAssets();
    return !assets.emojis.some((emoji) => String(emoji?.shortcode || '').toLowerCase() === normalizedShortcode);
}

// Get user's max group members based on subscription
async function getMaxGroupMembers(userId) {
    const subscription = await UserSubscription.findOne({
        where: { 
            user_id: userId, 
            status: 'active',
            expires_at: { [Op.gt]: new Date() }
        },
        include: [{ model: PremiumPlan }]
    });

    if (subscription?.PremiumPlan) {
        return subscription.PremiumPlan.max_group_members;
    }
    
    // Default free plan limit
    return 10;
}

// Create group
exports.createGroup = async (req, res) => {
    try {
        const { name, description, memberIds = [] } = req.body;
        const safeName = sanitizeText(name);
        const safeDescription = sanitizeText(description);

        const notAllowed = await rules.creationError('groups', req.userId);
        if (notAllowed) return res.status(403).json({ success: false, message: notAllowed });

        const maxMembers = await getMaxGroupMembers(req.userId);

        // Check member limit
        if (memberIds.length + 1 > maxMembers && maxMembers !== -1) {
            return res.status(400).json({
                success: false,
                message: `Maksimum ${maxMembers} üye ekleyebilirsiniz. Premium'a yükseltin.`
            });
        }

        // Create group
        const group = await Conversation.create({
            type: 'group',
            name: safeName,
            description: safeDescription,
            created_by: req.userId,
            max_members: maxMembers,
            is_shareable: false,
            custom_emojis: []
        });

        // Add creator as owner
        await ConversationMember.create({
            conversation_id: group.id,
            user_id: req.userId,
            role: 'owner'
        });

        // Add other members
        if (memberIds.length > 0) {
            await ConversationMember.bulkCreate(
                memberIds.map(userId => ({
                    conversation_id: group.id,
                    user_id: userId,
                    role: 'member'
                }))
            );
        }

        // Create default role
        await GroupRole.create({
            conversation_id: group.id,
            name: 'Üye',
            color: '#808080',
            is_default: true,
            permissions: {
                send_messages: true,
                delete_messages: false,
                kick_members: false,
                ban_members: false,
                manage_roles: false,
                manage_group: false,
                invite_members: true,
                pin_messages: false,
                start_voice_call: true,
                start_video_call: true,
                share_screen: true,
                share_files: true
            }
        });

        // Create system message
        await Message.create({
            conversation_id: group.id,
            sender_id: req.userId,
            content: 'Grup oluşturuldu',
            message_type: 'system'
        });

        // Socket ile eklenen üyelere bildirim gönder
        try {
            const io = getIO();
            
            // Her üyeye gruba eklendiğini bildir
            memberIds.forEach(memberId => {
                io.to(`user:${memberId}`).emit('group:joined', {
                    conversationId: group.id,
                    groupName: group.name
                });
            });
        } catch (socketError) {
            console.error('Socket notification error:', socketError);
        }

        await logAuditFromRequest(req, 'group.create', {
            targetType: 'conversation',
            targetId: group.id
        });

        res.status(201).json({
            success: true,
            message: 'Grup oluşturuldu',
            data: {
                id: group.id,
                name: group.name,
                description: group.description,
                memberCount: memberIds.length + 1
            }
        });
    } catch (error) {
        console.error('Create group error:', error);
        res.status(500).json({
            success: false,
            message: 'Grup oluşturulurken hata oluştu'
        });
    }
};

// Get group info
exports.getGroup = async (req, res) => {
    try {
        const group = await Conversation.findOne({
            where: { id: req.params.id, type: 'group' },
            include: [{
                model: ConversationMember,
                where: { left_at: null },
                include: [{
                    model: User,
                    attributes: ['id', 'username', 'display_name', 'avatar_url', 'status']
                }]
            }]
        });

        if (!group) {
            return res.status(404).json({
                success: false,
                message: 'Grup bulunamadı'
            });
        }

        const ownerEmojiAccess = await getGroupOwnerEmojiAccess(group.id);
        const customEmojis = getConversationCustomEmojis(group)
            .map((item, index) => normalizeGroupCustomEmoji(item, group, index))
            .filter(Boolean);

        res.json({
            success: true,
            data: {
                id: group.id,
                name: group.name,
                description: group.description,
                avatarUrl: group.avatar_url,
                memberCount: group.ConversationMembers.length,
                maxMembers: group.max_members,
                isShareable: !!group.is_shareable,
                createdAt: group.created_at,
                customEmojis,
                customEmojiCount: customEmojis.length,
                customEmojiLimit: ownerEmojiAccess.limit,
                customEmojiOwnerTier: ownerEmojiAccess.tier,
                customEmojiOwner: ownerEmojiAccess.owner
            }
        });
    } catch (error) {
        console.error('Get group error:', error);
        res.status(500).json({
            success: false,
            message: 'Grup yüklenirken hata oluştu'
        });
    }
};

// Update group
exports.updateGroup = async (req, res) => {
    try {
        const { name, description, isShareable } = req.body;

        // Check permission
        const member = await ConversationMember.findOne({
            where: { 
                conversation_id: req.params.id, 
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için yetkiniz yok'
            });
        }

        const updateData = {};
        if (name !== undefined) {
            updateData.name = sanitizeText(name);
        }
        if (description !== undefined) {
            updateData.description = sanitizeText(description);
        }
        if (isShareable !== undefined) {
            updateData.is_shareable = !!isShareable;
        }

        await Conversation.update(updateData, { where: { id: req.params.id } });

        await logAuditFromRequest(req, 'group.update', {
            targetType: 'conversation',
            targetId: req.params.id,
            metadata: {
                fields: Object.keys(updateData)
            }
        });

        res.json({
            success: true,
            message: 'Grup güncellendi',
            data: {
                isShareable: updateData.is_shareable
            }
        });
    } catch (error) {
        console.error('Update group error:', error);
        res.status(500).json({
            success: false,
            message: 'Grup güncellenirken hata oluştu'
        });
    }
};

// Update group avatar
exports.updateAvatar = async (req, res) => {
    try {
        const member = await ConversationMember.findOne({
            where: {
                conversation_id: req.params.id,
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için yetkiniz yok'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Dosya yüklenmedi'
            });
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

        const avatarUrl = `/avatars/${req.file.filename}`;
        await Conversation.update(
            { avatar_url: avatarUrl },
            { where: { id: req.params.id } }
        );

        await logAuditFromRequest(req, 'group.avatar_update', {
            targetType: 'conversation',
            targetId: req.params.id,
            metadata: scanResult
        });

        res.json({
            success: true,
            message: 'Grup fotoğrafı güncellendi',
            data: { avatarUrl }
        });
    } catch (error) {
        console.error('Update avatar error:', error);
        res.status(500).json({
            success: false,
            message: 'Fotoğraf güncellenirken hata oluştu'
        });
    }
};

// Add group custom emoji
exports.addCustomEmoji = async (req, res) => {
    try {
        const groupId = req.params.id;
        const manager = await ConversationMember.findOne({
            where: {
                conversation_id: groupId,
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!manager) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için yetkiniz yok'
            });
        }

        const group = await Conversation.findOne({
            where: {
                id: groupId,
                type: 'group',
                is_active: true
            },
            attributes: ['id', 'name', 'custom_emojis']
        });

        if (!group) {
            return res.status(404).json({
                success: false,
                message: 'Grup bulunamadı'
            });
        }

        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Emoji görseli yüklenmedi'
            });
        }

        if (!String(req.file.mimetype || '').startsWith('image/')) {
            removeFileIfExists(req.file.path);
            return res.status(400).json({
                success: false,
                message: 'Sadece görsel dosyaları emoji olarak yüklenebilir'
            });
        }

        const currentEmojis = getConversationCustomEmojis(group);
        const ownerEmojiAccess = await getGroupOwnerEmojiAccess(groupId);
        if (currentEmojis.length >= ownerEmojiAccess.limit) {
            removeFileIfExists(req.file.path);
            return res.status(400).json({
                success: false,
                message: `Bu grup en fazla ${ownerEmojiAccess.limit} özel emoji tutabilir`
            });
        }

        const scanResult = await scanFile(req.file.path);
        if (scanResult.status === 'infected') {
            removeFileIfExists(req.file.path);
            return res.status(400).json({
                success: false,
                message: 'Dosya güvenlik taramasından geçemedi'
            });
        }

        const sanitizedName = sanitizeText(req.body.name || path.parse(req.file.originalname || '').name || '').trim();
        const rawShortcode = String(req.body.shortcode || sanitizedName || path.parse(req.file.originalname || '').name || '').trim();
        const emoji = normalizeGroupCustomEmoji({
            id: `group_${groupId}_${crypto.randomUUID()}`,
            name: sanitizedName || rawShortcode,
            shortcode: rawShortcode,
            imageUrl: `/media/${req.file.filename}`
        }, group, currentEmojis.length);

        if (!emoji) {
            removeFileIfExists(req.file.path);
            return res.status(400).json({
                success: false,
                message: 'Geçerli bir emoji adı veya shortcode girin'
            });
        }

        const isShortcodeUnique = await ensureUniqueCustomEmojiShortcode(emoji.shortcode);
        if (!isShortcodeUnique) {
            removeFileIfExists(req.file.path);
            return res.status(400).json({
                success: false,
                message: 'Bu shortcode zaten başka bir emoji tarafından kullanılıyor'
            });
        }

        const nextEmojis = [
            {
                id: emoji.id,
                name: emoji.name,
                shortcode: emoji.shortcode,
                unicode: emoji.unicode || '',
                imageUrl: emoji.imageUrl,
                createdAt: new Date().toISOString(),
                createdBy: req.userId
            },
            ...currentEmojis
        ];

        await group.update({ custom_emojis: nextEmojis });

        await logAuditFromRequest(req, 'group.custom_emoji_add', {
            targetType: 'conversation',
            targetId: groupId,
            metadata: {
                emojiId: emoji.id,
                shortcode: emoji.shortcode,
                scan: scanResult
            }
        });

        res.status(201).json({
            success: true,
            message: 'Grup emojisi eklendi',
            data: {
                emoji,
                count: nextEmojis.length,
                limit: ownerEmojiAccess.limit
            }
        });
    } catch (error) {
        console.error('Add group custom emoji error:', error);
        if (req.file?.path) {
            removeFileIfExists(req.file.path);
        }
        res.status(500).json({
            success: false,
            message: 'Grup emojisi eklenirken hata oluştu'
        });
    }
};

// Remove group custom emoji
exports.removeCustomEmoji = async (req, res) => {
    try {
        const groupId = req.params.id;
        const { emojiId } = req.params;

        const manager = await ConversationMember.findOne({
            where: {
                conversation_id: groupId,
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!manager) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için yetkiniz yok'
            });
        }

        const group = await Conversation.findOne({
            where: {
                id: groupId,
                type: 'group',
                is_active: true
            },
            attributes: ['id', 'name', 'custom_emojis']
        });

        if (!group) {
            return res.status(404).json({
                success: false,
                message: 'Grup bulunamadı'
            });
        }

        const currentEmojis = getConversationCustomEmojis(group);
        const removedEmoji = currentEmojis.find((item) => String(item?.id) === String(emojiId));
        if (!removedEmoji) {
            return res.status(404).json({
                success: false,
                message: 'Emoji bulunamadı'
            });
        }

        const nextEmojis = currentEmojis.filter((item) => String(item?.id) !== String(emojiId));
        await group.update({ custom_emojis: nextEmojis });
        removeFileIfExists(resolveGroupEmojiLocalPath(removedEmoji.imageUrl));

        await logAuditFromRequest(req, 'group.custom_emoji_remove', {
            targetType: 'conversation',
            targetId: groupId,
            metadata: {
                emojiId,
                shortcode: removedEmoji.shortcode
            }
        });

        const ownerEmojiAccess = await getGroupOwnerEmojiAccess(groupId);
        res.json({
            success: true,
            message: 'Grup emojisi kaldırıldı',
            data: {
                count: nextEmojis.length,
                limit: ownerEmojiAccess.limit
            }
        });
    } catch (error) {
        console.error('Remove group custom emoji error:', error);
        res.status(500).json({
            success: false,
            message: 'Grup emojisi kaldırılırken hata oluştu'
        });
    }
};

// Delete group
exports.deleteGroup = async (req, res) => {
    try {
        // Check if owner
        const member = await ConversationMember.findOne({
            where: { 
                conversation_id: req.params.id, 
                user_id: req.userId,
                role: 'owner',
                left_at: null
            }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Sadece grup sahibi grubu silebilir'
            });
        }

        const group = await Conversation.findByPk(req.params.id, {
            attributes: ['id', 'custom_emojis']
        });

        await Conversation.update(
            { is_active: false },
            { where: { id: req.params.id } }
        );

        getConversationCustomEmojis(group).forEach((emoji) => {
            removeFileIfExists(resolveGroupEmojiLocalPath(emoji.imageUrl));
        });

        await logAuditFromRequest(req, 'group.delete', {
            targetType: 'conversation',
            targetId: req.params.id
        });

        res.json({
            success: true,
            message: 'Grup silindi'
        });
    } catch (error) {
        console.error('Delete group error:', error);
        res.status(500).json({
            success: false,
            message: 'Grup silinirken hata oluştu'
        });
    }
};

// Get members
exports.getMembers = async (req, res) => {
    try {
        const members = await ConversationMember.findAll({
            where: { conversation_id: req.params.id, left_at: null },
            include: [
                {
                    model: User,
                    attributes: ['id', 'username', 'display_name', 'avatar_url', 'status', 'last_seen']
                },
                {
                    model: MemberRole,
                    include: [{ model: GroupRole }]
                }
            ],
            order: [['role', 'ASC'], ['joined_at', 'ASC']]
        });

        res.json({
            success: true,
            data: members.map(m => ({
                id: m.id,
                userId: m.user_id,
                role: m.role,
                user: m.User?.toPublicJSON(),
                customRoles: m.MemberRoles?.map(mr => ({
                    id: mr.GroupRole.id,
                    name: mr.GroupRole.name,
                    color: mr.GroupRole.color
                })),
                joinedAt: m.joined_at
            }))
        });
    } catch (error) {
        console.error('Get members error:', error);
        res.status(500).json({
            success: false,
            message: 'Üyeler yüklenirken hata oluştu'
        });
    }
};

// Add member
exports.addMember = async (req, res) => {
    try {
        const { userId } = req.body;
        const groupId = req.params.id;

        // Check permission
        const requester = await ConversationMember.findOne({
            where: { 
                conversation_id: groupId, 
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin', 'moderator'] },
                left_at: null
            }
        });

        if (!requester) {
            return res.status(403).json({
                success: false,
                message: 'Üye ekleme yetkiniz yok'
            });
        }

        const joinError = await rules.groupJoinError(groupId);
        if (joinError) return res.status(403).json({ success: false, message: joinError });

        // Check member limit
        const group = await Conversation.findByPk(groupId);
        const memberCount = await ConversationMember.count({
            where: { conversation_id: groupId, left_at: null }
        });

        if (group.max_members !== -1 && memberCount >= group.max_members) {
            return res.status(400).json({
                success: false,
                message: 'Grup üye limitine ulaştı'
            });
        }

        if (require('../utils/serverBot').isBotUser(userId)) {
            return res.status(400).json({ success: false, message: 'Bot gruplara eklenemez' });
        }

        // Check if already member
        const existing = await ConversationMember.findOne({
            where: { conversation_id: groupId, user_id: userId }
        });

        if (existing) {
            if (existing.left_at) {
                await existing.update({ left_at: null, role: 'member' });
            } else {
                return res.status(400).json({
                    success: false,
                    message: 'Kullanıcı zaten grupta'
                });
            }
        } else {
            await ConversationMember.create({
                conversation_id: groupId,
                user_id: userId,
                role: 'member'
            });
        }

        // System message
        const newMember = await User.findByPk(userId);
        await Message.create({
            conversation_id: groupId,
            sender_id: req.userId,
            content: `${newMember.display_name || newMember.username} gruba eklendi`,
            message_type: 'system'
        });

        // Socket ile yeni üyeye ve diğer üyelere bildirim gönder
        try {
            const io = getIO();
            
            // Yeni üyeye gruba eklendiğini bildir
            io.to(`user:${userId}`).emit('group:joined', {
                conversationId: groupId,
                groupName: group.name
            });
            
            // Grup odasına yeni üye bilgisi gönder
            io.to(`conversation:${groupId}`).emit('group:member-added', {
                conversationId: groupId,
                member: {
                    userId: newMember.id,
                    username: newMember.username,
                    displayName: newMember.display_name,
                    avatarUrl: newMember.avatar_url
                }
            });
        } catch (socketError) {
            console.error('Socket notification error:', socketError);
        }

        res.json({
            success: true,
            message: 'Üye eklendi'
        });
    } catch (error) {
        console.error('Add member error:', error);
        res.status(500).json({
            success: false,
            message: 'Üye eklenirken hata oluştu'
        });
    }
};

// Remove member
exports.removeMember = async (req, res) => {
    try {
        const { userId } = req.params;
        const groupId = req.params.id;

        // Check permission
        const requester = await ConversationMember.findOne({
            where: { 
                conversation_id: groupId, 
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!requester) {
            return res.status(403).json({
                success: false,
                message: 'Üye çıkarma yetkiniz yok'
            });
        }

        // Cannot remove owner
        const target = await ConversationMember.findOne({
            where: { conversation_id: groupId, user_id: userId, left_at: null }
        });

        if (target?.role === 'owner') {
            return res.status(403).json({
                success: false,
                message: 'Grup sahibi çıkarılamaz'
            });
        }

        await ConversationMember.update(
            { left_at: new Date() },
            { where: { conversation_id: groupId, user_id: userId } }
        );

        res.json({
            success: true,
            message: 'Üye çıkarıldı'
        });
    } catch (error) {
        console.error('Remove member error:', error);
        res.status(500).json({
            success: false,
            message: 'Üye çıkarılırken hata oluştu'
        });
    }
};

// Leave group
exports.leaveGroup = async (req, res) => {
    try {
        const member = await ConversationMember.findOne({
            where: { 
                conversation_id: req.params.id, 
                user_id: req.userId,
                left_at: null
            }
        });

        if (!member) {
            return res.status(404).json({
                success: false,
                message: 'Grupta değilsiniz'
            });
        }

        if (member.role === 'owner') {
            return res.status(400).json({
                success: false,
                message: 'Gruptan ayrılmadan önce sahipliği devretmelisiniz'
            });
        }

        await member.update({ left_at: new Date() });

        res.json({
            success: true,
            message: 'Gruptan ayrıldınız'
        });
    } catch (error) {
        console.error('Leave group error:', error);
        res.status(500).json({
            success: false,
            message: 'Gruptan ayrılırken hata oluştu'
        });
    }
};

// Transfer ownership
exports.transferOwnership = async (req, res) => {
    try {
        const { userId } = req.body;
        const groupId = req.params.id;

        // Check if owner
        const owner = await ConversationMember.findOne({
            where: { 
                conversation_id: groupId, 
                user_id: req.userId,
                role: 'owner',
                left_at: null
            }
        });

        if (!owner) {
            return res.status(403).json({
                success: false,
                message: 'Sadece grup sahibi sahipliği devredebilir'
            });
        }

        // Update roles
        await ConversationMember.update(
            { role: 'admin' },
            { where: { conversation_id: groupId, user_id: req.userId } }
        );

        await ConversationMember.update(
            { role: 'owner' },
            { where: { conversation_id: groupId, user_id: userId } }
        );

        await Conversation.update(
            { created_by: userId },
            { where: { id: groupId } }
        );

        res.json({
            success: true,
            message: 'Sahiplik devredildi'
        });
    } catch (error) {
        console.error('Transfer ownership error:', error);
        res.status(500).json({
            success: false,
            message: 'Sahiplik devredilirken hata oluştu'
        });
    }
};

// ==================== CUSTOM ROLES ====================

// Get roles
exports.getRoles = async (req, res) => {
    try {
        const roles = await GroupRole.findAll({
            where: { conversation_id: req.params.id },
            order: [['position', 'DESC'], ['created_at', 'ASC']]
        });

        res.json({
            success: true,
            data: roles.map(r => ({
                id: r.id,
                name: r.name,
                color: r.color,
                position: r.position,
                permissions: r.permissions,
                isDefault: r.is_default
            }))
        });
    } catch (error) {
        console.error('Get roles error:', error);
        res.status(500).json({
            success: false,
            message: 'Roller yüklenirken hata oluştu'
        });
    }
};

// Create role
exports.createRole = async (req, res) => {
    try {
        const { name, color, permissions } = req.body;

        // Check permission
        const member = await ConversationMember.findOne({
            where: { 
                conversation_id: req.params.id, 
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Rol oluşturma yetkiniz yok'
            });
        }

        const highestPosition = await GroupRole.max('position', {
            where: { conversation_id: req.params.id }
        });

        const role = await GroupRole.create({
            conversation_id: req.params.id,
            name,
            color: color || '#ffffff',
            position: (highestPosition || 0) + 1,
            permissions: permissions || {}
        });

        res.status(201).json({
            success: true,
            message: 'Rol oluşturuldu',
            data: {
                id: role.id,
                name: role.name,
                color: role.color,
                permissions: role.permissions
            }
        });
    } catch (error) {
        console.error('Create role error:', error);
        res.status(500).json({
            success: false,
            message: 'Rol oluşturulurken hata oluştu'
        });
    }
};

// Update role
exports.updateRole = async (req, res) => {
    try {
        const { roleId } = req.params;
        const { name, color, permissions, position } = req.body;

        const role = await GroupRole.findOne({
            where: { id: roleId, conversation_id: req.params.id }
        });

        if (!role) {
            return res.status(404).json({
                success: false,
                message: 'Rol bulunamadı'
            });
        }

        if (role.is_default) {
            return res.status(400).json({
                success: false,
                message: 'Varsayılan rol düzenlenemez'
            });
        }

        await role.update({
            name: name || role.name,
            color: color || role.color,
            permissions: permissions || role.permissions,
            position: position !== undefined ? position : role.position
        });

        res.json({
            success: true,
            message: 'Rol güncellendi'
        });
    } catch (error) {
        console.error('Update role error:', error);
        res.status(500).json({
            success: false,
            message: 'Rol güncellenirken hata oluştu'
        });
    }
};

// Delete role
exports.deleteRole = async (req, res) => {
    try {
        const { roleId } = req.params;

        const role = await GroupRole.findOne({
            where: { id: roleId, conversation_id: req.params.id }
        });

        if (!role) {
            return res.status(404).json({
                success: false,
                message: 'Rol bulunamadı'
            });
        }

        if (role.is_default) {
            return res.status(400).json({
                success: false,
                message: 'Varsayılan rol silinemez'
            });
        }

        await role.destroy();

        res.json({
            success: true,
            message: 'Rol silindi'
        });
    } catch (error) {
        console.error('Delete role error:', error);
        res.status(500).json({
            success: false,
            message: 'Rol silinirken hata oluştu'
        });
    }
};

// Assign role to member
exports.assignRole = async (req, res) => {
    try {
        const { userId } = req.params;
        const { roleId } = req.body;
        const groupId = req.params.id;

        const member = await ConversationMember.findOne({
            where: { conversation_id: groupId, user_id: userId, left_at: null }
        });

        if (!member) {
            return res.status(404).json({
                success: false,
                message: 'Üye bulunamadı'
            });
        }

        await MemberRole.findOrCreate({
            where: { member_id: member.id, role_id: roleId },
            defaults: { assigned_by: req.userId }
        });

        res.json({
            success: true,
            message: 'Rol atandı'
        });
    } catch (error) {
        console.error('Assign role error:', error);
        res.status(500).json({
            success: false,
            message: 'Rol atanırken hata oluştu'
        });
    }
};

// Remove role from member
exports.removeRole = async (req, res) => {
    try {
        const { userId, roleId } = req.params;
        const groupId = req.params.id;

        const member = await ConversationMember.findOne({
            where: { conversation_id: groupId, user_id: userId, left_at: null }
        });

        if (!member) {
            return res.status(404).json({
                success: false,
                message: 'Üye bulunamadı'
            });
        }

        await MemberRole.destroy({
            where: { member_id: member.id, role_id: roleId }
        });

        res.json({
            success: true,
            message: 'Rol kaldırıldı'
        });
    } catch (error) {
        console.error('Remove role error:', error);
        res.status(500).json({
            success: false,
            message: 'Rol kaldırılırken hata oluştu'
        });
    }
};

// Update member role (promote/demote)
exports.updateMemberRole = async (req, res) => {
    try {
        const { userId } = req.params;
        const { role } = req.body;
        const groupId = req.params.id;

        // Check permission
        const requester = await ConversationMember.findOne({
            where: { 
                conversation_id: groupId, 
                user_id: req.userId,
                role: 'owner',
                left_at: null
            }
        });

        if (!requester) {
            return res.status(403).json({
                success: false,
                message: 'Sadece grup sahibi üye rollerini değiştirebilir'
            });
        }

        await ConversationMember.update(
            { role },
            { where: { conversation_id: groupId, user_id: userId } }
        );

        res.json({
            success: true,
            message: 'Üye rolü güncellendi'
        });
    } catch (error) {
        console.error('Update member role error:', error);
        res.status(500).json({
            success: false,
            message: 'Rol güncellenirken hata oluştu'
        });
    }
};

// Create invite link
exports.createInviteLink = async (req, res) => {
    try {
        const groupId = req.params.id;
        const { expiresInMinutes, maxUses, singleUse } = req.body || {};

        const member = await ConversationMember.findOne({
            where: {
                conversation_id: groupId,
                user_id: req.userId,
                role: { [Op.in]: ['owner', 'admin'] },
                left_at: null
            }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için yetkiniz yok'
            });
        }

        const joinError = await rules.groupJoinError(groupId);
        if (joinError) return res.status(403).json({ success: false, message: joinError });

        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = expiresInMinutes ? new Date(Date.now() + parseInt(expiresInMinutes, 10) * 60 * 1000) : null;

        const invite = await InviteLink.create({
            conversation_id: groupId,
            created_by: req.userId,
            token,
            expires_at: expiresAt,
            max_uses: maxUses ? parseInt(maxUses, 10) : null,
            single_use: !!singleUse
        });

        await logAuditFromRequest(req, 'group.invite_create', {
            targetType: 'conversation',
            targetId: groupId,
            metadata: { inviteId: invite.id }
        });

        res.status(201).json({
            success: true,
            message: 'Davet linki oluşturuldu',
            data: {
                token: invite.token,
                expiresAt: invite.expires_at,
                maxUses: invite.max_uses,
                singleUse: invite.single_use
            }
        });
    } catch (error) {
        console.error('Create invite link error:', error);
        res.status(500).json({
            success: false,
            message: 'Davet linki oluşturulamadı'
        });
    }
};

// Join group with invite link
exports.joinWithInvite = async (req, res) => {
    try {
        const { token } = req.params;
        const invite = await InviteLink.findOne({ where: { token } });

        if (!invite || invite.revoked_at) {
            return res.status(404).json({
                success: false,
                message: 'Davet linki bulunamadı'
            });
        }

        if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
            return res.status(400).json({
                success: false,
                message: 'Davet linki süresi doldu'
            });
        }

        if (invite.max_uses !== null && invite.uses_count >= invite.max_uses) {
            return res.status(400).json({
                success: false,
                message: 'Davet linki kullanım limiti doldu'
            });
        }

        if (invite.single_use && invite.uses_count >= 1) {
            return res.status(400).json({
                success: false,
                message: 'Bu davet linki tek kullanımlıktır'
            });
        }

        const existing = await ConversationMember.findOne({
            where: { conversation_id: invite.conversation_id, user_id: req.userId, left_at: null }
        });
        if (existing) {
            return res.json({
                success: true,
                message: 'Zaten bu gruptasınız',
                data: { conversationId: invite.conversation_id }
            });
        }

        const joinError = await rules.groupJoinError(invite.conversation_id);
        if (joinError) return res.status(403).json({ success: false, message: joinError });

        // Someone who left earlier still has a row.
        const [membership, isNew] = await ConversationMember.findOrCreate({
            where: { conversation_id: invite.conversation_id, user_id: req.userId },
            defaults: { role: 'member' }
        });
        if (!isNew) await membership.update({ left_at: null, role: 'member' });

        await InviteLink.update({
            uses_count: invite.uses_count + 1,
            last_used_at: new Date()
        }, { where: { id: invite.id } });

        await logAuditFromRequest(req, 'group.invite_used', {
            targetType: 'conversation',
            targetId: invite.conversation_id,
            metadata: { inviteId: invite.id }
        });

        res.json({
            success: true,
            message: 'Gruba katıldınız',
            data: { conversationId: invite.conversation_id }
        });
    } catch (error) {
        console.error('Join with invite error:', error);
        res.status(500).json({
            success: false,
            message: 'Gruba katılırken hata oluştu'
        });
    }
};

exports.getSharePreview = async (req, res) => {
    try {
        const group = await Conversation.findOne({
            where: { id: req.params.id, type: 'group', is_active: true }
        });
        if (!group) {
            return res.status(404).json({ success: false, message: 'Grup bulunamadı' });
        }

        const members = await ConversationMember.findAll({
            where: { conversation_id: group.id, left_at: null },
            attributes: ['user_id'],
            include: [{ model: User, attributes: ['id', 'status'] }]
        });
        const isMember = members.some((member) => Number(member.user_id) === Number(req.userId));
        if (!isMember && !group.is_shareable) {
            return res.status(403).json({ success: false, message: 'Bu grup paylaşım üzerinden katılıma kapalı' });
        }

        const { isUserOnline } = require('../socket/statusHandler');
        const onlineCount = members.filter((member) => (
            ['online', 'away', 'busy'].includes(member.User?.status) && isUserOnline(member.user_id)
        )).length;

        res.json({
            success: true,
            data: {
                id: group.id,
                name: group.name,
                description: group.description || '',
                avatarUrl: group.avatar_url || null,
                memberCount: members.length,
                maxMembers: group.max_members,
                onlineCount,
                isShareable: !!group.is_shareable,
                isMember
            }
        });
    } catch (error) {
        console.error('Get share preview error:', error);
        res.status(500).json({ success: false, message: 'Grup bilgisi yüklenemedi' });
    }
};

exports.joinSharedGroup = async (req, res) => {
    try {
        const groupId = req.params.id;
        const group = await Conversation.findOne({
            where: {
                id: groupId,
                type: 'group',
                is_active: true
            }
        });

        if (!group) {
            return res.status(404).json({
                success: false,
                message: 'Grup bulunamadı'
            });
        }

        if (!group.is_shareable) {
            return res.status(403).json({
                success: false,
                message: 'Bu grup paylaşım üzerinden katılıma kapalı'
            });
        }

        const existing = await ConversationMember.findOne({
            where: {
                conversation_id: groupId,
                user_id: req.userId,
                left_at: null
            }
        });

        if (existing) {
            return res.json({
                success: true,
                message: 'Zaten bu gruptasınız',
                data: { conversationId: groupId }
            });
        }

        const joinError = await rules.groupJoinError(groupId);
        if (joinError) return res.status(403).json({ success: false, message: joinError });

        const memberCount = await ConversationMember.count({
            where: {
                conversation_id: groupId,
                left_at: null
            }
        });

        if (group.max_members !== -1 && memberCount >= group.max_members) {
            return res.status(400).json({
                success: false,
                message: 'Grup üye limitine ulaştı'
            });
        }

        const previousMembership = await ConversationMember.findOne({
            where: {
                conversation_id: groupId,
                user_id: req.userId
            }
        });

        if (previousMembership) {
            await previousMembership.update({
                left_at: null,
                role: 'member'
            });
        } else {
            await ConversationMember.create({
                conversation_id: groupId,
                user_id: req.userId,
                role: 'member'
            });
        }

        const joiningUser = await User.findByPk(req.userId, {
            attributes: ['id', 'username', 'display_name', 'avatar_url']
        });

        await Message.create({
            conversation_id: groupId,
            sender_id: req.userId,
            content: `${joiningUser?.display_name || joiningUser?.username || 'Bir kullanıcı'} paylaşılan kart üzerinden gruba katıldı`,
            message_type: 'system'
        });

        try {
            const io = getIO();
            io.to(`user:${req.userId}`).emit('group:joined', {
                conversationId: groupId,
                groupName: group.name
            });
            io.to(`conversation:${groupId}`).emit('group:member-added', {
                conversationId: groupId,
                member: {
                    userId: joiningUser?.id,
                    username: joiningUser?.username,
                    displayName: joiningUser?.display_name,
                    avatarUrl: joiningUser?.avatar_url
                }
            });
        } catch (socketError) {
            console.error('Socket notification error:', socketError);
        }

        await logAuditFromRequest(req, 'group.share_join', {
            targetType: 'conversation',
            targetId: groupId
        });

        res.json({
            success: true,
            message: 'Gruba katıldınız',
            data: { conversationId: groupId }
        });
    } catch (error) {
        console.error('Join shared group error:', error);
        res.status(500).json({
            success: false,
            message: 'Gruba katılırken hata oluştu'
        });
    }
};
