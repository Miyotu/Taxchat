const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { User, UserSettings, UserSession, BlockedUser, Contact, FriendRequest, Conversation, ConversationMember, UserIpRule, AuditLog, ContactTag, ContactTagMap, UserReport, UserWarning, Notification, UserAchievement, EmailChangeRequest } = require('../models');
const { validatePasswordStrength } = require('../utils/password');
const { generateTwoFactorSecret, verifyTotp, generateBackupCodes, hashBackupCodes, verifyBackupCode } = require('../utils/twoFactor');
const { getIO } = require('../socket');
const { sanitizeText } = require('../utils/sanitize');
const { escapeLike } = require('../utils/db');
const { logAuditFromRequest } = require('../utils/audit');
const { getUserAchievementSnapshot } = require('../utils/achievements');
const { scanFile } = require('../utils/virusScan');
const { buildSessionExpiry, isValidSessionMinutes } = require('../utils/sessionLifetime');
const { sendEmailChangeCodeEmail } = require('../utils/mailer');
const { isDisposableEmail } = require('../utils/registrationPolicy');
const path = require('path');
const fs = require('fs');

const PROFILE_DESIGNS = new Set(['aurora', 'ember', 'ocean', 'graphite']);
const EMAIL_CHANGE_CODE_MINUTES = Math.max(5, parseInt(process.env.EMAIL_CHANGE_CODE_MINUTES || '10', 10));
const EMAIL_CHANGE_REQUEST_MINUTES = Math.max(15, parseInt(process.env.EMAIL_CHANGE_REQUEST_MINUTES || '30', 10));
const EMAIL_CHANGE_MAX_ATTEMPTS = Math.max(3, parseInt(process.env.EMAIL_CHANGE_MAX_ATTEMPTS || '8', 10));
const EMAIL_CHANGE_RESEND_SECONDS = Math.max(30, parseInt(process.env.EMAIL_CHANGE_RESEND_SECONDS || '60', 10));
const EMAIL_CHANGE_SECRET = process.env.EMAIL_CHANGE_SECRET || process.env.JWT_SECRET || 'email-change-secret';

const normalizeEmailAddress = (value) => String(value || '').trim().toLowerCase();
const createEmailChangeCode = () => crypto.randomInt(0, 1000000).toString().padStart(6, '0');
const hashEmailChangeCode = (requestId, purpose, code) => crypto
    .createHmac('sha256', EMAIL_CHANGE_SECRET)
    .update(`${requestId}:${purpose}:${String(code || '').trim()}`)
    .digest('hex');
const safeHashEqual = (left, right) => {
    const leftBuffer = Buffer.from(String(left || ''), 'hex');
    const rightBuffer = Buffer.from(String(right || ''), 'hex');
    return leftBuffer.length > 0
        && leftBuffer.length === rightBuffer.length
        && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};
const getEmailChangeAvailableAt = (changedAt) => {
    if (!changedAt) return null;
    const availableAt = new Date(changedAt);
    availableAt.setUTCFullYear(availableAt.getUTCFullYear() + 1);
    return availableAt;
};
const getEmailChangeLock = (user) => {
    const availableAt = getEmailChangeAvailableAt(user?.email_changed_at);
    return {
        locked: !!availableAt && availableAt.getTime() > Date.now(),
        availableAt
    };
};
const maskEmail = (email) => {
    const [local = '', domain = ''] = normalizeEmailAddress(email).split('@');
    const visible = local.slice(0, Math.min(2, local.length));
    return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`;
};
const findActiveEmailChangeRequest = (userId, requestId) => EmailChangeRequest.findOne({
    where: {
        id: requestId,
        user_id: userId,
        completed_at: null,
        expires_at: { [Op.gt]: new Date() }
    }
});

// DB'deki "online" durumu bayat olabilir (ör. ungraceful disconnect veya sunucu
// yeniden başlatması). Gerçekten bağlı değilse "online" -> "offline" olarak düzeltir.
function resolveEffectiveStatus(rawStatus, userId) {
    if (rawStatus !== 'online') return rawStatus;
    try {
        const { isUserOnline } = require('../socket/statusHandler');
        return isUserOnline(userId) ? 'online' : 'offline';
    } catch (_) {
        return rawStatus;
    }
}
const PROFILE_LINK_KEYS = ['website', 'github', 'social'];
const MAX_PROFILE_LINKS = 8;
const PROFILE_LINK_PLATFORMS = new Set([
    'website', 'github', 'discord', 'x', 'instagram', 'youtube', 'tiktok',
    'twitch', 'linkedin', 'steam', 'facebook', 'reddit', 'spotify', 'social'
]);
const PROFILE_LINK_LABELS = {
    website: 'Web Sitesi',
    github: 'GitHub',
    discord: 'Discord',
    x: 'X',
    instagram: 'Instagram',
    youtube: 'YouTube',
    tiktok: 'TikTok',
    twitch: 'Twitch',
    linkedin: 'LinkedIn',
    steam: 'Steam',
    facebook: 'Facebook',
    reddit: 'Reddit',
    spotify: 'Spotify',
    social: 'Sosyal'
};

const normalizeProfileDesign = (value, fallback = 'aurora') => {
    const normalized = String(value || '').trim().toLowerCase();
    return PROFILE_DESIGNS.has(normalized) ? normalized : fallback;
};

const normalizeUrlValue = (value) => {
    const rawValue = String(value || '').trim();
    if (!rawValue) return null;

    try {
        const withProtocol = /^[a-z]+:\/\//i.test(rawValue) ? rawValue : `https://${rawValue}`;
        const parsed = new URL(withProtocol);
        if (!['http:', 'https:'].includes(parsed.protocol)) return null;
        return parsed.toString();
    } catch (error) {
        return null;
    }
};

const detectProfileLinkPlatform = (url, requestedPlatform = '') => {
    const requested = String(requestedPlatform || '').trim().toLowerCase();

    let hostname = '';
    try {
        hostname = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    } catch (_) {
        return PROFILE_LINK_PLATFORMS.has(requested) ? requested : 'website';
    }

    if (hostname === 'github.com' || hostname.endsWith('.github.com')) return 'github';
    if (hostname === 'discord.gg' || hostname === 'discord.com' || hostname.endsWith('.discord.com')) return 'discord';
    if (hostname === 'x.com' || hostname === 'twitter.com' || hostname.endsWith('.twitter.com')) return 'x';
    if (hostname === 'instagram.com' || hostname.endsWith('.instagram.com')) return 'instagram';
    if (hostname === 'youtube.com' || hostname === 'youtu.be' || hostname.endsWith('.youtube.com')) return 'youtube';
    if (hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com')) return 'tiktok';
    if (hostname === 'twitch.tv' || hostname.endsWith('.twitch.tv')) return 'twitch';
    if (hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com')) return 'linkedin';
    if (hostname === 'steamcommunity.com' || hostname === 'steampowered.com' || hostname.endsWith('.steampowered.com')) return 'steam';
    if (hostname === 'facebook.com' || hostname.endsWith('.facebook.com')) return 'facebook';
    if (hostname === 'reddit.com' || hostname.endsWith('.reddit.com')) return 'reddit';
    if (hostname === 'spotify.com' || hostname.endsWith('.spotify.com')) return 'spotify';
    return PROFILE_LINK_PLATFORMS.has(requested) ? requested : 'website';
};

const parseProfileLinkSource = (value) => {
    let parsedValue = value;
    if (typeof parsedValue === 'string') {
        try {
            parsedValue = JSON.parse(parsedValue);
        } catch (_) {
            return { source: {}, entries: [], malformed: true };
        }
    }

    if (Array.isArray(parsedValue)) {
        return { source: {}, entries: parsedValue, malformed: false };
    }

    const source = parsedValue && typeof parsedValue === 'object' ? parsedValue : {};
    if (Array.isArray(source.entries)) {
        return { source, entries: source.entries, malformed: false };
    }

    const entries = PROFILE_LINK_KEYS
        .filter((key) => source[key])
        .map((key) => ({ key, platform: key, label: PROFILE_LINK_LABELS[key], url: source[key] }));
    return { source, entries, malformed: false };
};

const validateProfileLinksInput = (value) => {
    const parsed = parseProfileLinkSource(value);
    if (parsed.malformed) return 'Profil bağlantıları geçerli JSON olmalıdır';
    if (parsed.entries.length > MAX_PROFILE_LINKS) return `En fazla ${MAX_PROFILE_LINKS} profil bağlantısı eklenebilir`;

    for (const entry of parsed.entries) {
        const rawUrl = typeof entry === 'string' ? entry : entry?.url ?? entry?.value;
        if (!String(rawUrl || '').trim() || !normalizeUrlValue(rawUrl)) {
            return 'Tüm profil bağlantıları geçerli bir internet adresi olmalıdır';
        }
        if (entry && typeof entry === 'object' && String(entry.label || '').trim().length > 40) {
            return 'Bağlantı adı en fazla 40 karakter olabilir';
        }
    }

    if (!parsed.entries.length) {
        const invalidLegacyKey = PROFILE_LINK_KEYS.find((key) => {
            const rawValue = String(parsed.source[key] || '').trim();
            return rawValue && !normalizeUrlValue(rawValue);
        });
        if (invalidLegacyKey) return 'Tüm profil bağlantıları geçerli bir internet adresi olmalıdır';
    }
    return null;
};

const normalizeProfileLinks = (value) => {
    const { entries: rawEntries } = parseProfileLinkSource(value);
    const seenUrls = new Set();
    const usedIds = new Set();
    const entries = [];

    rawEntries.slice(0, MAX_PROFILE_LINKS).forEach((rawEntry, index) => {
        const entry = typeof rawEntry === 'string' ? { url: rawEntry } : (rawEntry || {});
        const url = normalizeUrlValue(entry.url ?? entry.value);
        if (!url || seenUrls.has(url)) return;
        seenUrls.add(url);

        const platform = detectProfileLinkPlatform(url, entry.platform || entry.key || entry.type);
        const fallbackId = `${platform}-${index + 1}`;
        let id = String(entry.id || fallbackId).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || fallbackId;
        let suffix = 2;
        while (usedIds.has(id)) id = `${fallbackId}-${suffix++}`;
        usedIds.add(id);

        const label = String(sanitizeText(entry.label || PROFILE_LINK_LABELS[platform] || 'Bağlantı'))
            .trim()
            .slice(0, 40) || PROFILE_LINK_LABELS[platform] || 'Bağlantı';
        entries.push({ id, platform, key: platform, label, url });
    });

    const result = { entries };
    entries.forEach((entry) => {
        const legacyKey = entry.platform === 'github'
            ? 'github'
            : entry.platform === 'website'
                ? 'website'
                : 'social';
        if (!result[legacyKey]) result[legacyKey] = entry.url;
    });
    return result;
};

const normalizeFeaturedAchievementIds = (value) => {
    if (!Array.isArray(value)) return [];
    return Array.from(
        new Set(
            value
                .map((item) => Number(item))
                .filter((item) => Number.isInteger(item) && item > 0)
        )
    ).slice(0, 3);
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

const serializeProfileLinkEntries = (links) => {
    const normalizedLinks = normalizeProfileLinks(links);
    return normalizedLinks.entries.map((entry) => ({ ...entry }));
};

// Friends either side of the contact row count, like isFriend below.
const friendIdsOf = async (userId) => {
    const rows = await Contact.findAll({
        where: { [Op.or]: [{ user_id: userId }, { contact_id: userId }] },
        attributes: ['user_id', 'contact_id'],
        raw: true
    });
    const ids = new Set();
    rows.forEach((row) => ids.add(Number(row.user_id) === Number(userId) ? Number(row.contact_id) : Number(row.user_id)));
    ids.delete(Number(userId));
    return ids;
};

// What the viewer and the profile owner share: friends and community servers.
const buildMutuals = async (viewerId, targetId) => {
    const empty = { mutualFriends: { count: 0, users: [] }, mutualServers: { count: 0, servers: [] } };
    if (!viewerId || !targetId || Number(viewerId) === Number(targetId)) return empty;
    try {
        const { ServerMember, CommunityServer } = require('../models');
        const [mine, theirs, myServers, theirServers] = await Promise.all([
            friendIdsOf(viewerId),
            friendIdsOf(targetId),
            ServerMember ? ServerMember.findAll({ where: { user_id: viewerId }, attributes: ['server_id'], raw: true }) : [],
            ServerMember ? ServerMember.findAll({ where: { user_id: targetId }, attributes: ['server_id'], raw: true }) : []
        ]);
        const mutualFriendIds = [...mine].filter((id) => theirs.has(id));
        const myServerIds = new Set(myServers.map((row) => Number(row.server_id)));
        const mutualServerIds = [...new Set(theirServers.map((row) => Number(row.server_id)))].filter((id) => myServerIds.has(id));
        const [friends, servers] = await Promise.all([
            mutualFriendIds.length
                ? User.findAll({ where: { id: mutualFriendIds.slice(0, 50) }, attributes: ['id', 'username', 'display_name', 'avatar_url', 'status'] })
                : [],
            mutualServerIds.length && CommunityServer
                ? CommunityServer.findAll({ where: { id: mutualServerIds.slice(0, 50) } })
                : []
        ]);
        return {
            mutualFriends: {
                count: mutualFriendIds.length,
                users: friends.map((friend) => ({
                    id: friend.id,
                    username: friend.username,
                    displayName: friend.display_name || friend.username,
                    avatarUrl: friend.avatar_url || null,
                    status: friend.status || 'offline'
                }))
            },
            mutualServers: {
                count: mutualServerIds.length,
                servers: servers.map((server) => ({
                    id: server.id,
                    name: server.name,
                    iconUrl: server.icon_url || null
                }))
            }
        };
    } catch (error) {
        console.error('Mutuals error:', error.message);
        return empty;
    }
};

const buildUserProfilePayload = async (viewerId, user, { includeEmail = false } = {}) => {
    const targetUserId = Number(user?.id);
    const viewerUserId = Number(viewerId);
    const isSelf = viewerUserId > 0 && targetUserId === viewerUserId;

    const [mutuals, badges, achievementSnapshot, isBlockedRow, friendshipRow] = await Promise.all([
        buildMutuals(viewerUserId, targetUserId),
        require('../utils/badges').getUserBadges(targetUserId).catch(() => []),
        getUserAchievementSnapshot(targetUserId, {
            featuredIds: normalizeFeaturedAchievementIds(user.featured_achievements)
        }),
        viewerUserId > 0 && !isSelf
            ? BlockedUser.findOne({
                where: {
                    [Op.or]: [
                        { user_id: viewerUserId, blocked_user_id: targetUserId },
                        { user_id: targetUserId, blocked_user_id: viewerUserId }
                    ]
                }
            })
            : null,
        viewerUserId > 0 && !isSelf
            ? Contact.findOne({
                where: {
                    [Op.or]: [
                        { user_id: viewerUserId, contact_id: targetUserId },
                        { user_id: targetUserId, contact_id: viewerUserId }
                    ]
                }
            })
            : null
    ]);

    const normalizedLinks = normalizeProfileLinks(user.profile_links);

    const emailChangeLock = getEmailChangeLock(user);

    return {
        ...user.toPublicJSON(),
        email: includeEmail ? user.email : undefined,
        birthDate: includeEmail ? user.date_of_birth : undefined,
        twoFactorEnabled: includeEmail ? !!user.two_factor_enabled : undefined,
        emailChangedAt: includeEmail ? user.email_changed_at : undefined,
        emailChangeLocked: includeEmail ? emailChangeLock.locked : undefined,
        emailChangeAvailableAt: includeEmail && emailChangeLock.availableAt ? emailChangeLock.availableAt.toISOString() : undefined,
        profileDesign: normalizeProfileDesign(user.profile_design),
        profileLinks: normalizedLinks,
        links: serializeProfileLinkEntries(normalizedLinks),
        joinDate: user.createdAt || user.created_at || null,
        badges,
        achievements: {
            featured: achievementSnapshot.featured,
            earned: achievementSnapshot.earned,
            all: achievementSnapshot.all,
            earnedCount: achievementSnapshot.earned.length
        },
        stats: {
            messagesSent: achievementSnapshot.metrics.messages_sent || 0,
            groupsCreated: achievementSnapshot.metrics.groups_created || 0,
            voiceMinutes: achievementSnapshot.metrics.voice_minutes || 0,
            appMinutes: achievementSnapshot.metrics.app_minutes || 0
        },
        mutualFriends: mutuals.mutualFriends,
        mutualServers: mutuals.mutualServers,
        isBlocked: !!isBlockedRow,
        isFriend: !!friendshipRow,
        isSelf
    };
};

// Get current user profile
exports.getProfile = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        res.json({
            success: true,
            data: await buildUserProfilePayload(req.userId, user, { includeEmail: true })
        });
    } catch (error) {
        console.error('Get profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Profil yüklenirken hata oluştu'
        });
    }
};

// Update profile
exports.updateProfile = async (req, res) => {
    try {
        const { displayName, bio, customStatus, profileDesign, profileLinks } = req.body;

        const user = await User.findByPk(req.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const normalizedLinks = profileLinks !== undefined
            ? normalizeProfileLinks(profileLinks)
            : normalizeProfileLinks(user.profile_links);
        if (profileLinks !== undefined) {
            const profileLinksError = validateProfileLinksInput(profileLinks);
            if (profileLinksError) {
                return res.status(400).json({
                    success: false,
                    message: profileLinksError
                });
            }
        }

        await user.update({
            display_name: displayName !== undefined ? sanitizeText(displayName) : user.display_name,
            bio: bio !== undefined ? sanitizeText(bio) : user.bio,
            custom_status: customStatus !== undefined ? sanitizeText(customStatus) : user.custom_status,
            profile_design: profileDesign !== undefined
                ? normalizeProfileDesign(profileDesign, user.profile_design || 'aurora')
                : user.profile_design,
            profile_links: normalizedLinks
        });
        await user.reload();

        await logAuditFromRequest(req, 'user.profile_update', {
            targetType: 'user',
            targetId: user.id
        });

        res.json({
            success: true,
            message: 'Profil güncellendi',
            data: await buildUserProfilePayload(req.userId, user, { includeEmail: true })
        });
    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Profil güncellenirken hata oluştu'
        });
    }
};

// Email change status and verification flow
exports.getEmailChangeStatus = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);
        if (!user) return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        const lock = getEmailChangeLock(user);
        return res.json({
            success: true,
            data: {
                email: user.email,
                maskedEmail: maskEmail(user.email),
                twoFactorEnabled: !!user.two_factor_enabled,
                locked: lock.locked,
                availableAt: lock.availableAt ? lock.availableAt.toISOString() : null
            }
        });
    } catch (error) {
        console.error('Get email change status error:', error);
        return res.status(500).json({ success: false, message: 'E-posta değişikliği durumu yüklenemedi' });
    }
};

exports.startEmailChange = async (req, res) => {
    try {
        if (req.body.accepted !== true) {
            return res.status(400).json({ success: false, message: 'Bir yıllık değişiklik sınırını kabul etmelisiniz' });
        }
        const user = await User.findByPk(req.userId);
        const lock = getEmailChangeLock(user);
        if (lock.locked) {
            return res.status(423).json({
                success: false,
                code: 'EMAIL_CHANGE_LOCKED',
                message: 'E-posta adresinizi yılda yalnızca bir kez değiştirebilirsiniz',
                data: { availableAt: lock.availableAt.toISOString() }
            });
        }

        const existingRequest = await EmailChangeRequest.findOne({
            where: {
                user_id: user.id,
                completed_at: null,
                expires_at: { [Op.gt]: new Date() }
            },
            order: [['created_at', 'DESC']]
        });
        const existingCreatedAt = existingRequest?.created_at || existingRequest?.createdAt;
        if (existingCreatedAt) {
            const retryAfterSeconds = Math.ceil(
                (new Date(existingCreatedAt).getTime() + EMAIL_CHANGE_RESEND_SECONDS * 1000 - Date.now()) / 1000
            );
            if (retryAfterSeconds > 0) {
                res.set('Retry-After', String(retryAfterSeconds));
                return res.status(429).json({
                    success: false,
                    code: 'EMAIL_CHANGE_RATE_LIMITED',
                    retryAfterSeconds,
                    message: `Yeni bir kod istemeden önce ${retryAfterSeconds} saniye bekleyin`
                });
            }
        }

        await EmailChangeRequest.destroy({ where: { user_id: user.id, completed_at: null } });
        const request = await EmailChangeRequest.create({
            user_id: user.id,
            expires_at: new Date(Date.now() + EMAIL_CHANGE_REQUEST_MINUTES * 60 * 1000)
        });
        const code = createEmailChangeCode();
        await request.update({
            current_code_hash: hashEmailChangeCode(request.id, 'current', code),
            current_code_expires_at: new Date(Date.now() + EMAIL_CHANGE_CODE_MINUTES * 60 * 1000)
        });
        const delivery = await sendEmailChangeCodeEmail(user.email, code, 'current');

        await logAuditFromRequest(req, 'user.email_change_started', {
            targetType: 'user',
            targetId: user.id,
            metadata: { currentEmailDelivered: !!delivery?.sent }
        });

        return res.json({
            success: true,
            message: delivery?.sent
                ? 'Onay kodu mevcut e-posta adresinize gönderildi'
                : 'Mevcut e-posta adresine kod gönderilemedi. Erişimim yok seçeneğiyle devam edebilirsiniz.',
            data: {
                requestId: request.id,
                maskedEmail: maskEmail(user.email),
                currentEmailDelivered: !!delivery?.sent,
                twoFactorEnabled: !!user.two_factor_enabled
            }
        });
    } catch (error) {
        console.error('Start email change error:', error);
        return res.status(500).json({ success: false, message: 'E-posta değişikliği başlatılamadı' });
    }
};

exports.verifyCurrentEmailChangeCode = async (req, res) => {
    try {
        const request = await findActiveEmailChangeRequest(req.userId, req.body.requestId);
        if (!request) return res.status(400).json({ success: false, message: 'E-posta değişikliği isteği geçersiz veya süresi dolmuş' });
        if (request.attempt_count >= EMAIL_CHANGE_MAX_ATTEMPTS) {
            return res.status(429).json({ success: false, message: 'Çok fazla hatalı kod girdiniz. İşlemi yeniden başlatın.' });
        }
        const valid = request.current_code_expires_at > new Date()
            && safeHashEqual(request.current_code_hash, hashEmailChangeCode(request.id, 'current', req.body.code));
        if (!valid) {
            await request.increment('attempt_count');
            return res.status(400).json({ success: false, message: 'Kod hatalı veya süresi dolmuş' });
        }
        await request.update({ current_verified_at: new Date(), attempt_count: 0 });
        return res.json({ success: true, message: 'Mevcut e-posta adresi doğrulandı' });
    } catch (error) {
        console.error('Verify current email code error:', error);
        return res.status(500).json({ success: false, message: 'Kod doğrulanamadı' });
    }
};

exports.recoverEmailChangeAccess = async (req, res) => {
    try {
        const request = await findActiveEmailChangeRequest(req.userId, req.body.requestId);
        if (!request) return res.status(400).json({ success: false, message: 'E-posta değişikliği isteği geçersiz veya süresi dolmuş' });
        const user = await User.findByPk(req.userId);
        if (!await bcrypt.compare(String(req.body.password || ''), user.password_hash)) {
            return res.status(400).json({ success: false, message: 'Hesap şifresi hatalı' });
        }

        if (user.two_factor_enabled) {
            const twoFactorCode = String(req.body.twoFactorCode || '').trim();
            let valid = verifyTotp(user.two_factor_secret, twoFactorCode);
            if (!valid && user.two_factor_backup_codes) {
                const backupCheck = await verifyBackupCode(twoFactorCode, user.two_factor_backup_codes);
                valid = backupCheck.valid;
                if (valid) await user.update({ two_factor_backup_codes: JSON.stringify(backupCheck.remaining) });
            }
            if (!valid) {
                return res.status(400).json({ success: false, code: 'TWO_FACTOR_REQUIRED', message: 'İki aşamalı doğrulama kodu hatalı' });
            }
        }

        await request.update({ recovery_verified_at: new Date(), attempt_count: 0 });
        await logAuditFromRequest(req, 'user.email_change_recovery_verified', {
            targetType: 'user',
            targetId: user.id
        });
        return res.json({ success: true, message: 'Hesap sahipliği doğrulandı' });
    } catch (error) {
        console.error('Email change recovery error:', error);
        return res.status(500).json({ success: false, message: 'Hesap sahipliği doğrulanamadı' });
    }
};

exports.sendNewEmailChangeCode = async (req, res) => {
    try {
        const request = await findActiveEmailChangeRequest(req.userId, req.body.requestId);
        if (!request || (!request.current_verified_at && !request.recovery_verified_at)) {
            return res.status(403).json({ success: false, message: 'Önce hesap sahipliğinizi doğrulamalısınız' });
        }
        const user = await User.findByPk(req.userId);
        const lock = getEmailChangeLock(user);
        if (lock.locked) return res.status(423).json({ success: false, code: 'EMAIL_CHANGE_LOCKED', message: 'E-posta değiştirme süreniz henüz dolmadı' });

        const newEmail = normalizeEmailAddress(req.body.newEmail);
        if (newEmail === normalizeEmailAddress(user.email)) {
            return res.status(400).json({ success: false, message: 'Yeni e-posta adresi mevcut adresinizden farklı olmalıdır' });
        }
        if (isDisposableEmail(newEmail)) {
            return res.status(400).json({ success: false, code: 'DISPOSABLE_EMAIL', message: 'Geçici e-posta adresleri kullanılamaz' });
        }
        const existing = await User.findOne({ where: { email: newEmail }, attributes: ['id'] });
        if (existing) return res.status(409).json({ success: false, code: 'EMAIL_IN_USE', message: 'Bu e-posta adresi zaten kullanılıyor' });

        if (request.new_email && normalizeEmailAddress(request.new_email) !== newEmail) {
            return res.status(400).json({
                success: false,
                message: 'Bu işlem başka bir e-posta adresi için başlatıldı. Farklı adres kullanmak için işlemi yeniden başlatın.'
            });
        }
        if (request.new_code_expires_at) {
            const issuedAt = new Date(request.new_code_expires_at).getTime() - EMAIL_CHANGE_CODE_MINUTES * 60 * 1000;
            const retryAfterSeconds = Math.ceil((issuedAt + EMAIL_CHANGE_RESEND_SECONDS * 1000 - Date.now()) / 1000);
            if (retryAfterSeconds > 0) {
                res.set('Retry-After', String(retryAfterSeconds));
                return res.status(429).json({
                    success: false,
                    code: 'EMAIL_CHANGE_RATE_LIMITED',
                    retryAfterSeconds,
                    message: `Yeni bir kod istemeden önce ${retryAfterSeconds} saniye bekleyin`
                });
            }
        }

        const code = createEmailChangeCode();
        await request.update({
            new_email: newEmail,
            new_code_hash: hashEmailChangeCode(request.id, 'new', code),
            new_code_expires_at: new Date(Date.now() + EMAIL_CHANGE_CODE_MINUTES * 60 * 1000),
            attempt_count: 0
        });
        const delivery = await sendEmailChangeCodeEmail(newEmail, code, 'new');
        if (!delivery?.sent) {
            return res.status(503).json({ success: false, message: 'Yeni e-posta adresine doğrulama kodu gönderilemedi' });
        }
        return res.json({
            success: true,
            message: 'Doğrulama kodu yeni e-posta adresine gönderildi',
            data: { maskedEmail: maskEmail(newEmail) }
        });
    } catch (error) {
        console.error('Send new email code error:', error);
        return res.status(500).json({ success: false, message: 'Yeni e-posta doğrulaması başlatılamadı' });
    }
};

exports.confirmNewEmailChangeCode = async (req, res) => {
    try {
        const request = await findActiveEmailChangeRequest(req.userId, req.body.requestId);
        if (!request || (!request.current_verified_at && !request.recovery_verified_at) || !request.new_email) {
            return res.status(400).json({ success: false, message: 'E-posta değişikliği isteği geçersiz veya süresi dolmuş' });
        }
        if (request.attempt_count >= EMAIL_CHANGE_MAX_ATTEMPTS) {
            return res.status(429).json({ success: false, message: 'Çok fazla hatalı kod girdiniz. İşlemi yeniden başlatın.' });
        }
        const valid = request.new_code_expires_at > new Date()
            && safeHashEqual(request.new_code_hash, hashEmailChangeCode(request.id, 'new', req.body.code));
        if (!valid) {
            await request.increment('attempt_count');
            return res.status(400).json({ success: false, message: 'Kod hatalı veya süresi dolmuş' });
        }

        const user = await User.findByPk(req.userId);
        const lock = getEmailChangeLock(user);
        if (lock.locked) return res.status(423).json({ success: false, code: 'EMAIL_CHANGE_LOCKED', message: 'E-posta değiştirme süreniz henüz dolmadı' });
        const existing = await User.findOne({ where: { email: request.new_email }, attributes: ['id'] });
        if (existing) return res.status(409).json({ success: false, code: 'EMAIL_IN_USE', message: 'Bu e-posta adresi artık kullanılıyor' });

        const changedAt = new Date();
        await user.update({ email: request.new_email, email_changed_at: changedAt, email_verified_at: changedAt });
        await request.update({ completed_at: changedAt, attempt_count: 0 });
        await EmailChangeRequest.destroy({ where: { user_id: user.id, completed_at: null } });
        await logAuditFromRequest(req, 'user.email_changed', {
            targetType: 'user',
            targetId: user.id,
            metadata: { changedAt: changedAt.toISOString() }
        });

        return res.json({
            success: true,
            message: 'E-posta adresiniz değiştirildi. Bir yıl boyunca yeniden değiştirilemez.',
            data: await buildUserProfilePayload(req.userId, user, { includeEmail: true })
        });
    } catch (error) {
        console.error('Confirm new email code error:', error);
        if (error?.name === 'SequelizeUniqueConstraintError') {
            return res.status(409).json({ success: false, code: 'EMAIL_IN_USE', message: 'Bu e-posta adresi zaten kullanılıyor' });
        }
        return res.status(500).json({ success: false, message: 'E-posta adresi değiştirilemedi' });
    }
};

// Update avatar
exports.updateAvatar = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Dosya yüklenmedi'
            });
        }

        const user = await User.findByPk(req.userId);

        // Delete old avatar if exists
        removeUploadedFile(user.avatar_url);

        const avatarUrl = `/avatars/${req.file.filename}`;
        await user.update({ avatar_url: avatarUrl });

        res.json({
            success: true,
            message: 'Profil fotoğrafı güncellendi',
            data: { avatarUrl }
        });
    } catch (error) {
        console.error('Update avatar error:', error);
        res.status(500).json({
            success: false,
            message: 'Profil fotoğrafı güncellenirken hata oluştu'
        });
    }
};

// Delete avatar
exports.deleteAvatar = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);

        removeUploadedFile(user.avatar_url);

        await user.update({ avatar_url: null });

        res.json({
            success: true,
            message: 'Profil fotoğrafı silindi'
        });
    } catch (error) {
        console.error('Delete avatar error:', error);
        res.status(500).json({
            success: false,
            message: 'Profil fotoğrafı silinirken hata oluştu'
        });
    }
};

// Get settings
exports.getSettings = async (req, res) => {
    try {
        let settings = await UserSettings.findOne({
            where: { user_id: req.userId }
        });

        if (!settings) {
            settings = await UserSettings.create({
                user_id: req.userId,
                theme: 'dark',
                language: 'tr'
            });
        }

        await logAuditFromRequest(req, 'user.settings_view', {
            targetType: 'user',
            targetId: req.userId
        });

        res.json({
            success: true,
            data: {
                theme: settings.theme,
                language: settings.language,
                notificationsEnabled: settings.notifications_enabled,
                notificationSound: settings.notification_sound,
                showOnlineStatus: settings.show_online_status,
                showLastSeen: settings.show_last_seen,
                showReadReceipts: settings.show_read_receipts,
                sessionTimeoutMinutes: settings.session_timeout_minutes,
                locationSharingEnabled: settings.location_sharing_enabled,
                mediaAutoDownload: settings.media_auto_download,
                requireTrustedDevices: settings.require_trusted_devices,
                ipAllowlistEnabled: settings.ip_allowlist_enabled,
                ipBlocklistEnabled: settings.ip_blocklist_enabled,
                voicePushToTalk: settings.voice_push_to_talk,
                voiceActivationThreshold: settings.voice_activation_threshold,
                voiceBitrate: settings.voice_bitrate,
                voiceEchoCancellation: settings.voice_echo_cancellation,
                voiceNoiseSuppression: settings.voice_noise_suppression,
                voiceAutoGain: settings.voice_auto_gain
            }
        });
    } catch (error) {
        console.error('Get settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Ayarlar yüklenirken hata oluştu'
        });
    }
};

// Update settings
exports.updateSettings = async (req, res) => {
    try {
        const {
            theme,
            language,
            notificationsEnabled,
            notificationSound,
            showOnlineStatus,
            showLastSeen,
            showReadReceipts,
            sessionTimeoutMinutes,
            locationSharingEnabled,
            mediaAutoDownload,
            requireTrustedDevices,
            ipAllowlistEnabled,
            ipBlocklistEnabled,
            voicePushToTalk,
            voiceActivationThreshold,
            voiceBitrate,
            voiceEchoCancellation,
            voiceNoiseSuppression,
            voiceAutoGain
        } = req.body;

        if (sessionTimeoutMinutes !== undefined && !isValidSessionMinutes(sessionTimeoutMinutes)) {
            return res.status(400).json({ success: false, message: 'Geçersiz oturum süresi' });
        }

        let settings = await UserSettings.findOne({
            where: { user_id: req.userId }
        });

        if (!settings) {
            settings = await UserSettings.create({ user_id: req.userId });
        }

        await settings.update({
            theme: theme || settings.theme,
            language: language || settings.language,
            notifications_enabled: notificationsEnabled !== undefined ? notificationsEnabled : settings.notifications_enabled,
            notification_sound: notificationSound !== undefined ? notificationSound : settings.notification_sound,
            show_online_status: showOnlineStatus !== undefined ? showOnlineStatus : settings.show_online_status,
            show_last_seen: showLastSeen !== undefined ? showLastSeen : settings.show_last_seen,
            show_read_receipts: showReadReceipts !== undefined ? showReadReceipts : settings.show_read_receipts,
            session_timeout_minutes: sessionTimeoutMinutes !== undefined ? sessionTimeoutMinutes : settings.session_timeout_minutes,
            location_sharing_enabled: locationSharingEnabled !== undefined ? locationSharingEnabled : settings.location_sharing_enabled,
            media_auto_download: mediaAutoDownload !== undefined ? mediaAutoDownload : settings.media_auto_download,
            require_trusted_devices: requireTrustedDevices !== undefined ? requireTrustedDevices : settings.require_trusted_devices,
            ip_allowlist_enabled: ipAllowlistEnabled !== undefined ? ipAllowlistEnabled : settings.ip_allowlist_enabled,
            ip_blocklist_enabled: ipBlocklistEnabled !== undefined ? ipBlocklistEnabled : settings.ip_blocklist_enabled,
            voice_push_to_talk: voicePushToTalk !== undefined ? voicePushToTalk : settings.voice_push_to_talk,
            voice_activation_threshold: voiceActivationThreshold !== undefined ? voiceActivationThreshold : settings.voice_activation_threshold,
            voice_bitrate: voiceBitrate !== undefined ? voiceBitrate : settings.voice_bitrate,
            voice_echo_cancellation: voiceEchoCancellation !== undefined ? voiceEchoCancellation : settings.voice_echo_cancellation,
            voice_noise_suppression: voiceNoiseSuppression !== undefined ? voiceNoiseSuppression : settings.voice_noise_suppression,
            voice_auto_gain: voiceAutoGain !== undefined ? voiceAutoGain : settings.voice_auto_gain
        });

        if (sessionTimeoutMinutes !== undefined) {
            // Applies to every open session, not only this device.
            const expiresAt = buildSessionExpiry(sessionTimeoutMinutes);
            await UserSession.update(
                { expires_at: expiresAt, refresh_expires_at: expiresAt },
                { where: { user_id: req.userId, is_active: true, expires_at: { [Op.gt]: new Date() } } }
            );
        }

        if (settings.require_trusted_devices && req.session && !req.session.is_trusted) {
            const trustedCount = await UserSession.count({
                where: { user_id: req.userId, is_trusted: true }
            });
            if (trustedCount === 0) {
                await req.session.update({ is_trusted: true });
            }
        }

        await logAuditFromRequest(req, 'user.settings_update', {
            targetType: 'user',
            targetId: req.userId
        });

        res.json({
            success: true,
            message: 'Ayarlar güncellendi',
            data: {
                theme: settings.theme,
                language: settings.language,
                notificationsEnabled: settings.notifications_enabled,
                notificationSound: settings.notification_sound,
                showOnlineStatus: settings.show_online_status,
                showLastSeen: settings.show_last_seen,
                showReadReceipts: settings.show_read_receipts,
                sessionTimeoutMinutes: settings.session_timeout_minutes,
                locationSharingEnabled: settings.location_sharing_enabled,
                mediaAutoDownload: settings.media_auto_download,
                requireTrustedDevices: settings.require_trusted_devices,
                ipAllowlistEnabled: settings.ip_allowlist_enabled,
                ipBlocklistEnabled: settings.ip_blocklist_enabled,
                voicePushToTalk: settings.voice_push_to_talk,
                voiceActivationThreshold: settings.voice_activation_threshold,
                voiceBitrate: settings.voice_bitrate,
                voiceEchoCancellation: settings.voice_echo_cancellation,
                voiceNoiseSuppression: settings.voice_noise_suppression,
                voiceAutoGain: settings.voice_auto_gain
            }
        });
    } catch (error) {
        console.error('Update settings error:', error);
        res.status(500).json({
            success: false,
            message: 'Ayarlar güncellenirken hata oluştu'
        });
    }
};

exports.updateBanner = async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'Banner dosyasi yuklenmedi'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanici bulunamadi'
            });
        }

        removeUploadedFile(user.profile_banner_url);

        const bannerUrl = `/media/${req.file.filename}`;
        await user.update({ profile_banner_url: bannerUrl });

        await logAuditFromRequest(req, 'user.banner_update', {
            targetType: 'user',
            targetId: user.id
        });

        res.json({
            success: true,
            message: 'Profil banneri guncellendi',
            data: {
                bannerUrl
            }
        });
    } catch (error) {
        console.error('Update banner error:', error);
        res.status(500).json({
            success: false,
            message: 'Banner yuklenirken hata olustu'
        });
    }
};

exports.deleteBanner = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanici bulunamadi'
            });
        }

        removeUploadedFile(user.profile_banner_url);
        await user.update({ profile_banner_url: null });

        await logAuditFromRequest(req, 'user.banner_delete', {
            targetType: 'user',
            targetId: user.id
        });

        res.json({
            success: true,
            message: 'Profil banneri kaldirildi'
        });
    } catch (error) {
        console.error('Delete banner error:', error);
        res.status(500).json({
            success: false,
            message: 'Banner silinirken hata olustu'
        });
    }
};

exports.getMyAchievements = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId, {
            attributes: ['id', 'featured_achievements']
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanici bulunamadi'
            });
        }

        const snapshot = await getUserAchievementSnapshot(req.userId, {
            featuredIds: normalizeFeaturedAchievementIds(user.featured_achievements)
        });

        res.json({
            success: true,
            data: {
                featuredIds: snapshot.featured.map((item) => item.id),
                featured: snapshot.featured,
                earned: snapshot.earned,
                all: snapshot.all
            }
        });
    } catch (error) {
        console.error('Get my achievements error:', error);
        res.status(500).json({
            success: false,
            message: 'Basarimlar yuklenirken hata olustu'
        });
    }
};

exports.updateFeaturedAchievements = async (req, res) => {
    try {
        const achievementIds = normalizeFeaturedAchievementIds(req.body?.achievementIds);
        const user = await User.findByPk(req.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanici bulunamadi'
            });
        }

        const earnedRows = await UserAchievement.findAll({
            where: {
                user_id: req.userId,
                achievement_id: achievementIds
            },
            attributes: ['achievement_id']
        });

        const earnedIds = new Set(earnedRows.map((row) => row.achievement_id));
        const filteredIds = achievementIds.filter((id) => earnedIds.has(id)).slice(0, 3);

        await user.update({
            featured_achievements: filteredIds
        });

        await logAuditFromRequest(req, 'user.featured_achievements_update', {
            targetType: 'user',
            targetId: user.id,
            metadata: {
                achievementIds: filteredIds
            }
        });

        const snapshot = await getUserAchievementSnapshot(req.userId, {
            featuredIds: filteredIds
        });

        res.json({
            success: true,
            message: 'Vitrin basarimlari guncellendi',
            data: {
                featuredIds: filteredIds,
                featured: snapshot.featured
            }
        });
    } catch (error) {
        console.error('Update featured achievements error:', error);
        res.status(500).json({
            success: false,
            message: 'Basarim vitrini guncellenirken hata olustu'
        });
    }
};

// Get two-factor status
exports.getTwoFactorStatus = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId, {
            attributes: ['id', 'two_factor_enabled', 'two_factor_confirmed_at', 'two_factor_backup_codes']
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        let remaining = 0;
        if (user.two_factor_backup_codes) {
            try {
                const parsed = JSON.parse(user.two_factor_backup_codes);
                remaining = Array.isArray(parsed) ? parsed.length : 0;
            } catch (error) {
                remaining = 0;
            }
        }

        res.json({
            success: true,
            data: {
                enabled: !!user.two_factor_enabled,
                confirmedAt: user.two_factor_confirmed_at,
                backupCodesRemaining: remaining
            }
        });
    } catch (error) {
        console.error('Get 2FA status error:', error);
        res.status(500).json({
            success: false,
            message: '2FA durumu alınamadı'
        });
    }
};

// Start two-factor setup
exports.setupTwoFactor = async (req, res) => {
    try {
        const scanResult = await scanFile(req.file.path);
        if (scanResult.status === 'infected') {
            if (fs.existsSync(req.file.path)) {
                fs.unlinkSync(req.file.path);
            }
            return res.status(400).json({
                success: false,
                message: 'Dosya güvenlik taramasından geçemedi'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        if (user.two_factor_enabled) {
            return res.status(400).json({
                success: false,
                message: '2FA zaten etkin'
            });
        }

        const { secret, secretForStorage, otpauthUrl, qrDataUrl } = await generateTwoFactorSecret(user);

        await user.update({
            two_factor_secret: secretForStorage || secret,
            two_factor_backup_codes: null,
            two_factor_confirmed_at: null
        });

        await logAuditFromRequest(req, 'user.avatar_update', {
            targetType: 'user',
            targetId: user.id,
            metadata: scanResult
        });

        res.json({
            success: true,
            data: {
                secret,
                otpauthUrl,
                qrDataUrl
            }
        });
    } catch (error) {
        console.error('Setup 2FA error:', error);
        res.status(500).json({
            success: false,
            message: '2FA kurulumu başlatılamadı'
        });
    }
};

// Enable two-factor
exports.enableTwoFactor = async (req, res) => {
    try {
        const { code } = req.body;
        if (!code) {
            return res.status(400).json({
                success: false,
                message: 'Doğrulama kodu gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        if (user.two_factor_enabled) {
            return res.status(400).json({
                success: false,
                message: '2FA zaten etkin'
            });
        }

        if (!user.two_factor_secret) {
            return res.status(400).json({
                success: false,
                message: 'Önce 2FA kurulumu başlatın'
            });
        }

        const isValid = verifyTotp(user.two_factor_secret, code);
        if (!isValid) {
            return res.status(400).json({
                success: false,
                message: 'Doğrulama kodu hatalı'
            });
        }

        const backupCodes = generateBackupCodes();
        const hashedCodes = await hashBackupCodes(backupCodes);

        await user.update({
            two_factor_enabled: true,
            two_factor_backup_codes: JSON.stringify(hashedCodes),
            two_factor_confirmed_at: new Date()
        });

        res.json({
            success: true,
            message: '2FA etkinleştirildi',
            data: {
                backupCodes
            }
        });
    } catch (error) {
        console.error('Enable 2FA error:', error);
        res.status(500).json({
            success: false,
            message: '2FA etkinleştirilemedi'
        });
    }
};

// Disable two-factor
exports.disableTwoFactor = async (req, res) => {
    try {
        const { password, code } = req.body;
        if (!password || !code) {
            return res.status(400).json({
                success: false,
                message: 'Şifre ve doğrulama kodu gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        if (!user.two_factor_enabled) {
            return res.status(400).json({
                success: false,
                message: '2FA zaten kapalı'
            });
        }

        const passwordMatch = await bcrypt.compare(password, user.password_hash);
        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: 'Şifre hatalı'
            });
        }

        let valid = verifyTotp(user.two_factor_secret, code);
        if (!valid) {
            const backupCheck = await verifyBackupCode(code, user.two_factor_backup_codes);
            valid = backupCheck.valid;
        }

        if (!valid) {
            return res.status(400).json({
                success: false,
                message: 'Doğrulama kodu hatalı'
            });
        }

        await user.update({
            two_factor_enabled: false,
            two_factor_secret: null,
            two_factor_backup_codes: null,
            two_factor_confirmed_at: null
        });

        res.json({
            success: true,
            message: '2FA kapatıldı'
        });
    } catch (error) {
        console.error('Disable 2FA error:', error);
        res.status(500).json({
            success: false,
            message: '2FA kapatılamadı'
        });
    }
};

// Regenerate backup codes
exports.regenerateBackupCodes = async (req, res) => {
    try {
        const { password, code } = req.body;
        if (!password || !code) {
            return res.status(400).json({
                success: false,
                message: 'Şifre ve doğrulama kodu gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        if (!user.two_factor_enabled) {
            return res.status(400).json({
                success: false,
                message: '2FA etkin değil'
            });
        }

        const passwordMatch = await bcrypt.compare(password, user.password_hash);
        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: 'Şifre hatalı'
            });
        }

        let valid = verifyTotp(user.two_factor_secret, code);
        if (!valid) {
            const backupCheck = await verifyBackupCode(code, user.two_factor_backup_codes);
            valid = backupCheck.valid;
        }

        if (!valid) {
            return res.status(400).json({
                success: false,
                message: 'Doğrulama kodu hatalı'
            });
        }

        const backupCodes = generateBackupCodes();
        const hashedCodes = await hashBackupCodes(backupCodes);

        await user.update({
            two_factor_backup_codes: JSON.stringify(hashedCodes)
        });

        res.json({
            success: true,
            message: 'Yedek kodlar yenilendi',
            data: { backupCodes }
        });
    } catch (error) {
        console.error('Regenerate backup codes error:', error);
        res.status(500).json({
            success: false,
            message: 'Yedek kodlar yenilenemedi'
        });
    }
};

// Update user status (online/offline/away/busy)
exports.updateStatus = async (req, res) => {
    try {
        const { status } = req.body;
        
        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }
        
        await user.update({
            status: status,
            last_seen: status === 'offline' ? new Date() : user.last_seen
        });
        
        res.json({
            success: true,
            message: 'Durum güncellendi',
            data: { status }
        });
    } catch (error) {
        console.error('Update status error:', error);
        res.status(500).json({
            success: false,
            message: 'Durum güncellenirken hata oluştu'
        });
    }
};

// Change password
exports.changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        const user = await User.findByPk(req.userId);

        const isMatch = await bcrypt.compare(currentPassword, user.password_hash);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Mevcut şifre hatalı'
            });
        }

        const strength = validatePasswordStrength(newPassword);
        if (!strength.valid) {
            return res.status(400).json({
                success: false,
                message: strength.message
            });
        }

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(newPassword, salt);

        await user.update({ password_hash: passwordHash, status: 'offline', last_seen: new Date() });

        await UserSession.update(
            { is_active: false, refresh_token_hash: null, refresh_expires_at: null },
            { where: { user_id: req.userId } }
        );

        res.json({
            success: true,
            message: 'Şifre başarıyla değiştirildi. Tüm oturumlar kapatıldı.'
        });
    } catch (error) {
        console.error('Change password error:', error);
        res.status(500).json({
            success: false,
            message: 'Şifre değiştirilirken hata oluştu'
        });
    }
};

// Search users
exports.searchUsers = async (req, res) => {
    try {
        const { q, limit = 20 } = req.query;

        if (!q || q.length < 2) {
            return res.status(400).json({
                success: false,
                message: 'Arama sorgusu en az 2 karakter olmalıdır'
            });
        }

        const safeQuery = escapeLike(q);
        const users = await User.findAll({
            where: {
                [Op.and]: [
                    { id: { [Op.ne]: req.userId } },
                    { is_active: true },
                    {
                        [Op.or]: [
                            { username: { [Op.like]: `%${safeQuery}%` } },
                            { display_name: { [Op.like]: `%${safeQuery}%` } },
                            { email: { [Op.like]: `%${safeQuery}%` } }
                        ]
                    }
                ]
            },
            attributes: ['id', 'username', 'display_name', 'avatar_url', 'status'],
            limit: parseInt(limit)
        });

        res.json({
            success: true,
            data: users.map(u => u.toPublicJSON())
        });
    } catch (error) {
        console.error('Search users error:', error);
        res.status(500).json({
            success: false,
            message: 'Arama yapılırken hata oluştu'
        });
    }
};

// Get user by ID
exports.getUserById = async (req, res) => {
    try {
        const user = await User.findByPk(req.params.id, {
            attributes: [
                'id',
                'username',
                'display_name',
                'avatar_url',
                'status',
                'custom_status',
                'bio',
                'last_seen',
                'is_verified',
                'is_bot',
                'badge_label',
                'badge_color',
                'badge_icon_url',
                'profile_banner_url',
                'profile_design',
                'profile_links',
                'featured_achievements',
                'created_at'
            ]
        });

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        res.json({
            success: true,
            data: await buildUserProfilePayload(req.userId, user)
        });
    } catch (error) {
        console.error('Get user error:', error);
        res.status(500).json({
            success: false,
            message: 'Kullanıcı yüklenirken hata oluştu'
        });
    }
};

// Block user
exports.blockUser = async (req, res) => {
    try {
        const blockedUserId = parseInt(req.params.id);

        if (blockedUserId === req.userId) {
            return res.status(400).json({
                success: false,
                message: 'Kendinizi engelleyemezsiniz'
            });
        }

        const [block, created] = await BlockedUser.findOrCreate({
            where: {
                user_id: req.userId,
                blocked_user_id: blockedUserId
            },
            defaults: {
                reason: req.body.reason
            }
        });

        if (!created) {
            return res.status(400).json({
                success: false,
                message: 'Kullanıcı zaten engellenmiş'
            });
        }

        res.json({
            success: true,
            message: 'Kullanıcı engellendi'
        });
    } catch (error) {
        console.error('Block user error:', error);
        res.status(500).json({
            success: false,
            message: 'Kullanıcı engellenirken hata oluştu'
        });
    }
};

// Unblock user
exports.unblockUser = async (req, res) => {
    try {
        const deleted = await BlockedUser.destroy({
            where: {
                user_id: req.userId,
                blocked_user_id: req.params.id
            }
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Engel bulunamadı'
            });
        }

        res.json({
            success: true,
            message: 'Engel kaldırıldı'
        });
    } catch (error) {
        console.error('Unblock user error:', error);
        res.status(500).json({
            success: false,
            message: 'Engel kaldırılırken hata oluştu'
        });
    }
};

// Get blocked users
exports.getBlockedUsers = async (req, res) => {
    try {
        const blocks = await BlockedUser.findAll({
            where: { user_id: req.userId },
            include: [{
                model: User,
                as: 'Blocked',
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            }]
        });

        res.json({
            success: true,
            data: blocks.map(b => ({
                id: b.Blocked.id,
                username: b.Blocked.username,
                displayName: b.Blocked.display_name,
                avatarUrl: b.Blocked.avatar_url,
                blockedAt: b.blocked_at
            }))
        });
    } catch (error) {
        console.error('Get blocked users error:', error);
        res.status(500).json({
            success: false,
            message: 'Engel listesi yüklenirken hata oluştu'
        });
    }
};

// Get contacts
exports.getContacts = async (req, res) => {
    try {
        const contacts = await Contact.findAll({
            where: { user_id: req.userId },
            include: [
                {
                    model: User,
                    as: 'ContactUser',
                    attributes: ['id', 'username', 'display_name', 'avatar_url', 'status', 'last_seen']
                },
                {
                    model: ContactTagMap,
                    include: [{
                        model: ContactTag,
                        attributes: ['id', 'name', 'color']
                    }]
                }
            ]
        });

        res.json({
            success: true,
            data: contacts.map(c => {
                const publicUser = c.ContactUser?.toPublicJSON();
                if (publicUser && c.ContactUser) {
                    publicUser.status = resolveEffectiveStatus(publicUser.status, c.ContactUser.id);
                }
                return {
                    id: c.id,
                    user: publicUser,
                    nickname: c.nickname,
                    note: c.note,
                    isFavorite: c.is_favorite,
                    tags: (c.ContactTagMaps || []).map(map => map.ContactTag).filter(Boolean),
                    createdAt: c.created_at
                };
            })
        });
    } catch (error) {
        console.error('Get contacts error:', error);
        res.status(500).json({
            success: false,
            message: 'Kişi listesi yüklenirken hata oluştu'
        });
    }
};

// Add contact
exports.addContact = async (req, res) => {
    try {
        const { userId, nickname } = req.body;

        if (userId === req.userId) {
            return res.status(400).json({
                success: false,
                message: 'Kendinizi ekleyemezsiniz'
            });
        }

        const [contact, created] = await Contact.findOrCreate({
            where: {
                user_id: req.userId,
                contact_id: userId
            },
            defaults: { nickname }
        });

        if (!created) {
            return res.status(400).json({
                success: false,
                message: 'Kişi zaten eklenmiş'
            });
        }

        const user = await User.findByPk(userId);

        res.status(201).json({
            success: true,
            message: 'Kişi eklendi',
            data: {
                id: contact.id,
                user: user?.toPublicJSON(),
                nickname: contact.nickname
            }
        });
    } catch (error) {
        console.error('Add contact error:', error);
        res.status(500).json({
            success: false,
            message: 'Kişi eklenirken hata oluştu'
        });
    }
};

// Update contact (note, nickname, favorite, tags)
exports.updateContact = async (req, res) => {
    try {
        const contact = await Contact.findOne({
            where: { id: req.params.id, user_id: req.userId }
        });

        if (!contact) {
            return res.status(404).json({
                success: false,
                message: 'Kişi bulunamadı'
            });
        }

        const { nickname, note, isFavorite, tagIds } = req.body;
        await contact.update({
            nickname: nickname !== undefined ? sanitizeText(nickname) : contact.nickname,
            note: note !== undefined ? sanitizeText(note) : contact.note,
            is_favorite: isFavorite !== undefined ? !!isFavorite : contact.is_favorite
        });

        if (Array.isArray(tagIds)) {
            await ContactTagMap.destroy({ where: { contact_id: contact.id } });
            if (tagIds.length > 0) {
                const uniqueIds = [...new Set(tagIds.map(id => parseInt(id, 10)).filter(Boolean))];
                const validTags = await ContactTag.findAll({
                    where: { user_id: req.userId, id: { [Op.in]: uniqueIds } }
                });
                if (validTags.length > 0) {
                    await ContactTagMap.bulkCreate(
                        validTags.map(tag => ({ contact_id: contact.id, tag_id: tag.id }))
                    );
                }
            }
        }

        await logAuditFromRequest(req, 'contact.update', {
            targetType: 'contact',
            targetId: contact.id
        });

        res.json({
            success: true,
            message: 'Kişi güncellendi'
        });
    } catch (error) {
        console.error('Update contact error:', error);
        res.status(500).json({
            success: false,
            message: 'Kişi güncellenirken hata oluştu'
        });
    }
};

// Contact tag list
exports.getContactTags = async (req, res) => {
    try {
        const tags = await ContactTag.findAll({
            where: { user_id: req.userId },
            order: [['name', 'ASC']]
        });
        res.json({ success: true, data: tags });
    } catch (error) {
        console.error('Get tags error:', error);
        res.status(500).json({ success: false, message: 'Etiketler yüklenemedi' });
    }
};

// Create contact tag
exports.createContactTag = async (req, res) => {
    try {
        const { name, color } = req.body;
        if (!name) {
            return res.status(400).json({ success: false, message: 'Etiket adı gerekli' });
        }
        const tag = await ContactTag.create({
            user_id: req.userId,
            name: sanitizeText(name),
            color: color ? sanitizeText(color) : null
        });
        res.status(201).json({ success: true, data: tag });
    } catch (error) {
        console.error('Create tag error:', error);
        res.status(500).json({ success: false, message: 'Etiket oluşturulamadı' });
    }
};

// Delete contact tag
exports.deleteContactTag = async (req, res) => {
    try {
        const deleted = await ContactTag.destroy({
            where: { id: req.params.id, user_id: req.userId }
        });
        if (!deleted) {
            return res.status(404).json({ success: false, message: 'Etiket bulunamadı' });
        }
        res.json({ success: true, message: 'Etiket silindi' });
    } catch (error) {
        console.error('Delete tag error:', error);
        res.status(500).json({ success: false, message: 'Etiket silinemedi' });
    }
};

// Remove contact
exports.removeContact = async (req, res) => {
    try {
        const deleted = await Contact.destroy({
            where: {
                id: req.params.id,
                user_id: req.userId
            }
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Kişi bulunamadı'
            });
        }

        res.json({
            success: true,
            message: 'Kişi silindi'
        });
    } catch (error) {
        console.error('Remove contact error:', error);
        res.status(500).json({
            success: false,
            message: 'Kişi silinirken hata oluştu'
        });
    }
};

// ==================== FRIEND REQUEST SYSTEM ====================

// Send friend request
exports.sendFriendRequest = async (req, res) => {
    try {
        const { userId, message } = req.body;
        const safeMessage = message ? sanitizeText(message) : null;
        const senderId = req.userId;

        if (userId === senderId) {
            return res.status(400).json({
                success: false,
                message: 'Kendinize arkadaşlık isteği gönderemezsiniz'
            });
        }

        // Check if target user exists
        const targetUser = await User.findByPk(userId);
        if (!targetUser) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }
        if (targetUser.is_bot) {
            return res.status(400).json({
                success: false,
                message: 'Botlara arkadaşlık isteği gönderilemez'
            });
        }

        // Check if blocked
        const blocked = await BlockedUser.findOne({
            where: {
                [Op.or]: [
                    { user_id: senderId, blocked_user_id: userId },
                    { user_id: userId, blocked_user_id: senderId }
                ]
            }
        });

        if (blocked) {
            return res.status(403).json({
                success: false,
                message: 'Bu kullanıcıya istek gönderemezsiniz'
            });
        }

        // Check if already friends (Contact exists both ways)
        const existingContact = await Contact.findOne({
            where: {
                user_id: senderId,
                contact_id: userId
            }
        });

        if (existingContact) {
            return res.status(400).json({
                success: false,
                message: 'Bu kullanıcı zaten arkadaşınız'
            });
        }

        // Check if request already exists
        const existingRequest = await FriendRequest.findOne({
            where: {
                [Op.or]: [
                    { sender_id: senderId, receiver_id: userId },
                    { sender_id: userId, receiver_id: senderId }
                ],
                status: 'pending'
            }
        });

        if (existingRequest) {
            // If they sent us a request, auto-accept
            if (existingRequest.sender_id === userId) {
                return await acceptFriendRequestInternal(existingRequest.id, senderId, res);
            }
            return res.status(400).json({
                success: false,
                message: 'Zaten bekleyen bir istek var'
            });
        }

        // Create friend request
        const request = await FriendRequest.create({
            sender_id: senderId,
            receiver_id: userId,
            message: safeMessage
        });

        const sender = await User.findByPk(senderId);

        // Send socket notification
        try {
            const io = getIO();
            io.to(`user:${userId}`).emit('friend:request', {
                id: request.id,
                sender: {
                    id: sender.id,
                    username: sender.username,
                    displayName: sender.display_name,
                    avatarUrl: sender.avatar_url
                },
                message: request.message,
                createdAt: request.created_at
            });
        } catch (socketError) {
            console.error('Socket notification error:', socketError);
        }

        res.status(201).json({
            success: true,
            message: 'Arkadaşlık isteği gönderildi',
            data: { requestId: request.id }
        });
    } catch (error) {
        console.error('Send friend request error:', error);
        res.status(500).json({
            success: false,
            message: 'İstek gönderilirken hata oluştu'
        });
    }
};

// Internal function to accept friend request
async function acceptFriendRequestInternal(requestId, userId, res) {
    const request = await FriendRequest.findOne({
        where: { id: requestId, receiver_id: userId, status: 'pending' }
    });

    if (!request) {
        return res.status(404).json({
            success: false,
            message: 'İstek bulunamadı'
        });
    }

    await request.update({ status: 'accepted' });

    // Add contacts both ways
    await Contact.bulkCreate([
        { user_id: request.sender_id, contact_id: request.receiver_id },
        { user_id: request.receiver_id, contact_id: request.sender_id }
    ], { ignoreDuplicates: true });

    // Check if conversation already exists between these users
    let conversation = await Conversation.findOne({
        where: { type: 'private' },
        include: [{
            model: ConversationMember,
            as: 'ConversationMembers',
            where: { user_id: { [Op.in]: [request.sender_id, request.receiver_id] } }
        }]
    });

    // Filter to find conversation with BOTH users
    if (conversation) {
        const memberIds = conversation.ConversationMembers.map(m => m.user_id);
        if (!memberIds.includes(request.sender_id) || !memberIds.includes(request.receiver_id)) {
            conversation = null;
        }
    }

    // Create private conversation if not exists
    if (!conversation) {
        conversation = await Conversation.create({
            type: 'private',
            created_by: request.sender_id
        });

        await ConversationMember.bulkCreate([
            { conversation_id: conversation.id, user_id: request.sender_id, role: 'member' },
            { conversation_id: conversation.id, user_id: request.receiver_id, role: 'member' }
        ]);
    }

    // Notify sender
    try {
        const io = getIO();
        const receiver = await User.findByPk(request.receiver_id);
        io.to(`user:${request.sender_id}`).emit('friend:accepted', {
            requestId: request.id,
            conversationId: conversation.id,
            user: {
                id: receiver.id,
                username: receiver.username,
                displayName: receiver.display_name,
                avatarUrl: receiver.avatar_url
            }
        });
    } catch (socketError) {
        console.error('Socket notification error:', socketError);
    }

    return res.json({
        success: true,
        message: 'Arkadaşlık isteği kabul edildi',
        conversationId: conversation.id
    });
}

// Accept friend request
exports.acceptFriendRequest = async (req, res) => {
    try {
        return await acceptFriendRequestInternal(req.params.id, req.userId, res);
    } catch (error) {
        console.error('Accept friend request error:', error);
        res.status(500).json({
            success: false,
            message: 'İstek kabul edilirken hata oluştu'
        });
    }
};

// Reject friend request
exports.rejectFriendRequest = async (req, res) => {
    try {
        const request = await FriendRequest.findOne({
            where: { id: req.params.id, receiver_id: req.userId, status: 'pending' }
        });

        if (!request) {
            return res.status(404).json({
                success: false,
                message: 'İstek bulunamadı'
            });
        }

        await request.update({ status: 'rejected' });

        res.json({
            success: true,
            message: 'Arkadaşlık isteği reddedildi'
        });
    } catch (error) {
        console.error('Reject friend request error:', error);
        res.status(500).json({
            success: false,
            message: 'İstek reddedilirken hata oluştu'
        });
    }
};

// Cancel sent friend request
exports.cancelFriendRequest = async (req, res) => {
    try {
        const deleted = await FriendRequest.destroy({
            where: { id: req.params.id, sender_id: req.userId, status: 'pending' }
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'İstek bulunamadı'
            });
        }

        res.json({
            success: true,
            message: 'Arkadaşlık isteği iptal edildi'
        });
    } catch (error) {
        console.error('Cancel friend request error:', error);
        res.status(500).json({
            success: false,
            message: 'İstek iptal edilirken hata oluştu'
        });
    }
};

// Get pending friend requests (received)
exports.getFriendRequests = async (req, res) => {
    try {
        const requests = await FriendRequest.findAll({
            where: { receiver_id: req.userId, status: 'pending' },
            include: [{
                model: User,
                as: 'Sender',
                attributes: ['id', 'username', 'display_name', 'avatar_url', 'status']
            }],
            order: [['created_at', 'DESC']]
        });

        res.json({
            success: true,
            data: requests.map(r => ({
                id: r.id,
                sender: {
                    id: r.Sender.id,
                    username: r.Sender.username,
                    displayName: r.Sender.display_name,
                    avatarUrl: r.Sender.avatar_url,
                    status: r.Sender.status
                },
                message: r.message,
                createdAt: r.created_at
            }))
        });
    } catch (error) {
        console.error('Get friend requests error:', error);
        res.status(500).json({
            success: false,
            message: 'İstekler yüklenirken hata oluştu'
        });
    }
};

// Get sent friend requests
exports.getSentFriendRequests = async (req, res) => {
    try {
        const requests = await FriendRequest.findAll({
            where: { sender_id: req.userId, status: 'pending' },
            include: [{
                model: User,
                as: 'Receiver',
                attributes: ['id', 'username', 'display_name', 'avatar_url', 'status']
            }],
            order: [['created_at', 'DESC']]
        });

        res.json({
            success: true,
            data: requests.map(r => ({
                id: r.id,
                receiver: {
                    id: r.Receiver.id,
                    username: r.Receiver.username,
                    displayName: r.Receiver.display_name,
                    avatarUrl: r.Receiver.avatar_url,
                    status: r.Receiver.status
                },
                message: r.message,
                createdAt: r.created_at
            }))
        });
    } catch (error) {
        console.error('Get sent friend requests error:', error);
        res.status(500).json({
            success: false,
            message: 'Gönderilen istekler yüklenirken hata oluştu'
        });
    }
};

// Check friendship status
exports.checkFriendshipStatus = async (req, res) => {
    try {
        const targetUserId = parseInt(req.params.id);
        const userId = req.userId;

        // Check if friends
        const contact = await Contact.findOne({
            where: { user_id: userId, contact_id: targetUserId }
        });

        if (contact) {
            return res.json({
                success: true,
                data: { status: 'friends' }
            });
        }

        // Check pending request
        const request = await FriendRequest.findOne({
            where: {
                [Op.or]: [
                    { sender_id: userId, receiver_id: targetUserId },
                    { sender_id: targetUserId, receiver_id: userId }
                ],
                status: 'pending'
            }
        });

        if (request) {
            return res.json({
                success: true,
                data: {
                    status: request.sender_id === userId ? 'request_sent' : 'request_received',
                    requestId: request.id
                }
            });
        }

        res.json({
            success: true,
            data: { status: 'none' }
        });
    } catch (error) {
        console.error('Check friendship status error:', error);
        res.status(500).json({
            success: false,
            message: 'Durum kontrol edilirken hata oluştu'
        });
    }
};

// Remove friend
exports.removeFriend = async (req, res) => {
    try {
        const targetUserId = parseInt(req.params.id);
        const userId = req.userId;

        // Remove contacts both ways
        await Contact.destroy({
            where: {
                [Op.or]: [
                    { user_id: userId, contact_id: targetUserId },
                    { user_id: targetUserId, contact_id: userId }
                ]
            }
        });

        res.json({
            success: true,
            message: 'Arkadaş silindi'
        });
    } catch (error) {
        console.error('Remove friend error:', error);
        res.status(500).json({
            success: false,
            message: 'Arkadaş silinirken hata oluştu'
        });
    }
};

// Report user
exports.reportUser = async (req, res) => {
    try {
        const targetUserId = parseInt(req.params.id, 10);
        const { reason, details } = req.body;

        if (!targetUserId || targetUserId === req.userId) {
            return res.status(400).json({ success: false, message: 'Geçersiz kullanıcı' });
        }

        if (!reason) {
            return res.status(400).json({ success: false, message: 'Rapor nedeni gerekli' });
        }

        const report = await UserReport.create({
            reporter_id: req.userId,
            target_user_id: targetUserId,
            reason: sanitizeText(reason),
            details: details ? sanitizeText(details) : null
        });

        await logAuditFromRequest(req, 'user.report', {
            targetType: 'user',
            targetId: targetUserId,
            metadata: { reportId: report.id }
        });

        res.status(201).json({ success: true, message: 'Rapor gönderildi' });
    } catch (error) {
        console.error('Report user error:', error);
        res.status(500).json({ success: false, message: 'Rapor gönderilemedi' });
    }
};

// Get IP rules
exports.getIpRules = async (req, res) => {
    try {
        const rules = await UserIpRule.findAll({
            where: { user_id: req.userId },
            order: [['created_at', 'DESC']]
        });

        res.json({
            success: true,
            data: rules.map(rule => ({
                id: rule.id,
                type: rule.rule_type,
                ip: rule.ip_address,
                label: rule.label,
                createdAt: rule.created_at
            }))
        });
    } catch (error) {
        console.error('Get IP rules error:', error);
        res.status(500).json({
            success: false,
            message: 'IP kuralları yüklenemedi'
        });
    }
};

// Add IP rule
exports.addIpRule = async (req, res) => {
    try {
        const { type, ip, label } = req.body;

        if (!['allow', 'block'].includes(type)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz kural tipi'
            });
        }

        const ipValue = String(ip || '').trim();
        if (!ipValue || ipValue.length > 45) {
            return res.status(400).json({
                success: false,
                message: 'IP adresi gerekli'
            });
        }

        const rule = await UserIpRule.create({
            user_id: req.userId,
            rule_type: type,
            ip_address: ipValue,
            label: label ? String(label).trim().slice(0, 100) : null
        });

        res.json({
            success: true,
            data: {
                id: rule.id,
                type: rule.rule_type,
                ip: rule.ip_address,
                label: rule.label,
                createdAt: rule.created_at
            }
        });
    } catch (error) {
        if (error?.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).json({
                success: false,
                message: 'Bu IP kuralı zaten var'
            });
        }
        console.error('Add IP rule error:', error);
        res.status(500).json({
            success: false,
            message: 'IP kuralı eklenemedi'
        });
    }
};

// Delete IP rule
exports.deleteIpRule = async (req, res) => {
    try {
        const ruleId = parseInt(req.params.id, 10);
        if (!Number.isFinite(ruleId)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz kural'
            });
        }

        const deleted = await UserIpRule.destroy({
            where: { id: ruleId, user_id: req.userId }
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Kural bulunamadı'
            });
        }

        res.json({
            success: true,
            message: 'Kural silindi'
        });
    } catch (error) {
        console.error('Delete IP rule error:', error);
        res.status(500).json({
            success: false,
            message: 'Kural silinemedi'
        });
    }
};

// ==================== ACCOUNT & SESSIONS ====================

// Get user sessions (active or history)
exports.getSessions = async (req, res) => {
    try {
        const includeInactive = req.query.includeInactive === 'true';
        const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);

        const sessions = await UserSession.findAll({
            where: {
                user_id: req.userId,
                ...(includeInactive
                    ? { [Op.or]: [{ is_active: true }, { history_hidden: false }] }
                    : { is_active: true })
            },
            order: [['created_at', 'DESC']],
            limit
        });

        const currentSessionId = req.session?.id;

        res.json({
            success: true,
            data: sessions.map(s => ({
                id: s.id,
                sessionId: s.session_id,
                deviceId: s.device_id,
                deviceName: s.device_name,
                appName: s.app_name,
                deviceInfo: s.device_info,
                ipAddress: s.ip_address,
                isTrusted: s.is_trusted,
                isActive: s.is_active,
                pendingApproval: !!s.approval_token_hash && !s.approved_at && !s.is_active,
                approvalExpiresAt: s.approval_expires_at,
                approvedAt: s.approved_at,
                lastActivity: s.last_activity,
                createdAt: s.created_at,
                expiresAt: s.expires_at,
                isCurrent: currentSessionId ? s.id === currentSessionId : false
            }))
        });
    } catch (error) {
        console.error('Get sessions error:', error);
        res.status(500).json({
            success: false,
            message: 'Oturumlar yüklenirken hata oluştu'
        });
    }
};

// Clear login history. Rows are hidden, not deleted: trusted devices and usage
// stats depend on them.
exports.clearLoginHistory = async (req, res) => {
    try {
        await UserSession.update(
            { history_hidden: true },
            {
                where: {
                    user_id: req.userId,
                    is_active: false,
                    history_hidden: false,
                    // A device still waiting for approval must stay visible.
                    [Op.or]: [
                        { approval_token_hash: null },
                        { approved_at: { [Op.ne]: null } },
                        { approval_expires_at: { [Op.lt]: new Date() } }
                    ]
                }
            }
        );

        await logAuditFromRequest(req, 'user.login_history_clear', {
            targetType: 'user',
            targetId: req.userId
        });

        res.json({
            success: true,
            message: 'Giriş geçmişi silindi'
        });
    } catch (error) {
        console.error('Clear login history error:', error);
        res.status(500).json({
            success: false,
            message: 'Giriş geçmişi silinirken hata oluştu'
        });
    }
};

// Update session (rename device / trust)
exports.updateSession = async (req, res) => {
    try {
        const sessionId = parseInt(req.params.id, 10);
        const { deviceName, isTrusted } = req.body;

        const session = await UserSession.findOne({
            where: { id: sessionId, user_id: req.userId }
        });

        if (!session) {
            return res.status(404).json({
                success: false,
                message: 'Oturum bulunamadı'
            });
        }

        if (deviceName !== undefined) {
            await session.update({
                device_name: deviceName
            });
        }

        if (isTrusted !== undefined) {
            if (session.device_id) {
                await UserSession.update(
                    { is_trusted: isTrusted },
                    { where: { user_id: req.userId, device_id: session.device_id } }
                );
            } else {
                await session.update({
                    is_trusted: isTrusted
                });
            }
        }

        res.json({
            success: true,
            message: 'Oturum güncellendi'
        });
    } catch (error) {
        console.error('Update session error:', error);
        res.status(500).json({
            success: false,
            message: 'Oturum güncellenirken hata oluştu'
        });
    }
};

// Revoke a specific session
exports.revokeSession = async (req, res) => {
    try {
        const sessionId = parseInt(req.params.id, 10);

        const session = await UserSession.findOne({
            where: { id: sessionId, user_id: req.userId }
        });

        if (!session) {
            return res.status(404).json({
                success: false,
                message: 'Oturum bulunamadı'
            });
        }

        await session.update({ is_active: false, refresh_token_hash: null, refresh_expires_at: null });

        // Disconnect socket for this session if connected
        try {
            const io = getIO();
            io.sockets.sockets.forEach(sock => {
                if (sock.userId === req.userId && sock.sessionId && sock.sessionId === session.session_id) {
                    sock.disconnect(true);
                }
            });
        } catch (socketError) {
            console.warn('Socket disconnect error:', socketError.message);
        }

        res.json({
            success: true,
            message: 'Oturum kapatıldı'
        });
    } catch (error) {
        console.error('Revoke session error:', error);
        res.status(500).json({
            success: false,
            message: 'Oturum kapatılırken hata oluştu'
        });
    }
};

// Revoke all other sessions
exports.revokeOtherSessions = async (req, res) => {
    try {
        const currentSessionId = req.session?.id;

        await UserSession.update(
            { is_active: false, refresh_token_hash: null, refresh_expires_at: null },
            {
                where: {
                    user_id: req.userId,
                    ...(currentSessionId ? { id: { [Op.ne]: currentSessionId } } : {})
                }
            }
        );

        // Disconnect other sockets for this user
        try {
            const io = getIO();
            io.sockets.sockets.forEach(sock => {
                if (sock.userId === req.userId) {
                    if (!currentSessionId || sock.sessionId !== req.session?.session_id) {
                        sock.disconnect(true);
                    }
                }
            });
        } catch (socketError) {
            console.warn('Socket disconnect error:', socketError.message);
        }

        res.json({
            success: true,
            message: 'Diğer oturumlar kapatıldı'
        });
    } catch (error) {
        console.error('Revoke other sessions error:', error);
        res.status(500).json({
            success: false,
            message: 'Oturumlar kapatılırken hata oluştu'
        });
    }
};

// Approve pending device session
exports.approveSession = async (req, res) => {
    try {
        const sessionId = parseInt(req.params.id, 10);
        if (!Number.isFinite(sessionId)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz oturum'
            });
        }

        const session = await UserSession.findOne({
            where: { id: sessionId, user_id: req.userId }
        });

        if (!session || !session.approval_token_hash) {
            return res.status(404).json({
                success: false,
                message: 'Onay bekleyen oturum bulunamadı'
            });
        }

        if (session.approved_at) {
            return res.status(400).json({
                success: false,
                message: 'Oturum zaten onaylandı'
            });
        }

        if (session.approval_expires_at && new Date(session.approval_expires_at) < new Date()) {
            await session.destroy();
            return res.status(400).json({
                success: false,
                message: 'Onay süresi doldu'
            });
        }

        const approvedAt = new Date();
        if (session.device_id) {
            await UserSession.update(
                { is_trusted: true },
                { where: { user_id: req.userId, device_id: session.device_id } }
            );
            await session.update({ approved_at: approvedAt });
        } else {
            await session.update({
                approved_at: approvedAt,
                is_trusted: true
            });
        }

        res.json({
            success: true,
            message: 'Cihaz onaylandı'
        });
    } catch (error) {
        console.error('Approve session error:', error);
        res.status(500).json({
            success: false,
            message: 'Cihaz onayı başarısız'
        });
    }
};

// Deny pending device session
exports.denySession = async (req, res) => {
    try {
        const sessionId = parseInt(req.params.id, 10);
        if (!Number.isFinite(sessionId)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz oturum'
            });
        }

        const session = await UserSession.findOne({
            where: { id: sessionId, user_id: req.userId }
        });

        if (!session || !session.approval_token_hash) {
            return res.status(404).json({
                success: false,
                message: 'Onay bekleyen oturum bulunamadı'
            });
        }

        await session.destroy();

        res.json({
            success: true,
            message: 'Cihaz isteği reddedildi'
        });
    } catch (error) {
        console.error('Deny session error:', error);
        res.status(500).json({
            success: false,
            message: 'Cihaz reddi başarısız'
        });
    }
};

// Deactivate account (freeze)
exports.deactivateAccount = async (req, res) => {
    try {
        const { password } = req.body;
        if (!password) {
            return res.status(400).json({
                success: false,
                message: 'Şifre gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: 'Şifre hatalı'
            });
        }

        await UserSession.update(
            { is_active: false, refresh_token_hash: null, refresh_expires_at: null },
            { where: { user_id: req.userId } }
        );

        await user.update({
            is_active: false,
            status: 'offline',
            last_seen: new Date()
        });

        try {
            const io = getIO();
            io.sockets.sockets.forEach(sock => {
                if (sock.userId === req.userId) {
                    sock.disconnect(true);
                }
            });
        } catch (socketError) {
            console.warn('Socket disconnect error:', socketError.message);
        }

        res.json({
            success: true,
            message: 'Hesap donduruldu'
        });
    } catch (error) {
        console.error('Deactivate account error:', error);
        res.status(500).json({
            success: false,
            message: 'Hesap dondurulurken hata oluştu'
        });
    }
};

// Hard delete account
exports.deleteAccount = async (req, res) => {
    try {
        const { password } = req.body;
        if (!password) {
            return res.status(400).json({
                success: false,
                message: 'Şifre gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({
                success: false,
                message: 'Şifre hatalı'
            });
        }

        // Delete avatar file if exists
        if (user.avatar_url) {
            const filePath = path.join(__dirname, '../../uploads', user.avatar_url);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
        }

        await User.destroy({ where: { id: req.userId } });

        try {
            const io = getIO();
            io.sockets.sockets.forEach(sock => {
                if (sock.userId === req.userId) {
                    sock.disconnect(true);
                }
            });
        } catch (socketError) {
            console.warn('Socket disconnect error:', socketError.message);
        }

        res.json({
            success: true,
            message: 'Hesap silindi'
        });
    } catch (error) {
        console.error('Delete account error:', error);
        res.status(500).json({
            success: false,
            message: 'Hesap silinirken hata oluştu'
        });
    }
};

// Get audit logs for current user
exports.getAuditLogs = async (req, res) => {
    try {
        const limit = Math.min(parseInt(req.query.limit || '50', 10), 200);
        const logs = await AuditLog.findAll({
            where: { user_id: req.userId },
            order: [['created_at', 'DESC']],
            limit
        });

        const parseMeta = (raw) => {
            if (!raw) return null;
            try { return JSON.parse(raw); } catch (error) { return raw; }
        };

        res.json({
            success: true,
            data: logs.map(log => ({
                id: log.id,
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

// Get active warnings for current user
exports.getMyWarnings = async (req, res) => {
    try {
        const warnings = await UserWarning.findAll({
            where: {
                user_id: req.userId,
                is_active: true,
                [Op.or]: [
                    { expires_at: null },
                    { expires_at: { [Op.gt]: new Date() } }
                ]
            },
            order: [['created_at', 'DESC']]
        });

        res.json({ success: true, data: warnings });
    } catch (error) {
        console.error('Get warnings error:', error);
        res.status(500).json({ success: false, message: 'Uyarılar alınamadı' });
    }
};

// Dismiss warning for current user
exports.dismissMyWarning = async (req, res) => {
    try {
        const { warningId } = req.params;
        const warning = await UserWarning.findOne({
            where: { id: warningId, user_id: req.userId, is_active: true }
        });

        if (!warning) {
            return res.status(404).json({ success: false, message: 'Uyarı bulunamadı' });
        }

        await warning.update({
            is_active: false,
            dismissed_at: new Date(),
            dismissed_by: req.userId
        });

        res.json({ success: true, message: 'Uyarı kapatıldı' });
    } catch (error) {
        console.error('Dismiss warning error:', error);
        res.status(500).json({ success: false, message: 'Uyarı kapatılamadı' });
    }
};

// Mark announcement as read for current user
exports.markAnnouncementRead = async (req, res) => {
    try {
        const { id } = req.params;

        const [updated] = await Notification.update({
            is_read: true,
            read_at: new Date()
        }, {
            where: {
                user_id: req.userId,
                announcement_id: id,
                is_read: false
            }
        });

        res.json({
            success: true,
            updated
        });
    } catch (error) {
        console.error('Mark announcement read error:', error);
        res.status(500).json({ success: false, message: 'Duyuru okunma kaydı yapılamadı' });
    }
};
