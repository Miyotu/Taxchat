// Who may do what in a community server: role permissions, per-channel
// overwrites, mentions, notification levels and unread counts.
const { Op } = require('sequelize');
const {
    ServerChannel,
    ServerMember,
    ServerMessage,
    ServerRole,
    ServerChannelRead
} = require('../models');

const PERMISSIONS = ['administrator', 'manageServer', 'manageChannels', 'manageRoles', 'manageMessages', 'kickMembers', 'banMembers', 'moderateMembers', 'muteMembers', 'moveMembers', 'mentionEveryone', 'manageEmojis', 'viewAuditLog', 'createInvite'];
const CHANNEL_PERMISSIONS = ['viewChannel', 'sendMessages', 'connect'];
const NOTIFY_LEVELS = ['all', 'mentions', 'none'];

// MariaDB returns JSON columns as text.
function parseJson(value, fallback) {
    if (value === null || value === undefined) return fallback;
    if (typeof value !== 'string') return value;
    try { return JSON.parse(value) ?? fallback; } catch (_error) { return fallback; }
}

function cleanPermissions(raw) {
    const out = {};
    PERMISSIONS.forEach((key) => { out[key] = !!raw?.[key]; });
    return out;
}

// Apps from before a permission existed do not send it: what the role had stays.
function updatedPermissions(current, raw) {
    return cleanPermissions({ ...parseJson(current, {}), ...(raw || {}) });
}

function roleIdsOf(member) {
    const list = parseJson(member?.role_ids, []);
    return Array.isArray(list) ? list.map(Number).filter(Number.isFinite) : [];
}

function mergePermissions(member, roles) {
    if (!member) return cleanPermissions({});
    const all = cleanPermissions(Object.fromEntries(PERMISSIONS.map((key) => [key, true])));
    if (member.role === 'owner') return all;
    const ids = new Set(roleIdsOf(member));
    const merged = { createInvite: true };
    roles.filter((role) => ids.has(Number(role.id))).forEach((role) => {
        const perms = parseJson(role.permissions, {});
        PERMISSIONS.forEach((key) => { if (perms[key]) merged[key] = true; });
    });
    return merged.administrator ? all : cleanPermissions(merged);
}

// Effective server permissions: the owner and administrators have all of them.
async function permissionsOf(member) {
    if (!member) return cleanPermissions({});
    const ids = roleIdsOf(member);
    const roles = member.role !== 'owner' && ids.length
        ? await ServerRole.findAll({ where: { id: ids, server_id: member.server_id } })
        : [];
    return mergePermissions(member, roles);
}

// Nobody may hand out (or take away) a permission they do not hold themselves.
function canManageRole(actorPerms, rolePerms) {
    const perms = parseJson(rolePerms, {});
    return actorPerms.administrator || PERMISSIONS.every((key) => !perms[key] || actorPerms[key]);
}

// Roles members may give themselves: nothing beyond what everyone already has.
function isSelfAssignable(role) {
    const perms = parseJson(role.permissions, {});
    return PERMISSIONS.every((key) => key === 'createInvite' || !perms[key]);
}

function overwritesOf(channel) {
    const list = parseJson(channel?.permission_overwrites, []);
    return Array.isArray(list) ? list : [];
}

function cleanOverwrites(raw, validRoleIds) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    return raw.slice(0, 100).map((entry) => {
        const roleId = entry?.roleId === 'everyone' ? 'everyone' : Number(entry?.roleId);
        if ((roleId !== 'everyone' && !validRoleIds.has(roleId)) || seen.has(roleId)) return null;
        seen.add(roleId);
        const pick = (list) => CHANNEL_PERMISSIONS.filter((key) => Array.isArray(list) && list.includes(key));
        const allow = pick(entry.allow);
        const deny = pick(entry.deny).filter((key) => !allow.includes(key));
        return allow.length || deny.length ? { roleId, allow, deny } : null;
    }).filter(Boolean);
}

// @everyone first, then the member's roles; an allow on any role beats a deny.
function channelAccess(member, perms, channel) {
    const access = { viewChannel: true, sendMessages: true, connect: true };
    if (!member) return { viewChannel: false, sendMessages: false, connect: false };
    if (member.role === 'owner' || perms.administrator) return access;
    const list = overwritesOf(channel);
    const apply = (entries) => {
        entries.forEach((entry) => (entry.deny || []).forEach((key) => { access[key] = false; }));
        entries.forEach((entry) => (entry.allow || []).forEach((key) => { access[key] = true; }));
    };
    const ids = new Set(roleIdsOf(member));
    apply(list.filter((entry) => entry.roleId === 'everyone'));
    apply(list.filter((entry) => ids.has(Number(entry.roleId))));
    if (!access.viewChannel) return { viewChannel: false, sendMessages: false, connect: false };
    return access;
}

function timeoutOf(member) {
    const until = member?.timeout_until ? new Date(member.timeout_until) : null;
    return until && until > new Date() ? until : null;
}

// Every member of the channel's server who can see the channel.
async function channelAudience(channel) {
    const [members, roles] = await Promise.all([
        ServerMember.findAll({ where: { server_id: channel.server_id } }),
        ServerRole.findAll({ where: { server_id: channel.server_id } })
    ]);
    return members.filter((member) => channelAccess(member, mergePermissions(member, roles), channel).viewChannel);
}

// Drops sockets from channel rooms their user may no longer read.
async function revalidateRooms(serverId) {
    try {
        const io = require('../socket').getIO();
        const [channels, members, roles] = await Promise.all([
            ServerChannel.findAll({ where: { server_id: serverId } }),
            ServerMember.findAll({ where: { server_id: serverId } }),
            ServerRole.findAll({ where: { server_id: serverId } })
        ]);
        const byUser = new Map(members.map((member) => [Number(member.user_id), member]));
        // Required here: moderationRules loads this file too.
        const rules = await require('./moderationRules').serverRules(serverId);
        const voiceOpen = rules.voice && !rules.frozen;
        for (const channel of channels) {
            const room = `server-channel:${channel.id}`;
            const sockets = await io.in(room).fetchSockets();
            sockets.forEach((remote) => {
                const userId = Number(remote.userId ?? remote.data?.userId ?? io.sockets.sockets.get(remote.id)?.userId);
                const member = byUser.get(userId);
                if (!channelAccess(member, mergePermissions(member, roles), channel).viewChannel) remote.leave(room);
            });
            if (channel.type === 'voice') {
                await require('../socket/serverVoiceHandler').evictWithoutAccess(io, channel.id, (userId) => {
                    const member = byUser.get(Number(userId));
                    return voiceOpen && channelAccess(member, mergePermissions(member, roles), channel).connect && !timeoutOf(member);
                });
            }
        }
    } catch (error) {
        console.error('Revalidate server rooms error:', error.message);
    }
}

// ---- Mentions and notifications --------------------------------------------

function parseMentions(content, { members, roles, canEveryone, replyUserId }) {
    const text = String(content || '').toLocaleLowerCase('tr');
    const names = new Set([...text.matchAll(/(?:^|[^\p{L}\p{N}_])@([\p{L}\p{N}_.-]+)/gu)].flatMap((match) => [match[1], match[1].replace(/[.-]+$/, '')]));
    const users = new Set(members.filter((entry) => names.has(String(entry.username || '').toLocaleLowerCase('tr'))).map((entry) => Number(entry.id)));
    if (replyUserId) users.add(Number(replyUserId));
    const roleIds = roles.filter((role) => {
        const name = String(role.name || '').toLocaleLowerCase('tr');
        if (!name) return false;
        const at = text.indexOf(`@${name}`);
        return at !== -1 && !/[\p{L}\p{N}_]/u.test(text.charAt(at + name.length + 1));
    }).map((role) => Number(role.id));
    return { users: [...users], roles: roleIds, everyone: !!canEveryone && names.has('everyone') };
}

function isMentioned(rawMentions, member) {
    const mentions = parseJson(rawMentions, null);
    if (!mentions || !member) return false;
    if (mentions.everyone || (mentions.users || []).includes(Number(member.user_id))) return true;
    const ids = roleIdsOf(member);
    return (mentions.roles || []).some((id) => ids.includes(Number(id)));
}

function notificationsOf(member) {
    const channels = parseJson(member?.channel_notify, {});
    return {
        level: NOTIFY_LEVELS.includes(member?.notify_level) ? member.notify_level : 'mentions',
        muted: !!member?.is_muted,
        channels: channels && typeof channels === 'object' && !Array.isArray(channels) ? channels : {}
    };
}

function shouldNotify(member, channelId, mentioned) {
    const settings = notificationsOf(member);
    if (settings.muted) return false;
    const level = settings.channels[channelId] || settings.level;
    return level === 'all' || (level === 'mentions' && mentioned);
}

// ---- Unread ----------------------------------------------------------------

// { channelId: { unread, mentions, lastReadId } } for the given text channels.
// A channel seen for the first time starts as read, so old history is not "new".
async function unreadFor(userId, channels, memberByServer) {
    const result = {};
    const ids = channels.map((channel) => channel.id);
    if (!ids.length) return result;
    const reads = await ServerChannelRead.findAll({ where: { user_id: userId, channel_id: ids } });
    const readBy = new Map(reads.map((row) => [Number(row.channel_id), Number(row.last_read_id)]));
    const missing = ids.filter((id) => !readBy.has(Number(id)));
    for (const channelId of missing) {
        const latest = Number(await ServerMessage.max('id', { where: { channel_id: channelId } })) || 0;
        readBy.set(Number(channelId), latest);
    }
    if (missing.length) {
        await ServerChannelRead.bulkCreate(
            missing.map((id) => ({ user_id: userId, channel_id: id, last_read_id: readBy.get(Number(id)) })),
            { ignoreDuplicates: true }
        );
    }
    ids.forEach((id) => { result[id] = { unread: 0, mentions: 0, lastReadId: readBy.get(Number(id)) }; });
    const messages = await ServerMessage.findAll({
        where: {
            user_id: { [Op.ne]: userId },
            [Op.or]: ids.map((id) => ({ channel_id: id, id: { [Op.gt]: readBy.get(Number(id)) } }))
        },
        attributes: ['id', 'channel_id', 'mentions'],
        order: [['id', 'DESC']],
        limit: 1000
    });
    const serverOf = new Map(channels.map((channel) => [Number(channel.id), Number(channel.server_id)]));
    messages.forEach((message) => {
        const entry = result[message.channel_id];
        if (!entry) return;
        entry.unread += 1;
        if (isMentioned(message.mentions, memberByServer.get(serverOf.get(Number(message.channel_id))))) entry.mentions += 1;
    });
    return result;
}

async function markRead(userId, channelId) {
    const latest = Number(await ServerMessage.max('id', { where: { channel_id: channelId } })) || 0;
    const [row, created] = await ServerChannelRead.findOrCreate({
        where: { user_id: userId, channel_id: channelId },
        defaults: { last_read_id: latest }
    });
    if (!created && Number(row.last_read_id) < latest) await row.update({ last_read_id: latest });
    return latest;
}

module.exports = {
    PERMISSIONS,
    CHANNEL_PERMISSIONS,
    NOTIFY_LEVELS,
    parseJson,
    cleanPermissions,
    updatedPermissions,
    roleIdsOf,
    mergePermissions,
    permissionsOf,
    canManageRole,
    isSelfAssignable,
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
};
