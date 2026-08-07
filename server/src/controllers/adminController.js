const { sequelize, User, UserSettings, Message, MessageEdit, UserSubscription, PremiumPlan, PremiumCode, Conversation, ConversationMember, AuditLog, UserReport, FeatureFlag, SystemSetting, UserWarning, ContentFilter, UserSession, Notification, AuthAttempt, Announcement, MediaFlag, UserIpRule, Achievement, UserAchievement } = require('../models');
const { Op } = require('sequelize');
const { logAuditFromRequest } = require('../utils/audit');
const { getIO } = require('../socket');
const { decryptMessage } = require('../utils/messageEncryption');
const { addDays, applyPremiumAccess, coercePositiveInteger, findPremiumPlanByInput, generateUniquePremiumCode, getPlanDisplayKey, normalizePremiumCode } = require('../utils/premium');
const { ACHIEVEMENT_ACTIVITY_KEYS, serializeAchievementDefinition, slugifyAchievementName } = require('../utils/achievements');
const fs = require('fs');
const path = require('path');

const escapeCsv = (value) => {
    const str = String(value ?? '');
    if (/[",\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
};

const buildCsv = (header, rows) => {
    return [header, ...rows].map(row => row.map(escapeCsv).join(',')).join('\n');
};

const renderHtmlReport = (title, columns, rows) => {
    const headerRow = columns.map(col => `<th>${col}</th>`).join('');
    const bodyRows = rows.map(row => `<tr>${row.map(col => `<td>${col ?? ''}</td>`).join('')}</tr>`).join('');
    return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>${title}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #111; }
    h1 { font-size: 20px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #f4f4f4; }
  </style>
</head>
<body>
  <h1>${title}</h1>
  <table>
    <thead><tr>${headerRow}</tr></thead>
    <tbody>${bodyRows || ''}</tbody>
  </table>
</body>
</html>`;
};

const buildIpHistoryWhere = ({ userId, ip, deviceId, activeOnly, from, to }) => {
    const where = {};

    if (userId) where.user_id = userId;
    if (ip) where.ip_address = ip;
    if (deviceId) where.device_id = deviceId;
    if (activeOnly === 'true') where.is_active = true;

    if (from || to) {
        const fromDate = from ? new Date(from) : null;
        const toDate = to ? new Date(to) : null;
        if (fromDate && !isNaN(fromDate.getTime()) && toDate && !isNaN(toDate.getTime())) {
            where.created_at = { [Op.between]: [fromDate, toDate] };
        } else if (fromDate && !isNaN(fromDate.getTime())) {
            where.created_at = { [Op.gte]: fromDate };
        } else if (toDate && !isNaN(toDate.getTime())) {
            where.created_at = { [Op.lte]: toDate };
        }
    }

    return where;
};

const aggregateIpHistorySessions = (sessions) => {
    const grouped = new Map();

    sessions.forEach((session) => {
        const ipKey = session.ip_address || `device:${session.device_id || session.id}`;
        const key = `${session.user_id}:${ipKey}`;
        const deviceLabel = session.device_name || session.device_id || 'Bilinmeyen cihaz';
        const appLabel = session.app_name || 'Bilinmeyen istemci';
        const sessionTimestamp = new Date(session.last_activity || session.created_at || 0).getTime();

        if (!grouped.has(key)) {
            grouped.set(key, {
                id: session.id,
                userId: session.user_id,
                ip: session.ip_address,
                deviceId: session.device_id,
                deviceName: session.device_name,
                devices: new Set(deviceLabel ? [deviceLabel] : []),
                apps: new Set(appLabel ? [appLabel] : []),
                isActive: !!session.is_active,
                sessionCount: 1,
                createdAt: session.created_at,
                lastSeen: session.last_activity || session.created_at,
                expiresAt: session.expires_at
            });
            return;
        }

        const current = grouped.get(key);
        current.sessionCount += 1;
        if (deviceLabel) current.devices.add(deviceLabel);
        if (appLabel) current.apps.add(appLabel);
        current.isActive = current.isActive || !!session.is_active;

        const currentTimestamp = new Date(current.lastSeen || 0).getTime();
        if (sessionTimestamp > currentTimestamp) {
            current.id = session.id;
            current.deviceId = session.device_id;
            current.deviceName = session.device_name;
            current.createdAt = session.created_at;
            current.lastSeen = session.last_activity || session.created_at;
            current.expiresAt = session.expires_at;
        }
    });

    return Array.from(grouped.values())
        .map((entry) => ({
            ...entry,
            devices: Array.from(entry.devices),
            apps: Array.from(entry.apps)
        }))
        .sort((a, b) => new Date(b.lastSeen || 0) - new Date(a.lastSeen || 0));
};

const validateContentFilter = ({ pattern, filterType, caseSensitive }) => {
    const normalizedPattern = String(pattern || '').trim();
    if (!normalizedPattern) {
        return { ok: false, message: 'Pattern gerekli' };
    }

    if (filterType === 'regex') {
        try {
            new RegExp(normalizedPattern, caseSensitive ? '' : 'i');
        } catch (error) {
            return { ok: false, message: `Geçersiz regex: ${error.message}` };
        }
    }

    return { ok: true, pattern: normalizedPattern };
};

const parseDateInput = (value) => {
    if (value === undefined || value === null || value === '') {
        return null;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return null;
    }
    return parsed;
};

const parseBooleanInput = (value, fallback = false) => {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true') return true;
        if (normalized === 'false') return false;
    }
    return fallback;
};

const resolveUploadDiskPath = (fileUrl) => {
    const relativePath = String(fileUrl || '').trim().replace(/^\/+/, '');
    if (!relativePath) return null;
    return path.join(__dirname, '../../', relativePath);
};

const removeUploadedFile = (fileUrl) => {
    const diskPath = resolveUploadDiskPath(fileUrl);
    if (diskPath && fs.existsSync(diskPath)) {
        fs.unlinkSync(diskPath);
    }
};

const serializeAchievementForAdmin = (achievement, earnedCount = 0) => ({
    ...serializeAchievementDefinition(achievement),
    earnedCount: Number(earnedCount || 0)
});

const normalizeAchievementPayload = (payload = {}, file = null, fallback = {}) => {
    const name = String(payload.name ?? fallback.name ?? '').trim();
    const description = String(payload.description ?? fallback.description ?? '').trim();
    const activityKey = String(payload.activityKey ?? payload.activity_key ?? fallback.activity_key ?? '').trim();
    const threshold = Number(payload.threshold ?? fallback.threshold ?? 1);
    const rarity = String(payload.rarity ?? fallback.rarity ?? 'common').trim().toLowerCase();
    const color = String(payload.color ?? fallback.color ?? '').trim() || null;
    const removeImage = parseBooleanInput(payload.removeImage, false);
    const slug = String(payload.slug ?? '').trim();

    return {
        name,
        description,
        activityKey,
        threshold: Number.isFinite(threshold) ? Math.max(1, Math.round(threshold)) : 1,
        rarity: ['common', 'rare', 'epic', 'legendary'].includes(rarity) ? rarity : 'common',
        color,
        removeImage,
        slug: slug ? slugifyAchievementName(slug) : slugifyAchievementName(name || fallback.name || ''),
        imageUrl: file ? `/media/${file.filename}` : (removeImage ? null : fallback.image_url || null)
    };
};

const findUserByIdentity = async (value) => {
    const identity = String(value || '').trim();
    if (!identity) return null;

    return User.findOne({
        where: {
            [Op.or]: [
                { username: identity },
                { email: identity }
            ]
        }
    });
};

const serializePremiumSubscription = (subscription) => {
    const expiresAt = subscription.expires_at ? new Date(subscription.expires_at) : null;
    const daysRemaining = expiresAt
        ? Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
        : 0;

    return {
        id: subscription.id,
        status: subscription.status,
        startedAt: subscription.started_at,
        expiresAt: subscription.expires_at,
        daysRemaining,
        user: subscription.User ? {
            id: subscription.User.id,
            username: subscription.User.username,
            email: subscription.User.email,
            displayName: subscription.User.display_name
        } : null,
        plan: subscription.PremiumPlan ? {
            id: subscription.PremiumPlan.id,
            name: subscription.PremiumPlan.name,
            slug: subscription.PremiumPlan.slug,
            displayKey: getPlanDisplayKey(subscription.PremiumPlan),
            durationDays: subscription.PremiumPlan.duration_days
        } : null
    };
};

const serializePremiumCode = (premiumCode) => ({
    id: premiumCode.id,
    code: premiumCode.code,
    durationDays: premiumCode.duration_days,
    maxRedemptions: premiumCode.max_redemptions,
    redeemedCount: premiumCode.redeemed_count,
    remainingRedemptions: Math.max(0, premiumCode.max_redemptions - premiumCode.redeemed_count),
    expiresAt: premiumCode.expires_at,
    isActive: premiumCode.is_active,
    note: premiumCode.note,
    lastRedeemedAt: premiumCode.last_redeemed_at,
    createdAt: premiumCode.createdAt || premiumCode.created_at,
    plan: premiumCode.PremiumPlan ? {
        id: premiumCode.PremiumPlan.id,
        name: premiumCode.PremiumPlan.name,
        slug: premiumCode.PremiumPlan.slug,
        displayKey: getPlanDisplayKey(premiumCode.PremiumPlan)
    } : null,
    creator: premiumCode.Creator ? {
        id: premiumCode.Creator.id,
        username: premiumCode.Creator.username,
        email: premiumCode.Creator.email
    } : null
});

const DASHBOARD_RANGE_DEFINITIONS = {
    day: {
        label: 'Gunluk',
        description: 'Son 24 saat',
        bucketType: 'hour',
        bucketCount: 24
    },
    week: {
        label: '7 Gun',
        description: 'Son 7 gun',
        bucketType: 'day',
        bucketCount: 7
    },
    month: {
        label: 'Aylik',
        description: 'Son 30 gun',
        bucketType: 'day',
        bucketCount: 30
    },
    sixMonths: {
        label: '6 Aylik',
        description: 'Son 6 ay',
        bucketType: 'month',
        bucketCount: 6
    },
    year: {
        label: 'Yillik',
        description: 'Son 12 ay',
        bucketType: 'month',
        bucketCount: 12
    }
};

const DASHBOARD_METRIC_DEFINITIONS = {
    messagesSent: {
        label: 'Mesaj gonderimi',
        description: 'Secili aralikta gonderilen toplam mesaj sayisi.',
        model: Message,
        dateField: 'created_at',
        mode: 'count'
    },
    mediaUploads: {
        label: 'Medya yukleme',
        description: 'Gorsel, video, ses, sticker ve dosya yukleme hacmi.',
        model: Message,
        dateField: 'created_at',
        mode: 'count',
        where: {
            message_type: {
                [Op.in]: ['image', 'video', 'audio', 'file', 'sticker', 'gif']
            }
        }
    },
    deletedMessages: {
        label: 'Silinen mesaj',
        description: 'Secili aralikta silinmis mesajlarin sayisi.',
        model: Message,
        dateField: 'deleted_at',
        mode: 'count',
        where: {
            is_deleted: true
        }
    },
    newUsers: {
        label: 'Yeni kullanici',
        description: 'Olusan yeni hesap sayisi.',
        model: User,
        dateField: 'created_at',
        mode: 'count'
    },
    totalUsers: {
        label: 'Toplam kullanici',
        description: 'Kullanici tabaninin birikimli buyumesi.',
        model: User,
        dateField: 'created_at',
        mode: 'cumulative'
    },
    activeUsers: {
        label: 'Aktif kullanici',
        description: 'Oturum aktivitesi gorulen benzersiz kullanicilar.',
        model: UserSession,
        dateField: 'last_activity',
        mode: 'distinct',
        distinctField: 'user_id',
        where: {
            is_active: true
        }
    },
    activeSessions: {
        label: 'Aktif oturum hareketi',
        description: 'Aktif oturumlarin etkinlik yogunlugu.',
        model: UserSession,
        dateField: 'last_activity',
        mode: 'count',
        where: {
            is_active: true
        }
    },
    conversationsCreated: {
        label: 'Sohbet olusumu',
        description: 'Acilan tum yeni sohbetler.',
        model: Conversation,
        dateField: 'created_at',
        mode: 'count'
    },
    groupsCreated: {
        label: 'Grup olusturma',
        description: 'Yeni grup olusturma hizi.',
        model: Conversation,
        dateField: 'created_at',
        mode: 'count',
        where: {
            type: 'group'
        }
    },
    reportsCreated: {
        label: 'Rapor olusturma',
        description: 'Kullanicilar tarafindan acilan raporlar.',
        model: UserReport,
        dateField: 'created_at',
        mode: 'count'
    },
    warningsCreated: {
        label: 'Uyari gonderimi',
        description: 'Admin tarafindan uretilen uyari kayitlari.',
        model: UserWarning,
        dateField: 'created_at',
        mode: 'count'
    },
    premiumActivations: {
        label: 'Premium aktivasyonu',
        description: 'Baslatilan premium abonelikler.',
        model: UserSubscription,
        dateField: 'started_at',
        mode: 'count'
    },
    announcementsCreated: {
        label: 'Duyuru gonderimi',
        description: 'Sistem geneli duyuru sayisi.',
        model: Announcement,
        dateField: 'created_at',
        mode: 'count'
    },
    filtersCreated: {
        label: 'Filtre ekleme',
        description: 'Yeni icerik filtresi kayitlari.',
        model: ContentFilter,
        dateField: 'created_at',
        mode: 'count'
    },
    mediaFlags: {
        label: 'Medya isaretleme',
        description: 'Incelemeye dusurulen medya sayisi.',
        model: MediaFlag,
        dateField: 'created_at',
        mode: 'count'
    }
};

const dashboardDateFormatters = {
    hour: new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }),
    day: new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: 'short' }),
    month: new Intl.DateTimeFormat('tr-TR', { month: 'short', year: 'numeric' })
};

const startOfHour = (value) => {
    const date = new Date(value);
    date.setMinutes(0, 0, 0);
    return date;
};

const startOfDay = (value) => {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
};

const startOfMonth = (value) => {
    const date = new Date(value);
    date.setDate(1);
    date.setHours(0, 0, 0, 0);
    return date;
};

const addDashboardInterval = (value, bucketType, amount = 1) => {
    const date = new Date(value);
    if (bucketType === 'hour') {
        date.setHours(date.getHours() + amount);
        return date;
    }
    if (bucketType === 'day') {
        date.setDate(date.getDate() + amount);
        return date;
    }
    date.setMonth(date.getMonth() + amount);
    return date;
};

const buildDashboardRange = (rangeKey, now = new Date()) => {
    const config = DASHBOARD_RANGE_DEFINITIONS[rangeKey] || DASHBOARD_RANGE_DEFINITIONS.month;
    const bucketType = config.bucketType;
    const bucketCount = config.bucketCount;
    const rangeEnd = new Date(now);

    let cursor = bucketType === 'hour'
        ? startOfHour(now)
        : bucketType === 'day'
            ? startOfDay(now)
            : startOfMonth(now);

    cursor = addDashboardInterval(cursor, bucketType, -(bucketCount - 1));

    const buckets = [];
    for (let index = 0; index < bucketCount; index += 1) {
        const start = new Date(cursor);
        const nextBoundary = addDashboardInterval(start, bucketType, 1);
        const end = index === bucketCount - 1 ? rangeEnd : nextBoundary;
        buckets.push({
            index,
            key: start.toISOString(),
            start,
            end,
            label: dashboardDateFormatters[bucketType].format(start)
        });
        cursor = nextBoundary;
    }

    return {
        key: rangeKey,
        label: config.label,
        description: config.description,
        bucketType,
        buckets,
        start: buckets[0]?.start || rangeEnd,
        end: rangeEnd
    };
};

const findDashboardBucketIndex = (buckets, timestamp) => {
    const time = new Date(timestamp).getTime();
    if (!Number.isFinite(time)) return -1;
    for (let index = 0; index < buckets.length; index += 1) {
        const bucket = buckets[index];
        const startTime = bucket.start.getTime();
        const endTime = bucket.end.getTime();
        const isLastBucket = index === buckets.length - 1;
        if (time >= startTime && (isLastBucket ? time <= endTime : time < endTime)) {
            return index;
        }
    }
    return -1;
};

const fetchDashboardMetricRows = async (metric, rangeInfo) => {
    const dateConditions = metric.mode === 'cumulative'
        ? [sequelize.where(sequelize.col(metric.dateField), { [Op.lte]: rangeInfo.end })]
        : [
            sequelize.where(sequelize.col(metric.dateField), { [Op.gte]: rangeInfo.start }),
            sequelize.where(sequelize.col(metric.dateField), { [Op.lte]: rangeInfo.end })
        ];

    const where = metric.where
        ? { [Op.and]: [...dateConditions, metric.where] }
        : { [Op.and]: dateConditions };

    const attributes = [[sequelize.col(metric.dateField), 'timestamp']];
    if (metric.distinctField) {
        attributes.push([sequelize.col(metric.distinctField), 'distinctValue']);
    }

    return metric.model.findAll({
        raw: true,
        attributes,
        where
    });
};

const aggregateDashboardMetric = (rows, metric, rangeInfo) => {
    if (metric.mode === 'cumulative') {
        const baseCounts = Array.from({ length: rangeInfo.buckets.length }, () => 0);
        let beforeRangeCount = 0;

        rows.forEach((row) => {
            const timestamp = row.timestamp;
            if (!timestamp) return;
            const time = new Date(timestamp).getTime();
            if (!Number.isFinite(time)) return;

            if (time < rangeInfo.start.getTime()) {
                beforeRangeCount += 1;
                return;
            }

            const bucketIndex = findDashboardBucketIndex(rangeInfo.buckets, timestamp);
            if (bucketIndex >= 0) {
                baseCounts[bucketIndex] += 1;
            }
        });

        let running = beforeRangeCount;
        return baseCounts.map((count) => {
            running += count;
            return running;
        });
    }

    if (metric.mode === 'distinct') {
        const sets = Array.from({ length: rangeInfo.buckets.length }, () => new Set());
        rows.forEach((row) => {
            const bucketIndex = findDashboardBucketIndex(rangeInfo.buckets, row.timestamp);
            if (bucketIndex < 0) return;
            if (row.distinctValue !== undefined && row.distinctValue !== null) {
                sets[bucketIndex].add(String(row.distinctValue));
            }
        });
        return sets.map((entry) => entry.size);
    }

    const counts = Array.from({ length: rangeInfo.buckets.length }, () => 0);
    rows.forEach((row) => {
        const bucketIndex = findDashboardBucketIndex(rangeInfo.buckets, row.timestamp);
        if (bucketIndex >= 0) {
            counts[bucketIndex] += 1;
        }
    });
    return counts;
};

const buildDashboardMetricResponse = async (metricKey, rangeKey) => {
    const metric = DASHBOARD_METRIC_DEFINITIONS[metricKey] || DASHBOARD_METRIC_DEFINITIONS.messagesSent;
    const resolvedMetricKey = DASHBOARD_METRIC_DEFINITIONS[metricKey] ? metricKey : 'messagesSent';
    const resolvedRangeKey = DASHBOARD_RANGE_DEFINITIONS[rangeKey] ? rangeKey : 'month';
    const rangeInfo = buildDashboardRange(resolvedRangeKey);
    const rows = await fetchDashboardMetricRows(metric, rangeInfo);
    const values = aggregateDashboardMetric(rows, metric, rangeInfo);
    const totalValue = metric.mode === 'cumulative'
        ? (values[values.length - 1] || 0)
        : values.reduce((sum, value) => sum + value, 0);
    const latestValue = values[values.length - 1] || 0;
    const peakValue = values.length ? Math.max(...values) : 0;
    const peakIndex = values.findIndex((value) => value === peakValue);
    const previousValue = values.length > 1 ? values[values.length - 2] : 0;
    const deltaValue = latestValue - previousValue;
    const averageValue = values.length
        ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(1))
        : 0;

    return {
        metric: {
            id: resolvedMetricKey,
            label: metric.label,
            description: metric.description,
            mode: metric.mode
        },
        range: {
            id: resolvedRangeKey,
            label: rangeInfo.label,
            description: rangeInfo.description
        },
        labels: rangeInfo.buckets.map((bucket) => bucket.label),
        values,
        summary: {
            primaryLabel: metric.mode === 'cumulative' ? 'Donem sonu toplam' : 'Donem toplami',
            primaryValue: totalValue,
            latestValue,
            peakValue,
            peakLabel: peakIndex >= 0 ? rangeInfo.buckets[peakIndex].label : '-',
            averageValue,
            deltaValue
        },
        availableMetrics: Object.entries(DASHBOARD_METRIC_DEFINITIONS).map(([id, definition]) => ({
            id,
            label: definition.label,
            description: definition.description
        })),
        availableRanges: Object.entries(DASHBOARD_RANGE_DEFINITIONS).map(([id, definition]) => ({
            id,
            label: definition.label,
            description: definition.description
        }))
    };
};

const calculateRiskScore = async (user) => {
    const now = new Date();
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [sessions, openReports, activeWarnings, lockedAttempts] = await Promise.all([
        UserSession.findAll({
            where: {
                user_id: user.id,
                created_at: { [Op.gt]: since }
            },
            attributes: ['ip_address', 'device_id', 'device_name']
        }),
        UserReport.count({
            where: { target_user_id: user.id, status: { [Op.in]: ['open', 'reviewing'] } }
        }),
        UserWarning.count({
            where: {
                user_id: user.id,
                is_active: true,
                [Op.or]: [{ expires_at: null }, { expires_at: { [Op.gt]: now } }]
            }
        }),
        AuthAttempt.count({
            where: {
                attempt_type: 'email',
                identifier: user.email,
                locked_until: { [Op.gt]: now }
            }
        })
    ]);

    const uniqueIps = new Set(sessions.map(s => s.ip_address).filter(Boolean));
    const uniqueDevices = new Set(sessions.map(s => s.device_id || s.device_name).filter(Boolean));

    let score = 0;
    const failedLogins = user.failed_login_attempts || 0;
    score += Math.min(failedLogins * 10, 50);
    score += lockedAttempts * 20;
    if (uniqueIps.size > 3) score += (uniqueIps.size - 3) * 5;
    if (uniqueDevices.size > 3) score += (uniqueDevices.size - 3) * 5;
    score += openReports * 5;
    score += activeWarnings * 10;
    score = Math.min(score, 100);

    return {
        score,
        signals: {
            failedLogins,
            lockedAttempts,
            ipCount: uniqueIps.size,
            deviceCount: uniqueDevices.size,
            openReports,
            activeWarnings
        }
    };
};

// Admin emails - these users are automatically admins
const ADMIN_EMAILS = ['talbayrak9242@gmail.com'];

// Check if user is admin
exports.isAdmin = async (userId) => {
    const user = await User.findByPk(userId);
    if (!user) return false;
    return user.is_admin || user.role === 'admin' || user.role === 'superadmin' || ADMIN_EMAILS.includes(user.email);
};

exports.isStaff = async (userId) => {
    const user = await User.findByPk(userId);
    if (!user) return false;
    if (user.is_admin || ADMIN_EMAILS.includes(user.email)) return true;
    return ['admin', 'superadmin', 'moderator', 'support', 'read-only'].includes(user.role);
};

// Middleware to check admin status
exports.requireAdmin = async (req, res, next) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için admin yetkisi gerekli'
            });
        }
        next();
    } catch (error) {
        console.error('Admin check error:', error);
        res.status(500).json({ success: false, message: 'Yetki kontrolü başarısız' });
    }
};

// Middleware to check staff status
exports.requireStaff = async (req, res, next) => {
    try {
        const isStaff = await exports.isStaff(req.userId);
        if (!isStaff) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için yetki gerekli'
            });
        }
        next();
    } catch (error) {
        console.error('Staff check error:', error);
        res.status(500).json({ success: false, message: 'Yetki kontrolü başarısız' });
    }
};

// Clear messages in a conversation
exports.clearMessages = async (req, res) => {
    try {
        const { conversationId } = req.params;
        const { count } = req.body; // 'all' or number

        // Check admin
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için admin yetkisi gerekli'
            });
        }

        // Verify user is in conversation
        const member = await ConversationMember.findOne({
            where: { conversation_id: conversationId, user_id: req.userId, left_at: null }
        });

        if (!member) {
            return res.status(403).json({
                success: false,
                message: 'Bu sohbete erişim yetkiniz yok'
            });
        }

        let deletedCount = 0;

        if (count === 'all') {
            // Delete all messages
            deletedCount = await Message.destroy({
                where: { conversation_id: conversationId }
            });
        } else {
            // Delete specific number of messages (most recent first)
            const numToDelete = parseInt(count) || 10;
            const messagesToDelete = await Message.findAll({
                where: { conversation_id: conversationId },
                order: [['created_at', 'DESC']],
                limit: numToDelete,
                attributes: ['id']
            });

            if (messagesToDelete.length > 0) {
                deletedCount = await Message.destroy({
                    where: {
                        id: { [Op.in]: messagesToDelete.map(m => m.id) }
                    }
                });
            }
        }

        await logAuditFromRequest(req, 'admin.clear_messages', {
            targetType: 'conversation',
            targetId: conversationId,
            metadata: { count, deletedCount }
        });

        res.json({
            success: true,
            message: `${deletedCount} mesaj silindi`,
            deletedCount
        });

    } catch (error) {
        console.error('Clear messages error:', error);
        res.status(500).json({
            success: false,
            message: 'Mesajlar silinirken hata oluştu'
        });
    }
};

// Give premium to user
exports.givePremium = async (req, res) => {
    try {
        const { username, plan, durationDays } = req.body;

        const targetUser = await findUserByIdentity(username);

        if (!targetUser) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const premiumPlan = await findPremiumPlanByInput(plan);

        if (!premiumPlan) {
            return res.status(404).json({
                success: false,
                message: `'${plan}' planı bulunamadı. Geçerli planlar: basic, pro, ultimate`
            });
        }

        const resolvedDuration = coercePositiveInteger(durationDays, premiumPlan.duration_days);
        const subscription = await applyPremiumAccess({
            userId: targetUser.id,
            plan: premiumPlan,
            durationDays: resolvedDuration,
            paymentMethod: 'admin_grant',
            transactionId: `ADMIN-${Date.now()}`
        });

        await logAuditFromRequest(req, 'admin.premium_give', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: {
                plan: premiumPlan?.name,
                durationDays: resolvedDuration,
                subscriptionId: subscription.id
            }
        });

        res.json({
            success: true,
            message: `${targetUser.username} kullanıcısına ${premiumPlan.name} planı ${resolvedDuration} gün için verildi`,
            user: targetUser.username,
            plan: premiumPlan.name,
            durationDays: resolvedDuration,
            expiresAt: subscription.expires_at
        });

    } catch (error) {
        console.error('Give premium error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium verme işlemi başarısız'
        });
    }
};

// Remove premium from user
exports.removePremium = async (req, res) => {
    try {
        const { username } = req.body;

        const targetUser = await findUserByIdentity(username);

        if (!targetUser) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const activeSubscriptions = await UserSubscription.findAll({
            where: {
                user_id: targetUser.id,
                status: 'active'
            }
        });

        if (!activeSubscriptions.length) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcının aktif premium aboneliği yok'
            });
        }

        const now = new Date();
        await Promise.all(activeSubscriptions.map((subscription) => subscription.update({
            status: 'cancelled',
            cancelled_at: now,
            expires_at: now
        })));

        await logAuditFromRequest(req, 'admin.premium_remove', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: { count: activeSubscriptions.length }
        });

        res.json({
            success: true,
            message: `${targetUser.username} kullanıcısından premium alındı`,
            user: targetUser.username
        });

    } catch (error) {
        console.error('Remove premium error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium alma işlemi başarısız'
        });
    }
};

exports.getPremiumSubscriptions = async (req, res) => {
    try {
        const subscriptions = await UserSubscription.findAll({
            where: {
                status: 'active',
                expires_at: { [Op.gt]: new Date() }
            },
            include: [
                {
                    model: User,
                    attributes: ['id', 'username', 'email', 'display_name']
                },
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug', 'duration_days']
                }
            ],
            order: [['expires_at', 'ASC']]
        });

        res.json({
            success: true,
            data: subscriptions.map(serializePremiumSubscription)
        });
    } catch (error) {
        console.error('Get premium subscriptions error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium kullanicilar yuklenemedi'
        });
    }
};

exports.updatePremiumSubscription = async (req, res) => {
    try {
        const { subscriptionId } = req.params;
        const { plan, planId, extendDays, durationDays } = req.body;

        const subscription = await UserSubscription.findByPk(subscriptionId, {
            include: [
                {
                    model: User,
                    attributes: ['id', 'username', 'email', 'display_name']
                },
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug', 'duration_days']
                }
            ]
        });

        if (!subscription) {
            return res.status(404).json({
                success: false,
                message: 'Abonelik bulunamadi'
            });
        }

        let nextPlan = subscription.PremiumPlan;
        if (planId !== undefined || plan !== undefined) {
            nextPlan = await findPremiumPlanByInput(planId ?? plan);
        }
        const extensionDays = coercePositiveInteger(extendDays, coercePositiveInteger(durationDays, 0)) || 0;

        if (!nextPlan) {
            return res.status(404).json({
                success: false,
                message: 'Gecerli premium plani bulunamadi'
            });
        }

        if (!extensionDays && nextPlan.id === subscription.plan_id) {
            return res.status(400).json({
                success: false,
                message: 'Plan veya sure icin bir degisiklik gondermelisiniz'
            });
        }

        const now = new Date();
        const baseDate = new Date(subscription.expires_at) > now
            ? new Date(subscription.expires_at)
            : now;
        const expiresAt = extensionDays ? addDays(baseDate, extensionDays) : subscription.expires_at;

        await subscription.update({
            plan_id: nextPlan.id,
            status: 'active',
            cancelled_at: null,
            expires_at: expiresAt
        });

        const refreshed = await UserSubscription.findByPk(subscription.id, {
            include: [
                {
                    model: User,
                    attributes: ['id', 'username', 'email', 'display_name']
                },
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug', 'duration_days']
                }
            ]
        });

        await logAuditFromRequest(req, 'admin.premium_update', {
            targetType: 'subscription',
            targetId: subscription.id,
            metadata: {
                userId: subscription.user_id,
                planId: nextPlan.id,
                extendDays: extensionDays
            }
        });

        res.json({
            success: true,
            message: 'Premium abonelik guncellendi',
            data: serializePremiumSubscription(refreshed)
        });
    } catch (error) {
        console.error('Update premium subscription error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium abonelik guncellenemedi'
        });
    }
};

exports.getPremiumCodes = async (req, res) => {
    try {
        const premiumCodes = await PremiumCode.findAll({
            include: [
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug']
                },
                {
                    model: User,
                    as: 'Creator',
                    attributes: ['id', 'username', 'email']
                }
            ],
            order: [['created_at', 'DESC']]
        });

        res.json({
            success: true,
            data: premiumCodes.map(serializePremiumCode)
        });
    } catch (error) {
        console.error('Get premium codes error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium kodlari yuklenemedi'
        });
    }
};

exports.createPremiumCode = async (req, res) => {
    try {
        const { plan, planId, durationDays, maxRedemptions, code, customCode, expiresAt, note } = req.body;
        const premiumPlan = await findPremiumPlanByInput(planId ?? plan);

        if (!premiumPlan) {
            return res.status(404).json({
                success: false,
                message: 'Premium plani bulunamadi'
            });
        }

        const resolvedDuration = coercePositiveInteger(durationDays, premiumPlan.duration_days);
        const resolvedMaxRedemptions = coercePositiveInteger(maxRedemptions, 1);
        const parsedExpiresAt = parseDateInput(expiresAt);
        const requestedCode = normalizePremiumCode(customCode || code);

        if ((customCode || code) && !requestedCode) {
            return res.status(400).json({
                success: false,
                message: 'Ozel premium kodu gecersiz'
            });
        }

        if (expiresAt && !parsedExpiresAt) {
            return res.status(400).json({
                success: false,
                message: 'Kod son kullanma tarihi gecersiz'
            });
        }

        const finalCode = requestedCode || await generateUniquePremiumCode(PremiumCode);

        const existingCode = await PremiumCode.findOne({
            where: { code: finalCode }
        });

        if (existingCode) {
            return res.status(409).json({
                success: false,
                message: 'Bu premium kodu zaten kullaniliyor'
            });
        }

        const premiumCode = await PremiumCode.create({
            code: finalCode,
            plan_id: premiumPlan.id,
            duration_days: resolvedDuration,
            max_redemptions: resolvedMaxRedemptions,
            expires_at: parsedExpiresAt,
            created_by: req.userId,
            note: String(note || '').trim() || null
        });

        const createdCode = await PremiumCode.findByPk(premiumCode.id, {
            include: [
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug']
                },
                {
                    model: User,
                    as: 'Creator',
                    attributes: ['id', 'username', 'email']
                }
            ]
        });

        await logAuditFromRequest(req, 'admin.premium_code_create', {
            targetType: 'premium_code',
            targetId: premiumCode.id,
            metadata: {
                code: premiumCode.code,
                planId: premiumPlan.id,
                durationDays: resolvedDuration,
                maxRedemptions: resolvedMaxRedemptions
            }
        });

        res.status(201).json({
            success: true,
            message: 'Premium kodu olusturuldu',
            data: serializePremiumCode(createdCode)
        });
    } catch (error) {
        console.error('Create premium code error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium kodu olusturulamadi'
        });
    }
};

exports.updatePremiumCode = async (req, res) => {
    try {
        const { codeId } = req.params;
        const { plan, planId, durationDays, maxRedemptions, code, customCode, expiresAt, note, isActive } = req.body;

        const premiumCode = await PremiumCode.findByPk(codeId, {
            include: [
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug']
                },
                {
                    model: User,
                    as: 'Creator',
                    attributes: ['id', 'username', 'email']
                }
            ]
        });

        if (!premiumCode) {
            return res.status(404).json({
                success: false,
                message: 'Premium kodu bulunamadi'
            });
        }

        let nextPlan = premiumCode.PremiumPlan;
        if (planId !== undefined || plan !== undefined) {
            nextPlan = await findPremiumPlanByInput(planId ?? plan);
        }
        if (!nextPlan) {
            return res.status(404).json({
                success: false,
                message: 'Premium plani bulunamadi'
            });
        }

        const resolvedDuration = coercePositiveInteger(durationDays, premiumCode.duration_days);
        const resolvedMaxRedemptions = coercePositiveInteger(maxRedemptions, premiumCode.max_redemptions);
        const normalizedCode = normalizePremiumCode(customCode || code) || premiumCode.code;
        const nextExpiresAt = expiresAt === '' ? null : (expiresAt === undefined ? premiumCode.expires_at : parseDateInput(expiresAt));

        if ((customCode || code) && !normalizePremiumCode(customCode || code)) {
            return res.status(400).json({
                success: false,
                message: 'Ozel premium kodu gecersiz'
            });
        }

        if (expiresAt !== undefined && expiresAt !== '' && !nextExpiresAt) {
            return res.status(400).json({
                success: false,
                message: 'Kod son kullanma tarihi gecersiz'
            });
        }

        if (resolvedMaxRedemptions < premiumCode.redeemed_count) {
            return res.status(400).json({
                success: false,
                message: 'Maksimum kullanim sayisi mevcut kullanimdan kucuk olamaz'
            });
        }

        if (normalizedCode !== premiumCode.code) {
            const duplicateCode = await PremiumCode.findOne({
                where: {
                    code: normalizedCode,
                    id: { [Op.ne]: premiumCode.id }
                }
            });
            if (duplicateCode) {
                return res.status(409).json({
                    success: false,
                    message: 'Bu premium kodu zaten kullaniliyor'
                });
            }
        }

        await premiumCode.update({
            code: normalizedCode,
            plan_id: nextPlan.id,
            duration_days: resolvedDuration,
            max_redemptions: resolvedMaxRedemptions,
            expires_at: nextExpiresAt,
            note: note === undefined ? premiumCode.note : (String(note || '').trim() || null),
            is_active: parseBooleanInput(isActive, premiumCode.is_active)
        });

        const refreshedCode = await PremiumCode.findByPk(premiumCode.id, {
            include: [
                {
                    model: PremiumPlan,
                    attributes: ['id', 'name', 'slug']
                },
                {
                    model: User,
                    as: 'Creator',
                    attributes: ['id', 'username', 'email']
                }
            ]
        });

        await logAuditFromRequest(req, 'admin.premium_code_update', {
            targetType: 'premium_code',
            targetId: premiumCode.id,
            metadata: {
                code: normalizedCode,
                planId: nextPlan.id,
                isActive: refreshedCode.is_active
            }
        });

        res.json({
            success: true,
            message: 'Premium kodu guncellendi',
            data: serializePremiumCode(refreshedCode)
        });
    } catch (error) {
        console.error('Update premium code error:', error);
        res.status(500).json({
            success: false,
            message: 'Premium kodu guncellenemedi'
        });
    }
};

exports.getAchievements = async (req, res) => {
    try {
        const [achievements, earnedCounts] = await Promise.all([
            Achievement.findAll({
                include: [{
                    model: User,
                    as: 'Creator',
                    attributes: ['id', 'username', 'display_name'],
                    required: false
                }],
                order: [
                    ['is_active', 'DESC'],
                    ['threshold', 'ASC'],
                    ['created_at', 'DESC']
                ]
            }),
            UserAchievement.findAll({
                attributes: [
                    'achievement_id',
                    [sequelize.fn('COUNT', sequelize.col('id')), 'earnedCount']
                ],
                group: ['achievement_id'],
                raw: true
            })
        ]);

        const earnedCountMap = new Map(
            earnedCounts.map((row) => [Number(row.achievement_id), Number(row.earnedCount || 0)])
        );

        res.json({
            success: true,
            data: achievements.map((achievement) => (
                serializeAchievementForAdmin(achievement, earnedCountMap.get(achievement.id))
            ))
        });
    } catch (error) {
        console.error('Get achievements error:', error);
        res.status(500).json({
            success: false,
            message: 'Basarim listesi yuklenemedi'
        });
    }
};

exports.createAchievement = async (req, res) => {
    try {
        const payload = normalizeAchievementPayload(req.body, req.file);

        if (!payload.name || !payload.description) {
            return res.status(400).json({
                success: false,
                message: 'Basarim adi ve aciklamasi gerekli'
            });
        }

        if (!ACHIEVEMENT_ACTIVITY_KEYS.includes(payload.activityKey)) {
            return res.status(400).json({
                success: false,
                message: 'Gecersiz aktivite anahtari'
            });
        }

        const duplicate = await Achievement.findOne({
            where: { slug: payload.slug }
        });
        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: 'Ayni slug ile bir basarim zaten var'
            });
        }

        const achievement = await Achievement.create({
            slug: payload.slug,
            name: payload.name,
            description: payload.description,
            activity_key: payload.activityKey,
            threshold: payload.threshold,
            rarity: payload.rarity,
            color: payload.color,
            image_url: payload.imageUrl,
            created_by: req.userId,
            is_active: true
        });

        const createdAchievement = await Achievement.findByPk(achievement.id, {
            include: [{
                model: User,
                as: 'Creator',
                attributes: ['id', 'username', 'display_name'],
                required: false
            }]
        });

        await logAuditFromRequest(req, 'admin.achievement_create', {
            targetType: 'achievement',
            targetId: achievement.id,
            metadata: {
                slug: payload.slug,
                activityKey: payload.activityKey,
                threshold: payload.threshold
            }
        });

        res.json({
            success: true,
            message: 'Basarim olusturuldu',
            data: serializeAchievementForAdmin(createdAchievement, 0)
        });
    } catch (error) {
        console.error('Create achievement error:', error);
        res.status(500).json({
            success: false,
            message: 'Basarim olusturulamadi'
        });
    }
};

exports.updateAchievement = async (req, res) => {
    try {
        const achievementId = Number(req.params.achievementId);
        const achievement = await Achievement.findByPk(achievementId);

        if (!achievement) {
            return res.status(404).json({
                success: false,
                message: 'Basarim bulunamadi'
            });
        }

        const payload = normalizeAchievementPayload(req.body, req.file, achievement);

        if (!payload.name || !payload.description) {
            return res.status(400).json({
                success: false,
                message: 'Basarim adi ve aciklamasi gerekli'
            });
        }

        if (!ACHIEVEMENT_ACTIVITY_KEYS.includes(payload.activityKey)) {
            return res.status(400).json({
                success: false,
                message: 'Gecersiz aktivite anahtari'
            });
        }

        const duplicate = await Achievement.findOne({
            where: {
                slug: payload.slug,
                id: { [Op.ne]: achievement.id }
            }
        });
        if (duplicate) {
            return res.status(409).json({
                success: false,
                message: 'Ayni slug ile bir basarim zaten var'
            });
        }

        if ((req.file || payload.removeImage) && achievement.image_url && achievement.image_url !== payload.imageUrl) {
            removeUploadedFile(achievement.image_url);
        }

        await achievement.update({
            slug: payload.slug,
            name: payload.name,
            description: payload.description,
            activity_key: payload.activityKey,
            threshold: payload.threshold,
            rarity: payload.rarity,
            color: payload.color,
            image_url: payload.imageUrl,
            is_active: parseBooleanInput(req.body?.isActive, achievement.is_active)
        });

        const refreshedAchievement = await Achievement.findByPk(achievement.id, {
            include: [{
                model: User,
                as: 'Creator',
                attributes: ['id', 'username', 'display_name'],
                required: false
            }]
        });
        const earnedCount = await UserAchievement.count({
            where: { achievement_id: achievement.id }
        });

        await logAuditFromRequest(req, 'admin.achievement_update', {
            targetType: 'achievement',
            targetId: achievement.id,
            metadata: {
                slug: payload.slug,
                activityKey: payload.activityKey,
                threshold: payload.threshold,
                isActive: refreshedAchievement.is_active
            }
        });

        res.json({
            success: true,
            message: 'Basarim guncellendi',
            data: serializeAchievementForAdmin(refreshedAchievement, earnedCount)
        });
    } catch (error) {
        console.error('Update achievement error:', error);
        res.status(500).json({
            success: false,
            message: 'Basarim guncellenemedi'
        });
    }
};

// Get admin status for current user
exports.getAdminStatus = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        const isStaff = await exports.isStaff(req.userId);
        const user = await User.findByPk(req.userId, {
            attributes: ['email', 'role', 'is_admin']
        });

        res.json({
            success: true,
            isAdmin,
            isStaff,
            role: user?.role || 'user',
            email: user?.email
        });
    } catch (error) {
        console.error('Get admin status error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// List available commands for admins
exports.getCommands = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);

        const commands = [
            {
                command: '/clear',
                description: 'Sohbetteki mesajları sil',
                usage: '/clear [sayı|all]',
                examples: ['/clear 5', '/clear all'],
                adminOnly: true
            },
            {
                command: '/premium',
                description: 'Premium yönetimi',
                usage: '/premium ver|al [plan] @kullanıcı',
                examples: ['/premium ver basic @ahmet', '/premium ver pro @ahmet', '/premium al @ahmet'],
                plans: ['basic', 'pro', 'ultimate'],
                adminOnly: true
            },
            {
                command: '/badge',
                description: 'Rozet yönetimi',
                usage: '/badge ver "rozet" @kullanıcı [#RRGGBB] | /badge sil @kullanıcı',
                examples: ['/badge ver "Topluluk Destekçisi" @ahmet', '/badge ver "VIP" @ahmet #ffcc00', '/badge sil @ahmet'],
                adminOnly: true
            },
            {
                command: '/verify',
                description: 'Doğrulama rozetini aç',
                usage: '/verify @kullanıcı',
                examples: ['/verify @ahmet'],
                adminOnly: true
            },
            {
                command: '/unverify',
                description: 'Doğrulama rozetini kaldır',
                usage: '/unverify @kullanıcı',
                examples: ['/unverify @ahmet'],
                adminOnly: true
            },
            {
                command: '/role',
                description: 'Kullanıcı rolünü değiştir',
                usage: '/role [user|moderator|support|read-only|admin|superadmin] @kullanıcı',
                examples: ['/role moderator @ahmet', '/role admin @ahmet'],
                adminOnly: true
            },
            {
                command: '/ban',
                description: 'Kullanıcıyı banla',
                usage: '/ban [gün] @kullanıcı [sebep]',
                examples: ['/ban 7 @ahmet spam', '/ban @ahmet'],
                adminOnly: true
            },
            {
                command: '/unban',
                description: 'Banı kaldır',
                usage: '/unban @kullanıcı',
                examples: ['/unban @ahmet'],
                adminOnly: true
            },
            {
                command: '/restrict',
                description: 'Kullanıcıya kısıtlama uygula',
                usage: '/restrict [gün] @kullanıcı',
                examples: ['/restrict 3 @ahmet', '/restrict @ahmet'],
                adminOnly: true
            },
            {
                command: '/unrestrict',
                description: 'Kullanıcı kısıtlamasını kaldır',
                usage: '/unrestrict @kullanıcı',
                examples: ['/unrestrict @ahmet'],
                adminOnly: true
            },
            {
                command: '/force-reset',
                description: 'Şifre sıfırlamayı zorunlu kıl',
                usage: '/force-reset on|off @kullanıcı',
                examples: ['/force-reset on @ahmet', '/force-reset off @ahmet'],
                adminOnly: true
            },
            {
                command: '/sessions',
                description: 'Kullanıcının tüm oturumlarını kapat',
                usage: '/sessions close @kullanıcı',
                examples: ['/sessions close @ahmet'],
                adminOnly: true
            },
            {
                command: '/gizlimesaj',
                description: 'Tek görüntülemelik, kendini imha eden gizli mesaj gönder (DB\'ye yazılmaz)',
                usage: '/gizlimesaj [süre_sn] mesaj',
                examples: ['/gizlimesaj 10 Bu mesaj görüntülendikten sonra silinecek', '/gizlimesaj Merhaba'],
                adminOnly: true
            }
        ];

        res.json({
            success: true,
            isAdmin,
            commands: isAdmin ? commands : commands.filter(c => !c.adminOnly)
        });
    } catch (error) {
        console.error('Get commands error:', error);
        res.status(500).json({ success: false, message: 'Hata oluştu' });
    }
};

// Set user badge / verification (admin only)
exports.setUserBadge = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için admin yetkisi gerekli'
            });
        }

        const { username, userId, badgeLabel, badgeColor, isVerified, removeBadgeImage } = req.body;

        const targetUser = await User.findOne({
            where: userId ? { id: userId } : {
                [Op.or]: [
                    { username: username },
                    { email: username }
                ]
            }
        });

        if (!targetUser) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const shouldRemoveBadgeImage = parseBooleanInput(removeBadgeImage, false);
        const nextBadgeImageUrl = shouldRemoveBadgeImage
            ? null
            : (req.file ? `/media/${req.file.filename}` : targetUser.badge_icon_url);

        await targetUser.update({
            badge_label: badgeLabel !== undefined ? badgeLabel : targetUser.badge_label,
            badge_color: badgeColor !== undefined ? badgeColor : targetUser.badge_color,
            badge_icon_url: nextBadgeImageUrl,
            is_verified: isVerified !== undefined ? parseBooleanInput(isVerified, targetUser.is_verified) : targetUser.is_verified
        });

        await logAuditFromRequest(req, 'admin.badge_set', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: { badgeLabel, badgeColor, isVerified, badgeImageUrl: nextBadgeImageUrl, removeBadgeImage: shouldRemoveBadgeImage }
        });

        res.json({
            success: true,
            message: 'Rozet güncellendi',
            data: targetUser.toPublicJSON()
        });
    } catch (error) {
        console.error('Set badge error:', error);
        res.status(500).json({
            success: false,
            message: 'Rozet güncellenirken hata oluştu'
        });
    }
};

// Get audit logs (admin only)
exports.getAuditLogs = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({
                success: false,
                message: 'Bu işlem için admin yetkisi gerekli'
            });
        }

        const { userId, action, limit = 100 } = req.query;
        const where = {};
        if (userId) where.user_id = userId;
        if (action) where.action = action;

        const logs = await AuditLog.findAll({
            where,
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 100, 500)
        });

        const parseMeta = (raw) => {
            if (!raw) return null;
            try { return JSON.parse(raw); } catch (error) { return raw; }
        };

        res.json({
            success: true,
            data: logs.map(log => ({
                id: log.id,
                userId: log.user_id,
                action: log.action,
                targetType: log.target_type,
                targetId: log.target_id,
                ipAddress: log.ip_address,
                userAgent: log.user_agent,
                metadata: parseMeta(log.metadata),
                success: log.success,
                createdAt: log.created_at
            }))
        });
    } catch (error) {
        console.error('Get audit logs error:', error);
        res.status(500).json({
            success: false,
            message: 'Audit loglar yüklenemedi'
        });
    }
};

// Export audit logs (admin only)
exports.exportAuditLogs = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, action, format = 'csv', limit = 500 } = req.query;
        const where = {};
        if (userId) where.user_id = userId;
        if (action) where.action = action;

        const logs = await AuditLog.findAll({
            where,
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 500, 2000)
        });

        const header = ['id', 'user_id', 'action', 'target_type', 'target_id', 'ip_address', 'user_agent', 'metadata', 'success', 'created_at'];
        const rows = logs.map(log => ([
            log.id,
            log.user_id,
            log.action,
            log.target_type,
            log.target_id,
            log.ip_address,
            log.user_agent,
            log.metadata,
            log.success ? '1' : '0',
            log.created_at ? log.created_at.toISOString() : ''
        ]));

        if (format === 'pdf') {
            const html = renderHtmlReport('Audit Log Export', header, rows);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.send(html);
        }

        const csv = buildCsv(header, rows);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="audit_logs.csv"');
        res.send(csv);
    } catch (error) {
        console.error('Export audit logs error:', error);
        res.status(500).json({ success: false, message: 'Export başarısız' });
    }
};

// Dashboard stats (admin only)
exports.getDashboardStats = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const [
            totalUsers,
            activeUsers,
            totalConversations,
            totalMessages,
            openReports,
            activeSessions
        ] = await Promise.all([
            User.count(),
            User.count({ where: { status: { [Op.in]: ['online', 'away', 'busy'] } } }),
            Conversation.count(),
            Message.count(),
            UserReport.count({ where: { status: { [Op.in]: ['open', 'reviewing'] } } }),
            UserSession.count({ where: { is_active: true } })
        ]);

        res.json({
            success: true,
            data: {
                totalUsers,
                activeUsers,
                totalConversations,
                totalMessages,
                openReports,
                activeSessions
            }
        });
    } catch (error) {
        console.error('Get dashboard stats error:', error);
        res.status(500).json({ success: false, message: 'Dashboard istatistikleri alınamadı' });
    }
};

// Dashboard trend series (admin only)
exports.getDashboardSeries = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { metric = 'messagesSent', range = 'month' } = req.query;
        const data = await buildDashboardMetricResponse(String(metric || '').trim(), String(range || '').trim());

        res.json({
            success: true,
            data
        });
    } catch (error) {
        console.error('Get dashboard series error:', error);
        res.status(500).json({ success: false, message: 'Dashboard grafik verisi alinamadi' });
    }
};

// User overview (admin only)
exports.getUserOverview = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId } = req.params;
        const user = await User.findByPk(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        const [sessions, reports, auditLogs, warnings, authAttempts, messageCount, risk] = await Promise.all([
            UserSession.findAll({
                where: { user_id: userId },
                order: [['created_at', 'DESC']],
                limit: 20
            }),
            UserReport.findAll({
                where: { target_user_id: userId },
                order: [['created_at', 'DESC']],
                limit: 10
            }),
            AuditLog.findAll({
                where: { user_id: userId },
                order: [['created_at', 'DESC']],
                limit: 10
            }),
            UserWarning.findAll({
                where: { user_id: userId },
                order: [['created_at', 'DESC']],
                limit: 10
            }),
            AuthAttempt.findAll({
                where: { attempt_type: 'email', identifier: user.email },
                order: [['updated_at', 'DESC']],
                limit: 10
            }),
            Message.count({ where: { sender_id: userId } }),
            calculateRiskScore(user)
        ]);

        res.json({
            success: true,
            data: {
                user: {
                    id: user.id,
                    username: user.username,
                    email: user.email,
                    displayName: user.display_name,
                    role: user.role,
                    status: user.status,
                    createdAt: user.created_at,
                    lastSeen: user.last_seen,
                    isBanned: user.is_banned,
                    bannedUntil: user.banned_until,
                    restrictedUntil: user.restricted_until,
                    riskScore: user.risk_score
                },
                messageCount,
                sessions,
                reports,
                auditLogs,
                warnings,
                authAttempts,
                risk
            }
        });
    } catch (error) {
        console.error('Get user overview error:', error);
        res.status(500).json({ success: false, message: 'Kullanıcı detayı alınamadı' });
    }
};

// Groups list (admin only)
exports.getGroups = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const groups = await Conversation.findAll({
            where: { type: 'group' },
            order: [['created_at', 'DESC']],
            limit: 200
        });

        const groupIds = groups.map(group => group.id);
        const memberCounts = await ConversationMember.findAll({
            where: { conversation_id: { [Op.in]: groupIds } },
            attributes: ['conversation_id', [require('sequelize').fn('COUNT', require('sequelize').col('id')), 'count']],
            group: ['conversation_id']
        });

        const countMap = new Map(memberCounts.map(row => [String(row.conversation_id), Number(row.get('count'))]));

        res.json({
            success: true,
            data: groups.map(group => ({
                id: group.id,
                name: group.name,
                description: group.description,
                createdBy: group.created_by,
                members: countMap.get(String(group.id)) || 0,
                isActive: group.is_active,
                createdAt: group.created_at
            }))
        });
    } catch (error) {
        console.error('Get groups error:', error);
        res.status(500).json({ success: false, message: 'Gruplar alınamadı' });
    }
};

// Group members (admin only)
exports.getGroupMembers = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { groupId } = req.params;
        const members = await ConversationMember.findAll({
            where: { conversation_id: groupId, left_at: null },
            include: [{ model: User, attributes: ['id', 'username', 'display_name', 'avatar_url', 'status'] }],
            order: [['joined_at', 'ASC']]
        });

        res.json({
            success: true,
            data: members.map(member => ({
                id: member.id,
                role: member.role,
                joinedAt: member.joined_at,
                user: member.User
            }))
        });
    } catch (error) {
        console.error('Get group members error:', error);
        res.status(500).json({ success: false, message: 'Grup üyeleri alınamadı' });
    }
};

// Send system notification (admin only)
exports.sendNotification = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, title, body, broadcast } = req.body;
        if (!title || !body) {
            return res.status(400).json({ success: false, message: 'Başlık ve içerik gerekli' });
        }

        const io = getIO();

        if (broadcast) {
            const users = await User.findAll({ attributes: ['id'], where: { is_active: true } });
            let announcement = null;

            try {
                announcement = await Announcement.create({
                    title,
                    body,
                    created_by: req.userId
                });
            } catch (announcementError) {
                console.warn('Announcement create skipped:', announcementError?.message || announcementError);
            }

            const payload = users.map((u) => ({
                user_id: u.id,
                announcement_id: announcement?.id || null,
                type: 'system',
                title,
                body,
                data: {}
            }));
            try {
                await Notification.bulkCreate(payload);
            } catch (notificationError) {
                const message = String(notificationError?.message || '').toLowerCase();
                if (!message.includes('announcement_id')) {
                    throw notificationError;
                }

                await Notification.bulkCreate(
                    payload.map(({ announcement_id, ...row }) => row),
                    { fields: ['user_id', 'type', 'title', 'body', 'data'] }
                );
                announcement = null;
            }
            users.forEach((u) => {
                io.to(`user:${u.id}`).emit('notification', {
                    title,
                    body,
                    type: 'system',
                    announcementId: announcement?.id || null
                });
            });
            await logAuditFromRequest(req, 'admin.notification_broadcast', {
                targetType: announcement ? 'announcement' : 'notification',
                targetId: announcement?.id || null,
                metadata: { count: users.length, announcementStored: !!announcement }
            });
            return res.json({
                success: true,
                message: announcement ? 'Duyuru gönderildi' : 'Bildirimler gönderildi',
                count: users.length,
                announcementId: announcement?.id || null
            });
        }

        if (!userId) {
            return res.status(400).json({ success: false, message: 'Kullanıcı ID gerekli' });
        }

        await Notification.create({
            user_id: userId,
            type: 'system',
            title,
            body,
            data: {}
        });

        io.to(`user:${userId}`).emit('notification', { title, body, type: 'system' });

        await logAuditFromRequest(req, 'admin.notification_user', {
            targetType: 'user',
            targetId: userId
        });

        res.json({ success: true, message: 'Bildirim gönderildi' });
    } catch (error) {
        console.error('Send notification error:', error);
        res.status(500).json({ success: false, message: 'Bildirim gönderilemedi' });
    }
};

// Announcements list (admin only)
exports.getAnnouncements = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        let announcements = [];
        try {
            announcements = await Announcement.findAll({
                order: [['created_at', 'DESC']],
                limit: 100
            });
        } catch (announcementError) {
            const message = String(announcementError?.message || '').toLowerCase();
            if (message.includes('announcements')) {
                return res.json({ success: true, data: [] });
            }
            throw announcementError;
        }

        const ids = announcements.map(a => a.id);
        let countMap = new Map();
        if (ids.length > 0) {
            try {
                const counts = await Notification.findAll({
                    where: { announcement_id: { [Op.in]: ids } },
                    attributes: [
                        'announcement_id',
                        [require('sequelize').fn('COUNT', require('sequelize').col('id')), 'total'],
                        [require('sequelize').fn('SUM', require('sequelize').literal('CASE WHEN is_read = 1 THEN 1 ELSE 0 END')), 'read']
                    ],
                    group: ['announcement_id']
                });
                countMap = new Map(counts.map(row => [String(row.announcement_id), {
                    total: Number(row.get('total')) || 0,
                    read: Number(row.get('read')) || 0
                }]));
            } catch (countError) {
                const message = String(countError?.message || '').toLowerCase();
                if (!message.includes('announcement_id')) {
                    throw countError;
                }
            }
        }

        res.json({
            success: true,
            data: announcements.map(a => {
                const counts = countMap.get(String(a.id)) || { total: 0, read: 0 };
                return {
                    id: a.id,
                    title: a.title,
                    body: a.body,
                    createdBy: a.created_by,
                    createdAt: a.created_at,
                    totalRecipients: counts.total,
                    readCount: counts.read
                };
            })
        });
    } catch (error) {
        console.error('Get announcements error:', error);
        res.status(500).json({ success: false, message: 'Duyurular alınamadı' });
    }
};

// Announcement read detail (admin only)
exports.getAnnouncementReads = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { id } = req.params;
        let notifications = [];
        try {
            notifications = await Notification.findAll({
                where: { announcement_id: id },
                include: [{ model: User, attributes: ['id', 'username', 'display_name', 'email'] }],
                order: [['created_at', 'DESC']]
            });
        } catch (error) {
            const message = String(error?.message || '').toLowerCase();
            if (message.includes('announcement_id')) {
                return res.json({ success: true, data: [] });
            }
            throw error;
        }

        res.json({
            success: true,
            data: notifications.map(n => ({
                id: n.id,
                user: n.User,
                isRead: n.is_read,
                readAt: n.read_at,
                createdAt: n.created_at
            }))
        });
    } catch (error) {
        console.error('Get announcement reads error:', error);
        res.status(500).json({ success: false, message: 'Duyuru okunma listesi alınamadı' });
    }
};

// List users (admin only)
exports.listUsers = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { search, role, status, limit = 50, offset = 0 } = req.query;
        const where = {};
        if (search) {
            where[Op.or] = [
                { username: { [Op.like]: `%${search}%` } },
                { email: { [Op.like]: `%${search}%` } },
                { display_name: { [Op.like]: `%${search}%` } }
            ];
        }
        if (role) where.role = role;
        if (status) where.status = status;

        const users = await User.findAll({
            where,
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 50, 200),
            offset: parseInt(offset, 10) || 0
        });

        res.json({
            success: true,
            data: users.map(user => ({
                id: user.id,
                username: user.username,
                email: user.email,
                displayName: user.display_name,
                status: user.status,
                role: user.role,
                isAdmin: user.is_admin,
                isBanned: user.is_banned,
                bannedUntil: user.banned_until,
                restrictedUntil: user.restricted_until,
                forcePasswordReset: user.force_password_reset,
                riskScore: user.risk_score,
                lastSuspiciousAt: user.last_suspicious_at,
                createdAt: user.created_at,
                lastSeen: user.last_seen
            }))
        });
    } catch (error) {
        console.error('List users error:', error);
        res.status(500).json({ success: false, message: 'Kullanıcı listesi alınamadı' });
    }
};

// Update user role (admin only)
exports.setUserRole = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, role } = req.body;
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        const validRoles = ['user', 'moderator', 'support', 'read-only', 'admin', 'superadmin'];
        if (!validRoles.includes(role)) {
            return res.status(400).json({ success: false, message: 'Geçersiz rol' });
        }

        await targetUser.update({
            role,
            is_admin: role === 'admin' || role === 'superadmin'
        });

        await logAuditFromRequest(req, 'admin.user_role_set', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: { role }
        });

        res.json({ success: true, message: 'Rol güncellendi' });
    } catch (error) {
        console.error('Set user role error:', error);
        res.status(500).json({ success: false, message: 'Rol güncellenemedi' });
    }
};

// Recalculate risk score (admin only)
exports.recalculateRisk = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId } = req.params;
        const user = await User.findByPk(userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        const risk = await calculateRiskScore(user);
        await user.update({
            risk_score: risk.score,
            last_suspicious_at: risk.score >= 50 ? new Date() : user.last_suspicious_at
        });

        await logAuditFromRequest(req, 'admin.risk_recalculate', {
            targetType: 'user',
            targetId: user.id,
            metadata: { score: risk.score, signals: risk.signals }
        });

        res.json({ success: true, data: risk });
    } catch (error) {
        console.error('Recalculate risk error:', error);
        res.status(500).json({ success: false, message: 'Risk skoru hesaplanamadı' });
    }
};

// Suspicious activity summary (admin only)
exports.getSuspiciousActivity = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { minRisk = 40 } = req.query;
        const threshold = Math.min(Math.max(parseInt(minRisk, 10) || 40, 0), 100);

        const users = await User.findAll({
            where: { risk_score: { [Op.gte]: threshold } },
            order: [['risk_score', 'DESC']],
            limit: 50
        });

        const userIds = users.map(u => u.id);
        const sessionRows = await UserSession.findAll({
            where: { user_id: { [Op.in]: userIds } },
            attributes: ['user_id', 'ip_address', 'device_id', 'device_name']
        });

        const ipCounts = new Map();
        const deviceCounts = new Map();
        sessionRows.forEach(row => {
            const ip = row.ip_address;
            const deviceKey = row.device_id || row.device_name;
            if (ip) ipCounts.set(`${row.user_id}:${ip}`, true);
            if (deviceKey) deviceCounts.set(`${row.user_id}:${deviceKey}`, true);
        });

        const countPerUser = (map, userId) => {
            let count = 0;
            for (const key of map.keys()) {
                if (key.startsWith(`${userId}:`)) count++;
            }
            return count;
        };

        res.json({
            success: true,
            data: users.map(user => ({
                id: user.id,
                username: user.username,
                email: user.email,
                riskScore: user.risk_score,
                lastSuspiciousAt: user.last_suspicious_at,
                ipCount: countPerUser(ipCounts, user.id),
                deviceCount: countPerUser(deviceCounts, user.id),
                failedLogins: user.failed_login_attempts || 0,
                lockedUntil: user.locked_until
            }))
        });
    } catch (error) {
        console.error('Get suspicious activity error:', error);
        res.status(500).json({ success: false, message: 'Şüpheli aktivite alınamadı' });
    }
};

// IP / device history (admin only)
exports.getIpHistory = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, ip, deviceId, activeOnly, from, to, limit = 200 } = req.query;
        const where = buildIpHistoryWhere({ userId, ip, deviceId, activeOnly, from, to });

        const sessions = await UserSession.findAll({
            where,
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 200, 500)
        });

        const aggregated = aggregateIpHistorySessions(sessions);

        res.json({
            success: true,
            data: aggregated.map((entry) => ({
                id: entry.id,
                userId: entry.userId,
                ip: entry.ip,
                deviceId: entry.deviceId,
                deviceName: entry.deviceName,
                devices: entry.devices,
                appName: entry.apps[0] || null,
                apps: entry.apps,
                isActive: entry.isActive,
                sessionCount: entry.sessionCount,
                createdAt: entry.createdAt,
                lastActivity: entry.lastSeen,
                expiresAt: entry.expiresAt
            }))
        });
    } catch (error) {
        console.error('Get ip history error:', error);
        res.status(500).json({ success: false, message: 'IP geçmişi alınamadı' });
    }
};

// Export IP history (admin only)
exports.exportIpHistory = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, ip, deviceId, activeOnly, from, to } = req.query;
        const where = buildIpHistoryWhere({ userId, ip, deviceId, activeOnly, from, to });

        const sessions = await UserSession.findAll({
            where,
            order: [['created_at', 'DESC']],
            limit: 2000
        });

        const aggregated = aggregateIpHistorySessions(sessions);

        const header = ['id', 'user_id', 'ip', 'device_id', 'device_name', 'devices', 'apps', 'session_count', 'is_active', 'created_at', 'last_activity', 'expires_at'];
        const rows = aggregated.map((entry) => ([
            entry.id,
            entry.userId,
            entry.ip || '',
            entry.deviceId || '',
            entry.deviceName || '',
            entry.devices.join(' | '),
            entry.apps.join(' | '),
            entry.sessionCount,
            entry.isActive ? '1' : '0',
            entry.createdAt ? new Date(entry.createdAt).toISOString() : '',
            entry.lastSeen ? new Date(entry.lastSeen).toISOString() : '',
            entry.expiresAt ? new Date(entry.expiresAt).toISOString() : ''
        ]));

        const escapeCsv = (value) => {
            const str = String(value ?? '');
            if (/[",\n]/.test(str)) {
                return `"${str.replace(/"/g, '""')}"`;
            }
            return str;
        };

        const csv = [header, ...rows]
            .map(row => row.map(escapeCsv).join(','))
            .join('\n');

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="ip_history_export.csv"');
        res.send(csv);
    } catch (error) {
        console.error('Export ip history error:', error);
        res.status(500).json({ success: false, message: 'Export başarısız' });
    }
};

// Block device or IP for user (admin only)
exports.blockUserDevice = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, ipAddress, deviceId, label } = req.body;
        if (!userId || (!ipAddress && !deviceId)) {
            return res.status(400).json({ success: false, message: 'User ID ve ip/device gerekli' });
        }

        const where = {
            user_id: userId,
            rule_type: 'block',
            ip_address: ipAddress || null
        };
        if (!ipAddress && deviceId) {
            where.device_id = deviceId;
        }

        const [rule] = await UserIpRule.findOrCreate({
            where,
            defaults: {
                device_id: deviceId || null,
                label: label || (deviceId ? 'device-block' : 'ip-block')
            }
        });

        if (deviceId && !rule.device_id) {
            await rule.update({ device_id: deviceId });
        }

        const settings = await UserSettings.findOne({ where: { user_id: userId } });
        if (settings && !settings.ip_blocklist_enabled) {
            await settings.update({ ip_blocklist_enabled: true });
        }

        await logAuditFromRequest(req, 'admin.device_block', {
            targetType: 'user',
            targetId: userId,
            metadata: { ipAddress, deviceId }
        });

        res.json({ success: true, message: 'Blok kuralı eklendi', data: rule });
    } catch (error) {
        console.error('Block user device error:', error);
        res.status(500).json({ success: false, message: 'Blok kuralı eklenemedi' });
    }
};
// Ban user (admin only)
exports.banUser = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, until, reason } = req.body;
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        await targetUser.update({
            is_banned: true,
            banned_until: until || null,
            ban_reason: reason || null,
            is_active: false
        });

        await logAuditFromRequest(req, 'admin.user_ban', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: { until, reason }
        });

        res.json({ success: true, message: 'Kullanıcı banlandı' });
    } catch (error) {
        console.error('Ban user error:', error);
        res.status(500).json({ success: false, message: 'Ban işlemi başarısız' });
    }
};

// Unban user (admin only)
exports.unbanUser = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId } = req.body;
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        await targetUser.update({
            is_banned: false,
            banned_until: null,
            ban_reason: null
        });

        await logAuditFromRequest(req, 'admin.user_unban', {
            targetType: 'user',
            targetId: targetUser.id
        });

        res.json({ success: true, message: 'Ban kaldırıldı' });
    } catch (error) {
        console.error('Unban user error:', error);
        res.status(500).json({ success: false, message: 'Ban kaldırılamadı' });
    }
};

// Restrict user (admin only)
exports.restrictUser = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, until } = req.body;
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        await targetUser.update({
            restricted_until: until || null
        });

        await logAuditFromRequest(req, 'admin.user_restrict', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: { until }
        });

        res.json({ success: true, message: 'Kısıtlama güncellendi' });
    } catch (error) {
        console.error('Restrict user error:', error);
        res.status(500).json({ success: false, message: 'Kısıtlama başarısız' });
    }
};

// Force password reset (admin only)
exports.forcePasswordReset = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId, enabled = true } = req.body;
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        await targetUser.update({ force_password_reset: !!enabled });

        await logAuditFromRequest(req, 'admin.user_force_reset', {
            targetType: 'user',
            targetId: targetUser.id,
            metadata: { enabled: !!enabled }
        });

        res.json({ success: true, message: 'Şifre sıfırlama zorunluluğu güncellendi' });
    } catch (error) {
        console.error('Force password reset error:', error);
        res.status(500).json({ success: false, message: 'İşlem başarısız' });
    }
};

// Close all sessions for user (admin only)
exports.closeUserSessions = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { userId } = req.body;
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        await UserSession.update({ is_active: false }, { where: { user_id: userId } });

        await logAuditFromRequest(req, 'admin.user_sessions_clear', {
            targetType: 'user',
            targetId: targetUser.id
        });

        res.json({ success: true, message: 'Oturumlar kapatıldı' });
    } catch (error) {
        console.error('Close sessions error:', error);
        res.status(500).json({ success: false, message: 'Oturumlar kapatılamadı' });
    }
};

// Reports list
exports.getReports = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { status } = req.query;
        const where = {};
        if (status) where.status = status;

        const reports = await UserReport.findAll({
            where,
            order: [['created_at', 'DESC']],
            include: [
                { model: User, as: 'Reporter', attributes: ['id', 'username', 'avatar_url'] },
                { model: User, as: 'Target', attributes: ['id', 'username', 'avatar_url'] }
            ]
        });

        res.json({
            success: true,
            data: reports.map(report => ({
                id: report.id,
                reporter: report.Reporter,
                target: report.Target,
                reason: report.reason,
                details: report.details,
                status: report.status,
                createdAt: report.created_at
            }))
        });
    } catch (error) {
        console.error('Get reports error:', error);
        res.status(500).json({ success: false, message: 'Raporlar alınamadı' });
    }
};

// Export reports (admin only)
exports.exportReports = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { status, format = 'csv', limit = 500 } = req.query;
        const where = {};
        if (status) where.status = status;

        const reports = await UserReport.findAll({
            where,
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 500, 2000),
            include: [
                { model: User, as: 'Reporter', attributes: ['id', 'username', 'email'] },
                { model: User, as: 'Target', attributes: ['id', 'username', 'email'] }
            ]
        });

        const header = ['id', 'reporter_id', 'reporter_username', 'target_id', 'target_username', 'reason', 'details', 'status', 'created_at'];
        const rows = reports.map(report => ([
            report.id,
            report.reporter_id,
            report.Reporter?.username || '',
            report.target_user_id,
            report.Target?.username || '',
            report.reason,
            report.details,
            report.status,
            report.created_at ? report.created_at.toISOString() : ''
        ]));

        if (format === 'pdf') {
            const html = renderHtmlReport('User Reports Export', header, rows);
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            return res.send(html);
        }

        const csv = buildCsv(header, rows);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="user_reports.csv"');
        res.send(csv);
    } catch (error) {
        console.error('Export reports error:', error);
        res.status(500).json({ success: false, message: 'Export başarısız' });
    }
};
exports.updateReportStatus = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { reportId } = req.params;
        const { status } = req.body;
        const report = await UserReport.findByPk(reportId);
        if (!report) {
            return res.status(404).json({ success: false, message: 'Rapor bulunamadı' });
        }

        await report.update({ status });

        await logAuditFromRequest(req, 'admin.report_update', {
            targetType: 'report',
            targetId: report.id,
            metadata: { status }
        });

        res.json({ success: true, message: 'Rapor güncellendi' });
    } catch (error) {
        console.error('Update report error:', error);
        res.status(500).json({ success: false, message: 'Rapor güncellenemedi' });
    }
};

// Moderation: list messages
exports.getMessages = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { conversationId, userId, includeDeleted, deletedOnly, messageType, limit = 100 } = req.query;
        const where = {};
        if (conversationId) where.conversation_id = conversationId;
        if (userId) where.sender_id = userId;
        if (messageType) where.message_type = messageType;
        if (deletedOnly === 'true') {
            where.is_deleted = true;
        } else if (!includeDeleted) {
            where.is_deleted = false;
        }

        const messages = await Message.findAll({
            where,
            include: [
                { model: User, as: 'Sender', attributes: ['id', 'username', 'display_name', 'avatar_url'] },
                { model: Conversation, attributes: ['id', 'name', 'type'] }
            ],
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 100, 500)
        });

        res.json({
            success: true,
            data: messages.map(msg => {
                const content = decryptMessage(msg.content);
                const deletedContent = decryptMessage(msg.deleted_content);
                return {
                    id: msg.id,
                    conversationId: msg.conversation_id,
                    senderId: msg.sender_id,
                    sender: msg.Sender ? {
                        id: msg.Sender.id,
                        username: msg.Sender.username,
                        displayName: msg.Sender.display_name,
                        avatarUrl: msg.Sender.avatar_url
                    } : null,
                    conversation: msg.Conversation ? {
                        id: msg.Conversation.id,
                        name: msg.Conversation.name,
                        type: msg.Conversation.type
                    } : null,
                    content,
                    messageType: msg.message_type,
                    fileName: msg.file_name,
                    fileMimeType: msg.file_mime_type,
                    isEdited: msg.is_edited,
                    editedAt: msg.edited_at,
                    isDeleted: msg.is_deleted,
                    deletedAt: msg.deleted_at,
                    deletedContent,
                    createdAt: msg.created_at
                };
            })
        });
    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ success: false, message: 'Mesajlar alınamadı' });
    }
};

exports.getMessageEdits = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { messageId } = req.params;
        const edits = await MessageEdit.findAll({
            where: { message_id: messageId },
            order: [['edited_at', 'DESC']],
            include: [{ model: User, as: 'Editor', attributes: ['id', 'username', 'display_name'] }]
        });

        res.json({
            success: true,
            data: edits.map(edit => ({
                id: edit.id,
                messageId: edit.message_id,
                editor: edit.Editor,
                editedAt: edit.edited_at,
                oldContent: decryptMessage(edit.old_content),
                newContent: decryptMessage(edit.new_content)
            }))
        });
    } catch (error) {
        console.error('Get message edits error:', error);
        res.status(500).json({ success: false, message: 'Mesaj geçmişi alınamadı' });
    }
};

// Media moderation list (admin only)
exports.getMedia = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { type, status, limit = 100 } = req.query;
        const mediaTypes = ['image', 'video', 'file', 'audio', 'sticker'];
        const where = {
            message_type: type && mediaTypes.includes(type) ? type : { [Op.in]: mediaTypes }
        };

        const include = [
            { model: MediaFlag, attributes: ['id', 'status', 'reason', 'created_at', 'updated_at'] },
            { model: User, as: 'Sender', attributes: ['id', 'username', 'display_name'] }
        ];

        if (status === 'flagged') {
            include[0].where = { status: 'open' };
            include[0].required = true;
        }

        const messages = await Message.findAll({
            where,
            include,
            order: [['created_at', 'DESC']],
            limit: Math.min(parseInt(limit, 10) || 100, 500)
        });

        res.json({
            success: true,
            data: messages.map(msg => ({
                id: msg.id,
                conversationId: msg.conversation_id,
                senderId: msg.sender_id,
                sender: msg.Sender,
                messageType: msg.message_type,
                fileUrl: msg.file_url,
                fileName: msg.file_name,
                fileSize: msg.file_size,
                fileMimeType: msg.file_mime_type,
                createdAt: msg.created_at,
                flag: msg.MediaFlag ? {
                    id: msg.MediaFlag.id,
                    status: msg.MediaFlag.status,
                    reason: msg.MediaFlag.reason,
                    createdAt: msg.MediaFlag.created_at,
                    updatedAt: msg.MediaFlag.updated_at
                } : null
            }))
        });
    } catch (error) {
        console.error('Get media error:', error);
        res.status(500).json({ success: false, message: 'Medya listesi alınamadı' });
    }
};

// Flag media (admin only)
exports.flagMedia = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { messageId } = req.params;
        const { reason } = req.body;
        const message = await Message.findByPk(messageId);
        if (!message) {
            return res.status(404).json({ success: false, message: 'Mesaj bulunamadı' });
        }

        const [flag] = await MediaFlag.findOrCreate({
            where: { message_id: messageId },
            defaults: { flagged_by: req.userId, reason: reason || null, status: 'open' }
        });

        await flag.update({
            reason: reason !== undefined ? reason : flag.reason,
            status: 'open'
        });

        await logAuditFromRequest(req, 'admin.media_flag', {
            targetType: 'message',
            targetId: messageId
        });

        res.json({ success: true, message: 'Medya işaretlendi' });
    } catch (error) {
        console.error('Flag media error:', error);
        res.status(500).json({ success: false, message: 'Medya işaretlenemedi' });
    }
};

// Mark media reviewed (admin only)
exports.reviewMedia = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { messageId } = req.params;
        const flag = await MediaFlag.findOne({ where: { message_id: messageId } });
        if (!flag) {
            return res.status(404).json({ success: false, message: 'Flag kaydı bulunamadı' });
        }

        await flag.update({ status: 'reviewed' });

        await logAuditFromRequest(req, 'admin.media_reviewed', {
            targetType: 'message',
            targetId: messageId
        });

        res.json({ success: true, message: 'Medya incelendi olarak işaretlendi' });
    } catch (error) {
        console.error('Review media error:', error);
        res.status(500).json({ success: false, message: 'Medya güncellenemedi' });
    }
};
exports.softDeleteMessage = async (req, res) => {
    try {
        const isAdmin = await exports.isAdmin(req.userId);
        if (!isAdmin) {
            return res.status(403).json({ success: false, message: 'Bu işlem için admin yetkisi gerekli' });
        }

        const { messageId } = req.params;
        const msg = await Message.findByPk(messageId);
        if (!msg) {
            return res.status(404).json({ success: false, message: 'Mesaj bulunamadı' });
        }

        await msg.update({
            is_deleted: true,
            deleted_at: new Date(),
            deleted_content: msg.content || null,
            content: '[deleted by admin]'
        });

        await logAuditFromRequest(req, 'admin.message_delete', {
            targetType: 'message',
            targetId: msg.id
        });

        res.json({ success: true, message: 'Mesaj silindi' });
    } catch (error) {
        console.error('Soft delete message error:', error);
        res.status(500).json({ success: false, message: 'Mesaj silinemedi' });
    }
};

// Feature flags
exports.getFeatureFlags = async (req, res) => {
    try {
        const flags = await FeatureFlag.findAll({ order: [['flag_key', 'ASC']] });
        res.json({ success: true, data: flags });
    } catch (error) {
        console.error('Get feature flags error:', error);
        res.status(500).json({ success: false, message: 'Feature flag listesi alınamadı' });
    }
};

exports.setFeatureFlag = async (req, res) => {
    try {
        const { key, enabled, description } = req.body;
        if (!key) {
            return res.status(400).json({ success: false, message: 'Flag anahtarı gerekli' });
        }

        const [flag] = await FeatureFlag.findOrCreate({
            where: { flag_key: key },
            defaults: { enabled: !!enabled, description: description || null }
        });

        await flag.update({
            enabled: enabled !== undefined ? !!enabled : flag.enabled,
            description: description !== undefined ? description : flag.description
        });

        await logAuditFromRequest(req, 'admin.feature_flag_set', {
            targetType: 'feature_flag',
            targetId: flag.id,
            metadata: { key, enabled }
        });

        res.json({ success: true, message: 'Feature flag güncellendi' });
    } catch (error) {
        console.error('Set feature flag error:', error);
        res.status(500).json({ success: false, message: 'Feature flag güncellenemedi' });
    }
};

// System settings
exports.getSystemSettings = async (req, res) => {
    try {
        const settings = await SystemSetting.findAll({ order: [['setting_key', 'ASC']] });
        res.json({ success: true, data: settings });
    } catch (error) {
        console.error('Get system settings error:', error);
        res.status(500).json({ success: false, message: 'Sistem ayarları alınamadı' });
    }
};

exports.setSystemSetting = async (req, res) => {
    try {
        const { key, value, valueType, description } = req.body;
        if (!key) {
            return res.status(400).json({ success: false, message: 'Ayar anahtarı gerekli' });
        }

        const [setting] = await SystemSetting.findOrCreate({
            where: { setting_key: key },
            defaults: { setting_value: value ?? null, value_type: valueType || 'string', description: description || null }
        });

        await setting.update({
            setting_value: value !== undefined ? value : setting.setting_value,
            value_type: valueType || setting.value_type,
            description: description !== undefined ? description : setting.description
        });

        await logAuditFromRequest(req, 'admin.system_setting_set', {
            targetType: 'system_setting',
            targetId: setting.id,
            metadata: { key }
        });

        res.json({ success: true, message: 'Sistem ayarı güncellendi' });
    } catch (error) {
        console.error('Set system setting error:', error);
        res.status(500).json({ success: false, message: 'Sistem ayarı güncellenemedi' });
    }
};

// Warnings
exports.getWarnings = async (req, res) => {
    try {
        const { userId, active } = req.query;
        const where = {};
        if (userId) where.user_id = userId;
        if (active !== undefined) where.is_active = active === 'true';

        const warnings = await UserWarning.findAll({
            where,
            order: [['created_at', 'DESC']]
        });

        res.json({ success: true, data: warnings });
    } catch (error) {
        console.error('Get warnings error:', error);
        res.status(500).json({ success: false, message: 'Uyarılar alınamadı' });
    }
};

exports.createWarning = async (req, res) => {
    try {
        const { userId, title, message, severity, expiresAt } = req.body;
        if (!userId || !title || !message) {
            return res.status(400).json({ success: false, message: 'Eksik alanlar var' });
        }

        const warning = await UserWarning.create({
            user_id: userId,
            title,
            message,
            severity: severity || 'warning',
            expires_at: expiresAt || null,
            created_by: req.userId
        });

        await logAuditFromRequest(req, 'admin.user_warning_create', {
            targetType: 'user',
            targetId: userId,
            metadata: { warningId: warning.id, severity: warning.severity }
        });

        res.json({ success: true, message: 'Uyarı oluşturuldu', data: warning });
    } catch (error) {
        console.error('Create warning error:', error);
        res.status(500).json({ success: false, message: 'Uyarı oluşturulamadı' });
    }
};

exports.dismissWarning = async (req, res) => {
    try {
        const { warningId } = req.params;
        const warning = await UserWarning.findByPk(warningId);
        if (!warning) {
            return res.status(404).json({ success: false, message: 'Uyarı bulunamadı' });
        }

        await warning.update({
            is_active: false,
            dismissed_at: new Date(),
            dismissed_by: req.userId
        });

        await logAuditFromRequest(req, 'admin.user_warning_dismiss', {
            targetType: 'warning',
            targetId: warning.id
        });

        res.json({ success: true, message: 'Uyarı kapatıldı' });
    } catch (error) {
        console.error('Dismiss warning error:', error);
        res.status(500).json({ success: false, message: 'Uyarı kapatılamadı' });
    }
};

// Content filters
exports.getContentFilters = async (req, res) => {
    try {
        const filters = await ContentFilter.findAll({ order: [['created_at', 'DESC']] });
        res.json({ success: true, data: filters });
    } catch (error) {
        console.error('Get content filters error:', error);
        res.status(500).json({ success: false, message: 'Filtreler alınamadı' });
    }
};

exports.createContentFilter = async (req, res) => {
    try {
        const { pattern, filterType, actionType, caseSensitive } = req.body;
        const validation = validateContentFilter({ pattern, filterType, caseSensitive });
        if (!validation.ok) {
            return res.status(400).json({ success: false, message: validation.message });
        }

        const normalizedPattern = validation.pattern;
        const [filter, created] = await ContentFilter.findOrCreate({
            where: {
                pattern: normalizedPattern,
                filter_type: filterType || 'keyword',
                action_type: actionType || 'flag',
                case_sensitive: !!caseSensitive
            },
            defaults: {
                created_by: req.userId
            }
        });

        if (!created) {
            return res.json({
                success: true,
                message: 'Filtre zaten kayıtlı',
                data: filter
            });
        }

        await logAuditFromRequest(req, 'admin.content_filter_create', {
            targetType: 'content_filter',
            targetId: filter.id
        });

        res.json({ success: true, message: 'Filtre oluşturuldu', data: filter });
    } catch (error) {
        console.error('Create content filter error:', error);
        res.status(500).json({ success: false, message: 'Filtre oluşturulamadı' });
    }
};

exports.deleteContentFilter = async (req, res) => {
    try {
        const { filterId } = req.params;
        const filter = await ContentFilter.findByPk(filterId);
        if (!filter) {
            return res.status(404).json({ success: false, message: 'Filtre bulunamadı' });
        }

        await filter.destroy();

        await logAuditFromRequest(req, 'admin.content_filter_delete', {
            targetType: 'content_filter',
            targetId: filterId
        });

        res.json({ success: true, message: 'Filtre silindi' });
    } catch (error) {
        console.error('Delete content filter error:', error);
        res.status(500).json({ success: false, message: 'Filtre silinemedi' });
    }
};
