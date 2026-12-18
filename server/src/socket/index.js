const socketIO = require('socket.io');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { User, UserSession, UserSettings, UserIpRule } = require('../models');
const { isBanActive } = require('../utils/accountState');
const chatHandler = require('./chatHandler');
const callHandler = require('./callHandler');
const statusHandler = require('./statusHandler');
const voiceHandler = require('./voiceHandler');
const serverHandler = require('./serverHandler');
const serverVoiceHandler = require('./serverVoiceHandler');

let io;

const normalizeIp = (ip) => {
    if (!ip) return '';
    return ip.startsWith('::ffff:') ? ip.slice(7) : ip;
};

const initSocket = (server) => {
    const socketOriginsRaw = process.env.CORS_ALLOWLIST || process.env.CLIENT_URL || '*';
    const socketOrigins = socketOriginsRaw === '*'
        ? '*'
        : socketOriginsRaw.split(',').map(s => s.trim()).filter(Boolean);

    io = socketIO(server, {
        cors: {
            origin: socketOrigins,
            methods: ['GET', 'POST'],
            credentials: true
        },
        pingTimeout: 60000,
        pingInterval: 25000
    });

    // Authentication middleware
    io.use(async (socket, next) => {
        try {
            const token = socket.handshake.auth.token || socket.handshake.query.token;
            
            if (!token) {
                return next(new Error('Authentication required'));
            }

            const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
            if (process.env.SOCKET_TOKEN_REQUIRED === 'true' && decoded.type !== 'socket') {
                return next(new Error('Socket token required'));
            }
            socket.userId = decoded.userId;
            socket.user = decoded;

            // Validate session (if available)
            let session = null;
            if (decoded?.sid) {
                session = await UserSession.findOne({
                    where: { user_id: decoded.userId, session_id: decoded.sid, is_active: true }
                });
            } else {
                const sessions = await UserSession.findAll({
                    where: { user_id: decoded.userId, is_active: true }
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
                return next(new Error('Session invalid'));
            }

            const account = await User.findByPk(decoded.userId, { attributes: ['id', 'is_active', 'is_banned', 'banned_until'] });
            if (!account?.is_active || isBanActive(account)) {
                return next(new Error('Account disabled'));
            }

            if (session.expires_at && new Date(session.expires_at) < new Date()) {
                await session.update({ is_active: false });
                return next(new Error('Session expired'));
            }

            try {
                const settings = await UserSettings.findOne({ where: { user_id: decoded.userId } });
                if (settings?.ip_allowlist_enabled || settings?.ip_blocklist_enabled) {
                    const ip = normalizeIp(socket.handshake.address);
                    if (settings.ip_blocklist_enabled) {
                        const blocked = await UserIpRule.findOne({
                            where: { user_id: decoded.userId, rule_type: 'block', ip_address: ip }
                        });
                        if (blocked) {
                            return next(new Error('IP blocked'));
                        }
                    }
                    if (settings.ip_allowlist_enabled) {
                        const allowCount = await UserIpRule.count({
                            where: { user_id: decoded.userId, rule_type: 'allow' }
                        });
                        if (allowCount > 0) {
                            const allowed = await UserIpRule.findOne({
                                where: { user_id: decoded.userId, rule_type: 'allow', ip_address: ip }
                            });
                            if (!allowed) {
                                return next(new Error('IP not allowed'));
                            }
                        }
                    }
                }

                if (settings?.require_trusted_devices) {
                    const trustedCount = await UserSession.count({
                        where: { user_id: decoded.userId, is_trusted: true }
                    });
                    if (trustedCount > 0 && !session.is_trusted) {
                        return next(new Error('Device not trusted'));
                    }
                }
            } catch (ipError) {
                console.warn('Socket IP rule check failed:', ipError.message);
            }

            socket.session = session;
            socket.sessionId = session.session_id;
            next();
        } catch (error) {
            next(new Error('Invalid token'));
        }
    });

    io.on('connection', (socket) => {
        console.log(`👤 User connected: ${socket.userId}`);

        // Join user's personal room
        socket.join(`user:${socket.userId}`);

        // Initialize handlers
        chatHandler(io, socket);
        callHandler(io, socket);
        statusHandler(io, socket);
        voiceHandler(io, socket);
        serverHandler(io, socket);
        serverVoiceHandler(io, socket);

        // Handle disconnection
        socket.on('disconnect', (reason) => {
            console.log(`👋 User disconnected: ${socket.userId}, reason: ${reason}`);
            statusHandler.handleDisconnect(io, socket);
        });

        // Handle errors
        socket.on('error', (error) => {
            console.error(`Socket error for user ${socket.userId}:`, error);
        });
    });

    console.log('🔌 Socket.IO initialized');
    return io;
};

const getIO = () => {
    if (!io) {
        throw new Error('Socket.IO not initialized');
    }
    return io;
};

module.exports = { initSocket, getIO };
