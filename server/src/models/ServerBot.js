const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// The official bot's settings in one server. custom_name / custom_avatar_url
// stay stored when the owner's subscription ends, but are not shown.
const ServerBot = sequelize.define('ServerBot', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    enabled: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    custom_name: { type: DataTypes.STRING(32), allowNull: true },
    custom_avatar_url: { type: DataTypes.STRING(255), allowNull: true },
    settings: { type: DataTypes.JSON, allowNull: true }
}, {
    tableName: 'server_bots',
    timestamps: true,
    underscored: true,
    indexes: [{ unique: true, fields: ['server_id'] }]
});

module.exports = ServerBot;
