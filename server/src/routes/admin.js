const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { authenticate, requireRecentReauth } = require('../middleware/auth');
const upload = require('../middleware/upload');

// All routes require authentication
router.use(authenticate);

// Get admin status
router.get('/status', adminController.getAdminStatus);

// Get available commands
router.get('/commands', adminController.getCommands);

// Staff-only actions
router.use(adminController.requireStaff);

// Clear messages in conversation
router.post('/clear/:conversationId', adminController.requireAdmin, adminController.clearMessages);

// Premium management
router.get('/premium/subscriptions', adminController.requireAdmin, adminController.getPremiumSubscriptions);
router.post('/premium/give', adminController.requireAdmin, adminController.givePremium);
router.patch('/premium/subscriptions/:subscriptionId', adminController.requireAdmin, requireRecentReauth, adminController.updatePremiumSubscription);
router.post('/premium/remove', adminController.requireAdmin, adminController.removePremium);
router.get('/premium/codes', adminController.requireAdmin, adminController.getPremiumCodes);
router.post('/premium/codes', adminController.requireAdmin, requireRecentReauth, adminController.createPremiumCode);
router.patch('/premium/codes/:codeId', adminController.requireAdmin, requireRecentReauth, adminController.updatePremiumCode);

// Achievement management
router.get('/achievements', adminController.requireAdmin, adminController.getAchievements);
router.post('/achievements', adminController.requireAdmin, requireRecentReauth, upload.single('image'), adminController.createAchievement);
router.patch('/achievements/:achievementId', adminController.requireAdmin, requireRecentReauth, upload.single('image'), adminController.updateAchievement);

// Badge / verification management
router.post('/badge', adminController.requireAdmin, upload.single('badgeImage'), adminController.setUserBadge);

// Audit logs
router.get('/audit-logs', adminController.getAuditLogs);
router.get('/audit-logs/export', adminController.requireAdmin, adminController.exportAuditLogs);

// Dashboard stats
router.get('/dashboard', adminController.getDashboardStats);
router.get('/dashboard/series', adminController.getDashboardSeries);

// Users
router.get('/users', adminController.listUsers);
router.get('/users/:userId/overview', adminController.getUserOverview);
router.post('/users/:userId/risk-score', adminController.requireAdmin, requireRecentReauth, adminController.recalculateRisk);
router.post('/users/role', adminController.requireAdmin, adminController.setUserRole);
router.get('/suspicious', adminController.requireAdmin, adminController.getSuspiciousActivity);
router.get('/ip-history', adminController.requireAdmin, adminController.getIpHistory);
router.get('/ip-history/export', adminController.requireAdmin, adminController.exportIpHistory);
router.post('/device-block', adminController.requireAdmin, requireRecentReauth, adminController.blockUserDevice);
router.post('/users/ban', adminController.requireAdmin, adminController.banUser);
router.post('/users/unban', adminController.requireAdmin, adminController.unbanUser);
router.post('/users/restrict', adminController.requireAdmin, adminController.restrictUser);
router.post('/users/force-reset', adminController.requireAdmin, adminController.forcePasswordReset);
router.post('/users/close-sessions', adminController.requireAdmin, adminController.closeUserSessions);

// Reports
router.get('/reports', adminController.getReports);
router.patch('/reports/:reportId', adminController.requireAdmin, requireRecentReauth, adminController.updateReportStatus);
router.get('/reports/export', adminController.requireAdmin, adminController.exportReports);

// Moderation
router.get('/messages', adminController.getMessages);
router.post('/messages/:messageId/delete', adminController.requireAdmin, requireRecentReauth, adminController.softDeleteMessage);
router.get('/messages/:messageId/edits', adminController.getMessageEdits);

// Media moderation
router.get('/media', adminController.getMedia);
router.post('/media/:messageId/flag', adminController.requireAdmin, requireRecentReauth, adminController.flagMedia);
router.post('/media/:messageId/review', adminController.requireAdmin, requireRecentReauth, adminController.reviewMedia);

// Groups
router.get('/groups', adminController.getGroups);
router.get('/groups/:groupId/members', adminController.getGroupMembers);

// Feature flags & system settings
router.get('/feature-flags', adminController.getFeatureFlags);
router.post('/feature-flags', adminController.requireAdmin, requireRecentReauth, adminController.setFeatureFlag);
router.get('/system-settings', adminController.getSystemSettings);
router.post('/system-settings', adminController.requireAdmin, requireRecentReauth, adminController.setSystemSetting);

// Warnings
router.get('/warnings', adminController.getWarnings);
router.post('/warnings', adminController.requireAdmin, requireRecentReauth, adminController.createWarning);
router.post('/warnings/:warningId/dismiss', adminController.requireAdmin, requireRecentReauth, adminController.dismissWarning);

// System notifications
router.post('/notifications', adminController.requireAdmin, requireRecentReauth, adminController.sendNotification);
router.get('/announcements', adminController.getAnnouncements);
router.get('/announcements/:id/reads', adminController.getAnnouncementReads);

// Content filters
router.get('/content-filters', adminController.getContentFilters);
router.post('/content-filters', adminController.requireAdmin, requireRecentReauth, adminController.createContentFilter);
router.delete('/content-filters/:filterId', adminController.requireAdmin, requireRecentReauth, adminController.deleteContentFilter);

module.exports = router;
