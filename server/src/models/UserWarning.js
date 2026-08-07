const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserWarning = sequelize.define('UserWarning', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    title: {
        type: DataTypes.STRING(120),
        allowNull: false
    },
    message: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    severity: {
        type: DataTypes.ENUM('info', 'warning', 'critical'),
        defaultValue: 'warning'
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    created_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    dismissed_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    dismissed_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    }
}, {
    tableName: 'user_warnings',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    underscored: true,
    indexes: [
        { fields: ['user_id', 'is_active'] }
    ]
});

module.exports = UserWarning;
