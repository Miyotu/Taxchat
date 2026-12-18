// What the official bot can do. Every feature is a switch plus the fields of its
// "Özelleştir" window. Both clients draw their screens from this list, and
// cleanFeature() checks what they send back against it.
const { isSelfAssignable } = require('./serverAccess');

const FREE_COMMANDS = 3;
const PREMIUM_COMMANDS = 50;
const BUILTIN_COMMANDS = ['yardım', 'ping', 'sunucu', 'zar', 'yazıtura'];
const commandLimit = (premium) => (premium ? PREMIUM_COMMANDS : FREE_COMMANDS);

const lower = (value) => String(value || '').toLocaleLowerCase('tr');
const text = (value, max) => String(value ?? '').replace(/\r/g, '').trim().slice(0, max);

const TEMPLATE_HINT = 'Kullanabileceklerin: {kullanıcı}, {ad}, {sunucu}, {üye} (üye sayısı)';

// Shared by the guards that look at messages.
const messagePunishment = (value, strikes, minutes) => [
    { key: 'punishment', type: 'select', label: 'Ceza', value, options: [['block', 'Yalnızca mesajı engelle'], ['timeout', 'Zaman aşımı uygula'], ['kick', 'Sunucudan at']] },
    { key: 'strikes', type: 'number', label: 'Kaçıncı ihlalde ceza verilsin', hint: 'Son 10 dakikadaki ihlaller sayılır. Öncesinde mesaj yalnızca engellenir.', value: strikes, min: 1, max: 10, showIf: { key: 'punishment', values: ['timeout', 'kick'] } },
    { key: 'timeoutMinutes', type: 'select', label: 'Zaman aşımı süresi', value: minutes, options: [[1, '1 dakika'], [5, '5 dakika'], [10, '10 dakika'], [60, '1 saat'], [1440, '1 gün'], [10080, '1 hafta']], showIf: { key: 'punishment', values: ['timeout'] } },
    { key: 'exemptRoles', type: 'roles', label: 'Muaf roller', hint: 'Mesajları yönetebilen üyeler zaten muaftır.', value: [] },
    { key: 'exemptChannels', type: 'channels', label: 'Muaf kanallar', value: [] }
];

// Shared by the guards that look at management actions.
const actionPunishment = (restoreHint) => [
    { key: 'limit', type: 'number', label: 'İzin verilen işlem sayısı', hint: 'Bir kişi bu sayıyı aşınca işlem engellenir ve ceza uygulanır. 0 yazarsan hiç izin verilmez.', value: 3, min: 0, max: 50 },
    { key: 'minutes', type: 'number', label: 'Süre (dakika)', hint: 'İşlemler bu süre içinde sayılır.', value: 10, min: 1, max: 1440 },
    { key: 'punishment', type: 'select', label: 'Ceza', value: 'removeRoles', options: [['block', 'Yalnızca işlemi engelle'], ['removeRoles', 'Tüm rollerini al'], ['kick', 'Sunucudan at'], ['ban', 'Yasakla']] },
    { key: 'restore', type: 'toggle', label: 'Silinenleri geri getir', hint: restoreHint, value: true },
    { key: 'exemptRoles', type: 'roles', label: 'Muaf roller', hint: 'Sunucu sahibi her zaman muaftır. Muaf rolleri yalnızca sunucu sahibi dağıtabilir.', value: [] }
];

const FEATURES = [
    {
        key: 'channelGuard', group: 'Koruma', ownerOnly: true, title: 'Kanal Koruma',
        description: 'Kısa sürede çok sayıda kanal oluşturan, silen veya düzenleyen yöneticiyi durdurur.',
        fields: [
            { key: 'watch', type: 'checks', label: 'İzlenen işlemler', value: ['create', 'delete', 'update'], options: [['create', 'Kanal oluşturma'], ['delete', 'Kanal silme'], ['update', 'Kanal düzenleme']] },
            ...actionPunishment('Kanal adı, kategorisi ve izinleriyle geri gelir; içindeki mesajlar geri gelmez.')
        ]
    },
    {
        key: 'roleGuard', group: 'Koruma', ownerOnly: true, title: 'Rol Koruma',
        description: 'Kısa sürede çok sayıda rol oluşturan, silen veya düzenleyen yöneticiyi durdurur.',
        fields: [
            { key: 'watch', type: 'checks', label: 'İzlenen işlemler', value: ['create', 'delete', 'update'], options: [['create', 'Rol oluşturma'], ['delete', 'Rol silme'], ['update', 'Rol düzenleme'], ['assign', 'Üyelere rol verme ve alma']] },
            ...actionPunishment('Rol; izinleri, üyeleri ve kanal ayarlarıyla geri gelir.')
        ]
    },
    {
        key: 'spamGuard', group: 'Koruma', title: 'Spam Koruması',
        description: 'Art arda mesaj atmayı, aynı mesajı tekrarlamayı ve toplu etiketlemeyi engeller.',
        fields: [
            { key: 'messages', type: 'number', label: 'En fazla mesaj', value: 5, min: 2, max: 30 },
            { key: 'seconds', type: 'number', label: 'Süre (saniye)', hint: 'Bir üye bu süre içinde en fazla yukarıdaki kadar mesaj atabilir.', value: 5, min: 2, max: 60 },
            { key: 'repeats', type: 'number', label: 'Aynı mesaj en fazla kaç kez', hint: 'Bir dakika içinde üst üste. 0 yazarsan denetlenmez.', value: 3, min: 0, max: 20 },
            { key: 'mentions', type: 'number', label: 'Bir mesajda en fazla etiket', hint: '0 yazarsan denetlenmez.', value: 5, min: 0, max: 50 },
            ...messagePunishment('timeout', 2, 5)
        ]
    },
    {
        key: 'profanityGuard', group: 'Koruma', title: 'Küfür Koruması',
        description: 'Küfür ve senin eklediğin kelimeleri içeren mesajları engeller.',
        fields: [
            { key: 'builtin', type: 'toggle', label: 'Hazır küfür listesi', hint: 'Yaygın Türkçe ve İngilizce küfürler; "s i k" gibi ayrık yazımlar dahil.', value: true },
            { key: 'words', type: 'words', label: 'Senin kelimelerin', hint: 'Virgülle ayır. Sonuna * koyarsan o harflerle başlayan her kelime engellenir.', value: [], max: 200 },
            { key: 'allowed', type: 'words', label: 'İzin verilen kelimeler', hint: 'Hazır listede olup sorun etmediklerin.', value: [], max: 100 },
            ...messagePunishment('block', 3, 10)
        ]
    },
    {
        key: 'adGuard', group: 'Koruma', title: 'Reklam Koruması',
        description: 'Başka sunucuların davetlerini ve istersen tüm bağlantıları engeller.',
        fields: [
            { key: 'invites', type: 'toggle', label: 'Davet bağlantılarını engelle', hint: 'Discord, Telegram, WhatsApp ve AethroWire davetleri. Bu sunucunun kendi davetleri serbesttir.', value: true },
            { key: 'links', type: 'toggle', label: 'Tüm bağlantıları engelle', value: false },
            { key: 'domains', type: 'words', label: 'İzin verilen siteler', hint: 'Virgülle ayır. Örnek: youtube.com, aethrowire.com', value: [], max: 100, showIf: { key: 'links', values: [true] } },
            ...messagePunishment('block', 3, 10)
        ]
    },
    {
        key: 'log', group: 'Koruma', title: 'Koruma Kaydı', needs: 'channelId', needsText: 'Kanal seçilmedi',
        description: 'Korumalar devreye girince seçtiğin kanala kısa bir not yazar.',
        fields: [{ key: 'channelId', type: 'channel', label: 'Kanal', value: null }]
    },
    {
        key: 'welcome', group: 'Topluluk', title: 'Karşılama Mesajı', needs: 'channelId', needsText: 'Kanal seçilmedi',
        description: 'Yeni üye katılınca seçtiğin kanala yazar.',
        fields: [
            { key: 'channelId', type: 'channel', label: 'Kanal', value: null },
            { key: 'message', type: 'text', label: 'Mesaj', hint: TEMPLATE_HINT, value: '{kullanıcı} sunucuya katıldı, hoş geldin! 🎉', max: 500 }
        ]
    },
    {
        key: 'leave', group: 'Topluluk', title: 'Ayrılma Mesajı', needs: 'channelId', needsText: 'Kanal seçilmedi',
        description: 'Bir üye kendi isteğiyle ayrılınca yazar.',
        fields: [
            { key: 'channelId', type: 'channel', label: 'Kanal', value: null },
            { key: 'message', type: 'text', label: 'Mesaj', hint: TEMPLATE_HINT, value: '{kullanıcı} sunucudan ayrıldı.', max: 500 }
        ]
    },
    {
        key: 'autoRole', group: 'Topluluk', title: 'Otomatik Rol', needs: 'roleId', needsText: 'Rol seçilmedi',
        description: 'Yeni üyelere seçtiğin rolü verir.',
        fields: [{ key: 'roleId', type: 'role', label: 'Rol', hint: 'Yönetim yetkisi olan roller burada seçilemez.', value: null }]
    },
    {
        key: 'commands', group: 'Topluluk', title: 'Komutlar',
        description: `Hazır komutlara (${BUILTIN_COMMANDS.join(', ')}) ve senin eklediklerine cevap verir.`,
        fields: [
            { key: 'prefix', type: 'prefix', label: 'Komut ön eki', value: '!', max: 3 },
            { key: 'list', type: 'commands', label: 'Özel komutlar', hint: TEMPLATE_HINT, value: [] }
        ]
    }
];

const byKey = new Map(FEATURES.map((feature) => [feature.key, feature]));

const defaultsOf = (feature) => ({ enabled: false, ...Object.fromEntries(feature.fields.map((field) => [field.key, field.value])) });

// Saved values over the defaults, so features added later just appear.
function withDefaults(saved) {
    return Object.fromEntries(FEATURES.map((feature) => {
        const own = saved?.[feature.key];
        const defaults = defaultsOf(feature);
        const known = own && typeof own === 'object' ? Object.entries(own).filter(([key]) => key in defaults) : [];
        return [feature.key, { ...defaults, ...Object.fromEntries(known) }];
    }));
}

function cleanCommands(raw, current, premium) {
    if (!Array.isArray(raw)) return { value: current };
    const seen = new Set();
    const list = [];
    for (const item of raw.slice(0, PREMIUM_COMMANDS + 1)) {
        const name = lower(text(item?.name, 30)).replace(/^[!?.\-$%&+*~>]+/, '');
        const reply = text(item?.reply, 1000);
        if (!name && !reply) continue;
        if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(name)) return { error: 'Komut adı boşluksuz, en fazla 24 harf veya rakam olmalı' };
        if (!reply) return { error: `"${name}" komutunun cevabını yazın` };
        if (BUILTIN_COMMANDS.includes(name)) return { error: `"${name}" hazır bir komut, başka bir ad seçin` };
        if (seen.has(name)) return { error: `"${name}" komutu iki kez eklenmiş` };
        seen.add(name);
        list.push({ name, reply });
    }
    // After a subscription ends the extra commands stay saved and can be
    // removed, but none can be added.
    if (list.length > Math.max(commandLimit(premium), premium ? 0 : current.length)) {
        return { error: premium ? `En fazla ${PREMIUM_COMMANDS} özel komut eklenebilir` : `Ücretsiz planda en fazla ${FREE_COMMANDS} özel komut eklenebilir`, premium: !premium };
    }
    return { value: list };
}

function cleanField(field, raw, current, { channelIds, roles, premium }) {
    const ids = (valid) => ({ value: [...new Set((Array.isArray(raw) ? raw : []).map(Number))].filter((id) => valid.has(id)) });
    switch (field.type) {
        case 'toggle': return { value: !!raw };
        case 'number': {
            const value = Number(raw);
            if (raw === '' || raw === null || !Number.isInteger(value) || value < field.min || value > field.max) return { error: `${field.label}: ${field.min} ile ${field.max} arasında bir sayı yazın` };
            return { value };
        }
        case 'select': {
            const option = field.options.find(([value]) => String(value) === String(raw));
            return option ? { value: option[0] } : { error: `${field.label}: geçersiz seçim` };
        }
        case 'checks': {
            const value = field.options.map(([key]) => key).filter((key) => Array.isArray(raw) && raw.includes(key));
            return value.length ? { value } : { error: `${field.label}: en az birini seçin` };
        }
        case 'roles': return ids(new Set(roles.map((role) => Number(role.id))));
        case 'channels': return ids(channelIds);
        case 'channel': {
            const id = Number(raw) || null;
            return id && !channelIds.has(id) ? { error: 'Seçilen kanal bulunamadı' } : { value: id };
        }
        case 'role': {
            const id = Number(raw) || null;
            const role = id ? roles.find((item) => Number(item.id) === id) : null;
            if (id && !role) return { error: 'Seçilen rol bulunamadı' };
            return role && !isSelfAssignable(role) ? { error: `"${role.name}" yönetim yetkisi içerdiği için otomatik verilemez` } : { value: id };
        }
        case 'words': {
            const list = (Array.isArray(raw) ? raw : []).map((word) => lower(text(word, 60)).replace(/\s+/g, ' ')).filter((word) => word.replace(/\*/g, '').length >= 2);
            return { value: [...new Set(list)].slice(0, field.max) };
        }
        case 'text': return { value: text(raw, field.max) || field.value };
        case 'prefix': {
            const value = text(raw, field.max);
            return /^[!?.\-$%&+*~>]{1,3}$/.test(value) ? { value } : { error: 'Komut ön eki ! ? . - $ % & + * ~ > işaretlerinden oluşmalı (en fazla 3)' };
        }
        case 'commands': return cleanCommands(raw, current, premium);
        default: return { value: current };
    }
}

// Merges the sent fields into the current settings: { settings } or { error }.
function cleanSettings(raw, current, context) {
    const settings = { ...current };
    for (const [key, sent] of Object.entries(raw)) {
        const feature = byKey.get(key);
        if (!feature || !sent || typeof sent !== 'object') continue;
        const next = { ...current[key] };
        if (sent.enabled !== undefined) next.enabled = !!sent.enabled;
        for (const field of feature.fields) {
            if (sent[field.key] === undefined) continue;
            const result = cleanField(field, sent[field.key], next[field.key], context);
            if (result.error) return result;
            next[field.key] = result.value;
        }
        settings[key] = next;
    }
    return { settings };
}

const isOwnerOnly = (key) => !!byKey.get(key)?.ownerOnly;

module.exports = {
    BUILTIN_COMMANDS,
    FEATURES,
    FREE_COMMANDS,
    PREMIUM_COMMANDS,
    cleanSettings,
    commandLimit,
    isOwnerOnly,
    withDefaults
};
