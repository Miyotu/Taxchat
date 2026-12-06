// GIF Picker - GIPHY search, trending, quick categories and favourites

const GIPHY_API_KEY = 'GlVGYHkr3WSBnllca54iNt0yFbjz7L65';
const GIPHY_API_URL = 'https://api.giphy.com/v1/gifs';
const FAVORITE_GIFS_KEY = 'favoriteGifs';
const GIF_QUICK_SEARCHES = [
    { label: 'Mutlu', query: 'mutlu happy' },
    { label: 'Kahkaha', query: 'laugh' },
    { label: 'Alkış', query: 'applause' },
    { label: 'Dans', query: 'dance' },
    { label: 'Tamam', query: 'ok thumbs up' },
    { label: 'Aşk', query: 'love' },
    { label: 'Şaşkın', query: 'shocked' },
    { label: 'Üzgün', query: 'sad' },
    { label: 'Merhaba', query: 'hello wave' },
    { label: 'Teşekkürler', query: 'thank you' }
];

function escapeGifHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeGifUrl(value) {
    const url = String(value || '');
    return /^https:\/\//i.test(url) ? url : '';
}

class GifPicker {
    constructor(containerId, onSelect) {
        this.container = document.getElementById(containerId);
        this.onSelect = onSelect;
        this.searchQuery = '';
        this.offset = 0;
        this.limit = 24;
        this.loading = false;
        this.exhausted = false;
        this.requestId = 0;
        this.gifs = [];
        this.currentTab = 'trending'; // 'trending' | 'favorites'
        this.favorites = this.loadFavorites();
        this.loaded = false;

        if (this.container) {
            this.render();
            this.setupEventListeners();
            this.loadTrending();
        }
    }

    loadFavorites() {
        try {
            const stored = JSON.parse(localStorage.getItem(FAVORITE_GIFS_KEY) || '[]');
            return Array.isArray(stored) ? stored.filter((gif) => gif && safeGifUrl(gif.url)) : [];
        } catch {
            return [];
        }
    }

    persistFavorites() {
        try {
            localStorage.setItem(FAVORITE_GIFS_KEY, JSON.stringify(this.favorites));
        } catch {
            // Storage unavailable: favourites stay in memory for this session.
        }
    }

    saveFavorite(gif) {
        if (this.isFavorite(gif.id)) return;
        this.favorites.unshift(gif);
        this.persistFavorites();
    }

    removeFavorite(gifId) {
        this.favorites = this.favorites.filter((gif) => gif.id !== gifId);
        this.persistFavorites();
    }

    isFavorite(gifId) {
        return this.favorites.some((gif) => gif.id === gifId);
    }

    render() {
        this.container.innerHTML = `
            <div class="xp xp-gif-picker">
                <div class="xp-search">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"></circle><path d="m20 20-3.5-3.5"></path></svg>
                    <input type="search" class="gif-search-input" placeholder="GIPHY'de ara" id="gif-search-input" autocomplete="off" spellcheck="false">
                    <button class="xp-search-clear" type="button" aria-label="Aramayı temizle" hidden>&times;</button>
                </div>
                <div class="xp-chips" role="tablist" aria-label="GIF kategorileri">
                    <button class="xp-chip active" type="button" data-tab="trending">Trend</button>
                    <button class="xp-chip" type="button" data-tab="favorites">Favoriler <span class="xp-chip-count" id="gif-fav-count">${this.favorites.length || ''}</span></button>
                    <span class="xp-chip-sep" aria-hidden="true"></span>
                    ${GIF_QUICK_SEARCHES.map((item) => `
                        <button class="xp-chip xp-chip-quick" type="button" data-quick="${escapeGifHtml(item.query)}">${escapeGifHtml(item.label)}</button>
                    `).join('')}
                </div>
                <div class="xp-body xp-gif-body" id="gif-list"></div>
                <footer class="xp-footer xp-gif-attribution">
                    <span>GIPHY tarafından</span>
                </footer>
            </div>
        `;
    }

    setActiveChip({ tab = null, quick = null } = {}) {
        this.container.querySelectorAll('.xp-chip').forEach((chip) => {
            const active = (tab && chip.dataset.tab === tab) || (quick && chip.dataset.quick === quick);
            chip.classList.toggle('active', !!active);
        });
    }

    get listEl() {
        return this.container.querySelector('#gif-list');
    }

    renderSkeleton() {
        const list = this.listEl;
        if (!list) return;
        const heights = [120, 90, 150, 100, 130, 80, 140, 110];
        list.innerHTML = `<div class="xp-gif-grid is-skeleton">${heights.map((h) => `<div class="xp-gif-skeleton" style="height:${h}px"></div>`).join('')}</div>`;
    }

    renderMessage(icon, title, text) {
        const list = this.listEl;
        if (list) {
            list.innerHTML = `<div class="xp-empty"><span>${icon}</span><strong>${escapeGifHtml(title)}</strong>${text ? `<p>${escapeGifHtml(text)}</p>` : ''}</div>`;
        }
    }

    gifTile(gif) {
        const isFav = this.isFavorite(gif.id);
        const ratio = gif.width && gif.height ? `aspect-ratio:${gif.width}/${gif.height};` : '';
        return `
            <div class="xp-gif" role="button" tabindex="0" data-gif-url="${escapeGifHtml(gif.url)}" data-gif-id="${escapeGifHtml(gif.id)}"
                 data-gif-preview="${escapeGifHtml(gif.preview)}" data-gif-w="${Number(gif.width) || ''}" data-gif-h="${Number(gif.height) || ''}"
                 style="${ratio}" title="${escapeGifHtml(gif.title || 'GIF')}">
                <img src="${escapeGifHtml(gif.preview)}" alt="${escapeGifHtml(gif.title || 'GIF')}" loading="lazy" draggable="false">
                <button class="xp-gif-fav${isFav ? ' favorited' : ''}" type="button" data-action="favorite"
                        aria-label="${isFav ? 'Favorilerden kaldır' : 'Favorilere ekle'}" title="${isFav ? 'Favorilerden kaldır' : 'Favorilere ekle'}">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>
                </button>
            </div>
        `;
    }

    normalizeGiphy(item) {
        const full = item?.images?.fixed_height || item?.images?.original || {};
        const small = item?.images?.fixed_width_small || item?.images?.fixed_height_small || full;
        return {
            id: String(item?.id || ''),
            url: safeGifUrl(full.url),
            preview: safeGifUrl(small.url) || safeGifUrl(full.url),
            width: Number(small.width || full.width) || 0,
            height: Number(small.height || full.height) || 0,
            title: String(item?.title || '').slice(0, 120)
        };
    }

    appendGifs(gifs, reset) {
        const list = this.listEl;
        if (!list) return;
        let grid = list.querySelector('.xp-gif-grid:not(.is-skeleton)');
        if (reset || !grid) {
            list.innerHTML = '<div class="xp-gif-grid"></div>';
            grid = list.querySelector('.xp-gif-grid');
        }
        grid.insertAdjacentHTML('beforeend', gifs.map((gif) => this.gifTile(gif)).join(''));
    }

    async fetchGifs(reset) {
        if (this.currentTab === 'favorites') return;
        if (this.loading && !reset) return;
        if (reset) {
            this.offset = 0;
            this.gifs = [];
            this.exhausted = false;
            this.renderSkeleton();
        }
        if (this.exhausted) return;

        const requestId = ++this.requestId;
        this.loading = true;
        const query = this.searchQuery;
        const endpoint = query
            ? `${GIPHY_API_URL}/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(query)}&limit=${this.limit}&offset=${this.offset}&rating=pg-13&lang=tr`
            : `${GIPHY_API_URL}/trending?api_key=${GIPHY_API_KEY}&limit=${this.limit}&offset=${this.offset}&rating=pg-13`;

        try {
            const response = await fetch(endpoint);
            const data = await response.json();
            if (requestId !== this.requestId) return; // a newer search replaced this one
            const gifs = (Array.isArray(data?.data) ? data.data : [])
                .map((item) => this.normalizeGiphy(item))
                .filter((gif) => gif.id && gif.url && gif.preview);
            if (!gifs.length && this.offset === 0) {
                this.renderMessage('🫥', 'GIF bulunamadı', query ? `"${query}" için sonuç yok.` : '');
                this.exhausted = true;
                return;
            }
            this.gifs.push(...gifs);
            this.appendGifs(gifs, this.offset === 0);
            this.offset += this.limit;
            if (gifs.length < this.limit) this.exhausted = true;
            this.loaded = true;
        } catch (error) {
            if (requestId !== this.requestId) return;
            console.error('GIF yükleme hatası:', error);
            if (this.offset === 0) this.renderMessage('⚠️', 'GIF\'ler yüklenemedi', 'İnternet bağlantını kontrol edip tekrar dene.');
        } finally {
            if (requestId === this.requestId) this.loading = false;
        }
    }

    loadTrending() {
        this.currentTab = 'trending';
        this.searchQuery = '';
        return this.fetchGifs(true);
    }

    search(query) {
        this.currentTab = 'trending';
        this.searchQuery = String(query || '').trim();
        return this.fetchGifs(true);
    }

    renderFavorites() {
        this.currentTab = 'favorites';
        this.requestId += 1; // drop any in-flight GIPHY response
        this.loading = false;
        if (!this.favorites.length) {
            this.renderMessage('⭐', 'Henüz favori GIF yok', 'Bir GIF\'in üzerindeki yıldıza tıklayarak buraya ekleyebilirsin.');
            return;
        }
        this.appendGifs(this.favorites, true);
    }

    updateFavCount() {
        const count = this.container.querySelector('#gif-fav-count');
        if (count) count.textContent = this.favorites.length || '';
    }

    selectGif(tile) {
        const url = safeGifUrl(tile?.dataset.gifUrl);
        if (url) this.onSelect?.(url);
    }

    setupEventListeners() {
        this.container.addEventListener('click', (event) => {
            if (event.target.closest('.xp-search-clear')) {
                const input = this.container.querySelector('#gif-search-input');
                input.value = '';
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.focus();
                return;
            }

            const chip = event.target.closest('.xp-chip');
            if (chip) {
                const input = this.container.querySelector('#gif-search-input');
                if (chip.dataset.tab === 'favorites') {
                    this.setActiveChip({ tab: 'favorites' });
                    this.renderFavorites();
                } else if (chip.dataset.tab === 'trending') {
                    if (input) input.value = '';
                    this.toggleClear(false);
                    this.setActiveChip({ tab: 'trending' });
                    this.loadTrending();
                } else if (chip.dataset.quick) {
                    if (input) input.value = chip.textContent.trim();
                    this.toggleClear(true);
                    this.setActiveChip({ quick: chip.dataset.quick });
                    this.search(chip.dataset.quick);
                }
                return;
            }

            const favBtn = event.target.closest('.xp-gif-fav');
            if (favBtn) {
                event.stopPropagation();
                const tile = favBtn.closest('.xp-gif');
                const gifId = tile.dataset.gifId;
                if (this.isFavorite(gifId)) {
                    this.removeFavorite(gifId);
                    if (this.currentTab === 'favorites') {
                        this.renderFavorites();
                    } else {
                        favBtn.classList.remove('favorited');
                        favBtn.title = 'Favorilere ekle';
                    }
                } else {
                    this.saveFavorite({
                        id: gifId,
                        url: tile.dataset.gifUrl,
                        preview: tile.dataset.gifPreview,
                        width: Number(tile.dataset.gifW) || 0,
                        height: Number(tile.dataset.gifH) || 0,
                        title: tile.title || ''
                    });
                    favBtn.classList.add('favorited');
                    favBtn.title = 'Favorilerden kaldır';
                }
                this.updateFavCount();
                return;
            }

            const tile = event.target.closest('.xp-gif');
            if (tile) this.selectGif(tile);
        });

        this.container.addEventListener('keydown', (event) => {
            const tile = event.target.closest?.('.xp-gif');
            if (tile && (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                this.selectGif(tile);
            }
        });

        this.container.addEventListener('input', (event) => {
            if (!event.target.matches('#gif-search-input')) return;
            const value = event.target.value;
            this.toggleClear(!!value.trim());
            clearTimeout(this.searchTimeout);
            this.searchTimeout = setTimeout(() => {
                if (value.trim()) {
                    this.setActiveChip({});
                    this.search(value);
                } else {
                    this.setActiveChip({ tab: 'trending' });
                    this.loadTrending();
                }
            }, 320);
        });

        this.container.addEventListener('scroll', (event) => {
            if (!event.target.matches('#gif-list')) return;
            if (this.currentTab === 'favorites' || this.loading || this.exhausted) return;
            const el = event.target;
            if (el.scrollTop + el.clientHeight >= el.scrollHeight - 160) this.fetchGifs(false);
        }, true);
    }

    toggleClear(show) {
        const clear = this.container.querySelector('.xp-search-clear');
        if (clear) clear.hidden = !show;
    }

    focusSearch() {
        this.container?.querySelector('#gif-search-input')?.focus();
    }

    show() { this.container?.classList.remove('hidden'); }
    hide() { this.container?.classList.add('hidden'); }
    toggle() { this.container?.classList.toggle('hidden'); }
}

window.GifPicker = GifPicker;
