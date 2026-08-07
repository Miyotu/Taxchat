const { Op } = require('sequelize');
const { SystemSetting, Conversation } = require('../models');

const CUSTOM_EMOJIS_KEY = 'chat.customEmojis';
const CUSTOM_STICKERS_KEY = 'chat.customStickers';

function safeParseJson(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    if (typeof value !== 'string') {
        return value;
    }
    try {
        return JSON.parse(value);
    } catch (error) {
        return fallback;
    }
}

function normalizeCustomEmoji(item = {}, index = 0) {
    const shortcode = String(item.shortcode || item.name || `emoji_${index + 1}`)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');

    const unicode = typeof item.unicode === 'string' ? item.unicode.trim() : '';
    const imageUrl = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
    if (!shortcode || (!unicode && !imageUrl)) {
        return null;
    }

    return {
        id: String(item.id || shortcode),
        name: String(item.name || shortcode).trim(),
        shortcode,
        unicode: unicode || null,
        imageUrl: imageUrl || null,
        category: String(item.category || 'custom').trim() || 'custom'
    };
}

function normalizeGroupCustomEmoji(item = {}, group = {}, index = 0) {
    const normalized = normalizeCustomEmoji({
        ...item,
        id: item.id || `group_${group.id || 'emoji'}_${index + 1}`,
        category: item.category || group.name || 'Grup'
    }, index);

    if (!normalized) {
        return null;
    }

    return {
        ...normalized,
        category: String(group.name || normalized.category || 'Grup').trim() || 'Grup',
        sourceType: 'group',
        sourceGroupId: group.id || null,
        sourceGroupName: String(group.name || '').trim() || 'Grup'
    };
}

function normalizeCustomSticker(item = {}, index = 0) {
    const imageUrl = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
    const emoji = typeof item.emoji === 'string' ? item.emoji.trim() : '';
    if (!imageUrl && !emoji) {
        return null;
    }

    const name = String(item.name || `Sticker ${index + 1}`).trim();
    return {
        id: String(item.id || `sticker_${index + 1}`),
        name,
        emoji: emoji || null,
        imageUrl: imageUrl || null,
        pack: String(item.pack || 'Topluluk').trim() || 'Topluluk',
        icon: String(item.icon || item.emoji || '✨').trim() || '✨'
    };
}

function groupStickersByPack(stickers = []) {
    const packs = new Map();

    stickers.forEach((sticker) => {
        const key = `${sticker.pack}::${sticker.icon}`;
        if (!packs.has(key)) {
            packs.set(key, {
                id: `custom_${packs.size + 1}`,
                name: sticker.pack,
                icon: sticker.icon,
                stickers: []
            });
        }

        packs.get(key).stickers.push({
            id: sticker.id,
            name: sticker.name,
            emoji: sticker.emoji,
            imageUrl: sticker.imageUrl
        });
    });

    return Array.from(packs.values());
}

function dedupeEmojisByShortcode(emojis = []) {
    const seen = new Set();
    return emojis.filter((emoji) => {
        const shortcode = String(emoji?.shortcode || '').toLowerCase();
        if (!shortcode || seen.has(shortcode)) {
            return false;
        }
        seen.add(shortcode);
        return true;
    });
}

async function getGroupCustomEmojis() {
    const groups = await Conversation.findAll({
        where: {
            type: 'group',
            is_active: true,
            custom_emojis: { [Op.not]: null }
        },
        attributes: ['id', 'name', 'custom_emojis'],
        order: [['id', 'ASC']]
    });

    return dedupeEmojisByShortcode(
        groups.flatMap((group) => {
            const rawItems = safeParseJson(group.custom_emojis, []);
            const items = Array.isArray(rawItems) ? rawItems : [];
            return items
                .map((item, index) => normalizeGroupCustomEmoji(item, group, index))
                .filter(Boolean);
        })
    );
}

async function getInteractionAssets() {
    const settings = await SystemSetting.findAll({
        where: {
            setting_key: [CUSTOM_EMOJIS_KEY, CUSTOM_STICKERS_KEY]
        }
    });

    const map = new Map(settings.map((setting) => [setting.setting_key, setting.setting_value]));
    const adminEmojis = safeParseJson(map.get(CUSTOM_EMOJIS_KEY), [])
        .map(normalizeCustomEmoji)
        .filter(Boolean);
    const groupEmojis = await getGroupCustomEmojis();
    const stickers = safeParseJson(map.get(CUSTOM_STICKERS_KEY), [])
        .map(normalizeCustomSticker)
        .filter(Boolean);

    return {
        emojis: dedupeEmojisByShortcode([...adminEmojis, ...groupEmojis]),
        stickers,
        stickerPacks: groupStickersByPack(stickers)
    };
}

module.exports = {
    CUSTOM_EMOJIS_KEY,
    CUSTOM_STICKERS_KEY,
    getInteractionAssets,
    getGroupCustomEmojis,
    normalizeCustomEmoji,
    normalizeGroupCustomEmoji,
    normalizeCustomSticker,
    groupStickersByPack,
    safeParseJson
};
