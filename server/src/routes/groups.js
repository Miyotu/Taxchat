const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const groupController = require('../controllers/groupController');
const { authenticate } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');
const upload = require('../middleware/upload');

// All routes require authentication
router.use(authenticate);

// Create group
router.post('/', [
    body('name').trim().isLength({ min: 1, max: 100 }).withMessage('Grup adı 1-100 karakter olmalıdır'),
    body('description').optional().trim().isLength({ max: 500 }),
    body('memberIds').optional().isArray(),
    validateRequest
], groupController.createGroup);

// Get group info
router.get('/:id', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.getGroup);

// Update group info
router.put('/:id', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    body('name').optional().trim().isLength({ min: 1, max: 100 }),
    body('description').optional().trim().isLength({ max: 500 }),
    body('isShareable').optional().isBoolean().withMessage('Paylaşılabilir değeri boolean olmalıdır'),
    validateRequest
], groupController.updateGroup);

// Create invite link
router.post('/:id/invites', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    body('expiresInMinutes').optional().isInt({ min: 1 }),
    body('maxUses').optional().isInt({ min: 1 }),
    body('singleUse').optional().isBoolean(),
    validateRequest
], groupController.createInviteLink);

// Join with invite link
router.post('/invites/:token/join', [
    param('token').isLength({ min: 10 }).withMessage('Geçersiz davet linki'),
    validateRequest
], groupController.joinWithInvite);

// Live details for a shared group card (members, or anyone if the group is shareable)
router.get('/:id/share-preview', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.getSharePreview);

router.post('/:id/share-join', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.joinSharedGroup);

// Update group avatar (support both PUT and POST)
router.put('/:id/avatar', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], upload.single('avatar'), groupController.updateAvatar);

router.post('/:id/avatar', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], upload.single('avatar'), groupController.updateAvatar);

router.post('/:id/custom-emojis', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    body('name').optional().trim().isLength({ min: 1, max: 60 }).withMessage('Emoji adı 1-60 karakter olmalıdır'),
    body('shortcode').optional().trim().isLength({ min: 2, max: 32 }).withMessage('Emoji shortcode 2-32 karakter olmalıdır'),
    validateRequest
], upload.single('emoji'), groupController.addCustomEmoji);

router.delete('/:id/custom-emojis/:emojiId', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('emojiId').trim().isLength({ min: 3, max: 128 }).withMessage('Geçersiz emoji ID'),
    validateRequest
], groupController.removeCustomEmoji);

// Delete group
router.delete('/:id', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.deleteGroup);

// Get group members
router.get('/:id/members', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.getMembers);

// Add member
router.post('/:id/members', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    body('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], groupController.addMember);

// Remove member
router.delete('/:id/members/:userId', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], groupController.removeMember);

// Leave group
router.post('/:id/leave', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.leaveGroup);

// Transfer ownership
router.post('/:id/transfer', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    body('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], groupController.transferOwnership);

// ==================== ROLES ====================

// Get group roles
router.get('/:id/roles', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    validateRequest
], groupController.getRoles);

// Create role
router.post('/:id/roles', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    body('name').trim().isLength({ min: 1, max: 50 }).withMessage('Rol adı 1-50 karakter olmalıdır'),
    body('color').optional().matches(/^#[0-9A-Fa-f]{6}$/).withMessage('Geçersiz renk kodu'),
    body('permissions').optional().isObject(),
    validateRequest
], groupController.createRole);

// Update role
router.put('/:id/roles/:roleId', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('roleId').isInt().withMessage('Geçersiz rol ID'),
    body('name').optional().trim().isLength({ min: 1, max: 50 }),
    body('color').optional().matches(/^#[0-9A-Fa-f]{6}$/),
    body('permissions').optional().isObject(),
    body('position').optional().isInt(),
    validateRequest
], groupController.updateRole);

// Delete role
router.delete('/:id/roles/:roleId', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('roleId').isInt().withMessage('Geçersiz rol ID'),
    validateRequest
], groupController.deleteRole);

// Assign role to member
router.post('/:id/members/:userId/roles', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    body('roleId').isInt().withMessage('Geçersiz rol ID'),
    validateRequest
], groupController.assignRole);

// Remove role from member
router.delete('/:id/members/:userId/roles/:roleId', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    param('roleId').isInt().withMessage('Geçersiz rol ID'),
    validateRequest
], groupController.removeRole);

// Update member role (promote/demote)
router.put('/:id/members/:userId/role', [
    param('id').isInt().withMessage('Geçersiz grup ID'),
    param('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    body('role').isIn(['admin', 'moderator', 'member']).withMessage('Geçersiz rol'),
    validateRequest
], groupController.updateMemberRole);

module.exports = router;
