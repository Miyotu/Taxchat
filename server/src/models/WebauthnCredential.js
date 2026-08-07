const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const WebauthnCredential = sequelize.define('WebauthnCredential', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    credential_id: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    public_key: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    counter: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    transports: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    device_name: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    aaguid: {
        type: DataTypes.STRING(36),
        allowNull: true
    },
    device_type: {
        type: DataTypes.STRING(30),
        allowNull: true
    },
    backup_state: {
        type: DataTypes.BOOLEAN,
        allowNull: true
    },
    last_used_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'webauthn_credentials',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['credential_id'] },
        { fields: ['user_id'] }
    ]
});

module.exports = WebauthnCredential;
