const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerAuditLog = sequelize.define('ServerAuditLog', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    user_id: { type: DataTypes.INTEGER, allowNull: true },
    action: { type: DataTypes.STRING(60), allowNull: false },
    target_type: { type: DataTypes.STRING(30), allowNull: true },
    target_id: { type: DataTypes.INTEGER, allowNull: true },
    metadata: { type: DataTypes.JSON, allowNull: true }
}, {
    tableName: 'server_audit_logs',
    timestamps: true,
    updatedAt: false,
    underscored: true,
    indexes: [{ fields: ['server_id', 'created_at'] }]
});

module.exports = ServerAuditLog;
