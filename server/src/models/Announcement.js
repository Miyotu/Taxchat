const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const Announcement = sequelize.define('Announcement', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    title: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    body: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    created_by: {
        type: DataTypes.INTEGER,
        allowNull: false
    }
}, {
    tableName: 'announcements',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['created_at'] }
    ]
});

module.exports = Announcement;
