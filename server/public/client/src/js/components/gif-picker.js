// GIF Picker - Giphy Integration with Favorites

const GIPHY_API_KEY = 'GlVGYHkr3WSBnllca54iNt0yFbjz7L65';
const GIPHY_API_URL = 'https://api.giphy.com/v1/gifs';
const FAVORITE_GIFS_KEY = 'favoriteGifs';

class GifPicker {
    constructor(containerId, onSelect) {
        this.container = document.getElementById(containerId);
        this.onSelect = onSelect;
        this.searchQuery = '';
        this.offset = 0;
        this.limit = 20;
        this.loading = false;
        this.gifs = [];
        this.currentTab = 'trending'; // 'trending' or 'favorites'
        this.favorites = this.loadFavorites();
        
        if (this.container) {
            this.render();
            this.setupEventListeners();
            this.loadTrending();
        }
    }

    loadFavorites() {
        try {
            const stored = localStorage.getItem(FAVORITE_GIFS_KEY);
            return stored ? JSON.parse(stored) : [];
        } catch {
            return [];
        }
    }

    saveFavorite(gif) {
        const exists = this.favorites.find(f => f.id === gif.id);
        if (!exists) {
            this.favorites.unshift(gif);
            localStorage.setItem(FAVORITE_GIFS_KEY, JSON.stringify(this.favorites));
        }
    }

    removeFavorite(gifId) {
        this.favorites = this.favorites.filter(f => f.id !== gifId);
        localStorage.setItem(FAVORITE_GIFS_KEY, JSON.stringify(this.favorites));
    }

    isFavorite(gifId) {
        return this.favorites.some(f => f.id === gifId);
    }

    render() {
        this.container.innerHTML = `
            <div class="picker-container gif-picker-container">
                <header class="gif-picker-head">
                    <div class="gif-picker-heading"><strong>GIF seç</strong><span>Hareketli bir ifade gönder</span></div>
                    <div class="picker-search">
                        <input type="text" class="gif-search-input" placeholder="GIF ara..." id="gif-search-input">
                    </div>
                </header>
                <div class="picker-tabs gif-picker-tabs">
                    <button class="picker-tab ${this.currentTab === 'trending' ? 'active' : ''}" data-tab="trending">
                        🔥 Trend
                    </button>
                    <button class="picker-tab ${this.currentTab === 'favorites' ? 'active' : ''}" data-tab="favorites">
                        ⭐ Favoriler
                    </button>
                </div>
                <div class="picker-content gif-content" id="gif-list">
                    <div class="gif-loading">Yükleniyor...</div>
                </div>
                <div class="gif-attribution">
                    <span>Powered by GIPHY</span>
                </div>
            </div>
        `;
    }

    async loadTrending() {
        if (this.currentTab === 'favorites') {
            this.renderFavorites();
            return;
        }

        this.loading = true;
        this.updateLoadingState();

        try {
            const response = await fetch(
                `${GIPHY_API_URL}/trending?api_key=${GIPHY_API_KEY}&limit=${this.limit}&offset=${this.offset}&rating=g`
            );
            const data = await response.json();
            
            if (data.data) {
                this.gifs = this.offset === 0 ? data.data : [...this.gifs, ...data.data];
                this.renderGifs();
            }
        } catch (error) {
            console.error('GIF yükleme hatası:', error);
            this.showError();
        }

        this.loading = false;
    }

    async search(query) {
        if (!query.trim()) {
            this.offset = 0;
            this.gifs = [];
            this.loadTrending();
            return;
        }

        this.loading = true;
        this.searchQuery = query;
        this.updateLoadingState();

        try {
            const response = await fetch(
                `${GIPHY_API_URL}/search?api_key=${GIPHY_API_KEY}&q=${encodeURIComponent(query)}&limit=${this.limit}&offset=${this.offset}&rating=g&lang=tr`
            );
            const data = await response.json();
            
            if (data.data) {
                this.gifs = this.offset === 0 ? data.data : [...this.gifs, ...data.data];
                this.renderGifs();
            }
        } catch (error) {
            console.error('GIF arama hatası:', error);
            this.showError();
        }

        this.loading = false;
    }

    renderGifs() {
        const gifList = document.getElementById('gif-list');
        if (!gifList) return;

        if (this.gifs.length === 0) {
            gifList.innerHTML = '<div class="gif-empty">GIF bulunamadı</div>';
            return;
        }

        gifList.innerHTML = `
            <div class="gif-masonry">
                ${this.gifs.map(gif => {
                    const isFav = this.isFavorite(gif.id);
                    return `
                        <div class="gif-item" data-gif-url="${gif.images.fixed_height.url}" data-gif-id="${gif.id}">
                            <img src="${gif.images.fixed_height_small.url}" alt="${gif.title}" loading="lazy">
                            <button class="gif-favorite-btn ${isFav ? 'favorited' : ''}" data-action="favorite" title="${isFav ? 'Favorilerden Kaldır' : 'Favorilere Ekle'}">
                                ${isFav ? '★' : '☆'}
                            </button>
                        </div>
                    `;
                }).join('')}
            </div>
        `;
    }

    renderFavorites() {
        const gifList = document.getElementById('gif-list');
        if (!gifList) return;

        if (this.favorites.length === 0) {
            gifList.innerHTML = '<div class="gif-empty">Henüz favori GIF yok</div>';
            return;
        }

        gifList.innerHTML = `
            <div class="gif-masonry">
                ${this.favorites.map(gif => `
                    <div class="gif-item" data-gif-url="${gif.url}" data-gif-id="${gif.id}">
                        <img src="${gif.preview}" alt="Favori GIF" loading="lazy">
                        <button class="gif-favorite-btn favorited" data-action="favorite" title="Favorilerden Kaldır">★</button>
                    </div>
                `).join('')}
            </div>
        `;
    }

    updateLoadingState() {
        const gifList = document.getElementById('gif-list');
        if (gifList && this.loading && this.offset === 0) {
            gifList.innerHTML = '<div class="gif-loading">Yükleniyor...</div>';
        }
    }

    showError() {
        const gifList = document.getElementById('gif-list');
        if (gifList) {
            gifList.innerHTML = '<div class="gif-error">GIF yüklenirken hata oluştu</div>';
        }
    }

    setupEventListeners() {
        // Use event delegation on the container for all events
        // This ensures events work even if DOM is re-rendered
        
        // Handle all clicks via delegation
        this.container.addEventListener('click', (e) => {
            const tab = e.target.closest('.picker-tab');
            if (tab) {
                this.currentTab = tab.dataset.tab;
                this.container.querySelectorAll('.picker-tab').forEach(t => {
                    t.classList.toggle('active', t.dataset.tab === this.currentTab);
                });
                
                if (this.currentTab === 'favorites') {
                    this.renderFavorites();
                } else {
                    this.offset = 0;
                    this.gifs = [];
                    this.loadTrending();
                }
                return;
            }

            // Favorite button
            const favBtn = e.target.closest('.gif-favorite-btn');
            if (favBtn) {
                e.stopPropagation();
                const gifItem = favBtn.closest('.gif-item');
                const gifId = gifItem.dataset.gifId;
                const gifUrl = gifItem.dataset.gifUrl;
                const gifPreview = gifItem.querySelector('img')?.src;

                if (this.isFavorite(gifId)) {
                    this.removeFavorite(gifId);
                    favBtn.classList.remove('favorited');
                    favBtn.innerHTML = '☆';
                    favBtn.title = 'Favorilere Ekle';
                    
                    if (this.currentTab === 'favorites') {
                        this.renderFavorites();
                    }
                } else {
                    this.saveFavorite({ id: gifId, url: gifUrl, preview: gifPreview });
                    favBtn.classList.add('favorited');
                    favBtn.innerHTML = '★';
                    favBtn.title = 'Favorilerden Kaldır';
                }
                return;
            }

            // GIF selection
            const gifItem = e.target.closest('.gif-item');
            if (gifItem && !e.target.closest('.gif-favorite-btn')) {
                const gifUrl = gifItem.dataset.gifUrl;
                if (this.onSelect && gifUrl) {
                    this.onSelect(gifUrl);
                    this.hide();
                }
            }
        });

        // Search input - use event delegation
        this.container.addEventListener('input', (e) => {
            if (e.target.matches('#gif-search-input, .gif-search-input')) {
                clearTimeout(this.searchTimeout);
                this.searchTimeout = setTimeout(() => {
                    this.offset = 0;
                    this.gifs = [];
                    this.currentTab = 'trending';
                    this.container.querySelectorAll('.picker-tab').forEach(t => {
                        t.classList.toggle('active', t.dataset.tab === 'trending');
                    });
                    
                    if (e.target.value.trim()) {
                        this.search(e.target.value);
                    } else {
                        this.loadTrending();
                    }
                }, 300);
            }
        });

        // Infinite scroll
        this.container.addEventListener('scroll', (e) => {
            if (e.target.matches('#gif-list, .gif-content')) {
                if (this.currentTab === 'favorites') return;
                if (e.target.scrollTop + e.target.clientHeight >= e.target.scrollHeight - 100 && !this.loading) {
                    this.offset += this.limit;
                    if (this.searchQuery) {
                        this.search(this.searchQuery);
                    } else {
                        this.loadTrending();
                    }
                }
            }
        }, true);
    }

    show() { this.container?.classList.remove('hidden'); }
    hide() { this.container?.classList.add('hidden'); }
    toggle() { this.container?.classList.toggle('hidden'); }
}

window.GifPicker = GifPicker;
