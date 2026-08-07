const getAllowedOrigins = () => {
    const raw = process.env.CORS_ALLOWLIST || process.env.CLIENT_URL || '';
    const list = raw.split(',').map(s => s.trim()).filter(Boolean);
    return list;
};

const isOriginAllowed = (origin, allowlist) => {
    if (!origin) return false;
    return allowlist.some((allowed) => {
        if (allowed === '*') return true;
        return origin === allowed;
    });
};

const csrfOriginCheck = (req, res, next) => {
    const enabled = process.env.CSRF_ENABLED === 'true';
    if (!enabled) return next();

    const method = req.method.toUpperCase();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return next();

    const allowlist = getAllowedOrigins();
    if (allowlist.length === 0) return next();

    const origin = req.headers.origin;
    const referer = req.headers.referer;
    const allowNoOrigin = process.env.CSRF_ALLOW_NO_ORIGIN === 'true';

    if (!origin && !referer) {
        if (allowNoOrigin) return next();
        return res.status(403).json({ success: false, message: 'CSRF kontrolü başarısız' });
    }

    if (origin && isOriginAllowed(origin, allowlist)) {
        return next();
    }

    if (referer) {
        try {
            const refOrigin = new URL(referer).origin;
            if (isOriginAllowed(refOrigin, allowlist)) {
                return next();
            }
        } catch (error) {
            // fallthrough
        }
    }

    return res.status(403).json({ success: false, message: 'CSRF kontrolü başarısız' });
};

module.exports = { csrfOriginCheck, getAllowedOrigins, isOriginAllowed };
