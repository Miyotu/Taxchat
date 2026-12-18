const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// Binary collation: in the *_general_ci collations every emoji compares equal,
// which would make the unique index reject a second, different emoji.
const ServerMessageReaction = sequelize.define('ServerMessageReaction', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    message_id: { type: DataTypes.INTEGER, allowNull: false },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    emoji: { type: DataTypes.STRING(64), allowNull: false }
}, {
    tableName: 'server_message_reactions',
    timestamps: true,
    underscored: true,
    charset: 'utf8mb4',
    collate: 'utf8mb4_bin',
    indexes: [{ unique: true, name: 'server_message_reactions_unique', fields: ['message_id', 'user_id', 'emoji'] }]
});

module.exports = ServerMessageReaction;
