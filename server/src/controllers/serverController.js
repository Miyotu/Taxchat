const fs = require('fs');
const sanitizeHtml = require('sanitize-html');
const { Op } = require('sequelize');
const { scanFile } = require('../utils/virusScan');
const {
    CommunityServer,
    ServerChannel,
    ServerMember,
    ServerMessage,
    ServerCategory,
    ServerRole,
    ServerEmoji,
    ServerAuditLog,
    ServerInvite,
    ServerBan,
    ServerBot,
    ServerChannelRead,
    ServerMessageReaction,
    UserReport,
    User
} = require('../models');
const {
    parseJson,
    cleanPermissions,
    updatedPermissions,
    roleIdsOf,
    permissionsOf,
    canManageRole,
    overwritesOf,
    cleanOverwrites,
    channelAccess,
    timeoutOf,
    channelAudience,
    revalidateRooms,
    parseMentions,
    isMentioned,
    notificationsOf,
    shouldNotify,
    unreadFor,
    markRead
} = require('../utils/serverAccess');
const crypto = require('crypto');
const { muteError } = require('../utils/accountState');
const bot = require('../utils/serverBot');
const guard = require('../utils/botGuard');
const { creationError, serverRules, serverJoinError } = require('../utils/moderationRules');

const USER_FIELDS = ['id', 'username', 'display_name', 'avatar_url', 'status', 'is_bot'];

const MESSAGE_TYPES = new Set(['text', 'image', 'video', 'audio', 'file', 'sticker', 'gif']);

function isOnline(userId) {
    try {
        return require('../socket/statusHandler').isUserOnline(userId);
    } catch (_error) {
        return false;
    }
}

function cleanColor(value) {
    const color = String(value || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(color) ? color : null;
}

async function audit(serverId, userId, action, targetType, targetId, metadata) {
    try {
        await ServerAuditLog.create({
            server_id: serverId,
            user_id: userId,
            action,
            target_type: targetType || null,
            target_id: targetId || null,
            metadata: metadata || null
        });
    } catch (error) {
        console.error('Audit log error:', error.message);
    }
}

// Sends an event to every member of a server (each user's personal room).
async function emitToServer(serverId, event, payload) {
    try {
        const { getIO } = require('../socket');
        const io = getIO();
        const rows = await ServerMember.findAll({ where: { server_id: serverId }, attributes: ['user_id'] });
        rows.forEach((row) => io.to(`user:${row.user_id}`).emit(event, payload));
    } catch (_error) {
        // Sockets unavailable.
    }
}

// A member as clients see them: the server nickname and avatar win over the account's.
function publicMember(entry) {
    if (!entry?.User) return null;
    const account = publicUser(entry.User);
    return {
        role: entry.role,
        roleIds: roleIdsOf(entry),
        joinedAt: entry.created_at || entry.createdAt || entry.joined_at || null,
        isOnline: (account.isBot || isOnline(account.id)) && account.status !== 'invisible' && account.status !== 'offline',
        nickname: entry.nickname || null,
        serverAvatarUrl: entry.avatar_url || null,
        globalName: account.displayName,
        timeoutUntil: timeoutOf(entry),
        voiceMuted: !!entry.voice_muted,
        user: { ...account, displayName: entry.nickname || account.displayName, avatarUrl: entry.avatar_url || account.avatarUrl }
    };
}

async function announceMember(serverId, userId, event = 'server:member-joined') {
    const entry = await ServerMember.findOne({
        where: { server_id: serverId, user_id: userId },
        include: [{ model: User, attributes: USER_FIELDS }]
    });
    const member = publicMember(entry);
    if (member) await emitToServer(serverId, event, { serverId: Number(serverId), member });
    return member;
}

// Takes someone out of a server (leave, kick, ban) and stops their live updates.
async function removeMember(serverId, member, { notify = true } = {}) {
    const userId = Number(member.user_id);
    await member.destroy();
    await emitToServer(serverId, 'server:member-left', { serverId: Number(serverId), userId });
    if (notify) {
        try {
            require('../socket').getIO().to(`user:${userId}`).emit('server:removed', { serverId: Number(serverId) });
        } catch (_error) { /* sockets unavailable */ }
    }
    await revalidateRooms(serverId);
}

// Leaving and rejoining must not end a timeout: the audit log still knows it.
async function carriedTimeout(serverId, userId) {
    const entry = await ServerAuditLog.findOne({
        where: { server_id: serverId, target_type: 'user', target_id: userId, action: ['member_timeout', 'member_timeout_remove'] },
        order: [['id', 'DESC']]
    });
    if (entry?.action !== 'member_timeout') return null;
    const minutes = Number(parseJson(entry.metadata, {}).minutes) || 0;
    const until = new Date(new Date(entry.created_at || entry.createdAt).getTime() + minutes * 60000);
    return until > new Date() ? until : null;
}

async function isBanned(serverId, userId) {
    return !!(await ServerBan.findOne({ where: { server_id: serverId, user_id: userId } }));
}

function publicUser(user) {
    if (!user) return null;
    return {
        id: user.id,
        username: user.username,
        displayName: user.display_name || user.username,
        avatarUrl: user.avatar_url || '',
        status: user.is_bot ? 'online' : (user.status || 'offline'),
        isBot: !!user.is_bot
    };
}

function cleanName(value, fallback) {
    const name = String(value || '').replace(/\s+/g, ' ').trim();
    if (!name) return fallback || '';
    return name.slice(0, 100);
}

function cleanMessage(value) {
    // sanitize-html encodes "&"; clients escape on display, so keep links and text as typed.
    return sanitizeHtml(String(value || ''), { allowedTags: [], allowedAttributes: {} }).replace(/&amp;/g, '&').trim().slice(0, 2000);
}

const ICON_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const ICON_MAX_BYTES = 8 * 1024 * 1024;

function discardUpload(file) {
    if (file?.path && fs.existsSync(file.path)) {
        try { fs.unlinkSync(file.path); } catch (_error) { /* best effort */ }
    }
}

// Validates an uploaded server icon and returns its public URL, or an error message.
async function acceptIcon(file) {
    if (!file) return { url: null };
    if (!ICON_TYPES.has(String(file.mimetype || ''))) {
        discardUpload(file);
        return { error: 'Sunucu resmi PNG, JPG, GIF veya WEBP olmalı' };
    }
    if (file.size > ICON_MAX_BYTES) {
        discardUpload(file);
        return { error: 'Sunucu resmi en fazla 8 MB olabilir' };
    }
    const scan = await scanFile(file.path);
    if (scan?.status === 'infected') {
        discardUpload(file);
        return { error: 'Dosya güvenlik taramasından geçemedi' };
    }
    return { url: `/media/${file.filename}` };
}

function publicRole(role) {
    const perms = typeof role.permissions === 'string' ? JSON.parse(role.permissions || '{}') : (role.permissions || {});
    return { id: role.id, name: role.name, color: role.color || '', position: role.position, permissions: cleanPermissions(perms) };
}

function serverSummary(server) {
    return { id: server.id, name: server.name, ownerId: server.owner_id, iconUrl: server.icon_url || '', verified: !!parseJson(server.admin_settings, {}).verified };
}

const CHANNEL_TYPES = new Set(['text', 'voice']);

function publicMessage(message, channel) {
    return {
        id: message.id,
        channelId: message.channel_id,
        serverId: channel?.server_id,
        channelName: channel?.name,
        content: message.content,
        createdAt: message.created_at,
        isPinned: !!message.is_pinned,
        pinnedAt: message.pinned_at || null,
        messageType: message.message_type || 'text',
        fileUrl: message.file_url || null,
        fileName: message.file_name || null,
        fileSize: message.file_size || null,
        replyToId: message.reply_to_id || null,
        replyTo: message.replyTo || null,
        editedAt: message.edited_at || null,
        mentions: parseJson(message.mentions, null),
        roleOptions: parseJson(message.role_options, null),
        reactions: message.reactionSummary || [],
        user: publicUser(message.User)
    };
}

// Map of message id -> [{ emoji, count, userIds }], in the order first used.
async function reactionsFor(messageIds) {
    const result = new Map();
    if (!messageIds.length) return result;
    const rows = await ServerMessageReaction.findAll({ where: { message_id: messageIds }, order: [['id', 'ASC']] });
    rows.forEach((row) => {
        const id = Number(row.message_id);
        if (!result.has(id)) result.set(id, []);
        let entry = result.get(id).find((item) => item.emoji === row.emoji);
        if (!entry) {
            entry = { emoji: row.emoji, count: 0, userIds: [] };
            result.get(id).push(entry);
        }
        entry.count += 1;
        entry.userIds.push(Number(row.user_id));
    });
    return result;
}

async function withDetails(messages) {
    const [, reactions] = await Promise.all([withReplies(messages), reactionsFor(messages.map((message) => message.id))]);
    messages.forEach((message) => { message.reactionSummary = reactions.get(Number(message.id)) || []; });
    return messages;
}

function publicChannel(channel, member, perms, unread, rules = null) {
    const access = channelAccess(member, perms, channel);
    const open = !rules?.frozen;
    return {
        id: channel.id,
        name: channel.name,
        type: channel.type,
        position: channel.position,
        categoryId: channel.category_id || null,
        slowmodeSeconds: channel.slowmode_seconds || 0,
        userLimit: channel.user_limit || 0,
        isPrivate: overwritesOf(channel).some((entry) => entry.roleId === 'everyone' && (entry.deny || []).includes('viewChannel')),
        canSend: access.sendMessages && open,
        canConnect: access.connect && open && rules?.voice !== false,
        unread: unread?.unread || 0,
        mentions: unread?.mentions || 0,
        ...(perms.manageChannels ? { permissionOverwrites: overwritesOf(channel) } : {})
    };
}

// Attaches a short preview of the replied-to message to each message.
async function withReplies(messages) {
    const ids = [...new Set(messages.map((message) => message.reply_to_id).filter(Boolean))];
    if (!ids.length) return messages;
    const parents = await ServerMessage.findAll({ where: { id: ids }, include: [{ model: User, attributes: USER_FIELDS }] });
    const byId = new Map(parents.map((parent) => [parent.id, parent]));
    messages.forEach((message) => {
        const parent = byId.get(message.reply_to_id);
        message.replyTo = parent
            ? { id: parent.id, content: String(parent.content || '').slice(0, 140), messageType: parent.message_type || 'text', user: publicUser(parent.User) }
            : (message.reply_to_id ? { id: message.reply_to_id, deleted: true } : null);
    });
    return messages;
}

function emitToChannel(channelId, event, payload) {
    try {
        const { getIO } = require('../socket');
        getIO().to(`server-channel:${channelId}`).emit(event, payload);
    } catch (_error) {
        // Sockets unavailable: REST callers still get the result.
    }
}

function voicePresenceFor(channels) {
    try {
        // Lazy require: the socket layer loads this controller too.
        const { getServerVoicePresence } = require('../socket/serverVoiceHandler');
        return getServerVoicePresence(channels.filter((channel) => channel.type === 'voice').map((channel) => channel.id));
    } catch (_error) {
        return {};
    }
}

async function membership(serverId, userId) {
    return ServerMember.findOne({ where: { server_id: serverId, user_id: userId } });
}

async function loadServer(serverId, userId) {
    const member = await membership(serverId, userId);
    if (!member) return null;
    await bot.refreshIdentity(serverId);
    const server = await CommunityServer.findByPk(serverId);
    if (!server) return null;
    const [channels, members, categories, roles, emojis, permissions] = await Promise.all([
        ServerChannel.findAll({ where: { server_id: serverId }, order: [['position', 'ASC'], ['id', 'ASC']] }),
        ServerMember.findAll({
            where: { server_id: serverId },
            include: [{ model: User, attributes: USER_FIELDS }]
        }),
        ServerCategory.findAll({ where: { server_id: serverId }, order: [['position', 'ASC'], ['id', 'ASC']] }),
        ServerRole.findAll({ where: { server_id: serverId }, order: [['position', 'ASC'], ['id', 'ASC']] }),
        ServerEmoji.findAll({ where: { server_id: serverId }, order: [['name', 'ASC']] }),
        permissionsOf(member)
    ]);
    const rules = await serverRules(server);
    const visible = channels.filter((channel) => channelAccess(member, permissions, channel).viewChannel);
    const unread = await unreadFor(userId, visible.filter((channel) => channel.type === 'text'), new Map([[Number(server.id), member]]));
    return {
        id: server.id,
        name: server.name,
        ownerId: server.owner_id,
        iconUrl: server.icon_url || '',
        verified: rules.verified,
        frozenText: rules.frozenText,
        maxEmojis: rules.maxEmojis,
        createdAt: server.created_at || server.createdAt || null,
        voicePresence: voicePresenceFor(visible),
        role: member.role,
        notifications: notificationsOf(member),
        permissions,
        categories: categories.map((category) => ({ id: category.id, name: category.name, position: category.position })),
        roles: roles.map(publicRole),
        emojis: emojis.map((emoji) => ({ id: emoji.id, name: emoji.name, imageUrl: emoji.image_url })),
        channels: visible.map((channel) => publicChannel(channel, member, permissions, unread[channel.id], rules)),
        members: members.map(publicMember).filter(Boolean)
    };
}

exports.listServers = async (req, res) => {
    try {
        const memberships = await ServerMember.findAll({
            where: { user_id: req.user.id },
            include: [{ model: CommunityServer }]
        });
        const active = memberships.filter((entry) => entry.CommunityServer);
        const serverIds = active.map((entry) => entry.server_id);
        const channels = serverIds.length ? await ServerChannel.findAll({ where: { server_id: serverIds, type: 'text' } }) : [];
        const memberByServer = new Map(active.map((entry) => [Number(entry.server_id), entry]));
        const permsByServer = new Map(await Promise.all(active.map(async (entry) => [Number(entry.server_id), await permissionsOf(entry)])));
        const visible = channels.filter((channel) => channelAccess(memberByServer.get(Number(channel.server_id)), permsByServer.get(Number(channel.server_id)), channel).viewChannel);
        const unread = await unreadFor(req.user.id, visible, memberByServer);
        const servers = active.map((entry) => {
            const notifications = notificationsOf(entry);
            const own = visible.filter((channel) => Number(channel.server_id) === Number(entry.server_id));
            return {
                ...serverSummary(entry.CommunityServer),
                notifications,
                unread: own.filter((channel) => notifications.channels[channel.id] !== 'none').reduce((sum, channel) => sum + unread[channel.id].unread, 0),
                mentions: own.reduce((sum, channel) => sum + unread[channel.id].mentions, 0)
            };
        });
        res.json({ success: true, data: servers });
    } catch (error) {
        console.error('List servers error:', error);
        res.status(500).json({ success: false, message: 'Sunucular yüklenemedi' });
    }
};

exports.createServer = async (req, res) => {
    try {
        const name = cleanName(req.body?.name);
        if (!name) {
            discardUpload(req.file);
            return res.status(400).json({ success: false, message: 'Sunucu adı gerekli' });
        }
        const notAllowed = await creationError('servers', req.user.id);
        if (notAllowed) {
            discardUpload(req.file);
            return res.status(403).json({ success: false, message: notAllowed });
        }
        const icon = await acceptIcon(req.file);
        if (icon.error) return res.status(400).json({ success: false, message: icon.error });

        const server = await CommunityServer.create({ name, owner_id: req.user.id, icon_url: icon.url });
        await ServerMember.create({ server_id: server.id, user_id: req.user.id, role: 'owner' });
        await ServerChannel.create({ server_id: server.id, name: 'genel', type: 'text', position: 0 });
        const data = await loadServer(server.id, req.user.id);
        res.status(201).json({ success: true, data });
    } catch (error) {
        discardUpload(req.file);
        console.error('Create server error:', error);
        res.status(500).json({ success: false, message: 'Sunucu oluşturulamadı' });
    }
};

exports.getServer = async (req, res) => {
    try {
        const data = await loadServer(req.params.id, req.user.id);
        if (!data) return res.status(404).json({ success: false, message: 'Sunucu bulunamadı' });
        res.json({ success: true, data });
    } catch (error) {
        console.error('Get server error:', error);
        res.status(500).json({ success: false, message: 'Sunucu yüklenemedi' });
    }
};

exports.updateIcon = async (req, res) => {
    try {
        const member = await membership(req.params.id, req.user.id);
        if (!member || member.role !== 'owner') {
            discardUpload(req.file);
            return res.status(403).json({ success: false, message: 'Sunucu resmini değiştirme yetkiniz yok' });
        }
        if (!req.file) return res.status(400).json({ success: false, message: 'Dosya yüklenmedi' });
        const icon = await acceptIcon(req.file);
        if (icon.error) return res.status(400).json({ success: false, message: icon.error });
        await CommunityServer.update({ icon_url: icon.url }, { where: { id: req.params.id } });
        res.json({ success: true, data: { iconUrl: icon.url } });
    } catch (error) {
        discardUpload(req.file);
        console.error('Update server icon error:', error);
        res.status(500).json({ success: false, message: 'Sunucu resmi güncellenemedi' });
    }
};

exports.createChannel = async (req, res) => {
    try {
        const serverId = req.params.id;
        const member = await membership(serverId, req.user.id);
        if (!member || !(await permissionsOf(member)).manageChannels) {
            return res.status(403).json({ success: false, message: 'Kanal oluşturma yetkiniz yok' });
        }
        let categoryId = Number(req.body?.categoryId) || null;
        if (categoryId) {
            const category = await ServerCategory.findOne({ where: { id: categoryId, server_id: serverId } });
            if (!category) categoryId = null;
        }
        const type = CHANNEL_TYPES.has(req.body?.type) ? req.body.type : 'text';
        const rawName = cleanName(req.body?.name);
        // Text channels are slugs (#genel-sohbet); voice channels keep their display name.
        const name = type === 'text' ? rawName.toLocaleLowerCase('tr').replace(/\s+/g, '-') : rawName;
        if (!name) return res.status(400).json({ success: false, message: 'Kanal adı gerekli' });
        const { maxChannels } = await serverRules(serverId);
        if (maxChannels && await ServerChannel.count({ where: { server_id: serverId } }) >= maxChannels) return res.status(400).json({ success: false, message: `Bu sunucuda en fazla ${maxChannels} kanal olabilir` });
        if (await guarded(req, res, 'channel', 'create')) return;
        const last = await ServerChannel.max('position', { where: { server_id: serverId } });
        const channel = await ServerChannel.create({
            server_id: serverId,
            name,
            type,
            category_id: categoryId,
            position: Number.isFinite(last) ? last + 1 : 0
        });
        if (type === 'text') {
            // Start everyone at "nothing read" so the first messages count as new.
            const rows = await ServerMember.findAll({ where: { server_id: serverId }, attributes: ['user_id'] });
            await ServerChannelRead.bulkCreate(rows.map((row) => ({ user_id: row.user_id, channel_id: channel.id, last_read_id: 0 })), { ignoreDuplicates: true });
        }
        await audit(serverId, req.user.id, 'channel_create', 'channel', channel.id, { name, type });
        await emitToServer(serverId, 'server:updated', { serverId: Number(serverId) });
        res.status(201).json({
            success: true,
            data: publicChannel(channel, member, await permissionsOf(member))
        });
    } catch (error) {
        console.error('Create channel error:', error);
        res.status(500).json({ success: false, message: 'Kanal oluşturulamadı' });
    }
};

exports.addMember = async (req, res) => {
    try {
        const serverId = req.params.id;
        const member = await membership(serverId, req.user.id);
        if (!member || !(await permissionsOf(member)).createInvite) {
            return res.status(403).json({ success: false, message: 'Üye ekleme yetkiniz yok' });
        }
        const username = cleanName(req.body?.username);
        if (!username) return res.status(400).json({ success: false, message: 'Kullanıcı adı gerekli' });
        const user = await User.findOne({ where: { username } });
        if (!user) return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        if (user.is_bot) return res.status(400).json({ success: false, message: 'Bot, sunucu ayarlarındaki Bot bölümünden eklenir' });
        const existing = await membership(serverId, user.id);
        if (existing) return res.status(409).json({ success: false, message: 'Kullanıcı zaten sunucuda' });
        const joinError = await serverJoinError(await CommunityServer.findByPk(serverId));
        if (joinError) return res.status(403).json({ success: false, message: joinError });
        if (await isBanned(serverId, user.id)) return res.status(403).json({ success: false, message: 'Bu kullanıcı sunucudan yasaklı' });
        await ServerMember.create({ server_id: serverId, user_id: user.id, role: 'member', timeout_until: await carriedTimeout(serverId, user.id) });
        await audit(serverId, req.user.id, 'member_add', 'user', user.id, { username: user.username });
        await announceMember(serverId, user.id);
        await bot.onMemberJoin(serverId, user.id);
        res.status(201).json({ success: true, data: { role: 'member', user: publicUser(user) } });
    } catch (error) {
        console.error('Add server member error:', error);
        res.status(500).json({ success: false, message: 'Üye eklenemedi' });
    }
};

exports.getMessages = async (req, res) => {
    try {
        const access = await channelForMember(req, res);
        if (!access) return;
        const { channel } = access;
        const read = await ServerChannelRead.findOne({ where: { user_id: req.user.id, channel_id: channel.id } });
        const messages = await ServerMessage.findAll({
            where: { channel_id: channel.id },
            include: [{ model: User, attributes: USER_FIELDS }],
            order: [['created_at', 'DESC']],
            limit: 100
        });
        messages.reverse();
        await withDetails(messages);
        res.json({ success: true, data: messages.map((message) => publicMessage(message, channel)), lastReadId: read ? Number(read.last_read_id) : null });
    } catch (error) {
        console.error('Get channel messages error:', error);
        res.status(500).json({ success: false, message: 'Mesajlar yüklenemedi' });
    }
};

function cleanAttachment(extra) {
    const messageType = MESSAGE_TYPES.has(extra?.messageType) ? extra.messageType : 'text';
    if (messageType === 'text') return { messageType };
    if (messageType === 'sticker') {
        const stickerUrl = String(extra?.fileUrl || '').trim().slice(0, 255);
        const okUrl = /^https:\/\/[^\s"'<>]+$/.test(stickerUrl) || /^\/[\w./%-]+$/.test(stickerUrl);
        return { messageType, fileUrl: okUrl ? stickerUrl : null };
    }
    const fileUrl = String(extra?.fileUrl || '').trim().slice(0, 255);
    const local = /^\/(media|files)\/[\w.-]+$/.test(fileUrl);
    const remote = messageType === 'gif' && /^https:\/\/[^\s"'<>]+$/.test(fileUrl);
    if (!local && !remote) return { error: 'Geçersiz dosya' };
    return {
        messageType,
        fileUrl,
        fileName: extra?.fileName ? String(extra.fileName).slice(0, 255) : null,
        fileSize: Number.isFinite(Number(extra?.fileSize)) ? Number(extra.fileSize) : null
    };
}

// Slow mode: last send per member and channel. One composer submit may carry a
// text and several files as separate messages; they share a batchId and count once.
const lastSends = new Map();
setInterval(() => {
    const limit = Date.now() - 6 * 3600000;
    lastSends.forEach((entry, key) => { if (entry.at < limit) lastSends.delete(key); });
}, 600000).unref();

async function reserveSlowmode(channel, userId, batchId) {
    const seconds = Number(channel.slowmode_seconds) || 0;
    if (!seconds) return 0;
    const key = `${channel.id}:${userId}`;
    if (!lastSends.has(key)) {
        const last = await ServerMessage.findOne({ where: { channel_id: channel.id, user_id: userId }, order: [['id', 'DESC']] });
        if (!lastSends.has(key)) lastSends.set(key, { at: last ? new Date(last.created_at || last.createdAt).getTime() : 0, batchId: null, count: 0 });
    }
    const entry = lastSends.get(key);
    if (batchId && entry.batchId === batchId && entry.count < 11 && Date.now() - entry.at < 120000) {
        entry.count += 1;
        return 0;
    }
    const wait = Math.ceil((entry.at + seconds * 1000 - Date.now()) / 1000);
    if (wait > 0) return wait;
    lastSends.set(key, { at: Date.now(), batchId: batchId || null, count: 1 });
    return 0;
}

// Sends a saved message to the open channel and tells the other members about it.
async function publishMessage(message, channel) {
    if (!message.User) message.User = await User.findByPk(message.user_id, { attributes: USER_FIELDS });
    await withDetails([message]);
    const data = publicMessage(message, channel);
    emitToChannel(channel.id, 'server:message', data);
    notifyChannel(message, channel, data).catch((error) => console.error('Server activity error:', error.message));
    return data;
}

async function notifyChannel(message, channel, data) {
    await markRead(message.user_id, channel.id);
    let io;
    try { io = require('../socket').getIO(); } catch (_error) { return; }
    const [audience, server] = await Promise.all([channelAudience(channel), CommunityServer.findByPk(channel.server_id)]);
    const author = audience.find((member) => Number(member.user_id) === Number(message.user_id));
    audience.forEach((member) => {
        if (Number(member.user_id) === Number(message.user_id)) return;
        const mentioned = isMentioned(message.mentions, member);
        io.to(`user:${member.user_id}`).emit('server:activity', {
            serverId: Number(channel.server_id),
            serverName: server?.name || '',
            channelId: channel.id,
            channelName: channel.name,
            messageId: message.id,
            authorId: Number(message.user_id),
            authorName: author?.nickname || data.user?.displayName || '',
            authorAvatar: author?.avatar_url || data.user?.avatarUrl || '',
            messageType: data.messageType,
            preview: String(message.content || message.file_name || '').slice(0, 140),
            mentioned,
            notify: shouldNotify(member, channel.id, mentioned)
        });
    });
}

async function saveChannelMessage(userId, channelId, rawContent, extra = {}) {
    const content = cleanMessage(rawContent);
    const attachment = cleanAttachment(extra);
    if (attachment.error) return { error: attachment.error, status: 400 };
    if (!content && attachment.messageType === 'text') return { error: 'Mesaj boş olamaz', status: 400 };
    if (!content && attachment.messageType === 'sticker' && !attachment.fileUrl) return { error: 'Çıkartma boş olamaz', status: 400 };
    const channel = await ServerChannel.findByPk(channelId);
    if (!channel) return { error: 'Kanal bulunamadı', status: 404 };
    if (channel.type && channel.type !== 'text') return { error: 'Sesli kanallara yazı gönderilemez', status: 400 };
    const member = await membership(channel.server_id, userId);
    const perms = await permissionsOf(member);
    const access = channelAccess(member, perms, channel);
    if (!access.viewChannel) return { error: 'Bu kanala erişiminiz yok', status: 403 };
    if (!access.sendMessages) return { error: 'Bu kanala yazma yetkiniz yok', status: 403 };
    const rules = await serverRules(channel.server_id);
    if (rules.frozen) return { error: rules.frozenText, status: 403 };
    if (!rules.uploads && !['text', 'sticker', 'gif'].includes(attachment.messageType)) return { error: 'Bu sunucuda dosya gönderme kapalı', status: 403 };
    const muted = await muteError(userId);
    if (muted) return { error: muted, status: 403 };
    const timeout = timeoutOf(member);
    if (timeout) {
        const until = timeout.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });
        return { error: `Zaman aşımındasınız (${until} tarihine kadar)`, status: 403 };
    }
    const blocked = await guard.checkMessage(channel, member, perms, content, { batchId: extra?.batchId ? String(extra.batchId).slice(0, 64) : null });
    if (blocked) return { error: blocked, status: 403 };
    let replyToId = Number(extra?.replyToId) || null;
    const parent = replyToId ? await ServerMessage.findOne({ where: { id: replyToId, channel_id: channel.id } }) : null;
    if (!parent) replyToId = null;
    let mentions = null;
    if (content.includes('@') || parent) {
        const [entries, roles] = await Promise.all([
            ServerMember.findAll({ where: { server_id: channel.server_id }, include: [{ model: User, attributes: ['id', 'username'] }] }),
            ServerRole.findAll({ where: { server_id: channel.server_id } })
        ]);
        mentions = parseMentions(content, {
            members: entries.map((entry) => entry.User).filter(Boolean),
            roles,
            canEveryone: perms.mentionEveryone,
            replyUserId: parent?.user_id
        });
    }
    if (!perms.manageMessages && !perms.manageChannels) {
        const batchId = extra?.batchId ? String(extra.batchId).slice(0, 64) : null;
        const wait = await reserveSlowmode(channel, userId, batchId);
        if (wait) return { error: `Yavaş mod açık: ${wait} saniye sonra yazabilirsiniz`, status: 429, retryAfter: wait };
    }
    const message = await ServerMessage.create({
        channel_id: channel.id,
        user_id: userId,
        content: content || '',
        message_type: attachment.messageType,
        file_url: attachment.fileUrl || null,
        file_name: attachment.fileName || null,
        file_size: attachment.fileSize || null,
        reply_to_id: replyToId,
        mentions
    });
    const published = await publishMessage(message, channel);
    // Not awaited: the sender gets an answer before the bot replies.
    bot.onMessage(message, channel);
    return { message: published };
}

exports.createMessage = async (req, res) => {
    try {
        const result = await saveChannelMessage(req.user.id, req.params.channelId, req.body?.content, req.body || {});
        if (result.error) return res.status(result.status).json({ success: false, message: result.error, retryAfter: result.retryAfter });
        res.status(201).json({ success: true, data: result.message });
    } catch (error) {
        console.error('Create channel message error:', error);
        res.status(500).json({ success: false, message: 'Mesaj gönderilemedi' });
    }
};

async function channelForMember(req, res) {
    const channel = await ServerChannel.findByPk(req.params.channelId);
    if (!channel || String(channel.server_id) !== String(req.params.id)) {
        res.status(404).json({ success: false, message: 'Kanal bulunamadı' });
        return null;
    }
    const member = await membership(channel.server_id, req.user.id);
    if (!member || !channelAccess(member, await permissionsOf(member), channel).viewChannel) {
        res.status(403).json({ success: false, message: 'Bu kanala erişiminiz yok' });
        return null;
    }
    return { channel, member };
}

exports.getPins = async (req, res) => {
    try {
        const access = await channelForMember(req, res);
        if (!access) return;
        const messages = await ServerMessage.findAll({
            where: { channel_id: access.channel.id, is_pinned: true },
            include: [{ model: User, attributes: USER_FIELDS }],
            order: [['pinned_at', 'DESC']],
            limit: 50
        });
        res.json({ success: true, data: messages.map((message) => publicMessage(message, access.channel)) });
    } catch (error) {
        console.error('Get pins error:', error);
        res.status(500).json({ success: false, message: 'Sabitlenmiş mesajlar yüklenemedi' });
    }
};

exports.setPinned = async (req, res) => {
    try {
        const access = await channelForMember(req, res);
        if (!access) return;
        if (!(await permissionsOf(access.member)).manageMessages) {
            return res.status(403).json({ success: false, message: 'Mesaj sabitleme yetkiniz yok' });
        }
        const message = await ServerMessage.findOne({
            where: { id: req.params.messageId, channel_id: access.channel.id },
            include: [{ model: User, attributes: USER_FIELDS }]
        });
        if (!message) return res.status(404).json({ success: false, message: 'Mesaj bulunamadı' });
        const pinned = req.body?.pinned !== false;
        message.is_pinned = pinned;
        message.pinned_at = pinned ? new Date() : null;
        await message.save();
        await withDetails([message]);
        const data = publicMessage(message, access.channel);
        emitToChannel(access.channel.id, 'server:message-pinned', data);
        res.json({ success: true, data });
    } catch (error) {
        console.error('Pin message error:', error);
        res.status(500).json({ success: false, message: 'Mesaj sabitlenemedi' });
    }
};

// Search with optional filters: q, from (username), channelId, has (file|link|image), pinned, after/before/on (YYYY-MM-DD).
exports.searchMessages = async (req, res) => {
    try {
        const member = await membership(req.params.id, req.user.id);
        if (!member) return res.status(403).json({ success: false, message: 'Bu sunucuya erişiminiz yok' });
        const query = String(req.query.q || '').trim().slice(0, 100);
        const from = String(req.query.from || '').trim().replace(/^@/, '').slice(0, 50);
        const has = String(req.query.has || '').trim();
        const pinned = req.query.pinned === 'true' || req.query.pinned === '1';
        const dateOf = (value) => {
            const text = String(value || '').trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
            const date = new Date(`${text}T00:00:00`);
            return Number.isNaN(date.getTime()) ? null : date;
        };
        const after = dateOf(req.query.after);
        const before = dateOf(req.query.before);
        const on = dateOf(req.query.on);
        const hasFilter = from || has || pinned || after || before || on || req.query.channelId;
        if (query.length < 2 && !hasFilter) return res.json({ success: true, data: [] });

        const channelWhere = { server_id: req.params.id, type: 'text' };
        if (req.query.channelId) channelWhere.id = Number(req.query.channelId) || 0;
        const perms = await permissionsOf(member);
        const channels = (await ServerChannel.findAll({ where: channelWhere }))
            .filter((channel) => channelAccess(member, perms, channel).viewChannel);
        if (!channels.length) return res.json({ success: true, data: [] });
        const byId = new Map(channels.map((channel) => [channel.id, channel]));
        const where = { channel_id: [...byId.keys()] };
        const and = [];
        if (query) {
            const escaped = query.replace(/[\\%_]/g, (char) => `\\${char}`);
            and.push({ [Op.or]: [{ content: { [Op.like]: `%${escaped}%` } }, { file_name: { [Op.like]: `%${escaped}%` } }] });
        }
        if (from) {
            const author = await User.findOne({ where: { [Op.or]: [{ username: from }, { display_name: from }] }, attributes: ['id'] });
            if (!author) return res.json({ success: true, data: [] });
            where.user_id = author.id;
        }
        if (has === 'file') where.message_type = ['file', 'audio', 'video', 'image'];
        if (has === 'image') where.message_type = ['image', 'gif'];
        if (has === 'link') and.push({ content: { [Op.regexp]: 'https?://' } });
        if (pinned) where.is_pinned = true;
        const created = {};
        if (after) created[Op.gte] = after;
        if (before) created[Op.lt] = before;
        if (on) {
            created[Op.gte] = on;
            created[Op.lt] = new Date(on.getTime() + 86400000);
        }
        if (Object.getOwnPropertySymbols(created).length) where.created_at = created;
        if (and.length) where[Op.and] = and;
        const messages = await ServerMessage.findAll({
            where,
            include: [{ model: User, attributes: USER_FIELDS }],
            order: [['created_at', 'DESC']],
            limit: 50
        });
        res.json({ success: true, data: messages.map((message) => publicMessage(message, byId.get(message.channel_id))) });
    } catch (error) {
        console.error('Search server messages error:', error);
        res.status(500).json({ success: false, message: 'Arama yapılamadı' });
    }
};

async function requirePerm(req, res, perm) {
    const member = await membership(req.params.id, req.user.id);
    if (!member) {
        res.status(404).json({ success: false, message: 'Sunucu bulunamadı' });
        return null;
    }
    if (!(await permissionsOf(member))[perm]) {
        res.status(403).json({ success: false, message: 'Bu işlem için yetkiniz yok' });
        return null;
    }
    return member;
}

// Loads the target and checks the actor outranks them.
async function moderationTarget(req, res, perm, userId, { allowMissing = false } = {}) {
    const actor = await requirePerm(req, res, perm);
    if (!actor) return null;
    if (Number(userId) === Number(req.user.id)) {
        res.status(400).json({ success: false, message: 'Bu işlemi kendinize uygulayamazsınız' });
        return null;
    }
    if (bot.isBotUser(userId)) {
        res.status(400).json({ success: false, message: 'Botu kaldırmak için sunucu ayarlarındaki Bot bölümünü kullanın' });
        return null;
    }
    const target = await membership(req.params.id, userId);
    if (!target) {
        if (allowMissing) return { actor, target: null };
        res.status(404).json({ success: false, message: 'Üye bulunamadı' });
        return null;
    }
    const targetPerms = await permissionsOf(target);
    if (target.role === 'owner' || (targetPerms.administrator && actor.role !== 'owner')) {
        res.status(403).json({ success: false, message: 'Bu üyeye işlem yapma yetkiniz yok' });
        return null;
    }
    return { actor, target };
}

// True when the bot's channel or role guard stopped the action (already answered).
async function guarded(req, res, kind, action, deleted) {
    const message = await guard.checkAction(Number(req.params.id), req.user.id, kind, action, deleted);
    if (message) res.status(403).json({ success: false, message });
    return !!message;
}

async function requireOwner(req, res) {
    const member = await membership(req.params.id, req.user.id);
    if (!member) {
        res.status(404).json({ success: false, message: 'Sunucu bulunamadı' });
        return null;
    }
    if (member.role !== 'owner') {
        res.status(403).json({ success: false, message: 'Bu işlem için sunucu sahibi olmalısınız' });
        return null;
    }
    return member;
}

exports.updateServer = async (req, res) => {
    try {
        if (!(await requirePerm(req, res, 'manageServer'))) return;
        const name = cleanName(req.body?.name);
        if (!name) return res.status(400).json({ success: false, message: 'Sunucu adı gerekli' });
        await CommunityServer.update({ name }, { where: { id: req.params.id } });
        await audit(req.params.id, req.user.id, 'server_update', 'server', Number(req.params.id), { name });
        res.json({ success: true, data: { id: Number(req.params.id), name } });
    } catch (error) {
        console.error('Update server error:', error);
        res.status(500).json({ success: false, message: 'Sunucu güncellenemedi' });
    }
};

async function destroyReactions(channelIds) {
    const messages = await ServerMessage.findAll({ where: { channel_id: channelIds }, attributes: ['id'] });
    if (messages.length) await ServerMessageReaction.destroy({ where: { message_id: messages.map((message) => message.id) } });
}

async function destroyServer(serverId) {
    const channels = await ServerChannel.findAll({ where: { server_id: serverId }, attributes: ['id'] });
    const channelIds = channels.map((channel) => channel.id);
    if (channelIds.length) {
        await destroyReactions(channelIds);
        await ServerMessage.destroy({ where: { channel_id: channelIds } });
        await ServerChannelRead.destroy({ where: { channel_id: channelIds } });
    }
    await ServerChannel.destroy({ where: { server_id: serverId } });
    await Promise.all([ServerCategory, ServerRole, ServerEmoji, ServerAuditLog, ServerInvite, ServerBan, ServerBot]
        .map((Model) => Model.destroy({ where: { server_id: serverId } })));
    const members = await ServerMember.findAll({ where: { server_id: serverId }, attributes: ['user_id'] });
    await ServerMember.destroy({ where: { server_id: serverId } });
    await CommunityServer.destroy({ where: { id: serverId } });
    try {
        const io = require('../socket').getIO();
        members.forEach((member) => io.to(`user:${member.user_id}`).emit('server:removed', { serverId: Number(serverId) }));
    } catch (_error) { /* sockets unavailable */ }
}

exports.deleteServer = async (req, res) => {
    try {
        if (!(await requireOwner(req, res))) return;
        await destroyServer(req.params.id);
        res.json({ success: true });
    } catch (error) {
        console.error('Delete server error:', error);
        res.status(500).json({ success: false, message: 'Sunucu silinemedi' });
    }
};

exports.leaveServer = async (req, res) => {
    try {
        const member = await membership(req.params.id, req.user.id);
        if (!member) return res.status(404).json({ success: false, message: 'Bu sunucunun üyesi değilsiniz' });
        if (member.role === 'owner') {
            return res.status(400).json({ success: false, message: 'Sunucu sahibi ayrılamaz; sunucuyu silebilirsiniz' });
        }
        await removeMember(req.params.id, member, { notify: false });
        await bot.onMemberLeave(req.params.id, req.user.id);
        res.json({ success: true });
    } catch (error) {
        console.error('Leave server error:', error);
        res.status(500).json({ success: false, message: 'Sunucudan ayrılınamadı' });
    }
};

async function ownedChannel(req, res) {
    if (!(await requirePerm(req, res, 'manageChannels'))) return null;
    const channel = await ServerChannel.findByPk(req.params.channelId);
    const member = channel && String(channel.server_id) === String(req.params.id) ? await membership(channel.server_id, req.user.id) : null;
    if (!member || !channelAccess(member, await permissionsOf(member), channel).viewChannel) {
        res.status(404).json({ success: false, message: 'Kanal bulunamadı' });
        return null;
    }
    return channel;
}

exports.updateChannel = async (req, res) => {
    try {
        const channel = await ownedChannel(req, res);
        if (!channel) return;
        if (req.body?.name !== undefined) {
            const rawName = cleanName(req.body.name);
            const name = channel.type === 'text' ? rawName.toLocaleLowerCase('tr').replace(/\s+/g, '-') : rawName;
            if (!name) return res.status(400).json({ success: false, message: 'Kanal adı gerekli' });
            channel.name = name;
        }
        if (req.body?.categoryId !== undefined) {
            const categoryId = Number(req.body.categoryId) || null;
            const category = categoryId ? await ServerCategory.findOne({ where: { id: categoryId, server_id: channel.server_id } }) : null;
            channel.category_id = category ? category.id : null;
        }
        if (req.body?.slowmodeSeconds !== undefined && channel.type === 'text') {
            channel.slowmode_seconds = Math.max(0, Math.min(21600, Math.round(Number(req.body.slowmodeSeconds)) || 0));
        }
        if (req.body?.userLimit !== undefined && channel.type === 'voice') {
            channel.user_limit = Math.max(0, Math.min(99, Math.round(Number(req.body.userLimit)) || 0));
        }
        const accessChanged = req.body?.permissionOverwrites !== undefined;
        if (accessChanged) {
            const roles = await ServerRole.findAll({ where: { server_id: channel.server_id }, attributes: ['id'] });
            channel.permission_overwrites = cleanOverwrites(req.body.permissionOverwrites, new Set(roles.map((role) => Number(role.id))));
        }
        if (await guarded(req, res, 'channel', 'update')) return;
        await channel.save();
        await audit(channel.server_id, req.user.id, accessChanged ? 'channel_permissions' : 'channel_update', 'channel', channel.id, { name: channel.name });
        if (accessChanged) await revalidateRooms(channel.server_id);
        await emitToServer(channel.server_id, 'server:updated', { serverId: Number(channel.server_id) });
        const member = await membership(channel.server_id, req.user.id);
        res.json({ success: true, data: publicChannel(channel, member, await permissionsOf(member)) });
    } catch (error) {
        console.error('Update channel error:', error);
        res.status(500).json({ success: false, message: 'Kanal güncellenemedi' });
    }
};

async function destroyChannel(channel) {
    await destroyReactions([channel.id]);
    await ServerMessage.destroy({ where: { channel_id: channel.id } });
    await ServerChannelRead.destroy({ where: { channel_id: channel.id } });
    await channel.destroy();
}

exports.deleteChannel = async (req, res) => {
    try {
        const channel = await ownedChannel(req, res);
        if (!channel) return;
        if (await guarded(req, res, 'channel', 'delete', { kind: 'channel', item: channel })) return;
        await destroyChannel(channel);
        await audit(channel.server_id, req.user.id, 'channel_delete', 'channel', channel.id, { name: channel.name });
        await emitToServer(channel.server_id, 'server:updated', { serverId: Number(channel.server_id) });
        res.json({ success: true, data: { id: channel.id } });
    } catch (error) {
        console.error('Delete channel error:', error);
        res.status(500).json({ success: false, message: 'Kanal silinemedi' });
    }
};

// ---- Message actions -------------------------------------------------------

async function messageInChannel(req, res) {
    const access = await channelForMember(req, res);
    if (!access) return null;
    const message = await ServerMessage.findOne({
        where: { id: req.params.messageId, channel_id: access.channel.id },
        include: [{ model: User, attributes: USER_FIELDS }]
    });
    if (!message) {
        res.status(404).json({ success: false, message: 'Mesaj bulunamadı' });
        return null;
    }
    return { ...access, message };
}

exports.editMessage = async (req, res) => {
    try {
        const found = await messageInChannel(req, res);
        if (!found) return;
        const { message, channel } = found;
        if (message.user_id !== req.user.id) {
            return res.status(403).json({ success: false, message: 'Yalnızca kendi mesajınızı düzenleyebilirsiniz' });
        }
        if (timeoutOf(found.member)) return res.status(403).json({ success: false, message: 'Zaman aşımındayken mesaj düzenleyemezsiniz' });
        const content = cleanMessage(req.body?.content);
        if (!content && (message.message_type || 'text') === 'text') {
            return res.status(400).json({ success: false, message: 'Mesaj boş olamaz' });
        }
        const blocked = await guard.checkMessage(channel, found.member, await permissionsOf(found.member), content, { edited: true });
        if (blocked) return res.status(403).json({ success: false, message: blocked });
        message.content = content;
        message.edited_at = new Date();
        await message.save();
        await withDetails([message]);
        const data = publicMessage(message, channel);
        emitToChannel(channel.id, 'server:message-updated', data);
        res.json({ success: true, data });
    } catch (error) {
        console.error('Edit server message error:', error);
        res.status(500).json({ success: false, message: 'Mesaj düzenlenemedi' });
    }
};

exports.deleteMessage = async (req, res) => {
    try {
        const found = await messageInChannel(req, res);
        if (!found) return;
        const { message, channel, member } = found;
        const own = message.user_id === req.user.id;
        if (!own && !(await permissionsOf(member)).manageMessages) {
            return res.status(403).json({ success: false, message: 'Bu mesajı silme yetkiniz yok' });
        }
        await ServerMessageReaction.destroy({ where: { message_id: message.id } });
        await message.destroy();
        if (!own) {
            await audit(channel.server_id, req.user.id, 'message_delete', 'user', message.user_id, {
                channel: channel.name,
                content: String(message.content || '').slice(0, 120)
            });
        }
        const data = { id: message.id, channelId: channel.id, serverId: channel.server_id };
        emitToChannel(channel.id, 'server:message-deleted', data);
        res.json({ success: true, data });
    } catch (error) {
        console.error('Delete server message error:', error);
        res.status(500).json({ success: false, message: 'Mesaj silinemedi' });
    }
};

exports.reportMessage = async (req, res) => {
    try {
        const found = await messageInChannel(req, res);
        if (!found) return;
        const { message, channel } = found;
        if (message.user_id === req.user.id) {
            return res.status(400).json({ success: false, message: 'Kendi mesajınızı bildiremezsiniz' });
        }
        const reason = cleanName(req.body?.reason, 'Diğer').slice(0, 100);
        const note = cleanMessage(req.body?.details).slice(0, 500);
        await UserReport.create({
            reporter_id: req.user.id,
            target_user_id: message.user_id,
            reason,
            details: `[Sunucu #${channel.server_id} / #${channel.name} / mesaj ${message.id}] ${String(message.content || message.file_name || '').slice(0, 500)}${note ? `\nNot: ${note}` : ''}`
        });
        res.status(201).json({ success: true });
    } catch (error) {
        console.error('Report server message error:', error);
        res.status(500).json({ success: false, message: 'Bildirim gönderilemedi' });
    }
};

exports.uploadFile = async (req, res) => {
    try {
        const member = await membership(req.params.id, req.user.id);
        if (!member) {
            discardUpload(req.file);
            return res.status(403).json({ success: false, message: 'Bu sunucuya erişiminiz yok' });
        }
        if (!req.file) return res.status(400).json({ success: false, message: 'Dosya yüklenmedi' });
        const scan = await scanFile(req.file.path);
        if (scan?.status === 'infected') {
            discardUpload(req.file);
            return res.status(400).json({ success: false, message: 'Dosya güvenlik taramasından geçemedi' });
        }
        const mime = String(req.file.mimetype || '');
        const isMedia = /^(image|video|audio)\//.test(mime);
        const messageType = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'file';
        res.status(201).json({
            success: true,
            data: {
                fileUrl: `${isMedia ? '/media/' : '/files/'}${req.file.filename}`,
                fileName: req.file.originalname,
                fileSize: req.file.size,
                messageType
            }
        });
    } catch (error) {
        discardUpload(req.file);
        console.error('Server upload error:', error);
        res.status(500).json({ success: false, message: 'Dosya yüklenemedi' });
    }
};

// ---- Categories ------------------------------------------------------------

exports.createCategory = async (req, res) => {
    try {
        if (!(await requirePerm(req, res, 'manageChannels'))) return;
        const name = cleanName(req.body?.name).toLocaleUpperCase('tr');
        if (!name) return res.status(400).json({ success: false, message: 'Kategori adı gerekli' });
        if (await guarded(req, res, 'channel', 'create')) return;
        const last = await ServerCategory.max('position', { where: { server_id: req.params.id } });
        const category = await ServerCategory.create({
            server_id: req.params.id,
            name,
            position: Number.isFinite(last) ? last + 1 : 0
        });
        await audit(req.params.id, req.user.id, 'category_create', 'category', category.id, { name });
        res.status(201).json({ success: true, data: { id: category.id, name: category.name, position: category.position } });
    } catch (error) {
        console.error('Create category error:', error);
        res.status(500).json({ success: false, message: 'Kategori oluşturulamadı' });
    }
};

async function categoryOf(req, res) {
    if (!(await requirePerm(req, res, 'manageChannels'))) return null;
    const category = await ServerCategory.findOne({ where: { id: req.params.categoryId, server_id: req.params.id } });
    if (!category) res.status(404).json({ success: false, message: 'Kategori bulunamadı' });
    return category;
}

exports.updateCategory = async (req, res) => {
    try {
        const category = await categoryOf(req, res);
        if (!category) return;
        const name = cleanName(req.body?.name).toLocaleUpperCase('tr');
        if (!name) return res.status(400).json({ success: false, message: 'Kategori adı gerekli' });
        if (await guarded(req, res, 'channel', 'update')) return;
        category.name = name;
        await category.save();
        await audit(req.params.id, req.user.id, 'category_update', 'category', category.id, { name });
        res.json({ success: true, data: { id: category.id, name: category.name, position: category.position } });
    } catch (error) {
        console.error('Update category error:', error);
        res.status(500).json({ success: false, message: 'Kategori güncellenemedi' });
    }
};

exports.deleteCategory = async (req, res) => {
    try {
        const category = await categoryOf(req, res);
        if (!category) return;
        if (await guarded(req, res, 'channel', 'delete', { kind: 'category', item: category })) return;
        await ServerChannel.update({ category_id: null }, { where: { category_id: category.id } });
        await category.destroy();
        await audit(req.params.id, req.user.id, 'category_delete', 'category', category.id, { name: category.name });
        res.json({ success: true, data: { id: category.id } });
    } catch (error) {
        console.error('Delete category error:', error);
        res.status(500).json({ success: false, message: 'Kategori silinemedi' });
    }
};

// ---- Roles and members -----------------------------------------------------

const ESCALATION = 'Sizde olmayan bir yetkiyi içeren rolü yönetemezsiniz';

exports.createRole = async (req, res) => {
    try {
        const actor = await requirePerm(req, res, 'manageRoles');
        if (!actor) return;
        if (!canManageRole(await permissionsOf(actor), req.body?.permissions)) return res.status(403).json({ success: false, message: ESCALATION });
        const name = cleanName(req.body?.name, 'yeni rol').slice(0, 60);
        const { maxRoles } = await serverRules(req.params.id);
        if (maxRoles && await ServerRole.count({ where: { server_id: req.params.id } }) >= maxRoles) return res.status(400).json({ success: false, message: `Bu sunucuda en fazla ${maxRoles} rol olabilir` });
        if (await guarded(req, res, 'role', 'create')) return;
        const last = await ServerRole.max('position', { where: { server_id: req.params.id } });
        const role = await ServerRole.create({
            server_id: req.params.id,
            name,
            color: cleanColor(req.body?.color) || '#99aab5',
            permissions: cleanPermissions(req.body?.permissions),
            position: Number.isFinite(last) ? last + 1 : 0
        });
        await audit(req.params.id, req.user.id, 'role_create', 'role', role.id, { name });
        res.status(201).json({ success: true, data: publicRole(role) });
    } catch (error) {
        console.error('Create role error:', error);
        res.status(500).json({ success: false, message: 'Rol oluşturulamadı' });
    }
};

exports.updateRole = async (req, res) => {
    try {
        const actor = await requirePerm(req, res, 'manageRoles');
        if (!actor) return;
        const role = await ServerRole.findOne({ where: { id: req.params.roleId, server_id: req.params.id } });
        if (!role) return res.status(404).json({ success: false, message: 'Rol bulunamadı' });
        const actorPerms = await permissionsOf(actor);
        if (!canManageRole(actorPerms, role.permissions) || !canManageRole(actorPerms, req.body?.permissions)) {
            return res.status(403).json({ success: false, message: ESCALATION });
        }
        if (req.body?.name !== undefined) {
            const name = cleanName(req.body.name).slice(0, 60);
            if (!name) return res.status(400).json({ success: false, message: 'Rol adı gerekli' });
            role.name = name;
        }
        if (req.body?.color !== undefined) role.color = cleanColor(req.body.color) || role.color;
        if (req.body?.permissions !== undefined) role.permissions = updatedPermissions(role.permissions, req.body.permissions);
        if (await guarded(req, res, 'role', 'update')) return;
        await role.save();
        await audit(req.params.id, req.user.id, 'role_update', 'role', role.id, { name: role.name });
        const data = publicRole(role);
        await revalidateRooms(req.params.id);
        emitToServer(req.params.id, 'server:updated', { serverId: Number(req.params.id) });
        res.json({ success: true, data });
    } catch (error) {
        console.error('Update role error:', error);
        res.status(500).json({ success: false, message: 'Rol güncellenemedi' });
    }
};

exports.deleteRole = async (req, res) => {
    try {
        const actor = await requirePerm(req, res, 'manageRoles');
        if (!actor) return;
        const role = await ServerRole.findOne({ where: { id: req.params.roleId, server_id: req.params.id } });
        if (!role) return res.status(404).json({ success: false, message: 'Rol bulunamadı' });
        const actorPerms = await permissionsOf(actor);
        if (!canManageRole(actorPerms, role.permissions) || !canManageRole(actorPerms, req.body?.permissions)) {
            return res.status(403).json({ success: false, message: ESCALATION });
        }
        if (await guarded(req, res, 'role', 'delete', { kind: 'role', item: role })) return;
        const members = await ServerMember.findAll({ where: { server_id: req.params.id } });
        await Promise.all(members
            .filter((member) => roleIdsOf(member).includes(role.id))
            .map((member) => member.update({ role_ids: roleIdsOf(member).filter((id) => id !== role.id) })));
        const channels = await ServerChannel.findAll({ where: { server_id: req.params.id } });
        await Promise.all(channels
            .filter((channel) => overwritesOf(channel).some((entry) => Number(entry.roleId) === Number(role.id)))
            .map((channel) => channel.update({ permission_overwrites: overwritesOf(channel).filter((entry) => Number(entry.roleId) !== Number(role.id)) })));
        await role.destroy();
        await audit(req.params.id, req.user.id, 'role_delete', 'role', role.id, { name: role.name });
        await revalidateRooms(req.params.id);
        emitToServer(req.params.id, 'server:updated', { serverId: Number(req.params.id) });
        res.json({ success: true, data: { id: role.id } });
    } catch (error) {
        console.error('Delete role error:', error);
        res.status(500).json({ success: false, message: 'Rol silinemedi' });
    }
};

exports.setMemberRoles = async (req, res) => {
    try {
        const actor = await requirePerm(req, res, 'manageRoles');
        if (!actor) return;
        const target = await membership(req.params.id, req.params.userId);
        if (!target) return res.status(404).json({ success: false, message: 'Üye bulunamadı' });
        const requested = Array.isArray(req.body?.roleIds) ? req.body.roleIds.map(Number).filter(Number.isFinite) : [];
        const roles = requested.length ? await ServerRole.findAll({ where: { id: requested, server_id: req.params.id } }) : [];
        const roleIds = roles.map((role) => role.id);
        const before = roleIdsOf(target);
        const changed = [...roleIds.filter((id) => !before.includes(id)), ...before.filter((id) => !roleIds.includes(id))];
        const changedRoles = changed.length ? await ServerRole.findAll({ where: { id: changed, server_id: req.params.id } }) : [];
        const actorPerms = await permissionsOf(actor);
        if (!changedRoles.every((role) => canManageRole(actorPerms, role.permissions))) {
            return res.status(403).json({ success: false, message: ESCALATION });
        }
        const protectedRole = await guard.protectedRoleError(Number(req.params.id), actor, changed);
        if (protectedRole) return res.status(403).json({ success: false, message: protectedRole });
        if (changed.length && await guarded(req, res, 'role', 'assign')) return;
        target.role_ids = roleIds;
        await target.save();
        await revalidateRooms(req.params.id);
        await audit(req.params.id, req.user.id, 'member_roles', 'user', Number(req.params.userId), { roles: roles.map((role) => role.name) });
        await emitToServer(req.params.id, 'server:member-roles', { serverId: Number(req.params.id), userId: Number(req.params.userId), roleIds });
        res.json({ success: true, data: { userId: Number(req.params.userId), roleIds } });
    } catch (error) {
        console.error('Set member roles error:', error);
        res.status(500).json({ success: false, message: 'Roller güncellenemedi' });
    }
};

exports.kickMember = async (req, res) => {
    try {
        const found = await moderationTarget(req, res, 'kickMembers', req.params.userId);
        if (!found) return;
        await removeMember(req.params.id, found.target);
        const user = await User.findByPk(req.params.userId, { attributes: ['username'] });
        await audit(req.params.id, req.user.id, 'member_kick', 'user', Number(req.params.userId), { username: user?.username });
        res.json({ success: true });
    } catch (error) {
        console.error('Kick member error:', error);
        res.status(500).json({ success: false, message: 'Üye atılamadı' });
    }
};

// ---- Emojis ----------------------------------------------------------------

exports.createEmoji = async (req, res) => {
    try {
        const member = await membership(req.params.id, req.user.id);
        if (!member || !(await permissionsOf(member)).manageEmojis) {
            discardUpload(req.file);
            return res.status(403).json({ success: false, message: 'Emoji ekleme yetkiniz yok' });
        }
        if (!req.file) return res.status(400).json({ success: false, message: 'Emoji resmi gerekli' });
        if (req.file.size > 512 * 1024) {
            discardUpload(req.file);
            return res.status(400).json({ success: false, message: 'Emoji en fazla 512 KB olabilir' });
        }
        const name = String(req.body?.name || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 32);
        if (name.length < 2) {
            discardUpload(req.file);
            return res.status(400).json({ success: false, message: 'Emoji adı en az 2 karakter (a-z, 0-9, _) olmalı' });
        }
        const exists = await ServerEmoji.findOne({ where: { server_id: req.params.id, name } });
        if (exists) {
            discardUpload(req.file);
            return res.status(409).json({ success: false, message: 'Bu adla bir emoji zaten var' });
        }
        const count = await ServerEmoji.count({ where: { server_id: req.params.id } });
        const { maxEmojis } = await serverRules(req.params.id);
        if (maxEmojis && count >= maxEmojis) {
            discardUpload(req.file);
            return res.status(400).json({ success: false, message: `En fazla ${maxEmojis} emoji eklenebilir` });
        }
        const icon = await acceptIcon(req.file);
        if (icon.error) return res.status(400).json({ success: false, message: icon.error.replace('Sunucu resmi', 'Emoji') });
        const emoji = await ServerEmoji.create({ server_id: req.params.id, name, image_url: icon.url, created_by: req.user.id });
        await audit(req.params.id, req.user.id, 'emoji_create', 'emoji', emoji.id, { name });
        res.status(201).json({ success: true, data: { id: emoji.id, name: emoji.name, imageUrl: emoji.image_url } });
    } catch (error) {
        discardUpload(req.file);
        console.error('Create emoji error:', error);
        res.status(500).json({ success: false, message: 'Emoji eklenemedi' });
    }
};

exports.deleteEmoji = async (req, res) => {
    try {
        if (!(await requirePerm(req, res, 'manageEmojis'))) return;
        const emoji = await ServerEmoji.findOne({ where: { id: req.params.emojiId, server_id: req.params.id } });
        if (!emoji) return res.status(404).json({ success: false, message: 'Emoji bulunamadı' });
        await emoji.destroy();
        await audit(req.params.id, req.user.id, 'emoji_delete', 'emoji', emoji.id, { name: emoji.name });
        res.json({ success: true, data: { id: emoji.id } });
    } catch (error) {
        console.error('Delete emoji error:', error);
        res.status(500).json({ success: false, message: 'Emoji silinemedi' });
    }
};

// ---- Audit log -------------------------------------------------------------

exports.getAuditLog = async (req, res) => {
    try {
        if (!(await requirePerm(req, res, 'viewAuditLog'))) return;
        const entries = await ServerAuditLog.findAll({
            where: { server_id: req.params.id },
            include: [{ model: User, attributes: USER_FIELDS }],
            order: [['created_at', 'DESC']],
            limit: 100
        });
        res.json({
            success: true,
            data: entries.map((entry) => ({
                id: entry.id,
                action: entry.action,
                targetType: entry.target_type,
                targetId: entry.target_id,
                metadata: typeof entry.metadata === 'string' ? JSON.parse(entry.metadata || '{}') : (entry.metadata || {}),
                createdAt: entry.created_at || entry.createdAt,
                user: publicUser(entry.User)
            }))
        });
    } catch (error) {
        console.error('Audit log error:', error);
        res.status(500).json({ success: false, message: 'Denetim kaydı yüklenemedi' });
    }
};

// ---- Invites ---------------------------------------------------------------

function inviteCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    const bytes = crypto.randomBytes(8);
    return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

function publicInvite(invite) {
    return {
        code: invite.code,
        expiresAt: invite.expires_at || null,
        maxUses: invite.max_uses || 0,
        uses: invite.uses || 0
    };
}

exports.createInvite = async (req, res) => {
    try {
        if (!(await requirePerm(req, res, 'createInvite'))) return;
        const inviteRules = await serverRules(req.params.id);
        if (inviteRules.frozen || !inviteRules.invites) return res.status(403).json({ success: false, message: inviteRules.frozenText || 'Bu sunucuda davetler kapalı' });
        const hours = Number(req.body?.expiresInHours);
        const expiresAt = Number.isFinite(hours) && hours > 0 ? new Date(Date.now() + Math.min(hours, 24 * 30) * 3600000) : null;
        const maxUses = Math.max(0, Math.min(1000, Number(req.body?.maxUses) || 0));
        if (!req.body?.fresh) {
            const existing = await ServerInvite.findOne({
                where: {
                    server_id: req.params.id,
                    created_by: req.user.id,
                    max_uses: maxUses,
                    [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: new Date(Date.now() + 3600000) } }]
                },
                order: [['created_at', 'DESC']]
            });
            if (existing && (!expiresAt) === (!existing.expires_at)) return res.json({ success: true, data: publicInvite(existing) });
        }
        let invite = null;
        for (let attempt = 0; attempt < 5 && !invite; attempt += 1) {
            try {
                invite = await ServerInvite.create({ server_id: req.params.id, code: inviteCode(), created_by: req.user.id, expires_at: expiresAt, max_uses: maxUses });
            } catch (error) {
                if (error.name !== 'SequelizeUniqueConstraintError') throw error;
            }
        }
        if (!invite) return res.status(500).json({ success: false, message: 'Davet oluşturulamadı' });
        await audit(req.params.id, req.user.id, 'invite_create', 'invite', invite.id, { code: invite.code });
        res.status(201).json({ success: true, data: publicInvite(invite) });
    } catch (error) {
        console.error('Create invite error:', error);
        res.status(500).json({ success: false, message: 'Davet oluşturulamadı' });
    }
};

async function usableInvite(code) {
    const invite = await ServerInvite.findOne({ where: { code: String(code || '').slice(0, 16) } });
    if (!invite) return { error: 'Davet bulunamadı', status: 404 };
    if (invite.expires_at && new Date(invite.expires_at) < new Date()) return { error: 'Davetin süresi dolmuş', status: 410 };
    if (invite.max_uses && invite.uses >= invite.max_uses) return { error: 'Davet kullanım sınırına ulaştı', status: 410 };
    const server = await CommunityServer.findByPk(invite.server_id);
    if (!server) return { error: 'Sunucu bulunamadı', status: 404 };
    return { invite, server };
}

exports.previewInvite = async (req, res) => {
    try {
        const found = await usableInvite(req.params.code);
        if (found.error) return res.status(found.status).json({ success: false, message: found.error });
        const [memberCount, member] = await Promise.all([
            ServerMember.count({ where: { server_id: found.server.id } }),
            membership(found.server.id, req.user.id)
        ]);
        res.json({ success: true, data: { ...serverSummary(found.server), memberCount, isMember: !!member } });
    } catch (error) {
        console.error('Preview invite error:', error);
        res.status(500).json({ success: false, message: 'Davet yüklenemedi' });
    }
};

exports.joinInvite = async (req, res) => {
    try {
        const found = await usableInvite(req.params.code);
        if (found.error) return res.status(found.status).json({ success: false, message: found.error });
        const { invite, server } = found;
        const existing = await membership(server.id, req.user.id);
        if (!existing) {
            const joinError = await serverJoinError(server);
            if (joinError) return res.status(403).json({ success: false, message: joinError });
            if (await isBanned(server.id, req.user.id)) return res.status(403).json({ success: false, message: 'Bu sunucudan yasaklandınız' });
            await ServerMember.create({ server_id: server.id, user_id: req.user.id, role: 'member', timeout_until: await carriedTimeout(server.id, req.user.id) });
            await invite.increment('uses');
            await audit(server.id, req.user.id, 'member_join', 'invite', invite.id, { code: invite.code });
            await announceMember(server.id, req.user.id);
            await bot.onMemberJoin(server.id, req.user.id);
        }
        const data = await loadServer(server.id, req.user.id);
        res.status(existing ? 200 : 201).json({ success: true, data });
    } catch (error) {
        console.error('Join invite error:', error);
        res.status(500).json({ success: false, message: 'Sunucuya katılınamadı' });
    }
};

exports.saveChannelMessage = saveChannelMessage;
exports.membership = membership;
exports.permissionsOf = permissionsOf;
exports.publicMessage = publicMessage;
Object.assign(exports, {
    USER_FIELDS,
    audit,
    acceptIcon,
    announceMember,
    channelForMember,
    cleanMessage,
    discardUpload,
    emitToChannel,
    destroyChannel,
    destroyServer,
    emitToServer,
    messageInChannel,
    moderationTarget,
    publicUser,
    publishMessage,
    reactionsFor,
    removeMember,
    requirePerm
});
