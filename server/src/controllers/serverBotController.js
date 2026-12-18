// Server settings > Bot. Needs "manageServer"; name and avatar also need the
// server owner's premium subscription.
const { ServerBot } = require('../models');
const bot = require('../utils/serverBot');
const { isOwnerOnly } = require('../utils/botFeatures');
const { serverRules } = require('../utils/moderationRules');
const core = require('./serverController');

const fail = (res, status, message, extra = {}) => res.status(status).json({ success: false, message, ...extra });
const PREMIUM_ONLY = 'Botun adını ve resmini değiştirmek için sunucu sahibinin premium aboneliği gerekir';

const handler = (label, message, fn) => async (req, res) => {
    try {
        await fn(req, res);
    } catch (error) {
        core.discardUpload(req.file);
        console.error(`${label} error:`, error);
        if (!res.headersSent) fail(res, 500, message);
    }
};

async function rowFor(serverId) {
    const [row] = await ServerBot.findOrCreate({ where: { server_id: serverId }, defaults: { enabled: false } });
    return row;
}

exports.getBot = handler('Get bot', 'Bot ayarları yüklenemedi', async (req, res) => {
    const member = await core.requirePerm(req, res, 'manageServer');
    if (!member) return;
    res.json({ success: true, data: await bot.publicBot(req.params.id, member.role === 'owner') });
});

// Body: { enabled?, settings?: { [feature]: { enabled?, ...fields } } }
exports.updateBot = handler('Update bot', 'Bot ayarları kaydedilemedi', async (req, res) => {
    const member = await core.requirePerm(req, res, 'manageServer');
    if (!member) return;
    const isOwner = member.role === 'owner';
    const serverId = Number(req.params.id);
    const premium = await bot.isPremiumServer(serverId);
    const row = await rowFor(serverId);
    const { enabled, settings } = req.body || {};
    const wasEnabled = !!row.enabled;
    const current = bot.settingsOf(row);
    // These guards watch administrators, so administrators may not change them
    // or get rid of the bot while one is on.
    if (!isOwner) {
        if (Object.keys(settings || {}).some(isOwnerOnly)) return fail(res, 403, 'Bu korumayı yalnızca sunucu sahibi değiştirebilir');
        if (wasEnabled && enabled === false && Object.keys(current).some((key) => isOwnerOnly(key) && current[key].enabled)) {
            return fail(res, 403, 'Kanal veya rol koruması açıkken botu yalnızca sunucu sahibi kaldırabilir');
        }
    }
    if (enabled && !wasEnabled && !(await serverRules(serverId)).botAllowed) return fail(res, 403, 'Bu sunucuda bot kullanımı yönetim tarafından kapatıldı');
    if (settings && typeof settings === 'object') {
        const cleaned = await bot.cleanSettings(serverId, settings, current, premium);
        if (cleaned.error) return fail(res, cleaned.premium ? 403 : 400, cleaned.error, cleaned.premium ? { code: 'PREMIUM_REQUIRED' } : {});
        row.settings = cleaned.settings;
    }
    if (enabled !== undefined) row.enabled = !!enabled;
    await row.save();
    if (wasEnabled !== !!row.enabled) {
        await bot.syncMembership(serverId, row, premium);
        await core.audit(serverId, req.user.id, row.enabled ? 'bot_add' : 'bot_remove', 'bot', null, null);
    } else {
        await core.audit(serverId, req.user.id, 'bot_update', 'bot', null, null);
    }
    res.json({ success: true, data: await bot.publicBot(serverId, isOwner) });
});

// Multipart: name?, serverAvatar (file)?, removeAvatar?
exports.updateBotProfile = handler('Update bot profile', 'Bot profili kaydedilemedi', async (req, res) => {
    const member = await core.requirePerm(req, res, 'manageServer');
    if (!member) {
        core.discardUpload(req.file);
        return;
    }
    const serverId = Number(req.params.id);
    if (!(await bot.isPremiumServer(serverId))) {
        core.discardUpload(req.file);
        return fail(res, 403, PREMIUM_ONLY, { code: 'PREMIUM_REQUIRED' });
    }
    const row = await rowFor(serverId);
    if (req.file) {
        const avatar = await core.acceptIcon(req.file);
        if (avatar.error) return fail(res, 400, avatar.error.replace('Sunucu resmi', 'Bot resmi'));
        row.custom_avatar_url = avatar.url;
    } else if (String(req.body?.removeAvatar) === 'true') {
        row.custom_avatar_url = null;
    }
    if (req.body?.name !== undefined) {
        const name = core.cleanMessage(req.body.name).replace(/\s+/g, ' ').slice(0, 32);
        row.custom_name = name && name !== bot.BOT_NAME ? name : null;
    }
    await row.save();
    await bot.syncMembership(serverId, row, true);
    await core.audit(serverId, req.user.id, 'bot_profile', 'bot', null, { name: row.custom_name || bot.BOT_NAME });
    res.json({ success: true, data: await bot.publicBot(serverId, member.role === 'owner') });
});
