const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const userController = require('../controllers/userController');
const { authenticate } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');
const upload = require('../middleware/upload');

// All routes require authentication
router.use(authenticate);

// Get current user profile
router.get('/me', userController.getProfile);

// Update profile
router.put('/me', [
    body('displayName').optional().trim().isLength({ max: 100 }),
    body('bio').optional().trim().isLength({ max: 500 }),
    body('customStatus').optional().trim().isLength({ max: 100 }),
    body('profileDesign').optional().isIn(['aurora', 'ember', 'ocean', 'graphite']).withMessage('Gecersiz profil tasarimi'),
    body('profileLinks').optional().custom((value) => {
        if (Array.isArray(value)) return true;
        return !!value && typeof value === 'object';
    }).withMessage('Profil bağlantıları dizi veya obje olmalı'),
    validateRequest
], userController.updateProfile);

router.get('/me/email-change/status', userController.getEmailChangeStatus);
router.post('/me/email-change/start', [
    body('accepted')
        .isBoolean({ strict: true })
        .withMessage('Bir yıllık değişiklik sınırını kabul etmelisiniz'),
    validateRequest
], userController.startEmailChange);
router.post('/me/email-change/verify-current', [
    body('requestId').isInt({ min: 1 }).withMessage('Geçersiz e-posta değişikliği isteği'),
    body('code').matches(/^\d{6}$/).withMessage('Kod 6 haneli olmalıdır'),
    validateRequest
], userController.verifyCurrentEmailChangeCode);
router.post('/me/email-change/recover', [
    body('requestId').isInt({ min: 1 }).withMessage('Geçersiz e-posta değişikliği isteği'),
    body('password').notEmpty().withMessage('Hesap şifresi gereklidir'),
    body('twoFactorCode').optional({ checkFalsy: true }).isLength({ min: 6, max: 32 }).withMessage('Geçersiz doğrulama kodu'),
    validateRequest
], userController.recoverEmailChangeAccess);
router.post('/me/email-change/send-new', [
    body('requestId').isInt({ min: 1 }).withMessage('Geçersiz e-posta değişikliği isteği'),
    body('newEmail')
        .isEmail()
        .withMessage('Geçerli bir yeni e-posta adresi giriniz')
        .isLength({ max: 100 })
        .withMessage('E-posta adresi en fazla 100 karakter olabilir')
        .normalizeEmail(),
    validateRequest
], userController.sendNewEmailChangeCode);
router.post('/me/email-change/confirm-new', [
    body('requestId').isInt({ min: 1 }).withMessage('Geçersiz e-posta değişikliği isteği'),
    body('code').matches(/^\d{6}$/).withMessage('Kod 6 haneli olmalıdır'),
    validateRequest
], userController.confirmNewEmailChangeCode);

// Update avatar
router.post('/me/avatar', upload.single('avatar'), userController.updateAvatar);

// Delete avatar
router.delete('/me/avatar', userController.deleteAvatar);

// Update banner
router.post('/me/banner', upload.single('banner'), userController.updateBanner);

// Delete banner
router.delete('/me/banner', userController.deleteBanner);

// Get my achievements
router.get('/me/achievements', userController.getMyAchievements);

// Update featured achievements
router.put('/me/featured-achievements', [
    body('achievementIds').isArray({ max: 3 }).withMessage('En fazla 3 basarim secilebilir'),
    validateRequest
], userController.updateFeaturedAchievements);

// Update settings
router.put('/me/settings', userController.updateSettings);

// Get user settings
router.get('/me/settings', userController.getSettings);

// Get audit logs
router.get('/me/audit-logs', userController.getAuditLogs);

// Get active warnings
router.get('/me/warnings', userController.getMyWarnings);
router.post('/me/warnings/:warningId/dismiss', [
    param('warningId').isInt().withMessage('Geçersiz uyarı ID'),
    validateRequest
], userController.dismissMyWarning);

// Mark announcement read
router.post('/me/announcements/:id/read', [
    param('id').isInt().withMessage('Geçersiz duyuru ID'),
    validateRequest
], userController.markAnnouncementRead);

// Two-factor auth
router.get('/me/2fa/status', userController.getTwoFactorStatus);
router.post('/me/2fa/setup', userController.setupTwoFactor);
router.post('/me/2fa/enable', [
    body('code').notEmpty().withMessage('Doğrulama kodu gerekli'),
    validateRequest
], userController.enableTwoFactor);
router.post('/me/2fa/disable', [
    body('password').notEmpty().withMessage('Şifre gerekli'),
    body('code').notEmpty().withMessage('Doğrulama kodu gerekli'),
    validateRequest
], userController.disableTwoFactor);
router.post('/me/2fa/backup-codes', [
    body('password').notEmpty().withMessage('Şifre gerekli'),
    body('code').notEmpty().withMessage('Doğrulama kodu gerekli'),
    validateRequest
], userController.regenerateBackupCodes);

// IP rules
router.get('/me/ip-rules', userController.getIpRules);
router.post('/me/ip-rules', [
    body('type').isIn(['allow', 'block']).withMessage('Geçersiz kural tipi'),
    body('ip').notEmpty().withMessage('IP adresi gerekli'),
    validateRequest
], userController.addIpRule);
router.delete('/me/ip-rules/:id', [
    param('id').isInt().withMessage('Geçersiz kural ID'),
    validateRequest
], userController.deleteIpRule);

// Get sessions (active or history)
router.get('/me/sessions', userController.getSessions);

// Update session (rename/trust)
router.patch('/me/sessions/:id', [
    param('id').isInt().withMessage('Geçersiz oturum ID'),
    validateRequest
], userController.updateSession);

// Approve pending session
router.post('/me/sessions/:id/approve', [
    param('id').isInt().withMessage('Geçersiz oturum ID'),
    validateRequest
], userController.approveSession);

// Deny pending session
router.delete('/me/sessions/:id/deny', [
    param('id').isInt().withMessage('Geçersiz oturum ID'),
    validateRequest
], userController.denySession);

// Clear login history (before /:id)
router.delete('/me/sessions/history', userController.clearLoginHistory);

// Revoke session
router.delete('/me/sessions/:id', [
    param('id').isInt().withMessage('Geçersiz oturum ID'),
    validateRequest
], userController.revokeSession);

// Revoke other sessions
router.post('/me/sessions/revoke-others', userController.revokeOtherSessions);

// Deactivate account
router.post('/me/deactivate', [
    body('password').notEmpty().withMessage('Şifre gerekli'),
    validateRequest
], userController.deactivateAccount);

// Delete account (hard delete)
router.post('/me/delete', [
    body('password').notEmpty().withMessage('Şifre gerekli'),
    validateRequest
], userController.deleteAccount);

// Update status (online/offline/away/busy)
router.put('/me/status', [
    body('status').isIn(['online', 'offline', 'away', 'busy']).withMessage('Geçersiz durum'),
    validateRequest
], userController.updateStatus);

// Change password
router.put('/me/password', [
    body('currentPassword').notEmpty().withMessage('Mevcut şifre gereklidir'),
    body('newPassword').isLength({ min: 6 }).withMessage('Yeni şifre en az 6 karakter olmalıdır'),
    validateRequest
], userController.changePassword);

// Search users
router.get('/search', userController.searchUsers);

// Get user by ID
router.get('/:id', [
    param('id').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], userController.getUserById);

// Block user
router.post('/:id/block', [
    param('id').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], userController.blockUser);

// Unblock user
router.delete('/:id/block', [
    param('id').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], userController.unblockUser);

// Get blocked users
router.get('/me/blocked', userController.getBlockedUsers);

// Get contacts
router.get('/me/contacts', userController.getContacts);

// Add contact
router.post('/me/contacts', [
    body('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], userController.addContact);

// Update contact
router.patch('/me/contacts/:id', [
    param('id').isInt().withMessage('Geçersiz kişi ID'),
    body('nickname').optional().trim().isLength({ max: 100 }),
    body('note').optional().trim().isLength({ max: 255 }),
    body('isFavorite').optional().isBoolean(),
    body('tagIds').optional().isArray(),
    validateRequest
], userController.updateContact);

// Contact tags
router.get('/me/contacts/tags', userController.getContactTags);
router.post('/me/contacts/tags', [
    body('name').trim().isLength({ min: 1, max: 50 }),
    body('color').optional().trim().isLength({ max: 20 }),
    validateRequest
], userController.createContactTag);
router.delete('/me/contacts/tags/:id', [
    param('id').isInt().withMessage('Geçersiz etiket ID'),
    validateRequest
], userController.deleteContactTag);

// Remove contact
router.delete('/me/contacts/:id', [
    param('id').isInt().withMessage('Geçersiz kişi ID'),
    validateRequest
], userController.removeContact);

// ==================== FRIEND REQUEST ROUTES ====================

// Get pending friend requests (received)
router.get('/me/friend-requests', userController.getFriendRequests);

// Get sent friend requests
router.get('/me/friend-requests/sent', userController.getSentFriendRequests);

// Send friend request
router.post('/me/friend-requests', [
    body('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    body('message').optional().trim().isLength({ max: 255 }),
    validateRequest
], userController.sendFriendRequest);

// Accept friend request
router.post('/me/friend-requests/:id/accept', [
    param('id').isInt().withMessage('Geçersiz istek ID'),
    validateRequest
], userController.acceptFriendRequest);

// Reject friend request
router.post('/me/friend-requests/:id/reject', [
    param('id').isInt().withMessage('Geçersiz istek ID'),
    validateRequest
], userController.rejectFriendRequest);

// Cancel sent friend request
router.delete('/me/friend-requests/:id', [
    param('id').isInt().withMessage('Geçersiz istek ID'),
    validateRequest
], userController.cancelFriendRequest);

// Check friendship status with a user
router.get('/:id/friendship', [
    param('id').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], userController.checkFriendshipStatus);

// Remove friend
router.delete('/:id/friend', [
    param('id').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], userController.removeFriend);

// Report user
router.post('/:id/report', [
    param('id').isInt().withMessage('Geçersiz kullanıcı ID'),
    body('reason').notEmpty().withMessage('Rapor nedeni gerekli'),
    body('details').optional().isLength({ max: 1000 }),
    validateRequest
], userController.reportUser);

module.exports = router;
