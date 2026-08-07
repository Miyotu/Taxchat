const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const MemberRole = sequelize.define('MemberRole', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    member_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    role_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    assigned_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    assigned_at: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    }
}, {
    tableName: 'member_roles',
    timestamps: false,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['member_id', 'role_id']
        }
    ]
});

module.exports = MemberRole;
