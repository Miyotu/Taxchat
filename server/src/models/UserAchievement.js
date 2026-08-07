const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserAchievement = sequelize.define('UserAchievement', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    achievement_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    progress_value: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
    },
    earned_at: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
    }
}, {
    tableName: 'user_achievements',
    timestamps: true,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['user_id', 'achievement_id']
        },
        { fields: ['achievement_id'] }
    ]
});

module.exports = UserAchievement;
