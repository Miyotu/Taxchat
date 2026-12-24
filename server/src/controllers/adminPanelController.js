// Data and actions behind the admin panel: overview, people, servers, sessions,
// IP bans and system health. Every route here requires an admin.
const os = require('os');
const net = require('net');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Op, fn, col, literal } = require('sequelize');
const {
    sequelize, User, UserSession, UserSettings, UserSubscription, PremiumPlan, UserReport, UserWarning, AuditLog, AuthAttempt,
    AdminNote, BannedIp, Notification, Message, Conversation, ConversationMember, Contact, MediaFlag, CallHistory,
    CommunityServer, ServerMember, ServerChannel, ServerMessage, Badge, UserBadge
} = require('../models');
const { logAuditFromRequest } = require('../utils/audit');
const { sanitizeText } = require('../utils/sanitize');
const { createTokenPair } = require('../utils/securityTokens');
const mailer = require('../utils/mailer');
const state = require('../utils/accountState');
const admin = require('./adminController');
const rules = require('../utils/moderationRules');

const DAY = 86400000;
const EMAIL_VERIFY_HOURS = parseInt(process.env.EMAIL_VERIFY_HOURS || '24', 10);
const PASSWORD_RESET_MINUTES = parseInt(process.env.PASSWORD_RESET_MINUTES || '60', 10);
const ROLES = ['user', 'read-only', 'support', 'moderator', 'admin', 'superadmin'];
const notSystem = { email: { [Op.ne]: state.SYSTEM_EMAIL } };

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const handler = (message, action) => async (req, res) => {
    try {
        await action(req, res);
    } catch (error) {
        console.error(`Admin panel: ${message}:`, error);
        if (!res.headersSent) fail(res, 500, message);
    }
};
const text = (value, max) => sanitizeText(String(value ?? '')).replace(/&amp;/g, '&').trim().slice(0, max);
const likeText = (value) => `%${String(value).replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
const created = (row) => row?.created_at || row?.createdAt || null;
const countMap = (rows, key) => new Map(rows.map((row) => [Number(row[key]), Number(row.count)]));
const countBy = async (Model, field, ids, where = {}) => (ids.length
    ? countMap(await Model.findAll({ where: { ...where, [field]: ids }, attributes: [field, [fn('COUNT', literal('*')), 'count']], group: [field], raw: true }), field)
    : new Map());
const paging = (query, size = 25) => {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    return { page, limit: size, offset: (page - 1) * size };
};
// IPv4 addresses are stored with or without the IPv6 prefix, depending on the listener.
const bothForms = (ip) => (net.isIPv4(ip) ? [ip, `::ffff:${ip}`] : [ip]);
const onlineIds = () => {
    try { return require('../socket/statusHandler').getOnlineUserIds(); } catch (_error) { return []; }
};

function miniUser(user) {
    return user ? { id: user.id, username: user.username, displayName: user.display_name || user.username, avatarUrl: user.avatar_url || '' } : null;
}
const MINI = ['id', 'username', 'display_name', 'avatar_url'];

async function usersById(ids) {
    const unique = [...new Set(ids.filter(Boolean).map(Number))];
    const rows = unique.length ? await User.findAll({ where: { id: unique }, attributes: MINI }) : [];
    return new Map(rows.map((user) => [Number(user.id), miniUser(user)]));
}

function parseMeta(raw) {
    if (!raw || typeof raw !== 'string') return raw || null;
    try { return JSON.parse(raw); } catch (_error) { return raw; }
}

async function publicAudit(rows) {
    const people = await usersById(rows.flatMap((row) => [row.user_id, row.target_type === 'user' ? row.target_id : null]));
    return rows.map((row) => ({
        id: row.id,
        action: row.action,
        actor: people.get(Number(row.user_id)) || null,
        targetType: row.target_type,
        targetId: row.target_id,
        target: row.target_type === 'user' ? people.get(Number(row.target_id)) || null : null,
        ip: state.normalizeIp(row.ip_address),
        metadata: parseMeta(row.metadata),
        createdAt: created(row)
    }));
}

function publicSession(session) {
    const expired = session.expires_at && new Date(session.expires_at) < new Date();
    return {
        id: session.id,
        ip: state.normalizeIp(session.ip_address),
        deviceName: session.device_name || '',
        ...state.describeDevice(session),
        isActive: !!session.is_active && !expired,
        isTrusted: !!session.is_trusted,
        lastActivity: session.last_activity,
        createdAt: created(session)
    };
}

// ---- Who may act on whom -----------------------------------------------------

function rankOf(user) {
    if (user.role === 'superadmin' || admin.isOwnerEmail(user.email)) return 3;
    if (user.is_admin || user.role === 'admin') return 2;
    return user.role && user.role !== 'user' ? 1 : 0;
}
exports.rankOf = rankOf;

// Loads the account and refuses to act on yourself or on an equal or higher admin.
async function targetUser(req, res, { self = false } = {}) {
    const user = await User.findByPk(req.params.userId ?? req.body?.userId);
    if (!user || user.email === state.SYSTEM_EMAIL) {
        fail(res, 404, 'Kullanıcı bulunamadı');
        return null;
    }
    if (Number(user.id) === Number(req.userId)) {
        if (self) return user;
        fail(res, 400, 'Bu işlemi kendi hesabınıza uygulayamazsınız');
        return null;
    }
    if (rankOf(user) >= rankOf(req.user)) {
        fail(res, 403, 'Sizinle aynı veya daha yüksek yetkideki bir hesaba işlem yapamazsınız');
        return null;
    }
    return user;
}

// Same rule for the older chat command routes, which send userId in the body.
exports.guardTarget = (req, res, next) => handler('Yetki kontrolü başarısız', async () => {
    if (await targetUser(req, res)) next();
})(req, res);

// Addresses used lately by somebody else of equal or higher rank. Banning one would
// lock that admin out, which the rule above forbids.
const IP_IN_USE_DAYS = 90;
async function protectedIps(req, ips) {
    const forms = ips.flatMap(bothForms);
    if (!forms.length) return new Set();
    const recent = { [Op.gte]: new Date(Date.now() - IP_IN_USE_DAYS * DAY) };
    const others = { [Op.ne]: req.userId };
    const [sessions, logged] = await Promise.all([
        UserSession.findAll({ where: { ip_address: forms, user_id: others, last_activity: recent }, attributes: ['ip_address', 'user_id'], group: ['ip_address', 'user_id'], raw: true }),
        AuditLog.findAll({ where: { ip_address: forms, user_id: others, created_at: recent }, attributes: ['ip_address', 'user_id'], group: ['ip_address', 'user_id'], raw: true })
    ]);
    const rows = [...sessions, ...logged];
    const users = await User.findAll({ where: { id: [...new Set(rows.map((row) => row.user_id))] }, attributes: ['id', 'email', 'role', 'is_admin'] });
    const rank = rankOf(req.user);
    const higher = new Set(users.filter((user) => rankOf(user) >= rank).map((user) => Number(user.id)));
    return new Set(rows.filter((row) => higher.has(Number(row.user_id))).map((row) => state.normalizeIp(row.ip_address)));
}

const record = (req, user, action, metadata) => logAuditFromRequest(req, `admin.${action}`, { targetType: 'user', targetId: user.id, metadata });

// ---- Overview ------------------------------------------------------------------

// Days are counted in Turkish time, like the database session.
const startOfDay = (date = new Date()) => {
    const shifted = new Date(date.getTime() + 3 * 3600000);
    shifted.setUTCHours(0, 0, 0, 0);
    return new Date(shifted.getTime() - 3 * 3600000);
};
const dayKey = (date) => new Date(new Date(date).getTime() + 3 * 3600000).toISOString().slice(0, 10);
const since = (from, to) => ({ created_at: to ? { [Op.gte]: from, [Op.lt]: to } : { [Op.gte]: from } });

// Keeps stored risk scores current for everyone with something that counts towards one.
let risksAt = 0;
async function refreshRisks() {
    if (Date.now() - risksAt < 10 * 60000) return;
    risksAt = Date.now();
    const [reported, warned] = await Promise.all([
        UserReport.findAll({ where: { status: ['open', 'reviewing'] }, attributes: ['target_user_id'], group: ['target_user_id'], raw: true }),
        UserWarning.findAll({ where: { is_active: true }, attributes: ['user_id'], group: ['user_id'], raw: true })
    ]);
    const ids = [...reported.map((row) => row.target_user_id), ...warned.map((row) => row.user_id)];
    const users = await User.findAll({ where: { [Op.or]: [{ id: ids }, { failed_login_attempts: { [Op.gt]: 0 } }, { risk_score: { [Op.gt]: 0 } }] }, limit: 300 });
    for (const user of users) await storeRisk(user);
}

async function storeRisk(user) {
    const risk = await admin.calculateRiskScore(user);
    if (risk.score !== user.risk_score) await user.update({ risk_score: risk.score });
    return risk;
}

exports.overview = handler('Genel bakış alınamadı', async (req, res) => {
    await refreshRisks();
    const now = new Date();
    const today = startOfDay(now);
    const week = new Date(now - 7 * DAY);
    const before = new Date(now - 14 * DAY);
    const [
        users, newToday, newWeek, newBefore, activeDay, activeWeek,
        messagesToday, messagesWeek, messagesBefore, serverToday, serverWeek, serverBefore,
        calls, groups, servers, openReports, flaggedMedia, banned, muted, premium, activeSessions, recentUsers, reports, risky, actions
    ] = await Promise.all([
        User.count({ where: notSystem }),
        User.count({ where: { ...notSystem, ...since(today) } }),
        User.count({ where: { ...notSystem, ...since(week) } }),
        User.count({ where: { ...notSystem, ...since(before, week) } }),
        User.count({ where: { ...notSystem, last_seen: { [Op.gte]: new Date(now - DAY) } } }),
        User.count({ where: { ...notSystem, last_seen: { [Op.gte]: week } } }),
        Message.count({ where: since(today) }),
        Message.count({ where: since(week) }),
        Message.count({ where: since(before, week) }),
        ServerMessage.count({ where: since(today) }),
        ServerMessage.count({ where: since(week) }),
        ServerMessage.count({ where: since(before, week) }),
        CallHistory.count({ where: { started_at: { [Op.gte]: week } } }),
        Conversation.count({ where: { type: 'group' } }),
        CommunityServer.count(),
        UserReport.count({ where: { status: ['open', 'reviewing'] } }),
        MediaFlag.count({ where: { status: 'open' } }),
        User.count({ where: { is_banned: true, [Op.or]: [{ banned_until: null }, { banned_until: { [Op.gt]: now } }] } }),
        User.count({ where: { restricted_until: { [Op.gt]: now } } }),
        UserSubscription.count({ where: { status: 'active', expires_at: { [Op.gt]: now } }, distinct: true, col: 'user_id' }),
        UserSession.findAll({ where: { is_active: true, last_activity: { [Op.gte]: new Date(now - 30 * DAY) } }, attributes: ['user_id', 'device_info', 'device_name', 'app_name'], raw: true, limit: 20000 }),
        User.findAll({ where: notSystem, order: [['created_at', 'DESC']], limit: 6, attributes: [...MINI, 'created_at'] }),
        UserReport.findAll({ where: { status: ['open', 'reviewing'] }, order: [['created_at', 'DESC']], limit: 5, include: [{ model: User, as: 'Target', attributes: MINI }] }),
        User.findAll({ where: { ...notSystem, risk_score: { [Op.gte]: 40 } }, order: [['risk_score', 'DESC']], limit: 5, attributes: [...MINI, 'risk_score'] }),
        AuditLog.findAll({ where: { action: { [Op.like]: 'admin.%' } }, order: [['created_at', 'DESC']], limit: 8 })
    ]);
    const platforms = new Map();
    new Map(activeSessions.map((session) => {
        const { osFamily } = state.describeDevice(session);
        return [`${session.user_id}:${osFamily}`, osFamily];
    })).forEach((name) => platforms.set(name, (platforms.get(name) || 0) + 1));
    res.json({
        success: true,
        data: {
            users: { total: users, online: onlineIds().length, newToday, newWeek, newPrevious: newBefore, activeDay, activeWeek },
            messages: { today: messagesToday + serverToday, week: messagesWeek + serverWeek, previous: messagesBefore + serverBefore },
            totals: { groups, servers, calls, premium },
            attention: { openReports, flaggedMedia, banned, muted },
            platforms: [...platforms].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
            recentUsers: recentUsers.map((user) => ({ ...miniUser(user), createdAt: created(user) })),
            reports: reports.map((report) => ({ id: report.id, reason: report.reason, status: report.status, target: miniUser(report.Target), createdAt: created(report) })),
            risky: risky.map((user) => ({ ...miniUser(user), riskScore: user.risk_score })),
            actions: await publicAudit(actions)
        }
    });
});

// Daily values: sign-ups, messages, and how many different people wrote something.
exports.series = handler('Grafik verisi alınamadı', async (req, res) => {
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const start = new Date(startOfDay().getTime() - (days - 1) * DAY);
    const day = fn('DATE', col('created_at'));
    const daily = (Model, where = {}) => Model.findAll({ where: { ...where, ...since(start) }, attributes: [[day, 'day'], [fn('COUNT', literal('*')), 'count']], group: [day], raw: true });
    const writers = (Model, field) => Model.findAll({ where: since(start), attributes: [[day, 'day'], [field, 'person']], group: [day, field], raw: true });
    const [signups, direct, server, directWriters, serverWriters] = await Promise.all([
        daily(User, notSystem), daily(Message), daily(ServerMessage), writers(Message, 'sender_id'), writers(ServerMessage, 'user_id')
    ]);
    const keyOf = (value) => (value instanceof Date ? dayKey(value) : String(value).slice(0, 10));
    const sum = (...lists) => {
        const map = new Map();
        lists.flat().forEach((row) => map.set(keyOf(row.day), (map.get(keyOf(row.day)) || 0) + Number(row.count)));
        return map;
    };
    const people = new Map();
    [...directWriters, ...serverWriters].forEach((row) => {
        const key = keyOf(row.day);
        if (!people.has(key)) people.set(key, new Set());
        people.get(key).add(Number(row.person));
    });
    const signupMap = sum(signups);
    const messageMap = sum(direct, server);
    res.json({
        success: true,
        data: Array.from({ length: days }, (_, index) => {
            const key = dayKey(start.getTime() + index * DAY);
            return { day: key, signups: signupMap.get(key) || 0, messages: messageMap.get(key) || 0, writers: people.get(key)?.size || 0 };
        })
    });
});

// ---- People: list and detail -------------------------------------------------------

exports.listPeople = handler('Kullanıcılar alınamadı', async (req, res) => {
    const { page, limit, offset } = paging(req.query);
    const now = new Date();
    const and = [notSystem];
    const search = String(req.query.search || '').trim().replace(/^@/, '').slice(0, 100);
    if (search) {
        const or = [{ username: { [Op.like]: likeText(search) } }, { email: { [Op.like]: likeText(search) } }, { display_name: { [Op.like]: likeText(search) } }];
        if (/^#?\d+$/.test(search)) or.push({ id: Number(search.replace('#', '')) });
        if (net.isIP(search)) {
            const rows = await UserSession.findAll({ where: { ip_address: bothForms(search) }, attributes: ['user_id'], group: ['user_id'], raw: true });
            or.push({ id: rows.map((row) => row.user_id) });
        }
        and.push({ [Op.or]: or });
    }
    and.push({ is_bot: false });
    const filters = {
        online: () => ({ id: onlineIds() }),
        new: () => since(new Date(now - 7 * DAY)),
        banned: () => ({ is_banned: true, [Op.or]: [{ banned_until: null }, { banned_until: { [Op.gt]: now } }] }),
        muted: () => ({ restricted_until: { [Op.gt]: now } }),
        staff: () => ({ [Op.or]: [{ is_admin: true }, { role: { [Op.ne]: 'user' } }] }),
        risky: () => ({ risk_score: { [Op.gte]: 40 } }),
        unverified: () => ({ email_verified_at: null }),
        closed: () => ({ is_active: false, is_banned: false })
    };
    if (Object.hasOwn(filters, String(req.query.filter))) and.push(filters[req.query.filter]());
    const orders = { new: [['created_at', 'DESC']], old: [['created_at', 'ASC']], seen: [['last_seen', 'DESC']], risk: [['risk_score', 'DESC']], name: [['username', 'ASC']] };
    const order = Object.hasOwn(orders, String(req.query.sort)) ? orders[req.query.sort] : orders.new;
    const { count, rows } = await User.findAndCountAll({ where: { [Op.and]: and }, order: [...order, ['id', 'DESC']], limit, offset });
    const sessions = rows.length
        ? await UserSession.findAll({ where: { user_id: rows.map((user) => user.id) }, order: [['last_activity', 'DESC']], limit: 2000 })
        : [];
    const lastSession = new Map();
    sessions.forEach((session) => { if (!lastSession.has(Number(session.user_id))) lastSession.set(Number(session.user_id), publicSession(session)); });
    const online = new Set(onlineIds().map(Number));
    res.json({
        success: true,
        total: count,
        page,
        pages: Math.max(1, Math.ceil(count / limit)),
        data: rows.map((user) => ({ ...personSummary(user), isOnline: online.has(Number(user.id)), lastSession: lastSession.get(Number(user.id)) || null }))
    });
});

function personSummary(user) {
    const muted = user.restricted_until && new Date(user.restricted_until) > new Date();
    return {
        ...miniUser(user),
        email: user.email,
        role: user.is_admin && user.role === 'user' ? 'admin' : user.role,
        isVerified: !!user.is_verified,
        isActive: !!user.is_active,
        isBanned: state.isBanActive(user),
        bannedUntil: user.banned_until,
        banReason: user.ban_reason,
        mutedUntil: muted ? user.restricted_until : null,
        riskScore: user.risk_score || 0,
        createdAt: created(user),
        lastSeen: user.last_seen
    };
}

exports.getPerson = handler('Kullanıcı detayı alınamadı', async (req, res) => {
    const user = await User.findByPk(req.params.userId);
    if (!user || user.email === state.SYSTEM_EMAIL) return fail(res, 404, 'Kullanıcı bulunamadı');
    const id = user.id;
    const [
        sessions, reports, warnings, notes, history, activity, attempts, settings, subscription, badges, memberships,
        messages, serverMessages, groups, friends, reportsMade, rank, myRank, risk
    ] = await Promise.all([
        UserSession.findAll({ where: { user_id: id }, order: [['last_activity', 'DESC']], limit: 100 }),
        UserReport.findAll({ where: { target_user_id: id }, order: [['created_at', 'DESC']], limit: 50, include: [{ model: User, as: 'Reporter', attributes: MINI }] }),
        UserWarning.findAll({ where: { user_id: id }, order: [['created_at', 'DESC']], limit: 50 }),
        AdminNote.findAll({ where: { user_id: id }, order: [['created_at', 'DESC']], limit: 100 }),
        AuditLog.findAll({ where: { target_type: 'user', target_id: id, action: { [Op.like]: 'admin.%' } }, order: [['created_at', 'DESC']], limit: 50 }),
        AuditLog.findAll({ where: { user_id: id }, order: [['created_at', 'DESC']], limit: 50 }),
        AuthAttempt.findOne({ where: { attempt_type: 'email', identifier: user.email } }),
        UserSettings.findOne({ where: { user_id: id }, attributes: ['language', 'theme'] }),
        UserSubscription.findOne({ where: { user_id: id, status: 'active', expires_at: { [Op.gt]: new Date() } }, include: [{ model: PremiumPlan }], order: [['expires_at', 'DESC']] }),
        UserBadge.findAll({ where: { user_id: id }, include: [{ model: Badge, as: 'badge' }] }),
        ServerMember.findAll({ where: { user_id: id }, include: [{ model: CommunityServer }] }),
        Message.count({ where: { sender_id: id } }),
        ServerMessage.count({ where: { user_id: id } }),
        ConversationMember.count({ where: { user_id: id, left_at: null }, include: [{ model: Conversation, where: { type: 'group' }, required: true }] }),
        Contact.count({ where: { user_id: id } }),
        UserReport.count({ where: { reporter_id: id } }),
        rankOf(user),
        rankOf(req.user),
        storeRisk(user)
    ]);
    // A session row only keeps its latest address; the audit log remembers earlier ones.
    const logged = await AuditLog.findAll({
        where: { user_id: id, ip_address: { [Op.ne]: null } },
        attributes: ['ip_address', [fn('MAX', col('created_at')), 'last']],
        group: ['ip_address'],
        order: [[literal('last'), 'DESC']],
        limit: 50,
        raw: true
    });
    const plainIps = [...new Set([...sessions, ...logged].map((row) => state.normalizeIp(row.ip_address)).filter(Boolean))];
    const rawIps = plainIps.flatMap(bothForms);
    const sharedRows = rawIps.length
        ? await UserSession.findAll({ where: { ip_address: rawIps, user_id: { [Op.ne]: id } }, attributes: ['ip_address', 'user_id'], group: ['ip_address', 'user_id'], raw: true, limit: 200 })
        : [];
    const bannedIps = rawIps.length ? await BannedIp.findAll({ where: { ip_address: plainIps }, raw: true }) : [];
    const bannedSet = new Set(bannedIps.filter((row) => !row.expires_at || new Date(row.expires_at) > new Date()).map((row) => row.ip_address));
    const keptIps = await protectedIps(req, plainIps);
    const people = await usersById([...sharedRows.map((row) => row.user_id), ...notes.map((note) => note.author_id), ...warnings.map((warning) => warning.created_by)]);
    const list = sessions.map(publicSession);
    const ips = plainIps.map((ip) => {
        const own = list.filter((session) => session.ip === ip);
        const seen = [...own.map((session) => session.lastActivity), ...logged.filter((row) => state.normalizeIp(row.ip_address) === ip).map((row) => row.last)];
        const shared = new Set(sharedRows.filter((row) => state.normalizeIp(row.ip_address) === ip).map((row) => Number(row.user_id)));
        return { ip, sessions: own.length, lastActivity: new Date(Math.max(...seen.map((date) => new Date(date).getTime()))), isBanned: bannedSet.has(ip), isProtected: keptIps.has(ip), sharedWith: [...shared].map((userId) => people.get(userId)).filter(Boolean) };
    }).sort((a, b) => b.lastActivity - a.lastActivity);
    const isSelf = Number(id) === Number(req.userId);
    res.json({
        success: true,
        data: {
            ...personSummary(user),
            isSelf,
            canManage: !isSelf && rank < myRank,
            isOnline: onlineIds().map(Number).includes(Number(id)),
            status: user.status,
            customStatus: user.custom_status || '',
            bio: user.bio || '',
            bannerUrl: user.profile_banner_url || '',
            birthDate: user.date_of_birth,
            emailVerifiedAt: user.email_verified_at,
            emailChangedAt: user.email_changed_at,
            twoFactorEnabled: !!user.two_factor_enabled,
            passwordResetPendingUntil: user.password_reset_token && new Date(user.password_reset_expires_at) > new Date() ? user.password_reset_expires_at : null,
            failedLogins: Math.max(user.failed_login_attempts || 0, attempts?.attempts || 0),
            lockedUntil: [user.locked_until, attempts?.locked_until].filter((date) => date && new Date(date) > new Date())[0] || null,
            language: settings?.language || null,
            premium: subscription ? { plan: subscription.PremiumPlan?.name || '', slug: subscription.PremiumPlan?.slug || '', expiresAt: subscription.expires_at } : null,
            badges: badges.filter((row) => row.badge).map((row) => ({ id: row.badge.id, name: row.badge.name, color: row.badge.color })),
            servers: memberships.filter((row) => row.CommunityServer).map((row) => ({ id: row.server_id, name: row.CommunityServer.name, role: row.role })),
            stats: { messages, serverMessages, groups, friends, reportsReceived: reports.length, reportsMade },
            risk,
            sessions: list,
            ips,
            reports: reports.map((report) => ({ id: report.id, reason: report.reason, details: report.details, status: report.status, reporter: miniUser(report.Reporter), createdAt: created(report) })),
            warnings: warnings.map((warning) => ({ id: warning.id, title: warning.title, message: warning.message, severity: warning.severity, isActive: !!warning.is_active, author: people.get(Number(warning.created_by)) || null, createdAt: created(warning) })),
            notes: notes.map((note) => ({ id: note.id, body: note.body, author: people.get(Number(note.author_id)) || null, createdAt: created(note) })),
            history: await publicAudit(history),
            activity: await publicAudit(activity)
        }
    });
});

// ---- People: actions ---------------------------------------------------------------

const MAX_MINUTES = 365 * 24 * 60;
const readMinutes = (value) => {
    const minutes = Number(value);
    return Number.isFinite(minutes) && minutes >= 0 && minutes <= MAX_MINUTES ? Math.round(minutes) : null;
};

async function notifyUser(userId, title, body) {
    await Notification.create({ user_id: userId, type: 'system', title, body, data: {} });
    try {
        require('../socket').getIO().to(`user:${userId}`).emit('notification', { title, body, type: 'system' });
    } catch (_error) { /* shown when the user next signs in */ }
}

exports.mute = handler('Susturma uygulanamadı', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const minutes = readMinutes(req.body?.minutes);
    if (minutes === null) return fail(res, 400, 'Geçersiz süre');
    const reason = text(req.body?.reason, 255);
    const until = minutes ? new Date(Date.now() + minutes * 60000) : null;
    await user.update({ restricted_until: until });
    await notifyUser(user.id, until ? 'Susturuldunuz' : 'Susturmanız kaldırıldı', until ? `${state.formatUntil(until)} tarihine kadar mesaj gönderemezsiniz.${reason ? ` Sebep: ${reason}` : ''}` : 'Yeniden mesaj gönderebilirsiniz.');
    await record(req, user, until ? 'user_mute' : 'user_unmute', { minutes, reason });
    res.json({ success: true, message: until ? 'Kullanıcı susturuldu' : 'Susturma kaldırıldı' });
});

exports.ban = handler('Yasaklama başarısız', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const minutes = readMinutes(req.body?.minutes ?? 0);
    if (minutes === null) return fail(res, 400, 'Geçersiz süre');
    const reason = text(req.body?.reason, 500) || null;
    await user.update({ is_banned: true, banned_until: minutes ? new Date(Date.now() + minutes * 60000) : null, ban_reason: reason });
    await state.endSessions(user.id);
    await record(req, user, 'user_ban', { minutes, reason });
    res.json({ success: true, message: 'Kullanıcı yasaklandı ve oturumları kapatıldı' });
});

exports.unban = handler('Yasak kaldırılamadı', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    if (!user.is_banned) return fail(res, 400, 'Kullanıcı yasaklı değil');
    await user.update({ is_banned: false, banned_until: null, ban_reason: null, is_active: true });
    await record(req, user, 'user_unban');
    res.json({ success: true, message: 'Yasak kaldırıldı' });
});

// With "revoke" the old password stops working too, but only once the mail is out.
exports.sendPasswordReset = handler('Sıfırlama maili gönderilemedi', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    if (!mailer.isConfigured()) return fail(res, 503, 'E-posta servisi yapılandırılmamış (SMTP ayarları eksik)');
    const token = createTokenPair();
    await user.update({ password_reset_token: token.hash, password_reset_expires_at: new Date(Date.now() + PASSWORD_RESET_MINUTES * 60000), password_reset_used_at: null });
    const delivery = await mailer.sendPasswordResetEmail(user, token.token);
    if (!delivery?.sent) return fail(res, 502, 'E-posta gönderilemedi, SMTP sunucusu hata verdi');
    const revoke = req.body?.revoke === true;
    if (revoke) {
        await user.update({ password_hash: `!${crypto.randomBytes(32).toString('hex')}` });
        await state.endSessions(user.id);
    }
    await record(req, user, 'user_password_reset_mail', { revoke });
    res.json({ success: true, message: revoke ? 'Mail gönderildi, eski şifre geçersiz ve oturumlar kapalı' : 'Şifre sıfırlama maili gönderildi' });
});

exports.sendVerificationMail = handler('Doğrulama maili gönderilemedi', async (req, res) => {
    const user = await targetUser(req, res, { self: true });
    if (!user) return;
    if (user.email_verified_at) return fail(res, 400, 'E-posta adresi zaten doğrulanmış');
    if (!mailer.isConfigured()) return fail(res, 503, 'E-posta servisi yapılandırılmamış (SMTP ayarları eksik)');
    const token = createTokenPair();
    await user.update({ email_verification_token: token.hash, email_verification_expires_at: new Date(Date.now() + EMAIL_VERIFY_HOURS * 3600000) });
    const delivery = await mailer.sendVerificationEmail(user, token.token);
    if (!delivery?.sent) return fail(res, 502, 'E-posta gönderilemedi, SMTP sunucusu hata verdi');
    await record(req, user, 'user_verification_mail');
    res.json({ success: true, message: 'Doğrulama maili gönderildi' });
});

// channel: chat (direct message from AethroWire), notification or email
exports.contact = handler('Mesaj gönderilemedi', async (req, res) => {
    const user = await targetUser(req, res, { self: true });
    if (!user) return;
    const message = text(req.body?.message, 4000);
    const title = text(req.body?.title, 200) || 'AethroWire';
    const channel = String(req.body?.channel || 'chat');
    if (!message) return fail(res, 400, 'Mesaj boş olamaz');
    if (channel === 'chat') {
        await state.sendSystemMessage(user.id, message);
    } else if (channel === 'notification') {
        await notifyUser(user.id, title, message);
    } else if (channel === 'email') {
        const delivery = await mailer.sendAdminEmail(user, title, message);
        if (!delivery?.sent) return fail(res, 502, delivery?.reason === 'not_configured' ? 'E-posta servisi yapılandırılmamış' : 'E-posta gönderilemedi');
    } else {
        return fail(res, 400, 'Geçersiz gönderim türü');
    }
    await record(req, user, 'user_contact', { channel, title, message: message.slice(0, 200) });
    res.json({ success: true, message: { chat: 'Sistem mesajı gönderildi', notification: 'Bildirim gönderildi', email: 'E-posta gönderildi' }[channel] });
});

exports.updateProfile = handler('Profil güncellenemedi', async (req, res) => {
    const user = await targetUser(req, res, { self: true });
    if (!user) return;
    const body = req.body || {};
    const changes = {};
    if (body.username !== undefined) {
        const username = String(body.username).trim();
        if (!/^[a-zA-Z0-9]{3,50}$/.test(username)) return fail(res, 400, 'Kullanıcı adı 3-50 harf veya rakam olmalı');
        if (await User.findOne({ where: { username, id: { [Op.ne]: user.id } } })) return fail(res, 409, 'Bu kullanıcı adı kullanılıyor');
        if (username !== user.username) changes.username = username;
    }
    if (body.displayName !== undefined) changes.display_name = text(body.displayName, 100) || user.username;
    if (body.bio !== undefined) changes.bio = text(body.bio, 1000) || null;
    if (body.isVerified !== undefined) changes.is_verified = body.isVerified === true;
    if (body.emailVerified === true && !user.email_verified_at) changes.email_verified_at = new Date();
    if (body.removeAvatar === true) changes.avatar_url = null;
    if (body.removeBanner === true) changes.profile_banner_url = null;
    await user.update(changes);
    await record(req, user, 'user_profile_update', { fields: Object.keys(changes) });
    res.json({ success: true, message: 'Profil güncellendi' });
});

exports.updateEmail = handler('E-posta değiştirilemedi', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 100 || email === state.SYSTEM_EMAIL) return fail(res, 400, 'Geçerli bir e-posta girin');
    if (await User.findOne({ where: { email, id: { [Op.ne]: user.id } } })) return fail(res, 409, 'Bu e-posta başka bir hesapta kullanılıyor');
    const previous = user.email;
    await user.update({ email, email_changed_at: new Date(), password_reset_token: null, email_verification_token: null });
    await record(req, user, 'user_email_update', { previous, email });
    res.json({ success: true, message: 'E-posta değiştirildi' });
});

exports.updateRole = handler('Rol güncellenemedi', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const role = String(req.body?.role || '');
    if (!ROLES.includes(role)) return fail(res, 400, 'Geçersiz rol');
    if (['admin', 'superadmin'].includes(role) && rankOf(req.user) < 3) return fail(res, 403, 'Yönetici rolünü yalnızca süper yönetici verebilir');
    const previous = user.role;
    await user.update({ role, is_admin: role === 'admin' || role === 'superadmin' });
    await record(req, user, 'user_role_set', { previous, role });
    res.json({ success: true, message: 'Rol güncellendi' });
});

exports.disableTwoFactor = handler('İki adımlı doğrulama kapatılamadı', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    await user.update({ two_factor_enabled: false, two_factor_secret: null, two_factor_backup_codes: null, two_factor_confirmed_at: null });
    await record(req, user, 'user_2fa_disable');
    res.json({ success: true, message: 'İki adımlı doğrulama kapatıldı' });
});

exports.unlock = handler('Giriş kilidi kaldırılamadı', async (req, res) => {
    const user = await targetUser(req, res, { self: true });
    if (!user) return;
    await user.update({ failed_login_attempts: 0, locked_until: null, last_failed_login_at: null });
    await AuthAttempt.destroy({ where: { attempt_type: 'email', identifier: user.email } });
    await record(req, user, 'user_unlock');
    res.json({ success: true, message: 'Giriş kilidi ve hatalı denemeler sıfırlandı' });
});

exports.setActive = handler('Hesap durumu değiştirilemedi', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const active = req.body?.active === true;
    await user.update({ is_active: active });
    if (!active) await state.endSessions(user.id);
    await record(req, user, active ? 'user_enable' : 'user_disable');
    res.json({ success: true, message: active ? 'Hesap açıldı' : 'Hesap kapatıldı' });
});

exports.closeSessions = handler('Oturum kapatılamadı', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const sessionId = Number(req.params.sessionId) || null;
    if (sessionId && !(await UserSession.findOne({ where: { id: sessionId, user_id: user.id } }))) return fail(res, 404, 'Oturum bulunamadı');
    await state.endSessions(user.id, sessionId ? { id: sessionId } : {});
    await record(req, user, 'user_sessions_clear', { sessionId });
    res.json({ success: true, message: sessionId ? 'Oturum kapatıldı' : 'Tüm oturumlar kapatıldı' });
});

exports.warn = handler('Uyarı gönderilemedi', async (req, res) => {
    const user = await targetUser(req, res);
    if (!user) return;
    const title = text(req.body?.title, 120);
    const message = text(req.body?.message, 2000);
    if (!title || !message) return fail(res, 400, 'Başlık ve açıklama gerekli');
    const severity = ['info', 'warning', 'critical'].includes(req.body?.severity) ? req.body.severity : 'warning';
    await UserWarning.create({ user_id: user.id, title, message, severity, created_by: req.userId });
    await record(req, user, 'user_warning_create', { title, severity });
    res.status(201).json({ success: true, message: 'Uyarı gönderildi' });
});

exports.addNote = handler('Not eklenemedi', async (req, res) => {
    const user = await targetUser(req, res, { self: true });
    if (!user) return;
    const body = text(req.body?.body, 2000);
    if (!body) return fail(res, 400, 'Not boş olamaz');
    await AdminNote.create({ user_id: user.id, author_id: req.userId, body });
    res.status(201).json({ success: true, message: 'Not eklendi' });
});

exports.deleteNote = handler('Not silinemedi', async (req, res) => {
    const removed = await AdminNote.destroy({ where: { id: req.params.noteId, user_id: req.params.userId } });
    if (!removed) return fail(res, 404, 'Not bulunamadı');
    res.json({ success: true, message: 'Not silindi' });
});

// ---- Sessions and IP bans -------------------------------------------------------------

exports.listSessions = handler('Oturumlar alınamadı', async (req, res) => {
    const { page, limit, offset } = paging(req.query, 30);
    const search = String(req.query.search || '').trim().replace(/^@/, '').slice(0, 100);
    const and = [];
    if (req.query.active === 'true') and.push({ is_active: true, expires_at: { [Op.gt]: new Date() } });
    if (search) {
        const users = await User.findAll({ where: { [Op.or]: [{ username: { [Op.like]: likeText(search) } }, { email: { [Op.like]: likeText(search) } }] }, attributes: ['id'], limit: 500, raw: true });
        and.push({ [Op.or]: [{ ip_address: { [Op.like]: likeText(search) } }, { device_name: { [Op.like]: likeText(search) } }, { user_id: users.map((user) => user.id) }] });
    }
    const { count, rows } = await UserSession.findAndCountAll({ where: { [Op.and]: and }, include: [{ model: User, attributes: MINI }], order: [['last_activity', 'DESC'], ['id', 'DESC']], limit, offset });
    res.json({ success: true, total: count, page, pages: Math.max(1, Math.ceil(count / limit)), data: rows.map((session) => ({ ...publicSession(session), user: miniUser(session.User) })) });
});

exports.listIpBans = handler('IP yasakları alınamadı', async (req, res) => {
    const rows = await BannedIp.findAll({ order: [['created_at', 'DESC']], limit: 500 });
    const people = await usersById(rows.map((row) => row.created_by));
    res.json({ success: true, data: rows.map((row) => ({ id: row.id, ip: row.ip_address, reason: row.reason || '', expiresAt: row.expires_at, isActive: !row.expires_at || new Date(row.expires_at) > new Date(), author: people.get(Number(row.created_by)) || null, createdAt: created(row) })) });
});

exports.addIpBan = handler('IP yasaklanamadı', async (req, res) => {
    const ip = state.normalizeIp(String(req.body?.ip || '').trim());
    if (!net.isIP(ip)) return fail(res, 400, 'Geçerli bir IP adresi girin');
    const own = new Set([state.normalizeIp(req.ip), '127.0.0.1', '::1']);
    // Behind a misconfigured proxy everyone shares one address; this also prevents that lockout.
    if (own.has(ip)) return fail(res, 400, 'Kendi bağlandığınız IP adresini yasaklayamazsınız');
    if ((await protectedIps(req, [ip])).has(ip)) return fail(res, 403, 'Bu IP adresini sizinle aynı veya daha yüksek yetkideki bir hesap kullanıyor, yasaklayamazsınız');
    const minutes = readMinutes(req.body?.minutes ?? 0);
    if (minutes === null) return fail(res, 400, 'Geçersiz süre');
    const values = { reason: text(req.body?.reason, 255) || null, expires_at: minutes ? new Date(Date.now() + minutes * 60000) : null, created_by: req.userId };
    const [row, isNew] = await BannedIp.findOrCreate({ where: { ip_address: ip }, defaults: values });
    if (!isNew) await row.update(values);
    state.refreshIpBans();
    const sessions = await UserSession.findAll({ where: { is_active: true, ip_address: bothForms(ip) }, attributes: ['id', 'user_id'] });
    for (const session of sessions) await state.endSessions(session.user_id, { id: session.id });
    await logAuditFromRequest(req, 'admin.ip_ban', { targetType: 'ip', metadata: { ip, minutes, reason: values.reason, closedSessions: sessions.length } });
    res.status(201).json({ success: true, message: `IP yasaklandı, ${sessions.length} oturum kapatıldı` });
});

exports.removeIpBan = handler('IP yasağı kaldırılamadı', async (req, res) => {
    const row = await BannedIp.findByPk(req.params.banId);
    if (!row) return fail(res, 404, 'Kayıt bulunamadı');
    await row.destroy();
    state.refreshIpBans();
    await logAuditFromRequest(req, 'admin.ip_unban', { targetType: 'ip', metadata: { ip: row.ip_address } });
    res.json({ success: true, message: 'IP yasağı kaldırıldı' });
});

// ---- Community servers and groups ---------------------------------------------------------

exports.listServers = handler('Sunucular alınamadı', async (req, res) => {
    const { page, limit, offset } = paging(req.query);
    const search = String(req.query.search || '').trim().slice(0, 100);
    const where = search ? { name: { [Op.like]: likeText(search) } } : {};
    const { count, rows } = await CommunityServer.findAndCountAll({ where, order: [['created_at', 'DESC'], ['id', 'DESC']], limit, offset });
    const ids = rows.map((server) => server.id);
    const channels = ids.length ? await ServerChannel.findAll({ where: { server_id: ids }, attributes: ['id', 'server_id'], raw: true }) : [];
    const [members, messages, people] = await Promise.all([
        countBy(ServerMember, 'server_id', ids),
        countBy(ServerMessage, 'channel_id', channels.map((channel) => channel.id)),
        usersById(rows.map((server) => server.owner_id))
    ]);
    res.json({
        success: true,
        total: count,
        page,
        pages: Math.max(1, Math.ceil(count / limit)),
        data: rows.map((server) => {
            const own = channels.filter((channel) => Number(channel.server_id) === Number(server.id));
            return { id: server.id, name: server.name, iconUrl: server.icon_url || '', owner: people.get(Number(server.owner_id)) || null, verified: !!rules.ownSettings(server, rules.SERVER_SECTIONS).verified, frozen: !!rules.ownSettings(server, rules.SERVER_SECTIONS).frozen, members: members.get(Number(server.id)) || 0, channels: own.length, messages: own.reduce((sum, channel) => sum + (messages.get(Number(channel.id)) || 0), 0), createdAt: created(server) };
        })
    });
});

exports.deleteServer = handler('Sunucu silinemedi', async (req, res) => {
    const server = await CommunityServer.findByPk(req.params.serverId);
    if (!server) return fail(res, 404, 'Sunucu bulunamadı');
    await require('./serverController').destroyServer(server.id);
    await logAuditFromRequest(req, 'admin.server_delete', { targetType: 'server', targetId: server.id, metadata: { name: server.name, ownerId: server.owner_id } });
    res.json({ success: true, message: 'Sunucu silindi' });
});

// ---- Audit log ------------------------------------------------------------------------------

exports.listAudit = handler('Denetim kaydı alınamadı', async (req, res) => {
    const { page, limit, offset } = paging(req.query, 40);
    const and = [];
    if (req.query.scope !== 'all') and.push({ action: { [Op.like]: 'admin.%' } });
    const search = String(req.query.search || '').trim().replace(/^@/, '').slice(0, 100);
    if (search) {
        const users = await User.findAll({ where: { username: { [Op.like]: likeText(search) } }, attributes: ['id'], limit: 500, raw: true });
        const ids = users.map((user) => user.id);
        and.push({ [Op.or]: [{ action: { [Op.like]: likeText(search) } }, { ip_address: { [Op.like]: likeText(search) } }, { user_id: ids }, { target_type: 'user', target_id: ids }] });
    }
    const { count, rows } = await AuditLog.findAndCountAll({ where: { [Op.and]: and }, order: [['created_at', 'DESC'], ['id', 'DESC']], limit, offset });
    res.json({ success: true, total: count, page, pages: Math.max(1, Math.ceil(count / limit)), data: await publicAudit(rows) });
});

// ---- System health ----------------------------------------------------------------------------

exports.system = handler('Sistem durumu alınamadı', async (req, res) => {
    const started = process.hrtime.bigint();
    await sequelize.query('SELECT 1');
    const latency = Number(process.hrtime.bigint() - started) / 1e6;
    const version = await sequelize.databaseVersion().catch(() => null);
    let sockets = 0;
    try { sockets = require('../socket').getIO().sockets.sockets.size; } catch (_error) { /* not started */ }
    let disk = null;
    try {
        const info = await fs.promises.statfs(path.join(__dirname, '../../'));
        disk = { total: info.blocks * info.bsize, free: info.bavail * info.bsize };
    } catch (_error) { /* unsupported file system */ }
    res.json({
        success: true,
        data: {
            uptime: Math.round(process.uptime()),
            node: process.version,
            platform: `${os.type()} ${os.release()}`,
            memory: { used: process.memoryUsage().rss, total: os.totalmem(), free: os.freemem() },
            cpu: { cores: os.cpus().length, load: os.loadavg()[0] },
            disk,
            database: { latency: Math.round(latency * 10) / 10, version },
            sockets,
            online: onlineIds().length,
            mail: mailer.isConfigured(),
            yourIp: state.normalizeIp(req.ip)
        }
    });
});

exports.testMail = handler('Test maili gönderilemedi', async (req, res) => {
    const delivery = await mailer.sendAdminEmail(req.user, 'AethroWire test maili', 'Bu mail admin panelinden gönderildi. Ulaştıysa e-posta ayarların çalışıyor.');
    if (!delivery?.sent) return fail(res, 502, delivery?.reason === 'not_configured' ? 'SMTP ayarları eksik (SMTP_USER / SMTP_PASS)' : `Gönderilemedi: ${delivery?.error || 'bilinmeyen hata'}`);
    res.json({ success: true, message: `Test maili ${req.user.email} adresine gönderildi` });
});
