const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const BlockedUser = sequelize.define('BlockedUser', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    blocked_user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    reason: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    blocked_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    }
}, {
    tableName: 'blocked_users',
    timestamps: false,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['user_id', 'blocked_user_id']
        }
    ]
});

module.exports = BlockedUser;
