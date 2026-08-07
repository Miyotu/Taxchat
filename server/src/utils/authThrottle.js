const { AuthAttempt } = require('../models');

const WINDOW_MINUTES = parseInt(process.env.BRUTE_FORCE_WINDOW_MINUTES || '15', 10);
const MAX_ATTEMPTS = parseInt(process.env.BRUTE_FORCE_MAX_ATTEMPTS || '10', 10);
const LOCK_MINUTES = parseInt(process.env.BRUTE_FORCE_LOCK_MINUTES || '15', 10);
const CAPTCHA_TRIGGER_ATTEMPTS = parseInt(process.env.CAPTCHA_TRIGGER_ATTEMPTS || '3', 10);

const normalizeIdentifier = (value) => String(value || '').trim().toLowerCase();

const getWindowStart = () => new Date(Date.now() - WINDOW_MINUTES * 60 * 1000);

const isLocked = (attempt) => attempt?.locked_until && new Date(attempt.locked_until) > new Date();

const loadAttempt = async (type, identifier) => {
    const normalized = normalizeIdentifier(identifier);
    if (!normalized) return null;
    return AuthAttempt.findOne({ where: { attempt_type: type, identifier: normalized } });
};

const ensureAttempt = async (type, identifier) => {
    const normalized = normalizeIdentifier(identifier);
    if (!normalized) return null;
    let attempt = await AuthAttempt.findOne({ where: { attempt_type: type, identifier: normalized } });
    if (!attempt) {
        attempt = await AuthAttempt.create({
            attempt_type: type,
            identifier: normalized,
            attempts: 0
        });
    }
    return attempt;
};

const checkLock = async (type, identifier) => {
    const attempt = await loadAttempt(type, identifier);
    if (attempt && isLocked(attempt)) {
        const remainingMs = new Date(attempt.locked_until) - new Date();
        return { locked: true, remainingMs, attempt };
    }
    return { locked: false, remainingMs: 0, attempt };
};

const recordFailure = async (type, identifier) => {
    const attempt = await ensureAttempt(type, identifier);
    if (!attempt) return null;

    const now = new Date();
    const windowStart = getWindowStart();
    const lastAttemptAt = attempt.last_attempt_at ? new Date(attempt.last_attempt_at) : null;

    let attempts = attempt.attempts || 0;
    let firstAttemptAt = attempt.first_attempt_at ? new Date(attempt.first_attempt_at) : null;

    if (!lastAttemptAt || lastAttemptAt < windowStart) {
        attempts = 1;
        firstAttemptAt = now;
    } else {
        attempts += 1;
        if (!firstAttemptAt) firstAttemptAt = now;
    }

    const update = {
        attempts,
        first_attempt_at: firstAttemptAt,
        last_attempt_at: now
    };

    if (attempts >= MAX_ATTEMPTS) {
        update.locked_until = new Date(Date.now() + LOCK_MINUTES * 60 * 1000);
    }

    await attempt.update(update);
    return attempt;
};

const resetAttempts = async (type, identifier) => {
    const normalized = normalizeIdentifier(identifier);
    if (!normalized) return;

    await AuthAttempt.update({
        attempts: 0,
        first_attempt_at: null,
        last_attempt_at: null,
        locked_until: null
    }, {
        where: { attempt_type: type, identifier: normalized }
    });
};

const getAttemptCount = async (type, identifier) => {
    const attempt = await loadAttempt(type, identifier);
    if (!attempt) return 0;
    const windowStart = getWindowStart();
    const lastAttemptAt = attempt.last_attempt_at ? new Date(attempt.last_attempt_at) : null;
    if (!lastAttemptAt || lastAttemptAt < windowStart) return 0;
    return attempt.attempts || 0;
};

const shouldRequireCaptcha = async (identifierList) => {
    if (!Array.isArray(identifierList)) return false;
    if (CAPTCHA_TRIGGER_ATTEMPTS <= 0) return false;

    for (const item of identifierList) {
        const attempts = await getAttemptCount(item.type, item.identifier);
        if (attempts >= CAPTCHA_TRIGGER_ATTEMPTS) return true;
    }
    return false;
};

module.exports = {
    WINDOW_MINUTES,
    MAX_ATTEMPTS,
    LOCK_MINUTES,
    CAPTCHA_TRIGGER_ATTEMPTS,
    checkLock,
    recordFailure,
    resetAttempts,
    getAttemptCount,
    shouldRequireCaptcha
};
