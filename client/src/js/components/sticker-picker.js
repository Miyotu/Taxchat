// Sticker Picker - themed pack rail, search across packs, recent stickers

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

const RECENT_STICKERS_KEY = 'recentStickers';
const MAX_RECENT_STICKERS = 16;

class StickerPicker {
    constructor(containerId, onSelect, options = {}) {
        this.container = document.getElementById(containerId);
        this.onSelect = onSelect;
        this.currentPack = 'emotions';
        this.searchQuery = '';
        this.customPacks = this.normalizeCustomPacks(options.customPacks || []);
        this.recentStickers = this.loadRecent();

        if (this.container) {
            this.render();
            this.setupEventListeners();
        }
    }

    loadRecent() {
        try {
            const stored = JSON.parse(localStorage.getItem(RECENT_STICKERS_KEY) || '[]');
            return Array.isArray(stored) ? stored.filter((item) => item && (item.emoji || item.imageUrl)) : [];
        } catch {
            return [];
        }
    }

    saveRecent(sticker) {
        const key = sticker.imageUrl || sticker.emoji;
        this.recentStickers = [sticker, ...this.recentStickers.filter((item) => (item.imageUrl || item.emoji) !== key)]
            .slice(0, MAX_RECENT_STICKERS);
        try {
            localStorage.setItem(RECENT_STICKERS_KEY, JSON.stringify(this.recentStickers));
        } catch {
            // Storage unavailable: keep recents in memory only.
        }
    }

    normalizeCustomPacks(packs) {
        return (Array.isArray(packs) ? packs : [])
            .map((pack, packIndex) => {
                const stickers = (Array.isArray(pack.stickers) ? pack.stickers : [])
                    .map((sticker, stickerIndex) => {
                        const imageUrl = typeof sticker.imageUrl === 'string' ? sticker.imageUrl.trim() : '';
                        const emoji = typeof sticker.emoji === 'string' ? sticker.emoji.trim() : '';
                        if (!imageUrl && !emoji) return null;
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
        if (this.container) this.render();
    }

    getPacks() {
        const packs = {};
        if (this.recentStickers.length) {
            packs.recent = { name: 'Son Kullanılan', icon: '🕐', stickers: this.recentStickers };
        }
        this.customPacks.forEach((pack) => {
            packs[`custom:${pack.id}`] = { name: pack.name, icon: pack.icon, stickers: pack.stickers };
        });
        return { ...packs, ...STICKER_PACKS };
    }

    renderSticker(sticker) {
        const name = escapeStickerHtml(sticker.name || 'Sticker');
        return `
            <button class="xp-sticker" type="button"
                    data-sticker-id="${escapeStickerHtml(sticker.id || '')}"
                    data-sticker-emoji="${escapeStickerHtml(sticker.emoji || '')}"
                    data-sticker-image-url="${escapeStickerHtml(sticker.imageUrl || '')}"
                    data-sticker-name="${name}"
                    title="${name}" aria-label="${name}">
                ${sticker.imageUrl
                    ? `<img src="${escapeStickerHtml(sticker.imageUrl)}" alt="" class="sticker-image" draggable="false" loading="lazy">`
                    : renderStickerEmojiAsset(sticker.emoji)}
                <span class="xp-sticker-name">${name}</span>
            </button>
        `;
    }

    renderBody() {
        const packs = this.getPacks();
        if (this.searchQuery) {
            const seen = new Set();
            const matches = [];
            Object.entries(packs).forEach(([key, pack]) => {
                if (key === 'recent') return;
                pack.stickers.forEach((sticker) => {
                    const id = sticker.imageUrl || sticker.emoji;
                    const haystack = `${sticker.name} ${sticker.id} ${pack.name}`.toLocaleLowerCase('tr');
                    if (seen.has(id) || !haystack.includes(this.searchQuery)) return;
                    seen.add(id);
                    matches.push(sticker);
                });
            });
            if (!matches.length) {
                return `<div class="xp-empty"><span>🔍</span><strong>Sticker bulunamadı</strong><p>Başka bir kelime dene.</p></div>`;
            }
            return `<section class="xp-section"><h4 class="xp-section-title">Arama sonuçları</h4><div class="xp-sticker-grid">${matches.map((s) => this.renderSticker(s)).join('')}</div></section>`;
        }
        const pack = packs[this.currentPack];
        if (!pack) return '';
        return `
            <section class="xp-section">
                <h4 class="xp-section-title">${escapeStickerHtml(pack.name)} <span>${pack.stickers.length}</span></h4>
                <div class="xp-sticker-grid">${pack.stickers.map((s) => this.renderSticker(s)).join('')}</div>
            </section>
        `;
    }

    render() {
        const packs = this.getPacks();
        if (!packs[this.currentPack]) this.currentPack = Object.keys(packs).find((key) => key !== 'recent') || 'emotions';
        const query = this.container.querySelector('#sticker-search-input')?.value || '';
        this.container.innerHTML = `
            <div class="xp xp-sticker-picker">
                <div class="xp-search">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
                    <input type="search" placeholder="Sticker ara" id="sticker-search-input" autocomplete="off" spellcheck="false" value="${escapeStickerHtml(query)}">
                    <button class="xp-search-clear" type="button" aria-label="Aramayı temizle" ${query ? '' : 'hidden'}>&times;</button>
                </div>
                <div class="xp-layout">
                    <nav class="xp-rail" aria-label="Sticker paketleri">
                        ${Object.entries(packs).map(([key, pack]) => `
                            <button class="xp-rail-btn${key === this.currentPack && !this.searchQuery ? ' active' : ''}" type="button"
                                    data-pack="${escapeStickerHtml(key)}" title="${escapeStickerHtml(pack.name)}" aria-label="${escapeStickerHtml(pack.name)}">
                                ${renderStickerEmojiAsset(pack.icon, 'xp-rail-image')}
                            </button>
                        `).join('')}
                    </nav>
                    <div class="xp-body" id="sticker-list">${this.renderBody()}</div>
                </div>
            </div>
        `;
    }

    updateView() {
        this.container.querySelectorAll('.xp-rail-btn').forEach((btn) => {
            btn.classList.toggle('active', !this.searchQuery && btn.dataset.pack === this.currentPack);
        });
        const list = this.container.querySelector('#sticker-list');
        if (list) {
            list.innerHTML = this.renderBody();
            list.scrollTop = 0;
        }
    }

    setupEventListeners() {
        this.container.addEventListener('input', (event) => {
            if (!event.target.matches('#sticker-search-input')) return;
            this.searchQuery = event.target.value.trim().toLocaleLowerCase('tr');
            const clear = this.container.querySelector('.xp-search-clear');
            if (clear) clear.hidden = !this.searchQuery;
            this.updateView();
        });

        this.container.addEventListener('click', (event) => {
            if (event.target.closest('.xp-search-clear')) {
                const input = this.container.querySelector('#sticker-search-input');
                input.value = '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.focus();
                return;
            }

            const packBtn = event.target.closest('.xp-rail-btn');
            if (packBtn) {
                this.currentPack = packBtn.dataset.pack;
                if (this.searchQuery) {
                    this.searchQuery = '';
                    const input = this.container.querySelector('#sticker-search-input');
                    if (input) input.value = '';
                    const clear = this.container.querySelector('.xp-search-clear');
                    if (clear) clear.hidden = true;
                }
                this.updateView();
                return;
            }

            const stickerBtn = event.target.closest('.xp-sticker');
            if (!stickerBtn) return;
            const sticker = {
                id: stickerBtn.dataset.stickerId,
                emoji: stickerBtn.dataset.stickerEmoji,
                imageUrl: stickerBtn.dataset.stickerImageUrl,
                name: stickerBtn.dataset.stickerName,
                type: 'sticker'
            };
            if (!sticker.emoji && !sticker.imageUrl) return;
            const hadRecent = this.recentStickers.length > 0;
            this.saveRecent({ id: sticker.id, emoji: sticker.emoji, imageUrl: sticker.imageUrl, name: sticker.name });
            this.onSelect?.(sticker);
            if (!hadRecent) this.render();
        });
    }

    focusSearch() {
        this.container?.querySelector('#sticker-search-input')?.focus();
    }

    show() { this.container?.classList.remove('hidden'); }
    hide() { this.container?.classList.add('hidden'); }
    toggle() { this.container?.classList.toggle('hidden'); }
}

window.StickerPicker = StickerPicker;
