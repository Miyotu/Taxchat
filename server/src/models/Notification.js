const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const Notification = sequelize.define('Notification', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    announcement_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    type: {
        type: DataTypes.ENUM('message', 'call', 'group_invite', 'friend_request', 'system'),
        allowNull: false
    },
    title: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    body: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    data: {
        type: DataTypes.JSON,
        defaultValue: {}
    },
    is_read: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    read_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'notifications',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['user_id', 'is_read'] },
        { fields: ['created_at'] }
    ]
});

module.exports = Notification;
