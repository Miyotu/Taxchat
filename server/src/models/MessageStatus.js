const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const MessageStatus = sequelize.define('MessageStatus', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    message_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    status: {
        type: DataTypes.ENUM('sent', 'delivered', 'read'),
        defaultValue: 'sent'
    },
    delivered_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    read_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'message_status',
    timestamps: false,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['message_id', 'user_id']
        },
        { fields: ['message_id'] }
    ]
});

module.exports = MessageStatus;
