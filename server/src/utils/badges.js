const { Op } = require('sequelize');

const BETA_BADGE_SLUG = 'beta-user';
const AUTO_RULES = ['none', 'register_before'];
// From ordinary to rarest; the colour marks the badge wherever it is shown.
const RARITIES = [
    { key: 'common', label: 'Yaygın', color: '#9aa4b2' },
    { key: 'uncommon', label: 'Sıra dışı', color: '#4fbf7a' },
    { key: 'rare', label: 'Nadir', color: '#4c9bf5' },
    { key: 'epic', label: 'Destansı', color: '#b06cf7' },
    { key: 'legendary', label: 'Efsanevi', color: '#f0a83a' },
    { key: 'mythic', label: 'Mitik', color: '#f2566b' }
];
const rarityOf = (key) => RARITIES.find((rarity) => rarity.key === key) || RARITIES[0];

function models() {
    return require('../models');
}

const slugifyBadge = (value) => String(value || '')
    .toLowerCase()
    .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

const serializeBadge = (badge, extra = {}) => ({
    id: badge.id,
    slug: badge.slug,
    name: badge.name,
    description: badge.description || '',
    iconUrl: badge.icon_url || null,
    color: badge.color || null,
    rarity: rarityOf(badge.rarity).key,
    rarityLabel: rarityOf(badge.rarity).label,
    rarityColor: rarityOf(badge.rarity).color,
    autoRule: badge.auto_rule || 'none',
    autoUntil: badge.auto_until || null,
    position: badge.position || 0,
    isActive: !!badge.is_active,
    ...extra
});

// The beta badge exists from the first start; admins can edit or close it.
async function ensureDefaultBadges() {
    const { Badge } = models();
    const [badge] = await Badge.findOrCreate({
        where: { slug: BETA_BADGE_SLUG },
        defaults: {
            name: 'Beta Kullanıcısı',
            description: 'AethroWire beta döneminde aramıza katıldı.',
            icon_url: 'builtin:beta',
            color: '#8b5cf6',
            auto_rule: 'register_before',
            auto_until: null,
            position: 0,
            is_active: true
        }
    });
    await applyAutoBadge(badge);
    return badge;
}

function autoBadgeOpen(badge, at = new Date()) {
    if (!badge?.is_active || badge.auto_rule !== 'register_before') return false;
    return !badge.auto_until || new Date(at) <= new Date(badge.auto_until);
}

// Gives an automatic badge to every existing account that qualifies.
async function applyAutoBadge(badge) {
    const { User, UserBadge } = models();
    if (!badge?.is_active || badge.auto_rule !== 'register_before') return 0;
    const where = { is_bot: false, ...(badge.auto_until ? { created_at: { [Op.lte]: badge.auto_until } } : {}) };
    const [users, owners] = await Promise.all([
        User.findAll({ where, attributes: ['id'], raw: true }),
        UserBadge.findAll({ where: { badge_id: badge.id }, attributes: ['user_id'], raw: true })
    ]);
    const have = new Set(owners.map((row) => Number(row.user_id)));
    const rows = users
        .filter((user) => !have.has(Number(user.id)))
        .map((user) => ({ user_id: user.id, badge_id: badge.id, granted_at: new Date() }));
    if (rows.length) await UserBadge.bulkCreate(rows, { ignoreDuplicates: true });
    return rows.length;
}

// Called right after sign-up.
async function grantAutoBadgesToNewUser(userId) {
    const { Badge, UserBadge } = models();
    const badges = await Badge.findAll({ where: { is_active: true, auto_rule: 'register_before' } });
    const open = badges.filter((badge) => autoBadgeOpen(badge));
    if (!open.length) return;
    await UserBadge.bulkCreate(
        open.map((badge) => ({ user_id: userId, badge_id: badge.id, granted_at: new Date() })),
        { ignoreDuplicates: true }
    );
}

async function getUserBadges(userId) {
    const { Badge, UserBadge } = models();
    const rows = await UserBadge.findAll({
        where: { user_id: userId },
        include: [{ model: Badge, as: 'badge', where: { is_active: true }, required: true }],
        order: [[{ model: Badge, as: 'badge' }, 'position', 'ASC'], ['granted_at', 'ASC']]
    });
    return rows.map((row) => serializeBadge(row.badge, { grantedAt: row.granted_at }));
}

module.exports = {
    BETA_BADGE_SLUG,
    AUTO_RULES,
    RARITIES,
    slugifyBadge,
    serializeBadge,
    ensureDefaultBadges,
    applyAutoBadge,
    autoBadgeOpen,
    grantAutoBadgesToNewUser,
    getUserBadges
};
