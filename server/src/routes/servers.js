const express = require('express');
const router = express.Router();
const serverController = require('../controllers/serverController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

router.get('/', serverController.listServers);
router.post('/', serverController.createServer);
router.get('/:id', serverController.getServer);
router.post('/:id/channels', serverController.createChannel);
router.post('/:id/members', serverController.addMember);
router.get('/:id/channels/:channelId/messages', serverController.getMessages);
router.post('/:id/channels/:channelId/messages', serverController.createMessage);

module.exports = router;
