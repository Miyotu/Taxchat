// Admin panel > Sunucular and Gruplar: rules for all of them, and the details,
// settings and actions of a single one. Every route requires an admin.
const { Op, fn, col } = require('sequelize');
const {
    CommunityServer, Conversation, ConversationMember, InviteLink, Message, ServerBan, ServerBot, ServerChannel,
    ServerEmoji, ServerInvite, ServerMember, ServerMessage, ServerRole, SystemSetting, User
} = require('../models');
const rules = require('../utils/moderationRules');
const bot = require('../utils/serverBot');
const { logAuditFromRequest } = require('../utils/audit');
const { parseJson, revalidateRooms } = require('../utils/serverAccess');
const core = require('./serverController');

const MINI = ['id', 'username', 'display_name', 'avatar_url', 'is_bot'];
const GROUP_ROLES = ['owner', 'admin', 'moderator', 'member'];

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const handler = (message, action) => async (req, res) => {
    try {
        await action(req, res);
    } catch (error) {
        core.discardUpload(req.file);
        console.error(`Admin manage: ${message}:`, error);
        if (!res.headersSent) fail(res, 500, message);
    }
};
const mini = (user) => (user ? { id: user.id, username: user.username, displayName: user.display_name || user.username, avatarUrl: user.avatar_url || '', isBot: !!user.is_bot } : null);
const created = (row) => row?.created_at || row?.createdAt || null;
const countOf = async (Model, field, ids, where = {}) => {
    if (!ids.length) return new Map();
    const rows = await Model.findAll({ where: { ...where, [field]: ids }, attributes: [field, [fn('COUNT', col('id')), 'count']], group: [field], raw: true });
    return new Map(rows.map((row) => [Number(row[field]), Number(row.count)]));
};
const record = (req, type, action, id, metadata) => logAuditFromRequest(req, `admin.${type}_${action}`, { targetType: type, targetId: Number(id), metadata });

function emit(room, event, payload) {
    try { require('../socket').getIO().to(room).emit(event, payload); } catch (_error) { /* sockets unavailable */ }
}

async function findUser(body) {
    const username = String(body?.username || '').trim().replace(/^@/, '');
    if (body?.userId) return User.findByPk(Number(body.userId));
    return username ? User.findOne({ where: { username } }) : null;
}

// ---- Rules for all servers or groups ----------------------------------------

const KINDS = new Set(['servers', 'groups']);

exports.getRules = handler('Kurallar alınamadı', async (req, res) => {
    const { kind } = req.params;
    if (!KINDS.has(kind)) return fail(res, 404, 'Bulunamadı');
    res.json({ success: true, data: { sections: rules.GLOBAL_SECTIONS[kind], values: await rules.globalRules(kind) } });
});

exports.updateRules = handler('Kurallar kaydedilemedi', async (req, res) => {
    const { kind } = req.params;
    if (!KINDS.has(kind)) return fail(res, 404, 'Bulunamadı');
    const cleaned = rules.cleanValues(rules.GLOBAL_SECTIONS[kind], req.body);
    if (cleaned.error) return fail(res, 400, cleaned.error);
    const values = await rules.saveGlobalRules(kind, cleaned.values);
    const row = await SystemSetting.findOne({ where: { setting_key: `rules.${kind}` }, attributes: ['id'] });
    await logAuditFromRequest(req, 'admin.rules_update', { targetType: 'setting', targetId: row?.id, metadata: { name: kind === 'servers' ? 'Sunucular' : 'Gruplar' } });
    res.json({ success: true, message: 'Genel kurallar kaydedildi', data: { sections: rules.GLOBAL_SECTIONS[kind], values } });
});

// ---- One server --------------------------------------------------------------

async function serverOf(req, res) {
    const server = await CommunityServer.findByPk(req.params.serverId);
    if (!server) {
        core.discardUpload(req.file);
        fail(res, 404, 'Sunucu bulunamadı');
    }
    return server;
}

async function serverDetail(server) {
    const where = { server_id: server.id };
    const [members, channels, roles, emojis, invites, bans, botRow, global] = await Promise.all([
        ServerMember.findAll({ where, include: [{ model: User, attributes: MINI }], order: [['created_at', 'ASC']], limit: 500 }),
        ServerChannel.findAll({ where, order: [['position', 'ASC'], ['id', 'ASC']] }),
        ServerRole.count({ where }),
        ServerEmoji.count({ where }),
        ServerInvite.findAll({ where, order: [['created_at', 'DESC']], limit: 100 }),
        ServerBan.findAll({ where, order: [['created_at', 'DESC']], limit: 200 }),
        ServerBot.findOne({ where }),
        rules.globalRules('servers')
    ]);
    const [messages, memberCount, people] = await Promise.all([
        countOf(ServerMessage, 'channel_id', channels.map((channel) => channel.id)),
        ServerMember.count({ where }),
        User.findAll({ where: { id: [...new Set([server.owner_id, ...bans.map((ban) => ban.user_id), ...invites.map((invite) => invite.created_by)].filter(Boolean))] }, attributes: MINI })
    ]);
    const byId = new Map(people.map((user) => [Number(user.id), mini(user)]));
    return {
        id: server.id,
        name: server.name,
        iconUrl: server.icon_url || '',
        createdAt: created(server),
        owner: byId.get(Number(server.owner_id)) || null,
        stats: { members: memberCount, channels: channels.length, roles, emojis, messages: [...messages.values()].reduce((sum, value) => sum + value, 0), bot: !!botRow?.enabled },
        sections: rules.SERVER_SECTIONS,
        values: { ...rules.ownSettings(server, rules.SERVER_SECTIONS), name: server.name },
        inherited: global,
        members: members.filter((member) => member.User).map((member) => ({ ...mini(member.User), role: member.role, joinedAt: created(member) })),
        channels: channels.map((channel) => ({ id: channel.id, name: channel.name, type: channel.type, messages: messages.get(Number(channel.id)) || 0 })),
        invites: invites.map((invite) => ({ code: invite.code, uses: invite.uses || 0, maxUses: invite.max_uses || 0, expiresAt: invite.expires_at || null, creator: byId.get(Number(invite.created_by)) || null })),
        bans: bans.map((ban) => ({ reason: ban.reason || '', createdAt: created(ban), user: byId.get(Number(ban.user_id)) || null })).filter((ban) => ban.user)
    };
}

const sendServer = async (res, server, message) => res.json({ success: true, ...(message ? { message } : {}), data: await serverDetail(server) });
const refreshServer = (server) => core.emitToServer(server.id, 'server:updated', { serverId: Number(server.id) });

exports.getServer = handler('Sunucu detayı alınamadı', async (req, res) => {
    const server = await serverOf(req, res);
    if (server) await sendServer(res, server);
});

exports.updateServer = handler('Sunucu ayarları kaydedilemedi', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    const cleaned = rules.cleanValues(rules.SERVER_SECTIONS, req.body);
    if (cleaned.error) return fail(res, 400, cleaned.error);
    const { name, ...own } = cleaned.values;
    await server.update({ ...(name ? { name } : {}), admin_settings: { ...parseJson(server.admin_settings, {}), ...own } });
    const now = await rules.serverRules(server);
    const row = await ServerBot.findOne({ where: { server_id: server.id } });
    if (row) {
        if (!now.botAllowed && row.enabled) await row.update({ enabled: false });
        await bot.syncMembership(server.id, row, await bot.isPremiumServer(server.id));
    }
    await record(req, 'server', 'settings', server.id, { name: server.name, frozen: now.frozen });
    // Puts people out of voice rooms that are closed now.
    await revalidateRooms(server.id);
    await refreshServer(server);
    await sendServer(res, server, 'Sunucu ayarları kaydedildi');
});

// Multipart with "icon", or { remove: true }.
exports.updateServerIcon = handler('Sunucu simgesi değiştirilemedi', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    if (!req.file && String(req.body?.remove) !== 'true') return fail(res, 400, 'Resim seçin');
    const icon = await core.acceptIcon(req.file);
    if (icon.error) return fail(res, 400, icon.error);
    await server.update({ icon_url: icon.url });
    await record(req, 'server', 'icon', server.id, { name: server.name });
    await refreshServer(server);
    await sendServer(res, server, req.file ? 'Simge değiştirildi' : 'Simge kaldırıldı');
});

exports.transferServer = handler('Sahiplik devredilemedi', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    const user = await findUser(req.body);
    if (!user || user.is_bot) return fail(res, 404, 'Kullanıcı bulunamadı');
    if (Number(user.id) === Number(server.owner_id)) return fail(res, 400, 'Bu kişi zaten sunucu sahibi');
    const member = await ServerMember.findOne({ where: { server_id: server.id, user_id: user.id } });
    if (!member) return fail(res, 400, 'Yeni sahip önce sunucunun üyesi olmalı');
    await ServerMember.update({ role: 'member' }, { where: { server_id: server.id, role: 'owner' } });
    await member.update({ role: 'owner', timeout_until: null });
    await server.update({ owner_id: user.id });
    await record(req, 'server', 'transfer', server.id, { name: server.name, username: user.username });
    await refreshServer(server);
    await sendServer(res, server, `Sunucu @${user.username} kullanıcısına devredildi`);
});

exports.removeServerMember = handler('Üye çıkarılamadı', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    const member = await ServerMember.findOne({ where: { server_id: server.id, user_id: req.params.userId } });
    if (!member) return fail(res, 404, 'Üye bulunamadı');
    if (member.role === 'owner') return fail(res, 400, 'Sunucu sahibi çıkarılamaz, önce sahipliği devredin');
    if (bot.isBotUser(member.user_id)) return fail(res, 400, 'Botu "Bot kullanılabilsin" ayarından kaldırın');
    await core.removeMember(server.id, member);
    await record(req, 'server', 'member_remove', server.id, { name: server.name, userId: Number(req.params.userId) });
    await sendServer(res, server, 'Üye sunucudan çıkarıldı');
});

exports.deleteServerChannel = handler('Kanal silinemedi', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    const channel = await ServerChannel.findOne({ where: { id: req.params.channelId, server_id: server.id } });
    if (!channel) return fail(res, 404, 'Kanal bulunamadı');
    await core.destroyChannel(channel);
    await record(req, 'server', 'channel_delete', server.id, { name: `${server.name} / ${channel.name}` });
    await refreshServer(server);
    await sendServer(res, server, 'Kanal silindi');
});

exports.clearServerInvites = handler('Davetler silinemedi', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    const count = await ServerInvite.destroy({ where: { server_id: server.id } });
    await record(req, 'server', 'invites_clear', server.id, { name: server.name });
    await sendServer(res, server, `${count} davet iptal edildi`);
});

exports.removeServerBan = handler('Yasak kaldırılamadı', async (req, res) => {
    const server = await serverOf(req, res);
    if (!server) return;
    if (!(await ServerBan.destroy({ where: { server_id: server.id, user_id: req.params.userId } }))) return fail(res, 404, 'Yasak bulunamadı');
    await record(req, 'server', 'unban', server.id, { name: server.name, userId: Number(req.params.userId) });
    await sendServer(res, server, 'Yasak kaldırıldı');
});

// ---- Groups --------------------------------------------------------------------

const activeMembers = { left_at: null };

exports.listGroups = handler('Gruplar alınamadı', async (req, res) => {
    const limit = 25;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const search = String(req.query.search || '').trim().slice(0, 100).replace(/[\\%_]/g, (char) => `\\${char}`);
    const where = {
        type: 'group',
        ...(search ? { name: { [Op.like]: `%${search}%` } } : {}),
        ...(req.query.filter === 'closed' ? { is_active: false } : {}),
        ...(req.query.filter === 'active' ? { is_active: true } : {})
    };
    const { count, rows } = await Conversation.findAndCountAll({ where, order: [['created_at', 'DESC'], ['id', 'DESC']], limit, offset: (page - 1) * limit });
    const ids = rows.map((group) => group.id);
    const [members, messages, owners] = await Promise.all([
        countOf(ConversationMember, 'conversation_id', ids, activeMembers),
        countOf(Message, 'conversation_id', ids),
        ids.length ? ConversationMember.findAll({ where: { conversation_id: ids, role: 'owner', ...activeMembers }, include: [{ model: User, attributes: MINI }] }) : []
    ]);
    const ownerOf = new Map(owners.map((row) => [Number(row.conversation_id), mini(row.User)]));
    res.json({
        success: true,
        total: count,
        page,
        pages: Math.max(1, Math.ceil(count / limit)),
        data: rows.map((group) => ({
            id: group.id,
            name: group.name || `Grup ${group.id}`,
            description: group.description || '',
            avatarUrl: group.avatar_url || '',
            owner: ownerOf.get(Number(group.id)) || null,
            members: members.get(Number(group.id)) || 0,
            messages: messages.get(Number(group.id)) || 0,
            isActive: group.is_active !== false,
            frozen: rules.ownSettings(group, rules.GROUP_SECTIONS).frozen,
            createdAt: created(group)
        }))
    });
});

async function groupOf(req, res) {
    const group = await Conversation.findOne({ where: { id: req.params.groupId, type: 'group' } });
    if (!group) fail(res, 404, 'Grup bulunamadı');
    return group;
}

async function groupDetail(group) {
    const where = { conversation_id: group.id };
    const [members, messages, invites] = await Promise.all([
        ConversationMember.findAll({ where: { ...where, ...activeMembers }, include: [{ model: User, attributes: MINI }], order: [['joined_at', 'ASC']], limit: 500 }),
        Message.count({ where }),
        InviteLink.count({ where: { ...where, revoked_at: null } })
    ]);
    const emojis = parseJson(group.custom_emojis, []);
    return {
        id: group.id,
        name: group.name || `Grup ${group.id}`,
        avatarUrl: group.avatar_url || '',
        createdAt: created(group),
        isActive: group.is_active !== false,
        owner: mini(members.find((member) => member.role === 'owner')?.User),
        stats: { members: members.length, messages, invites, emojis: Array.isArray(emojis) ? emojis.length : 0 },
        sections: rules.GROUP_SECTIONS,
        values: {
            ...rules.ownSettings(group, rules.GROUP_SECTIONS),
            name: group.name || '',
            description: group.description || '',
            isShareable: !!group.is_shareable,
            maxMembers: group.max_members === -1 ? 0 : (group.max_members ?? 10)
        },
        members: members.filter((member) => member.User).map((member) => ({ ...mini(member.User), role: member.role, joinedAt: member.joined_at }))
    };
}

const sendGroup = async (res, group, message) => res.json({ success: true, ...(message ? { message } : {}), data: await groupDetail(group) });

exports.getGroup = handler('Grup detayı alınamadı', async (req, res) => {
    const group = await groupOf(req, res);
    if (group) await sendGroup(res, group);
});

exports.updateGroup = handler('Grup ayarları kaydedilemedi', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    const cleaned = rules.cleanValues(rules.GROUP_SECTIONS, req.body);
    if (cleaned.error) return fail(res, 400, cleaned.error);
    const columns = {};
    const own = {};
    rules.fieldsOf(rules.GROUP_SECTIONS).forEach((field) => {
        if (!(field.key in cleaned.values)) return;
        const value = cleaned.values[field.key];
        if (field.column === 'max_members') columns.max_members = value || -1;
        else if (field.column) columns[field.column] = value;
        else own[field.key] = value;
    });
    await group.update({ ...columns, admin_settings: { ...parseJson(group.admin_settings, {}), ...own } });
    await record(req, 'group', 'settings', group.id, { name: group.name, frozen: !!own.frozen });
    await sendGroup(res, group, 'Grup ayarları kaydedildi');
});

// Closing hides the group from its members; it can be opened again.
exports.setGroupActive = handler('Grup durumu değiştirilemedi', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    const active = req.body?.active === true;
    await group.update({ is_active: active });
    await record(req, 'group', active ? 'open' : 'close', group.id, { name: group.name });
    await sendGroup(res, group, active ? 'Grup yeniden açıldı' : 'Grup kapatıldı');
});

exports.removeGroupAvatar = handler('Grup resmi kaldırılamadı', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    await group.update({ avatar_url: null });
    await record(req, 'group', 'avatar_remove', group.id, { name: group.name });
    await sendGroup(res, group, 'Grup resmi kaldırıldı');
});

async function groupMember(req, res, group, userId) {
    const member = await ConversationMember.findOne({ where: { conversation_id: group.id, user_id: userId || 0, ...activeMembers } });
    if (!member) fail(res, 404, 'Bu kişi grubun üyesi değil');
    return member;
}

async function makeGroupOwner(group, member) {
    await ConversationMember.update({ role: 'admin' }, { where: { conversation_id: group.id, role: 'owner' } });
    await member.update({ role: 'owner' });
    await group.update({ created_by: member.user_id });
}

exports.transferGroup = handler('Sahiplik devredilemedi', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    const user = await findUser(req.body);
    if (!user) return fail(res, 404, 'Kullanıcı bulunamadı');
    const member = await groupMember(req, res, group, user.id);
    if (!member) return;
    if (member.role === 'owner') return fail(res, 400, 'Bu kişi zaten grup sahibi');
    await makeGroupOwner(group, member);
    await record(req, 'group', 'transfer', group.id, { name: group.name, username: user.username });
    await sendGroup(res, group, `Grup @${user.username} kullanıcısına devredildi`);
});

exports.setGroupRole = handler('Rol değiştirilemedi', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    const role = String(req.body?.role || '');
    if (!GROUP_ROLES.includes(role) || role === 'owner') return fail(res, 400, 'Geçersiz rol');
    const member = await groupMember(req, res, group, req.params.userId);
    if (!member) return;
    if (member.role === 'owner') return fail(res, 400, 'Önce sahipliği başka bir üyeye devredin');
    await member.update({ role });
    await record(req, 'group', 'role', group.id, { name: group.name, userId: Number(req.params.userId), role });
    await sendGroup(res, group, 'Rol değiştirildi');
});

exports.removeGroupMember = handler('Üye çıkarılamadı', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    const member = await groupMember(req, res, group, req.params.userId);
    if (!member) return;
    if (member.role === 'owner') return fail(res, 400, 'Grup sahibi çıkarılamaz, önce sahipliği devredin');
    await member.update({ left_at: new Date() });
    // Their open window must stop getting new messages as well.
    try { require('../socket').getIO().in(`user:${member.user_id}`).socketsLeave(`conversation:${group.id}`); } catch (_error) { /* sockets unavailable */ }
    emit(`conversation:${group.id}`, 'group:member-removed', { conversationId: group.id, userId: Number(member.user_id) });
    await record(req, 'group', 'member_remove', group.id, { name: group.name, userId: Number(req.params.userId) });
    await sendGroup(res, group, 'Üye gruptan çıkarıldı');
});

exports.clearGroupInvites = handler('Davet linkleri iptal edilemedi', async (req, res) => {
    const group = await groupOf(req, res);
    if (!group) return;
    const [count] = await InviteLink.update({ revoked_at: new Date() }, { where: { conversation_id: group.id, revoked_at: null } });
    await record(req, 'group', 'invites_clear', group.id, { name: group.name });
    await sendGroup(res, group, `${count} davet linki iptal edildi`);
});
