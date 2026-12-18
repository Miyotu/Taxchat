const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const CommunityServer = sequelize.define('CommunityServer', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    name: {
        type: DataTypes.STRING(100),
        allowNull: false
    },
    owner_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    icon_url: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    // Set in the admin panel only, see utils/moderationRules.js.
    admin_settings: {
        type: DataTypes.JSON,
        allowNull: true
    }
}, {
    tableName: 'community_servers',
    timestamps: true,
    underscored: true
});

module.exports = CommunityServer;
