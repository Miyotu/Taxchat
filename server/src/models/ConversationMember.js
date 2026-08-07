const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ConversationMember = sequelize.define('ConversationMember', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    role: {
        type: DataTypes.ENUM('owner', 'admin', 'moderator', 'member'),
        defaultValue: 'member'
    },
    nickname: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    notifications_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    is_muted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    muted_until: {
        type: DataTypes.DATE,
        allowNull: true
    },
    joined_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    left_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'conversation_members',
    timestamps: false,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['conversation_id', 'user_id']
        },
        { fields: ['conversation_id'] },
        { fields: ['user_id'] }
    ]
});

module.exports = ConversationMember;
