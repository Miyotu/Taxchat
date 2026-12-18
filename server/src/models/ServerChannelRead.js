const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

// The last message a member has seen in a channel.
const ServerChannelRead = sequelize.define('ServerChannelRead', {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    user_id: { type: DataTypes.INTEGER, allowNull: false },
    channel_id: { type: DataTypes.INTEGER, allowNull: false },
    last_read_id: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, {
    tableName: 'server_channel_reads',
    timestamps: true,
    underscored: true,
    indexes: [
        { unique: true, fields: ['user_id', 'channel_id'] },
        { fields: ['channel_id'] }
    ]
});

module.exports = ServerChannelRead;
