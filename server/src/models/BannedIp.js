const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const BannedIp = sequelize.define('BannedIp', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    ip_address: { type: DataTypes.STRING(45), allowNull: false, unique: true },
    reason: { type: DataTypes.STRING(255), allowNull: true },
    expires_at: { type: DataTypes.DATE, allowNull: true },
    created_by: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: 'banned_ips',
    timestamps: true,
    underscored: true
});

module.exports = BannedIp;
