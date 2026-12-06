const express = require('express');
const router = express.Router();
const serverController = require('../controllers/serverController');
const { authenticate } = require('../middleware/auth');
const upload = require('../middleware/upload');

// Accept an optional server icon on create; JSON bodies pass straight through.
function optionalIcon(req, res, next) {
    if (!req.is('multipart/form-data')) return next();
    upload.single('icon')(req, res, (error) => {
        if (!error) return next();
        const tooLarge = error.code === 'LIMIT_FILE_SIZE';
        return res.status(400).json({
            success: false,
            message: tooLarge ? 'Sunucu resmi çok büyük' : (error.message || 'Sunucu resmi yüklenemedi')
        });
    });
}

function optionalFile(field) {
    return (req, res, next) => {
        if (!req.is('multipart/form-data')) return next();
        upload.single(field)(req, res, (error) => {
            if (!error) return next();
            const tooLarge = error.code === 'LIMIT_FILE_SIZE';
            return res.status(400).json({ success: false, message: tooLarge ? 'Dosya çok büyük' : (error.message || 'Dosya yüklenemedi') });
        });
    };
}

router.use(authenticate);

router.get('/invites/:code', serverController.previewInvite);
router.post('/invites/:code/join', serverController.joinInvite);

router.get('/', serverController.listServers);
router.post('/', optionalIcon, serverController.createServer);
router.get('/:id', serverController.getServer);
router.patch('/:id', serverController.updateServer);
router.delete('/:id', serverController.deleteServer);
router.post('/:id/leave', serverController.leaveServer);
router.patch('/:id/channels/:channelId', serverController.updateChannel);
router.delete('/:id/channels/:channelId', serverController.deleteChannel);
router.post('/:id/icon', optionalIcon, serverController.updateIcon);
router.post('/:id/channels', serverController.createChannel);
router.post('/:id/members', serverController.addMember);
router.get('/:id/search', serverController.searchMessages);
router.get('/:id/channels/:channelId/pins', serverController.getPins);
router.post('/:id/channels/:channelId/messages/:messageId/pin', serverController.setPinned);
router.post('/:id/upload', optionalFile('file'), serverController.uploadFile);
router.post('/:id/categories', serverController.createCategory);
router.patch('/:id/categories/:categoryId', serverController.updateCategory);
router.delete('/:id/categories/:categoryId', serverController.deleteCategory);
router.post('/:id/roles', serverController.createRole);
router.patch('/:id/roles/:roleId', serverController.updateRole);
router.delete('/:id/roles/:roleId', serverController.deleteRole);
router.put('/:id/members/:userId/roles', serverController.setMemberRoles);
router.delete('/:id/members/:userId', serverController.kickMember);
router.post('/:id/emojis', optionalFile('emoji'), serverController.createEmoji);
router.delete('/:id/emojis/:emojiId', serverController.deleteEmoji);
router.get('/:id/audit-log', serverController.getAuditLog);
router.post('/:id/invites', serverController.createInvite);
router.patch('/:id/channels/:channelId/messages/:messageId', serverController.editMessage);
router.delete('/:id/channels/:channelId/messages/:messageId', serverController.deleteMessage);
router.post('/:id/channels/:channelId/messages/:messageId/report', serverController.reportMessage);
router.get('/:id/channels/:channelId/messages', serverController.getMessages);
router.post('/:id/channels/:channelId/messages', serverController.createMessage);

module.exports = router;
