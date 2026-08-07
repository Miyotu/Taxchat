const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserIpRule = sequelize.define('UserIpRule', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    rule_type: {
        type: DataTypes.ENUM('allow', 'block'),
        allowNull: false
    },
    ip_address: {
        type: DataTypes.STRING(45),
        allowNull: true
    },
    device_id: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    label: {
        type: DataTypes.STRING(100),
        allowNull: true
    }
}, {
    tableName: 'user_ip_rules',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { fields: ['user_id', 'rule_type'] },
        { fields: ['user_id', 'rule_type', 'ip_address'], unique: true }
    ]
});

module.exports = UserIpRule;
