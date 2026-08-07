const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;
const { encryptMessage, isEncryptedMessage } = require('../utils/messageEncryption');

const protectMessageFields = (target) => {
    ['content', 'deleted_content'].forEach((field) => {
        const value = typeof target.getDataValue === 'function'
            ? target.getDataValue(field)
            : target[field];
        if (typeof value !== 'string' || !value || isEncryptedMessage(value)) return;
        const encrypted = encryptMessage(value);
        if (typeof target.setDataValue === 'function') target.setDataValue(field, encrypted);
        else target[field] = encrypted;
    });
};

const Message = sequelize.define('Message', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    sender_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    content: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    message_type: {
        type: DataTypes.ENUM('text', 'image', 'video', 'file', 'audio', 'gif', 'sticker', 'poll', 'system'),
        defaultValue: 'text'
    },
    file_url: {
        type: DataTypes.STRING(500),
        allowNull: true
    },
    file_name: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    file_size: {
        type: DataTypes.BIGINT,
        allowNull: true
    },
    file_mime_type: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    reply_to_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    forwarded_from_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    is_edited: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    edited_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    is_deleted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    deleted_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    deleted_content: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    is_pinned: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    pinned_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    pinned_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    }
}, {
    tableName: 'messages',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['conversation_id', 'created_at'] },
        { fields: ['sender_id'] }
    ],
    hooks: {
        beforeSave: protectMessageFields,
        beforeBulkCreate: (messages) => messages.forEach(protectMessageFields),
        beforeBulkUpdate: (options) => protectMessageFields(options.attributes || {})
    }
});

module.exports = Message;
