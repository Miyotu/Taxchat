const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const Contact = sequelize.define('Contact', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    user_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    contact_id: {
        type: DataTypes.INTEGER,
        allowNull: false
    },
    nickname: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    is_favorite: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    note: {
        type: DataTypes.STRING(255),
        allowNull: true
    }
}, {
    tableName: 'contacts',
    timestamps: true,
    underscored: true,
    indexes: [
        {
            unique: true,
            fields: ['user_id', 'contact_id']
        }
    ]
});

module.exports = Contact;
