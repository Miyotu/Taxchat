const express = require('express');
const router = express.Router();

const authRoutes = require('./auth');
const userRoutes = require('./users');
const chatRoutes = require('./chats');
const groupRoutes = require('./groups');
const premiumRoutes = require('./premium');
const callRoutes = require('./calls');
const adminRoutes = require('./admin');

// API Routes
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/chats', chatRoutes);
router.use('/groups', groupRoutes);
router.use('/premium', premiumRoutes);
router.use('/calls', callRoutes);
router.use('/admin', adminRoutes);

// API Info
router.get('/', (req, res) => {
    res.json({
        name: 'ChatFlow API',
        version: '0.1.0-alpha',
        status: 'running',
        endpoints: {
            auth: '/api/auth',
            users: '/api/users',
            chats: '/api/chats',
            groups: '/api/groups',
            premium: '/api/premium',
            calls: '/api/calls',
            admin: '/api/admin'
        }
    });
});

module.exports = router;
