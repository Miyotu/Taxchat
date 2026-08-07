const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ContactTagMap = sequelize.define('ContactTagMap', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    contact_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    tag_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    }
}, {
    tableName: 'contact_tag_map',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { unique: true, fields: ['contact_id', 'tag_id'] },
        { fields: ['contact_id'] },
        { fields: ['tag_id'] }
    ]
});

module.exports = ContactTagMap;
