const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const MessageStar = sequelize.define('MessageStar', {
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
    }
}, {
    tableName: 'message_stars',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { unique: true, fields: ['message_id', 'user_id'] },
        { fields: ['user_id'] },
        { fields: ['message_id'] }
    ]
});

module.exports = MessageStar;
