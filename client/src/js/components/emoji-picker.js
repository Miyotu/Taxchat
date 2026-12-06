// Emoji Picker - themed, searchable, category rail + preview footer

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
    activities: {
        name: 'Aktiviteler',
        icon: '⚽',
        emojis: ['⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🎱', '🏓', '🏸', '🥊', '🥋', '⛳', '⛸️', '🎣', '🎽', '🎿', '🛷', '🥌', '🎯', '🎮', '🕹️', '🎲', '🧩', '♟️', '🎭', '🎨', '🎬', '🎤', '🎧', '🎼', '🎹', '🥁', '🎷', '🎺', '🎸', '🪕', '🎻', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖️', '🎫', '🎟️', '🎉', '🎊', '🎈', '🎁', '🎂', '🪅']
    },
    objects: {
        name: 'Nesneler',
        icon: '💡',
        emojis: ['💡', '🔦', '🕯️', '📱', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '💾', '💿', '📷', '📸', '📹', '🎥', '📺', '📻', '⏰', '⌛', '⏳', '📡', '🔋', '🔌', '💰', '💵', '💳', '💎', '⚖️', '🔧', '🔨', '🛠️', '⚙️', '🔩', '🧲', '🔫', '💣', '🔪', '🛡️', '🔮', '📿', '💈', '🔭', '🔬', '💊', '💉', '🧬', '🧪', '🌡️', '🧹', '🧺', '🧻', '🚽', '🛁', '🔑', '🗝️', '🚪', '🛋️', '🛏️', '🧸', '🖼️', '🛍️', '🛒', '✉️', '📦', '📝', '📚', '📖', '🔖', '📎', '✂️', '📌', '📍', '🔒', '🔓', '🚗', '🚕', '🚌', '🚑', '🚒', '🚓', '🏎️', '🏍️', '🚲', '🛴', '🚀', '✈️', '🚁', '⛵', '🚢', '🏠', '🏢', '🏰', '🗽', '🗼', '🌍', '🌋', '🏖️', '🏕️', '🌅', '🌃', '🌈', '☀️', '🌙', '⭐', '☁️', '⛈️', '❄️', '☃️', '🔥', '💧', '🌊']
    },
    flags: {
        name: 'Bayraklar',
        icon: '🏳️',
        emojis: ['🏳️', '🏴', '🏴‍☠️', '🏁', '🚩', '🎌', '🏳️‍🌈', '🏳️‍⚧️', '🇹🇷', '🇺🇸', '🇬🇧', '🇩🇪', '🇫🇷', '🇮🇹', '🇪🇸', '🇵🇹', '🇳🇱', '🇧🇪', '🇨🇭', '🇦🇹', '🇵🇱', '🇨🇿', '🇸🇰', '🇭🇺', '🇷🇴', '🇧🇬', '🇬🇷', '🇷🇺', '🇺🇦', '🇯🇵', '🇨🇳', '🇰🇷', '🇮🇳', '🇧🇷', '🇦🇷', '🇲🇽', '🇨🇦', '🇦🇺', '🇳🇿', '🇦🇪', '🇸🇦', '🇶🇦', '🇪🇬', '🇮🇱', '🇮🇷', '🇮🇶', '🇸🇪', '🇳🇴', '🇩🇰', '🇫🇮']
    }
};

const RECENT_EMOJIS_KEY = 'recentEmojis';
const MAX_RECENT_EMOJIS = 36;
const TWEMOJI_ASSET_BASE = 'https://cdn.jsdelivr.net/gh/jdecked/twemoji@15.1.0/assets/svg';

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getEmojiAssetCode(emoji) {
    const raw = String(emoji || '');
    if (!raw) return '';
    const normalized = raw.includes('\u200d') ? raw : raw.replace(/\uFE0F/g, '');
    return Array.from(normalized, (symbol) => symbol.codePointAt(0).toString(16)).join('-');
}

function getEmojiAssetUrl(emoji) {
    const assetCode = getEmojiAssetCode(emoji);
    return assetCode ? `${TWEMOJI_ASSET_BASE}/${assetCode}.svg` : '';
}

function renderUnicodeEmojiAsset(emoji, imageClassName) {
    const safeEmoji = escapeHtml(emoji);
    const assetUrl = getEmojiAssetUrl(emoji);

    if (!assetUrl) {
        return `<span class="emoji-fallback-text" aria-hidden="true">${safeEmoji}</span>`;
    }

    return `
        <img
            src="${assetUrl}"
            alt=""
            class="${imageClassName}"
            draggable="false"
            loading="lazy"
            aria-hidden="true"
            onerror="this.hidden=true; if (this.nextElementSibling) this.nextElementSibling.hidden=false;"
        >
        <span class="emoji-fallback-text" hidden aria-hidden="true">${safeEmoji}</span>
    `;
}

window.TaxChatEmojiAssets = {
    escapeHtml,
    renderUnicodeEmojiAsset
};


// Search keywords (Turkish + English) for common emoji. Emoji without an entry are
// still found by their category name.
const EMOJI_KEYWORDS = {
    '😀': 'gülen mutlu smile grin happy', '😃': 'gülen mutlu smile happy', '😄': 'gülen mutlu smile laugh',
    '😁': 'sırıtan gülen grin', '😅': 'terleyen gülen sweat', '😂': 'gülmek ağlamak kahkaha lol joy laugh',
    '🤣': 'kahkaha yerlere yatmak rofl lol', '😊': 'utangaç mutlu blush smile', '😇': 'melek masum angel halo',
    '🙂': 'gülümseme smile', '🙃': 'ters upside', '😉': 'göz kırpma wink', '😌': 'rahat relieved',
    '😍': 'aşık kalp göz love heart eyes', '🥰': 'sevgi aşk love hearts', '😘': 'öpücük kiss', '😋': 'lezzetli yum',
    '😛': 'dil tongue', '😜': 'göz kırpma dil crazy', '🤪': 'çılgın zany crazy', '🤑': 'para money',
    '🤗': 'sarılmak hug', '🤭': 'kıkırdama giggle', '🤫': 'sus sessiz shh quiet', '🤔': 'düşünmek thinking hmm',
    '🤐': 'ağzı kapalı zipper', '🤨': 'şüpheli kaş raised eyebrow', '😐': 'nötr ifadesiz neutral', '😑': 'ifadesiz expressionless',
    '😶': 'sessiz no mouth', '😏': 'sırıtma smirk', '😒': 'memnuniyetsiz unamused', '🙄': 'göz devirme eye roll',
    '😬': 'gergin grimace', '😔': 'üzgün düşünceli pensive sad', '😪': 'uykulu sleepy', '😴': 'uyku uyumak sleep zzz',
    '😷': 'maske hasta mask sick', '🤒': 'ateş hasta sick fever', '🤢': 'mide bulantısı nausea', '🤮': 'kusmak vomit',
    '🥵': 'sıcak hot', '🥶': 'soğuk donmak cold freezing', '🥴': 'sarhoş woozy', '🤯': 'şok beyin patlaması mind blown',
    '🤠': 'kovboy cowboy', '🥳': 'parti kutlama doğum günü party celebrate', '😎': 'havalı gözlük cool sunglasses',
    '🤓': 'inek nerd', '🧐': 'monokl inceleme monocle', '😕': 'kafası karışık confused', '😟': 'endişeli worried',
    '🙁': 'üzgün sad frown', '☹️': 'üzgün sad frown', '😮': 'şaşkın open mouth wow', '😲': 'şaşkın astonished',
    '😳': 'utanmış kızarmış flushed', '🥺': 'yalvaran pleading puppy', '🥹': 'duygulu gözyaşı', '😨': 'korkmuş fearful',
    '😰': 'endişe ter anxious', '😥': 'üzgün rahatlamış sad', '😢': 'ağlamak üzgün cry sad tear', '😭': 'hüngür ağlamak sob cry',
    '😱': 'korku çığlık scream fear', '😖': 'şaşkın confounded', '😞': 'hayal kırıklığı disappointed', '😩': 'yorgun weary',
    '😫': 'bitkin tired', '🥱': 'esneme yawn', '😤': 'öfke burun steam triumph', '😡': 'kızgın sinirli angry rage',
    '😠': 'kızgın angry', '🤬': 'küfür cursing', '😈': 'şeytan devil', '💀': 'kafatası ölü skull dead',
    '💩': 'kaka poop', '🤡': 'palyaço clown', '👻': 'hayalet ghost', '👽': 'uzaylı alien', '🤖': 'robot',
    '🫠': 'eriyen melting', '🤩': 'yıldız göz hayran star struck', '🥲': 'gülen gözyaşı smile tear', '🫡': 'selam asker salute',
    '👋': 'el sallamak merhaba selam wave hello bye', '👌': 'tamam ok', '✌️': 'barış zafer peace victory',
    '🤞': 'şans parmak çapraz luck crossed', '🤟': 'seni seviyorum love you', '🤘': 'rock metal', '🤙': 'ara beni call me',
    '👈': 'sol left point', '👉': 'sağ right point', '👆': 'yukarı up', '👇': 'aşağı down', '☝️': 'işaret up',
    '👍': 'beğen evet onay like yes thumbs up', '👎': 'beğenme hayır dislike no thumbs down', '✊': 'yumruk fist',
    '👊': 'yumruk punch', '👏': 'alkış tebrik clap', '🙌': 'yaşasın hooray raise hands', '🤝': 'tokalaşma anlaşma handshake deal',
    '🙏': 'dua lütfen teşekkür pray please thanks', '💪': 'güç kas strong muscle', '👀': 'gözler bakmak eyes look',
    '🫶': 'kalp eller heart hands', '🧠': 'beyin brain', '✍️': 'yazmak write',
    '❤️': 'kalp aşk sevgi kırmızı heart love red', '🧡': 'turuncu kalp orange heart', '💛': 'sarı kalp yellow heart',
    '💚': 'yeşil kalp green heart', '💙': 'mavi kalp blue heart', '💜': 'mor kalp purple heart', '🖤': 'siyah kalp black heart',
    '🤍': 'beyaz kalp white heart', '💔': 'kırık kalp broken heart', '💕': 'kalpler hearts', '💖': 'parlayan kalp sparkling heart',
    '✅': 'tamam onay tik check done', '❌': 'hayır iptal çarpı no cross', '💯': 'yüz tam puan hundred',
    '❗': 'ünlem exclamation', '❓': 'soru question', '⚠️': 'uyarı dikkat warning', '✨': 'parıltı sparkles',
    '🌟': 'yıldız parlak star', '⭐': 'yıldız star', '⚡': 'şimşek elektrik lightning', '🔥': 'ateş yangın harika fire lit',
    '🎉': 'kutlama parti tebrik party tada', '🎊': 'konfeti confetti', '🎁': 'hediye gift', '🎂': 'pasta doğum günü cake birthday',
    '🎈': 'balon balloon', '🏆': 'kupa ödül trophy win', '🎮': 'oyun game controller', '⚽': 'futbol top soccer football',
    '☕': 'kahve çay coffee', '🍕': 'pizza', '🍔': 'hamburger burger', '🍺': 'bira beer', '🍻': 'şerefe cheers beers',
    '🐶': 'köpek dog', '🐱': 'kedi cat', '🦊': 'tilki fox', '🐻': 'ayı bear', '🐼': 'panda', '🦁': 'aslan lion',
    '🐸': 'kurbağa frog', '🙈': 'maymun görmedim see no evil monkey', '🦄': 'unicorn tek boynuzlu', '🦋': 'kelebek butterfly',
    '💤': 'uyku zzz sleep', '💬': 'konuşma mesaj speech', '💡': 'fikir ampul idea', '📌': 'iğne pin', '🔒': 'kilit lock',
    '🚀': 'roket rocket launch', '🌈': 'gökkuşağı rainbow', '☀️': 'güneş sun', '🌙': 'ay moon', '❄️': 'kar snow',
    '🇹🇷': 'türkiye turkey türk bayrak flag'
};

class EmojiPicker {
    constructor(containerId, onSelect, options = {}) {
        this.container = document.getElementById(containerId);
        this.onSelect = onSelect;
        this.currentCategory = 'recent';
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
            const stored = JSON.parse(localStorage.getItem(RECENT_EMOJIS_KEY) || '[]');
            return Array.isArray(stored) ? stored.filter((item) => typeof item === 'string') : [];
        } catch {
            return [];
        }
    }

    saveRecentEmoji(emoji) {
        this.recentEmojis = [emoji, ...this.recentEmojis.filter((item) => item !== emoji)].slice(0, MAX_RECENT_EMOJIS);
        try {
            localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(this.recentEmojis));
        } catch {
            // Storage full or unavailable: recents just stay in memory.
        }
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
                if (!shortcode || (!unicode && !imageUrl)) return null;
                return {
                    id: String(item.id || shortcode),
                    name: String(item.name || shortcode).trim(),
                    shortcode,
                    unicode,
                    imageUrl,
                    category: String(item.category || 'custom').trim() || 'custom'
                };
            })
            .filter(Boolean);
    }

    setCustomEmojis(emojis) {
        this.customEmojis = this.normalizeCustomEmojis(emojis);
        if (this.container) this.render();
    }

    getCategories() {
        const categories = { recent: { ...EMOJI_CATEGORIES.recent, emojis: this.recentEmojis } };
        if (this.customEmojis.length) {
            categories.custom = { name: 'Özel', icon: '✨', emojis: this.customEmojis };
        }
        Object.entries(EMOJI_CATEGORIES).forEach(([key, category]) => {
            if (key !== 'recent') categories[key] = category;
        });
        return categories;
    }

    renderEmojiButton(entry) {
        if (typeof entry === 'string') {
            const safeEmoji = escapeHtml(entry);
            const label = escapeHtml((EMOJI_KEYWORDS[entry] || '').split(' ')[0] || entry);
            return `<button class="xp-emoji" type="button" data-emoji="${safeEmoji}" data-emoji-label="${label}" aria-label="${label}">${renderUnicodeEmojiAsset(entry, 'emoji-asset-image')}</button>`;
        }
        if (!entry) return '';
        const safeShortcode = escapeHtml(entry.shortcode);
        const safeName = escapeHtml(entry.name);
        const inner = entry.imageUrl
            ? `<img src="${escapeHtml(entry.imageUrl)}" alt="" class="custom-emoji-image" draggable="false" loading="lazy">`
            : renderUnicodeEmojiAsset(entry.unicode, 'emoji-asset-image');
        return `<button class="xp-emoji" type="button" data-shortcode="${safeShortcode}" data-emoji-label="${safeName}" aria-label="${safeName}">${inner}</button>`;
    }

    matchesQuery(entry, categoryName) {
        const query = this.searchQuery;
        if (typeof entry === 'string') {
            const haystack = `${EMOJI_KEYWORDS[entry] || ''} ${categoryName}`.toLocaleLowerCase('tr');
            return haystack.includes(query) || entry === query;
        }
        return `${entry.name} ${entry.shortcode} ${entry.category} ${categoryName}`.toLocaleLowerCase('tr').includes(query);
    }

    getSearchEntries() {
        const seen = new Set();
        const results = [];
        Object.entries(this.getCategories()).forEach(([key, category]) => {
            if (key === 'recent') return;
            (category.emojis || []).forEach((entry) => {
                const id = typeof entry === 'string' ? entry : `:${entry.shortcode}:`;
                if (seen.has(id) || !this.matchesQuery(entry, category.name)) return;
                seen.add(id);
                results.push(entry);
            });
        });
        return results;
    }

    render() {
        const categories = this.getCategories();
        if (!categories[this.currentCategory] || (this.currentCategory === 'recent' && !this.recentEmojis.length)) {
            this.currentCategory = Object.keys(categories).find((key) => key !== 'recent') || 'smileys';
        }
        this.container.innerHTML = `
            <div class="xp xp-emoji-picker">
                <div class="xp-search">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
                    <input type="search" placeholder="Emoji ara (ör. kalp, gülmek)" id="emoji-search-input" autocomplete="off" spellcheck="false">
                    <button class="xp-search-clear" type="button" aria-label="Aramayı temizle" hidden>&times;</button>
                </div>
                <div class="xp-layout">
                    <nav class="xp-rail" aria-label="Emoji kategorileri">
                        ${Object.entries(categories).filter(([, cat]) => (cat.emojis || []).length).map(([key, cat]) => `
                            <button class="xp-rail-btn${key === this.currentCategory ? ' active' : ''}" type="button"
                                    data-category="${key}" title="${escapeHtml(cat.name)}" aria-label="${escapeHtml(cat.name)}">
                                ${renderUnicodeEmojiAsset(cat.icon, 'xp-rail-image')}
                            </button>
                        `).join('')}
                    </nav>
                    <div class="xp-body" id="emoji-content">${this.renderAllCategories()}</div>
                </div>
                <footer class="xp-footer">
                    <span class="xp-preview" id="emoji-picker-preview">${renderUnicodeEmojiAsset('🙂', 'emoji-asset-image')}</span>
                    <span class="xp-preview-label" id="emoji-picker-preview-label">Bir emoji seç</span>
                </footer>
            </div>
        `;
    }

    renderAllCategories() {
        if (this.searchQuery) {
            const results = this.getSearchEntries();
            if (!results.length) {
                return `<div class="xp-empty"><span>🔍</span><strong>Sonuç yok</strong><p>"${escapeHtml(this.searchQuery)}" için emoji bulunamadı.</p></div>`;
            }
            return `
                <section class="xp-section">
                    <h4 class="xp-section-title">Arama sonuçları</h4>
                    <div class="xp-emoji-grid">${results.map((emoji) => this.renderEmojiButton(emoji)).join('')}</div>
                </section>
            `;
        }
        return Object.entries(this.getCategories()).map(([key, cat]) => {
            const emojis = cat.emojis || [];
            if (!emojis.length) return '';
            return `
                <section class="xp-section" data-category="${key}">
                    <h4 class="xp-section-title">${escapeHtml(cat.name)}</h4>
                    <div class="xp-emoji-grid">${emojis.map((emoji) => this.renderEmojiButton(emoji)).join('')}</div>
                </section>
            `;
        }).join('');
    }

    setActiveRail(category) {
        this.currentCategory = category;
        this.container.querySelectorAll('.xp-rail-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.category === category);
        });
    }

    setupEventListeners() {
        this.container.addEventListener('input', (event) => {
            if (!event.target.matches('#emoji-search-input')) return;
            this.searchQuery = event.target.value.trim().toLocaleLowerCase('tr');
            const clear = this.container.querySelector('.xp-search-clear');
            if (clear) clear.hidden = !this.searchQuery;
            this.updateContent();
        });

        this.container.addEventListener('click', (event) => {
            if (event.target.closest('.xp-search-clear')) {
                const input = this.container.querySelector('#emoji-search-input');
                input.value = '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.focus();
                return;
            }

            const railBtn = event.target.closest('.xp-rail-btn');
            if (railBtn) {
                const category = railBtn.dataset.category;
                if (this.searchQuery) {
                    const input = this.container.querySelector('#emoji-search-input');
                    input.value = '';
                    this.searchQuery = '';
                    this.updateContent();
                }
                this.setActiveRail(category);
                const body = this.container.querySelector('#emoji-content');
                const section = this.container.querySelector(`.xp-section[data-category="${category}"]`);
                if (body && section) body.scrollTo({ top: section.offsetTop - body.offsetTop, behavior: 'smooth' });
                return;
            }

            const emojiBtn = event.target.closest('.xp-emoji');
            if (!emojiBtn) return;
            const emoji = emojiBtn.dataset.emoji;
            const shortcode = emojiBtn.dataset.shortcode;
            if (emoji) {
                this.saveRecentEmoji(emoji);
                this.onSelect?.(emoji);
                this.refreshRecent();
            } else if (shortcode) {
                const customEmoji = this.customEmojis.find((item) => item.shortcode === shortcode);
                if (customEmoji) {
                    this.onSelect?.({
                        type: 'custom',
                        shortcode: customEmoji.shortcode,
                        unicode: customEmoji.unicode,
                        imageUrl: customEmoji.imageUrl
                    });
                }
            }
        });

        // Keep the category rail in sync with the section scrolled into view.
        this.container.addEventListener('scroll', (event) => {
            if (!event.target.matches('#emoji-content') || this.searchQuery) return;
            const body = event.target;
            const sections = [...body.querySelectorAll('.xp-section[data-category]')];
            const top = body.scrollTop + 8;
            let current = sections[0]?.dataset.category;
            sections.forEach((section) => {
                if (section.offsetTop - body.offsetTop <= top) current = section.dataset.category;
            });
            if (current && current !== this.currentCategory) this.setActiveRail(current);
        }, true);

        const updatePreview = (target) => {
            const emojiBtn = target.closest?.('.xp-emoji');
            if (!emojiBtn) return;
            const preview = this.container.querySelector('#emoji-picker-preview');
            const label = this.container.querySelector('#emoji-picker-preview-label');
            if (!preview || !label) return;
            const visual = emojiBtn.querySelector('img:not([hidden])')?.cloneNode(true)
                || document.createTextNode(emojiBtn.dataset.emoji || '🙂');
            preview.replaceChildren(visual);
            label.textContent = emojiBtn.dataset.shortcode
                ? `:${emojiBtn.dataset.shortcode}:`
                : `:${emojiBtn.dataset.emojiLabel || 'emoji'}:`;
        };
        this.container.addEventListener('mouseover', (event) => updatePreview(event.target));
        this.container.addEventListener('focusin', (event) => updatePreview(event.target));
    }

    refreshRecent() {
        if (this.searchQuery) return;
        const body = this.container.querySelector('#emoji-content');
        const scrollTop = body?.scrollTop || 0;
        const hadRecent = !!this.container.querySelector('.xp-section[data-category="recent"]');
        if (!hadRecent) {
            // First recent emoji: re-render so the rail gains its "recent" button too.
            const category = this.currentCategory;
            this.currentCategory = category;
            this.render();
            this.setActiveRail(category);
        } else {
            this.updateContent();
        }
        const nextBody = this.container.querySelector('#emoji-content');
        if (!nextBody) return;
        const recentHeight = this.container.querySelector('.xp-section[data-category="recent"]')?.offsetHeight || 0;
        nextBody.scrollTop = hadRecent ? scrollTop : scrollTop + recentHeight;
    }

    updateContent() {
        const content = this.container.querySelector('#emoji-content');
        if (content) content.innerHTML = this.renderAllCategories();
    }

    focusSearch() {
        this.container?.querySelector('#emoji-search-input')?.focus();
    }

    show() { this.container?.classList.remove('hidden'); }
    hide() { this.container?.classList.add('hidden'); }
    toggle() { this.container?.classList.toggle('hidden'); }
}

window.EmojiPicker = EmojiPicker;
