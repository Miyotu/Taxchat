const { Op } = require('sequelize');
const { Message, Conversation, CallParticipant, UserSession, Achievement, UserAchievement, User } = require('../models');

const ACHIEVEMENT_ACTIVITY_KEYS = Object.freeze([
    'messages_sent',
    'groups_created',
    'voice_minutes',
    'app_minutes',
    'first_message'
]);

const ACHIEVEMENT_ACTIVITY_LABELS = Object.freeze({
    messages_sent: 'Mesaj gonderme',
    groups_created: 'Grup olusturma',
    voice_minutes: 'Sesli sure',
    app_minutes: 'Uygulamada kalma',
    first_message: 'Ilk mesaj'
});

const DEFAULT_ACHIEVEMENTS = Object.freeze([
    {
        slug: 'first-message',
        name: 'Ilk Kivilcim',
        description: 'Ilk mesajini gonder.',
        activityKey: 'first_message',
        threshold: 1,
        rarity: 'common',
        color: '#45d1b3'
    },
    {
        slug: 'messages-100',
        name: 'Muhabbete Isindim',
        description: '100 mesaj gonder.',
        activityKey: 'messages_sent',
        threshold: 100,
        rarity: 'common',
        color: '#5b8def'
    },
    {
        slug: 'messages-500',
        name: 'Sohbet Motoru',
        description: '500 mesaj gonder.',
        activityKey: 'messages_sent',
        threshold: 500,
        rarity: 'rare',
        color: '#8b5cf6'
    },
    {
        slug: 'messages-1000',
        name: 'Bitmeyen Akis',
        description: '1000 mesaj gonder.',
        activityKey: 'messages_sent',
        threshold: 1000,
        rarity: 'epic',
        color: '#f97316'
    },
    {
        slug: 'first-group',
        name: 'Toplayici',
        description: 'Ilk grubunu olustur.',
        activityKey: 'groups_created',
        threshold: 1,
        rarity: 'rare',
        color: '#f59e0b'
    },
    {
        slug: 'voice-60',
        name: 'Ses Acildi',
        description: 'Toplam 60 dakika seslide kal.',
        activityKey: 'voice_minutes',
        threshold: 60,
        rarity: 'rare',
        color: '#ef4444'
    },
    {
        slug: 'app-600',
        name: 'Buralarin Eskisi',
        description: 'Toplam 600 dakika uygulamada aktif kal.',
        activityKey: 'app_minutes',
        threshold: 600,
        rarity: 'epic',
        color: '#14b8a6'
    }
]);

function getAchievementActivityLabel(activityKey) {
    return ACHIEVEMENT_ACTIVITY_LABELS[activityKey] || activityKey || 'Bilinmeyen aktivite';
}

function slugifyAchievementName(value) {
    const slug = String(value || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80);

    return slug || `achievement-${Date.now()}`;
}

function toSafeMinutes(startValue, endValue) {
    const start = startValue ? new Date(startValue) : null;
    const end = endValue ? new Date(endValue) : new Date();
    if (!start || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return 0;
    }

    const diffMs = end.getTime() - start.getTime();
    if (diffMs <= 0) return 0;
    return Math.round(diffMs / 60000);
}

function serializeAchievementDefinition(achievement, options = {}) {
    const progress = Math.max(0, Number(options.progress || 0));
    const threshold = Math.max(1, Number(achievement.threshold || achievement.threshold_value || 1));
    const earnedAt = options.earnedAt || null;

    return {
        id: achievement.id,
        slug: achievement.slug,
        name: achievement.name,
        description: achievement.description,
        activityKey: achievement.activity_key,
        activityLabel: getAchievementActivityLabel(achievement.activity_key),
        threshold,
        progress,
        progressPercent: Math.min(100, Math.round((progress / threshold) * 100)),
        rarity: achievement.rarity || 'common',
        color: achievement.color || null,
        imageUrl: achievement.image_url || null,
        isActive: achievement.is_active !== false,
        isEarned: !!earnedAt,
        earnedAt,
        createdAt: achievement.createdAt || achievement.created_at || null,
        creator: achievement.Creator ? {
            id: achievement.Creator.id,
            username: achievement.Creator.username,
            displayName: achievement.Creator.display_name || achievement.Creator.username
        } : null
    };
}

async function seedDefaultAchievements() {
    for (const definition of DEFAULT_ACHIEVEMENTS) {
        await Achievement.findOrCreate({
            where: { slug: definition.slug },
            defaults: {
                slug: definition.slug,
                name: definition.name,
                description: definition.description,
                activity_key: definition.activityKey,
                threshold: definition.threshold,
                rarity: definition.rarity,
                color: definition.color,
                is_active: true
            }
        });
    }
}

async function computeUserAchievementMetrics(userId) {
    const resolvedUserId = Number(userId);
    if (!Number.isInteger(resolvedUserId) || resolvedUserId <= 0) {
        return {
            messages_sent: 0,
            groups_created: 0,
            voice_minutes: 0,
            app_minutes: 0,
            first_message: 0
        };
    }

    const [messageCount, groupCount, voiceRows, sessions] = await Promise.all([
        Message.count({
            where: {
                sender_id: resolvedUserId,
                is_deleted: { [Op.not]: true }
            }
        }),
        Conversation.count({
            where: {
                type: 'group',
                created_by: resolvedUserId
            }
        }),
        CallParticipant.findAll({
            where: {
                user_id: resolvedUserId,
                joined_at: { [Op.not]: null }
            },
            attributes: ['joined_at', 'left_at']
        }),
        UserSession.findAll({
            where: { user_id: resolvedUserId },
            attributes: ['created_at', 'last_activity', 'expires_at', 'is_active']
        })
    ]);

    const voiceMinutes = voiceRows.reduce((total, row) => {
        return total + toSafeMinutes(row.joined_at, row.left_at);
    }, 0);

    const appMinutes = sessions.reduce((total, session) => {
        const endValue = session.is_active ? (session.last_activity || session.expires_at) : (session.last_activity || session.expires_at);
        return total + toSafeMinutes(session.createdAt || session.created_at, endValue);
    }, 0);

    return {
        messages_sent: messageCount,
        groups_created: groupCount,
        voice_minutes: voiceMinutes,
        app_minutes: appMinutes,
        first_message: messageCount > 0 ? 1 : 0
    };
}

async function syncUserAchievementsForUser(userId) {
    const resolvedUserId = Number(userId);
    if (!Number.isInteger(resolvedUserId) || resolvedUserId <= 0) {
        return { achievements: [], metrics: {} };
    }

    const [achievements, metrics, earnedRows] = await Promise.all([
        Achievement.findAll({
            where: { is_active: true },
            order: [
                ['threshold', 'ASC'],
                ['created_at', 'ASC']
            ]
        }),
        computeUserAchievementMetrics(resolvedUserId),
        UserAchievement.findAll({
            where: { user_id: resolvedUserId }
        })
    ]);

    const earnedByAchievementId = new Map(
        earnedRows.map((row) => [row.achievement_id, row])
    );

    for (const achievement of achievements) {
        const currentProgress = Number(metrics[achievement.activity_key] || 0);
        const existingRow = earnedByAchievementId.get(achievement.id);

        if (currentProgress >= Number(achievement.threshold || 1)) {
            if (existingRow) {
                if (existingRow.progress_value !== currentProgress) {
                    await existingRow.update({ progress_value: currentProgress });
                }
            } else {
                await UserAchievement.create({
                    user_id: resolvedUserId,
                    achievement_id: achievement.id,
                    progress_value: currentProgress
                });
            }
        } else if (existingRow && existingRow.progress_value !== currentProgress && currentProgress > 0) {
            await existingRow.update({ progress_value: currentProgress });
        }
    }

    return { achievements, metrics };
}

async function getUserAchievementSnapshot(userId, { featuredIds = [] } = {}) {
    const resolvedUserId = Number(userId);
    if (!Number.isInteger(resolvedUserId) || resolvedUserId <= 0) {
        return { all: [], earned: [], featured: [], metrics: {} };
    }

    const syncResult = await syncUserAchievementsForUser(resolvedUserId);
    const earnedRows = await UserAchievement.findAll({
        where: { user_id: resolvedUserId },
        include: [{
            model: Achievement,
            required: true,
            where: { is_active: true },
            include: [{
                model: User,
                as: 'Creator',
                attributes: ['id', 'username', 'display_name'],
                required: false
            }]
        }],
        order: [
            ['earned_at', 'DESC'],
            ['created_at', 'DESC']
        ]
    });

    const earnedMap = new Map();
    earnedRows.forEach((row) => {
        if (row.Achievement) {
            earnedMap.set(row.achievement_id, row);
        }
    });

    const all = syncResult.achievements.map((achievement) => {
        const earnedRow = earnedMap.get(achievement.id);
        return serializeAchievementDefinition(achievement, {
            progress: syncResult.metrics[achievement.activity_key] || 0,
            earnedAt: earnedRow?.earned_at || null
        });
    });

    const earned = all
        .filter((item) => item.isEarned)
        .sort((left, right) => {
            const rightTime = right.earnedAt ? new Date(right.earnedAt).getTime() : 0;
            const leftTime = left.earnedAt ? new Date(left.earnedAt).getTime() : 0;
            return rightTime - leftTime;
        });

    const featuredIdSet = new Set(
        (Array.isArray(featuredIds) ? featuredIds : [])
            .map((value) => Number(value))
            .filter((value) => Number.isInteger(value) && value > 0)
    );

    const featured = [];
    earned.forEach((item) => {
        if (featured.length >= 3) return;
        if (featuredIdSet.has(item.id)) {
            featured.push(item);
        }
    });

    earned.forEach((item) => {
        if (featured.length >= 3) return;
        if (!featured.some((entry) => entry.id === item.id)) {
            featured.push(item);
        }
    });

    return {
        all,
        earned,
        featured,
        metrics: syncResult.metrics
    };
}

module.exports = {
    ACHIEVEMENT_ACTIVITY_KEYS,
    DEFAULT_ACHIEVEMENTS,
    getAchievementActivityLabel,
    slugifyAchievementName,
    serializeAchievementDefinition,
    seedDefaultAchievements,
    computeUserAchievementMetrics,
    syncUserAchievementsForUser,
    getUserAchievementSnapshot
};
