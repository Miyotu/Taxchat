// Emoji Picker - Discord-like design

const EMOJI_CATEGORIES = {
    recent: { name: 'Son Kullanılan', icon: '🕐', emojis: [] },
    smileys: {
        name: 'Yüzler',
        icon: '😀',
        emojis: ['😀', '😃', '😄', '😁', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋', '😛', '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶', '😶‍🌫️', '😏', '😒', '🙄', '😬', '🤥', '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵', '🥶', '🥴', '😵', '😵‍💫', '🤯', '🤠', '🥳', '🥸', '😎', '🤓', '🧐', '😕', '😟', '🙁', '☹️', '😮', '😯', '😲', '😳', '🥺', '🥹', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓', '😩', '😫', '🥱', '😤', '😡', '😠', '🤬', '😈', '👿', '💀', '☠️', '💩', '🤡', '👹', '👺', '👻', '👽', '👾', '🤖', '🫠', '🤩', '🥲', '😮‍💨', '🫥', '🫣', '🫢']
    },
    gestures: {
        name: 'El Hareketleri',
        icon: '👋',
        emojis: ['👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🤝', '🙏', '✍️', '💅', '🤳', '💪', '🦾', '🦿', '🦵', '🦶', '👂', '🦻', '👃', '🧠', '🫀', '🫁', '🦷', '🦴', '👀', '👁️', '👅', '👄', '🫶', '🫰', '🤌🏻', '🫡']
    },
    animals: {
        name: 'Hayvanlar',
        icon: '🐶',
        emojis: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐽', '🐸', '🐵', '🙈', '🙉', '🙊', '🐒', '🐔', '🐧', '🐦', '🐤', '🐣', '🐥', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪱', '🐛', '🦋', '🐌', '🐞', '🐜', '🪰', '🪲', '🪳', '🦟', '🦗', '🕷️', '🕸️', '🦂', '🐢', '🐍', '🦎', '🦖', '🦕', '🐙', '🦑', '🦐', '🦞', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🦓', '🦒', '🐘', '🦏', '🦛', '🦣', '🐪', '🐫', '🦬', '🦙', '🦌', '🦃', '🦚', '🦜']
    },
    food: {
        name: 'Yiyecek',
        icon: '🍔',
        emojis: ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🫑', '🌽', '🥕', '🫒', '🧄', '🧅', '🥔', '🍠', '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈', '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🦴', '🌭', '🍔', '🍟', '🍕', '🫓', '🥪', '🥙', '🧆', '🌮', '🌯', '🫔', '🥗', '🥘', '🫕', '🥫', '🍝', '🍜', '🍲', '🍛', '🍣', '🍱', '🥟', '🦪', '🍤', '🍙', '🍚', '🍘', '🍥', '🥠', '🥮', '🍢', '🍡', '🍧', '🍨', '🍦', '🥧', '🧁', '🍰', '🎂', '🍮', '🍭', '🍬', '🍫', '🍿', '🍩', '🍪', '🌰', '🥜', '🍯', '🥤', '🧋', '🧃', '🥛', '🍵', '☕', '🍺', '🍻', '🍷', '🥂', '🍾']
    },
    symbols: {
        name: 'Semboller',
        icon: '❤️',
        emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '✅', '❌', '⭕', '🛑', '⛔', '📛', '🚫', '💯', '💢', '❗', '❕', '❓', '❔', '‼️', '⁉️', '🔅', '🔆', '⚠️', '🚸', '🔱', '⚜️', '🔰', '♻️', '💠', '🌀', '💤', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '🔺', '🔻', '🔸', '🔹', '🔶', '🔷', '💬', '💭', '🗯️', '♠️', '♣️', '♥️', '♦️', '🃏', '🎴', '🎵', '🎶', '➕', '➖', '➗', '✖️', '♾️', '💲', '💱', '⚡', '🎯', '🧭', '🔔', '🔕', '🧿', '🪬', '✨', '🌟']
    },
    flags: {
        name: 'Bayraklar',
        icon: '🏳️',
        emojis: ['🏳️', '🏴', '🏴‍☠️', '🏁', '🚩', '🎌', '🏳️‍🌈', '🏳️‍⚧️', '🇹🇷', '🇺🇸', '🇬🇧', '🇩🇪', '🇫🇷', '🇮🇹', '🇪🇸', '🇵🇹', '🇳🇱', '🇧🇪', '🇨🇭', '🇦🇹', '🇵🇱', '🇨🇿', '🇸🇰', '🇭🇺', '🇷🇴', '🇧🇬', '🇬🇷', '🇷🇺', '🇺🇦', '🇯🇵', '🇨🇳', '🇰🇷', '🇮🇳', '🇧🇷', '🇦🇷', '🇲🇽', '🇨🇦', '🇦🇺', '🇳🇿', '🇦🇪', '🇸🇦', '🇶🇦', '🇪🇬', '🇮🇱', '🇮🇷', '🇮🇶', '🇸🇪', '🇳🇴', '🇩🇰', '🇫🇮']
    }
};

const RECENT_EMOJIS_KEY = 'recentEmojis';
const MAX_RECENT_EMOJIS = 32;
const TWEMOJI_ASSET_BASE = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getEmojiCodepoints(emoji) {
    return Array.from(String(emoji || ''), (symbol) => symbol.codePointAt(0).toString(16));
}

function getEmojiAssetCode(emoji, preserveVariationSelectors = true) {
    const codepoints = getEmojiCodepoints(emoji);
    if (!codepoints.length) return '';

    if (preserveVariationSelectors) {
        return codepoints.join('-');
    }

    return codepoints
        .filter((point, index, points) => {
            if (point !== 'fe0f') return true;
            return points[index - 1] === '200d' || points[index + 1] === '200d';
        })
        .join('-');
}

function getEmojiAssetUrl(emoji, preserveVariationSelectors = true) {
    const assetCode = getEmojiAssetCode(emoji, preserveVariationSelectors);
    return assetCode ? `${TWEMOJI_ASSET_BASE}/${assetCode}.svg` : '';
}

function renderUnicodeEmojiAsset(emoji, imageClassName) {
    const safeEmoji = escapeHtml(emoji);
    const primaryAssetUrl = getEmojiAssetUrl(emoji, true);
    const fallbackAssetUrl = getEmojiAssetUrl(emoji, false);
    const hasAssetFallback = Boolean(fallbackAssetUrl && fallbackAssetUrl !== primaryAssetUrl);

    if (!primaryAssetUrl) {
        return `<span class="emoji-fallback-text" aria-hidden="true">${safeEmoji}</span>`;
    }

    return `
        <img
            src="${primaryAssetUrl}"
            alt=""
            class="${imageClassName}"
            draggable="false"
            loading="lazy"
            aria-hidden="true"
            ${hasAssetFallback ? `data-fallback-src="${fallbackAssetUrl}"` : ''}
            onerror="const fallbackSrc=this.dataset.fallbackSrc; if (fallbackSrc && this.src !== fallbackSrc) { this.src=fallbackSrc; delete this.dataset.fallbackSrc; return; } this.hidden=true; if (this.nextElementSibling) this.nextElementSibling.hidden=false;"
        >
        <span class="emoji-fallback-text" hidden aria-hidden="true">${safeEmoji}</span>
    `;
}

window.TaxChatEmojiAssets = {
    escapeHtml,
    renderUnicodeEmojiAsset
};

class EmojiPicker {
    constructor(containerId, onSelect, options = {}) {
        this.container = document.getElementById(containerId);
        this.onSelect = onSelect;
        this.currentCategory = 'smileys';
        this.searchQuery = '';
        this.recentEmojis = this.loadRecentEmojis();
        this.customEmojis = this.normalizeCustomEmojis(options.customEmojis || []);
        
        if (this.container) {
            this.render();
            this.setupEventListeners();
        }
    }

    loadRecentEmojis() {
        try {
            const stored = localStorage.getItem(RECENT_EMOJIS_KEY);
            return stored ? JSON.parse(stored) : [];
        } catch {
            return [];
        }
    }

    saveRecentEmoji(emoji) {
        const recent = this.recentEmojis.filter(e => e !== emoji);
        recent.unshift(emoji);
        this.recentEmojis = recent.slice(0, MAX_RECENT_EMOJIS);
        localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(this.recentEmojis));
    }

    normalizeCustomEmojis(emojis) {
        return (Array.isArray(emojis) ? emojis : [])
            .map((item, index) => {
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
                    unicode: unicode || '',
                    imageUrl: imageUrl || '',
                    category: String(item.category || 'custom').trim() || 'custom'
                };
            })
            .filter(Boolean);
    }

    setCustomEmojis(emojis) {
        this.customEmojis = this.normalizeCustomEmojis(emojis);
        if (this.container) {
            this.render();
        }
    }

    getCategories() {
        if (!this.customEmojis.length) {
            return EMOJI_CATEGORIES;
        }

        return {
            recent: EMOJI_CATEGORIES.recent,
            custom: {
                name: 'Özel',
                icon: '✨',
                custom: true,
                emojis: this.customEmojis
            },
            ...Object.fromEntries(
                Object.entries(EMOJI_CATEGORIES).filter(([key]) => key !== 'recent')
            )
        };
    }

    renderEmojiButton(entry) {
        if (typeof entry === 'string') {
            const safeEmoji = escapeHtml(entry);
            return `
                <button class="emoji-btn" data-emoji="${safeEmoji}" title="${safeEmoji}" aria-label="${safeEmoji}">
                    ${renderUnicodeEmojiAsset(entry, 'emoji-asset-image')}
                </button>
            `;
        }

        if (!entry) return '';

        if (entry.imageUrl) {
            const safeShortcode = escapeHtml(entry.shortcode);
            const safeName = escapeHtml(entry.name);
            return `
                <button class="emoji-btn custom-emoji-btn" data-shortcode="${safeShortcode}" data-emoji-label="${safeName}" title=":${safeShortcode}:" aria-label="${safeName}">
                    <img src="${escapeHtml(entry.imageUrl)}" alt="${safeName}" class="custom-emoji-image">
                </button>
            `;
        }

        const safeShortcode = escapeHtml(entry.shortcode);
        const safeName = escapeHtml(entry.name);
        return `
            <button class="emoji-btn" data-shortcode="${safeShortcode}" data-emoji-label="${safeName}" title=":${safeShortcode}:" aria-label="${safeName}">
                ${renderUnicodeEmojiAsset(entry.unicode, 'emoji-asset-image')}
            </button>
        `;
    }

    getSearchEntries() {
        const entries = [];
        Object.entries(this.getCategories()).forEach(([key, category]) => {
            const source = key === 'recent' ? this.recentEmojis : category.emojis;
            if (!Array.isArray(source)) return;

            source.forEach((entry) => {
                if (typeof entry === 'string') {
                    entries.push(entry);
                    return;
                }
                const queryTarget = `${entry.name} ${entry.shortcode} ${entry.category}`.toLowerCase();
                if (queryTarget.includes(this.searchQuery)) {
                    entries.push(entry);
                }
            });
        });

        return entries;
    }

    render() {
        const categories = this.getCategories();
        const emojiCount = Object.entries(categories).reduce((total, [key, category]) => {
            const entries = key === 'recent' ? this.recentEmojis : category.emojis;
            return total + (Array.isArray(entries) ? entries.length : 0);
        }, 0);
        this.container.innerHTML = `
            <div class="picker-container emoji-picker-container">
                <header class="emoji-picker-head">
                    <div class="emoji-picker-heading">
                        <span class="emoji-picker-mark" aria-hidden="true">☺</span>
                        <div>
                            <strong>Emoji seç</strong>
                            <span>${emojiCount} ifade</span>
                        </div>
                    </div>
                    <label class="picker-search" for="emoji-search-input">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                            <circle cx="11" cy="11" r="7"></circle>
                            <path d="m20 20-3.5-3.5"></path>
                        </svg>
                        <input type="text" placeholder="Emoji ara" id="emoji-search-input" autocomplete="off">
                    </label>
                </header>
                <div class="emoji-picker-workspace">
                    <nav class="picker-categories" aria-label="Emoji kategorileri">
                        ${Object.entries(categories).map(([key, cat]) => `
                            <button class="picker-category-btn${key === this.currentCategory ? ' active' : ''}"
                                    data-category="${key}" title="${escapeHtml(cat.name)}" aria-label="${escapeHtml(cat.name)}">
                                ${renderUnicodeEmojiAsset(cat.icon, 'picker-category-image')}
                            </button>
                        `).join('')}
                    </nav>
                    <div class="picker-content" id="emoji-content">
                        ${this.renderAllCategories()}
                    </div>
                </div>
                <footer class="emoji-picker-foot">
                    <span class="emoji-picker-preview" id="emoji-picker-preview">🙂</span>
                    <span class="emoji-picker-preview-label" id="emoji-picker-preview-label">Bir emoji seç</span>
                    <span class="emoji-picker-foot-status">Tıklayarak ekle</span>
                </footer>
            </div>
        `;
    }

    renderAllCategories() {
        if (this.searchQuery) {
            const allEmojis = this.getSearchEntries();
            return `
                <div class="emoji-category">
                    <div class="emoji-grid">
                        ${allEmojis.map((emoji) => this.renderEmojiButton(emoji)).join('')}
                    </div>
                </div>
            `;
        }

        return Object.entries(this.getCategories()).map(([key, cat]) => {
            const emojis = key === 'recent' ? this.recentEmojis : cat.emojis;
            if (!emojis || emojis.length === 0) return '';
            
            return `
                <div class="emoji-category" data-category="${key}">
                    <div class="emoji-category-title">${cat.name}</div>
                    <div class="emoji-grid">
                        ${emojis.map((emoji) => this.renderEmojiButton(emoji)).join('')}
                    </div>
                </div>
            `;
        }).join('');
    }

    setupEventListeners() {
        // Search - use event delegation to ensure it works
        this.container.addEventListener('input', (e) => {
            if (e.target.matches('#emoji-search-input')) {
                this.searchQuery = e.target.value.toLowerCase();
                this.updateContent();
            }
        });

        // Category buttons & emoji selection
        this.container.addEventListener('click', (e) => {
            const categoryBtn = e.target.closest('.picker-category-btn');
            if (categoryBtn) {
                const category = categoryBtn.dataset.category;
                this.currentCategory = category;
                
                this.container.querySelectorAll('.picker-category-btn').forEach(btn => {
                    btn.classList.toggle('active', btn.dataset.category === category);
                });

                const categorySection = this.container.querySelector(`.emoji-category[data-category="${category}"]`);
                if (categorySection) {
                    categorySection.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }

            const emojiBtn = e.target.closest('.emoji-btn');
            if (emojiBtn) {
                const emoji = emojiBtn.dataset.emoji;
                const shortcode = emojiBtn.dataset.shortcode;
                if (emoji) {
                    this.saveRecentEmoji(emoji);
                    if (this.onSelect) this.onSelect(emoji);
                } else if (shortcode) {
                    const customEmoji = this.customEmojis.find((item) => item.shortcode === shortcode);
                    if (customEmoji && this.onSelect) {
                        this.onSelect({
                            type: 'custom',
                            shortcode: customEmoji.shortcode,
                            unicode: customEmoji.unicode,
                            imageUrl: customEmoji.imageUrl
                        });
                    }
                }
            }
        });

        const updatePreview = (target) => {
            const emojiBtn = target.closest?.('.emoji-btn');
            if (!emojiBtn) return;
            const preview = this.container.querySelector('#emoji-picker-preview');
            const label = this.container.querySelector('#emoji-picker-preview-label');
            if (!preview || !label) return;
            const image = emojiBtn.querySelector('img')?.cloneNode(true);
            preview.replaceChildren(image || document.createTextNode(emojiBtn.dataset.emoji || '🙂'));
            label.textContent = emojiBtn.dataset.shortcode
                ? `:${emojiBtn.dataset.shortcode}: · ${emojiBtn.dataset.emojiLabel || 'Özel emoji'}`
                : emojiBtn.getAttribute('aria-label') || 'Emoji';
        };
        this.container.addEventListener('mouseover', (e) => updatePreview(e.target));
        this.container.addEventListener('focusin', (e) => updatePreview(e.target));
    }

    updateContent() {
        const content = this.container.querySelector('#emoji-content');
        if (content) {
            content.innerHTML = this.renderAllCategories();
        }
    }

    show() { this.container?.classList.remove('hidden'); }
    hide() { this.container?.classList.add('hidden'); }
    toggle() { this.container?.classList.toggle('hidden'); }
}

window.EmojiPicker = EmojiPicker;
