const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const PollVote = sequelize.define('PollVote', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    poll_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    option_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    }
}, {
    tableName: 'poll_votes',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { unique: true, fields: ['poll_id', 'option_id', 'user_id'] },
        { fields: ['poll_id'] },
        { fields: ['user_id'] }
    ]
});

module.exports = PollVote;
