const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const EmailChangeRequest = sequelize.define('EmailChangeRequest', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    current_code_hash: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    current_code_expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    current_verified_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    recovery_verified_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    new_email: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    new_code_hash: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    new_code_expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    attempt_count: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    expires_at: {
        type: DataTypes.DATE,
        allowNull: false
    },
    completed_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'email_change_requests',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['user_id', 'completed_at'] },
        { fields: ['expires_at'] }
    ]
});

module.exports = EmailChangeRequest;
