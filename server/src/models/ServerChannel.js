const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ServerChannel = sequelize.define('ServerChannel', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    server_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    name: {
        type: DataTypes.STRING(100),
        allowNull: false
    },
    type: {
        type: DataTypes.STRING(20),
        allowNull: false,
        defaultValue: 'text'
    },
    position: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    category_id: {
        type: DataTypes.INTEGER,
        allowNull: true
    }
}, {
    tableName: 'server_channels',
    timestamps: true,
    underscored: true
});

module.exports = ServerChannel;
