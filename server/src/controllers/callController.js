const { Op } = require('sequelize');
const { CallHistory, CallParticipant, User, Conversation } = require('../models');

// Get call history
exports.getCallHistory = async (req, res) => {
    try {
        const { limit = 50, offset = 0 } = req.query;

        const calls = await CallHistory.findAll({
            include: [
                {
                    model: Conversation,
                    attributes: ['id', 'type', 'name']
                },
                {
                    model: User,
                    as: 'Caller',
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                },
                {
                    model: CallParticipant,
                    include: [{
                        model: User,
                        attributes: ['id', 'username', 'display_name', 'avatar_url']
                    }]
                }
            ],
            where: {
                [Op.or]: [
                    { caller_id: req.userId },
                    { '$CallParticipants.user_id$': req.userId }
                ]
            },
            order: [['created_at', 'DESC']],
            limit: parseInt(limit),
            offset: parseInt(offset)
        });

        res.json({
            success: true,
            data: calls.map(call => ({
                id: call.id,
                conversationId: call.conversation_id,
                conversationType: call.Conversation?.type,
                conversationName: call.Conversation?.name,
                callType: call.call_type,
                status: call.status,
                caller: {
                    id: call.Caller?.id,
                    username: call.Caller?.username,
                    displayName: call.Caller?.display_name,
                    avatarUrl: call.Caller?.avatar_url
                },
                participants: call.CallParticipants?.map(p => ({
                    userId: p.user_id,
                    status: p.status,
                    user: p.User ? {
                        id: p.User.id,
                        username: p.User.username,
                        displayName: p.User.display_name,
                        avatarUrl: p.User.avatar_url
                    } : null
                })),
                duration: call.duration,
                startedAt: call.started_at,
                endedAt: call.ended_at,
                createdAt: call.created_at
            }))
        });
    } catch (error) {
        console.error('Get call history error:', error);
        res.status(500).json({
            success: false,
            message: 'Arama geçmişi yüklenirken hata oluştu'
        });
    }
};

// Get call by ID
exports.getCall = async (req, res) => {
    try {
        const call = await CallHistory.findByPk(req.params.id, {
            include: [
                {
                    model: Conversation,
                    attributes: ['id', 'type', 'name']
                },
                {
                    model: User,
                    as: 'Caller',
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                },
                {
                    model: CallParticipant,
                    include: [{
                        model: User,
                        attributes: ['id', 'username', 'display_name', 'avatar_url']
                    }]
                }
            ]
        });

        if (!call) {
            return res.status(404).json({
                success: false,
                message: 'Arama bulunamadı'
            });
        }

        res.json({
            success: true,
            data: {
                id: call.id,
                conversationId: call.conversation_id,
                callType: call.call_type,
                status: call.status,
                caller: call.Caller?.toPublicJSON(),
                participants: call.CallParticipants?.map(p => ({
                    userId: p.user_id,
                    status: p.status,
                    joinedAt: p.joined_at,
                    leftAt: p.left_at,
                    isMuted: p.is_muted,
                    isVideoOff: p.is_video_off,
                    isScreenSharing: p.is_screen_sharing,
                    user: p.User?.toPublicJSON()
                })),
                duration: call.duration,
                startedAt: call.started_at,
                answeredAt: call.answered_at,
                endedAt: call.ended_at,
                endReason: call.end_reason,
                createdAt: call.created_at
            }
        });
    } catch (error) {
        console.error('Get call error:', error);
        res.status(500).json({
            success: false,
            message: 'Arama yüklenirken hata oluştu'
        });
    }
};

// Get call participants
exports.getParticipants = async (req, res) => {
    try {
        const participants = await CallParticipant.findAll({
            where: { call_id: req.params.id },
            include: [{
                model: User,
                attributes: ['id', 'username', 'display_name', 'avatar_url', 'status']
            }]
        });

        res.json({
            success: true,
            data: participants.map(p => ({
                id: p.id,
                userId: p.user_id,
                status: p.status,
                joinedAt: p.joined_at,
                leftAt: p.left_at,
                isMuted: p.is_muted,
                isVideoOff: p.is_video_off,
                isScreenSharing: p.is_screen_sharing,
                user: p.User?.toPublicJSON()
            }))
        });
    } catch (error) {
        console.error('Get participants error:', error);
        res.status(500).json({
            success: false,
            message: 'Katılımcılar yüklenirken hata oluştu'
        });
    }
};
