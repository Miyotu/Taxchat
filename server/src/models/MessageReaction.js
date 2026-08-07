const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const MessageReaction = sequelize.define('MessageReaction', {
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
    emoji: {
        type: DataTypes.STRING(50),
        allowNull: false
    }
}, {
    tableName: 'message_reactions',
    timestamps: true,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['message_id', 'user_id', 'emoji']
        },
        { fields: ['message_id'] }
    ]
});

module.exports = MessageReaction;
