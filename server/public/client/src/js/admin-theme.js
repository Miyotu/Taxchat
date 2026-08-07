// Admin panel koyu/açık tema geçişi.
// Uygulamanın geri kalanıyla tutarlı olması için tercih localStorage 'theme'
// anahtarında saklanır ve #theme-style linkinin href'i değiştirilir.
// admin.css tamamen tema token'larıyla çalıştığından her iki tema da otomatik uyumludur.
(function () {
    'use strict';

    const LIGHT = 'light';
    const DARK = 'dark';

    function getThemeLink() {
        return document.getElementById('theme-style') || document.getElementById('theme-css');
    }

    // Kayıtlı tema açık/koyu dışında bir şeyse (ör. purple), toggle için
    // görsel açıklık durumunu 'light' olup olmamasına göre belirleriz.
    function isLight(theme) {
        return theme === LIGHT;
    }

    function applyTheme(theme) {
        const link = getThemeLink();
        if (link) {
            link.href = `../css/themes/${theme}.css?v=20260725.2`;
        }
        try { localStorage.setItem('theme', theme); } catch (_) { /* yoksay */ }
        updateToggleUi(theme);
    }

    function updateToggleUi(theme) {
        const icon = document.getElementById('admin-theme-icon');
        const state = document.getElementById('admin-theme-state');
        const light = isLight(theme);
        if (icon) {
            icon.className = light ? 'fas fa-sun' : 'fas fa-moon';
        }
        if (state) {
            state.textContent = light ? 'Açık' : 'Koyu';
        }
    }

    function currentTheme() {
        try {
            return localStorage.getItem('theme') || DARK;
        } catch (_) {
            return DARK;
        }
    }

    function init() {
        // Sayfa açılışında kayıtlı temayı uygula (varsayılan koyu).
        const saved = currentTheme();
        applyTheme(saved);

        const toggle = document.getElementById('admin-theme-toggle');
        if (toggle) {
            toggle.addEventListener('click', () => {
                const next = isLight(currentTheme()) ? DARK : LIGHT;
                applyTheme(next);
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
