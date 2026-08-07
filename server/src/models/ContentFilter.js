const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ContentFilter = sequelize.define('ContentFilter', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    pattern: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    filter_type: {
        type: DataTypes.ENUM('keyword', 'regex'),
        defaultValue: 'keyword'
    },
    action_type: {
        type: DataTypes.ENUM('flag', 'block'),
        defaultValue: 'flag'
    },
    case_sensitive: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    created_by: {
        type: DataTypes.INTEGER,
        allowNull: true
    }
}, {
    tableName: 'content_filters',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
    underscored: true
});

module.exports = ContentFilter;
