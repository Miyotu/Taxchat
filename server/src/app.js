require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');

const routes = require('./routes');
const updatesRoutes = require('./routes/updates');
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler');
const { csrfOriginCheck, getAllowedOrigins, isOriginAllowed } = require('./middleware/csrf');

const app = express();

// Security middleware
const cspEnabled = process.env.CSP_ENABLED === 'true';
const enforceHttps = process.env.ENFORCE_HTTPS === 'true';

function resolveTrustProxy(value) {
    const normalized = String(value ?? 'loopback').trim();
    if (!normalized || /^(false|off|no)$/i.test(normalized)) return false;
    if (/^(true|on|yes)$/i.test(normalized)) return 1;
    if (/^\d+$/.test(normalized)) return Number(normalized);
    return normalized;
}

// Reverse-proxy trust is independent from HTTPS enforcement. Trusting only
// loopback by default supports a same-host Nginx/IIS/Caddy proxy without
// allowing direct remote clients to spoof X-Forwarded-For.
const trustProxy = resolveTrustProxy(process.env.TRUST_PROXY);
app.set('trust proxy', trustProxy);

app.use(helmet({
    contentSecurityPolicy: cspEnabled ? {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: [
                "'self'",
                "'unsafe-inline'",
                "'wasm-unsafe-eval'",
                'https://cdn.socket.io',
                'https://kit.fontawesome.com',
                'https://hcaptcha.com',
                'https://*.hcaptcha.com',
                'https://static.cloudflareinsights.com'
            ],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "blob:", "https:"],
            connectSrc: ["'self'", "https:", "wss:", "ws:", 'https://cloudflareinsights.com'],
            fontSrc: ["'self'", "data:", "https:"],
            mediaSrc: ["'self'", 'blob:', 'https:'],
            frameSrc: ["'self'", 'https://hcaptcha.com', 'https://*.hcaptcha.com'],
            objectSrc: ["'none'"],
            frameAncestors: ["'self'"]
        }
    } : false,
    hsts: enforceHttps ? {
        maxAge: 15552000,
        includeSubDomains: true,
        preload: true
    } : false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    crossOriginEmbedderPolicy: false
}));

const allowlist = getAllowedOrigins();
app.use(cors({
    origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowlist.length === 0 || allowlist.includes('*') || isOriginAllowed(origin, allowlist)) {
            return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition']
}));

if (enforceHttps) {
    app.use((req, res, next) => {
        if (req.secure) return next();
        if (process.env.HTTPS_REDIRECT === 'true') {
            return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
        }
        return res.status(403).json({ success: false, message: 'HTTPS gerekli' });
    });
}

app.use(csrfOriginCheck);

// Rate limiting
const limiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 minute
    max: 200, // Limit each IP to 200 requests per minute
    message: { error: 'Too many requests, please try again later.' }
});
app.use('/api/', limiter);
app.use('/api/', require('./utils/accountState').ipBanGuard);

// Body parsing
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Website and browser client
const bundledClientPath = path.resolve(__dirname, '../public/client');
const sourceClientPath = path.resolve(__dirname, '../../client');
const configuredClientPath = process.env.WEB_CLIENT_PATH
    ? path.resolve(process.env.WEB_CLIENT_PATH)
    : null;
const hasBundledClient = fs.existsSync(path.join(bundledClientPath, 'src/web/site.html'));
const clientPath = configuredClientPath || (hasBundledClient ? bundledClientPath : sourceClientPath);
const webPath = path.join(clientPath, 'src/web');
const clientPagesPath = path.join(clientPath, 'src/pages');
const bundledDownloadsPath = path.resolve(__dirname, '../public/downloads');
const sourceDownloadsPath = path.join(sourceClientPath, 'dist');
const clientDistPath = process.env.DOWNLOADS_PATH
    ? path.resolve(process.env.DOWNLOADS_PATH)
    : (fs.existsSync(bundledDownloadsPath) ? bundledDownloadsPath : sourceDownloadsPath);
const staticOptions = {
    etag: true,
    maxAge: process.env.NODE_ENV === 'production' ? '1d' : 0
};

const codeStaticOptions = {
    etag: true,
    maxAge: 0,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }
};

app.use('/web', express.static(webPath, codeStaticOptions));
app.use('/assets', express.static(path.join(clientPath, 'assets'), staticOptions));
app.get('/assets/icons/logo.png', (req, res) => res.redirect(301, '/assets/images/logo.png'));
app.use('/css', express.static(path.join(clientPath, 'src/css'), codeStaticOptions));
app.use('/js', express.static(path.join(clientPath, 'src/js'), codeStaticOptions));

const websiteRoutes = ['/', '/download', '/help', '/safety', '/status', '/terms', '/privacy', '/cookies', '/guidelines'];
app.get(websiteRoutes, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.join(webPath, 'site.html'));
});

const browserClientRoutes = {
    '/login': 'login.html',
    '/register': 'register.html',
    '/age-restricted': 'age-restricted.html',
    '/app': 'main.html',
    '/settings': 'settings.html',
    '/call': 'call.html',
    '/admin': 'admin.html'
};

Object.entries(browserClientRoutes).forEach(([route, file]) => {
    app.get(route, (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(path.join(clientPagesPath, file));
    });
});

app.get('/download/windows', (req, res) => {
    if (!fs.existsSync(clientDistPath)) {
        return res.status(404).json({ success: false, message: 'Kurulum paketi bulunamadı' });
    }

    const installer = fs.readdirSync(clientDistPath)
        .filter((file) => /^AethroWire Setup .+\.exe$/i.test(file))
        .map((file) => ({ file, modifiedAt: fs.statSync(path.join(clientDistPath, file)).mtimeMs }))
        .sort((left, right) => right.modifiedAt - left.modifiedAt)[0];

    if (!installer) {
        return res.status(404).json({ success: false, message: 'Kurulum paketi bulunamadı' });
    }

    return res.download(path.join(clientDistPath, installer.file), 'AethroWire-Setup.exe');
});

// Static files for uploads with CORS headers
const uploadsPath = path.join(__dirname, '../uploads');
const avatarsPath = path.join(uploadsPath, 'avatars');
const avatarPlaceholderSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="none">',
    '<circle cx="50" cy="50" r="50" fill="#151822"/>',
    '<circle cx="50" cy="36" r="18" fill="#3a4358"/>',
    '<path d="M24 84c4-14 15-24 26-24s22 10 26 24" fill="#3a4358"/>',
    '</svg>'
].join('');
const setUploadCors = (req, res, next) => {
    const origin = req.headers.origin;
    if (allowlist.includes('*')) {
        res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (origin && isOriginAllowed(origin, allowlist)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
};

const sendAvatarPlaceholder = (res) => {
    res.status(200);
    res.type('image/svg+xml');
    return res.send(avatarPlaceholderSvg);
};

const serveAvatarWithFallback = (req, res) => {
    const requestedPath = String(req.path || '')
        .replace(/^[/\\]+/, '')
        .trim();

    if (!requestedPath) {
        return sendAvatarPlaceholder(res);
    }

    const avatarFilePath = path.resolve(avatarsPath, requestedPath);
    const avatarsRootPath = path.resolve(avatarsPath);
    if (!avatarFilePath.startsWith(`${avatarsRootPath}${path.sep}`) && avatarFilePath !== avatarsRootPath) {
        return sendAvatarPlaceholder(res);
    }

    if (fs.existsSync(avatarFilePath) && fs.statSync(avatarFilePath).isFile()) {
        return res.sendFile(avatarFilePath);
    }

    return sendAvatarPlaceholder(res);
};

app.use('/uploads', setUploadCors, express.static(uploadsPath));
app.use('/avatars', setUploadCors, serveAvatarWithFallback);
app.use('/media', setUploadCors, express.static(path.join(uploadsPath, 'media')));
app.use('/files', setUploadCors, express.static(path.join(uploadsPath, 'files')));

// Updates route (for electron-updater)
app.use('/updates', updatesRoutes);

// API Routes
app.use('/api', routes);

// Health check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handling
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
