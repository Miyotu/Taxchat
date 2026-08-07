const express = require('express');
const router = express.Router();
const { body, query } = require('express-validator');
const authController = require('../controllers/authController');
const { validateRequest } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');

// Registration e-mail verification
router.post('/registration-email/send', [
    body('email')
        .isEmail()
        .withMessage('Geçerli bir e-posta adresi giriniz')
        .isLength({ max: 100 })
        .withMessage('E-posta adresi en fazla 100 karakter olabilir')
        .normalizeEmail(),
    validateRequest
], authController.sendRegistrationEmailCode);

router.post('/registration-email/verify', [
    body('email')
        .isEmail()
        .withMessage('Geçerli bir e-posta adresi giriniz')
        .isLength({ max: 100 })
        .withMessage('E-posta adresi en fazla 100 karakter olabilir')
        .normalizeEmail(),
    body('verificationId')
        .notEmpty()
        .withMessage('Doğrulama oturumu gereklidir'),
    body('code')
        .matches(/^\d{6}$/)
        .withMessage('Kod 6 haneli olmalıdır'),
    validateRequest
], authController.verifyRegistrationEmailCode);

// Username availability
router.get('/username-availability', [
    query('username')
        .trim()
        .isLength({ min: 3, max: 50 })
        .withMessage('Kullanıcı adı 3-50 karakter olmalıdır')
        .isAlphanumeric()
        .withMessage('Kullanıcı adı sadece harf ve rakam içerebilir'),
    validateRequest
], authController.checkUsernameAvailability);

// Register
router.post('/register', [
    body('username')
        .trim()
        .isLength({ min: 3, max: 50 })
        .withMessage('Kullanıcı adı 3-50 karakter olmalıdır')
        .isAlphanumeric()
        .withMessage('Kullanıcı adı sadece harf ve rakam içerebilir'),
    body('email')
        .isEmail()
        .withMessage('Geçerli bir e-posta adresi giriniz')
        .isLength({ max: 100 })
        .withMessage('E-posta adresi en fazla 100 karakter olabilir')
        .normalizeEmail(),
    body('password')
        .isLength({ min: 6 })
        .withMessage('Şifre en az 6 karakter olmalıdır'),
    body('displayName')
        .optional()
        .trim()
        .isLength({ max: 100 })
        .withMessage('Görünen ad en fazla 100 karakter olabilir'),
    body('birthDate')
        .matches(/^\d{4}-\d{2}-\d{2}$/)
        .withMessage('Geçerli bir doğum tarihi giriniz'),
    body('registrationToken')
        .notEmpty()
        .withMessage('E-posta doğrulaması gereklidir'),
    validateRequest
], authController.register);

// Login
router.post('/login', [
    body('email')
        .isEmail()
        .withMessage('Geçerli bir e-posta adresi giriniz')
        .normalizeEmail(),
    body('password')
        .notEmpty()
        .withMessage('Şifre gereklidir'),
    validateRequest
], authController.login);

// 2FA verify
router.post('/2fa/verify', [
    body('twoFactorToken').notEmpty().withMessage('2FA token gerekli'),
    body('code').notEmpty().withMessage('Doğrulama kodu gerekli'),
    validateRequest
], authController.verifyTwoFactor);

// Device approval (trusted devices)
router.post('/device-approval', [
    body('approvalToken').notEmpty().withMessage('Onay token gerekli'),
    validateRequest
], authController.completeDeviceApproval);

// Logout
router.post('/logout', authController.logout);

// Refresh token
router.post('/refresh-token', [
    body('refreshToken').notEmpty().withMessage('Refresh token gerekli'),
    validateRequest
], authController.refreshToken);

// Socket token (short-lived)
router.get('/socket-token', authenticate, authController.getSocketToken);

// Captcha
router.get('/captcha', authController.getCaptcha);

// Re-authenticate (for admin actions)
router.post('/reauth', authenticate, [
    body('password').notEmpty().withMessage('Şifre gerekli'),
    validateRequest
], authController.reauth);

// WebAuthn (Passkey)
router.get('/webauthn/register-options', authenticate, authController.getWebauthnRegisterOptions);
router.post('/webauthn/register', authenticate, authController.registerWebauthnCredential);
router.get('/webauthn/login-options', authController.getWebauthnLoginOptions);
router.post('/webauthn/login', authController.loginWithWebauthn);
router.get('/webauthn/credentials', authenticate, authController.listWebauthnCredentials);
router.delete('/webauthn/credentials/:id', authenticate, authController.deleteWebauthnCredential);

// Forgot password
router.post('/forgot-password', [
    body('email')
        .isEmail()
        .withMessage('Geçerli bir e-posta adresi giriniz')
        .normalizeEmail(),
    validateRequest
], authController.forgotPassword);

// Reset password
router.post('/reset-password', [
    body('token')
        .notEmpty()
        .withMessage('Token gereklidir'),
    body('password')
        .isLength({ min: 6 })
        .withMessage('Şifre en az 6 karakter olmalıdır'),
    validateRequest
], authController.resetPassword);

// Verify email
router.get('/verify/:token', authController.verifyEmail);

// Resend verification email (authenticated)
router.post('/resend-verification', authenticate, authController.resendVerification);

module.exports = router;
