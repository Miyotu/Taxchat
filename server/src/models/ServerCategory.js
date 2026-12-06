const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerCategory = sequelize.define('ServerCategory', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    server_id: { type: DataTypes.INTEGER, allowNull: false },
    name: { type: DataTypes.STRING(100), allowNull: false },
    position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, {
    tableName: 'server_categories',
    timestamps: true,
    underscored: true,
    indexes: [{ fields: ['server_id'] }]
});

module.exports = ServerCategory;
