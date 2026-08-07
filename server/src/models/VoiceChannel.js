// VoiceChannel Model - Discord-style voice rooms
const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const VoiceChannel = sequelize.define('VoiceChannel', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: {
            model: 'conversations',
            key: 'id'
        }
    },
    name: {
        type: DataTypes.STRING(100),
        defaultValue: 'Ses Kanalı'
    },
    user_limit: {
        type: DataTypes.INTEGER,
        defaultValue: 0 // 0 = unlimited
    },
    bitrate: {
        type: DataTypes.INTEGER,
        defaultValue: 64000
    },
    lobby_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    created_by: {
        type: DataTypes.INTEGER,
        references: {
            model: 'users',
            key: 'id'
        }
    }
}, {
    tableName: 'voice_channels',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at'
});

module.exports = VoiceChannel;
