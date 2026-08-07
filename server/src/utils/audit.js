const { AuditLog } = require('../models');

const logAudit = async ({
    userId,
    action,
    targetType = null,
    targetId = null,
    ipAddress = null,
    userAgent = null,
    metadata = null,
    success = true
}) => {
    try {
        await AuditLog.create({
            user_id: userId || null,
            action,
            target_type: targetType,
            target_id: targetId,
            ip_address: ipAddress || null,
            user_agent: userAgent || null,
            metadata: metadata ? JSON.stringify(metadata) : null,
            success: !!success
        });
    } catch (error) {
        console.warn('Audit log failed:', error.message);
    }
};

const logAuditFromRequest = async (req, action, options = {}) => {
    return logAudit({
        userId: req.userId,
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'],
        action,
        ...options
    });
};

module.exports = { logAudit, logAuditFromRequest };
