const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;
const { encryptMessage, isEncryptedMessage } = require('../utils/messageEncryption');

const protectEditFields = (target) => {
    ['old_content', 'new_content'].forEach((field) => {
        const value = typeof target.getDataValue === 'function'
            ? target.getDataValue(field)
            : target[field];
        if (typeof value !== 'string' || !value || isEncryptedMessage(value)) return;
        const encrypted = encryptMessage(value);
        if (typeof target.setDataValue === 'function') target.setDataValue(field, encrypted);
        else target[field] = encrypted;
    });
};

const MessageEdit = sequelize.define('MessageEdit', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    message_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    editor_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    old_content: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    new_content: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    edited_at: {
        type: DataTypes.DATE,
        allowNull: false
    }
}, {
    tableName: 'message_edits',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['message_id', 'edited_at'] },
        { fields: ['editor_id'] }
    ],
    hooks: {
        beforeSave: protectEditFields,
        beforeBulkCreate: (edits) => edits.forEach(protectEditFields),
        beforeBulkUpdate: (options) => protectEditFields(options.attributes || {})
    }
});

module.exports = MessageEdit;
