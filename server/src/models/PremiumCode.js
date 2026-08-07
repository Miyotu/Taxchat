const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const PremiumCode = sequelize.define('PremiumCode', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    code: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true
    },
    plan_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    duration_days: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 30
    },
    max_redemptions: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1
    },
    redeemed_count: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    redeemed_user_ids: {
        type: DataTypes.JSON,
        allowNull: false,
        defaultValue: []
    },
    expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
    },
    created_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    note: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    last_redeemed_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'premium_codes',
    timestamps: true,
    underscored: true
});

module.exports = PremiumCode;
