const { Op } = require('sequelize');
const { sequelize, PremiumPlan, UserSubscription, PremiumCode } = require('../models');
const { applyPremiumAccess, coercePositiveInteger, normalizePremiumCode } = require('../utils/premium');

const serializePlan = (plan) => {
    if (!plan) return null;
    return {
        id: plan.id,
        name: plan.name,
        slug: plan.slug,
        price: plan.price,
        currency: plan.currency,
        durationDays: plan.duration_days,
        maxGroupMembers: plan.max_group_members,
        maxFileSize: plan.max_file_size,
        features: plan.features
    };
};

async function buildSubscriptionPayload(userId) {
    const subscription = await UserSubscription.findOne({
        where: {
            user_id: userId,
            status: 'active',
            expires_at: { [Op.gt]: new Date() }
        },
        include: [{ model: PremiumPlan }],
        order: [['expires_at', 'DESC']]
    });

    if (!subscription) {
        const freePlan = await PremiumPlan.findOne({
            where: { slug: 'free' }
        });

        return {
            plan: serializePlan(freePlan),
            subscription: null,
            isPremium: false
        };
    }

    return {
        plan: serializePlan(subscription.PremiumPlan),
        subscription: {
            id: subscription.id,
            status: subscription.status,
            startedAt: subscription.started_at,
            expiresAt: subscription.expires_at
        },
        isPremium: true
    };
}

// Get all plans
exports.getPlans = async (req, res) => {
    try {
        const plans = await PremiumPlan.findAll({
            where: { is_active: true },
            order: [['price', 'ASC']]
        });

        res.json({
            success: true,
            data: plans.map(serializePlan)
        });
    } catch (error) {
        console.error('Get plans error:', error);
        res.status(500).json({
            success: false,
            message: 'Planlar yuklenirken hata olustu'
        });
    }
};

// Get plan by ID
exports.getPlan = async (req, res) => {
    try {
        const plan = await PremiumPlan.findByPk(req.params.id);

        if (!plan) {
            return res.status(404).json({
                success: false,
                message: 'Plan bulunamadi'
            });
        }

        res.json({
            success: true,
            data: serializePlan(plan)
        });
    } catch (error) {
        console.error('Get plan error:', error);
        res.status(500).json({
            success: false,
            message: 'Plan yuklenirken hata olustu'
        });
    }
};

// Get current subscription
exports.getSubscription = async (req, res) => {
    try {
        const data = await buildSubscriptionPayload(req.userId);
        res.json({
            success: true,
            data
        });
    } catch (error) {
        console.error('Get subscription error:', error);
        res.status(500).json({
            success: false,
            message: 'Abonelik yuklenirken hata olustu'
        });
    }
};

// Subscribe to plan
exports.subscribe = async (req, res) => {
    try {
        const { planId, paymentMethod } = req.body;

        const plan = await PremiumPlan.findByPk(planId);

        if (!plan) {
            return res.status(404).json({
                success: false,
                message: 'Plan bulunamadi'
            });
        }

        if (plan.slug === 'free') {
            return res.status(400).json({
                success: false,
                message: 'Ucretsiz plana abone olamazsiniz'
            });
        }

        await UserSubscription.update(
            { status: 'cancelled', cancelled_at: new Date() },
            {
                where: {
                    user_id: req.userId,
                    status: 'active'
                }
            }
        );

        const startedAt = new Date();
        const expiresAt = new Date(startedAt.getTime() + plan.duration_days * 24 * 60 * 60 * 1000);

        const subscription = await UserSubscription.create({
            user_id: req.userId,
            plan_id: planId,
            status: 'active',
            payment_method: paymentMethod || 'manual',
            transaction_id: `TXN-${Date.now()}`,
            started_at: startedAt,
            expires_at: expiresAt
        });

        res.status(201).json({
            success: true,
            message: 'Abonelik basariyla olusturuldu',
            data: {
                subscriptionId: subscription.id,
                plan: plan.name,
                expiresAt
            }
        });
    } catch (error) {
        console.error('Subscribe error:', error);
        res.status(500).json({
            success: false,
            message: 'Abonelik olusturulurken hata olustu'
        });
    }
};

// Redeem premium code
exports.redeemCode = async (req, res) => {
    const transaction = await sequelize.transaction();

    try {
        const normalizedCode = normalizePremiumCode(req.body.code);
        if (!normalizedCode) {
            await transaction.rollback();
            return res.status(400).json({
                success: false,
                message: 'Premium kodu gerekli'
            });
        }

        const premiumCode = await PremiumCode.findOne({
            where: { code: normalizedCode },
            include: [{ model: PremiumPlan }],
            transaction
        });

        if (!premiumCode || !premiumCode.PremiumPlan) {
            await transaction.rollback();
            return res.status(404).json({
                success: false,
                message: 'Premium kodu bulunamadi'
            });
        }

        if (!premiumCode.is_active) {
            await transaction.rollback();
            return res.status(400).json({
                success: false,
                message: 'Bu premium kodu pasif durumda'
            });
        }

        if (premiumCode.expires_at && new Date(premiumCode.expires_at) <= new Date()) {
            await transaction.rollback();
            return res.status(400).json({
                success: false,
                message: 'Bu premium kodunun suresi dolmus'
            });
        }

        if (premiumCode.redeemed_count >= premiumCode.max_redemptions) {
            await transaction.rollback();
            return res.status(400).json({
                success: false,
                message: 'Bu premium kodu artik kullanilamaz'
            });
        }

        const redeemedUserIds = Array.isArray(premiumCode.redeemed_user_ids)
            ? premiumCode.redeemed_user_ids.map((id) => Number.parseInt(id, 10)).filter(Number.isInteger)
            : [];

        if (redeemedUserIds.includes(req.userId)) {
            await transaction.rollback();
            return res.status(409).json({
                success: false,
                message: 'Bu premium kodunu zaten kullandiniz'
            });
        }

        const resolvedDuration = coercePositiveInteger(
            premiumCode.duration_days,
            premiumCode.PremiumPlan.duration_days
        );

        await applyPremiumAccess({
            userId: req.userId,
            plan: premiumCode.PremiumPlan,
            durationDays: resolvedDuration,
            paymentMethod: 'redeem_code',
            transactionId: `CODE-${premiumCode.id}-${Date.now()}`,
            transaction
        });

        const nextRedeemedCount = premiumCode.redeemed_count + 1;
        await premiumCode.update({
            redeemed_count: nextRedeemedCount,
            redeemed_user_ids: [...redeemedUserIds, req.userId],
            last_redeemed_at: new Date(),
            is_active: nextRedeemedCount >= premiumCode.max_redemptions ? false : premiumCode.is_active
        }, { transaction });

        await transaction.commit();

        const data = await buildSubscriptionPayload(req.userId);
        res.json({
            success: true,
            message: `${premiumCode.PremiumPlan.name} kodu basariyla kullanildi`,
            data
        });
    } catch (error) {
        await transaction.rollback();
        console.error('Redeem premium code error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium kodu kullanilirken hata olustu'
        });
    }
};

// Cancel subscription
exports.cancelSubscription = async (req, res) => {
    try {
        const subscription = await UserSubscription.findOne({
            where: {
                user_id: req.userId,
                status: 'active'
            }
        });

        if (!subscription) {
            return res.status(404).json({
                success: false,
                message: 'Aktif abonelik bulunamadi'
            });
        }

        await subscription.update({
            status: 'cancelled',
            cancelled_at: new Date()
        });

        res.json({
            success: true,
            message: 'Abonelik iptal edildi'
        });
    } catch (error) {
        console.error('Cancel subscription error:', error);
        res.status(500).json({
            success: false,
            message: 'Abonelik iptal edilirken hata olustu'
        });
    }
};

// Get subscription history
exports.getHistory = async (req, res) => {
    try {
        const subscriptions = await UserSubscription.findAll({
            where: { user_id: req.userId },
            include: [{ model: PremiumPlan }],
            order: [['created_at', 'DESC']]
        });

        res.json({
            success: true,
            data: subscriptions.map((subscription) => ({
                id: subscription.id,
                plan: subscription.PremiumPlan ? {
                    id: subscription.PremiumPlan.id,
                    name: subscription.PremiumPlan.name
                } : null,
                status: subscription.status,
                startedAt: subscription.started_at,
                expiresAt: subscription.expires_at,
                cancelledAt: subscription.cancelled_at
            }))
        });
    } catch (error) {
        console.error('Get history error:', error);
        res.status(500).json({
            success: false,
            message: 'Gecmis yuklenirken hata olustu'
        });
    }
};

// Check feature access
exports.checkFeature = async (req, res) => {
    try {
        const { feature } = req.params;
        const data = await buildSubscriptionPayload(req.userId);

        const plan = data.isPremium
            ? await PremiumPlan.findByPk(data.plan?.id)
            : await PremiumPlan.findOne({ where: { slug: 'free' } });

        const features = plan?.features || {};
        const hasAccess = features[feature] === true;

        res.json({
            success: true,
            data: {
                feature,
                hasAccess,
                plan: plan?.name
            }
        });
    } catch (error) {
        console.error('Check feature error:', error);
        res.status(500).json({
            success: false,
            message: 'Ozellik kontrolu yapilirken hata olustu'
        });
    }
};
