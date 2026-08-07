const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const CallParticipant = sequelize.define('CallParticipant', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    call_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    status: {
        type: DataTypes.ENUM('ringing', 'joined', 'left', 'declined', 'missed'),
        defaultValue: 'ringing'
    },
    joined_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    left_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    is_muted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_video_off: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    is_screen_sharing: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    }
}, {
    tableName: 'call_participants',
    timestamps: false,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['call_id', 'user_id']
        }
    ]
});

module.exports = CallParticipant;
