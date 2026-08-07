const { Contact, Conversation, ConversationMember, User } = require('../models');

const STRUCTURED_SHARE_PREFIX = '[[chat-share]]';
const ALLOWED_SHARE_KINDS = ['contact', 'group', 'event', 'date'];

function createShareError(message, statusCode = 400) {
    const error = new Error(message);
    error.statusCode = statusCode;
    return error;
}

function encodeStructuredShare(payload) {
    return `${STRUCTURED_SHARE_PREFIX}${JSON.stringify(payload)}`;
}

function sanitizeShareText(value, maxLength, { allowEmpty = false } = {}) {
    const text = String(value ?? '').trim();
    if (!allowEmpty && !text) {
        return null;
    }
    if (text.length > maxLength) {
        throw createShareError(`Paylaşım alanı en fazla ${maxLength} karakter olabilir`);
    }
    return text;
}

function normalizeDateInput(value, fieldLabel) {
    const parsed = new Date(value);
    if (!value || Number.isNaN(parsed.getTime())) {
        throw createShareError(`${fieldLabel} geçerli bir tarih olmalı`);
    }
    return parsed.toISOString();
}

function normalizeOptionalUrl(value) {
    if (!value) return null;
    const raw = String(value).trim();
    if (!raw) return null;

    let url;
    try {
        url = new URL(raw);
    } catch (error) {
        throw createShareError('Etkinlik bağlantısı geçerli bir URL olmalı');
    }

    if (!['http:', 'https:'].includes(url.protocol)) {
        throw createShareError('Etkinlik bağlantısı http veya https ile başlamalı');
    }

    return url.toString();
}

function parseStructuredShare(content) {
    if (typeof content !== 'string' || !content.startsWith(STRUCTURED_SHARE_PREFIX)) {
        return null;
    }

    const rawPayload = content.slice(STRUCTURED_SHARE_PREFIX.length).trim();
    if (!rawPayload) {
        throw createShareError('Paylaşım verisi eksik');
    }

    let payload;
    try {
        payload = JSON.parse(rawPayload);
    } catch (error) {
        throw createShareError('Paylaşım verisi okunamadı');
    }

    if (!payload || typeof payload !== 'object' || !ALLOWED_SHARE_KINDS.includes(payload.kind)) {
        throw createShareError('Geçersiz paylaşım türü');
    }

    return payload;
}

async function normalizeContactShare(payload, senderId) {
    const userId = parseInt(payload.userId, 10);
    if (!Number.isInteger(userId)) {
        throw createShareError('Geçersiz kişi paylaşımı');
    }

    const contact = await Contact.findOne({
        where: {
            user_id: senderId,
            contact_id: userId
        },
        include: [{
            model: User,
            as: 'ContactUser',
            attributes: ['id', 'username', 'display_name', 'avatar_url']
        }]
    });

    if (!contact?.ContactUser) {
        throw createShareError('Sadece arkadaş listenizdeki kişileri paylaşabilirsiniz');
    }

    const user = contact.ContactUser;
    const normalizedPayload = {
        kind: 'contact',
        userId: user.id,
        username: user.username,
        displayName: contact.nickname || user.display_name || user.username,
        actualDisplayName: user.display_name || user.username,
        nickname: contact.nickname || null,
        avatarUrl: user.avatar_url || null
    };

    return {
        content: encodeStructuredShare(normalizedPayload),
        payload: normalizedPayload,
        isStructuredShare: true
    };
}

async function normalizeGroupShare(payload, senderId) {
    const groupId = parseInt(payload.groupId ?? payload.id, 10);
    if (!Number.isInteger(groupId)) {
        throw createShareError('Geçersiz grup paylaşımı');
    }

    const membership = await ConversationMember.findOne({
        where: {
            conversation_id: groupId,
            user_id: senderId,
            left_at: null
        }
    });

    if (!membership) {
        throw createShareError('Yalnızca içinde bulunduğunuz grupları paylaşabilirsiniz');
    }

    const group = await Conversation.findOne({
        where: {
            id: groupId,
            type: 'group',
            is_active: true
        },
        include: [{
            model: ConversationMember,
            where: { left_at: null },
            required: false
        }]
    });

    if (!group) {
        throw createShareError('Paylaşılacak grup bulunamadı', 404);
    }

    if (!group.is_shareable) {
        throw createShareError('Bu grup paylaşılabilir olarak işaretlenmemiş');
    }

    const normalizedPayload = {
        kind: 'group',
        groupId: group.id,
        name: group.name || 'Grup',
        description: group.description || '',
        avatarUrl: group.avatar_url || null,
        memberCount: Array.isArray(group.ConversationMembers) ? group.ConversationMembers.length : 0,
        maxMembers: group.max_members,
        isShareable: !!group.is_shareable
    };

    return {
        content: encodeStructuredShare(normalizedPayload),
        payload: normalizedPayload,
        isStructuredShare: true
    };
}

function normalizeEventShare(payload) {
    const title = sanitizeShareText(payload.title, 90);
    const description = sanitizeShareText(payload.description, 500, { allowEmpty: true }) || '';
    const startsAt = normalizeDateInput(payload.startsAt, 'Etkinlik başlangıcı');
    const endsAt = normalizeDateInput(payload.endsAt, 'Etkinlik bitişi');
    const location = sanitizeShareText(payload.location, 140, { allowEmpty: true }) || null;
    const url = normalizeOptionalUrl(payload.url);
    const mode = ['online', 'physical', 'hybrid'].includes(payload.mode) ? payload.mode : 'physical';
    const shareId = sanitizeShareText(payload.shareId, 80) || `event-${Date.now()}`;

    if (new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
        throw createShareError('Etkinlik bitiş tarihi başlangıçtan önce olamaz');
    }

    if (mode === 'online' && !url) {
        throw createShareError('Çevrimiçi etkinlikler için bağlantı gerekli');
    }

    const normalizedPayload = {
        kind: 'event',
        shareId,
        title,
        description,
        startsAt,
        endsAt,
        location,
        url,
        mode
    };

    return {
        content: encodeStructuredShare(normalizedPayload),
        payload: normalizedPayload,
        isStructuredShare: true
    };
}

function normalizeDateShare(payload) {
    const title = sanitizeShareText(payload.title, 90);
    const note = sanitizeShareText(payload.note, 300, { allowEmpty: true }) || '';
    const targetAt = normalizeDateInput(payload.targetAt, 'Hatırlatıcı tarihi');
    const shareId = sanitizeShareText(payload.shareId, 80) || `date-${Date.now()}`;

    const normalizedPayload = {
        kind: 'date',
        shareId,
        title,
        note,
        targetAt
    };

    return {
        content: encodeStructuredShare(normalizedPayload),
        payload: normalizedPayload,
        isStructuredShare: true
    };
}

async function normalizeStructuredShareMessage(content, senderId) {
    const payload = parseStructuredShare(content);
    if (!payload) {
        return {
            content,
            payload: null,
            isStructuredShare: false
        };
    }

    if (payload.kind === 'contact') {
        return normalizeContactShare(payload, senderId);
    }

    if (payload.kind === 'group') {
        return normalizeGroupShare(payload, senderId);
    }

    if (payload.kind === 'event') {
        return normalizeEventShare(payload);
    }

    return normalizeDateShare(payload);
}

module.exports = {
    STRUCTURED_SHARE_PREFIX,
    parseStructuredShare,
    normalizeStructuredShareMessage
};
