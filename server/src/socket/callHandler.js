const { groupCallError } = require('../utils/moderationRules');
const { CallHistory, CallParticipant, User, ConversationMember } = require('../models');

// Active calls storage
const activeCalls = new Map();

module.exports = (io, socket) => {
    // Initiate a call
    socket.on('call:initiate', async (data) => {
        try {
            const { conversationId, callType, targetUserId } = data;
            // Support both single userId and array of userIds
            const targetUserIds = data.targetUserIds || (targetUserId ? [targetUserId] : []);
            
            if (targetUserIds.length === 0) {
                socket.emit('error', { message: 'No target users specified' });
                return;
            }

            const callError = await groupCallError(conversationId);
            if (callError) {
                socket.emit('error', { code: 'CALL_BLOCKED', message: callError });
                return;
            }

            // Create call record
            const call = await CallHistory.create({
                conversation_id: conversationId,
                caller_id: socket.userId,
                call_type: callType,
                status: 'ringing'
            });

            // Add caller as participant
            await CallParticipant.create({
                call_id: call.id,
                user_id: socket.userId,
                status: 'joined',
                joined_at: new Date()
            });

            // Get caller info
            const caller = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            });

            const isGroupCall = Boolean(data.isGroupCall) || targetUserIds.length > 1;

            // Store active call
            activeCalls.set(call.id, {
                id: call.id,
                conversationId,
                callType,
                callerId: socket.userId,
                participants: [socket.userId],
                startedAt: null,
                isGroupCall
            });

            // Join call room
            socket.join(`call:${call.id}`);

            // Notify target users
            targetUserIds.forEach(userId => {
                io.to(`user:${userId}`).emit('call:incoming', {
                    callId: call.id,
                    conversationId,
                    callType,
                    isGroupCall,
                    caller: {
                        id: caller.id,
                        username: caller.username,
                        displayName: caller.display_name,
                        avatarUrl: caller.avatar_url
                    }
                });
            });

            // Add pending participants
            await Promise.all(targetUserIds.map(userId =>
                CallParticipant.create({
                    call_id: call.id,
                    user_id: userId,
                    status: 'ringing'
                })
            ));

            socket.emit('call:initiated', {
                callId: call.id,
                conversationId,
                callType,
                isGroupCall
            });

            // Auto-timeout after 60 seconds
            setTimeout(async () => {
                const activeCall = activeCalls.get(call.id);
                if (activeCall && !activeCall.startedAt) {
                    await CallHistory.update(
                        { status: 'missed', ended_at: new Date() },
                        { where: { id: call.id } }
                    );
                    activeCalls.delete(call.id);
                    io.to(`call:${call.id}`).emit('call:timeout', { callId: call.id });
                }
            }, 60000);

        } catch (error) {
            console.error('Error initiating call:', error);
            socket.emit('error', { message: 'Failed to initiate call' });
        }
    });

    // Accept call (answer without WebRTC data)
    socket.on('call:accept', async (data) => {
        try {
            const { callId } = data;

            const activeCall = activeCalls.get(callId);
            if (!activeCall) {
                socket.emit('error', { message: 'Call not found or expired' });
                return;
            }

            // Update participant status
            await CallParticipant.update(
                { status: 'joined', joined_at: new Date() },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            // Add user to participants
            if (!activeCall.participants.includes(socket.userId)) {
                activeCall.participants.push(socket.userId);
            }
            
            if (!activeCall.startedAt) {
                activeCall.startedAt = new Date();
                await CallHistory.update(
                    { status: 'ongoing', started_at: new Date(), answered_at: new Date() },
                    { where: { id: callId } }
                );
            }

            // Join call room
            socket.join(`call:${callId}`);

            // Get user info
            const user = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            });

            console.log(`User ${user.display_name} accepted call ${callId}`);

            const userPayload = {
                id: user.id,
                username: user.username,
                displayName: user.display_name,
                avatarUrl: user.avatar_url
            };

            // New joiner gets the list of people already in the call so they can
            // open peer connections to everyone (mesh multiparty / group calls).
            const existingIds = activeCall.participants.filter(id => id !== socket.userId);
            if (existingIds.length > 0) {
                const existingUsers = await User.findAll({
                    where: { id: existingIds },
                    attributes: ['id', 'username', 'display_name', 'avatar_url']
                });
                socket.emit('call:participants', {
                    callId,
                    isGroupCall: !!activeCall.isGroupCall,
                    participants: existingUsers.map(u => ({
                        id: u.id,
                        username: u.username,
                        displayName: u.display_name,
                        avatarUrl: u.avatar_url
                    }))
                });
            }

            // Notify others in the room that a peer joined (they create offers).
            socket.to(`call:${callId}`).emit('call:accepted', {
                callId,
                isGroupCall: !!activeCall.isGroupCall,
                user: userPayload
            });

            // Also emit to self to confirm acceptance
            socket.emit('call:accepted', {
                callId,
                isGroupCall: !!activeCall.isGroupCall,
                user: userPayload
            });

        } catch (error) {
            console.error('Error accepting call:', error);
            socket.emit('error', { message: 'Failed to accept call' });
        }
    });

    // Answer call (with WebRTC signal data)
    socket.on('call:answer', async (data) => {
        try {
            const { callId, signalData } = data;

            const activeCall = activeCalls.get(callId);
            if (!activeCall) {
                socket.emit('error', { message: 'Call not found or expired' });
                return;
            }

            // Update participant status
            await CallParticipant.update(
                { status: 'joined', joined_at: new Date() },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            // Add user to participants
            activeCall.participants.push(socket.userId);
            if (!activeCall.startedAt) {
                activeCall.startedAt = new Date();
                await CallHistory.update(
                    { status: 'ongoing', started_at: new Date(), answered_at: new Date() },
                    { where: { id: callId } }
                );
            }

            // Join call room
            socket.join(`call:${callId}`);

            // Get user info
            const user = await User.findByPk(socket.userId, {
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            });

            // Notify others in call
            socket.to(`call:${callId}`).emit('call:user-joined', {
                callId,
                user: {
                    id: user.id,
                    username: user.username,
                    displayName: user.display_name,
                    avatarUrl: user.avatar_url
                },
                signalData
            });

        } catch (error) {
            console.error('Error answering call:', error);
            socket.emit('error', { message: 'Failed to answer call' });
        }
    });

    // Decline call
    socket.on('call:decline', async (data) => {
        try {
            const { callId } = data;

            await CallParticipant.update(
                { status: 'declined' },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            const activeCall = activeCalls.get(callId);
            if (activeCall) {
                // Check if all participants declined
                const pendingParticipants = await CallParticipant.count({
                    where: { call_id: callId, status: 'ringing' }
                });

                if (pendingParticipants === 0 && activeCall.participants.length === 1) {
                    await CallHistory.update(
                        { status: 'declined', ended_at: new Date() },
                        { where: { id: callId } }
                    );
                    activeCalls.delete(callId);
                }
            }

            // Notify caller
            io.to(`call:${callId}`).emit('call:declined', {
                callId,
                userId: socket.userId
            });

        } catch (error) {
            console.error('Error declining call:', error);
        }
    });

    // End call
    socket.on('call:end', async (data) => {
        try {
            const { callId } = data;

            const activeCall = activeCalls.get(callId);
            if (!activeCall) return;

            // Calculate duration
            const duration = activeCall.startedAt 
                ? Math.floor((Date.now() - new Date(activeCall.startedAt).getTime()) / 1000)
                : 0;

            // Update call record
            await CallHistory.update(
                { 
                    status: 'ended', 
                    ended_at: new Date(),
                    duration
                },
                { where: { id: callId } }
            );

            // Update participant
            await CallParticipant.update(
                { status: 'left', left_at: new Date() },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            // Remove from active calls
            const participantIndex = activeCall.participants.indexOf(socket.userId);
            if (participantIndex > -1) {
                activeCall.participants.splice(participantIndex, 1);
            }

            // Notify others
            socket.to(`call:${callId}`).emit('call:user-left', {
                callId,
                userId: socket.userId
            });

            // If no participants left, clean up
            if (activeCall.participants.length === 0) {
                activeCalls.delete(callId);
                io.to(`call:${callId}`).emit('call:ended', { callId, duration });
            }

            socket.leave(`call:${callId}`);

        } catch (error) {
            console.error('Error ending call:', error);
        }
    });

    // WebRTC signaling - Offer (optional targetUserId for mesh multiparty)
    socket.on('call:offer', (data) => {
        const { callId, offer, targetUserId } = data;
        console.log(`📨 Forwarding offer from ${socket.userId} for call ${callId}` +
            (targetUserId ? ` -> user ${targetUserId}` : ' (room)'));
        const payload = {
            callId,
            fromUserId: socket.userId,
            offer
        };
        if (targetUserId) {
            io.to(`user:${targetUserId}`).emit('call:offer', payload);
        } else {
            socket.to(`call:${callId}`).emit('call:offer', payload);
        }
    });

    // WebRTC signaling - Answer (optional targetUserId for mesh multiparty)
    socket.on('call:webrtc-answer', (data) => {
        const { callId, answer, targetUserId } = data;
        console.log(`📨 Forwarding WebRTC answer from ${socket.userId} for call ${callId}` +
            (targetUserId ? ` -> user ${targetUserId}` : ' (room)'));
        const payload = {
            callId,
            fromUserId: socket.userId,
            answer
        };
        if (targetUserId) {
            io.to(`user:${targetUserId}`).emit('call:webrtc-answer', payload);
        } else {
            socket.to(`call:${callId}`).emit('call:webrtc-answer', payload);
        }
    });

    // WebRTC signaling - ICE Candidate (optional targetUserId for mesh multiparty)
    socket.on('call:ice-candidate', (data) => {
        const { callId, candidate, targetUserId } = data;
        const payload = {
            callId,
            fromUserId: socket.userId,
            candidate
        };
        if (targetUserId) {
            io.to(`user:${targetUserId}`).emit('call:ice-candidate', payload);
        } else {
            socket.to(`call:${callId}`).emit('call:ice-candidate', payload);
        }
    });

    // Legacy signal handler
    socket.on('call:signal', (data) => {
        const { callId, targetUserId, signalData } = data;
        io.to(`user:${targetUserId}`).emit('call:signal', {
            callId,
            fromUserId: socket.userId,
            signalData
        });
    });

    // Toggle audio
    socket.on('call:toggle-audio', async (data) => {
        const { callId, isMuted } = data;
        
        await CallParticipant.update(
            { is_muted: isMuted },
            { where: { call_id: callId, user_id: socket.userId } }
        );

        socket.to(`call:${callId}`).emit('call:audio-toggled', {
            userId: socket.userId,
            isMuted
        });
    });

    // Toggle video
    socket.on('call:toggle-video', async (data) => {
        const { callId, isVideoOff } = data;
        
        await CallParticipant.update(
            { is_video_off: isVideoOff },
            { where: { call_id: callId, user_id: socket.userId } }
        );

        socket.to(`call:${callId}`).emit('call:video-toggled', {
            userId: socket.userId,
            isVideoOff
        });
    });

    // Screen sharing
    socket.on('call:screen-share-start', async (data) => {
        const { callId } = data;
        
        await CallParticipant.update(
            { is_screen_sharing: true },
            { where: { call_id: callId, user_id: socket.userId } }
        );

        // Get user info
        const user = await User.findByPk(socket.userId, {
            attributes: ['id', 'username', 'display_name']
        });

        socket.to(`call:${callId}`).emit('call:screen-share-started', {
            userId: socket.userId,
            userName: user?.display_name || user?.username || 'Kullanıcı'
        });
    });

    socket.on('call:screen-share-stop', async (data) => {
        const { callId } = data;
        
        await CallParticipant.update(
            { is_screen_sharing: false },
            { where: { call_id: callId, user_id: socket.userId } }
        );

        socket.to(`call:${callId}`).emit('call:screen-share-stopped', {
            userId: socket.userId
        });
    });
    
    // Generic screen share handler (from client call:screen-share event)
    socket.on('call:screen-share', async (data) => {
        const { callId, isSharing, userName } = data;
        
        if (callId) {
            await CallParticipant.update(
                { is_screen_sharing: isSharing },
                { where: { call_id: callId, user_id: socket.userId } }
            );
            
            // Broadcast to other participants
            socket.to(`call:${callId}`).emit('call:screen-share', {
                userId: socket.userId,
                isSharing,
                userName: userName || 'Kullanıcı'
            });
        }
    });
};

// Export for handling disconnects
module.exports.handleCallDisconnect = async (io, socket) => {
    // Find active calls for this user
    for (const [callId, call] of activeCalls) {
        if (call.participants.includes(socket.userId)) {
            // Remove from participants
            const index = call.participants.indexOf(socket.userId);
            if (index > -1) {
                call.participants.splice(index, 1);
            }

            await CallParticipant.update(
                { status: 'left', left_at: new Date() },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            io.to(`call:${callId}`).emit('call:user-left', {
                callId,
                userId: socket.userId,
                reason: 'disconnected'
            });

            if (call.participants.length === 0) {
                const duration = call.startedAt 
                    ? Math.floor((Date.now() - new Date(call.startedAt).getTime()) / 1000)
                    : 0;

                await CallHistory.update(
                    { status: 'ended', ended_at: new Date(), duration },
                    { where: { id: callId } }
                );
                activeCalls.delete(callId);
            }
        }
    }
};
