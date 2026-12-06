const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerInvite = sequelize.define('ServerInvite', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    code: { type: DataTypes.STRING(16), allowNull: false, unique: true },
    created_by: { type: DataTypes.INTEGER, allowNull: true },
    expires_at: { type: DataTypes.DATE, allowNull: true },
    max_uses: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    uses: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, {
    tableName: 'server_invites',
    timestamps: true,
    underscored: true
});

module.exports = ServerInvite;
