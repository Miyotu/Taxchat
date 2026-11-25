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
const { sequelize, Poll, PollOption, PollVote, PremiumCode, Achievement, UserAchievement, EmailChangeRequest, MessageEdit, CommunityServer, ServerMember, ServerChannel, ServerMessage } = require('./src/models');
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
