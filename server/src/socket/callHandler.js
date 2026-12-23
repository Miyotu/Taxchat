const { groupCallError } = require('../utils/moderationRules');
const { CallHistory, CallParticipant, User, ConversationMember } = require('../models');

// Active calls storage
const activeCalls = new Map();

// A dropped connection may come back; the others keep the call open this long.
const RECONNECT_GRACE_MS = 30000;

// People who have not answered yet are not in the call room: tell them directly.
const notifyRinging = (io, call, event, payload = {}) => {
    call.ringing.forEach((userId) => io.to(`user:${userId}`).emit(event, { callId: call.id, ...payload }));
    call.ringing.clear();
};

const inCall = (call, userId) => !!call && call.participants.some((id) => Number(id) === Number(userId));

// Media is negotiated only between people who are in the call: anyone else could
// otherwise offer a connection and listen in.
const relaySignal = (io, socket, event, { callId, targetUserId, ...signal }) => {
    const call = activeCalls.get(Number(callId));
    if (!inCall(call, socket.userId)) return;
    const payload = { callId, fromUserId: socket.userId, ...signal };
    if (!targetUserId) {
        socket.to(`call:${callId}`).emit(event, payload);
    } else if (inCall(call, targetUserId)) {
        io.to(`user:${targetUserId}`).emit(event, payload);
    }
};

const groupMembership = (conversationId, userId) => ConversationMember.findOne({
    where: { conversation_id: conversationId, user_id: userId, left_at: null }
});

// What the members of a group see of its call: who is in it, or that it is over.
const describeGroupCalls = async (calls) => {
    const ids = [...new Set(calls.flatMap((call) => call.participants))];
    const users = ids.length ? await User.findAll({
        where: { id: ids },
        attributes: ['id', 'username', 'display_name', 'avatar_url']
    }) : [];
    return calls.map((call) => ({
        conversationId: Number(call.conversationId),
        callId: call.id,
        callType: call.callType,
        startedAt: call.startedAt,
        participants: call.participants
            .map((id) => users.find((user) => Number(user.id) === Number(id)))
            .filter(Boolean)
            .map((user) => ({
                id: user.id,
                username: user.username,
                displayName: user.display_name,
                avatarUrl: user.avatar_url
            }))
    }));
};

const announceGroupCall = async (io, call) => {
    if (!call.isGroupCall || !call.conversationId) return;
    try {
        const members = await ConversationMember.findAll({
            where: { conversation_id: call.conversationId, left_at: null },
            attributes: ['user_id']
        });
        // Read last: a newer change may have happened while the database answered.
        const active = activeCalls.get(call.id) === call;
        const [state] = active ? await describeGroupCalls([call]) : [];
        if (active && activeCalls.get(call.id) !== call) return; // its end announces itself
        const others = [...activeCalls.values()].find((other) => other !== call && other.isGroupCall
            && Number(other.conversationId) === Number(call.conversationId));
        if (!active && others) return; // another call of this group goes on
        const payload = state || { conversationId: Number(call.conversationId), callId: null };
        members.forEach((member) => io.to(`user:${member.user_id}`).emit('call:group-state', payload));
    } catch (error) {
        console.error('Group call state error:', error);
    }
};

const removeFromCall = async (io, call, userId, reason) => {
    const index = call.participants.indexOf(userId);
    if (index === -1) return;
    call.participants.splice(index, 1);
    call.sockets.delete(userId);
    io.to(`call:${call.id}`).emit('call:user-left', { callId: call.id, userId, reason });

    const empty = call.participants.length === 0;
    const duration = call.startedAt ? Math.floor((Date.now() - new Date(call.startedAt).getTime()) / 1000) : 0;
    if (empty) {
        activeCalls.delete(call.id);
        io.to(`call:${call.id}`).emit('call:ended', { callId: call.id, duration });
        notifyRinging(io, call, 'call:ended');
    }
    announceGroupCall(io, call);
    await CallParticipant.update(
        { status: 'left', left_at: new Date() },
        { where: { call_id: call.id, user_id: userId } }
    );
    if (empty) {
        await CallHistory.update(
            { status: call.startedAt ? 'ended' : 'missed', ended_at: new Date(), duration },
            { where: { id: call.id } }
        );
    }
};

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
                isGroupCall,
                ringing: new Set(targetUserIds.map(Number)),
                invited: new Set([socket.userId, ...targetUserIds].map(Number)),
                sockets: new Map([[socket.userId, socket.id]])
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
            announceGroupCall(io, activeCalls.get(call.id));

            // Auto-timeout after 60 seconds
            setTimeout(async () => {
                const activeCall = activeCalls.get(call.id);
                if (!activeCall) return;
                // Whoever still rings stops, also when others are already talking.
                notifyRinging(io, activeCall, 'call:timeout');
                if (activeCall.startedAt) return;
                activeCalls.delete(call.id);
                announceGroupCall(io, activeCall);
                io.to(`call:${call.id}`).emit('call:timeout', { callId: call.id });
                await CallHistory.update(
                    { status: 'missed', ended_at: new Date() },
                    { where: { id: call.id } }
                );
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
                socket.emit('call:ended', { callId, reason: 'expired' });
                return;
            }
            // Only people who were called, or who come back, may join. A group call that is
            // going on is open to every member of the group.
            const present = inCall(activeCall, socket.userId);
            const ofGroup = activeCall.isGroupCall && activeCall.conversationId;
            let refusal = null;
            if (ofGroup && !present) {
                refusal = !await groupMembership(activeCall.conversationId, socket.userId)
                    ? 'Bu aramaya katılamazsınız'
                    : await groupCallError(activeCall.conversationId);
            } else if (!activeCall.invited.has(Number(socket.userId))) {
                refusal = 'Bu aramaya katılamazsınız';
            }
            if (refusal) {
                socket.emit('call:ended', { callId, reason: 'refused', message: refusal });
                return;
            }
            if (activeCalls.get(callId) !== activeCall) { // it ended meanwhile
                socket.emit('call:ended', { callId, reason: 'expired' });
                return;
            }
            if (!activeCall.invited.has(Number(socket.userId))) {
                activeCall.invited.add(Number(socket.userId));
                await CallParticipant.findOrCreate({
                    where: { call_id: callId, user_id: socket.userId },
                    defaults: { status: 'joined', joined_at: new Date() }
                });
            }
            const wasRinging = activeCall.ringing.delete(Number(socket.userId));
            activeCall.sockets.set(socket.userId, socket.id);
            if (wasRinging) {
                // Other devices of this user stop ringing.
                socket.to(`user:${socket.userId}`).emit('call:ended', { callId, reason: 'elsewhere' });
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
            
            // A caller whose connection came back while it still rings starts nothing.
            if (!activeCall.startedAt && activeCall.participants.length > 1) {
                activeCall.startedAt = new Date();
                await CallHistory.update(
                    { status: 'ongoing', started_at: new Date(), answered_at: new Date() },
                    { where: { id: callId } }
                );
            }

            // Join call room
            socket.join(`call:${callId}`);
            announceGroupCall(io, activeCall);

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
            const existingUsers = existingIds.length > 0 ? await User.findAll({
                where: { id: existingIds },
                attributes: ['id', 'username', 'display_name', 'avatar_url']
            }) : [];
            // Also when empty: someone who was offline learns that the others left.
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
            if (!activeCall.invited.has(Number(socket.userId))) {
                socket.emit('error', { message: 'Bu aramaya katılamazsınız' });
                return;
            }

            // Update participant status
            await CallParticipant.update(
                { status: 'joined', joined_at: new Date() },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            // Add user to participants
            if (!activeCall.participants.includes(socket.userId)) activeCall.participants.push(socket.userId);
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

    // A window that just opened its ringing screen asks whether the caller is still there
    socket.on('call:is-ringing', (data, done) => {
        if (typeof done !== 'function') return;
        done(!!activeCalls.get(Number(data?.callId))?.ringing.has(Number(socket.userId)));
    });

    // Group calls that are going on in the groups of this user
    socket.on('call:group-list', async (data, done) => {
        if (typeof done !== 'function') return;
        try {
            const calls = [...activeCalls.values()].filter((call) => call.isGroupCall && call.conversationId);
            const mine = calls.length ? await ConversationMember.findAll({
                where: { user_id: socket.userId, conversation_id: calls.map((call) => call.conversationId), left_at: null },
                attributes: ['conversation_id']
            }) : [];
            const groups = new Set(mine.map((member) => Number(member.conversation_id)));
            done(await describeGroupCalls(calls.filter((call) => groups.has(Number(call.conversationId)))));
        } catch (error) {
            console.error('Group call list error:', error);
            done([]);
        }
    });

    // Decline call
    socket.on('call:decline', async (data, done) => {
        if (typeof done === 'function') done(true);
        try {
            const { callId } = data;
            let everyoneDeclined = false;
            const activeCall = activeCalls.get(callId);
            if (!activeCall?.invited.has(Number(socket.userId))) return;

            await CallParticipant.update(
                { status: 'declined' },
                { where: { call_id: callId, user_id: socket.userId } }
            );

            activeCall.ringing.delete(Number(socket.userId));
            if (activeCalls.get(callId) === activeCall) {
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
                    announceGroupCall(io, activeCall);
                    everyoneDeclined = activeCall.isGroupCall;
                }
            }

            // Notify caller
            io.to(`call:${callId}`).emit('call:declined', {
                callId,
                userId: socket.userId
            });
            if (everyoneDeclined) io.to(`call:${callId}`).emit('call:ended', { callId, reason: 'declined' });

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
            // Leave the room first: the one who hangs up needs no echo.
            socket.leave(`call:${callId}`);
            await removeFromCall(io, activeCall, socket.userId);

        } catch (error) {
            console.error('Error ending call:', error);
        }
    });

    // WebRTC signalling (with targetUserId for one person, without it for the room)
    socket.on('call:offer', ({ callId, offer, targetUserId } = {}) =>
        relaySignal(io, socket, 'call:offer', { callId, targetUserId, offer }));
    socket.on('call:webrtc-answer', ({ callId, answer, targetUserId } = {}) =>
        relaySignal(io, socket, 'call:webrtc-answer', { callId, targetUserId, answer }));
    socket.on('call:ice-candidate', ({ callId, candidate, targetUserId } = {}) =>
        relaySignal(io, socket, 'call:ice-candidate', { callId, targetUserId, candidate }));
    // Older clients
    socket.on('call:signal', ({ callId, signalData, targetUserId } = {}) => {
        if (targetUserId) relaySignal(io, socket, 'call:signal', { callId, targetUserId, signalData });
    });

    // Toggle audio
    socket.on('call:toggle-audio', async (data) => {
        const { callId, isMuted } = data;
        if (!inCall(activeCalls.get(Number(callId)), socket.userId)) return;
        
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
        if (!inCall(activeCalls.get(Number(callId)), socket.userId)) return;
        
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
        if (!inCall(activeCalls.get(Number(callId)), socket.userId)) return;
        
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
        if (!inCall(activeCalls.get(Number(callId)), socket.userId)) return;
        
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
        
        if (inCall(activeCalls.get(Number(callId)), socket.userId)) {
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

// Another window of the same user may close, or the connection may return in time.
module.exports.handleCallDisconnect = async (io, socket) => {
    for (const call of activeCalls.values()) {
        if (call.sockets.get(socket.userId) !== socket.id) continue;
        setTimeout(() => {
            if (activeCalls.get(call.id) !== call || call.sockets.get(socket.userId) !== socket.id) return;
            removeFromCall(io, call, socket.userId, 'disconnected')
                .catch((error) => console.error('Call disconnect error:', error));
        }, RECONNECT_GRACE_MS);
    }
};
