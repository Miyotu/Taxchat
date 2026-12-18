const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// A profile badge defined by admins. auto_rule "register_before" hands it to
// every account created up to auto_until (no date = still open).
const Badge = sequelize.define('Badge', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    slug: { type: DataTypes.STRING(80), allowNull: false, unique: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    description: { type: DataTypes.STRING(255), allowNull: true },
    icon_url: { type: DataTypes.STRING(255), allowNull: true },
    color: { type: DataTypes.STRING(20), allowNull: true },
    rarity: { type: DataTypes.STRING(20), allowNull: false, defaultValue: 'common' },
    auto_rule: { type: DataTypes.STRING(30), allowNull: false, defaultValue: 'none' },
    auto_until: { type: DataTypes.DATE, allowNull: true },
    position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
    is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    created_by: { type: DataTypes.INTEGER, allowNull: true }
}, {
    tableName: 'badges',
    timestamps: true,
    underscored: true
});

module.exports = Badge;
