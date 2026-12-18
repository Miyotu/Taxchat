const crypto = require('crypto');
const { createTokenPair, hashToken } = require('./securityTokens');

const JWT_SECRET = process.env.JWT_SECRET || 'your-super-secret-key';

// user_settings.session_timeout_minutes: how long an unused session stays open.
// 0 means it never closes by itself, which is the default.
const NEVER = 0;
const MIN_SESSION_MINUTES = 30;
const MAX_SESSION_MINUTES = 366 * 24 * 60;
// expires_at cannot be null, so "never" is stored as a far away date.
const NEVER_MINUTES = 10 * 365 * 24 * 60;

const isValidSessionMinutes = (value) => Number.isInteger(value)
    && (value === NEVER || (value >= MIN_SESSION_MINUTES && value <= MAX_SESSION_MINUTES));

const resolveSessionMinutes = (settings) => {
    const minutes = parseInt(settings?.session_timeout_minutes, 10);
    return Number.isFinite(minutes) && minutes > 0 ? minutes : NEVER;
};

const buildSessionExpiry = (sessionMinutes) => (
    new Date(Date.now() + (sessionMinutes || NEVER_MINUTES) * 60 * 1000)
);

const createRefreshTokenPair = (sessionMinutes) => {
    const refresh = createTokenPair();
    return {
        refreshToken: refresh.token,
        refreshTokenHash: refresh.hash,
        refreshExpiresAt: buildSessionExpiry(sessionMinutes)
    };
};

// The next refresh token follows from the current one, so repeating a refresh
// (lost response, two windows at once) gives the same answer instead of
// signing the user out.
const deriveNextRefreshToken = (sessionId, refreshToken) => {
    const token = crypto.createHmac('sha256', JWT_SECRET)
        .update(`refresh:${sessionId}:${refreshToken}`)
        .digest('hex');
    return { token, hash: hashToken(token) };
};

module.exports = {
    NEVER,
    isValidSessionMinutes,
    resolveSessionMinutes,
    buildSessionExpiry,
    createRefreshTokenPair,
    deriveNextRefreshToken
};
