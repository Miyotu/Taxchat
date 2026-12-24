const http = require('http');
const path = require('path');
const dotenv = require('dotenv');
const { Sequelize } = require('sequelize');
const { loadSecrets } = require('./src/config/secrets');
const { logError } = require('./src/utils/logger');

// `npm start` is normally executed from /server while the project-wide .env
// lives one directory above. Load a server-specific file first, then use the
// root file as a fallback so SMTP, CAPTCHA and database settings are consistent.
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });
loadSecrets();
const app = require('./src/app');
const { initSocket } = require('./src/socket');
const { sequelize, Poll, PollOption, PollVote, PremiumCode, Achievement, UserAchievement, EmailChangeRequest, MessageEdit, CommunityServer, ServerMember, ServerChannel, ServerMessage, ServerCategory, ServerRole, ServerEmoji, ServerAuditLog, ServerInvite, ServerBan, ServerBot, ServerChannelRead, ServerMessageReaction, AdminNote, BannedIp, Badge, UserBadge } = require('./src/models');
const { seedDefaultAchievements } = require('./src/utils/achievements');
const { assertMessageEncryptionReady } = require('./src/utils/messageEncryption');

const PORT = process.env.PORT || 3000;

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.IO
initSocket(server);

// Database connection and server start
async function startServer() {
    try {
        const encryptionStatus = assertMessageEncryptionReady();
        console.log(`✅ Message encryption ready (${encryptionStatus.activeVersion}).`);

        // Test database connection
        await sequelize.authenticate();
        console.log('✅ Database connection established successfully.');

        // Ensure poll tables exist (create if missing)
        try {
            await Poll.sync();
            await PollOption.sync();
            await PollVote.sync();
            await PremiumCode.sync();
            await Achievement.sync();
            await UserAchievement.sync();
            await EmailChangeRequest.sync();
            await MessageEdit.sync();
            await CommunityServer.sync();
            await ServerMember.sync();
            await ServerChannel.sync();
            await ServerMessage.sync();
            const queryInterface = sequelize.getQueryInterface();
            const conversationColumns = await queryInterface.describeTable('conversations');
            const userColumns = await queryInterface.describeTable('users');
            // First, because every user query reads this column.
            if (!userColumns.is_bot) {
                await queryInterface.addColumn('users', 'is_bot', {
                    type: Sequelize.BOOLEAN,
                    allowNull: false,
                    defaultValue: false
                });
            }
            if (!conversationColumns.is_shareable) {
                await queryInterface.addColumn('conversations', 'is_shareable', {
                    type: Sequelize.BOOLEAN,
                    allowNull: false,
                    defaultValue: false
                });
            }
            if (!conversationColumns.custom_emojis) {
                await queryInterface.addColumn('conversations', 'custom_emojis', {
                    type: Sequelize.JSON,
                    allowNull: true
                });
            }
            const communityServerColumns = await queryInterface.describeTable('community_servers');
            const serverMessageColumns = await queryInterface.describeTable('server_messages');
            if (!serverMessageColumns.is_pinned) {
                await queryInterface.addColumn('server_messages', 'is_pinned', {
                    type: Sequelize.BOOLEAN,
                    allowNull: false,
                    defaultValue: false
                });
            }
            if (!serverMessageColumns.pinned_at) {
                await queryInterface.addColumn('server_messages', 'pinned_at', {
                    type: Sequelize.DATE,
                    allowNull: true
                });
            }
            await ServerCategory.sync();
            await ServerRole.sync();
            await ServerEmoji.sync();
            await ServerAuditLog.sync();
            await ServerInvite.sync();
            await ServerBan.sync();
            await ServerBot.sync();
            await ServerChannelRead.sync();
            await ServerMessageReaction.sync();
            await AdminNote.sync();
            await BannedIp.sync();
            await Badge.sync();
            if (!(await queryInterface.describeTable('badges')).rarity) {
                await queryInterface.addColumn('badges', 'rarity', { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'common' });
            }
            await UserBadge.sync();
            try {
                await require('./src/utils/badges').ensureDefaultBadges();
            } catch (badgeError) {
                console.error('Default badges could not be prepared:', badgeError.message);
            }
            const ensureColumns = async (table, defs) => {
                const cols = await queryInterface.describeTable(table);
                for (const [name, def] of Object.entries(defs)) {
                    if (!cols[name]) await queryInterface.addColumn(table, name, def);
                }
            };
            // TEXT stops at 64 KB, which a long emoji list can exceed.
            const settingColumns = await queryInterface.describeTable('system_settings');
            if (String(settingColumns.setting_value?.type).toUpperCase() === 'TEXT') {
                await queryInterface.changeColumn('system_settings', 'setting_value', {
                    type: Sequelize.TEXT('medium'),
                    allowNull: true
                });
            }
            await ensureColumns('community_servers', { admin_settings: { type: Sequelize.JSON, allowNull: true } });
            await ensureColumns('conversations', { admin_settings: { type: Sequelize.JSON, allowNull: true } });
            await ensureColumns('user_sessions', {
                history_hidden: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
                previous_refresh_token_hash: { type: Sequelize.STRING(64), allowNull: true }
            });
            // Sessions used to close after 7 days by default; now they stay open
            // unless the user picks a limit. The old column default marks a
            // database that has not been moved over yet, so this runs once.
            const userSettingColumns = await queryInterface.describeTable('user_settings');
            if (String(userSettingColumns.session_timeout_minutes?.defaultValue) === '10080') {
                const { buildSessionExpiry, NEVER } = require('./src/utils/sessionLifetime');
                await sequelize.query('UPDATE user_settings SET session_timeout_minutes = 0 WHERE session_timeout_minutes = 10080');
                await sequelize.query(
                    `UPDATE user_sessions s LEFT JOIN user_settings u ON u.user_id = s.user_id
                     SET s.expires_at = :expiresAt, s.refresh_expires_at = :expiresAt
                     WHERE s.is_active = 1 AND s.expires_at > :now AND COALESCE(u.session_timeout_minutes, 0) = 0`,
                    { replacements: { expiresAt: buildSessionExpiry(NEVER), now: new Date() } }
                );
                await queryInterface.changeColumn('user_settings', 'session_timeout_minutes', {
                    type: Sequelize.INTEGER,
                    allowNull: true,
                    defaultValue: 0
                });
            }
            await ensureColumns('server_messages', {
                message_type: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'text' },
                file_url: { type: Sequelize.STRING(255), allowNull: true },
                file_name: { type: Sequelize.STRING(255), allowNull: true },
                file_size: { type: Sequelize.INTEGER, allowNull: true },
                reply_to_id: { type: Sequelize.INTEGER, allowNull: true },
                edited_at: { type: Sequelize.DATE, allowNull: true },
                mentions: { type: Sequelize.JSON, allowNull: true },
                role_options: { type: Sequelize.JSON, allowNull: true }
            });
            await ensureColumns('server_channels', {
                type: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'text' },
                position: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
                category_id: { type: Sequelize.INTEGER, allowNull: true },
                permission_overwrites: { type: Sequelize.JSON, allowNull: true },
                slowmode_seconds: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
                user_limit: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 }
            });
            await ensureColumns('server_members', {
                role: { type: Sequelize.STRING(20), allowNull: false, defaultValue: 'member' },
                role_ids: { type: Sequelize.JSON, allowNull: true },
                nickname: { type: Sequelize.STRING(64), allowNull: true },
                avatar_url: { type: Sequelize.STRING(255), allowNull: true },
                timeout_until: { type: Sequelize.DATE, allowNull: true },
                notify_level: { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'mentions' },
                is_muted: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false },
                channel_notify: { type: Sequelize.JSON, allowNull: true },
                voice_muted: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false }
            });
            if (!communityServerColumns.icon_url) {
                await queryInterface.addColumn('community_servers', 'icon_url', {
                    type: Sequelize.STRING(255),
                    allowNull: true
                });
            }
            if (!userColumns.badge_icon_url) {
                await queryInterface.addColumn('users', 'badge_icon_url', {
                    type: Sequelize.STRING(255),
                    allowNull: true
                });
            }
            if (!userColumns.profile_banner_url) {
                await queryInterface.addColumn('users', 'profile_banner_url', {
                    type: Sequelize.STRING(255),
                    allowNull: true
                });
            }
            if (!userColumns.profile_design) {
                await queryInterface.addColumn('users', 'profile_design', {
                    type: Sequelize.STRING(50),
                    allowNull: false,
                    defaultValue: 'aurora'
                });
            }
            if (!userColumns.profile_links) {
                await queryInterface.addColumn('users', 'profile_links', {
                    type: Sequelize.JSON,
                    allowNull: true
                });
            }
            if (!userColumns.date_of_birth) {
                await queryInterface.addColumn('users', 'date_of_birth', {
                    type: Sequelize.DATEONLY,
                    allowNull: true
                });
            }
            if (!userColumns.email_changed_at) {
                await queryInterface.addColumn('users', 'email_changed_at', {
                    type: Sequelize.DATE,
                    allowNull: true
                });
            }
            if (!userColumns.featured_achievements) {
                await queryInterface.addColumn('users', 'featured_achievements', {
                    type: Sequelize.JSON,
                    allowNull: true
                });
            }
            await seedDefaultAchievements();
            await require('./src/utils/serverBot').ensureBotUser();
            await require('./src/utils/accountState').refreshSystemUser();
            console.log('✅ Poll, premium and profile tables ready.');
        } catch (syncError) {
            console.warn('⚠️ Poll tables sync skipped/failed:', syncError.message || syncError);
        }

        // Sync models (only in development, and only for structure check - no alter)
        // Use alter: true only when you need to add new columns
        // await sequelize.sync({ alter: true });
        console.log('✅ Database models ready.');

        // Start server - bind to 0.0.0.0 for external access
        server.listen(PORT, '0.0.0.0', () => {
            console.log(`🚀 ChatFlow Server running on port ${PORT}`);
            console.log(`📡 Environment: ${process.env.NODE_ENV || 'development'}`);
            console.log(`🌐 API URL: http://0.0.0.0:${PORT}/api`);
            console.log(`💬 Socket.IO ready for connections`);
        });
    } catch (error) {
        console.error('❌ Unable to start server:', error);
        process.exit(1);
    }
}

const originalConsoleError = console.error;
console.error = (...args) => {
    const logFile = logError(args);
    originalConsoleError(`❌ Hata oluştu. Log: ${logFile}`);
};

process.on('uncaughtException', (error) => {
    const logFile = logError([error]);
    originalConsoleError(`❌ Beklenmeyen hata. Log: ${logFile}`);
    process.exit(1);
});

process.on('unhandledRejection', (reason) => {
    const logFile = logError([reason]);
    originalConsoleError(`❌ Promise hatası. Log: ${logFile}`);
});

// Handle graceful shutdown
process.on('SIGTERM', () => {
    console.log('SIGTERM received. Shutting down gracefully...');
    server.close(() => {
        console.log('Server closed.');
        sequelize.close();
        process.exit(0);
    });
});

startServer();
