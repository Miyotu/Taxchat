const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerMember = sequelize.define('ServerMember', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    server_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'member'
    },
    role_ids: {
        type: DataTypes.JSON,
        allowNull: true
    },
    nickname: { type: DataTypes.STRING(64), allowNull: true },
    avatar_url: { type: DataTypes.STRING(255), allowNull: true },
    timeout_until: { type: DataTypes.DATE, allowNull: true },
    notify_level: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'mentions' },
    is_muted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    channel_notify: { type: DataTypes.JSON, allowNull: true },
    // Muted for everyone in this server's voice channels by a moderator
    voice_muted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
}, {
    tableName: 'server_members',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['server_id', 'user_id'] }
    ]
});

module.exports = ServerMember;
