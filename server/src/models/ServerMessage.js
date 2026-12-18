const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerMessage = sequelize.define('ServerMessage', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    channel_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    content: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    is_pinned: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    pinned_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    message_type: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'text'
    },
    file_url: { type: DataTypes.STRING(255), allowNull: true },
    file_name: { type: DataTypes.STRING(255), allowNull: true },
    file_size: { type: DataTypes.INTEGER, allowNull: true },
    reply_to_id: { type: DataTypes.INTEGER, allowNull: true },
    edited_at: { type: DataTypes.DATE, allowNull: true },
    mentions: { type: DataTypes.JSON, allowNull: true },
    role_options: { type: DataTypes.JSON, allowNull: true }
}, {
    tableName: 'server_messages',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['channel_id', 'created_at'] }
    ]
});

module.exports = ServerMessage;
