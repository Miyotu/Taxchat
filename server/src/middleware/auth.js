const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const { User, UserSession, UserSettings, UserIpRule } = require('../models');

const { banMessage, clearExpiredBan, isBanActive } = require('../utils/accountState');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-key';
// One password check covers the few critical admin actions for this long.
const ADMIN_REAUTH_MINUTES = parseInt(process.env.ADMIN_REAUTH_MINUTES || '720', 10);

const normalizeIp = (ip) => {
    if (!ip) return '';
    return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
};

exports.authenticate = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return res.status(401).json({
                success: false,
                message: 'Yetkilendirme gerekli'
            });
        }

        const token = authHeader.split(' ')[1];

        const decoded = jwt.verify(token, JWT_SECRET);
        
        const user = await User.findByPk(decoded.userId);

        if (!user) {
            return res.status(401).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        if (isBanActive(user)) {
            return res.status(401).json({ success: false, code: 'ACCOUNT_BANNED', message: banMessage(user) });
        }
        await clearExpiredBan(user);

        if (!user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Hesap devre dışı'
            });
        }

        // Validate session
        let session = null;
        if (decoded.sid) {
            session = await UserSession.findOne({
                where: { user_id: user.id, session_id: decoded.sid, is_active: true }
            });
        } else {
            const sessions = await UserSession.findAll({
                where: { user_id: user.id, is_active: true }
            });
            for (const s of sessions) {
                const match = await bcrypt.compare(token, s.token_hash);
                if (match) {
                    session = s;
                    break;
                }
            }
        }

        if (!session) {
            return res.status(401).json({
                success: false,
                message: 'Oturum geçersiz'
            });
        }

        if (session.expires_at && new Date(session.expires_at) < new Date()) {
            await session.update({ is_active: false });
            return res.status(401).json({
                success: false,
                message: 'Oturum süresi doldu',
                code: 'SESSION_EXPIRED'
            });
        }

        // Update last activity
        try {
            await session.update({ last_activity: new Date(), ip_address: req.ip });
        } catch (updateError) {
            console.warn('Session activity update failed:', updateError.message);
        }

        // IP allow/block list enforcement + trusted device
        try {
            const settings = await UserSettings.findOne({ where: { user_id: user.id } });
            if (settings?.ip_allowlist_enabled || settings?.ip_blocklist_enabled) {
                const ip = normalizeIp(req.ip);
                const deviceId = session?.device_id || req.headers['x-device-id'];

                if (settings.ip_blocklist_enabled) {
                    const blocked = await UserIpRule.findOne({
                        where: {
                            user_id: user.id,
                            rule_type: 'block',
                            [Op.or]: [
                                { ip_address: ip },
                                deviceId ? { device_id: deviceId } : null
                            ].filter(Boolean)
                        }
                    });
                    if (blocked) {
                        return res.status(403).json({
                            success: false,
                                message: 'Bu IP/cihaz engellendi'
                        });
                    }
                }

                if (settings.ip_allowlist_enabled) {
                    const allowCount = await UserIpRule.count({
                        where: { user_id: user.id, rule_type: 'allow' }
                    });
                    if (allowCount > 0) {
                        const allowed = await UserIpRule.findOne({
                            where: {
                                user_id: user.id,
                                rule_type: 'allow',
                                [Op.or]: [
                                    { ip_address: ip },
                                    deviceId ? { device_id: deviceId } : null
                                ].filter(Boolean)
                            }
                        });
                        if (!allowed) {
                            return res.status(403).json({
                                success: false,
                                message: 'Bu IP/cihaz izinli değil'
                            });
                        }
                    }
                }
            }

            if (settings?.require_trusted_devices) {
                const trustedCount = await UserSession.count({
                    where: { user_id: user.id, is_trusted: true }
                });
                if (trustedCount > 0 && !session.is_trusted) {
                    return res.status(403).json({
                        success: false,
                        message: 'Bu cihaz onaylı değil'
                    });
                }
            }
        } catch (ipError) {
            console.warn('IP rule check failed:', ipError.message);
        }

        req.userId = user.id;
        req.user = user;
        req.session = session;

        next();
    } catch (error) {
        if (error.name === 'TokenExpiredError') {
            return res.status(401).json({
                success: false,
                message: 'Oturum süresi doldu',
                code: 'TOKEN_EXPIRED'
            });
        }

        if (error.name === 'JsonWebTokenError') {
            return res.status(401).json({
                success: false,
                message: 'Geçersiz token'
            });
        }

        console.error('Auth error:', error);
        res.status(500).json({
            success: false,
            message: 'Yetkilendirme hatası'
        });
    }
};

exports.requireRecentReauth = async (req, res, next) => {
    try {
        if (!req.session) {
            return res.status(401).json({
                success: false,
                message: 'Yeniden doğrulama gerekli',
                code: 'REAUTH_REQUIRED'
            });
        }

        const lastReauth = req.session.reauthenticated_at;
        if (!lastReauth) {
            return res.status(401).json({
                success: false,
                message: 'Yeniden doğrulama gerekli',
                code: 'REAUTH_REQUIRED'
            });
        }

        const lastTime = new Date(lastReauth).getTime();
        const now = Date.now();
        if (!Number.isFinite(lastTime) || now - lastTime > ADMIN_REAUTH_MINUTES * 60 * 1000) {
            return res.status(401).json({
                success: false,
                message: 'Yeniden doğrulama süresi doldu',
                code: 'REAUTH_REQUIRED'
            });
        }

        next();
    } catch (error) {
        console.error('Reauth middleware error:', error);
        res.status(500).json({
            success: false,
            message: 'Yeniden doğrulama kontrolü başarısız'
        });
    }
};

exports.optionalAuth = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            return next();
        }

        const token = authHeader.split(' ')[1];
        const decoded = jwt.verify(token, JWT_SECRET);
        
        const user = await User.findByPk(decoded.userId);

        if (user && user.is_active) {
            req.userId = user.id;
            req.user = user;
        }

        next();
    } catch (error) {
        // Ignore auth errors for optional auth
        next();
    }
};
