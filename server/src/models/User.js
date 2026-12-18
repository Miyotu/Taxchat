const { sequelize, Sequelize } = require('../config/database');
const { DataTypes } = Sequelize;

const User = sequelize.define('User', {
    id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true
    },
    username: {
        type: DataTypes.STRING(50),
        allowNull: false,
        unique: true,
        validate: {
            len: [3, 50],
            isAlphanumeric: true
        }
    },
    email: {
        type: DataTypes.STRING(100),
        allowNull: false,
        unique: true,
        validate: {
            isEmail: true
        }
    },
    date_of_birth: {
        type: DataTypes.DATEONLY,
        allowNull: true
    },
    password_hash: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    display_name: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    avatar_url: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    status: {
        type: DataTypes.ENUM('online', 'offline', 'busy', 'away'),
        defaultValue: 'offline'
    },
    custom_status: {
        type: DataTypes.STRING(100),
        allowNull: true
    },
    bio: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    last_seen: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    },
    is_verified: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    badge_label: {
        type: DataTypes.STRING(50),
        allowNull: true
    },
    badge_color: {
        type: DataTypes.STRING(20),
        allowNull: true
    },
    badge_icon_url: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    profile_banner_url: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    profile_design: {
        type: DataTypes.STRING(50),
        allowNull: false,
        defaultValue: 'aurora'
    },
    profile_links: {
        type: DataTypes.JSON,
        allowNull: true,
        defaultValue: {}
    },
    featured_achievements: {
        type: DataTypes.JSON,
        allowNull: true,
        defaultValue: []
    },
    is_active: {
        type: DataTypes.BOOLEAN,
        defaultValue: true
    },
    is_bot: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
    },
    failed_login_attempts: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    locked_until: {
        type: DataTypes.DATE,
        allowNull: true
    },
    last_failed_login_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    two_factor_enabled: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    two_factor_secret: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    two_factor_backup_codes: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    two_factor_confirmed_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    email_verified_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    email_changed_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    email_verification_token: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    email_verification_expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    password_reset_token: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    password_reset_expires_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    password_reset_used_at: {
        type: DataTypes.DATE,
        allowNull: true
    },
    is_admin: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    role: {
        type: DataTypes.ENUM('user', 'moderator', 'support', 'read-only', 'admin', 'superadmin'),
        defaultValue: 'user'
    },
    is_banned: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    banned_until: {
        type: DataTypes.DATE,
        allowNull: true
    },
    ban_reason: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    restricted_until: {
        type: DataTypes.DATE,
        allowNull: true
    },
    force_password_reset: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    risk_score: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    last_suspicious_at: {
        type: DataTypes.DATE,
        allowNull: true
    }
}, {
    tableName: 'users',
    timestamps: true,
    underscored: true,
    indexes: [
        { fields: ['username'] },
        { fields: ['email'] },
        { fields: ['status'] }
    ]
});

// Instance method to get public profile
User.prototype.toPublicJSON = function() {
    return {
        id: this.id,
        username: this.username,
        displayName: this.display_name,
        avatarUrl: this.avatar_url,
        status: this.status,
        customStatus: this.custom_status,
        bio: this.bio,
        lastSeen: this.last_seen,
        isVerified: this.is_verified,
        isBot: !!this.is_bot,
        badgeLabel: this.badge_label,
        badgeColor: this.badge_color,
        badgeIconUrl: this.badge_icon_url,
        profileBannerUrl: this.profile_banner_url,
        profileDesign: this.profile_design,
        profileLinks: this.profile_links || {},
        featuredAchievements: Array.isArray(this.featured_achievements) ? this.featured_achievements : [],
        isAdmin: this.is_admin,
        role: this.role
    };
};

module.exports = User;
