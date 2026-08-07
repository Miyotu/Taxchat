const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const CallHistory = sequelize.define('CallHistory', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    caller_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    call_type: {
        type: DataTypes.ENUM('voice', 'video', 'group_voice', 'group_video', 'screen_share'),
        allowNull: false
    },
    status: {
        type: DataTypes.ENUM('ringing', 'ongoing', 'ended', 'missed', 'declined', 'busy', 'failed'),
        allowNull: false,
        defaultValue: 'ringing'
    },
    started_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    answered_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    ended_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    duration: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    end_reason: {
        type: DataTypes.STRING(50),
        allowNull: true
    }
}, {
    tableName: 'call_history',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['conversation_id'] },
        { fields: ['caller_id'] }
    ]
});

module.exports = CallHistory;
