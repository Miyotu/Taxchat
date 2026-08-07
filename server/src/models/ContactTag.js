const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const ContactTag = sequelize.define('ContactTag', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    name: {
        type: DataTypes.STRING(50),
        allowNull: false
    },
    color: {
        type: DataTypes.STRING(20),
        allowNull: true
    }
}, {
    tableName: 'contact_tags',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
    underscored: true,
    indexes: [
        { unique: true, fields: ['user_id', 'name'] },
        { fields: ['user_id'] }
    ]
});

module.exports = ContactTag;
