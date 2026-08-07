const axios = require('axios');
const crypto = require('crypto');

const CAPTCHA_ENABLED = process.env.CAPTCHA_ENABLED !== 'false';
const CAPTCHA_PROVIDER = String(process.env.CAPTCHA_PROVIDER || 'hcaptcha').toLowerCase();
const HCAPTCHA_SITE_KEY = process.env.HCAPTCHA_SITE_KEY || '';
const HCAPTCHA_SECRET_KEY = process.env.HCAPTCHA_SECRET_KEY || '';
const ALLOW_LOCAL_CAPTCHA = process.env.NODE_ENV !== 'production'
    && process.env.ALLOW_LOCAL_CAPTCHA === 'true';
const LOCAL_CAPTCHA_TTL_MS = parseInt(process.env.LOCAL_CAPTCHA_TTL_MS || `${5 * 60 * 1000}`, 10);
const LOCAL_CAPTCHA_TOKEN_PREFIX = 'local:';
const LOCAL_CAPTCHA_SECRET = process.env.CAPTCHA_LOCAL_SECRET
    || process.env.JWT_SECRET
    || HCAPTCHA_SECRET_KEY
    || 'local-captcha-secret';

function base64UrlEncode(value) {
    return Buffer.from(value).toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function base64UrlDecode(value) {
    const normalized = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    const padding = normalized.length % 4 ? '='.repeat(4 - (normalized.length % 4)) : '';
    return Buffer.from(normalized + padding, 'base64').toString('utf8');
}

function hmac(value) {
    return crypto.createHmac('sha256', LOCAL_CAPTCHA_SECRET).update(String(value)).digest('hex');
}

function safeEqual(a, b) {
    const left = Buffer.from(String(a || ''));
    const right = Buffer.from(String(b || ''));
    return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function signPayload(payload) {
    return hmac(payload);
}

function hashAnswer(nonce, answer, expiresAt) {
    return hmac(`${nonce}:${String(answer).trim().toLowerCase()}:${expiresAt}`);
}

function createLocalCaptcha() {
    let left = crypto.randomInt(2, 10);
    let right = crypto.randomInt(2, 10);
    const operators = ['+', '-'];
    const operator = operators[crypto.randomInt(0, operators.length)];
    if (operator === '-' && right > left) {
        [left, right] = [right, left];
    }
    const answer = operator === '+' ? left + right : left - right;
    const nonce = crypto.randomBytes(12).toString('hex');
    const expiresAt = Date.now() + LOCAL_CAPTCHA_TTL_MS;
    const payload = base64UrlEncode(JSON.stringify({
        version: 1,
        nonce,
        expiresAt,
        answerHash: hashAnswer(nonce, answer, expiresAt)
    }));
    const signature = signPayload(payload);

    return {
        enabled: true,
        provider: 'local',
        developmentOnly: true,
        question: `${left} ${operator} ${right} = ?`,
        challengeToken: `${LOCAL_CAPTCHA_TOKEN_PREFIX}${payload}.${signature}`,
        expiresInMs: LOCAL_CAPTCHA_TTL_MS
    };
}

function verifyLocalCaptcha(token, answer) {
    if (!token || !String(token).startsWith(LOCAL_CAPTCHA_TOKEN_PREFIX)) return false;
    if (answer === undefined || answer === null || String(answer).trim() === '') return false;

    try {
        const rawToken = String(token).slice(LOCAL_CAPTCHA_TOKEN_PREFIX.length);
        const [payload, signature] = rawToken.split('.');
        if (!payload || !signature || !safeEqual(signature, signPayload(payload))) {
            return false;
        }

        const data = JSON.parse(base64UrlDecode(payload));
        if (!data?.nonce || !data?.expiresAt || !data?.answerHash) {
            return false;
        }
        if (Date.now() > Number(data.expiresAt)) {
            return false;
        }

        return safeEqual(data.answerHash, hashAnswer(data.nonce, answer, data.expiresAt));
    } catch (error) {
        return false;
    }
}

const createCaptcha = () => {
    if (!CAPTCHA_ENABLED) {
        return { enabled: false };
    }

    if (CAPTCHA_PROVIDER === 'local') {
        if (ALLOW_LOCAL_CAPTCHA) return createLocalCaptcha();
        return {
            enabled: true,
            provider: 'unavailable',
            reason: 'HCAPTCHA_REQUIRED'
        };
    }

    if (!HCAPTCHA_SITE_KEY || !HCAPTCHA_SECRET_KEY) {
        return {
            enabled: true,
            provider: 'unavailable',
            reason: 'HCAPTCHA_NOT_CONFIGURED'
        };
    }

    return {
        enabled: true,
        provider: 'hcaptcha',
        siteKey: HCAPTCHA_SITE_KEY
    };
};

const verifyCaptchaDetailed = async (token, remoteIp, answer) => {
    if (!CAPTCHA_ENABLED) {
        return { success: true, provider: 'disabled', errorCodes: [] };
    }
    if (String(token || '').startsWith(LOCAL_CAPTCHA_TOKEN_PREFIX)) {
        const success = CAPTCHA_PROVIDER === 'local'
            && ALLOW_LOCAL_CAPTCHA
            && verifyLocalCaptcha(token, answer);
        return {
            success,
            provider: 'local',
            errorCodes: success ? [] : ['invalid-input-response']
        };
    }
    if (CAPTCHA_PROVIDER === 'local') {
        return { success: false, provider: 'local', errorCodes: ['hcaptcha-required'] };
    }

    if (!HCAPTCHA_SECRET_KEY) {
        return { success: false, provider: 'hcaptcha', errorCodes: ['missing-input-secret'] };
    }
    if (!token) {
        return { success: false, provider: 'hcaptcha', errorCodes: ['missing-input-response'] };
    }

    try {
        const params = new URLSearchParams();
        params.append('secret', HCAPTCHA_SECRET_KEY);
        params.append('response', token);
        if (remoteIp) params.append('remoteip', remoteIp);
        if (HCAPTCHA_SITE_KEY) params.append('sitekey', HCAPTCHA_SITE_KEY);

        const response = await axios.post('https://api.hcaptcha.com/siteverify', params, {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            timeout: 10000
        });
        const errorCodes = Array.isArray(response.data?.['error-codes'])
            ? response.data['error-codes'].map(String)
            : [];
        const result = {
            success: response.data?.success === true,
            provider: 'hcaptcha',
            errorCodes,
            hostname: response.data?.hostname || null
        };
        if (!result.success) {
            console.warn('[hCaptcha] Verification rejected:', {
                errorCodes: result.errorCodes,
                hostname: result.hostname
            });
        }
        return result;
    } catch (error) {
        console.error('hCaptcha verify error:', error.message);
        return {
            success: false,
            provider: 'hcaptcha',
            errorCodes: ['siteverify-unavailable']
        };
    }
};

const verifyCaptcha = async (token, remoteIp, answer) => {
    const result = await verifyCaptchaDetailed(token, remoteIp, answer);
    return result.success;
};

const isEnabled = () => {
    return CAPTCHA_ENABLED;
};

module.exports = {
    createCaptcha,
    verifyCaptcha,
    verifyCaptchaDetailed,
    isEnabled
};
