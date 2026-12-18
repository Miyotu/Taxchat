const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerBan = sequelize.define('ServerBan', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    reason: { type: DataTypes.STRING(255), allowNull: true },
    banned_by: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: 'server_bans',
    timestamps: true,
    underscored: true,
    indexes: [{ unique: true, fields: ['server_id', 'user_id'] }]
});

module.exports = ServerBan;
