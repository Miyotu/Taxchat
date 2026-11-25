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
    }
}, {
    tableName: 'server_messages',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['channel_id', 'created_at'] }
    ]
});

module.exports = ServerMessage;
