const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const premiumController = require('../controllers/premiumController');
const { authenticate } = require('../middleware/auth');
const { validateRequest } = require('../middleware/validate');

// Get all plans (public)
router.get('/plans', premiumController.getPlans);

// Get plan details
router.get('/plans/:id', [
    param('id').isInt().withMessage('Geçersiz plan ID'),
    validateRequest
], premiumController.getPlan);

// Protected routes
router.use(authenticate);

// Get current subscription
router.get('/subscription', premiumController.getSubscription);

// Subscribe to plan
router.post('/subscribe', [
    body('planId').isInt().withMessage('Geçersiz plan ID'),
    body('paymentMethod').optional().isString(),
    validateRequest
], premiumController.subscribe);

router.post('/redeem-code', [
    body('code').isString().trim().notEmpty().withMessage('Premium kodu gerekli'),
    validateRequest
], premiumController.redeemCode);

// Cancel subscription
router.post('/cancel', premiumController.cancelSubscription);

// Get subscription history
router.get('/history', premiumController.getHistory);

// Check feature access
router.get('/features/:feature', [
    param('feature').isString(),
    validateRequest
], premiumController.checkFeature);

module.exports = router;
