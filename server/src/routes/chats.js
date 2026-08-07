const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const chatController = require('../controllers/chatController');
const { authenticate, optionalAuth } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');
const upload = require('../middleware/upload');

// Shared interaction assets (custom emojis / stickers)
router.get('/assets/catalog', optionalAuth, chatController.getInteractionAssets);

// All routes below require authentication
router.use(authenticate);

// Get all conversations
router.get('/', chatController.getConversations);

// Create new conversation (private chat)
router.post('/', [
    body('userId').isInt().withMessage('Geçersiz kullanıcı ID'),
    validateRequest
], chatController.createConversation);

// Get conversation by ID
router.get('/:id', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    validateRequest
], chatController.getConversation);

// Get messages for conversation
router.get('/:id/messages', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit 1-100 arası olmalıdır'),
    query('before').optional().isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.getMessages);

// Search messages in conversation
router.get('/:id/messages/search', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    query('q').trim().notEmpty().withMessage('Arama sorgusu gereklidir'),
    validateRequest
], chatController.searchMessages);

// Send message
router.post('/:id/messages', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    body('content').optional().trim(),
    body('messageType').optional().isIn(['text', 'image', 'video', 'file', 'audio', 'gif', 'sticker']),
    validateRequest
], chatController.sendMessage);

// Upload file and send as message
router.post('/:id/upload', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    validateRequest
], upload.single('file'), chatController.uploadFile);

// Edit message
router.put('/:id/messages/:messageId', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    body('content').trim().notEmpty().withMessage('Mesaj içeriği gereklidir'),
    validateRequest
], chatController.editMessage);

// Delete message
router.delete('/:id/messages/:messageId', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.deleteMessage);

// Undo delete message
router.post('/:id/messages/:messageId/undo', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.undoDeleteMessage);

// Mark messages as read
router.post('/:id/read', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    body('messageIds').isArray().withMessage('Mesaj ID listesi gereklidir'),
    validateRequest
], chatController.markAsRead);

// Search messages
router.get('/:id/search', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    query('q').trim().notEmpty().withMessage('Arama sorgusu gereklidir'),
    validateRequest
], chatController.searchMessages);

// Pin message
router.post('/:id/messages/:messageId/pin', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.pinMessage);

// Unpin message
router.delete('/:id/messages/:messageId/pin', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.unpinMessage);

// Get pinned messages
router.get('/:id/pinned', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    validateRequest
], chatController.getPinnedMessages);

// Star message
router.post('/:id/messages/:messageId/star', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.starMessage);

// Unstar message
router.delete('/:id/messages/:messageId/star', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.unstarMessage);

// Get starred messages
router.get('/:id/starred', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    validateRequest
], chatController.getStarredMessages);

// Add reaction
router.post('/:id/messages/:messageId/reactions', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    body('emoji').notEmpty().withMessage('Emoji gereklidir'),
    validateRequest
], chatController.addReaction);

// Remove reaction
router.delete('/:id/messages/:messageId/reactions/:emoji', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('messageId').isInt().withMessage('Geçersiz mesaj ID'),
    validateRequest
], chatController.removeReaction);

// Mute conversation
router.post('/:id/mute', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    body('until').optional().isISO8601().withMessage('Geçersiz tarih formatı'),
    validateRequest
], chatController.muteConversation);

// Unmute conversation
router.delete('/:id/mute', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    validateRequest
], chatController.unmuteConversation);

// Get conversation media, files and links
router.get('/:id/media', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    validateRequest
], chatController.getConversationMedia);

// Create poll
router.post('/:id/polls', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    body('question').trim().notEmpty().withMessage('Soru gerekli'),
    body('options').isArray({ min: 2 }).withMessage('En az 2 seçenek gerekli'),
    body('allowMultiple').optional().isBoolean(),
    body('expiresAt').optional().isISO8601(),
    validateRequest
], chatController.createPoll);

// Vote poll
router.post('/:id/polls/:pollId/vote', [
    param('id').isInt().withMessage('Geçersiz sohbet ID'),
    param('pollId').isInt().withMessage('Geçersiz anket ID'),
    body('optionIds').isArray({ min: 1 }).withMessage('Seçenek gerekli'),
    validateRequest
], chatController.votePoll);

module.exports = router;
