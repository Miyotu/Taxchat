const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const Conversation = sequelize.define('Conversation', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    type: {
        type: DataTypes.ENUM('private', 'group'),
        allowNull: false,
        defaultValue: 'private'
    },
    name: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    description: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    avatar_url: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    created_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    max_members: {
        type: DataTypes.INTEGER,
        defaultValue: 10
    },
    is_shareable: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    custom_emojis: {
        type: DataTypes.JSON,
        allowNull: true,
        defaultValue: []
    },
    // Set in the admin panel only, see utils/moderationRules.js.
    admin_settings: {
        type: DataTypes.JSON,
        allowNull: true
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    last_message_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'conversations',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['type'] },
        { fields: ['last_message_at'] }
    ]
});

module.exports = Conversation;
