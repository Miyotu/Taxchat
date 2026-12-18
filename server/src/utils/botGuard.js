// The bot's guards. checkMessage() runs before a message is saved, checkAction()
// before a channel or role is created, changed or deleted. Both return the text
// to refuse with, or null. Counters live in memory and reset on restart.
const {
    ServerBan,
    ServerCategory,
    ServerChannel,
    ServerInvite,
    ServerMember,
    ServerRole,
    User
} = require('../models');
const { parseJson, roleIdsOf, overwritesOf, revalidateRooms } = require('./serverAccess');
const bot = require('./serverBot');

const core = () => require('../controllers/serverController');
const lower = (value) => String(value || '').toLocaleLowerCase('tr');
const STRIKE_WINDOW = 10 * 60000;

const isExempt = (member, config, channelId = null) => roleIdsOf(member).some((id) => config.exemptRoles.includes(id))
    || (channelId !== null && (config.exemptChannels || []).includes(Number(channelId)));

// ---- Counters --------------------------------------------------------------

const recentMessages = new Map(); // "server:user" -> { times, last, repeats, batchId, batchCount }
const strikes = new Map();        // "server:user:feature" -> [time]
const recentActions = new Map();  // "server:user:feature" -> { items: [{ at, restore }], punishedAt }
const lastNotes = new Map();      // "server:user:feature" -> time

setInterval(() => {
    const now = Date.now();
    recentMessages.forEach((entry, key) => { if (now - entry.at > 120000) recentMessages.delete(key); });
    strikes.forEach((list, key) => { if (now - list.at(-1) > STRIKE_WINDOW) strikes.delete(key); });
    recentActions.forEach((entry, key) => { if (now - entry.items.at(-1).at > 86400000) recentActions.delete(key); });
    lastNotes.forEach((at, key) => { if (now - at > 60000) lastNotes.delete(key); });
}, 60000).unref();

// ---- Punishments -----------------------------------------------------------

const PUNISHMENT_TEXT = { timeout: 'zaman aşımı uygulandı', kick: 'sunucudan atıldı', ban: 'yasaklandı', removeRoles: 'rolleri alındı' };

async function punish(serverId, member, config, reason) {
    const userId = Number(member.user_id);
    const [user, botId] = await Promise.all([User.findByPk(userId, { attributes: ['id', 'username'] }), bot.getBotUserId()]);
    const audit = (action, extra = {}) => core().audit(serverId, botId, action, 'user', userId, { username: user?.username, reason, ...extra });
    switch (config.punishment) {
        case 'timeout':
            await member.update({ timeout_until: new Date(Date.now() + config.timeoutMinutes * 60000) });
            await audit('member_timeout', { minutes: config.timeoutMinutes });
            await core().announceMember(serverId, userId, 'server:member-updated');
            await revalidateRooms(serverId);
            break;
        case 'removeRoles':
            await member.update({ role_ids: [] });
            await audit('member_roles', { roles: [] });
            await core().emitToServer(serverId, 'server:member-roles', { serverId: Number(serverId), userId, roleIds: [] });
            await revalidateRooms(serverId);
            break;
        case 'ban':
            await ServerBan.findOrCreate({ where: { server_id: serverId, user_id: userId }, defaults: { reason, banned_by: botId } });
            await core().removeMember(serverId, member);
            await audit('member_ban');
            break;
        case 'kick':
            await core().removeMember(serverId, member);
            await audit('member_kick');
            break;
        default:
    }
}

// A line in the log channel, at most one per member and guard every 10 seconds.
async function note(serverId, settings, key, userId, title, detail, always = false) {
    const id = `${serverId}:${userId}:${key}`;
    if (!settings.log.enabled || !settings.log.channelId) return;
    if (!always && Date.now() - (lastNotes.get(id) || 0) < 10000) return;
    lastNotes.set(id, Date.now());
    const [channel, user] = await Promise.all([
        ServerChannel.findOne({ where: { id: settings.log.channelId, server_id: serverId, type: 'text' } }),
        User.findByPk(userId, { attributes: ['username'] })
    ]);
    if (channel) await bot.say(channel, `🛡️ ${title}: ${user?.username || 'üye'} — ${detail}`);
}

// ---- Messages --------------------------------------------------------------

// Whole words and, with *, word beginnings. Short stems that also start
// ordinary words ("götür", "pic", "sık") are only listed as whole words.
const PROFANITY = [
    'amk', 'amq', 'aq', 'sik', 'göt', 'piç', 'oç', 'shit', 'dick', 'götü', 'götün*', 'götver*', 'piçler*', 'piçsin', 'orospu*', 'oruspu*',
    'siktir*', 'sikti*', 'sikey*', 'siker*', 'sikim*', 'sikik*', 'sikiş*', 'amına*', 'amını', 'amcık*', 'amcığ*', 'yarrak*', 'yarrağ*',
    'taşşak*', 'pezevenk*', 'pezeveng*', 'gavat*', 'kahpe*', 'puşt*', 'ibne*', 'fuck*', 'motherfuck*', 'bitch*', 'asshole*', 'cunt*'
];
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's' };

// "$1KT1R", "siiiktir" and "s i k t i r" all become "siktir".
function wordsOf(content) {
    const plain = lower(content);
    const softened = plain.replace(/[\p{L}\p{N}@$]*\p{L}[\p{L}\p{N}@$]*/gu, (word) => word.replace(/[01345@$]/g, (char) => LEET[char])).replace(/(\p{L})\1{2,}/gu, '$1');
    const split = (value) => value.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const joined = [];
    let run = '';
    for (const word of [...split(softened), '']) {
        if (word.length === 1) run += word;
        else {
            if (run.length >= 3) joined.push(run);
            run = '';
        }
    }
    return [...new Set([...split(plain), ...split(softened), ...joined])];
}

function hasListedWord(content, list, allowed = []) {
    const words = wordsOf(content);
    const skip = new Set(allowed);
    const phrases = ` ${lower(content).split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ')} `;
    return list.some((entry) => {
        const open = entry.endsWith('*');
        const wanted = entry.replace(/\*/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');
        if (!wanted || skip.has(wanted)) return false;
        if (wanted.includes(' ')) return phrases.includes(open ? ` ${wanted}` : ` ${wanted} `);
        return words.some((word) => !skip.has(word) && (open ? word.startsWith(wanted) : word === wanted));
    });
}

const INVITE = /(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg|t\.me|telegram\.me|chat\.whatsapp\.com|aethrowire\.com\/invite)\/([\w+-]+)/gi;
const LINK = /https?:\/\/([^\s/?#\\]+)|((?:[a-z0-9çğıöşü-]+\.)+(?:com|net|org|gg|io|xyz|shop|site|online|store|info|biz|co|me|tv|app|dev|link|click|top|club|fun|live|tr|ru|de|uk|tk|ml))(?!\.?[\p{L}\p{N}])/giu;

async function isAdvert(serverId, config, content) {
    if (config.invites) {
        for (const match of content.matchAll(INVITE)) {
            const own = /aethrowire/i.test(match[0]) && await ServerInvite.findOne({ where: { server_id: serverId, code: match[1] } });
            if (!own) return true;
        }
    }
    if (!config.links) return false;
    const allowed = config.domains.map((domain) => domain.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]);
    return [...content.matchAll(LINK)].some((match) => {
        // "user:pass@host" and ports must not hide the real address.
        const host = lower(match[1] || match[2]).split('@').pop().replace(/:\d+$/, '').replace(/^www\./, '');
        return !allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
    });
}

function spamReason(serverId, userId, config, content, batchId) {
    const key = `${serverId}:${userId}`;
    const now = Date.now();
    const entry = recentMessages.get(key) || { times: [], last: '', lastAt: 0, repeats: 0 };
    entry.at = now;
    recentMessages.set(key, entry);
    // One submit with several files arrives as separate messages.
    if (batchId && entry.batchId === batchId && entry.batchCount < 11) {
        entry.batchCount += 1;
        return null;
    }
    const mentions = new Set([...lower(content).matchAll(/(?:^|[^\p{L}\p{N}_])@([\p{L}\p{N}_.-]+)/gu)].map((match) => match[1]));
    if (config.mentions && mentions.size > config.mentions) return 'tek mesajda çok fazla kişi etiketlediniz';
    entry.times = entry.times.filter((at) => now - at < config.seconds * 1000);
    if (entry.times.length >= config.messages) return 'çok hızlı mesaj atıyorsunuz';
    const same = lower(content).replace(/\s+/g, ' ').trim();
    const repeats = same && same === entry.last && now - entry.lastAt < 60000 ? entry.repeats + 1 : 1;
    if (config.repeats && same && repeats > config.repeats) return 'aynı mesajı tekrarlıyorsunuz';
    Object.assign(entry, { last: same, lastAt: now, repeats, batchId: batchId || null, batchCount: 1 });
    entry.times.push(now);
    return null;
}

async function checkMessage(channel, member, perms, content, { batchId = null, edited = false } = {}) {
    const serverId = channel.server_id;
    if (!member || perms.manageMessages || perms.administrator) return null;
    const row = await bot.activeBot(serverId);
    if (!row) return null;
    const settings = bot.settingsOf(row);
    const applies = (key) => settings[key].enabled && !isExempt(member, settings[key], channel.id);

    let hit = null;
    if (applies('profanityGuard') && hasListedWord(content, [...(settings.profanityGuard.builtin ? PROFANITY : []), ...settings.profanityGuard.words], settings.profanityGuard.allowed)) {
        hit = ['profanityGuard', 'Küfür Koruması', 'mesajınız bu sunucuda yasaklı bir kelime içeriyor'];
    } else if (applies('adGuard') && await isAdvert(serverId, settings.adGuard, content)) {
        hit = ['adGuard', 'Reklam Koruması', 'bu sunucuda davet veya bağlantı paylaşılamaz'];
    } else if (!edited && applies('spamGuard')) {
        const reason = spamReason(serverId, member.user_id, settings.spamGuard, content, batchId);
        if (reason) hit = ['spamGuard', 'Spam Koruması', reason];
    }
    if (!hit) return null;

    const [key, title, reason] = hit;
    const config = settings[key];
    let punished = false;
    if (config.punishment !== 'block') {
        const id = `${serverId}:${member.user_id}:${key}`;
        const list = [...(strikes.get(id) || []), Date.now()].filter((at) => Date.now() - at < STRIKE_WINDOW);
        punished = list.length >= config.strikes;
        if (punished) strikes.delete(id);
        else strikes.set(id, list);
    }
    try {
        if (punished) await punish(serverId, member, config, title);
        await note(serverId, settings, key, member.user_id, title, punished ? PUNISHMENT_TEXT[config.punishment] : 'mesajı engellendi', punished);
    } catch (error) {
        console.error('Bot guard error:', error);
    }
    return `${title}: ${reason}`;
}

// ---- Channel and role actions ----------------------------------------------

const snapshots = {
    channel: (channel) => {
        const data = { ...channel.get({ plain: true }), permission_overwrites: overwritesOf(channel) };
        return async () => { if (!(await ServerChannel.findByPk(data.id))) await ServerChannel.create(data); };
    },
    category: async (category) => {
        const data = category.get({ plain: true });
        const channels = await ServerChannel.findAll({ where: { category_id: data.id }, attributes: ['id'] });
        return async () => {
            if (await ServerCategory.findByPk(data.id)) return;
            await ServerCategory.create(data);
            await ServerChannel.update({ category_id: data.id }, { where: { id: channels.map((channel) => channel.id), category_id: null } });
        };
    },
    // The same id is used again, so members and channel permissions fit.
    role: async (role) => {
        const data = { ...role.get({ plain: true }), permissions: parseJson(role.permissions, {}) };
        const id = Number(data.id);
        const [members, channels] = await Promise.all([
            ServerMember.findAll({ where: { server_id: data.server_id } }),
            ServerChannel.findAll({ where: { server_id: data.server_id } })
        ]);
        const holders = members.filter((member) => roleIdsOf(member).includes(id)).map((member) => Number(member.user_id));
        const entries = new Map(channels.map((channel) => [channel.id, overwritesOf(channel).find((entry) => Number(entry.roleId) === id)]).filter(([, entry]) => entry));
        return async (offenderId) => {
            if (await ServerRole.findByPk(id)) return;
            await ServerRole.create(data);
            for (const member of await ServerMember.findAll({ where: { server_id: data.server_id, user_id: holders.filter((userId) => userId !== offenderId) } })) {
                if (!roleIdsOf(member).includes(id)) await member.update({ role_ids: [...roleIdsOf(member), id] });
            }
            for (const channel of await ServerChannel.findAll({ where: { id: [...entries.keys()] } })) {
                await channel.update({ permission_overwrites: [...overwritesOf(channel), entries.get(channel.id)] });
            }
        };
    }
};

const GUARDS = {
    channel: { key: 'channelGuard', title: 'Kanal Koruma', noun: 'kanal' },
    role: { key: 'roleGuard', title: 'Rol Koruma', noun: 'rol' }
};

// deleted: { kind: 'channel' | 'category' | 'role', item } when something is
// about to be deleted, so it can be brought back.
async function checkAction(serverId, userId, kind, action, deleted = null) {
    const { key, title, noun } = GUARDS[kind];
    const row = await bot.activeBot(serverId);
    if (!row) return null;
    const settings = bot.settingsOf(row);
    const config = settings[key];
    if (!config.enabled || !config.watch.includes(action)) return null;
    const member = await ServerMember.findOne({ where: { server_id: serverId, user_id: userId } });
    if (!member || member.role === 'owner' || isExempt(member, config)) return null;
    const restore = deleted && config.restore ? await snapshots[deleted.kind](deleted.item) : null;

    // No await from here to the push: parallel requests must not slip past the limit.
    const id = `${serverId}:${userId}:${key}`;
    const now = Date.now();
    const entry = recentActions.get(id) || { items: [], punishedAt: 0 };
    entry.items = entry.items.filter((item) => now - item.at < config.minutes * 60000);
    if (entry.items.length < config.limit) {
        entry.items.push({ at: now, restore });
        recentActions.set(id, entry);
        return null;
    }
    const first = now - entry.punishedAt > 10000;
    if (first) {
        entry.punishedAt = now;
        const undo = config.restore ? entry.items.map((item) => item.restore).filter(Boolean).reverse() : [];
        entry.items.forEach((item) => { item.restore = null; });
        if (!entry.items.length) entry.items.push({ at: now, restore: null });
        recentActions.set(id, entry);
        enforce(serverId, member, settings, config, key, title, undo);
    }
    return `${title}: kısa sürede çok fazla ${noun} işlemi yaptınız, işlem engellendi`;
}

async function enforce(serverId, member, settings, config, key, title, undo) {
    const userId = Number(member.user_id);
    try {
        if (config.punishment !== 'block') await punish(serverId, member, config, title);
        if (undo.length) {
            // Deletions that were already running get time to finish.
            await new Promise((resolve) => setTimeout(resolve, 1000));
            for (const restore of undo) await restore(userId);
            await revalidateRooms(serverId);
            await core().emitToServer(serverId, 'server:updated', { serverId: Number(serverId) });
        }
        const done = [PUNISHMENT_TEXT[config.punishment] || 'işlemi engellendi', undo.length ? `${undo.length} silme işlemi geri alındı` : ''].filter(Boolean).join(', ');
        await note(serverId, settings, key, userId, title, done, true);
    } catch (error) {
        console.error('Bot guard error:', error);
    }
}

// Roles that switch a guard off may only be handed out by the owner; otherwise
// an administrator could exempt themselves first.
async function protectedRoleError(serverId, actor, roleIds) {
    if (actor.role === 'owner' || !roleIds.length) return null;
    const row = await bot.activeBot(serverId);
    if (!row) return null;
    const settings = bot.settingsOf(row);
    const exempt = [settings.channelGuard, settings.roleGuard].filter((config) => config.enabled).flatMap((config) => config.exemptRoles);
    return roleIds.some((id) => exempt.includes(Number(id))) ? 'Bot korumasından muaf olan bir rolü yalnızca sunucu sahibi verebilir' : null;
}

module.exports = { checkAction, checkMessage, protectedRoleError };
