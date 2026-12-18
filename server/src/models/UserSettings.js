const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserSettings = sequelize.define('UserSettings', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true
    },
    theme: {
        type: DataTypes.ENUM('dark', 'light', 'purple'),
        defaultValue: 'dark'
    },
    language: {
        type: DataTypes.STRING(10),
        defaultValue: 'tr'
    },
    notifications_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    notification_sound: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    show_online_status: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    show_last_seen: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    show_read_receipts: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    // 0 = unused sessions never close by themselves
    session_timeout_minutes: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    location_sharing_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    media_auto_download: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    require_trusted_devices: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    ip_allowlist_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    ip_blocklist_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    voice_push_to_talk: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    voice_activation_threshold: {
        type: DataTypes.INTEGER,
        defaultValue: 35
    },
    voice_bitrate: {
        type: DataTypes.INTEGER,
        defaultValue: 64000
    },
    voice_echo_cancellation: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    voice_noise_suppression: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    voice_auto_gain: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    }
}, {
    tableName: 'user_settings',
    timestamps: true,
    underscored: true
});

module.exports = UserSettings;
