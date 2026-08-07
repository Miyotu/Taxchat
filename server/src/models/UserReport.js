const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const UserReport = sequelize.define('UserReport', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    reporter_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    target_user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    reason: {
        type: DataTypes.STRING(100),
        allowNull: false
    },
    details: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    status: {
        type: DataTypes.ENUM('open', 'reviewing', 'resolved', 'rejected'),
        defaultValue: 'open'
    }
}, {
    tableName: 'user_reports',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    underscored: true,
    indexes: [
        { fields: ['reporter_id'] },
        { fields: ['target_user_id'] }
    ]
});

module.exports = UserReport;
