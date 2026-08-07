const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const FeatureFlag = sequelize.define('FeatureFlag', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    flag_key: {
        type: DataTypes.STRING(100),
        allowNull: false,
        unique: true
    },
    enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    description: {
        type: DataTypes.STRING(255),
        allowNull: true
    }
}, {
    tableName: 'feature_flags',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    underscored: true,
    indexes: [
        { fields: ['flag_key'] }
    ]
});

module.exports = FeatureFlag;
