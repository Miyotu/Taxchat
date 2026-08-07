const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const PremiumPlan = sequelize.define('PremiumPlan', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    name: {
        type: DataTypes.STRING(50),
        allowNull: false
    },
    slug: {
        type: DataTypes.STRING(50),
        allowNull: false,
        unique: true
    },
    price: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0.00
    },
    currency: {
        type: DataTypes.STRING(3),
        defaultValue: 'USD'
    },
    duration_days: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 30
    },
    max_group_members: {
        type: DataTypes.INTEGER,
        defaultValue: 10
    },
    max_file_size: {
        type: DataTypes.BIGINT,
        defaultValue: 26214400 // 25MB
    },
    features: {
        type: DataTypes.JSON,
        defaultValue: {}
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    }
}, {
    tableName: 'premium_plans',
    timestamps: true,
    underscored: true
});

module.exports = PremiumPlan;
