const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerMember = sequelize.define('ServerMember', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    server_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'member'
    },
    role_ids: {
        type: DataTypes.JSON,
        allowNull: true
    }
}, {
    tableName: 'server_members',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['server_id', 'user_id'] }
    ]
});

module.exports = ServerMember;
