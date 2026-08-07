const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const AuthAttempt = sequelize.define('AuthAttempt', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    attempt_type: {
        type: DataTypes.ENUM('ip', 'email'),
        allowNull: false
    },
    identifier: {
        type: DataTypes.STRING(190),
        allowNull: false
    },
    attempts: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    first_attempt_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    last_attempt_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    locked_until: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'auth_attempts',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['attempt_type', 'identifier'] },
        { fields: ['locked_until'] }
    ]
});

module.exports = AuthAttempt;
