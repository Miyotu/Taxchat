const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserSession = sequelize.define('UserSession', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    session_id: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true
    },
    token_hash: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    device_id: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    device_info: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    device_name: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    app_name: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    ip_address: {
        type: DataTypes.STRING(45),
        allowNull: true
    },
    is_trusted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    approval_token_hash: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    approval_expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    approved_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    refresh_token_hash: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    previous_refresh_token_hash: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    refresh_expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    refresh_rotated_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    reauthenticated_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    // The user cleared it from their login history; the row itself stays for
    // device trust, usage stats and the admin panel.
    history_hidden: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    last_activity: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    expires_at: {
        type: DataTypes.DATE,
        allowNull: false
    }
}, {
    tableName: 'user_sessions',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['user_id', 'is_active'] },
        { fields: ['token_hash'] },
        { fields: ['session_id'] },
        { fields: ['refresh_token_hash'] },
        { fields: ['reauthenticated_at'] }
    ]
});

module.exports = UserSession;
