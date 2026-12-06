const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerEmoji = sequelize.define('ServerEmoji', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(40), allowNull: false },
    image_url: { type: DataTypes.STRING(255), allowNull: false },
    created_by: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: 'server_emojis',
    timestamps: true,
    underscored: true,
    indexes: [{ unique: true, fields: ['server_id', 'name'] }]
});

module.exports = ServerEmoji;
