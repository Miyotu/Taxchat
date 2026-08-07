const SENSITIVE_KEYS = [
    'password',
    'password_hash',
    'token',
    'refreshToken',
    'refresh_token',
    'authorization',
    'two_factor_secret',
    'two_factor_backup_codes',
    'email',
    'ip_address'
];

const redactString = (value) => {
    if (!value) return value;
    let result = String(value);
    result = result.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]');
    result = result.replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[REDACTED_PHONE]');
    result = result.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED_TOKEN]');
    return result;
};

const redactObject = (input) => {
    if (!input || typeof input !== 'object') return input;
    if (Array.isArray(input)) return input.map(redactObject);

    const output = {};
    Object.entries(input).forEach(([key, value]) => {
        if (SENSITIVE_KEYS.includes(key)) {
            output[key] = '[REDACTED]';
            return;
        }
        if (typeof value === 'string') {
            output[key] = redactString(value);
            return;
        }
        output[key] = redactObject(value);
    });
    return output;
};

const redact = (value) => {
    if (typeof value === 'string') return redactString(value);
    if (typeof value === 'object') return redactObject(value);
    return value;
};

module.exports = { redact, redactObject, redactString };
