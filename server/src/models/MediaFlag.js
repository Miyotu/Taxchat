const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const MediaFlag = sequelize.define('MediaFlag', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    message_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    flagged_by: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    reason: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    status: {
        type: DataTypes.ENUM('open', 'reviewed'),
        defaultValue: 'open'
    }
}, {
    tableName: 'media_flags',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['message_id'] },
        { fields: ['status'] }
    ]
});

module.exports = MediaFlag;
