const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const GroupRole = sequelize.define('GroupRole', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    name: {
        type: DataTypes.STRING(50),
        allowNull: false
    },
    color: {
        type: DataTypes.STRING(7),
        defaultValue: '#ffffff'
    },
    position: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    permissions: {
        type: DataTypes.JSON,
        defaultValue: {
            send_messages: true,
            delete_messages: false,
            kick_members: false,
            ban_members: false,
            manage_roles: false,
            manage_group: false,
            invite_members: true,
            pin_messages: false,
            start_voice_call: true,
            start_video_call: true,
            share_screen: true,
            share_files: true
        }
    },
    is_default: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    }
}, {
    tableName: 'group_roles',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['conversation_id'] }
    ]
});

module.exports = GroupRole;
