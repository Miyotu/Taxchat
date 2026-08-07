const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const PollOption = sequelize.define('PollOption', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    poll_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    option_text: {
        type: DataTypes.STRING(255),
        allowNull: false
    }
}, {
    tableName: 'poll_options',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { fields: ['poll_id'] }
    ]
});

module.exports = PollOption;
