const express = require('express');
const router = express.Router();
const { param } = require('express-validator');
const callController = require('../controllers/callController');
const { authenticate } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

// All routes require authentication
router.use(authenticate);

// Get call history
router.get('/history', callController.getCallHistory);

// Get call details
router.get('/:id', [
    param('id').isInt().withMessage('Geçersiz arama ID'),
    validateRequest
], callController.getCall);

// Get call participants
router.get('/:id/participants', [
    param('id').isInt().withMessage('Geçersiz arama ID'),
    validateRequest
], callController.getParticipants);

module.exports = router;
