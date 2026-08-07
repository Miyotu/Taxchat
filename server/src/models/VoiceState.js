// VoiceState Model - Who is in which voice channel
const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const VoiceState = sequelize.define('VoiceState', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    channel_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: {
            model: 'voice_channels',
            key: 'id'
        }
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: true, // Bir kullanıcı aynı anda sadece bir kanalda olabilir
        references: {
            model: 'users',
            key: 'id'
        }
    },
    is_muted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_deafened: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_self_muted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_self_deafened: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_streaming: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_video_on: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    joined_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    }
}, {
    tableName: 'voice_states',
    timestamps: false
});

module.exports = VoiceState;
