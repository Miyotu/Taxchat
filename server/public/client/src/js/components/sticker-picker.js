// Sticker Picker - Emoji-based stickers

const STICKER_PACKS = {
    emotions: {
        name: 'Duygular',
        icon: '😊',
        stickers: [
            { id: 'happy', emoji: '😊', name: 'Mutlu' },
            { id: 'sad', emoji: '😢', name: 'Üzgün' },
            { id: 'angry', emoji: '😠', name: 'Kızgın' },
            { id: 'love', emoji: '😍', name: 'Aşık' },
            { id: 'laugh', emoji: '😂', name: 'Gülmek' },
            { id: 'cool', emoji: '😎', name: 'Havalı' },
            { id: 'wink', emoji: '😉', name: 'Göz Kırpma' },
            { id: 'think', emoji: '🤔', name: 'Düşünmek' },
            { id: 'surprise', emoji: '😲', name: 'Şaşkın' },
            { id: 'sleepy', emoji: '😴', name: 'Uykulu' },
            { id: 'sick', emoji: '🤒', name: 'Hasta' },
            { id: 'party', emoji: '🥳', name: 'Parti' },
            { id: 'cry_laugh', emoji: '🤣', name: 'Kahkaha' },
            { id: 'blush', emoji: '😊', name: 'Utanmış' },
            { id: 'mind_blown', emoji: '🤯', name: 'Şok' },
            { id: 'nervous', emoji: '😬', name: 'Gergin' },
            { id: 'relieved', emoji: '😌', name: 'Rahat' }
        ]
    },
    gestures: {
        name: 'Hareketler',
        icon: '👋',
        stickers: [
            { id: 'wave', emoji: '👋', name: 'El Sallama' },
            { id: 'thumbsup', emoji: '👍', name: 'Beğendim' },
            { id: 'thumbsdown', emoji: '👎', name: 'Beğenmedim' },
            { id: 'clap', emoji: '👏', name: 'Alkış' },
            { id: 'pray', emoji: '🙏', name: 'Dua' },
            { id: 'muscle', emoji: '💪', name: 'Güç' },
            { id: 'fist', emoji: '✊', name: 'Yumruk' },
            { id: 'peace', emoji: '✌️', name: 'Barış' },
            { id: 'ok', emoji: '👌', name: 'Tamam' },
            { id: 'point', emoji: '👉', name: 'İşaret' },
            { id: 'handshake', emoji: '🤝', name: 'Tokalaşma' },
            { id: 'heart_hands', emoji: '🫶', name: 'Kalp Elleri' },
            { id: 'rock', emoji: '🤘', name: 'Rock' },
            { id: 'call_me', emoji: '🤙', name: 'Ara Beni' },
            { id: 'pinch', emoji: '🤏', name: 'Küçük' },
            { id: 'raised_hand', emoji: '✋', name: 'Dur' },
            { id: 'salute', emoji: '🫡', name: 'Selam' }
        ]
    },
    animals: {
        name: 'Hayvanlar',
        icon: '🐱',
        stickers: [
            { id: 'cat', emoji: '🐱', name: 'Kedi' },
            { id: 'dog', emoji: '🐶', name: 'Köpek' },
            { id: 'rabbit', emoji: '🐰', name: 'Tavşan' },
            { id: 'bear', emoji: '🐻', name: 'Ayı' },
            { id: 'panda', emoji: '🐼', name: 'Panda' },
            { id: 'lion', emoji: '🦁', name: 'Aslan' },
            { id: 'fox', emoji: '🦊', name: 'Tilki' },
            { id: 'unicorn', emoji: '🦄', name: 'Unicorn' },
            { id: 'butterfly', emoji: '🦋', name: 'Kelebek' },
            { id: 'penguin', emoji: '🐧', name: 'Penguen' },
            { id: 'owl', emoji: '🦉', name: 'Baykuş' },
            { id: 'dragon', emoji: '🐲', name: 'Ejderha' },
            { id: 'tiger', emoji: '🐯', name: 'Kaplan' },
            { id: 'elephant', emoji: '🐘', name: 'Fil' },
            { id: 'giraffe', emoji: '🦒', name: 'Zürafa' },
            { id: 'panda_face', emoji: '🐼', name: 'Panda' },
            { id: 'dolphin', emoji: '🐬', name: 'Yunus' }
        ]
    },
    symbols: {
        name: 'Semboller',
        icon: '❤️',
        stickers: [
            { id: 'heart', emoji: '❤️', name: 'Kalp' },
            { id: 'star', emoji: '⭐', name: 'Yıldız' },
            { id: 'fire', emoji: '🔥', name: 'Ateş' },
            { id: 'lightning', emoji: '⚡', name: 'Şimşek' },
            { id: 'rainbow', emoji: '🌈', name: 'Gökkuşağı' },
            { id: 'sparkle', emoji: '✨', name: 'Parıltı' },
            { id: 'sun', emoji: '☀️', name: 'Güneş' },
            { id: 'moon', emoji: '🌙', name: 'Ay' },
            { id: 'cloud', emoji: '☁️', name: 'Bulut' },
            { id: 'snowflake', emoji: '❄️', name: 'Kar Tanesi' },
            { id: 'gift', emoji: '🎁', name: 'Hediye' },
            { id: 'balloon', emoji: '🎈', name: 'Balon' },
            { id: 'party_popper', emoji: '🎉', name: 'Kutlama' },
            { id: 'target', emoji: '🎯', name: 'Hedef' },
            { id: 'warning', emoji: '⚠️', name: 'Uyarı' },
            { id: 'check', emoji: '✅', name: 'Onay' },
            { id: 'cross', emoji: '❌', name: 'İptal' }
        ]
    },
    food: {
        name: 'Yiyecek',
        icon: '🍕',
        stickers: [
            { id: 'pizza', emoji: '🍕', name: 'Pizza' },
            { id: 'burger', emoji: '🍔', name: 'Hamburger' },
            { id: 'fries', emoji: '🍟', name: 'Patates' },
            { id: 'hotdog', emoji: '🌭', name: 'Sosisli' },
            { id: 'cake', emoji: '🎂', name: 'Pasta' },
            { id: 'icecream', emoji: '🍦', name: 'Dondurma' },
            { id: 'donut', emoji: '🍩', name: 'Donut' },
            { id: 'coffee', emoji: '☕', name: 'Kahve' },
            { id: 'beer', emoji: '🍺', name: 'Bira' },
            { id: 'wine', emoji: '🍷', name: 'Şarap' },
            { id: 'watermelon', emoji: '🍉', name: 'Karpuz' },
            { id: 'apple', emoji: '🍎', name: 'Elma' },
            { id: 'sushi', emoji: '🍣', name: 'Sushi' },
            { id: 'taco', emoji: '🌮', name: 'Taco' },
            { id: 'salad', emoji: '🥗', name: 'Salata' },
            { id: 'bento', emoji: '🍱', name: 'Bento' },
            { id: 'bubble_tea', emoji: '🧋', name: 'Bubble Tea' }
        ]
    },
    activities: {
        name: 'Aktiviteler',
        icon: '🎮',
        stickers: [
            { id: 'game', emoji: '🎮', name: 'Oyun' },
            { id: 'music', emoji: '🎵', name: 'Müzik' },
            { id: 'movie', emoji: '🎬', name: 'Film' },
            { id: 'book', emoji: '📚', name: 'Kitap' },
            { id: 'soccer', emoji: '⚽', name: 'Futbol' },
            { id: 'basketball', emoji: '🏀', name: 'Basketbol' },
            { id: 'trophy', emoji: '🏆', name: 'Kupa' },
            { id: 'medal', emoji: '🥇', name: 'Madalya' },
            { id: 'art', emoji: '🎨', name: 'Sanat' },
            { id: 'camera', emoji: '📷', name: 'Fotoğraf' },
            { id: 'travel', emoji: '✈️', name: 'Seyahat' },
            { id: 'beach', emoji: '🏖️', name: 'Plaj' },
            { id: 'gaming', emoji: '🕹️', name: 'Arcade' },
            { id: 'microphone', emoji: '🎤', name: 'Karaoke' },
            { id: 'headphones', emoji: '🎧', name: 'Kulaklık' },
            { id: 'camping', emoji: '🏕️', name: 'Kamp' },
            { id: 'bike', emoji: '🚴', name: 'Bisiklet' }
        ]
    }
};

const emojiAssetHelpers = window.TaxChatEmojiAssets || {};

function escapeStickerHtml(value) {
    if (typeof emojiAssetHelpers.escapeHtml === 'function') {
        return emojiAssetHelpers.escapeHtml(value);
    }

    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function renderStickerEmojiAsset(emoji, imageClassName = 'sticker-emoji-asset') {
    if (typeof emojiAssetHelpers.renderUnicodeEmojiAsset === 'function') {
        return emojiAssetHelpers.renderUnicodeEmojiAsset(emoji, imageClassName);
    }

    return `<span class="sticker-emoji">${escapeStickerHtml(emoji)}</span>`;
}

class StickerPicker {
    constructor(containerId, onSelect, options = {}) {
        this.container = document.getElementById(containerId);
        this.onSelect = onSelect;
        this.currentPack = 'emotions';
        this.customPacks = this.normalizeCustomPacks(options.customPacks || []);
        
        if (this.container) {
            this.render();
            this.setupEventListeners();
        }
    }

    normalizeCustomPacks(packs) {
        return (Array.isArray(packs) ? packs : [])
            .map((pack, packIndex) => {
                const stickers = (Array.isArray(pack.stickers) ? pack.stickers : [])
                    .map((sticker, stickerIndex) => {
                        const imageUrl = typeof sticker.imageUrl === 'string' ? sticker.imageUrl.trim() : '';
                        const emoji = typeof sticker.emoji === 'string' ? sticker.emoji.trim() : '';
                        if (!imageUrl && !emoji) {
                            return null;
                        }

                        return {
                            id: String(sticker.id || `custom_sticker_${packIndex + 1}_${stickerIndex + 1}`),
                            emoji,
                            imageUrl,
                            name: String(sticker.name || `Sticker ${stickerIndex + 1}`).trim()
                        };
                    })
                    .filter(Boolean);

                if (!stickers.length) return null;

                return {
                    id: String(pack.id || `custom_pack_${packIndex + 1}`),
                    name: String(pack.name || `Paket ${packIndex + 1}`).trim(),
                    icon: String(pack.icon || '✨').trim() || '✨',
                    stickers
                };
            })
            .filter(Boolean);
    }

    setCustomPacks(packs) {
        this.customPacks = this.normalizeCustomPacks(packs);
        if (this.container) {
            this.render();
        }
    }

    getPacks() {
        const basePacks = { ...STICKER_PACKS };
        this.customPacks.forEach((pack) => {
            basePacks[pack.id] = {
                name: pack.name,
                icon: pack.icon,
                stickers: pack.stickers
            };
        });
        return basePacks;
    }

    render() {
        const packs = this.getPacks();
        if (!packs[this.currentPack]) {
            this.currentPack = Object.keys(packs)[0] || 'emotions';
        }

        this.container.innerHTML = `
            <div class="picker-container sticker-picker-container">
                <div class="picker-header">
                    <div class="sticker-picker-heading"><strong>Sticker seç</strong><span>${escapeStickerHtml(packs[this.currentPack]?.name || 'Stickerlar')}</span></div>
                </div>
                <div class="picker-categories sticker-pack-strip">
                    ${Object.entries(packs).map(([key, pack]) => `
                        <button class="picker-category-btn${key === this.currentPack ? ' active' : ''}"
                                data-pack="${escapeStickerHtml(key)}" title="${escapeStickerHtml(pack.name)}" aria-label="${escapeStickerHtml(pack.name)}">
                            ${renderStickerEmojiAsset(pack.icon, 'picker-category-image')}
                        </button>
                    `).join('')}
                </div>
                <div class="picker-content sticker-content" id="sticker-list">
                    ${this.renderStickerList()}
                </div>
            </div>
        `;
    }

    renderStickerList() {
        const pack = this.getPacks()[this.currentPack];
        if (!pack) return '';

        return `
            <div class="sticker-grid">
                ${pack.stickers.map(sticker => `
                    <button class="sticker-btn" 
                            data-sticker-id="${escapeStickerHtml(sticker.id)}" 
                            data-sticker-emoji="${escapeStickerHtml(sticker.emoji || '')}"
                            data-sticker-image-url="${escapeStickerHtml(sticker.imageUrl || '')}"
                            data-sticker-name="${escapeStickerHtml(sticker.name)}"
                            title="${escapeStickerHtml(sticker.name)}"
                            aria-label="${escapeStickerHtml(sticker.name)}">
                        ${sticker.imageUrl
                            ? `<img src="${escapeStickerHtml(sticker.imageUrl)}" alt="${escapeStickerHtml(sticker.name)}" class="sticker-image">`
                            : renderStickerEmojiAsset(sticker.emoji)}
                    </button>
                `).join('')}
            </div>
        `;
    }

    setupEventListeners() {
        this.container.addEventListener('click', (e) => {
            // Pack selection
            const packBtn = e.target.closest('.picker-category-btn');
            if (packBtn) {
                this.currentPack = packBtn.dataset.pack;
                this.updateView();
                return;
            }

            // Sticker selection
            const stickerBtn = e.target.closest('.sticker-btn');
            if (stickerBtn) {
                const emoji = stickerBtn.dataset.stickerEmoji;
                const imageUrl = stickerBtn.dataset.stickerImageUrl;
                const id = stickerBtn.dataset.stickerId;
                const name = stickerBtn.dataset.stickerName;
                
                if (this.onSelect && (emoji || imageUrl)) {
                    this.onSelect({ id, emoji, imageUrl, name, type: 'sticker' });
                    this.hide();
                }
            }
        });
    }

    updateView() {
        const packs = this.getPacks();
        // Update title
        const title = this.container.querySelector('.picker-title');
        if (title) {
            title.textContent = packs[this.currentPack]?.name || 'Stickerlar';
        }

        // Update category buttons
        this.container.querySelectorAll('.picker-category-btn').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.pack === this.currentPack);
        });

        // Update sticker list
        const stickerList = document.getElementById('sticker-list');
        if (stickerList) {
            stickerList.innerHTML = this.renderStickerList();
        }
    }

    show() { this.container?.classList.remove('hidden'); }
    hide() { this.container?.classList.add('hidden'); }
    toggle() { this.container?.classList.toggle('hidden'); }
}

window.StickerPicker = StickerPicker;
