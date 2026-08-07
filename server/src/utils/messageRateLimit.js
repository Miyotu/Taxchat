const MESSAGE_BURST_WINDOW_MS = Math.max(1000, parseInt(process.env.MESSAGE_BURST_WINDOW_MS || '10000', 10));
const MESSAGE_BURST_MAX = Math.max(2, parseInt(process.env.MESSAGE_BURST_MAX || '7', 10));
const MESSAGE_MINUTE_MAX = Math.max(MESSAGE_BURST_MAX, parseInt(process.env.MESSAGE_MINUTE_MAX || '30', 10));
const MESSAGE_CONVERSATION_MAX = Math.max(5, parseInt(process.env.MESSAGE_CONVERSATION_MAX || '20', 10));
const MESSAGE_DUPLICATE_MAX = Math.max(1, parseInt(process.env.MESSAGE_DUPLICATE_MAX || '3', 10));
const MESSAGE_PENALTY_MS = Math.max(3000, parseInt(process.env.MESSAGE_PENALTY_MS || '15000', 10));

const userStates = new Map();

function trimWindow(timestamps, cutoff) {
    while (timestamps.length && timestamps[0] <= cutoff) timestamps.shift();
}

function normalizeFingerprint(value) {
    return String(value || '')
        .trim()
        .toLocaleLowerCase('tr-TR')
        .replace(/\s+/g, ' ')
        .slice(0, 500);
}

function getRetryAfterMs(timestamps, max, windowMs, now) {
    const blockingIndex = Math.max(0, timestamps.length - max);
    return Math.max(1000, (timestamps[blockingIndex] || now) + windowMs - now);
}

function consumeMessageQuota({ userId, conversationId, content, messageType = 'text' }) {
    const now = Date.now();
    const userKey = String(userId || '');
    const conversationKey = String(conversationId || '');
    if (!userKey || !conversationKey) {
        return { allowed: false, retryAfterMs: 1000, code: 'MESSAGE_RATE_LIMITED' };
    }

    let state = userStates.get(userKey);
    if (!state) {
        state = { all: [], conversations: new Map(), duplicates: new Map(), blockedUntil: 0, lastSeen: now };
        userStates.set(userKey, state);
    }
    state.lastSeen = now;

    if (state.blockedUntil > now) {
        return { allowed: false, retryAfterMs: state.blockedUntil - now, code: 'MESSAGE_RATE_LIMITED' };
    }

    trimWindow(state.all, now - 60000);
    if (state.conversations.size > 100) {
        for (const [key, timestamps] of state.conversations.entries()) {
            trimWindow(timestamps, now - 30000);
            if (!timestamps.length) state.conversations.delete(key);
        }
    }
    if (state.duplicates.size > 200) {
        for (const [key, timestamps] of state.duplicates.entries()) {
            trimWindow(timestamps, now - 30000);
            if (!timestamps.length) state.duplicates.delete(key);
        }
    }
    const burstTimestamps = state.all.filter((timestamp) => timestamp > now - MESSAGE_BURST_WINDOW_MS);
    if (burstTimestamps.length >= MESSAGE_BURST_MAX) {
        const retryAfterMs = Math.max(MESSAGE_PENALTY_MS, getRetryAfterMs(burstTimestamps, MESSAGE_BURST_MAX, MESSAGE_BURST_WINDOW_MS, now));
        state.blockedUntil = now + retryAfterMs;
        return { allowed: false, retryAfterMs, code: 'MESSAGE_RATE_LIMITED' };
    }
    if (state.all.length >= MESSAGE_MINUTE_MAX) {
        const retryAfterMs = Math.max(MESSAGE_PENALTY_MS, getRetryAfterMs(state.all, MESSAGE_MINUTE_MAX, 60000, now));
        state.blockedUntil = now + retryAfterMs;
        return { allowed: false, retryAfterMs, code: 'MESSAGE_RATE_LIMITED' };
    }

    const conversationTimestamps = state.conversations.get(conversationKey) || [];
    trimWindow(conversationTimestamps, now - 30000);
    if (conversationTimestamps.length >= MESSAGE_CONVERSATION_MAX) {
        const retryAfterMs = Math.max(MESSAGE_PENALTY_MS, getRetryAfterMs(conversationTimestamps, MESSAGE_CONVERSATION_MAX, 30000, now));
        state.blockedUntil = now + retryAfterMs;
        return { allowed: false, retryAfterMs, code: 'MESSAGE_RATE_LIMITED' };
    }

    const fingerprint = `${messageType}:${normalizeFingerprint(content)}`;
    if (fingerprint.length > messageType.length + 1) {
        const duplicateTimestamps = state.duplicates.get(fingerprint) || [];
        trimWindow(duplicateTimestamps, now - 30000);
        if (duplicateTimestamps.length >= MESSAGE_DUPLICATE_MAX) {
            const retryAfterMs = Math.max(MESSAGE_PENALTY_MS, getRetryAfterMs(duplicateTimestamps, MESSAGE_DUPLICATE_MAX, 30000, now));
            state.blockedUntil = now + retryAfterMs;
            return { allowed: false, retryAfterMs, code: 'MESSAGE_DUPLICATE_LIMITED' };
        }
        duplicateTimestamps.push(now);
        state.duplicates.set(fingerprint, duplicateTimestamps);
    }

    state.all.push(now);
    conversationTimestamps.push(now);
    state.conversations.set(conversationKey, conversationTimestamps);

    if (userStates.size > 5000) {
        const staleBefore = now - 10 * 60 * 1000;
        for (const [key, candidate] of userStates.entries()) {
            if (candidate.lastSeen < staleBefore) userStates.delete(key);
        }
    }

    return { allowed: true, retryAfterMs: 0, code: null };
}

module.exports = { consumeMessageQuota };
