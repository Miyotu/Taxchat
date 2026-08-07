const { Op } = require('sequelize');
const { UserSubscription, PremiumPlan } = require('../models');

const DAY_MS = 24 * 60 * 60 * 1000;

const PLAN_SLUG_MAP = {
    free: 'free',
    basic: 'premium-basic',
    pro: 'premium-pro',
    ultimate: 'premium-ultimate',
    'premium-basic': 'premium-basic',
    'premium-pro': 'premium-pro',
    'premium-ultimate': 'premium-ultimate'
};

const normalizePlanKey = (value) => String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^premium[\s_-]?/, '')
    .replace(/\s+/g, '-');

const normalizePremiumCode = (value) => String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

const coercePositiveInteger = (value, fallback = null) => {
    const parsed = Number.parseInt(value, 10);
    if (Number.isInteger(parsed) && parsed > 0) {
        return parsed;
    }
    return fallback;
};

const addDays = (date, days) => new Date(new Date(date).getTime() + (days * DAY_MS));

const getPlanDisplayKey = (plan) => {
    if (!plan) return 'free';
    if (plan.slug === 'free') return 'free';
    return normalizePlanKey(plan.slug || plan.name || 'free');
};

async function findPremiumPlanByInput(planInput, { allowFree = false, transaction } = {}) {
    if (planInput === undefined || planInput === null || planInput === '') {
        return null;
    }

    const numericId = Number.parseInt(planInput, 10);
    if (Number.isInteger(numericId) && String(numericId) === String(planInput).trim()) {
        const plan = await PremiumPlan.findByPk(numericId, { transaction });
        if (!plan || (!allowFree && plan.slug === 'free') || !plan.is_active) {
            return null;
        }
        return plan;
    }

    const normalizedInput = normalizePlanKey(planInput);
    const mappedSlug = PLAN_SLUG_MAP[normalizedInput] || normalizedInput;
    const plans = await PremiumPlan.findAll({
        where: { is_active: true },
        transaction,
        order: [['price', 'ASC']]
    });

    return plans.find((plan) => {
        if (!allowFree && plan.slug === 'free') return false;
        const normalizedSlug = normalizePlanKey(plan.slug || '');
        const normalizedName = normalizePlanKey(plan.name || '');
        return mappedSlug === plan.slug
            || mappedSlug === normalizedSlug
            || normalizedInput === normalizedSlug
            || normalizedInput === normalizedName;
    }) || null;
}

async function getActiveSubscriptionForUser(userId, { transaction } = {}) {
    return UserSubscription.findOne({
        where: {
            user_id: userId,
            status: 'active',
            expires_at: { [Op.gt]: new Date() }
        },
        order: [['expires_at', 'DESC']],
        transaction
    });
}

async function applyPremiumAccess({
    userId,
    plan,
    durationDays,
    paymentMethod = 'admin_grant',
    transactionId = null,
    transaction = null
}) {
    if (!plan || plan.slug === 'free') {
        throw new Error('Premium plan gerekli');
    }

    const resolvedDuration = coercePositiveInteger(durationDays, plan.duration_days);
    const now = new Date();
    const activeSubscription = await getActiveSubscriptionForUser(userId, { transaction });
    const baseDate = activeSubscription && new Date(activeSubscription.expires_at) > now
        ? new Date(activeSubscription.expires_at)
        : now;
    const expiresAt = addDays(baseDate, resolvedDuration);

    if (activeSubscription) {
        await activeSubscription.update({
            plan_id: plan.id,
            status: 'active',
            payment_method: paymentMethod,
            transaction_id: transactionId || activeSubscription.transaction_id,
            cancelled_at: null,
            started_at: activeSubscription.started_at || now,
            expires_at: expiresAt
        }, { transaction });

        return activeSubscription;
    }

    return UserSubscription.create({
        user_id: userId,
        plan_id: plan.id,
        status: 'active',
        payment_method: paymentMethod,
        transaction_id: transactionId,
        started_at: now,
        expires_at: expiresAt
    }, { transaction });
}

const createPremiumCodeCandidate = (prefix = 'TAX') => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const chunk = () => Array.from(
        { length: 4 },
        () => alphabet[Math.floor(Math.random() * alphabet.length)]
    ).join('');
    return `${prefix}-${chunk()}-${chunk()}`;
};

async function generateUniquePremiumCode(PremiumCodeModel, { prefix = 'TAX', transaction } = {}) {
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const candidate = normalizePremiumCode(createPremiumCodeCandidate(prefix));
        const existing = await PremiumCodeModel.findOne({
            where: { code: candidate },
            transaction
        });
        if (!existing) {
            return candidate;
        }
    }

    throw new Error('Benzersiz premium kodu uretilemedi');
}

module.exports = {
    addDays,
    applyPremiumAccess,
    coercePositiveInteger,
    findPremiumPlanByInput,
    generateUniquePremiumCode,
    getActiveSubscriptionForUser,
    getPlanDisplayKey,
    normalizePlanKey,
    normalizePremiumCode
};
