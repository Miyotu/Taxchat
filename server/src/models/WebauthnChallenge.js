const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const WebauthnChallenge = sequelize.define('WebauthnChallenge', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    challenge: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    challenge_type: {
        type: DataTypes.ENUM('registration', 'authentication'),
        allowNull: false
    },
    expires_at: {
        type: DataTypes.DATE,
        allowNull: false
    }
}, {
    tableName: 'webauthn_challenges',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['user_id', 'challenge_type'] },
        { fields: ['expires_at'] }
    ]
});

module.exports = WebauthnChallenge;
