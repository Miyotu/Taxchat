// Rules administrators set for community servers and groups, for all of them or
// for a single one. The admin panel (web and mobile) draws its forms from the
// lists below; the rest of the API asks serverRules() / groupRules() what applies.
const models = () => require('../models');
const { parseJson } = require('./serverAccess');

const toggle = (key, label, hint, value) => ({ key, type: 'toggle', label, hint, value });
const number = (key, label, hint, value, min, max, extra = {}) => ({ key, type: 'number', label, hint, value, min, max, ...extra });
const note = { title: 'Yönetici notu', fields: [{ key: 'note', type: 'textarea', label: 'Not', hint: 'Yalnızca yöneticiler görür.', value: '', max: 2000 }] };
const INHERIT = 'Boş bırakırsan genel kural geçerli olur. 0 sınırsız demektir.';

const status = (what, reason) => ({
    title: 'Durum',
    fields: [
        toggle('frozen', 'Dondur', what, false),
        { key: 'frozenReason', type: 'text', label: 'Üyelere gösterilecek sebep', hint: reason, value: '', max: 200, showIf: { key: 'frozen', values: [true] } }
    ]
});

// "column" fields live in the table itself, the others in admin_settings.
const SERVER_SECTIONS = [
    {
        title: 'Genel',
        fields: [
            { key: 'name', type: 'text', label: 'Sunucu adı', value: '', max: 100, required: true, column: 'name' },
            toggle('verified', 'Onaylı sunucu', 'Sunucu adının yanında mavi onay rozeti görünür.', false)
        ]
    },
    status('Kimse mesaj yazamaz, sese giremez ve sunucuya katılamaz. Eski mesajlar okunabilir.', 'Boş bırakırsan genel bir açıklama gösterilir.'),
    {
        title: 'Sınırlar',
        hint: INHERIT,
        fields: [
            number('maxMembers', 'En fazla üye', '', null, 0, 1000000, { nullable: true }),
            number('maxChannels', 'En fazla kanal', '', null, 0, 500, { nullable: true }),
            number('maxRoles', 'En fazla rol', '', null, 0, 250, { nullable: true }),
            number('maxEmojis', 'En fazla emoji', '', null, 0, 500, { nullable: true })
        ]
    },
    {
        title: 'İzinler',
        fields: [
            toggle('invites', 'Davet ve katılım', 'Kapalıyken davet oluşturulamaz ve yeni üye katılamaz.', true),
            toggle('uploads', 'Dosya gönderme', 'Resim, video, ses ve dosyalar.', true),
            toggle('voice', 'Ses kanalları', 'Kapatınca içeridekiler de çıkarılır.', true)
        ]
    },
    {
        title: 'Bot',
        fields: [
            toggle('botAllowed', 'Bot kullanılabilsin', 'Kapatınca bot sunucudan çıkar.', true),
            toggle('botPremium', 'Bot premium özelliklerini hediye et', 'Sahibin aboneliği olmasa da botun adı, resmi ve ek komutları açılır.', false)
        ]
    },
    note
];

const GROUP_SECTIONS = [
    {
        title: 'Genel',
        fields: [
            { key: 'name', type: 'text', label: 'Grup adı', value: '', max: 100, required: true, column: 'name' },
            { key: 'description', type: 'textarea', label: 'Açıklama', value: '', max: 500, column: 'description' },
            { ...toggle('isShareable', 'Paylaşımla katılım', 'Gruba, paylaşılan grup kartından katılınabilir.', false), column: 'is_shareable' }
        ]
    },
    status('Kimse mesaj yazamaz, arama başlatamaz ve gruba katılamaz. Eski mesajlar okunabilir.', 'Boş bırakırsan genel bir açıklama gösterilir.'),
    {
        title: 'Sınırlar',
        fields: [
            number('maxMembers', 'En fazla üye', '0 sınırsız demektir.', 10, 0, 100000, { column: 'max_members' }),
            number('slowmodeSeconds', 'Yavaş mod (saniye)', 'Bir üye iki mesaj arasında bu kadar bekler. Sahip ve yöneticiler etkilenmez. 0 kapalı demektir.', 0, 0, 21600),
            number('maxEmojis', 'En fazla özel emoji', 'Boş bırakırsan grup sahibinin planı geçerli olur.', null, 1, 200, { nullable: true })
        ]
    },
    {
        title: 'İzinler',
        fields: [
            toggle('invites', 'Davet ve katılım', 'Kapalıyken davet linkleri çalışmaz ve üye eklenemez.', true),
            toggle('uploads', 'Dosya gönderme', 'Resim, video, ses ve dosyalar.', true),
            toggle('calls', 'Sesli ve görüntülü arama', '', true)
        ]
    },
    note
];

const GLOBAL_SECTIONS = {
    servers: [{
        title: 'Bütün sunucular',
        hint: 'Sınırlarda 0 sınırsız demektir. Tek bir sunucuda farklı sınır belirleyebilirsin.',
        fields: [
            toggle('creation', 'Sunucu oluşturma açık', 'Kapalıyken kimse yeni sunucu kuramaz.', true),
            number('maxOwned', 'Kişi başı sunucu', 'Bir kullanıcının sahip olabileceği sunucu sayısı.', 0, 0, 1000),
            number('maxMembers', 'Sunucu başına üye', '', 0, 0, 1000000),
            number('maxChannels', 'Sunucu başına kanal', '', 0, 0, 500),
            number('maxRoles', 'Sunucu başına rol', '', 0, 0, 250),
            number('maxEmojis', 'Sunucu başına emoji', '', 50, 0, 500)
        ]
    }],
    groups: [{
        title: 'Bütün gruplar',
        fields: [
            toggle('creation', 'Grup oluşturma açık', 'Kapalıyken kimse yeni grup kuramaz.', true),
            number('maxOwned', 'Kişi başı grup', 'Bir kullanıcının sahip olabileceği grup sayısı. 0 sınırsız demektir.', 0, 0, 1000)
        ]
    }]
};

const fieldsOf = (sections) => sections.flatMap((section) => section.fields);
const defaultsOf = (sections) => Object.fromEntries(fieldsOf(sections).filter((field) => !field.column).map((field) => [field.key, field.value]));

// Checks sent values against the form: { values } or { error }. Missing keys stay out.
function cleanValues(sections, raw) {
    const values = {};
    for (const field of fieldsOf(sections)) {
        const sent = raw?.[field.key];
        if (sent === undefined) continue;
        if (field.type === 'toggle') values[field.key] = sent === true;
        else if (field.type === 'number') {
            if (field.nullable && (sent === null || sent === '')) values[field.key] = null;
            else {
                const value = Number(sent);
                if (sent === null || sent === '' || !Number.isInteger(value) || value < field.min || value > field.max) return { error: `${field.label}: ${field.min} ile ${field.max} arasında bir sayı yazın` };
                values[field.key] = value;
            }
        } else {
            const { sanitizeText } = require('./sanitize');
            const value = sanitizeText(String(sent ?? '')).replace(/&amp;/g, '&').trim().slice(0, field.max);
            if (field.required && !value) return { error: `${field.label} boş olamaz` };
            values[field.key] = value;
        }
    }
    return { values };
}

// ---- What applies ------------------------------------------------------------

const cache = new Map(); // "servers" | "groups" -> { at, values }

async function globalRules(kind) {
    const hit = cache.get(kind);
    if (hit && Date.now() - hit.at < 30000) return hit.values;
    const row = await models().SystemSetting.findOne({ where: { setting_key: `rules.${kind}` } });
    const values = { ...defaultsOf(GLOBAL_SECTIONS[kind]), ...parseJson(row?.setting_value, {}) };
    cache.set(kind, { at: Date.now(), values });
    return values;
}

async function saveGlobalRules(kind, changes) {
    cache.delete(kind);
    const values = { ...await globalRules(kind), ...changes };
    const data = { setting_value: JSON.stringify(values), value_type: 'json' };
    const [row, isNew] = await models().SystemSetting.findOrCreate({ where: { setting_key: `rules.${kind}` }, defaults: data });
    if (!isNew) await row.update(data);
    cache.delete(kind);
    return values;
}

const ownSettings = (row, sections) => ({ ...defaultsOf(sections), ...parseJson(row?.admin_settings, {}) });
const frozenText = (rules, what) => (rules.frozenReason ? `Bu ${what} yönetim tarafından donduruldu: ${rules.frozenReason}` : `Bu ${what} yönetim tarafından donduruldu`);

// Accepts a CommunityServer or its id. Empty limits fall back to the global ones.
async function serverRules(server) {
    const row = server && typeof server === 'object' ? server : await models().CommunityServer.findByPk(server);
    const [own, shared] = [ownSettings(row, SERVER_SECTIONS), await globalRules('servers')];
    ['maxMembers', 'maxChannels', 'maxRoles', 'maxEmojis'].forEach((key) => { if (own[key] === null) own[key] = shared[key]; });
    return { ...own, frozenText: own.frozen ? frozenText(own, 'sunucu') : null };
}

async function groupRules(group) {
    const row = group && typeof group === 'object' ? group : await models().Conversation.findByPk(group);
    const own = ownSettings(row, GROUP_SECTIONS);
    return { ...own, isGroup: row?.type === 'group', isActive: row?.is_active !== false, frozenText: own.frozen ? frozenText(own, 'grup') : null };
}

// Why nobody can join this server right now, or null.
async function serverJoinError(server) {
    const rules = await serverRules(server);
    if (rules.frozen) return rules.frozenText;
    if (!rules.invites) return 'Bu sunucu şu anda yeni üye kabul etmiyor';
    if (rules.maxMembers && await models().ServerMember.count({ where: { server_id: server.id ?? server } }) >= rules.maxMembers) return 'Sunucu üye sınırına ulaştı';
    return null;
}

async function groupJoinError(groupId) {
    const { Conversation, ConversationMember } = models();
    const group = await Conversation.findByPk(groupId);
    if (!group || group.is_active === false) return 'Grup bulunamadı';
    const rules = await groupRules(group);
    if (rules.frozen) return rules.frozenText;
    if (!rules.invites) return 'Bu grup şu anda yeni üye kabul etmiyor';
    if (group.max_members !== -1 && await ConversationMember.count({ where: { conversation_id: groupId, left_at: null } }) >= group.max_members) return 'Grup üye limitine ulaştı';
    return null;
}

// Why this person may not create another one, or null.
async function creationError(kind, userId) {
    const rules = await globalRules(kind);
    const servers = kind === 'servers';
    if (!rules.creation) return servers ? 'Sunucu oluşturma şu anda kapalı' : 'Grup oluşturma şu anda kapalı';
    if (!rules.maxOwned) return null;
    const { CommunityServer, Conversation } = models();
    const owned = servers
        ? await CommunityServer.count({ where: { owner_id: userId } })
        : await Conversation.count({ where: { type: 'group', created_by: userId, is_active: true } });
    return owned >= rules.maxOwned ? `En fazla ${rules.maxOwned} ${servers ? 'sunucu' : 'grup'} kurabilirsiniz` : null;
}

// Slow mode of groups: last message per member, kept in memory.
const lastSends = new Map();
setInterval(() => {
    const limit = Date.now() - 6 * 3600000;
    lastSends.forEach((entry, key) => { if (entry.at < limit) lastSends.delete(key); });
}, 600000).unref();

// Why this member may not write this message in the conversation, or null.
async function groupSendError(conversationId, userId, { isFile = false } = {}) {
    const { Conversation, ConversationMember } = models();
    const group = await Conversation.findByPk(conversationId, { attributes: ['id', 'type', 'is_active', 'admin_settings'] });
    if (group?.type !== 'group') return null;
    const rules = await groupRules(group);
    if (!rules.isActive) return 'Bu grup kapatıldı';
    if (rules.frozen) return rules.frozenText;
    if (isFile && !rules.uploads) return 'Bu grupta dosya gönderme kapalı';
    if (!rules.slowmodeSeconds) return null;
    const member = await ConversationMember.findOne({ where: { conversation_id: conversationId, user_id: userId, left_at: null }, attributes: ['role'] });
    if (member && member.role !== 'member') return null;
    const key = `${conversationId}:${userId}`;
    const now = Date.now();
    const entry = lastSends.get(key);
    // One submit can carry a text and several files as separate messages.
    if (entry && isFile && now - entry.at < 5000 && entry.count < 11) {
        entry.count += 1;
        return null;
    }
    const wait = entry ? Math.ceil((entry.at + rules.slowmodeSeconds * 1000 - now) / 1000) : 0;
    if (wait > 0) return `Yavaş mod açık: ${wait} saniye sonra yazabilirsiniz`;
    lastSends.set(key, { at: now, count: 1 });
    return null;
}

async function groupCallError(conversationId) {
    if (!conversationId) return null;
    const rules = await groupRules(conversationId);
    if (!rules.isGroup) return null;
    if (!rules.isActive) return 'Bu grup kapatıldı';
    if (rules.frozen) return rules.frozenText;
    return rules.calls ? null : 'Bu grupta arama kapalı';
}

module.exports = {
    GLOBAL_SECTIONS,
    GROUP_SECTIONS,
    SERVER_SECTIONS,
    cleanValues,
    creationError,
    fieldsOf,
    globalRules,
    groupCallError,
    groupJoinError,
    groupRules,
    groupSendError,
    ownSettings,
    saveGlobalRules,
    serverJoinError,
    serverRules
};
