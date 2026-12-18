const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserBadge = sequelize.define('UserBadge', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    badge_id: { type: DataTypes.INTEGER, allowNull: false },
    granted_by: { type: DataTypes.INTEGER, allowNull: true },
    granted_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
}, {
    tableName: 'user_badges',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['user_id', 'badge_id'] },
        { fields: ['badge_id'] }
    ]
});

module.exports = UserBadge;
