const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const FriendRequest = sequelize.define('FriendRequest', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    sender_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    receiver_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    status: {
        type: DataTypes.ENUM('pending', 'accepted', 'rejected'),
        defaultValue: 'pending'
    },
    message: {
        type: DataTypes.STRING(255),
        allowNull: true
    }
}, {
    tableName: 'friend_requests',
    timestamps: true,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['sender_id', 'receiver_id']
        }
    ]
});

module.exports = FriendRequest;
