const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// Internal notes admins keep about an account; never shown to the user.
const AdminNote = sequelize.define('AdminNote', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    author_id: { type: DataTypes.INTEGER, allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false }
}, {
    tableName: 'admin_notes',
    timestamps: true,
    underscored: true,
    indexes: [{ fields: ['user_id'] }]
});

module.exports = AdminNote;
