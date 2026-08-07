const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const InviteLink = sequelize.define('InviteLink', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    conversation_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    created_by: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    token: {
        type: DataTypes.STRING(64),
        allowNull: false,
        unique: true
    },
    expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    max_uses: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    uses_count: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    single_use: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    revoked_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    last_used_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'invite_links',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { fields: ['token'] },
        { fields: ['conversation_id'] },
        { fields: ['expires_at'] }
    ]
});

module.exports = InviteLink;
