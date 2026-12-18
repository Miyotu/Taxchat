// The official AethroWire bot. One locked account (users.is_bot) is shared by
// every server; nobody can sign in to it, and users cannot create other bots.
// A server turns it on in its settings and gets its own name, avatar and rules.
const crypto = require('crypto');
const { Op } = require('sequelize');
const {
    CommunityServer,
    ServerBot,
    ServerChannel,
    ServerMember,
    ServerMessage,
    ServerRole,
    User
} = require('../models');
const { parseJson, roleIdsOf, isSelfAssignable } = require('./serverAccess');
const { getActiveSubscriptionForUser } = require('./premium');
const features = require('./botFeatures');
const { serverRules } = require('./moderationRules');

const { BUILTIN_COMMANDS, commandLimit, withDefaults } = features;

const BOT_NAME = 'Taxperia';
const BOT_AVATAR = '/assets/images/bot-taxperia.png';
const COMMAND_COOLDOWN_MS = 2000;

// Required lazily: serverController loads this file too.
const core = () => require('../controllers/serverController');

const lower = (value) => String(value || '').toLocaleLowerCase('tr');

// ---- Account ---------------------------------------------------------------

let botUserId = null;

// Creates or repairs the bot account. is_active: false keeps it out of search
// and blocks every way of signing in.
async function ensureBotUser() {
    const profile = {
        display_name: BOT_NAME,
        avatar_url: BOT_AVATAR,
        status: 'online',
        bio: 'AethroWire\'ın resmî sunucu botu.',
        is_bot: true,
        is_verified: true,
        is_active: false,
        is_admin: false,
        role: 'user'
    };
    let user = await User.findOne({ where: { is_bot: true }, order: [['id', 'ASC']] });
    if (user) {
        await user.update(profile);
    } else {
        let username = 'taxperiabot';
        while (await User.findOne({ where: { username }, attributes: ['id'] })) {
            username = `taxperiabot${crypto.randomInt(1000, 9999)}`;
        }
        user = await User.create({
            ...profile,
            username,
            email: `${username}@bot.aethrowire.com`,
            // Not a hash of anything, so no password can ever match it.
            password_hash: `!${crypto.randomBytes(24).toString('hex')}`
        });
    }
    botUserId = Number(user.id);
    return botUserId;
}

async function getBotUserId() {
    return botUserId || ensureBotUser();
}

const isBotUser = (userId) => !!botUserId && Number(userId) === botUserId;

// ---- Settings --------------------------------------------------------------

const settingsOf = (row) => withDefaults(parseJson(row?.settings, {}));

// The paid extras follow the server owner's subscription; an administrator can
// also give them to a server.
async function isPremiumServer(serverId) {
    const server = await CommunityServer.findByPk(serverId);
    if (!server) return false;
    return (await serverRules(server)).botPremium || !!(await getActiveSubscriptionForUser(server.owner_id));
}

async function activeBot(serverId) {
    const row = await ServerBot.findOne({ where: { server_id: serverId } });
    return row?.enabled ? row : null;
}

// Returns { settings } or { error }. Features and fields not sent stay as they are.
async function cleanSettings(serverId, raw, current, premium) {
    const [channels, roles] = await Promise.all([
        ServerChannel.findAll({ where: { server_id: serverId, type: 'text' }, attributes: ['id'] }),
        ServerRole.findAll({ where: { server_id: serverId } })
    ]);
    return features.cleanSettings(raw, current, { channelIds: new Set(channels.map((channel) => Number(channel.id))), roles, premium });
}

// ---- Membership ------------------------------------------------------------

// Puts the bot in (or takes it out of) the member list and keeps its server
// name and avatar in step with the owner's subscription.
async function syncMembership(serverId, row, premium) {
    const userId = await getBotUserId();
    const member = await ServerMember.findOne({ where: { server_id: serverId, user_id: userId } });
    if (!row?.enabled) {
        if (member) await core().removeMember(serverId, member, { notify: false });
        return;
    }
    const look = { nickname: (premium && row.custom_name) || null, avatar_url: (premium && row.custom_avatar_url) || null };
    if (!member) {
        await ServerMember.create({ server_id: serverId, user_id: userId, role: 'member', ...look });
        await core().announceMember(serverId, userId);
    } else if ((member.nickname || null) !== look.nickname || (member.avatar_url || null) !== look.avatar_url) {
        await member.update(look);
        await core().announceMember(serverId, userId, 'server:member-updated');
    }
}

// Called while a server loads, so an ended subscription resets the look.
async function refreshIdentity(serverId) {
    try {
        const row = await activeBot(serverId);
        if (row && (row.custom_name || row.custom_avatar_url)) await syncMembership(serverId, row, await isPremiumServer(serverId));
    } catch (error) {
        console.error('Bot identity error:', error.message);
    }
}

async function publicBot(serverId, isOwner) {
    const [row, premium] = await Promise.all([ServerBot.findOne({ where: { server_id: serverId } }), isPremiumServer(serverId)]);
    return {
        enabled: !!row?.enabled,
        premium,
        name: (premium && row?.custom_name) || BOT_NAME,
        avatarUrl: (premium && row?.custom_avatar_url) || BOT_AVATAR,
        customName: row?.custom_name || '',
        customAvatarUrl: row?.custom_avatar_url || '',
        defaultName: BOT_NAME,
        defaultAvatarUrl: BOT_AVATAR,
        commandLimit: commandLimit(premium),
        freeCommandLimit: features.FREE_COMMANDS,
        premiumCommandLimit: features.PREMIUM_COMMANDS,
        isOwner,
        features: features.FEATURES,
        settings: settingsOf(row)
    };
}

// ---- Talking ---------------------------------------------------------------

async function say(channel, content, { replyToId = null, mentionUserId = null } = {}) {
    const message = await ServerMessage.create({
        channel_id: channel.id,
        user_id: await getBotUserId(),
        content: String(content).trim().slice(0, 2000),
        message_type: 'text',
        reply_to_id: replyToId,
        mentions: mentionUserId ? { users: [Number(mentionUserId)], roles: [], everyone: false } : null
    });
    return core().publishMessage(message, channel);
}

async function fill(template, serverId, user) {
    const [server, count] = await Promise.all([
        CommunityServer.findByPk(serverId, { attributes: ['name'] }),
        ServerMember.count({ where: { server_id: serverId, user_id: { [Op.ne]: await getBotUserId() } } })
    ]);
    const values = { 'kullanıcı': `@${user.username}`, ad: user.display_name || user.username, sunucu: server?.name || '', 'üye': String(count) };
    // One pass, so a name that contains "{sunucu}" is left alone.
    return String(template).replace(/\{(kullanıcı|ad|sunucu|üye)\}/g, (_match, key) => values[key]);
}

async function announceMove(serverId, userId, key, row) {
    const config = settingsOf(row)[key];
    if (!config.enabled || !config.channelId) return;
    const [channel, user] = await Promise.all([
        ServerChannel.findOne({ where: { id: config.channelId, server_id: serverId, type: 'text' } }),
        User.findByPk(userId, { attributes: ['id', 'username', 'display_name'] })
    ]);
    if (!channel || !user) return;
    await say(channel, await fill(config.message, serverId, user), { mentionUserId: key === 'welcome' ? userId : null });
}

async function onMemberJoin(serverId, userId) {
    try {
        const row = await activeBot(serverId);
        if (!row || isBotUser(userId)) return;
        const { autoRole } = settingsOf(row);
        const autoRoleId = autoRole.enabled && autoRole.roleId;
        if (autoRoleId) {
            const [role, member] = await Promise.all([
                ServerRole.findOne({ where: { id: autoRoleId, server_id: serverId } }),
                ServerMember.findOne({ where: { server_id: serverId, user_id: userId } })
            ]);
            // Checked again: the role may have gained permissions since.
            if (role && member && isSelfAssignable(role) && !roleIdsOf(member).includes(Number(role.id))) {
                const roleIds = [...roleIdsOf(member), Number(role.id)];
                await member.update({ role_ids: roleIds });
                await core().emitToServer(serverId, 'server:member-roles', { serverId: Number(serverId), userId: Number(userId), roleIds });
            }
        }
        await announceMove(serverId, userId, 'welcome', row);
    } catch (error) {
        console.error('Bot join error:', error);
    }
}

async function onMemberLeave(serverId, userId) {
    try {
        const row = await activeBot(serverId);
        if (row && !isBotUser(userId)) await announceMove(serverId, userId, 'leave', row);
    } catch (error) {
        console.error('Bot leave error:', error);
    }
}

// ---- Commands --------------------------------------------------------------

const lastCommand = new Map(); // "serverId:userId" -> time
setInterval(() => {
    const limit = Date.now() - COMMAND_COOLDOWN_MS;
    lastCommand.forEach((at, key) => { if (at < limit) lastCommand.delete(key); });
}, 60000).unref();

async function commandReply(name, serverId, user, settings, premium) {
    const custom = settings.commands.list.slice(0, commandLimit(premium));
    switch (name) {
        case 'yardım':
        case 'yardim': {
            const all = [...BUILTIN_COMMANDS, ...custom.map((command) => command.name)];
            return `Komutlar: ${all.map((item) => `${settings.commands.prefix}${item}`).join(', ')}`;
        }
        case 'ping': return 'Pong! 🏓';
        case 'zar': return `🎲 ${crypto.randomInt(1, 7)}`;
        case 'yazıtura':
        case 'yazitura': return crypto.randomInt(2) ? '🪙 Yazı' : '🪙 Tura';
        case 'sunucu': return fill('{sunucu} — {üye} üye', serverId, user);
        default: {
            const command = custom.find((item) => item.name === name);
            return command ? fill(command.reply, serverId, user) : null;
        }
    }
}

async function onMessage(message, channel) {
    try {
        if ((message.message_type || 'text') !== 'text' || isBotUser(message.user_id)) return;
        const row = await activeBot(channel.server_id);
        if (!row) return;
        const settings = settingsOf(row);
        const { enabled, prefix } = settings.commands;
        const content = String(message.content || '').trim();
        if (!enabled || !content.startsWith(prefix)) return;
        const name = lower(content.slice(prefix.length).split(/\s+/)[0]);
        if (!name) return;
        const key = `${channel.server_id}:${message.user_id}`;
        if (Date.now() - (lastCommand.get(key) || 0) < COMMAND_COOLDOWN_MS) return;
        const [user, premium] = await Promise.all([
            User.findByPk(message.user_id, { attributes: ['id', 'username', 'display_name'] }),
            isPremiumServer(channel.server_id)
        ]);
        const reply = user && await commandReply(name, channel.server_id, user, settings, premium);
        if (!reply) return;
        lastCommand.set(key, Date.now());
        await say(channel, reply, { replyToId: message.id });
    } catch (error) {
        console.error('Bot command error:', error);
    }
}

module.exports = {
    BOT_NAME,
    BOT_AVATAR,
    activeBot,
    cleanSettings,
    ensureBotUser,
    getBotUserId,
    isBotUser,
    isPremiumServer,
    onMemberJoin,
    onMemberLeave,
    onMessage,
    publicBot,
    refreshIdentity,
    say,
    settingsOf,
    syncMembership
};
