const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// permissions: { manageServer, manageChannels, manageRoles, manageMessages, kickMembers, manageEmojis, viewAuditLog, createInvite }
const ServerRole = sequelize.define('ServerRole', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(60), allowNull: false },
    color: { type: DataTypes.STRING(9), allowNull: true },
    position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    permissions: { type: DataTypes.JSON, allowNull: true }
}, {
    tableName: 'server_roles',
    timestamps: true,
    underscored: true,
    indexes: [{ fields: ['server_id'] }]
});

module.exports = ServerRole;
