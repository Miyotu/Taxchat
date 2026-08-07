const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const Achievement = sequelize.define('Achievement', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    slug: {
        type: DataTypes.STRING(80),
        allowNull: false,
        unique: true
    },
    name: {
        type: DataTypes.STRING(80),
        allowNull: false
    },
    description: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    activity_key: {
        type: DataTypes.ENUM('messages_sent', 'groups_created', 'voice_minutes', 'app_minutes', 'first_message'),
        allowNull: false
    },
    threshold: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1
    },
    rarity: {
        type: DataTypes.ENUM('common', 'rare', 'epic', 'legendary'),
        allowNull: false,
        defaultValue: 'common'
    },
    color: {
        type: DataTypes.STRING(20),
        allowNull: true
    },
    image_url: {
        type: DataTypes.STRING(255),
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
    }
}, {
    tableName: 'achievements',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['slug'] },
        { fields: ['activity_key'] },
        { fields: ['is_active'] }
    ]
});

module.exports = Achievement;
