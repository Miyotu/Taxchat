// Account level restrictions set from the admin panel (ban, mute, IP bans), the
// system account that writes to users, and a readable description of a device.
const crypto = require('crypto');
const { Op } = require('sequelize');
const models = () => require('../models');

const normalizeIp = (ip) => String(ip || '').replace(/^::ffff:/, '');

const formatUntil = (date) => new Date(date).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' });

// ---- Ban and mute -----------------------------------------------------------

function isBanActive(user) {
    return !!user?.is_banned && (!user.banned_until || new Date(user.banned_until) > new Date());
}

// Timed bans end on their own. Older bans also switched the account off.
async function clearExpiredBan(user) {
    if (!user?.is_banned || isBanActive(user)) return;
    await user.update({ is_banned: false, banned_until: null, ban_reason: null, is_active: true });
}

function banMessage(user) {
    const until = user.banned_until ? ` (${formatUntil(user.banned_until)} tarihine kadar)` : '';
    return `Hesabınız yasaklandı${until}${user.ban_reason ? `. Sebep: ${user.ban_reason}` : ''}`;
}

async function muteError(userId) {
    const user = await models().User.findByPk(userId, { attributes: ['id', 'restricted_until'] });
    const until = user?.restricted_until ? new Date(user.restricted_until) : null;
    return until && until > new Date() ? `Susturuldunuz, ${formatUntil(until)} tarihine kadar mesaj gönderemezsiniz` : null;
}

// Why this person may not write in this conversation, or null. message.isFile
// marks pictures, videos, sounds and files.
async function sendError(userId, conversationId, message = {}) {
    const muted = await muteError(userId);
    if (muted) return muted;
    const groupBlock = await require('./moderationRules').groupSendError(conversationId, userId, message);
    if (groupBlock) return groupBlock;
    const systemId = await getSystemUserId();
    if (!systemId || Number(userId) === systemId) return null;
    const member = await models().ConversationMember.findOne({ where: { conversation_id: conversationId, user_id: systemId } });
    return member ? 'Bu hesap yalnızca bilgilendirme içindir, yanıt yazılamaz' : null;
}

// Ends every session and live connection of a user.
async function endSessions(userId, where = {}) {
    await models().UserSession.update(
        { is_active: false, refresh_token_hash: null, refresh_expires_at: null },
        { where: { ...where, user_id: userId } }
    );
    try {
        const io = require('../socket').getIO();
        io.sockets.sockets.forEach((socket) => {
            if (Number(socket.userId) !== Number(userId)) return;
            if (where.id && Number(socket.session?.id) !== Number(where.id)) return;
            socket.disconnect(true);
        });
    } catch (_error) { /* sockets unavailable */ }
}

// ---- System account ---------------------------------------------------------

// ".invalid" can never receive mail, so nobody can register or recover this account.
const SYSTEM_EMAIL = 'system@aethrowire.invalid';
const SYSTEM_AVATAR = '/assets/images/aethrowire-avatar.png';
let systemUserId = null;

async function getSystemUserId() {
    if (systemUserId) return systemUserId;
    const user = await models().User.findOne({ where: { email: SYSTEM_EMAIL }, attributes: ['id'] });
    systemUserId = user ? Number(user.id) : null;
    return systemUserId;
}

// Accounts made before the logo was their picture get it when the server starts.
async function refreshSystemUser() {
    await models().User.update({ avatar_url: SYSTEM_AVATAR, is_verified: true }, { where: { email: SYSTEM_EMAIL } });
}

async function getSystemUser() {
    const { User } = models();
    const existing = await User.findOne({ where: { email: SYSTEM_EMAIL } });
    if (existing) return existing;
    let username = 'aethrowire';
    for (let i = 1; await User.findOne({ where: { username } }); i += 1) username = `aethrowire${i}`;
    // Not a bcrypt hash: no password matches it, and the inactive flag blocks sign-in as well.
    const user = await User.create({
        username,
        email: SYSTEM_EMAIL,
        password_hash: `!${crypto.randomBytes(32).toString('hex')}`,
        display_name: 'AethroWire',
        avatar_url: SYSTEM_AVATAR,
        bio: 'AethroWire ekibinden resmi bilgilendirme hesabı.',
        is_verified: true,
        is_active: false
    });
    systemUserId = Number(user.id);
    return user;
}

async function systemConversation(systemId, userId) {
    const { Conversation, ConversationMember } = models();
    const mine = await ConversationMember.findAll({ where: { user_id: systemId }, attributes: ['conversation_id'], raw: true });
    const shared = mine.length
        ? await ConversationMember.findOne({ where: { user_id: userId, conversation_id: mine.map((row) => row.conversation_id) } })
        : null;
    if (shared) {
        if (shared.left_at) await shared.update({ left_at: null });
        return shared.conversation_id;
    }
    const conversation = await Conversation.create({ type: 'private', created_by: systemId });
    await ConversationMember.bulkCreate([systemId, userId].map((id) => ({ conversation_id: conversation.id, user_id: id, role: 'member' })));
    return conversation.id;
}

// Writes to a user as "AethroWire"; it arrives as a normal direct message.
async function sendSystemMessage(userId, content) {
    const { Conversation, Message, MessageStatus } = models();
    const { encryptMessage } = require('./messageEncryption');
    const system = await getSystemUser();
    const conversationId = await systemConversation(system.id, userId);
    const message = await Message.create({ conversation_id: conversationId, sender_id: system.id, content: encryptMessage(content), message_type: 'text' });
    await MessageStatus.create({ message_id: message.id, user_id: userId, status: 'sent' });
    await Conversation.update({ last_message_at: new Date() }, { where: { id: conversationId } });
    try {
        require('../socket').getIO().to(`user:${userId}`).emit('message:new', {
            conversationId,
            message: {
                id: message.id,
                conversationId,
                senderId: system.id,
                sender: { id: system.id, username: system.username, displayName: system.display_name, avatarUrl: system.avatar_url, isVerified: true },
                content,
                messageType: 'text',
                createdAt: message.created_at || message.createdAt || new Date(),
                status: 'sent'
            }
        });
    } catch (_error) { /* delivered when the user next opens the app */ }
    return { conversationId, messageId: message.id };
}

// ---- IP bans ----------------------------------------------------------------

let bannedIps = null;
let bannedIpsAt = 0;

async function bannedIpMap() {
    if (bannedIps && Date.now() - bannedIpsAt < 30000) return bannedIps;
    const rows = await models().BannedIp.findAll({
        where: { [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: new Date() } }] }
    });
    bannedIps = new Map(rows.map((row) => [row.ip_address, row.expires_at ? new Date(row.expires_at).getTime() : Infinity]));
    bannedIpsAt = Date.now();
    return bannedIps;
}

function refreshIpBans() {
    bannedIps = null;
}

async function ipBanGuard(req, res, next) {
    try {
        const until = (await bannedIpMap()).get(normalizeIp(req.ip));
        if (until && until > Date.now()) {
            return res.status(403).json({ success: false, code: 'IP_BANNED', message: 'Bu ağdan erişim engellendi' });
        }
    } catch (error) {
        console.error('IP ban check error:', error.message);
    }
    return next();
}

// ---- Devices ----------------------------------------------------------------

function describeDevice(session) {
    const ua = String(session?.device_info || '');
    const hints = `${ua} ${session?.device_name || ''} ${session?.app_name || ''}`;
    let os = 'Bilinmiyor';
    const android = ua.match(/Android ([\d.]+)/);
    const ios = ua.match(/(?:iPhone|CPU) OS ([\d_]+)/);
    const mac = ua.match(/Mac OS X ([\d_.]+)/);
    if (android || /android/i.test(hints)) os = android ? `Android ${android[1]}` : 'Android';
    else if (ios || /iphone|ipad|\bios\b/i.test(hints)) os = ios ? `iOS ${ios[1].replace(/_/g, '.')}` : 'iOS';
    else if (/Windows NT 10/.test(ua)) os = 'Windows 10/11';
    else if (/Windows NT 6\.[23]/.test(ua)) os = 'Windows 8';
    else if (/Windows NT 6\.1/.test(ua)) os = 'Windows 7';
    else if (/windows/i.test(hints)) os = 'Windows';
    else if (mac || /macos|macintosh/i.test(hints)) os = mac ? `macOS ${mac[1].replace(/_/g, '.')}` : 'macOS';
    else if (/CrOS/.test(ua)) os = 'ChromeOS';
    else if (/linux/i.test(hints)) os = 'Linux';

    let app = session?.app_name || '';
    const electron = /Electron\//.test(ua);
    const version = electron ? ua.match(/(?:aethrowire|flexchat|chatflow)[\w-]*\/([\d.]+)/i)?.[1] : null;
    const browser = [['Edge', /Edg\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Firefox', /Firefox\/(\d+)/], ['Chrome', /Chrome\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/]]
        .map(([name, pattern]) => [name, ua.match(pattern)?.[1]]).find((entry) => entry[1]);
    if (electron) app = `Masaüstü uygulaması${version ? ` ${version}` : ''}`;
    else if (/^Dart\//.test(ua) || /okhttp/i.test(ua)) app = 'Mobil uygulama';
    else if (browser) app = `${browser[0]} ${browser[1]}`;
    const type = /Android|iOS/.test(os) ? 'mobile' : 'desktop';
    return { os, osFamily: os.split(' ')[0], app: app || 'Bilinmiyor', type };
}

module.exports = {
    SYSTEM_EMAIL,
    normalizeIp,
    formatUntil,
    isBanActive,
    clearExpiredBan,
    banMessage,
    muteError,
    sendError,
    endSessions,
    sendSystemMessage,
    refreshSystemUser,
    ipBanGuard,
    refreshIpBans,
    describeDevice
};
