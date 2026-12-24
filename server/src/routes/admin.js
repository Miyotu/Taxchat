const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const { authenticate, requireRecentReauth } = require('../middleware/auth');
const upload = require('../middleware/upload');
const manage = require('../controllers/adminManageController');
const panel = require('../controllers/adminPanelController');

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
router.patch('/premium/subscriptions/:subscriptionId', adminController.requireAdmin, adminController.updatePremiumSubscription);
router.post('/premium/remove', adminController.requireAdmin, adminController.removePremium);
router.get('/premium/codes', adminController.requireAdmin, adminController.getPremiumCodes);
router.post('/premium/codes', adminController.requireAdmin, adminController.createPremiumCode);
router.patch('/premium/codes/:codeId', adminController.requireAdmin, adminController.updatePremiumCode);

// Badge management
const badgeAdmin = require('../controllers/badgeAdminController');
router.get('/badges', adminController.requireAdmin, badgeAdmin.listBadges);
router.post('/badges', adminController.requireAdmin, upload.single('image'), badgeAdmin.createBadge);
router.patch('/badges/:badgeId', adminController.requireAdmin, upload.single('image'), badgeAdmin.updateBadge);
router.delete('/badges/:badgeId', adminController.requireAdmin, badgeAdmin.deleteBadge);
router.get('/badges/:badgeId/users', adminController.requireAdmin, badgeAdmin.listBadgeHolders);
router.post('/badges/:badgeId/grant', adminController.requireAdmin, badgeAdmin.grantBadge);
router.delete('/badges/:badgeId/users/:userId', adminController.requireAdmin, badgeAdmin.revokeBadge);

// Achievement management
router.get('/achievements', adminController.requireAdmin, adminController.getAchievements);
router.post('/achievements', adminController.requireAdmin, upload.single('image'), adminController.createAchievement);
router.patch('/achievements/:achievementId', adminController.requireAdmin, upload.single('image'), adminController.updateAchievement);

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
router.post('/users/:userId/risk-score', adminController.requireAdmin, adminController.recalculateRisk);
router.post('/users/role', adminController.requireAdmin, requireRecentReauth, panel.guardTarget, adminController.setUserRole);
router.get('/suspicious', adminController.requireAdmin, adminController.getSuspiciousActivity);
router.get('/ip-history', adminController.requireAdmin, adminController.getIpHistory);
router.get('/ip-history/export', adminController.requireAdmin, adminController.exportIpHistory);
router.post('/device-block', adminController.requireAdmin, panel.guardTarget, adminController.blockUserDevice);
router.post('/users/ban', adminController.requireAdmin, panel.guardTarget, adminController.banUser);
router.post('/users/unban', adminController.requireAdmin, panel.guardTarget, adminController.unbanUser);
router.post('/users/restrict', adminController.requireAdmin, panel.guardTarget, adminController.restrictUser);
router.post('/users/force-reset', adminController.requireAdmin, panel.guardTarget, adminController.forcePasswordReset);
router.post('/users/close-sessions', adminController.requireAdmin, panel.guardTarget, adminController.closeUserSessions);

// Reports
router.get('/reports', adminController.getReports);
router.patch('/reports/:reportId', adminController.requireAdmin, adminController.updateReportStatus);
router.get('/reports/export', adminController.requireAdmin, adminController.exportReports);

// Moderation
router.get('/messages', adminController.getMessages);
router.post('/messages/:messageId/delete', adminController.requireAdmin, adminController.softDeleteMessage);
router.get('/messages/:messageId/edits', adminController.getMessageEdits);

// Media moderation
router.get('/media', adminController.getMedia);
router.post('/media/:messageId/flag', adminController.requireAdmin, adminController.flagMedia);
router.post('/media/:messageId/review', adminController.requireAdmin, adminController.reviewMedia);

// Groups
router.get('/groups', adminController.getGroups);
router.get('/groups/:groupId/members', adminController.getGroupMembers);

// Feature flags & system settings
router.get('/feature-flags', adminController.getFeatureFlags);
router.post('/feature-flags', adminController.requireAdmin, adminController.setFeatureFlag);
router.get('/system-settings', adminController.getSystemSettings);
router.post('/system-settings', adminController.requireAdmin, adminController.setSystemSetting);
router.post('/expressions/image', adminController.requireAdmin, upload.single('image'), adminController.uploadExpressionImage);

// Warnings
router.get('/warnings', adminController.getWarnings);
router.post('/warnings', adminController.requireAdmin, panel.guardTarget, adminController.createWarning);
router.post('/warnings/:warningId/dismiss', adminController.requireAdmin, adminController.dismissWarning);

// System notifications
router.post('/notifications', adminController.requireAdmin, adminController.sendNotification);
router.get('/announcements', adminController.getAnnouncements);
router.get('/announcements/:id/reads', adminController.getAnnouncementReads);

// Content filters
router.get('/content-filters', adminController.getContentFilters);
router.post('/content-filters', adminController.requireAdmin, adminController.createContentFilter);
router.delete('/content-filters/:filterId', adminController.requireAdmin, adminController.deleteContentFilter);

// Admin panel. Only actions that can take over an account or cannot be undone
// ask for the password again (requireRecentReauth).
const panelRoutes = express.Router();
panelRoutes.use(adminController.requireAdmin);
panelRoutes.get('/overview', panel.overview);
panelRoutes.get('/series', panel.series);
panelRoutes.get('/people', panel.listPeople);
panelRoutes.get('/people/:userId', panel.getPerson);
panelRoutes.patch('/people/:userId', panel.updateProfile);
panelRoutes.put('/people/:userId/email', requireRecentReauth, panel.updateEmail);
panelRoutes.put('/people/:userId/role', requireRecentReauth, panel.updateRole);
panelRoutes.put('/people/:userId/active', panel.setActive);
panelRoutes.post('/people/:userId/mute', panel.mute);
panelRoutes.post('/people/:userId/ban', panel.ban);
panelRoutes.post('/people/:userId/unban', panel.unban);
panelRoutes.post('/people/:userId/password-reset', panel.sendPasswordReset);
panelRoutes.post('/people/:userId/verification-mail', panel.sendVerificationMail);
panelRoutes.post('/people/:userId/contact', panel.contact);
panelRoutes.post('/people/:userId/unlock', panel.unlock);
panelRoutes.post('/people/:userId/disable-2fa', requireRecentReauth, panel.disableTwoFactor);
panelRoutes.delete('/people/:userId/sessions', panel.closeSessions);
panelRoutes.delete('/people/:userId/sessions/:sessionId', panel.closeSessions);
panelRoutes.post('/people/:userId/warnings', panel.warn);
panelRoutes.post('/people/:userId/notes', panel.addNote);
panelRoutes.delete('/people/:userId/notes/:noteId', panel.deleteNote);
panelRoutes.get('/sessions', panel.listSessions);
panelRoutes.get('/ip-bans', panel.listIpBans);
panelRoutes.post('/ip-bans', panel.addIpBan);
panelRoutes.delete('/ip-bans/:banId', panel.removeIpBan);
panelRoutes.get('/servers', panel.listServers);
panelRoutes.get('/rules/:kind', manage.getRules);
panelRoutes.put('/rules/:kind', manage.updateRules);
panelRoutes.get('/servers/:serverId', manage.getServer);
panelRoutes.put('/servers/:serverId/settings', manage.updateServer);
panelRoutes.post('/servers/:serverId/icon', upload.single('icon'), manage.updateServerIcon);
panelRoutes.post('/servers/:serverId/owner', requireRecentReauth, manage.transferServer);
panelRoutes.delete('/servers/:serverId/members/:userId', manage.removeServerMember);
panelRoutes.delete('/servers/:serverId/channels/:channelId', manage.deleteServerChannel);
panelRoutes.delete('/servers/:serverId/invites', manage.clearServerInvites);
panelRoutes.delete('/servers/:serverId/bans/:userId', manage.removeServerBan);
panelRoutes.get('/groups', manage.listGroups);
panelRoutes.get('/groups/:groupId', manage.getGroup);
panelRoutes.put('/groups/:groupId/settings', manage.updateGroup);
panelRoutes.put('/groups/:groupId/active', manage.setGroupActive);
panelRoutes.delete('/groups/:groupId/avatar', manage.removeGroupAvatar);
panelRoutes.post('/groups/:groupId/owner', requireRecentReauth, manage.transferGroup);
panelRoutes.put('/groups/:groupId/members/:userId/role', manage.setGroupRole);
panelRoutes.delete('/groups/:groupId/members/:userId', manage.removeGroupMember);
panelRoutes.delete('/groups/:groupId/invites', manage.clearGroupInvites);
panelRoutes.delete('/servers/:serverId', requireRecentReauth, panel.deleteServer);
panelRoutes.get('/audit', panel.listAudit);
panelRoutes.get('/system', panel.system);
panelRoutes.post('/system/test-mail', panel.testMail);
router.use('/panel', panelRoutes);

module.exports = router;
