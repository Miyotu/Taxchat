const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { User, UserSettings, UserSession, WebauthnCredential, WebauthnChallenge } = require('../models');
const { validatePasswordStrength } = require('../utils/password');
const { verifyTotp, verifyBackupCode } = require('../utils/twoFactor');
const { createTokenPair, hashToken } = require('../utils/securityTokens');
const { banMessage, clearExpiredBan, isBanActive } = require('../utils/accountState');
const {
    createCaptcha,
    verifyCaptcha,
    verifyCaptchaDetailed,
    isEnabled: isCaptchaEnabled
} = require('../utils/captcha');
const { checkLock, recordFailure, resetAttempts, shouldRequireCaptcha } = require('../utils/authThrottle');
const { logAuditFromRequest } = require('../utils/audit');
const { redact } = require('../utils/redact');
const {
    isConfigured: isMailerConfigured,
    sendVerificationEmail,
    sendRegistrationCodeEmail,
    sendPasswordResetEmail
} = require('../utils/mailer');
const { validateBirthDate, isDisposableEmail } = require('../utils/registrationPolicy');
const {
    buildRegistrationOptions,
    buildAuthenticationOptions,
    verifyRegistration,
    verifyAuthentication,
    bufferToBase64url,
    base64urlToBuffer
} = require('../utils/webauthn');
const {
    resolveSessionMinutes,
    buildSessionExpiry,
    createRefreshTokenPair,
    deriveNextRefreshToken
} = require('../utils/sessionLifetime');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-key';
const JWT_ACCESS_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN || '15m';
const JWT_SOCKET_EXPIRES_IN = process.env.JWT_SOCKET_EXPIRES_IN || '5m';
const TWO_FACTOR_TOKEN_EXPIRES_IN = process.env.TWO_FACTOR_TOKEN_EXPIRES_IN || '5m';
const MAX_FAILED_LOGIN_ATTEMPTS = parseInt(process.env.MAX_FAILED_LOGIN_ATTEMPTS || '5', 10);
const LOCKOUT_MINUTES = parseInt(process.env.LOCKOUT_MINUTES || '15', 10);
const EMAIL_VERIFY_HOURS = parseInt(process.env.EMAIL_VERIFY_HOURS || '24', 10);
const PASSWORD_RESET_MINUTES = parseInt(process.env.PASSWORD_RESET_MINUTES || '60', 10);
const DEVICE_APPROVAL_MINUTES = parseInt(process.env.DEVICE_APPROVAL_MINUTES || '15', 10);
const CAPTCHA_ALWAYS_ON = process.env.CAPTCHA_ALWAYS_ON === 'true';
const WEBAUTHN_CHALLENGE_MINUTES = parseInt(process.env.WEBAUTHN_CHALLENGE_MINUTES || '5', 10);
const EXPOSE_DEBUG_TOKENS = process.env.EXPOSE_DEBUG_TOKENS === 'true';
const LOG_DEBUG_TOKENS = process.env.NODE_ENV !== 'production';
const REGISTRATION_CODE_MINUTES = parseInt(process.env.REGISTRATION_CODE_MINUTES || '10', 10);
const REGISTRATION_TOKEN_MINUTES = parseInt(process.env.REGISTRATION_TOKEN_MINUTES || '30', 10);
const UNDERAGE_COOKIE_NAME = 'aethrowire_age_blocked';
const UNDERAGE_COOKIE_MAX_AGE_MS = 10 * 365 * 24 * 60 * 60 * 1000;

const normalizeEmailAddress = (value) => String(value || '').trim().toLowerCase();

const hasCookie = (req, name, expectedValue = '1') => String(req.headers.cookie || '')
    .split(';')
    .map((part) => part.trim())
    .some((part) => part === `${name}=${expectedValue}`);

const respondWithUnderageBlock = (req, res, message) => {
    res.cookie(UNDERAGE_COOKIE_NAME, '1', {
        maxAge: UNDERAGE_COOKIE_MAX_AGE_MS,
        httpOnly: false,
        secure: req.secure || process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/'
    });
    return res.status(403).json({
        success: false,
        code: 'UNDERAGE_BLOCKED',
        message: message || 'Yaşınız kayıt olmak için uygun değil'
    });
};

const enforceRegistrationEmailPolicy = (req, res) => {
    if (hasCookie(req, UNDERAGE_COOKIE_NAME)) {
        respondWithUnderageBlock(req, res, 'Yaşınız kayıt olmak için uygun değil');
        return null;
    }

    const email = normalizeEmailAddress(req.body.email);
    if (isDisposableEmail(email)) {
        res.status(400).json({
            success: false,
            code: 'DISPOSABLE_EMAIL',
            message: 'Geçici e-posta adresleriyle kayıt olunamaz. Lütfen sürekli kullandığınız e-posta adresinizi girin.'
        });
        return null;
    }

    return { email };
};

const enforceRegistrationPolicy = (req, res) => {
    const emailPolicy = enforceRegistrationEmailPolicy(req, res);
    if (!emailPolicy) return null;

    const birthDateResult = validateBirthDate(req.body.birthDate);
    if (!birthDateResult.valid) {
        if (birthDateResult.underage) {
            respondWithUnderageBlock(req, res, birthDateResult.message);
        } else {
            res.status(400).json({
                success: false,
                code: 'BIRTH_DATE_INVALID',
                message: birthDateResult.message
            });
        }
        return null;
    }

    return { email: emailPolicy.email, birthDate: birthDateResult.normalized };
};

const getCaptchaFailureMessage = (result) => {
    const codes = result?.errorCodes || [];
    if (codes.includes('missing-input-response')) {
        return 'Lütfen hCaptcha doğrulamasını tamamlayın.';
    }
    if (codes.includes('expired-input-response') || codes.includes('already-seen-response')) {
        return 'hCaptcha doğrulamasının süresi doldu. Lütfen yeniden doğrulayın.';
    }
    if (codes.includes('invalid-input-secret')) {
        return 'hCaptcha gizli anahtarı geçersiz. Sunucu yapılandırmasını kontrol edin.';
    }
    if (codes.includes('sitekey-secret-mismatch')) {
        return 'hCaptcha site key ve secret key aynı hesaba ait değil.';
    }
    if (codes.includes('invalid-input-response')) {
        return 'hCaptcha doğrulaması reddedildi. Alan adı izinlerini kontrol edin.';
    }
    if (codes.includes('siteverify-unavailable')) {
        return 'hCaptcha servisine şu anda ulaşılamıyor. Lütfen tekrar deneyin.';
    }
    return 'Doğrulama başarısız. Lütfen hCaptcha kutusunu yeniden işaretleyin.';
};

const hashRegistrationCode = (email, code) => crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${normalizeEmailAddress(email)}:${String(code || '').trim()}`)
    .digest('hex');

const safeHashEqual = (left, right) => {
    const leftBuffer = Buffer.from(String(left || ''), 'hex');
    const rightBuffer = Buffer.from(String(right || ''), 'hex');
    return leftBuffer.length > 0
        && leftBuffer.length === rightBuffer.length
        && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const createRegistrationCode = () => crypto.randomInt(0, 1000000).toString().padStart(6, '0');

const createRegistrationChallenge = (email, code) => jwt.sign({
    purpose: 'registration-email-code',
    email: normalizeEmailAddress(email),
    codeHash: hashRegistrationCode(email, code)
}, JWT_SECRET, { expiresIn: `${REGISTRATION_CODE_MINUTES}m` });

const createRegistrationToken = (email) => jwt.sign({
    purpose: 'registration',
    email: normalizeEmailAddress(email),
    nonce: crypto.randomBytes(12).toString('hex')
}, JWT_SECRET, { expiresIn: `${REGISTRATION_TOKEN_MINUTES}m` });

const verifyRegistrationToken = (token, email) => {
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        return decoded?.purpose === 'registration'
            && normalizeEmailAddress(decoded.email) === normalizeEmailAddress(email);
    } catch (error) {
        return false;
    }
};

// Generate JWT token
const generateToken = (user, options = {}) => {
    const payload = {
        userId: user.id,
        username: user.username,
        email: user.email
    };
    if (options.sessionId) {
        payload.sid = options.sessionId;
    }
    if (options.extra && typeof options.extra === 'object') {
        Object.assign(payload, options.extra);
    }

    const expiresIn = options.expiresIn || JWT_ACCESS_EXPIRES_IN;
    return jwt.sign(payload, JWT_SECRET, { expiresIn });
};

const generateTwoFactorToken = (user, meta = {}) => {
    const payload = {
        userId: user.id,
        twoFactor: true,
        ...meta
    };
    return jwt.sign(payload, JWT_SECRET, { expiresIn: TWO_FACTOR_TOKEN_EXPIRES_IN });
};

const requireCaptchaForLogin = async (email, ip) => {
    if (!isCaptchaEnabled()) return false;
    if (CAPTCHA_ALWAYS_ON) return true;
    return shouldRequireCaptcha([
        { type: 'ip', identifier: ip },
        { type: 'email', identifier: email }
    ]);
};

const storeWebauthnChallenge = async (userId, type, challenge) => {
    const expiresAt = new Date(Date.now() + WEBAUTHN_CHALLENGE_MINUTES * 60 * 1000);
    await WebauthnChallenge.destroy({ where: { user_id: userId, challenge_type: type } });
    return WebauthnChallenge.create({
        user_id: userId,
        challenge_type: type,
        challenge,
        expires_at: expiresAt
    });
};

const consumeWebauthnChallenge = async (userId, type) => {
    const challenge = await WebauthnChallenge.findOne({
        where: { user_id: userId, challenge_type: type },
        order: [['created_at', 'DESC']]
    });

    if (!challenge) return null;

    if (challenge.expires_at && new Date(challenge.expires_at) < new Date()) {
        await challenge.destroy();
        return null;
    }

    await challenge.destroy();
    return challenge;
};

const isDeviceTrusted = async (userId, deviceId) => {
    if (!deviceId) return false;
    const trusted = await UserSession.findOne({
        where: { user_id: userId, device_id: deviceId, is_trusted: true }
    });
    return !!trusted;
};

const countTrustedDevices = async (userId) => {
    return UserSession.count({
        where: { user_id: userId, is_trusted: true }
    });
};

const createPendingDeviceSession = async ({
    userId,
    deviceId,
    deviceInfo,
    deviceName,
    appName,
    ipAddress,
    sessionMinutes
}) => {
    const approvalToken = createTokenPair();
    const approvalExpires = new Date(Date.now() + DEVICE_APPROVAL_MINUTES * 60 * 1000);
    const sessionId = uuidv4();

    await UserSession.create({
        user_id: userId,
        session_id: sessionId,
        token_hash: await bcrypt.hash(approvalToken.token, 5),
        device_id: deviceId,
        device_info: deviceInfo,
        device_name: deviceName,
        app_name: appName,
        ip_address: ipAddress,
        is_trusted: false,
        is_active: false,
        approval_token_hash: approvalToken.hash,
        approval_expires_at: approvalExpires,
        expires_at: buildSessionExpiry(sessionMinutes)
    });

    return { approvalToken: approvalToken.token, approvalExpires };
};

// Get captcha challenge
exports.getCaptcha = async (req, res) => {
    try {
        const captcha = createCaptcha();
        res.json({
            success: true,
            data: {
                enabled: !!captcha.enabled,
                provider: captcha.provider || null,
                siteKey: captcha.siteKey || null,
                reason: captcha.reason || null,
                developmentOnly: captcha.developmentOnly === true,
                question: captcha.question || null,
                challengeToken: captcha.challengeToken || null,
                expiresInMs: captcha.expiresInMs || null
            }
        });
    } catch (error) {
        console.error('Captcha error:', error);
        res.status(500).json({
            success: false,
            message: 'Doğrulama oluşturulamadı'
        });
    }
};

// Send the six-digit code used before account creation.
exports.sendRegistrationEmailCode = async (req, res) => {
    try {
        const registrationPolicy = enforceRegistrationEmailPolicy(req, res);
        if (!registrationPolicy) return;
        const { email } = registrationPolicy;

        if (!isMailerConfigured()) {
            return res.status(503).json({
                success: false,
                code: 'MAIL_NOT_CONFIGURED',
                message: 'E-posta servisi henüz yapılandırılmamış. Lütfen daha sonra tekrar deneyin.'
            });
        }

        const [ipLock, emailLock] = await Promise.all([
            checkLock('ip', req.ip),
            checkLock('email', email)
        ]);
        if (ipLock.locked || emailLock.locked) {
            const remainingMs = Math.max(ipLock.remainingMs || 0, emailLock.remainingMs || 0);
            return res.status(429).json({
                success: false,
                message: `Çok fazla deneme. Lütfen ${Math.max(1, Math.ceil(remainingMs / 60000))} dk sonra tekrar deneyin.`
            });
        }

        if (isCaptchaEnabled()) {
            const captchaResult = await verifyCaptchaDetailed(
                req.body.captchaToken,
                req.ip,
                req.body.captchaAnswer
            );
            if (!captchaResult.success) {
                await Promise.all([
                    recordFailure('ip', req.ip),
                    recordFailure('email', email)
                ]);
                return res.status(400).json({
                    success: false,
                    code: 'CAPTCHA_INVALID',
                    message: getCaptchaFailureMessage(captchaResult)
                });
            }
        }

        const existingUser = await User.findOne({ where: { email } });
        if (existingUser) {
            return res.status(409).json({
                success: false,
                code: 'EMAIL_IN_USE',
                message: 'Bu e-posta adresi zaten kullanılıyor'
            });
        }

        const code = createRegistrationCode();
        const verificationId = createRegistrationChallenge(email, code);
        const delivery = await sendRegistrationCodeEmail(email, code);
        if (!delivery?.sent) {
            return res.status(503).json({
                success: false,
                code: 'MAIL_DELIVERY_FAILED',
                message: 'Doğrulama e-postası şu anda gönderilemedi. Lütfen daha sonra tekrar deneyin.'
            });
        }

        await resetAttempts('ip', req.ip);
        res.json({
            success: true,
            message: 'Doğrulama kodu e-posta adresinize gönderildi',
            data: {
                verificationId,
                expiresInSeconds: REGISTRATION_CODE_MINUTES * 60
            }
        });
    } catch (error) {
        console.error('Registration email send error:', error);
        res.status(500).json({
            success: false,
            message: 'Doğrulama kodu gönderilemedi'
        });
    }
};

// Verify the emailed code and mint a short-lived token for the final register call.
exports.verifyRegistrationEmailCode = async (req, res) => {
    try {
        const registrationPolicy = enforceRegistrationEmailPolicy(req, res);
        if (!registrationPolicy) return;
        const { email } = registrationPolicy;
        const code = String(req.body.code || '').trim();
        const { verificationId } = req.body;

        const [ipLock, emailLock] = await Promise.all([
            checkLock('ip', req.ip),
            checkLock('email', email)
        ]);
        if (ipLock.locked || emailLock.locked) {
            const remainingMs = Math.max(ipLock.remainingMs || 0, emailLock.remainingMs || 0);
            return res.status(429).json({
                success: false,
                message: `Çok fazla hatalı kod girildi. ${Math.max(1, Math.ceil(remainingMs / 60000))} dk sonra tekrar deneyin.`
            });
        }

        let challenge = null;
        try {
            challenge = jwt.verify(verificationId, JWT_SECRET);
        } catch (error) {
            challenge = null;
        }

        const valid = challenge?.purpose === 'registration-email-code'
            && normalizeEmailAddress(challenge.email) === email
            && safeHashEqual(challenge.codeHash, hashRegistrationCode(email, code));

        if (!valid) {
            await Promise.all([
                recordFailure('ip', req.ip),
                recordFailure('email', email)
            ]);
            return res.status(400).json({
                success: false,
                code: 'REGISTRATION_CODE_INVALID',
                message: 'Kod hatalı veya süresi dolmuş'
            });
        }

        await Promise.all([
            resetAttempts('ip', req.ip),
            resetAttempts('email', email)
        ]);

        res.json({
            success: true,
            message: 'E-posta adresi doğrulandı',
            data: {
                registrationToken: createRegistrationToken(email),
                expiresInSeconds: REGISTRATION_TOKEN_MINUTES * 60
            }
        });
    } catch (error) {
        console.error('Registration email verify error:', error);
        res.status(500).json({
            success: false,
            message: 'Doğrulama tamamlanamadı'
        });
    }
};

// Check whether a username can be used before the final registration step.
exports.checkUsernameAvailability = async (req, res) => {
    try {
        const username = String(req.query.username || '').trim();
        const existingUser = await User.findOne({
            where: { username },
            attributes: ['id']
        });

        res.set('Cache-Control', 'no-store');
        return res.json({
            success: true,
            data: { available: !existingUser }
        });
    } catch (error) {
        console.error('Username availability error:', error);
        return res.status(500).json({
            success: false,
            message: 'Kullanıcı adı şu anda kontrol edilemedi'
        });
    }
};

// Register
exports.register = async (req, res) => {
    try {
        const { username, password, displayName, registrationToken } = req.body;
        const registrationPolicy = enforceRegistrationPolicy(req, res);
        if (!registrationPolicy) return;
        const { email, birthDate } = registrationPolicy;

        const ipLock = await checkLock('ip', req.ip);
        if (ipLock.locked) {
            const remainingMin = Math.ceil(ipLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Çok fazla deneme. Lütfen ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        if (!verifyRegistrationToken(registrationToken, email)) {
            await recordFailure('ip', req.ip);
            return res.status(400).json({
                success: false,
                code: 'EMAIL_VERIFICATION_REQUIRED',
                message: 'E-posta doğrulaması geçersiz veya süresi dolmuş'
            });
        }

        // Check if user exists
        const existingUser = await User.findOne({
            where: { 
                [require('sequelize').Op.or]: [{ email }, { username }] 
            }
        });

        if (existingUser) {
            await recordFailure('ip', req.ip);
            const emailInUse = existingUser.email === email;
            return res.status(400).json({
                success: false,
                code: emailInUse ? 'EMAIL_IN_USE' : 'USERNAME_TAKEN',
                message: emailInUse
                    ? 'Bu e-posta adresi zaten kullanılıyor' 
                    : 'Bu kullanıcı adı zaten kullanılıyor'
            });
        }

        const strength = validatePasswordStrength(password);
        if (!strength.valid) {
            return res.status(400).json({
                success: false,
                message: strength.message
            });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // Create user
        const user = await User.create({
            username,
            email,
            date_of_birth: birthDate,
            password_hash: passwordHash,
            display_name: displayName || username,
            email_verified_at: new Date()
        });

        // Create default settings
        await UserSettings.create({
            user_id: user.id,
            theme: 'dark',
            language: 'tr'
        });

        // Automatic badges (e.g. Beta Kullanıcısı while sign-ups are open for it)
        try {
            await require('../utils/badges').grantAutoBadgesToNewUser(user.id);
        } catch (badgeError) {
            console.error('Auto badge grant failed:', badgeError.message);
        }

        // Generate token and session
        const sessionId = uuidv4();
        const sessionMinutes = resolveSessionMinutes();
        const token = generateToken(user, { sessionId });
        const refresh = createRefreshTokenPair(sessionMinutes);

        const deviceName = req.body.deviceName || null;
        const appName = req.body.appName || null;
        const deviceId = req.body.deviceId || null;
        const deviceInfo = req.headers['user-agent'] || null;

        await UserSession.create({
            user_id: user.id,
            session_id: sessionId,
            token_hash: await bcrypt.hash(token, 5),
            refresh_token_hash: refresh.refreshTokenHash,
            refresh_expires_at: refresh.refreshExpiresAt,
            reauthenticated_at: new Date(),
            device_id: deviceId,
            device_info: deviceInfo,
            device_name: deviceName,
            app_name: appName,
            ip_address: req.ip,
            expires_at: buildSessionExpiry(sessionMinutes)
        });

        await resetAttempts('ip', req.ip);
        await resetAttempts('email', email);

        await logAuditFromRequest(req, 'auth.register', {
            targetType: 'user',
            targetId: user.id
        });

        res.status(201).json({
            success: true,
            message: 'Kayıt başarılı',
            data: {
                user: user.toPublicJSON(),
                token,
                refreshToken: refresh.refreshToken,
                refreshExpiresAt: refresh.refreshExpiresAt
            }
        });
    } catch (error) {
        if (error?.name === 'SequelizeUniqueConstraintError') {
            const conflictPaths = [
                ...Object.keys(error.fields || {}),
                ...(error.errors || []).map((item) => item.path)
            ].filter(Boolean);
            const usernameTaken = conflictPaths.some((path) => String(path).includes('username'));
            return res.status(409).json({
                success: false,
                code: usernameTaken ? 'USERNAME_TAKEN' : 'EMAIL_IN_USE',
                message: usernameTaken
                    ? 'Bu kullanıcı adı zaten kullanılıyor'
                    : 'Bu e-posta adresi zaten kullanılıyor'
            });
        }
        console.error('Register error:', error);
        res.status(500).json({
            success: false,
            message: 'Kayıt sırasında bir hata oluştu'
        });
    }
};

// Login
exports.login = async (req, res) => {
    try {
        const { email, password } = req.body;

        const ipLock = await checkLock('ip', req.ip);
        if (ipLock.locked) {
            const remainingMin = Math.ceil(ipLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Çok fazla deneme. Lütfen ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        const emailLock = await checkLock('email', email);
        if (emailLock.locked) {
            const remainingMin = Math.ceil(emailLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Bu hesap için çok fazla deneme yapıldı. ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        const captchaRequired = await requireCaptchaForLogin(email, req.ip);
        if (captchaRequired) {
            const { captchaToken, captchaAnswer } = req.body;
            const captchaValid = await verifyCaptcha(captchaToken, req.ip, captchaAnswer);
            if (!captchaValid) {
                await recordFailure('ip', req.ip);
                await recordFailure('email', email);
                return res.status(400).json({
                    success: false,
                    message: 'Doğrulama gerekli',
                    code: 'CAPTCHA_REQUIRED'
                });
            }
        }

        // Find user
        const user = await User.findOne({ where: { email } });

        if (!user) {
            await recordFailure('ip', req.ip);
            await recordFailure('email', email);
            return res.status(401).json({
                success: false,
                message: 'E-posta veya şifre hatalı'
            });
        }

        if (isBanActive(user)) {
            return res.status(403).json({ success: false, code: 'ACCOUNT_BANNED', message: banMessage(user) });
        }
        await clearExpiredBan(user);

        // Check if account is active
        if (!user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Hesabınız devre dışı bırakılmış'
            });
        }

        if (user.locked_until && new Date(user.locked_until) > new Date()) {
            const remainingMs = new Date(user.locked_until) - new Date();
            const remainingMin = Math.ceil(remainingMs / (60 * 1000));
            return res.status(423).json({
                success: false,
                message: `Hesap geçici olarak kilitlendi. Lütfen ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        // Verify password
        const isMatch = await bcrypt.compare(password, user.password_hash);

        if (!isMatch) {
            const failedAttempts = (user.failed_login_attempts || 0) + 1;
            const updateData = {
                failed_login_attempts: failedAttempts,
                last_failed_login_at: new Date()
            };
            if (failedAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
                updateData.locked_until = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000);
            }
            await user.update(updateData);

            if (failedAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
                return res.status(423).json({
                    success: false,
                    message: `Çok fazla hatalı deneme. Hesap ${LOCKOUT_MINUTES} dk kilitlendi.`
                });
            }
            await recordFailure('ip', req.ip);
            await recordFailure('email', email);
            return res.status(401).json({
                success: false,
                message: 'E-posta veya şifre hatalı'
            });
        }

        const deviceInfo = req.headers['user-agent'] || null;
        const deviceName = req.body.deviceName || null;
        const appName = req.body.appName || null;
        const deviceId = req.body.deviceId || null;

        if (user.two_factor_enabled && user.two_factor_secret) {
            await user.update({
                failed_login_attempts: 0,
                locked_until: null,
                last_failed_login_at: null
            });
            await resetAttempts('ip', req.ip);
            await resetAttempts('email', email);

            const twoFactorToken = generateTwoFactorToken(user, {
                deviceInfo,
                deviceName,
                appName,
                deviceId
            });

            return res.json({
                success: true,
                message: '2FA doğrulaması gerekli',
                data: {
                    twoFactorRequired: true,
                    twoFactorToken
                }
            });
        }

        // Get settings for session timeout
        const settings = await UserSettings.findOne({ where: { user_id: user.id } });
        const sessionMinutes = resolveSessionMinutes(settings);

        const requireTrustedDevices = !!settings?.require_trusted_devices;
        const trustedCount = requireTrustedDevices ? await countTrustedDevices(user.id) : 0;
        const deviceTrusted = await isDeviceTrusted(user.id, deviceId);

        if (requireTrustedDevices && trustedCount > 0 && !deviceTrusted) {
            await user.update({
                failed_login_attempts: 0,
                locked_until: null,
                last_failed_login_at: null
            });
            await resetAttempts('ip', req.ip);
            await resetAttempts('email', email);

            const pending = await createPendingDeviceSession({
                userId: user.id,
                deviceId,
                deviceInfo,
                deviceName,
                appName,
                ipAddress: req.ip,
                sessionMinutes
            });

            return res.json({
                success: true,
                message: 'Yeni cihaz onayı gerekli',
                data: {
                    deviceApprovalRequired: true,
                    approvalToken: pending.approvalToken,
                    expiresAt: pending.approvalExpires
                }
            });
        }

        const sessionId = uuidv4();
        const token = generateToken(user, { sessionId });
        const refresh = createRefreshTokenPair(sessionMinutes);
        const markTrusted = deviceTrusted || (requireTrustedDevices && trustedCount === 0);

        // Update user status and reset lockout counters
        await user.update({
            status: 'online',
            last_seen: new Date(),
            failed_login_attempts: 0,
            locked_until: null,
            last_failed_login_at: null
        });

        // Create session
        await UserSession.create({
            user_id: user.id,
            session_id: sessionId,
            token_hash: await bcrypt.hash(token, 5),
            refresh_token_hash: refresh.refreshTokenHash,
            refresh_expires_at: refresh.refreshExpiresAt,
            reauthenticated_at: new Date(),
            device_id: deviceId,
            device_info: deviceInfo,
            device_name: deviceName,
            app_name: appName,
            ip_address: req.ip,
            is_trusted: markTrusted,
            expires_at: buildSessionExpiry(sessionMinutes)
        });

        await resetAttempts('ip', req.ip);
        await resetAttempts('email', email);

        res.json({
            success: true,
            message: 'Giriş başarılı',
            data: {
                user: user.toPublicJSON(),
                settings: settings ? {
                    theme: settings.theme,
                    language: settings.language,
                    notificationsEnabled: settings.notifications_enabled,
                    notificationSound: settings.notification_sound
                } : null,
                token,
                refreshToken: refresh.refreshToken,
                refreshExpiresAt: refresh.refreshExpiresAt
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({
            success: false,
            message: 'Giriş sırasında bir hata oluştu'
        });
    }
};

// Logout
exports.logout = async (req, res) => {
    try {
        const token = req.headers.authorization?.split(' ')[1];
        
        if (req.userId) {
            // Invalidate only current session
            if (token) {
                try {
                    const decoded = jwt.verify(token, JWT_SECRET, { ignoreExpiration: true });
                    if (decoded?.sid) {
                        await UserSession.update(
                            { is_active: false, refresh_token_hash: null, refresh_expires_at: null },
                            { where: { user_id: req.userId, session_id: decoded.sid } }
                        );
                    } else {
                        const sessions = await UserSession.findAll({
                            where: { user_id: req.userId, is_active: true }
                        });
                        for (const session of sessions) {
                            const match = await bcrypt.compare(token, session.token_hash);
                            if (match) {
                                await session.update({ is_active: false, refresh_token_hash: null, refresh_expires_at: null });
                                break;
                            }
                        }
                    }
                } catch (decodeError) {
                    console.warn('Logout token decode error:', decodeError.message);
                }
            }

            // Update user status only if no active sessions remain
            const activeCount = await UserSession.count({
                where: { user_id: req.userId, is_active: true }
            });
            if (activeCount === 0) {
                await User.update(
                    { status: 'offline', last_seen: new Date() },
                    { where: { id: req.userId } }
                );
            }
        }

        res.json({
            success: true,
            message: 'Çıkış başarılı'
        });
    } catch (error) {
        console.error('Logout error:', error);
        res.status(500).json({
            success: false,
            message: 'Çıkış sırasında bir hata oluştu'
        });
    }
};

// Refresh token
exports.refreshToken = async (req, res) => {
    try {
        const { refreshToken } = req.body;

        if (!refreshToken) {
            return res.status(401).json({
                success: false,
                message: 'Refresh token gerekli'
            });
        }

        const refreshHash = hashToken(refreshToken);
        let session = await UserSession.findOne({
            where: { refresh_token_hash: refreshHash, is_active: true }
        });
        let next = session && deriveNextRefreshToken(session.session_id, refreshToken);

        if (!session) {
            // The client may never have received the token that replaced this one.
            // It stays valid until that replacement is used.
            session = await UserSession.findOne({
                where: { previous_refresh_token_hash: refreshHash, is_active: true }
            });
            next = session && deriveNextRefreshToken(session.session_id, refreshToken);
            if (session && next.hash !== session.refresh_token_hash) session = null;
        }

        if (!session) {
            return res.status(401).json({
                success: false,
                message: 'Oturum geçersiz'
            });
        }

        if (session.refresh_expires_at && new Date(session.refresh_expires_at) < new Date()) {
            await session.update({ is_active: false });
            return res.status(401).json({
                success: false,
                message: 'Refresh token süresi doldu'
            });
        }

        const user = await User.findByPk(session.user_id);
        if (!user || !user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Geçersiz kullanıcı'
            });
        }

        if (session.expires_at && new Date(session.expires_at) < new Date()) {
            await session.update({ is_active: false });
            return res.status(401).json({
                success: false,
                message: 'Oturum süresi doldu'
            });
        }

        const settings = await UserSettings.findOne({ where: { user_id: user.id } });
        const sessionMinutes = resolveSessionMinutes(settings);
        const newToken = generateToken(user, { sessionId: session.session_id });
        const expiresAt = buildSessionExpiry(sessionMinutes);

        await session.update({
            token_hash: await bcrypt.hash(newToken, 5),
            previous_refresh_token_hash: refreshHash,
            refresh_token_hash: next.hash,
            refresh_expires_at: expiresAt,
            refresh_rotated_at: new Date(),
            expires_at: expiresAt,
            last_activity: new Date()
        });

        res.json({
            success: true,
            data: {
                token: newToken,
                refreshToken: next.token,
                refreshExpiresAt: expiresAt
            }
        });
    } catch (error) {
        console.error('Refresh token error:', error);
        res.status(503).json({
            success: false,
            message: 'Oturum şu anda yenilenemiyor. Lütfen bağlantınızı kontrol edip tekrar deneyin.'
        });
    }
};

// Verify two-factor code and complete login
exports.verifyTwoFactor = async (req, res) => {
    try {
        const { twoFactorToken, code } = req.body;

        if (!twoFactorToken || !code) {
            return res.status(400).json({
                success: false,
                message: '2FA token ve kod gerekli'
            });
        }

        let decoded;
        try {
            decoded = jwt.verify(twoFactorToken, JWT_SECRET);
        } catch (tokenError) {
            return res.status(401).json({
                success: false,
                message: '2FA token geçersiz veya süresi doldu'
            });
        }

        if (!decoded?.twoFactor) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz 2FA token'
            });
        }

        const user = await User.findByPk(decoded.userId);
        if (!user || !user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Kullanıcı doğrulanamadı'
            });
        }

        if (!user.two_factor_enabled || !user.two_factor_secret) {
            return res.status(400).json({
                success: false,
                message: '2FA etkin değil'
            });
        }

        let valid = verifyTotp(user.two_factor_secret, code);
        let usedBackup = false;
        let remainingCodes = null;

        if (!valid) {
            const backupCheck = await verifyBackupCode(code, user.two_factor_backup_codes);
            if (backupCheck.valid) {
                valid = true;
                usedBackup = true;
                remainingCodes = backupCheck.remaining;
            }
        }

        if (!valid) {
            return res.status(400).json({
                success: false,
                message: 'Doğrulama kodu hatalı'
            });
        }

        if (usedBackup) {
            await user.update({
                two_factor_backup_codes: JSON.stringify(remainingCodes || [])
            });
        }

        const settings = await UserSettings.findOne({ where: { user_id: user.id } });
        const sessionMinutes = resolveSessionMinutes(settings);
        const deviceId = decoded.deviceId || null;
        const deviceInfo = decoded.deviceInfo || req.headers['user-agent'] || null;
        const deviceName = decoded.deviceName || null;
        const appName = decoded.appName || null;

        const requireTrustedDevices = !!settings?.require_trusted_devices;
        const trustedCount = requireTrustedDevices ? await countTrustedDevices(user.id) : 0;
        const deviceTrusted = await isDeviceTrusted(user.id, deviceId);

        if (requireTrustedDevices && trustedCount > 0 && !deviceTrusted) {
            await user.update({
                failed_login_attempts: 0,
                locked_until: null,
                last_failed_login_at: null
            });

            const pending = await createPendingDeviceSession({
                userId: user.id,
                deviceId,
                deviceInfo,
                deviceName,
                appName,
                ipAddress: req.ip,
                sessionMinutes
            });

            return res.json({
                success: true,
                message: 'Yeni cihaz onayı gerekli',
                data: {
                    deviceApprovalRequired: true,
                    approvalToken: pending.approvalToken,
                    expiresAt: pending.approvalExpires,
                    usedBackupCode: usedBackup
                }
            });
        }

        const sessionId = uuidv4();
        const token = generateToken(user, { sessionId });
        const refresh = createRefreshTokenPair(sessionMinutes);
        const markTrusted = deviceTrusted || (requireTrustedDevices && trustedCount === 0);

        await user.update({
            status: 'online',
            last_seen: new Date(),
            failed_login_attempts: 0,
            locked_until: null,
            last_failed_login_at: null
        });

        await UserSession.create({
            user_id: user.id,
            session_id: sessionId,
            token_hash: await bcrypt.hash(token, 5),
            refresh_token_hash: refresh.refreshTokenHash,
            refresh_expires_at: refresh.refreshExpiresAt,
            reauthenticated_at: new Date(),
            device_id: deviceId,
            device_info: deviceInfo,
            device_name: deviceName,
            app_name: appName,
            ip_address: req.ip,
            is_trusted: markTrusted,
            expires_at: buildSessionExpiry(sessionMinutes)
        });

        res.json({
            success: true,
            message: 'Giriş başarılı',
            data: {
                user: user.toPublicJSON(),
                settings: settings ? {
                    theme: settings.theme,
                    language: settings.language,
                    notificationsEnabled: settings.notifications_enabled,
                    notificationSound: settings.notification_sound
                } : null,
                token,
                refreshToken: refresh.refreshToken,
                refreshExpiresAt: refresh.refreshExpiresAt,
                usedBackupCode: usedBackup
            }
        });
    } catch (error) {
        console.error('Verify 2FA error:', error);
        res.status(500).json({
            success: false,
            message: '2FA doğrulama başarısız'
        });
    }
};

// Complete device approval flow
exports.completeDeviceApproval = async (req, res) => {
    try {
        const { approvalToken } = req.body;

        if (!approvalToken) {
            return res.status(400).json({
                success: false,
                message: 'Onay token gerekli'
            });
        }

        const tokenHash = hashToken(approvalToken);
        const session = await UserSession.findOne({
            where: { approval_token_hash: tokenHash }
        });

        if (!session) {
            return res.status(400).json({
                success: false,
                message: 'Onay isteği bulunamadı'
            });
        }

        if (session.approval_expires_at && new Date(session.approval_expires_at) < new Date()) {
            await session.destroy();
            return res.status(400).json({
                success: false,
                message: 'Onay süresi doldu'
            });
        }

        if (!session.approved_at) {
            return res.json({
                success: true,
                data: {
                    pending: true,
                    expiresAt: session.approval_expires_at
                }
            });
        }

        const user = await User.findByPk(session.user_id);
        if (!user || !user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Kullanıcı doğrulanamadı'
            });
        }

        const settings = await UserSettings.findOne({ where: { user_id: user.id } });
        const sessionMinutes = resolveSessionMinutes(settings);
        const token = generateToken(user, { sessionId: session.session_id });
        const refresh = createRefreshTokenPair(sessionMinutes);

        await session.update({
            token_hash: await bcrypt.hash(token, 5),
            is_active: true,
            is_trusted: true,
            approval_token_hash: null,
            approval_expires_at: null,
            refresh_token_hash: refresh.refreshTokenHash,
            refresh_expires_at: refresh.refreshExpiresAt,
            refresh_rotated_at: new Date(),
            reauthenticated_at: new Date(),
            expires_at: buildSessionExpiry(sessionMinutes),
            last_activity: new Date()
        });

        await user.update({
            status: 'online',
            last_seen: new Date()
        });

        res.json({
            success: true,
            message: 'Cihaz onaylandı',
            data: {
                approved: true,
                user: user.toPublicJSON(),
                settings: settings ? {
                    theme: settings.theme,
                    language: settings.language,
                    notificationsEnabled: settings.notifications_enabled,
                    notificationSound: settings.notification_sound
                } : null,
                token,
                refreshToken: refresh.refreshToken,
                refreshExpiresAt: refresh.refreshExpiresAt
            }
        });
    } catch (error) {
        console.error('Complete device approval error:', error);
        res.status(500).json({
            success: false,
            message: 'Cihaz onayı tamamlanamadı'
        });
    }
};

// Forgot password
exports.forgotPassword = async (req, res) => {
    try {
        const { email } = req.body;

        if (!isMailerConfigured()) {
            return res.status(503).json({
                success: false,
                code: 'MAIL_NOT_CONFIGURED',
                message: 'E-posta servisi henüz yapılandırılmamış. Lütfen daha sonra tekrar deneyin.'
            });
        }

        const ipLock = await checkLock('ip', req.ip);
        if (ipLock.locked) {
            const remainingMin = Math.ceil(ipLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Çok fazla deneme. Lütfen ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        const emailLock = await checkLock('email', email);
        if (emailLock.locked) {
            const remainingMin = Math.ceil(emailLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Bu hesap için çok fazla deneme yapıldı. ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        if (isCaptchaEnabled()) {
            const { captchaToken, captchaAnswer } = req.body;
            const captchaValid = await verifyCaptcha(captchaToken, req.ip, captchaAnswer);
            if (!captchaValid) {
                await recordFailure('ip', req.ip);
                await recordFailure('email', email);
                return res.status(400).json({
                    success: false,
                    message: 'Doğrulama başarısız',
                    code: 'CAPTCHA_INVALID'
                });
            }
        }

        const user = await User.findOne({ where: { email } });

        // Always return success to prevent email enumeration
        if (!user) {
            await recordFailure('ip', req.ip);
            await recordFailure('email', email);
            return res.json({
                success: true,
                message: 'Hesap mevcutsa şifre sıfırlama kodu gönderildi'
            });
        }

        const resetToken = createTokenPair();
        const resetExpires = new Date(Date.now() + PASSWORD_RESET_MINUTES * 60 * 1000);

        await user.update({
            password_reset_token: resetToken.hash,
            password_reset_expires_at: resetExpires,
            password_reset_used_at: null
        });

        if (LOG_DEBUG_TOKENS) {
            if (EXPOSE_DEBUG_TOKENS) {
                console.log(`🔐 Password reset token for ${redact(user.email)}: ${redact(resetToken.token)}`);
            }
        }

        const delivery = await sendPasswordResetEmail(user, resetToken.token);
        if (!delivery?.sent) {
            return res.status(503).json({
                success: false,
                code: 'MAIL_DELIVERY_FAILED',
                message: 'Şifre sıfırlama e-postası şu anda gönderilemedi. Lütfen daha sonra tekrar deneyin.'
            });
        }

        const responsePayload = {
            success: true,
            message: 'Şifre sıfırlama kodu e-posta adresinize gönderildi'
        };
        if (EXPOSE_DEBUG_TOKENS) {
            responsePayload.data = { resetToken: resetToken.token };
        }

        await logAuditFromRequest(req, 'auth.password_reset_request', {
            targetType: 'user',
            targetId: user?.id || null
        });

        res.json(responsePayload);
    } catch (error) {
        console.error('Forgot password error:', error);
        res.status(500).json({
            success: false,
            message: 'Bir hata oluştu'
        });
    }
};

// Reset password
exports.resetPassword = async (req, res) => {
    try {
        const { token, password } = req.body;

        const strength = validatePasswordStrength(password);
        if (!strength.valid) {
            return res.status(400).json({
                success: false,
                message: strength.message
            });
        }

        const tokenHash = hashToken(token);
        const user = await User.findOne({
            where: { password_reset_token: tokenHash }
        });

        if (!user) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz veya süresi dolmuş token'
            });
        }

        if (user.password_reset_used_at) {
            return res.status(400).json({
                success: false,
                message: 'Token daha önce kullanıldı'
            });
        }

        if (user.password_reset_expires_at && new Date(user.password_reset_expires_at) < new Date()) {
            return res.status(400).json({
                success: false,
                message: 'Token süresi doldu'
            });
        }

        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        await user.update({
            password_hash: passwordHash,
            password_reset_token: null,
            password_reset_expires_at: null,
            password_reset_used_at: new Date(),
            failed_login_attempts: 0,
            locked_until: null,
            last_failed_login_at: null,
            status: 'offline',
            last_seen: new Date()
        });

        await UserSession.update(
            { is_active: false },
            { where: { user_id: user.id } }
        );

        res.json({
            success: true,
            message: 'Şifreniz başarıyla değiştirildi. Tüm oturumlar kapatıldı.'
        });
    } catch (error) {
        console.error('Reset password error:', error);
        res.status(500).json({
            success: false,
            message: 'Şifre sıfırlama başarısız'
        });
    }
};

// Verify email
exports.verifyEmail = async (req, res) => {
    // E-posta linki tarayıcıda açıldığında JSON yerine kullanıcı dostu HTML döndür.
    const wantsHtml = req.accepts(['json', 'html']) === 'html';
    const respond = (statusCode, success, message) => {
        if (wantsHtml) {
            return res.status(statusCode).type('html').send(renderVerifyEmailPage(success, message));
        }
        return res.status(statusCode).json({ success, message });
    };

    try {
        const { token } = req.params;

        const tokenHash = hashToken(token);
        const user = await User.findOne({
            where: { email_verification_token: tokenHash }
        });

        if (!user) {
            return respond(400, false, 'Geçersiz doğrulama bağlantısı');
        }

        if (user.email_verified_at) {
            return respond(200, true, 'E-posta zaten doğrulanmış');
        }

        if (user.email_verification_expires_at && new Date(user.email_verification_expires_at) < new Date()) {
            return respond(400, false, 'Doğrulama bağlantısının süresi doldu');
        }

        await user.update({
            email_verified_at: new Date(),
            email_verification_token: null,
            email_verification_expires_at: null
        });

        return respond(200, true, 'E-posta adresiniz doğrulandı');
    } catch (error) {
        console.error('Verify email error:', error);
        return respond(500, false, 'E-posta doğrulama başarısız');
    }
};

// Doğrulama e-postasını yeniden gönder (giriş yapmış kullanıcı için)
exports.resendVerification = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }
        if (user.email_verified_at) {
            return res.json({ success: true, message: 'E-posta zaten doğrulanmış' });
        }

        const emailToken = createTokenPair();
        const emailExpires = new Date(Date.now() + EMAIL_VERIFY_HOURS * 60 * 60 * 1000);
        await user.update({
            email_verification_token: emailToken.hash,
            email_verification_expires_at: emailExpires
        });

        sendVerificationEmail(user, emailToken.token).catch((mailError) => {
            console.warn('Doğrulama e-postası yeniden gönderilemedi:', mailError?.message || mailError);
        });

        return res.json({
            success: true,
            message: 'Doğrulama e-postası tekrar gönderildi',
            ...(EXPOSE_DEBUG_TOKENS ? { data: { emailVerificationToken: emailToken.token } } : {})
        });
    } catch (error) {
        console.error('Resend verification error:', error);
        return res.status(500).json({ success: false, message: 'E-posta gönderilemedi' });
    }
};

function renderVerifyEmailPage(success, message) {
    const accent = success ? '#43b581' : '#f04747';
    const icon = success ? '✓' : '✕';
    return `<!DOCTYPE html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>E-posta Doğrulama</title></head>
<body style="margin:0;background:#0e1118;font-family:Segoe UI,Arial,sans-serif;color:#f3f5fa;display:flex;min-height:100vh;align-items:center;justify-content:center;">
  <div style="max-width:420px;padding:36px 28px;background:#1b2030;border:1px solid #2f374b;border-radius:16px;text-align:center;">
    <div style="width:64px;height:64px;border-radius:50%;background:${accent}22;color:${accent};font-size:32px;line-height:64px;margin:0 auto 18px;">${icon}</div>
    <h1 style="margin:0 0 10px;font-size:20px;">${success ? 'Başarılı' : 'Hata'}</h1>
    <p style="margin:0;color:#b7bfce;font-size:14px;line-height:1.6;">${message}</p>
    <p style="margin-top:22px;font-size:12px;color:#80899b;">Bu sekmeyi kapatıp uygulamaya dönebilirsiniz.</p>
  </div>
</body></html>`;
}

// Re-authenticate for sensitive actions
exports.reauth = async (req, res) => {
    try {
        const { password, code } = req.body;
        if (!password) {
            return res.status(400).json({
                success: false,
                message: 'Şifre gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const passwordMatch = await bcrypt.compare(password, user.password_hash);
        if (!passwordMatch) {
            return res.status(401).json({
                success: false,
                message: 'Şifre hatalı'
            });
        }

        if (user.two_factor_enabled && user.two_factor_secret) {
            if (!code) {
                return res.status(400).json({
                    success: false,
                    message: 'Doğrulama kodu gerekli'
                });
            }

            let valid = verifyTotp(user.two_factor_secret, code);
            let remainingCodes = null;
            if (!valid) {
                const backupCheck = await verifyBackupCode(code, user.two_factor_backup_codes);
                valid = backupCheck.valid;
                remainingCodes = backupCheck.remaining;
            }

            if (!valid) {
                return res.status(400).json({
                    success: false,
                    message: 'Doğrulama kodu hatalı'
                });
            }

            if (remainingCodes) {
                await user.update({
                    two_factor_backup_codes: JSON.stringify(remainingCodes)
                });
            }
        }

        if (!req.session) {
            return res.status(400).json({
                success: false,
                message: 'Oturum bulunamadı'
            });
        }

        await req.session.update({ reauthenticated_at: new Date() });

        await logAuditFromRequest(req, 'auth.reauth', {
            targetType: 'user',
            targetId: req.userId
        });

        res.json({
            success: true,
            message: 'Doğrulama tamamlandı',
            data: { reauthenticatedAt: req.session.reauthenticated_at }
        });
    } catch (error) {
        console.error('Reauth error:', error);
        res.status(500).json({
            success: false,
            message: 'Doğrulama başarısız'
        });
    }
};

// WebAuthn registration options
exports.getWebauthnRegisterOptions = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const credentials = await WebauthnCredential.findAll({ where: { user_id: user.id } });
        const options = buildRegistrationOptions(user, credentials);
        await storeWebauthnChallenge(user.id, 'registration', options.challenge);

        res.json({
            success: true,
            data: { options }
        });
    } catch (error) {
        console.error('WebAuthn register options error:', error);
        res.status(500).json({
            success: false,
            message: 'Passkey seçenekleri oluşturulamadı'
        });
    }
};

// WebAuthn registration verify
exports.registerWebauthnCredential = async (req, res) => {
    try {
        const { credential, deviceName } = req.body;
        if (!credential) {
            return res.status(400).json({
                success: false,
                message: 'Passkey verisi gerekli'
            });
        }

        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const challenge = await consumeWebauthnChallenge(user.id, 'registration');
        if (!challenge) {
            return res.status(400).json({
                success: false,
                message: 'Passkey doğrulama süresi doldu'
            });
        }

        const verification = await verifyRegistration({
            response: credential,
            expectedChallenge: challenge.challenge
        });

        if (!verification.verified) {
            return res.status(400).json({
                success: false,
                message: 'Passkey doğrulanamadı'
            });
        }

        const { credentialID, credentialPublicKey, counter, credentialDeviceType, credentialBackedUp, aaguid } = verification.registrationInfo;
        const credentialId = bufferToBase64url(credentialID);

        const existing = await WebauthnCredential.findOne({ where: { credential_id: credentialId } });
        if (existing) {
            return res.status(400).json({
                success: false,
                message: 'Bu passkey zaten kayıtlı'
            });
        }

        const name = String(deviceName || 'Passkey').slice(0, 100);
        const transports = Array.isArray(credential.transports) ? credential.transports : [];

        await WebauthnCredential.create({
            user_id: user.id,
            credential_id: credentialId,
            public_key: Buffer.from(credentialPublicKey).toString('base64'),
            counter: counter || 0,
            transports: transports.length ? JSON.stringify(transports) : null,
            device_name: name,
            aaguid: aaguid || null,
            device_type: credentialDeviceType || null,
            backup_state: typeof credentialBackedUp === 'boolean' ? credentialBackedUp : null
        });

        res.json({
            success: true,
            message: 'Passkey eklendi'
        });
    } catch (error) {
        console.error('WebAuthn register error:', error);
        res.status(500).json({
            success: false,
            message: 'Passkey kaydı başarısız'
        });
    }
};

// WebAuthn login options
exports.getWebauthnLoginOptions = async (req, res) => {
    try {
        const email = String(req.query.email || '').trim().toLowerCase();
        if (!email) {
            return res.status(400).json({
                success: false,
                message: 'E-posta gerekli'
            });
        }

        const user = await User.findOne({ where: { email } });
        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'Kullanıcı bulunamadı'
            });
        }

        const credentials = await WebauthnCredential.findAll({ where: { user_id: user.id } });
        if (!credentials.length) {
            return res.status(400).json({
                success: false,
                message: 'Kayıtlı passkey bulunamadı'
            });
        }

        const options = buildAuthenticationOptions(credentials);
        await storeWebauthnChallenge(user.id, 'authentication', options.challenge);

        res.json({
            success: true,
            data: { options }
        });
    } catch (error) {
        console.error('WebAuthn login options error:', error);
        res.status(500).json({
            success: false,
            message: 'Passkey giriş seçenekleri oluşturulamadı'
        });
    }
};

// WebAuthn login verify
exports.loginWithWebauthn = async (req, res) => {
    try {
        const { email, credential, deviceId, deviceName, appName } = req.body;
        const normalizedEmail = String(email || '').trim().toLowerCase();
        if (!normalizedEmail || !credential) {
            return res.status(400).json({
                success: false,
                message: 'E-posta ve passkey gerekli'
            });
        }

        const ipLock = await checkLock('ip', req.ip);
        if (ipLock.locked) {
            const remainingMin = Math.ceil(ipLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Çok fazla deneme. Lütfen ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        const emailLock = await checkLock('email', normalizedEmail);
        if (emailLock.locked) {
            const remainingMin = Math.ceil(emailLock.remainingMs / (60 * 1000));
            return res.status(429).json({
                success: false,
                message: `Bu hesap için çok fazla deneme yapıldı. ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        const user = await User.findOne({ where: { email: normalizedEmail } });
        if (!user) {
            await recordFailure('ip', req.ip);
            await recordFailure('email', normalizedEmail);
            return res.status(401).json({
                success: false,
                message: 'Kullanıcı doğrulanamadı'
            });
        }

        if (!user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Hesabınız devre dışı bırakılmış'
            });
        }

        if (user.locked_until && new Date(user.locked_until) > new Date()) {
            const remainingMs = new Date(user.locked_until) - new Date();
            const remainingMin = Math.ceil(remainingMs / (60 * 1000));
            return res.status(423).json({
                success: false,
                message: `Hesap geçici olarak kilitlendi. Lütfen ${remainingMin} dk sonra tekrar deneyin.`
            });
        }

        const challenge = await consumeWebauthnChallenge(user.id, 'authentication');
        if (!challenge) {
            await recordFailure('ip', req.ip);
        await recordFailure('email', normalizedEmail);
        return res.status(400).json({
            success: false,
            message: 'Passkey doğrulama süresi doldu'
        });
        }

        const storedCredential = await WebauthnCredential.findOne({
            where: { user_id: user.id, credential_id: credential.id }
        });

        if (!storedCredential) {
            await recordFailure('ip', req.ip);
            await recordFailure('email', normalizedEmail);
            return res.status(400).json({
                success: false,
                message: 'Passkey bulunamadı'
            });
        }

        const authenticator = {
            credentialID: base64urlToBuffer(storedCredential.credential_id),
            credentialPublicKey: Buffer.from(storedCredential.public_key, 'base64'),
            counter: storedCredential.counter,
            transports: storedCredential.transports ? JSON.parse(storedCredential.transports) : undefined
        };

        const verification = await verifyAuthentication({
            response: credential,
            expectedChallenge: challenge.challenge,
            authenticator
        });

        if (!verification.verified) {
            await recordFailure('ip', req.ip);
            await recordFailure('email', normalizedEmail);
            return res.status(400).json({
                success: false,
                message: 'Passkey doğrulanamadı'
            });
        }

        await storedCredential.update({
            counter: verification.authenticationInfo.newCounter,
            last_used_at: new Date()
        });

        const settings = await UserSettings.findOne({ where: { user_id: user.id } });
        const sessionMinutes = resolveSessionMinutes(settings);
        const requireTrustedDevices = !!settings?.require_trusted_devices;
        const trustedCount = requireTrustedDevices ? await countTrustedDevices(user.id) : 0;
        const deviceTrusted = await isDeviceTrusted(user.id, deviceId);

        if (requireTrustedDevices && trustedCount > 0 && !deviceTrusted) {
            await resetAttempts('ip', req.ip);
            await resetAttempts('email', normalizedEmail);

            const pending = await createPendingDeviceSession({
                userId: user.id,
                deviceId,
                deviceInfo: req.headers['user-agent'] || null,
                deviceName,
                appName,
                ipAddress: req.ip,
                sessionMinutes
            });

            return res.json({
                success: true,
                message: 'Yeni cihaz onayı gerekli',
                data: {
                    deviceApprovalRequired: true,
                    approvalToken: pending.approvalToken,
                    expiresAt: pending.approvalExpires
                }
            });
        }

        const sessionId = uuidv4();
        const token = generateToken(user, { sessionId });
        const refresh = createRefreshTokenPair(sessionMinutes);
        const markTrusted = deviceTrusted || (requireTrustedDevices && trustedCount === 0);

        await user.update({
            status: 'online',
            last_seen: new Date(),
            failed_login_attempts: 0,
            locked_until: null,
            last_failed_login_at: null
        });

        await UserSession.create({
            user_id: user.id,
            session_id: sessionId,
            token_hash: await bcrypt.hash(token, 5),
            refresh_token_hash: refresh.refreshTokenHash,
            refresh_expires_at: refresh.refreshExpiresAt,
            reauthenticated_at: new Date(),
            device_id: deviceId || null,
            device_info: req.headers['user-agent'] || null,
            device_name: deviceName || null,
            app_name: appName || null,
            ip_address: req.ip,
            is_trusted: markTrusted,
            expires_at: buildSessionExpiry(sessionMinutes)
        });

        await resetAttempts('ip', req.ip);
        await resetAttempts('email', normalizedEmail);

        res.json({
            success: true,
            message: 'Giriş başarılı',
            data: {
                user: user.toPublicJSON(),
                settings: settings ? {
                    theme: settings.theme,
                    language: settings.language,
                    notificationsEnabled: settings.notifications_enabled,
                    notificationSound: settings.notification_sound
                } : null,
                token,
                refreshToken: refresh.refreshToken,
                refreshExpiresAt: refresh.refreshExpiresAt
            }
        });
    } catch (error) {
        console.error('WebAuthn login error:', error);
        res.status(500).json({
            success: false,
            message: 'Passkey giriş başarısız'
        });
    }
};

// List WebAuthn credentials
exports.listWebauthnCredentials = async (req, res) => {
    try {
        const credentials = await WebauthnCredential.findAll({
            where: { user_id: req.userId },
            order: [['created_at', 'DESC']]
        });

        res.json({
            success: true,
            data: credentials.map((cred) => ({
                id: cred.id,
                deviceName: cred.device_name,
                deviceType: cred.device_type,
                backupState: cred.backup_state,
                lastUsedAt: cred.last_used_at,
                createdAt: cred.created_at
            }))
        });
    } catch (error) {
        console.error('List WebAuthn credentials error:', error);
        res.status(500).json({
            success: false,
            message: 'Passkey listesi alınamadı'
        });
    }
};

// Delete WebAuthn credential
exports.deleteWebauthnCredential = async (req, res) => {
    try {
        const credentialId = parseInt(req.params.id, 10);
        if (!Number.isFinite(credentialId)) {
            return res.status(400).json({
                success: false,
                message: 'Geçersiz passkey'
            });
        }

        const deleted = await WebauthnCredential.destroy({
            where: { id: credentialId, user_id: req.userId }
        });

        if (!deleted) {
            return res.status(404).json({
                success: false,
                message: 'Passkey bulunamadı'
            });
        }

        res.json({
            success: true,
            message: 'Passkey silindi'
        });
    } catch (error) {
        console.error('Delete WebAuthn credential error:', error);
        res.status(500).json({
            success: false,
            message: 'Passkey silinemedi'
        });
    }
};

// Short-lived socket token
exports.getSocketToken = async (req, res) => {
    try {
        const user = await User.findByPk(req.userId);
        if (!user) {
            return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        }

        const token = generateToken(user, {
            expiresIn: JWT_SOCKET_EXPIRES_IN,
            sessionId: req.session?.session_id,
            extra: { type: 'socket' }
        });

        res.json({
            success: true,
            token,
            expiresIn: JWT_SOCKET_EXPIRES_IN
        });
    } catch (error) {
        console.error('Socket token error:', error);
        res.status(500).json({ success: false, message: 'Socket token üretilemedi' });
    }
};
