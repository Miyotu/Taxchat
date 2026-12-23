// Community server features that sit on top of serverController: reading state,
// notification settings, server profiles, moderation, reactions, role pickers
// and link previews.
const {
    ServerChannel,
    ServerMessage,
    ServerRole,
    ServerBan,
    ServerMessageReaction,
    ServerEmoji,
    User
} = require('../models');
const access = require('../utils/serverAccess');
const { getLinkPreview } = require('../utils/linkPreview');
const core = require('./serverController');

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const handler = (label, message, fn) => async (req, res) => {
    try {
        await fn(req, res);
    } catch (error) {
        core.discardUpload(req.file);
        console.error(`${label} error:`, error);
        if (!res.headersSent) fail(res, 500, message);
    }
};

function emitToUser(userId, event, payload) {
    try {
        require('../socket').getIO().to(`user:${userId}`).emit(event, payload);
    } catch (_error) { /* sockets unavailable */ }
}

// ---- Reading and notifications ---------------------------------------------

exports.markChannelRead = handler('Mark channel read', 'Kanal okundu olarak işaretlenemedi', async (req, res) => {
    const found = await core.channelForMember(req, res);
    if (!found) return;
    const lastReadId = await access.markRead(req.user.id, found.channel.id);
    const data = { serverId: Number(found.channel.server_id), channelId: found.channel.id, lastReadId };
    emitToUser(req.user.id, 'server:read', data);
    res.json({ success: true, data });
});

// Body: { level?, muted?, channels?: { [channelId]: level | null } }; null = server default.
exports.updateNotifications = handler('Update notifications', 'Bildirim ayarları kaydedilemedi', async (req, res) => {
    const member = await core.membership(req.params.id, req.user.id);
    if (!member) return fail(res, 404, 'Sunucu bulunamadı');
    const { level, muted, channels } = req.body || {};
    if (level !== undefined) {
        if (!access.NOTIFY_LEVELS.includes(level)) return fail(res, 400, 'Geçersiz bildirim seviyesi');
        member.notify_level = level;
    }
    if (muted !== undefined) member.is_muted = !!muted;
    if (channels && typeof channels === 'object') {
        const rows = await ServerChannel.findAll({ where: { server_id: member.server_id }, attributes: ['id'] });
        const valid = new Set(rows.map((row) => String(row.id)));
        const merged = { ...access.notificationsOf(member).channels };
        Object.entries(channels).forEach(([id, value]) => {
            if (!valid.has(String(id))) return;
            if (access.NOTIFY_LEVELS.includes(value)) merged[id] = value;
            else delete merged[id];
        });
        member.channel_notify = Object.fromEntries(Object.entries(merged).filter(([id]) => valid.has(String(id))));
    }
    await member.save();
    const data = access.notificationsOf(member);
    emitToUser(req.user.id, 'server:notifications', { serverId: Number(member.server_id), notifications: data });
    res.json({ success: true, data });
});

// ---- Server profile --------------------------------------------------------

exports.updateServerProfile = handler('Update server profile', 'Sunucu profili kaydedilemedi', async (req, res) => {
    const member = await core.membership(req.params.id, req.user.id);
    if (!member) {
        core.discardUpload(req.file);
        return fail(res, 404, 'Sunucu bulunamadı');
    }
    if (req.file) {
        const avatar = await core.acceptIcon(req.file);
        if (avatar.error) return fail(res, 400, avatar.error.replace('Sunucu resmi', 'Profil resmi'));
        member.avatar_url = avatar.url;
    } else if (String(req.body?.removeAvatar) === 'true') {
        member.avatar_url = null;
    }
    if (req.body?.nickname !== undefined) {
        member.nickname = core.cleanMessage(req.body.nickname).replace(/\s+/g, ' ').slice(0, 32) || null;
    }
    await member.save();
    const data = await core.announceMember(req.params.id, req.user.id, 'server:member-updated');
    res.json({ success: true, data });
});

// ---- Moderation ------------------------------------------------------------

exports.setTimeout = handler('Set timeout', 'Zaman aşımı uygulanamadı', async (req, res) => {
    const found = await core.moderationTarget(req, res, 'moderateMembers', req.params.userId);
    if (!found) return;
    const minutes = Number(req.body?.minutes);
    if (!Number.isFinite(minutes) || minutes < 0 || minutes > 28 * 24 * 60) return fail(res, 400, 'Süre en fazla 28 gün olabilir');
    const { target } = found;
    target.timeout_until = minutes ? new Date(Date.now() + minutes * 60000) : null;
    await target.save();
    const user = await User.findByPk(target.user_id, { attributes: ['username'] });
    await core.audit(req.params.id, req.user.id, minutes ? 'member_timeout' : 'member_timeout_remove', 'user', Number(target.user_id), { username: user?.username, minutes });
    const data = await core.announceMember(req.params.id, target.user_id, 'server:member-updated');
    if (minutes) await access.revalidateRooms(req.params.id);
    res.json({ success: true, data });
});

// Body: { action: 'mute' | 'unmute' | 'move' | 'disconnect', channelId? }
exports.moderateVoice = handler('Moderate voice', 'İşlem yapılamadı', async (req, res) => {
    const voice = require('../socket/serverVoiceHandler');
    const { action } = req.body || {};
    if (!['mute', 'unmute', 'move', 'disconnect'].includes(action)) return fail(res, 400, 'Geçersiz işlem');
    const muting = action === 'mute' || action === 'unmute';
    const found = await core.moderationTarget(req, res, muting ? 'muteMembers' : 'moveMembers', req.params.userId);
    if (!found) return;
    const { actor, target } = found;
    const io = require('../socket').getIO();
    const serverId = Number(req.params.id);
    const userId = Number(target.user_id);
    const user = await User.findByPk(userId, { attributes: ['username'] });
    const details = { username: user?.username };

    if (muting) {
        target.voice_muted = action === 'mute';
        await target.save();
        voice.setServerMute(io, serverId, userId, target.voice_muted);
        await core.audit(serverId, req.user.id, action === 'mute' ? 'voice_mute' : 'voice_unmute', 'user', userId, details);
        const data = await core.announceMember(serverId, userId, 'server:member-updated');
        return res.json({ success: true, data });
    }

    const from = voice.voiceChannelOf(serverId, userId);
    if (!from) return fail(res, 409, 'Bu üye şu an bir ses kanalında değil');
    if (action === 'disconnect') {
        voice.disconnectMember(io, serverId, userId, 'Bir yetkili seni ses kanalından çıkardı');
        await core.audit(serverId, req.user.id, 'voice_disconnect', 'user', userId, details);
        return res.json({ success: true });
    }

    const channel = await ServerChannel.findOne({ where: { id: Number(req.body.channelId) || 0, server_id: serverId, type: 'voice' } });
    const actorPerms = await access.permissionsOf(actor);
    if (!channel || !access.channelAccess(actor, actorPerms, channel).connect) return fail(res, 404, 'Ses kanalı bulunamadı');
    if (channel.id === from) return fail(res, 400, 'Üye zaten bu kanalda');
    const targetPerms = await access.permissionsOf(target);
    if (!access.channelAccess(target, targetPerms, channel).connect) return fail(res, 403, 'Bu üyenin o kanala girme izni yok');
    if (channel.user_limit && !targetPerms.manageChannels && voice.occupantsOf(channel.id) >= channel.user_limit) return fail(res, 409, 'Ses kanalı dolu');
    voice.moveMember(io, serverId, userId, channel);
    await core.audit(serverId, req.user.id, 'voice_move', 'user', userId, { ...details, channel: channel.name });
    res.json({ success: true });
});

exports.listBans = handler('List bans', 'Yasaklar yüklenemedi', async (req, res) => {
    if (!(await core.requirePerm(req, res, 'banMembers'))) return;
    const bans = await ServerBan.findAll({ where: { server_id: req.params.id }, order: [['created_at', 'DESC']], limit: 500 });
    const users = bans.length ? await User.findAll({ where: { id: bans.map((ban) => ban.user_id) }, attributes: core.USER_FIELDS }) : [];
    const byId = new Map(users.map((user) => [Number(user.id), user]));
    res.json({
        success: true,
        data: bans.map((ban) => ({
            reason: ban.reason || '',
            createdAt: ban.created_at || ban.createdAt || null,
            user: core.publicUser(byId.get(Number(ban.user_id)))
        })).filter((ban) => ban.user)
    });
});

exports.banMember = handler('Ban member', 'Üye yasaklanamadı', async (req, res) => {
    const userId = Number(req.body?.userId);
    if (!userId) return fail(res, 400, 'Kullanıcı gerekli');
    const found = await core.moderationTarget(req, res, 'banMembers', userId, { allowMissing: true });
    if (!found) return;
    const user = await User.findByPk(userId, { attributes: ['id', 'username'] });
    if (!user) return fail(res, 404, 'Kullanıcı bulunamadı');
    const reason = core.cleanMessage(req.body?.reason).slice(0, 255) || null;
    // The ban goes in first, so the member cannot rejoin in between.
    await ServerBan.findOrCreate({ where: { server_id: req.params.id, user_id: userId }, defaults: { reason, banned_by: req.user.id } });
    if (found.target) await core.removeMember(req.params.id, found.target);
    await core.audit(req.params.id, req.user.id, 'member_ban', 'user', userId, { username: user.username, reason });
    res.status(201).json({ success: true });
});

exports.unbanMember = handler('Unban member', 'Yasak kaldırılamadı', async (req, res) => {
    if (!(await core.requirePerm(req, res, 'banMembers'))) return;
    const removed = await ServerBan.destroy({ where: { server_id: req.params.id, user_id: req.params.userId } });
    if (!removed) return fail(res, 404, 'Yasak bulunamadı');
    const user = await User.findByPk(req.params.userId, { attributes: ['username'] });
    await core.audit(req.params.id, req.user.id, 'member_unban', 'user', Number(req.params.userId), { username: user?.username });
    res.json({ success: true });
});

// ---- Reactions -------------------------------------------------------------

const UNICODE_EMOJI = /^(?=.*[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3])[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f\u20e3]+$/u;

// Adds the caller's reaction, or removes it when it is already there.
exports.toggleReaction = handler('Toggle reaction', 'Tepki eklenemedi', async (req, res) => {
    const found = await core.messageInChannel(req, res);
    if (!found) return;
    const { message, channel, member } = found;
    if (access.timeoutOf(member)) return fail(res, 403, 'Zaman aşımındayken tepki veremezsiniz');
    const emoji = String(req.body?.emoji || '').trim();
    const where = { message_id: message.id, user_id: req.user.id, emoji };
    const custom = emoji.match(/^:([a-z0-9_]{2,32}):$/);
    if (!custom && (emoji.length > 32 || !UNICODE_EMOJI.test(emoji))) return fail(res, 400, 'Geçersiz emoji');
    const removed = await ServerMessageReaction.destroy({ where });
    if (!removed) {
        if (custom && !(await ServerEmoji.findOne({ where: { server_id: channel.server_id, name: custom[1] } }))) return fail(res, 400, 'Geçersiz emoji');
        const current = (await core.reactionsFor([message.id])).get(Number(message.id)) || [];
        if (current.length >= 20 && !current.some((entry) => entry.emoji === emoji)) return fail(res, 400, 'Bir mesaja en fazla 20 farklı tepki eklenebilir');
        await ServerMessageReaction.bulkCreate([where], { ignoreDuplicates: true });
    }
    const reactions = (await core.reactionsFor([message.id])).get(Number(message.id)) || [];
    const data = { messageId: message.id, channelId: channel.id, serverId: channel.server_id, reactions };
    core.emitToChannel(channel.id, 'server:message-reactions', data);
    res.json({ success: true, data });
});

// ---- Role picker messages --------------------------------------------------

// Body: { title, options: [{ roleId, emoji, label }] }
exports.createRolePicker = handler('Create role picker', 'Rol seçme mesajı oluşturulamadı', async (req, res) => {
    const found = await core.channelForMember(req, res);
    if (!found) return;
    const { channel, member } = found;
    if (channel.type !== 'text') return fail(res, 400, 'Rol seçme mesajı yalnızca yazı kanalına eklenebilir');
    const perms = await access.permissionsOf(member);
    if (!perms.manageRoles) return fail(res, 403, 'Bu işlem için yetkiniz yok');
    if (!access.channelAccess(member, perms, channel).sendMessages || access.timeoutOf(member)) return fail(res, 403, 'Bu kanala yazma yetkiniz yok');
    const title = core.cleanMessage(req.body?.title).slice(0, 300) || 'Rolünü seç';
    const wanted = (Array.isArray(req.body?.options) ? req.body.options : []).slice(0, 20);
    const roles = await ServerRole.findAll({ where: { server_id: channel.server_id } });
    const byId = new Map(roles.map((role) => [Number(role.id), role]));
    const seen = new Set();
    const options = [];
    for (const option of wanted) {
        const role = byId.get(Number(option?.roleId));
        if (!role || seen.has(Number(role.id))) continue;
        if (!access.isSelfAssignable(role)) return fail(res, 400, `"${role.name}" yönetim yetkisi içerdiği için herkese açılamaz`);
        seen.add(Number(role.id));
        const emoji = String(option.emoji || '').trim();
        options.push({
            roleId: Number(role.id),
            emoji: emoji.length <= 32 && UNICODE_EMOJI.test(emoji) ? emoji : '',
            label: core.cleanMessage(option.label).slice(0, 60)
        });
    }
    if (!options.length) return fail(res, 400, 'En az bir rol seçin');
    const message = await ServerMessage.create({ channel_id: channel.id, user_id: req.user.id, content: title, message_type: 'role_picker', role_options: options });
    const data = await core.publishMessage(message, channel);
    await core.audit(channel.server_id, req.user.id, 'role_picker_create', 'channel', channel.id, { channel: channel.name });
    res.status(201).json({ success: true, data });
});

exports.togglePickedRole = handler('Pick role', 'Rol değiştirilemedi', async (req, res) => {
    const found = await core.messageInChannel(req, res);
    if (!found) return;
    const { message, channel, member } = found;
    const roleId = Number(req.body?.roleId);
    const offered = message.message_type === 'role_picker' && access.parseJson(message.role_options, []).some((option) => Number(option.roleId) === roleId);
    if (!offered) return fail(res, 400, 'Bu rol seçilemez');
    const role = await ServerRole.findOne({ where: { id: roleId, server_id: channel.server_id } });
    if (!role) return fail(res, 404, 'Rol artık yok');
    // Checked again here: the role may have gained permissions since.
    if (!access.isSelfAssignable(role)) return fail(res, 403, 'Bu rol artık herkese açık değil');
    const current = access.roleIdsOf(member);
    const added = !current.includes(roleId);
    const roleIds = added ? [...current, roleId] : current.filter((id) => id !== roleId);
    member.role_ids = roleIds;
    await member.save();
    await core.emitToServer(channel.server_id, 'server:member-roles', { serverId: Number(channel.server_id), userId: Number(req.user.id), roleIds });
    await access.revalidateRooms(channel.server_id);
    res.json({ success: true, data: { roleId, added, roleIds, roleName: role.name } });
});

// ---- Link previews ---------------------------------------------------------

const previewHits = new Map();
setInterval(() => previewHits.clear(), 60000).unref();

exports.linkPreview = handler('Link preview', 'Önizleme alınamadı', async (req, res) => {
    const hits = (previewHits.get(req.user.id) || 0) + 1;
    previewHits.set(req.user.id, hits);
    if (hits > 60) return fail(res, 429, 'Çok fazla istek');
    res.json({ success: true, data: await getLinkPreview(req.query.url) });
});
