const sanitizeHtml = require('sanitize-html');
const {
    CommunityServer,
    ServerChannel,
    ServerMember,
    ServerMessage,
    User
} = require('../models');

const USER_FIELDS = ['id', 'username', 'display_name', 'avatar_url', 'status'];

function publicUser(user) {
    if (!user) return null;
    return {
        id: user.id,
        username: user.username,
        displayName: user.display_name || user.username,
        avatarUrl: user.avatar_url || '',
        status: user.status || 'offline'
    };
}

function cleanName(value, fallback) {
    const name = String(value || '').replace(/\s+/g, ' ').trim();
    if (!name) return fallback || '';
    return name.slice(0, 100);
}

function cleanMessage(value) {
    return sanitizeHtml(String(value || ''), { allowedTags: [], allowedAttributes: {} }).trim().slice(0, 2000);
}

async function membership(serverId, userId) {
    return ServerMember.findOne({ where: { server_id: serverId, user_id: userId } });
}

async function loadServer(serverId, userId) {
    const member = await membership(serverId, userId);
    if (!member) return null;
    const server = await CommunityServer.findByPk(serverId);
    if (!server) return null;
    const [channels, members] = await Promise.all([
        ServerChannel.findAll({ where: { server_id: serverId }, order: [['position', 'ASC'], ['id', 'ASC']] }),
        ServerMember.findAll({
            where: { server_id: serverId },
            include: [{ model: User, attributes: USER_FIELDS }]
        })
    ]);
    return {
        id: server.id,
        name: server.name,
        ownerId: server.owner_id,
        role: member.role,
        channels: channels.map((channel) => ({
            id: channel.id,
            name: channel.name,
            type: channel.type,
            position: channel.position
        })),
        members: members.map((entry) => ({
            role: entry.role,
            user: publicUser(entry.User)
        })).filter((entry) => entry.user)
    };
}

exports.listServers = async (req, res) => {
    try {
        const memberships = await ServerMember.findAll({
            where: { user_id: req.user.id },
            include: [{ model: CommunityServer }]
        });
        const servers = memberships
            .map((entry) => entry.CommunityServer)
            .filter(Boolean)
            .map((server) => ({ id: server.id, name: server.name, ownerId: server.owner_id }));
        res.json({ success: true, data: servers });
    } catch (error) {
        console.error('List servers error:', error);
        res.status(500).json({ success: false, message: 'Sunucular yüklenemedi' });
    }
};

exports.createServer = async (req, res) => {
    try {
        const name = cleanName(req.body?.name);
        if (!name) return res.status(400).json({ success: false, message: 'Sunucu adı gerekli' });

        const server = await CommunityServer.create({ name, owner_id: req.user.id });
        await ServerMember.create({ server_id: server.id, user_id: req.user.id, role: 'owner' });
        await ServerChannel.create({ server_id: server.id, name: 'genel', type: 'text', position: 0 });
        const data = await loadServer(server.id, req.user.id);
        res.status(201).json({ success: true, data });
    } catch (error) {
        console.error('Create server error:', error);
        res.status(500).json({ success: false, message: 'Sunucu oluşturulamadı' });
    }
};

exports.getServer = async (req, res) => {
    try {
        const data = await loadServer(req.params.id, req.user.id);
        if (!data) return res.status(404).json({ success: false, message: 'Sunucu bulunamadı' });
        res.json({ success: true, data });
    } catch (error) {
        console.error('Get server error:', error);
        res.status(500).json({ success: false, message: 'Sunucu yüklenemedi' });
    }
};

exports.createChannel = async (req, res) => {
    try {
        const serverId = req.params.id;
        const member = await membership(serverId, req.user.id);
        if (!member || member.role !== 'owner') {
            return res.status(403).json({ success: false, message: 'Kanal oluşturma yetkiniz yok' });
        }
        const name = cleanName(req.body?.name).toLowerCase().replace(/\s+/g, '-');
        if (!name) return res.status(400).json({ success: false, message: 'Kanal adı gerekli' });
        const last = await ServerChannel.max('position', { where: { server_id: serverId } });
        const channel = await ServerChannel.create({
            server_id: serverId,
            name,
            type: 'text',
            position: Number.isFinite(last) ? last + 1 : 0
        });
        res.status(201).json({
            success: true,
            data: { id: channel.id, name: channel.name, type: channel.type, position: channel.position }
        });
    } catch (error) {
        console.error('Create channel error:', error);
        res.status(500).json({ success: false, message: 'Kanal oluşturulamadı' });
    }
};

exports.addMember = async (req, res) => {
    try {
        const serverId = req.params.id;
        const member = await membership(serverId, req.user.id);
        if (!member || member.role !== 'owner') {
            return res.status(403).json({ success: false, message: 'Üye ekleme yetkiniz yok' });
        }
        const username = cleanName(req.body?.username);
        if (!username) return res.status(400).json({ success: false, message: 'Kullanıcı adı gerekli' });
        const user = await User.findOne({ where: { username } });
        if (!user) return res.status(404).json({ success: false, message: 'Kullanıcı bulunamadı' });
        const existing = await membership(serverId, user.id);
        if (existing) return res.status(409).json({ success: false, message: 'Kullanıcı zaten sunucuda' });
        await ServerMember.create({ server_id: serverId, user_id: user.id, role: 'member' });
        res.status(201).json({ success: true, data: { role: 'member', user: publicUser(user) } });
    } catch (error) {
        console.error('Add server member error:', error);
        res.status(500).json({ success: false, message: 'Üye eklenemedi' });
    }
};

exports.getMessages = async (req, res) => {
    try {
        const channel = await ServerChannel.findByPk(req.params.channelId);
        if (!channel || String(channel.server_id) !== String(req.params.id)) {
            return res.status(404).json({ success: false, message: 'Kanal bulunamadı' });
        }
        const member = await membership(channel.server_id, req.user.id);
        if (!member) return res.status(403).json({ success: false, message: 'Bu kanala erişiminiz yok' });
        const messages = await ServerMessage.findAll({
            where: { channel_id: channel.id },
            include: [{ model: User, attributes: USER_FIELDS }],
            order: [['created_at', 'ASC']],
            limit: 100
        });
        res.json({
            success: true,
            data: messages.map((message) => ({
                id: message.id,
                channelId: message.channel_id,
                content: message.content,
                createdAt: message.created_at,
                user: publicUser(message.User)
            }))
        });
    } catch (error) {
        console.error('Get channel messages error:', error);
        res.status(500).json({ success: false, message: 'Mesajlar yüklenemedi' });
    }
};

async function saveChannelMessage(userId, channelId, rawContent) {
    const content = cleanMessage(rawContent);
    if (!content) return { error: 'Mesaj boş olamaz', status: 400 };
    const channel = await ServerChannel.findByPk(channelId);
    if (!channel) return { error: 'Kanal bulunamadı', status: 404 };
    const member = await membership(channel.server_id, userId);
    if (!member) return { error: 'Bu kanala erişiminiz yok', status: 403 };
    const message = await ServerMessage.create({ channel_id: channel.id, user_id: userId, content });
    const user = await User.findByPk(userId, { attributes: USER_FIELDS });
    return {
        message: {
            id: message.id,
            channelId: channel.id,
            serverId: channel.server_id,
            content: message.content,
            createdAt: message.created_at,
            user: publicUser(user)
        }
    };
}

exports.createMessage = async (req, res) => {
    try {
        const result = await saveChannelMessage(req.user.id, req.params.channelId, req.body?.content);
        if (result.error) return res.status(result.status).json({ success: false, message: result.error });
        try {
            const { getIO } = require('../socket');
            getIO().to(`server-channel:${result.message.channelId}`).emit('server:message', result.message);
        } catch (_error) {
            // REST response still returns the saved message when sockets are unavailable.
        }
        res.status(201).json({ success: true, data: result.message });
    } catch (error) {
        console.error('Create channel message error:', error);
        res.status(500).json({ success: false, message: 'Mesaj gönderilemedi' });
    }
};

exports.saveChannelMessage = saveChannelMessage;
exports.membership = membership;
