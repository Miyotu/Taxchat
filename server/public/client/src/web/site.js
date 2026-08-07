const siteState = {
    lang: localStorage.getItem('aethrowire:site-language') || (navigator.language?.toLowerCase().startsWith('tr') ? 'tr' : 'en'),
    route: window.location.pathname.replace(/\/+$/, '') || '/'
};

function hasStoredWebSession() {
    const token = localStorage.getItem('aethrowire:token');
    const user = localStorage.getItem('aethrowire:user');
    return Boolean(token && token !== 'null' && token !== '""' && user && user !== 'null');
}

function webAppEntryPath() {
    return hasStoredWebSession() ? '/app' : '/login';
}

const copy = {
    tr: {
        nav: { features: 'Özellikler', download: 'İndir', help: 'Yardım Merkezi', safety: 'Güvenlik', login: 'Giriş yap', open: 'Tarayıcıda aç' },
        footer: {
            summary: 'Mesajların, sesin ve toplulukların için hızlı, güvenli ve sana ait bir alan.',
            product: 'Ürün', company: 'Kaynaklar', policies: 'Politikalar', more: 'Daha fazlası',
            features: 'Özellikler', download: 'İndir', web: 'Web uygulaması', status: 'Sistem durumu',
            help: 'Yardım Merkezi', safety: 'Güvenlik Merkezi', guidelines: 'Topluluk İlkeleri', contact: 'İletişim',
            terms: 'Kullanım Koşulları', privacy: 'Gizlilik', cookies: 'Çerezler', settings: 'Çerez ayarları',
            register: 'Hesap oluştur', login: 'Giriş yap', copyright: '© 2026 AethroWire. Tüm hakları saklıdır.'
        },
        cookie: {
            title: 'Deneyimini sen yönet.', body: 'Zorunlu çerezleri çalışmak, isteğe bağlı çerezleri ise deneyimi geliştirmek için kullanıyoruz.',
            accept: 'Tümünü kabul et', manage: 'Tercihleri yönet', modalTitle: 'Çerez tercihleri',
            essential: 'Zorunlu', essentialBody: 'Oturum, güvenlik ve temel sayfa işlevleri için gereklidir.',
            analytics: 'Analitik', analyticsBody: 'Sayfaların nasıl kullanıldığını anlamamıza yardımcı olur.',
            preferences: 'Kişiselleştirme', preferencesBody: 'Dil ve görünüm gibi tercihlerini hatırlar.', save: 'Tercihleri kaydet'
        }
    },
    en: {
        nav: { features: 'Features', download: 'Download', help: 'Help Center', safety: 'Safety', login: 'Log in', open: 'Open in browser' },
        footer: {
            summary: 'A fast, safe and personal place for your messages, voice chats and communities.',
            product: 'Product', company: 'Resources', policies: 'Policies', more: 'More',
            features: 'Features', download: 'Download', web: 'Web app', status: 'System status',
            help: 'Help Center', safety: 'Safety Center', guidelines: 'Community Guidelines', contact: 'Contact',
            terms: 'Terms of Service', privacy: 'Privacy', cookies: 'Cookies', settings: 'Cookie settings',
            register: 'Create account', login: 'Log in', copyright: '© 2026 AethroWire. All rights reserved.'
        },
        cookie: {
            title: 'You control your experience.', body: 'We use essential cookies to operate and optional cookies to improve your experience.',
            accept: 'Accept all', manage: 'Manage preferences', modalTitle: 'Cookie preferences',
            essential: 'Essential', essentialBody: 'Required for sessions, security and core page functionality.',
            analytics: 'Analytics', analyticsBody: 'Helps us understand how pages are used.',
            preferences: 'Personalization', preferencesBody: 'Remembers preferences such as language and appearance.', save: 'Save preferences'
        }
    }
};

const icons = {
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m0 0 5-5m-5 5-5-5M5 21h14"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v5c0 5-3.4 8.7-8 10-4.6-1.3-8-5-8-10V6l8-3z"/><path d="M9 12l2 2 4-4"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14 0 18M12 3c-3 3.5-3 14 0 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12l4 4L19 6"/></svg>',
    message: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v11H9l-5 4V5z"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 10a4 4 0 100-8 4 4 0 000 8zM22 20v-2a4 4 0 00-3-3.87M16 2.13a4 4 0 010 7.75"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="14" height="14" rx="2"/><path d="M17 10l4-3v10l-4-3"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    cookie: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 13a8 8 0 11-9-9 4 4 0 005 5 4 4 0 004 4z"/><circle cx="8" cy="13" r="1" fill="currentColor"/><circle cx="12" cy="17" r="1" fill="currentColor"/></svg>',
    monitor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
    mobile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/></svg>',
    linux: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 16c-2 1-3 3-3 5h14c0-2-1-4-3-5M9 12c-1-4 0-9 3-9s4 5 3 9c0 4-1 6-3 6s-3-2-3-6z"/><path d="M8 12l-3 3M16 12l3 3"/></svg>',
    apple: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.8 12.9c0-2.5 2.1-3.7 2.2-3.8-1.2-1.8-3.1-2-3.8-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.3 2.5 1.3-.1 1.8-.8 3.4-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.2-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4zm-2.7-7.5c.7-.9 1.2-2.1 1.1-3.3-1.1 0-2.4.7-3.2 1.6-.7.8-1.3 2-1.2 3.2 1.2.1 2.5-.6 3.3-1.5z"/></svg>',
    windows: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.1l7.3-1v7H3v-6zm8.3-1.2L21 2.5v8.6h-9.7V3.9zM3 12.1h7.3v7L3 18v-5.9zm8.3 0H21v8.6l-9.7-1.4v-7.2z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h6a3 3 0 013 3v13a3 3 0 00-3-3H4V4zM20 4h-4a3 3 0 00-3 3v13a3 3 0 013-3h4V4z"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M15 8l2 2M17 6l2 2"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0014 0M12 17v5M8 22h8"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 18h16M4 12h16M8 3v6M16 9v6M10 15v6"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 22V4m0 0c5-3 7 3 14 0v10c-7 3-9-3-14 0V4z"/></svg>'
};

function brand() {
    return '<a class="brand" href="/"><img src="/assets/icons/icon.svg" alt=""><span>AethroWire</span></a>';
}

function isCurrent(paths) {
    return paths.includes(siteState.route) ? ' aria-current="page"' : '';
}

function renderHeader() {
    const t = copy[siteState.lang].nav;
    const inner = siteState.route !== '/';
    document.getElementById('site-header').className = `site-header${inner ? ' inner-header' : ''}`;
    document.getElementById('site-header').innerHTML = `
        <div class="container nav-wrap">
            ${brand()}
            <nav class="nav-links" id="nav-links" aria-label="${siteState.lang === 'tr' ? 'Ana menü' : 'Main menu'}">
                <a href="/#features">${t.features}</a>
                <a href="/download"${isCurrent(['/download'])}>${t.download}</a>
                <a href="/help"${isCurrent(['/help'])}>${t.help}</a>
                <a href="/safety"${isCurrent(['/safety'])}>${t.safety}</a>
            </nav>
            <div class="nav-actions">
                <select class="language-select" id="language-select" aria-label="${siteState.lang === 'tr' ? 'Dil seç' : 'Select language'}">
                    <option value="tr"${siteState.lang === 'tr' ? ' selected' : ''}>TR</option>
                    <option value="en"${siteState.lang === 'en' ? ' selected' : ''}>EN</option>
                </select>
                <a class="btn btn-outline btn-small" href="/login">${t.login}</a>
                <a class="btn btn-light btn-small" href="${webAppEntryPath()}">${t.open}</a>
                <button class="menu-toggle" id="menu-toggle" aria-label="Menü" aria-expanded="false">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
                </button>
            </div>
        </div>`;
}

function renderFooter() {
    const t = copy[siteState.lang].footer;
    document.getElementById('site-footer').innerHTML = `
        <div class="container">
            <div class="footer-grid">
        <div class="footer-brand">${brand()}<p>${t.summary}</p><div class="socials"><a href="https://github.com/Taxperia/AethroWire" target="_blank" rel="noopener noreferrer" aria-label="GitHub">G</a><a href="mailto:support@aethrowire.com" aria-label="E-posta">@</a><a href="/help" aria-label="Yardım">?</a></div></div>
                <div class="footer-column"><h3>${t.product}</h3><a href="/#features">${t.features}</a><a href="/download">${t.download}</a><a href="${webAppEntryPath()}">${t.web}</a><a href="/status">${t.status}</a></div>
                <div class="footer-column"><h3>${t.company}</h3><a href="/help">${t.help}</a><a href="/safety">${t.safety}</a><a href="/guidelines">${t.guidelines}</a><a href="mailto:support@aethrowire.com">${t.contact}</a></div>
                <div class="footer-column"><h3>${t.policies}</h3><a href="/terms">${t.terms}</a><a href="/privacy">${t.privacy}</a><a href="/cookies">${t.cookies}</a><a href="#cookie-settings" data-cookie-settings>${t.settings}</a></div>
                <div class="footer-column"><h3>${t.more}</h3><a href="/register">${t.register}</a><a href="/login">${t.login}</a><a href="/download">Windows</a><a href="/download">macOS & Linux</a></div>
            </div>
            <div class="footer-bottom"><span>${t.copyright}</span><div class="footer-bottom-links"><a href="/privacy">${t.privacy}</a><a href="/terms">${t.terms}</a></div></div>
        </div>`;
}

function homePage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? {
        eyebrow: 'İnsanları yakınlaştıran alan', title: 'Her sohbet, kendi <span>evinde.</span>',
        lead: 'Arkadaşlarınla konuş, ekibinle üret, topluluğunu büyüt. Mesaj, ses ve görüntü tek bir sakin yerde.',
        open: 'Tarayıcıda kullan', download: 'Windows için indir', note: 'Kurulum yok · Ücretsiz başla',
        trust: ['Uçtan uca güvenli oturumlar', 'Web, masaüstü ve mobil', 'Topluluk araçları dahil'],
        featureEye: 'Her şey bir arada', featureTitle: 'Sohbetten daha fazlası için tasarlandı.', featureLead: 'İster iki kişi ister büyük bir topluluk; ihtiyacın olan araçlar konuşmanın önüne geçmeden yanında.',
        cards: [
            ['Akıcı mesajlaşma', 'Yanıtlar, tepkiler, anketler ve dosya paylaşımıyla düşünceler ritmini kaybetmez.'],
            ['Ses odaları', 'Bir bağlantı göndermeden odaya katıl; istediğin kadar kal.'],
            ['Topluluğun, kuralların', 'Roller, izinler ve davet bağlantılarıyla alanını birlikte düzenle.'],
            ['Güvenlik varsayılan', '2FA, passkey, cihaz yönetimi ve gelişmiş oturum kontrolleri hesabını korur.']
        ],
        togetherEye: 'Birlikte olmanın kolay hali', togetherTitle: 'Bir odaya gir. Sesler yakınlaşsın.', togetherLead: 'Plan yapmadan buluş. Sesli veya görüntülü odalarda ekranını paylaş, el kaldır, birlikte çalış ya da sadece takıl.',
        checks: ['Net ses ve uyarlanabilir bağlantı kalitesi', 'Ekran paylaşımı ve odaklanmış konuşmacı görünümü', 'Mikrofon, kamera ve oda izinlerinde tam kontrol'], room: 'Bir odayı keşfet',
        stats: [['256-bit', 'korumalı veri katmanı'], ['<100 ms', 'gerçek zamanlı teslim hedefi'], ['24/7', 'güvenlik izleme'], ['Web', 'kurulumsuz erişim']],
        voicesEye: 'Her gün kullanılan alanlar', voicesTitle: 'İnsanların kendisi gibi hissedebildiği yer.',
        quotes: [
            ['AethroWire, ekibimizin hızlı karar aldığı ama gürültüye boğulmadığı tek yer oldu.', 'Derya K.', 'Ürün tasarımcısı'],
            ['Oyun gecesi için girdik; şimdi bütün arkadaş grubumuzun ortak salonu gibi.', 'Mert A.', 'Topluluk yöneticisi']
        ],
        cta: 'Sohbetin çoktan başladı.', ctaLead: 'Hesabını aç ve kendi alanını birkaç saniyede kur.', ctaOpen: 'AethroWire’ı aç', ctaCreate: 'Ücretsiz hesap oluştur'
    } : {
        eyebrow: 'A space that brings people closer', title: 'Every conversation has a <span>home.</span>',
        lead: 'Talk with friends, build with your team and grow your community. Messages, voice and video in one calm place.',
        open: 'Use in browser', download: 'Download for Windows', note: 'No setup · Start free',
        trust: ['Secure sessions by design', 'Web, desktop and mobile', 'Community tools included'],
        featureEye: 'Everything together', featureTitle: 'Designed for more than chat.', featureLead: 'For two people or a whole community, the right tools stay close without getting in the way.',
        cards: [
            ['Fluid messaging', 'Replies, reactions, polls and file sharing keep every idea moving.'],
            ['Voice rooms', 'Drop into a room without sending a link and stay as long as you like.'],
            ['Your community, your rules', 'Shape your space together with roles, permissions and invite links.'],
            ['Safety by default', '2FA, passkeys, device management and advanced session controls protect your account.']
        ],
        togetherEye: 'The easy way to be together', togetherTitle: 'Join a room. Feel closer.', togetherLead: 'Meet without planning. Share your screen, raise a hand, work together or simply hang out in voice and video rooms.',
        checks: ['Clear voice and adaptive connection quality', 'Screen sharing and focused speaker view', 'Full control over microphone, camera and room permissions'], room: 'Discover a room',
        stats: [['256-bit', 'protected data layer'], ['<100 ms', 'real-time delivery target'], ['24/7', 'security monitoring'], ['Web', 'access without install']],
        voicesEye: 'Spaces used every day', voicesTitle: 'A place where people can feel like themselves.',
        quotes: [
            ['AethroWire became the one place where our team makes quick decisions without drowning in noise.', 'Derya K.', 'Product designer'],
            ['We joined for game night. Now it feels like the shared living room for our whole friend group.', 'Mert A.', 'Community manager']
        ],
        cta: 'The conversation has already started.', ctaLead: 'Create your account and set up your own space in seconds.', ctaOpen: 'Open AethroWire', ctaCreate: 'Create a free account'
    };

    return `
        <section class="hero"><div class="hero-orb orb-one"></div><div class="hero-orb orb-two"></div>
            <div class="container hero-grid"><div class="hero-copy"><p class="eyebrow">${t.eyebrow}</p><h1 class="display">${t.title}</h1><p>${t.lead}</p>
                <div class="hero-actions"><a class="btn btn-primary" href="${webAppEntryPath()}">${t.open} ${icons.arrow}</a><a class="btn btn-outline" href="/download">${icons.download} ${t.download}</a></div>
                <div class="hero-note"><div class="avatar-stack"><span>D</span><span>M</span><span>E</span></div>${t.note}</div>
            </div>${appVisual()}</div>
        </section>
        <section class="trust-strip"><div class="container trust-row">${t.trust.map((item, index) => `<div class="trust-item">${[icons.shield, icons.globe, icons.users][index]}<span>${item}</span></div>`).join('')}</div></section>
        <section class="section" id="features"><div class="container"><div class="center"><p class="eyebrow">${t.featureEye}</p><h2 class="section-title center">${t.featureTitle}</h2><p class="section-lead center">${t.featureLead}</p></div>
            <div class="feature-grid">${t.cards.map((card, index) => `<article class="feature-card"><div class="feature-icon ${['','violet','yellow','coral'][index]}">${[icons.message,icons.mic,icons.users,icons.shield][index]}</div><h3>${card[0]}</h3><p>${card[1]}</p>${index === 0 ? '<div class="mini-people"><div class="mini-person"></div><div class="mini-person"></div><div class="mini-person"></div></div>' : ''}</article>`).join('')}</div>
        </div></section>
        <section class="section split-section"><div class="container split-grid">${roomVisual()}<div><p class="eyebrow">${t.togetherEye}</p><h2 class="section-title">${t.togetherTitle}</h2><p class="section-lead">${t.togetherLead}</p><ul class="check-list">${t.checks.map(item => `<li>${icons.check}<span>${item}</span></li>`).join('')}</ul><a class="btn btn-dark" href="/register">${t.room} ${icons.arrow}</a></div></div></section>
        <section class="stats"><div class="container stats-grid">${t.stats.map(item => `<div class="stat"><strong>${item[0]}</strong><span>${item[1]}</span></div>`).join('')}</div></section>
        <section class="section"><div class="container"><p class="eyebrow">${t.voicesEye}</p><h2 class="section-title">${t.voicesTitle}</h2><div class="testimonial-grid">${t.quotes.map((item, index) => `<article class="quote-card ${index === 0 ? 'featured' : ''}"><div class="quote-mark">“</div><blockquote>${item[0]}</blockquote><div class="quote-author"><div class="avatar">${item[1][0]}</div><div><strong>${item[1]}</strong><span>${item[2]}</span></div></div></article>`).join('')}</div></div></section>
        ${ctaBlock(t.cta, t.ctaLead, t.ctaOpen, t.ctaCreate)}`;
}

function appVisual() {
    return `<div class="app-visual" aria-label="AethroWire uygulama önizlemesi"><div class="app-window">
        <div class="server-rail"><div class="server-dot active">A</div><div class="server-dot">G</div><div class="server-dot">T</div><div class="server-dot">+</div></div>
        <div class="channel-rail"><div class="workspace-name">Aethro Space</div><div class="channel-label">SOHBET</div><div class="channel active">genel</div><div class="channel">tasarım</div><div class="channel">müzik</div><div class="channel-label">SES ODALARI</div><div class="channel">birlikte çalışma</div></div>
        <div class="chat-panel"><div class="chat-top"><div class="chat-title">genel</div><div class="chat-tools"><span></span><span></span><span></span></div></div><div class="messages">
            <div class="message"><div class="avatar">D</div><div><div class="message-name">Derya <span>10:24</span></div><div class="message-line"></div><div class="message-line short"></div></div></div>
            <div class="message"><div class="avatar">M</div><div><div class="message-name">Mert <span>10:26</span></div><div class="message-line"></div><div class="voice-card"><div class="play">▶</div><div class="wave"></div></div></div></div>
            <div class="message"><div class="avatar">E</div><div><div class="message-name">Ece <span>10:27</span></div><div class="message-line short"></div></div></div>
        </div><div class="composer"></div></div></div><div class="float-card online"><span></span>4 kişi çevrimiçi</div><div class="float-card secure">${icons.shield} Güvenli oturum</div></div>`;
}

function roomVisual() {
    return `<div class="room-visual"><div class="call-grid">${[['D','Derya'],['M','Mert'],['E','Ece'],['C','Can']].map(item => `<div class="call-person"><div class="call-face">${item[0]}</div><span class="call-name">${item[1]}</span></div>`).join('')}</div><div class="call-controls"><span></span><span></span><span></span></div></div>`;
}

function ctaBlock(title, lead, primary, secondary) {
    return `<section class="cta-section"><div class="container"><div class="cta-card"><div><h2>${title}</h2><p>${lead}</p></div><div class="cta-actions"><a class="btn btn-primary" href="${webAppEntryPath()}">${primary}</a><a class="btn btn-outline" href="/register">${secondary}</a></div></div></div></section>`;
}

function pageHero(eyebrow, title, lead, badge = '', extra = '') {
    return `<section class="page-hero"><div class="container"><div><p class="eyebrow">${eyebrow}</p><h1>${title}</h1><p>${lead}</p>${extra}</div>${badge ? `<div class="hero-badge">${badge}</div>` : ''}</div></section>`;
}

function downloadPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? {
        eye: 'AethroWire her yerde', title: 'Nerede olursan, sohbetin yanında.', lead: 'Masaüstü uygulamasını indir veya hiçbir şey kurmadan tarayıcıda devam et.', badge: '<strong>4</strong><span>desteklenen platform</span>',
        primary: 'Windows için AethroWire', primaryBody: 'Daha hızlı başlangıç, masaüstü bildirimleri ve arka planda kesintisiz bağlantı.', download: 'Windows için indir', meta: ['Windows 10+', '64-bit', 'Otomatik güncelleme'],
        options: [['Web uygulaması', 'Kurulum gerektirmez. Modern bir tarayıcı yeterli.', 'Tarayıcıda aç'], ['macOS', 'Apple Silicon ve Intel için masaüstü deneyimi.', 'Sürümleri gör'], ['Linux', 'AppImage paketiyle hızlı kurulum.', 'Sürümleri gör'], ['iOS & Android', 'Mobil uygulamalar geliştirme aşamasında.', 'Yakında']],
        note: 'Kurumsal dağıtım veya eski sürümler için Yardım Merkezi’ndeki kurulum rehberine göz at.', cta: 'Kurulum beklemesin.', ctaLead: 'Web uygulamasını şimdi aç ve kaldığın yerden devam et.', open: 'Tarayıcıda aç', create: 'Hesap oluştur'
    } : {
        eye: 'AethroWire everywhere', title: 'Your conversations, wherever you are.', lead: 'Download the desktop app or keep going in your browser without installing anything.', badge: '<strong>4</strong><span>supported platforms</span>',
        primary: 'AethroWire for Windows', primaryBody: 'Faster startup, desktop notifications and an uninterrupted background connection.', download: 'Download for Windows', meta: ['Windows 10+', '64-bit', 'Auto updates'],
        options: [['Web app', 'No installation. A modern browser is all you need.', 'Open in browser'], ['macOS', 'Desktop experience for Apple Silicon and Intel.', 'View releases'], ['Linux', 'Quick installation with an AppImage package.', 'View releases'], ['iOS & Android', 'Mobile applications are currently in development.', 'Coming soon']],
        note: 'For enterprise deployment or older versions, see the installation guide in the Help Center.', cta: 'Skip the setup.', ctaLead: 'Open the web app now and continue where you left off.', open: 'Open in browser', create: 'Create account'
    };
    const iconList = [icons.globe, icons.apple, icons.linux, icons.mobile];
    return `${pageHero(t.eye,t.title,t.lead,t.badge)}<section class="section"><div class="container download-primary"><article class="platform-card"><div class="platform-logo">${icons.windows}</div><h2>${t.primary}</h2><p>${t.primaryBody}</p><a class="btn btn-primary" href="/download/windows">${icons.download} ${t.download}</a><div class="platform-meta">${t.meta.map(i => `<span>${i}</span>`).join('')}</div></article><div><div class="platforms" id="platforms">${t.options.map((item,index) => `<article class="platform-option">${iconList[index]}<h3>${item[0]}</h3><p>${item[1]}</p>${index === 0 ? `<a class="text-link" href="${webAppEntryPath()}">${item[2]} →</a>` : `<span class="text-link">${index === 3 ? item[2] : (tr ? 'Yakında' : 'Coming soon')}</span>`}</article>`).join('')}</div><div class="system-note">${icons.book}<span>${t.note}</span></div></div></div></section>${ctaBlock(t.cta,t.ctaLead,t.open,t.create)}`;
}

const helpTopics = {
    tr: [
        ['Başlarken', 'Hesap oluşturma, giriş ve ilk topluluğunu kurma.', 'Hesap, kayıt, giriş, başlangıç', 'book'],
        ['Hesap ve güvenlik', 'Şifre, 2FA, passkey ve cihaz yönetimi.', 'şifre güvenlik 2fa passkey cihaz oturum', 'key'],
        ['Mesajlaşma', 'Mesaj, dosya, tepki, anket ve arama özellikleri.', 'mesaj dosya tepki anket arama sohbet', 'message'],
        ['Ses ve görüntü', 'Mikrofon, kamera, ekran paylaşımı ve kalite.', 'ses görüntü mikrofon kamera ekran kalite', 'video'],
        ['Topluluklar', 'Roller, izinler, davetler ve moderasyon.', 'grup topluluk rol izin davet moderasyon', 'users'],
        ['Ayarlar', 'Bildirimler, temalar, erişilebilirlik ve dil.', 'ayar bildirim tema erişilebilirlik dil', 'sliders']
    ],
    en: [
        ['Getting started', 'Create an account, sign in and build your first community.', 'account register login start', 'book'],
        ['Account & security', 'Password, 2FA, passkeys and device management.', 'password security 2fa passkey device session', 'key'],
        ['Messaging', 'Messages, files, reactions, polls and search.', 'message file reaction poll search chat', 'message'],
        ['Voice & video', 'Microphone, camera, screen sharing and quality.', 'voice video microphone camera screen quality', 'video'],
        ['Communities', 'Roles, permissions, invites and moderation.', 'group community role permission invite moderation', 'users'],
        ['Settings', 'Notifications, themes, accessibility and language.', 'settings notification theme accessibility language', 'sliders']
    ]
};

function helpPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? { eye:'Yardım Merkezi', title:'Nasıl yardımcı olabiliriz?', lead:'Hesabından ses ayarlarına kadar aradığın yanıtı hızlıca bul.', placeholder:'Yardım makalelerinde ara…', explore:'Konuları keşfet', articles:'Popüler makaleler', view:'Makaleleri gör', none:'Aramana uygun bir konu bulamadık.', rows:[['Yeni bir cihazda nasıl giriş yaparım?','3 dk. okuma'],['İki adımlı doğrulamayı nasıl açarım?','5 dk. okuma'],['Ses kalitesini nasıl iyileştiririm?','4 dk. okuma'],['Bir toplulukta rolleri nasıl yönetirim?','6 dk. okuma']] } : { eye:'Help Center', title:'How can we help?', lead:'Find the right answer fast, from your account to voice settings.', placeholder:'Search help articles…', explore:'Explore topics', articles:'Popular articles', view:'View articles', none:'We could not find a topic matching your search.', rows:[['How do I sign in on a new device?','3 min read'],['How do I enable two-factor authentication?','5 min read'],['How can I improve voice quality?','4 min read'],['How do I manage roles in a community?','6 min read']] };
    const search = `<div class="help-search-wrap">${icons.search}<input class="help-search" id="help-search" type="search" placeholder="${t.placeholder}" aria-label="${t.placeholder}"></div>`;
    return `${pageHero(t.eye,t.title,t.lead,'',search)}<section class="section"><div class="container"><p class="eyebrow">${t.explore}</p><div class="help-grid" id="help-grid">${renderHelpCards('',t)}</div><div class="section-sm"><h2 class="section-title">${t.articles}</h2><div class="popular-list">${t.rows.map((row,index) => `<a class="article-row" href="/help#article-${index+1}"><strong>${row[0]}</strong><span>${row[1]} →</span></a>`).join('')}</div></div></div></section>`;
}

function renderHelpCards(query, labels) {
    const normalized = query.trim().toLocaleLowerCase(siteState.lang === 'tr' ? 'tr-TR' : 'en-US');
    const topics = helpTopics[siteState.lang].filter(item => !normalized || `${item[0]} ${item[1]} ${item[2]}`.toLocaleLowerCase().includes(normalized));
    if (!topics.length) return `<div class="no-results">${icons.search}<p>${labels.none}</p></div>`;
    return topics.map((item,index) => `<article class="help-card">${icons[item[3]]}<h3>${item[0]}</h3><p>${item[1]}</p><a href="/help#topic-${index+1}">${labels.view} →</a></article>`).join('');
}

function safetyPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? { eye:'Güvenlik Merkezi', title:'Bağlantıda kal. Kontrol sende kalsın.', lead:'AethroWire, güvenliği sonradan eklenen bir ayar değil, ürünün temeli olarak ele alır.', badge:'<strong>7/24</strong><span>güvenlik yaklaşımı</span>', cards:[['Hesabını koru','Passkey, 2FA ve güvenilir cihazlarla hesabını güçlendir.'],['Alanını yönet','Roller, izinler ve moderasyon araçlarıyla net sınırlar oluştur.'],['Bir şeyi bildir','Engelleme ve raporlama araçlarına konuşmanın içinden ulaş.']], principles:'Güvenlik ilkelerimiz', intro:'Veri minimizasyonu, şeffaf kontroller ve kullanıcı seçimi; ürün kararlarımızın üç sabit ölçütüdür.', checks:['Yalnızca hizmeti sunmak için gereken verileri işleme','Hassas işlemlerde yeniden doğrulama ve oturum görünürlüğü','Raporlama akışlarında açık durum ve anlaşılır geri bildirim'], cta:'Daha güvenli bir alan kur.', ctaLead:'Hesap güvenliği ayarlarını gözden geçir veya topluluk ilkelerini oku.', open:'Hesap ayarlarını aç', create:'İlkeleri oku' } : { eye:'Safety Center', title:'Stay connected. Stay in control.', lead:'AethroWire treats safety as the foundation of the product, not an add-on setting.', badge:'<strong>24/7</strong><span>safety mindset</span>', cards:[['Protect your account','Strengthen your account with passkeys, 2FA and trusted devices.'],['Manage your space','Set clear boundaries with roles, permissions and moderation tools.'],['Report a concern','Reach blocking and reporting tools from inside the conversation.']], principles:'Our safety principles', intro:'Data minimization, transparent controls and user choice are constant measures for our product decisions.', checks:['Process only the data needed to provide the service','Re-authentication for sensitive actions and clear session visibility','Clear status and understandable feedback in reporting flows'], cta:'Build a safer space.', ctaLead:'Review your account security or read the community guidelines.', open:'Open account settings', create:'Read guidelines' };
    return `${pageHero(t.eye,t.title,t.lead,t.badge)}<section class="section"><div class="container"><div class="safety-grid">${t.cards.map((item,index)=>`<article class="safety-card"><small>0${index+1}</small><h3>${item[0]}</h3><p>${item[1]}</p></article>`).join('')}</div></div></section><section class="section split-section"><div class="container split-grid"><div>${roomVisual()}</div><div><p class="eyebrow">${t.principles}</p><h2 class="section-title">${t.intro}</h2><ul class="check-list">${t.checks.map(i=>`<li>${icons.check}<span>${i}</span></li>`).join('')}</ul></div></div></section>${ctaBlock(t.cta,t.ctaLead,t.open,t.create).replace(`href="${webAppEntryPath()}"`,'href="/settings"').replace('href="/register"','href="/guidelines"')}`;
}

function statusPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? { eye:'Sistem durumu', title:'AethroWire servislerini izle.', lead:'API, gerçek zamanlı mesajlaşma ve medya servislerinin güncel durumunu buradan takip edebilirsin.', badge:'<strong id="uptime-badge">—</strong><span>canlı sunucu kontrolü</span>', status:'Durum kontrol ediliyor', time:'Son kontrol: şimdi', services:['Web uygulaması','API ve kimlik doğrulama','Gerçek zamanlı mesajlaşma','Medya ve dosya servisi'], history:'Geçmiş olaylar', historyBody:'Son 30 günde yayınlanmış bir servis olayı bulunmuyor.' } : { eye:'System status', title:'Monitor AethroWire services.', lead:'Track the current state of the API, real-time messaging and media services.', badge:'<strong id="uptime-badge">—</strong><span>live server check</span>', status:'Checking status', time:'Last checked: now', services:['Web application','API and authentication','Real-time messaging','Media and file service'], history:'Past incidents', historyBody:'No service incident has been published in the last 30 days.' };
    return `${pageHero(t.eye,t.title,t.lead,t.badge)}<section class="section"><div class="container"><div class="status-panel"><div class="status-top"><div class="status-label"><span class="status-dot" id="status-dot"></span><span id="status-copy">${t.status}</span></div><span class="status-time">${t.time}</span></div>${t.services.map((s,index)=>`<div class="service-row"><strong>${s}</strong><div class="service-bar" data-service="${index}"></div></div>`).join('')}</div><div class="section-sm"><p class="eyebrow">${t.history}</p><h2 class="section-title">${t.historyBody}</h2></div></div></section>`;
}

const legalDocs = {
    terms: {
        tr: { eye:'Yasal', title:'Kullanım Koşulları', lead:'AethroWire hizmetlerini kullanırken seninle aramızdaki temel kurallar.', sections:[['Koşulların kabulü','AethroWire hesabı oluşturarak veya hizmetlerimizi kullanarak bu koşulları kabul etmiş olursun. Koşulları kabul etmiyorsan hizmeti kullanmamalısın.'],['Hesabın','Hesabındaki bilgilerin doğru tutulmasından ve giriş bilgilerinin korunmasından sen sorumlusun. Yetkisiz kullanım şüphesi olduğunda güvenlik ayarlarından oturumlarını sonlandırmalı ve bize bildirmelisin.'],['Hizmetin kullanımı','Hizmeti yürürlükteki yasalara, Topluluk İlkelerine ve başkalarının haklarına uygun kullanmalısın. Kötüye kullanım, spam, zararlı yazılım dağıtımı ve güvenlik önlemlerini aşma girişimleri yasaktır.'],['İçerik ve haklar','Paylaştığın içerik üzerindeki hakların sana aittir. Hizmeti sunmak, depolamak ve iletmek için gerekli sınırlı teknik izni bize vermiş olursun. Başkalarının fikri haklarını ihlal eden içerik paylaşmamalısın.'],['Hizmet değişiklikleri','Özellikleri güvenlik, performans veya ürün geliştirme amacıyla değiştirebiliriz. Önemli değişiklikleri makul bir süre önce hizmet içinden ya da kayıtlı iletişim kanallarından duyururuz.'],['Hesabın sonlandırılması','Hesabını ayarlardan dondurabilir veya silebilirsin. Ağır ya da tekrarlanan ihlallerde hesabı sınırlandırabilir; mümkün olduğunda sebebi ve itiraz yolunu açıklarız.'],['Sorumluluk ve iletişim','Hizmet geliştirme aşamasında sunulur. Yasaların izin verdiği ölçüde dolaylı kayıplardan sorumlu olmayız. Soruların için legal@aethrowire.com adresine ulaşabilirsin.']] },
        en: { eye:'Legal', title:'Terms of Service', lead:'The basic rules between you and us when using AethroWire services.', sections:[['Accepting these terms','By creating an AethroWire account or using our services, you agree to these terms. If you do not agree, you should not use the service.'],['Your account','You are responsible for keeping account information accurate and protecting your credentials. If you suspect unauthorized use, end active sessions from security settings and notify us.'],['Using the service','Use the service in compliance with applicable law, the Community Guidelines and the rights of others. Abuse, spam, malware distribution and attempts to bypass security controls are prohibited.'],['Content and rights','You keep the rights to content you share. You give us the limited technical permission needed to host, store and transmit it as part of the service. Do not share content that infringes the rights of others.'],['Service changes','We may change features to improve security, performance or the product. We will provide reasonable notice of material changes through the service or registered contact channels.'],['Ending an account','You can deactivate or delete your account in settings. We may limit accounts for serious or repeated violations and, where possible, explain the reason and appeal path.'],['Liability and contact','The service is provided while under development. To the extent allowed by law, we are not responsible for indirect losses. Contact legal@aethrowire.com with questions.']] }
    },
    privacy: {
        tr: { eye:'Gizlilik', title:'Gizlilik Bildirimi', lead:'Hangi verileri neden işlediğimizi ve hangi kontrollere sahip olduğunu açıklar.', sections:[['Topladığımız bilgiler','Hesap bilgileri, profil tercihleri, cihaz ve oturum güvenliği verileri ile hizmeti sunmak için gereken mesajlaşma meta verilerini işleriz. Mesaj içeriği yalnızca hizmeti iletmek, saklamak ve güvenliğini sağlamak amacıyla kullanılır.'],['Verileri neden kullanıyoruz','Hizmeti çalıştırmak, hesabını güvene almak, kötüye kullanımı önlemek, destek sunmak ve izin verdiğinde deneyimi iyileştirmek için verileri kullanırız.'],['Hukuki dayanak ve tercihlerin','İşleme; sözleşmenin kurulması, güvenlik için meşru menfaat, yasal yükümlülük veya açık rızana dayanabilir. İsteğe bağlı analitik ve kişiselleştirme tercihlerini çerez ayarlarından değiştirebilirsin.'],['Paylaşım ve hizmet sağlayıcılar','Verileri satmayız. Barındırma, e-posta ve güvenlik gibi hizmetleri sunan sağlayıcılarla yalnızca görevleri için gerekli kapsamda ve koruyucu sözleşmeler altında paylaşabiliriz.'],['Saklama süreleri','Hesap verileri hesabın aktif olduğu sürece; güvenlik kayıtları ve yedekler ise sınırlı operasyonel veya yasal süreler boyunca saklanır. Süre sonunda veriler silinir ya da kimliksiz hale getirilir.'],['Hakların','Erişim, düzeltme, silme, taşıma ve belirli işlemlere itiraz haklarını kullanabilirsin. Hesap ayarlarını kullanabilir veya privacy@aethrowire.com adresine yazabilirsin.'],['Güvenlik ve çocuklar','Şifreleme, erişim kontrolü ve oturum izleme gibi önlemler kullanırız. AethroWire, ülken için dijital rıza yaşının altındaki çocuklara yönelik değildir.']] },
        en: { eye:'Privacy', title:'Privacy Notice', lead:'Explains which data we process, why we process it and the controls available to you.', sections:[['Information we collect','We process account information, profile preferences, device and session security data, and messaging metadata needed to provide the service. Message content is used only to deliver, store and secure the service.'],['Why we use data','We use data to operate the service, secure your account, prevent abuse, provide support and, with your permission, improve the experience.'],['Legal basis and choices','Processing may rely on performing our contract, legitimate security interests, legal obligations or your consent. Change optional analytics and personalization in cookie settings.'],['Sharing and service providers','We do not sell personal data. We may share only what is necessary with providers supporting hosting, email and security, under protective agreements.'],['Retention','Account data is kept while your account is active. Security logs and backups are kept for limited operational or legal periods, then deleted or de-identified.'],['Your rights','You may request access, correction, deletion, portability or object to certain processing. Use account settings or contact privacy@aethrowire.com.'],['Security and children','We use safeguards such as encryption, access control and session monitoring. AethroWire is not directed to children below the digital consent age in their country.']] }
    },
    cookies: {
        tr: { eye:'Gizlilik', title:'Çerez Politikası', lead:'Çerezlerin ve benzer depolama teknolojilerinin nasıl kullanıldığını açıklar.', sections:[['Çerez nedir?','Çerezler ve yerel depolama, tarayıcının tercihleri ve oturum bilgilerini sınırlı biçimde hatırlamasını sağlar. Bazıları hizmetin çalışması için zorunludur.'],['Zorunlu teknolojiler','Giriş oturumunu sürdürmek, güvenlik tercihlerini uygulamak, dolandırıcılığı önlemek ve dil seçimini hatırlamak için zorunlu depolama kullanırız. Bunlar kapatıldığında hizmetin temel bölümleri çalışmayabilir.'],['Analitik','İzin verdiğinde sayfa görüntüleme ve performans bilgilerini toplu olarak ölçebiliriz. Bu veriler hangi sayfaların iyileştirilmesi gerektiğini anlamamıza yardımcı olur.'],['Kişiselleştirme','Tema, dil ve görünüm gibi seçtiğin ayarları cihazında hatırlamak için yerel depolama kullanabiliriz.'],['Tercihlerini yönetme','Sayfanın altındaki Çerez ayarları bağlantısından isteğe bağlı kategorileri dilediğin zaman açıp kapatabilirsin. Tarayıcı ayarlarından tüm site verilerini de temizleyebilirsin.'],['Saklama ve güncellemeler','Oturum verileri çıkış yaptığında veya süresi dolduğunda; kalıcı tercihler ise silene kadar ya da belirlenen saklama süresi sonunda kaldırılır. Bu politika değiştiğinde güncelleme tarihini yenileriz.']] },
        en: { eye:'Privacy', title:'Cookie Policy', lead:'Explains how cookies and similar storage technologies are used.', sections:[['What are cookies?','Cookies and local storage let a browser remember limited preferences and session information. Some are essential for the service to work.'],['Essential technologies','We use essential storage to maintain sign-in, apply security preferences, prevent fraud and remember language. Core parts of the service may not work if these are disabled.'],['Analytics','With permission, we may measure page views and performance in aggregate. This helps us understand which pages need improvement.'],['Personalization','We may use local storage to remember settings you choose, such as theme, language and appearance.'],['Managing preferences','Use the Cookie settings link in the footer to turn optional categories on or off at any time. You can also clear all site data in browser settings.'],['Retention and updates','Session data is removed after sign-out or expiration. Persistent preferences remain until deletion or the end of a defined retention period. We update the date when this policy changes.']] }
    },
    guidelines: {
        tr: { eye:'Topluluk', title:'Topluluk İlkeleri', lead:'AethroWire’da güvenli, saygılı ve üretken alanlar kurmak için ortak standardımız.', sections:[['Birbirine saygı göster','Taciz, nefret söylemi, hedef gösterme, tehdit veya bir kişiyi kimliği üzerinden aşağılayan davranışlara izin verilmez. Tartışırken fikre odaklan, kişiye değil.'],['Güvenliği tehlikeye atma','Şiddet tehdidi, kendine zarar vermeyi teşvik, çocukların cinsel istismarı, insan ticareti veya gerçek dünyada tehlike oluşturabilecek içerikler yasaktır. Acil riskleri yerel acil yardım birimlerine bildir.'],['Mahremiyete dikkat et','Bir kişinin özel bilgilerini izni olmadan paylaşma. Hesap ele geçirme, kimlik avı, kötü amaçlı yazılım ve izinsiz erişim girişimleri yasaktır.'],['İçeriğin sana ait olsun','Telif, marka ve diğer fikri haklara saygı göster. Başkasının içeriğini paylaşma hakkın olduğundan emin ol.'],['Spam ve manipülasyon yapma','İstenmeyen toplu mesaj, yapay etkileşim, sahte hesap ağı, yanıltıcı bağlantı ve platform manipülasyonuna izin verilmez.'],['Yaptırım ve itiraz','İhlalin ağırlığına göre içerik kaldırma, özellik kısıtlama veya hesap kapatma uygulanabilir. Uygun olduğunda kararın sebebi ve itiraz yolu bildirilir.'],['Bize bildir','Bir mesajın bağlam menüsünden rapor gönderebilir veya safety@aethrowire.com adresine ulaşabilirsin. Acil tehlike durumunda önce yerel yetkililerle iletişime geç.']] },
        en: { eye:'Community', title:'Community Guidelines', lead:'Our shared standard for building safe, respectful and productive spaces on AethroWire.', sections:[['Treat people with respect','Harassment, hate speech, targeted abuse, threats or degrading people based on identity are not allowed. Debate ideas, not people.'],['Do not endanger safety','Threats of violence, promotion of self-harm, child sexual exploitation, trafficking or content creating real-world danger are prohibited. Report immediate risks to local emergency services.'],['Respect privacy','Do not share private information without permission. Account compromise, phishing, malware and unauthorized access attempts are prohibited.'],['Share content you have rights to','Respect copyright, trademarks and other intellectual property. Make sure you have the right to share another person’s content.'],['No spam or manipulation','Unsolicited bulk messages, artificial engagement, fake account networks, deceptive links and platform manipulation are not allowed.'],['Enforcement and appeals','Depending on severity, we may remove content, restrict features or close accounts. Where appropriate, we provide the reason and an appeal path.'],['Report a concern','Report from a message context menu or contact safety@aethrowire.com. For immediate danger, contact local authorities first.']] }
    }
};

function legalPage(type) {
    const doc = legalDocs[type][siteState.lang];
    const tr = siteState.lang === 'tr';
    const labels = tr ? { updated:'Son güncelleme: 22 Temmuz 2026', contents:'Bu sayfada', note:'Bu metin, ürünün mevcut özelliklerini açıklayan genel bir taslaktır; bulunduğun bölgedeki zorunlu tüketici haklarını sınırlamaz.' } : { updated:'Last updated: July 22, 2026', contents:'On this page', note:'This text is a general draft describing current product features and does not limit mandatory consumer rights in your region.' };
    return `${pageHero(doc.eye,doc.title,doc.lead)}<section class="section"><div class="container legal-layout"><aside class="legal-nav"><strong>${labels.contents}</strong>${doc.sections.map((s,i)=>`<a href="#section-${i+1}">${s[0]}</a>`).join('')}</aside><article class="legal-document"><span class="updated">${labels.updated}</span><div class="legal-note">${labels.note}</div>${doc.sections.map((s,i)=>`<section><h2 id="section-${i+1}">${i+1}. ${s[0]}</h2><p>${s[1]}</p></section>`).join('')}</article></div></section>`;
}

function notFoundPage() {
    const tr = siteState.lang === 'tr';
    return `${pageHero('404',tr ? 'Bu sayfa biraz uzaklaşmış.' : 'This page wandered off.',tr ? 'Aradığın bağlantı taşınmış veya artık mevcut olmayabilir.' : 'The link may have moved or may no longer exist.')}<section class="section"><div class="container center"><a class="btn btn-dark" href="/">${tr ? 'Ana sayfaya dön' : 'Back to home'} ${icons.arrow}</a></div></section>`;
}

function renderPage() {
    const page = document.getElementById('page');
    const routeMap = {
        '/': homePage,
        '/download': downloadPage,
        '/help': helpPage,
        '/safety': safetyPage,
        '/status': statusPage,
        '/terms': () => legalPage('terms'),
        '/privacy': () => legalPage('privacy'),
        '/cookies': () => legalPage('cookies'),
        '/guidelines': () => legalPage('guidelines')
    };
    page.innerHTML = (routeMap[siteState.route] || notFoundPage)();
    const titles = {
        '/': siteState.lang === 'tr' ? 'AethroWire — Birlikte kalmanın yeni yolu' : 'AethroWire — A new way to stay together',
        '/download': `AethroWire — ${siteState.lang === 'tr' ? 'İndir' : 'Download'}`,
        '/help': `AethroWire — ${siteState.lang === 'tr' ? 'Yardım Merkezi' : 'Help Center'}`,
        '/safety': `AethroWire — ${siteState.lang === 'tr' ? 'Güvenlik Merkezi' : 'Safety Center'}`,
        '/status': `AethroWire — ${siteState.lang === 'tr' ? 'Sistem Durumu' : 'System Status'}`,
        '/terms': `AethroWire — ${siteState.lang === 'tr' ? 'Kullanım Koşulları' : 'Terms of Service'}`,
        '/privacy': `AethroWire — ${siteState.lang === 'tr' ? 'Gizlilik' : 'Privacy'}`,
        '/cookies': `AethroWire — ${siteState.lang === 'tr' ? 'Çerezler' : 'Cookies'}`,
        '/guidelines': `AethroWire — ${siteState.lang === 'tr' ? 'Topluluk İlkeleri' : 'Community Guidelines'}`
    };
    document.title = titles[siteState.route] || 'AethroWire — 404';
    document.documentElement.lang = siteState.lang;
}

function cookieBanner() {
    if (localStorage.getItem('aethrowire:cookie-consent')) return;
    const t = copy[siteState.lang].cookie;
    document.getElementById('cookie-layer').innerHTML = `<div class="cookie-banner" role="dialog" aria-label="${t.title}"><div class="cookie-icon">${icons.cookie}</div><div class="cookie-copy"><strong>${t.title}</strong><p>${t.body}</p></div><div class="cookie-actions"><button class="btn btn-outline" data-cookie-manage>${t.manage}</button><button class="btn btn-primary" data-cookie-accept>${t.accept}</button></div></div>`;
}

function cookieModal() {
    const t = copy[siteState.lang].cookie;
    const saved = JSON.parse(localStorage.getItem('aethrowire:cookie-consent') || '{}');
    document.getElementById('cookie-layer').innerHTML = `<div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cookie-title"><div class="cookie-modal"><div class="modal-title-row"><h2 id="cookie-title">${t.modalTitle}</h2><button class="modal-close" data-modal-close aria-label="Kapat">×</button></div>
        <div class="preference-row"><div><strong>${t.essential}</strong><span>${t.essentialBody}</span></div><input class="switch" type="checkbox" checked disabled aria-label="${t.essential}"></div>
        <div class="preference-row"><div><strong>${t.analytics}</strong><span>${t.analyticsBody}</span></div><input class="switch" id="cookie-analytics" type="checkbox" ${saved.analytics ? 'checked' : ''} aria-label="${t.analytics}"></div>
        <div class="preference-row"><div><strong>${t.preferences}</strong><span>${t.preferencesBody}</span></div><input class="switch" id="cookie-preferences" type="checkbox" ${saved.preferences !== false ? 'checked' : ''} aria-label="${t.preferences}"></div>
        <div class="modal-actions"><button class="btn btn-dark" data-cookie-save>${t.save}</button></div></div></div>`;
}

function bindEvents() {
    document.getElementById('language-select')?.addEventListener('change', (event) => {
        siteState.lang = event.target.value;
        localStorage.setItem('aethrowire:site-language', siteState.lang);
        document.getElementById('cookie-layer').innerHTML = '';
        renderAll(true);
    });
    document.getElementById('menu-toggle')?.addEventListener('click', (event) => {
        const nav = document.getElementById('nav-links');
        const open = nav.classList.toggle('open');
        event.currentTarget.setAttribute('aria-expanded', String(open));
        document.body.classList.toggle('menu-open', open);
    });
    document.getElementById('help-search')?.addEventListener('input', (event) => {
        const tr = siteState.lang === 'tr';
        document.getElementById('help-grid').innerHTML = renderHelpCards(event.target.value, { view: tr ? 'Makaleleri gör' : 'View articles', none: tr ? 'Aramana uygun bir konu bulamadık.' : 'We could not find a topic matching your search.' });
    });
    document.querySelector('[data-cookie-accept]')?.addEventListener('click', () => {
        localStorage.setItem('aethrowire:cookie-consent', JSON.stringify({ essential:true, analytics:true, preferences:true, updatedAt:new Date().toISOString() }));
        document.getElementById('cookie-layer').innerHTML = '';
    });
    document.querySelectorAll('[data-cookie-manage], [data-cookie-settings]').forEach(button => button.addEventListener('click', (event) => { event.preventDefault(); cookieModal(); bindCookieModal(); }));
    if (siteState.route === '/status') checkStatus();
}

function bindCookieModal() {
    document.querySelector('[data-modal-close]')?.addEventListener('click', () => { document.getElementById('cookie-layer').innerHTML = ''; cookieBanner(); bindEvents(); });
    document.querySelector('[data-cookie-save]')?.addEventListener('click', () => {
        localStorage.setItem('aethrowire:cookie-consent', JSON.stringify({ essential:true, analytics:document.getElementById('cookie-analytics').checked, preferences:document.getElementById('cookie-preferences').checked, updatedAt:new Date().toISOString() }));
        document.getElementById('cookie-layer').innerHTML = '';
    });
}

async function checkStatus() {
    const text = document.getElementById('status-copy');
    const badge = document.getElementById('uptime-badge');
    const dot = document.getElementById('status-dot');
    try {
        const response = await fetch('/health', { cache: 'no-store' });
        if (!response.ok) throw new Error('Unavailable');
        text.textContent = siteState.lang === 'tr' ? 'Tüm sistemler çalışıyor' : 'All systems operational';
        badge.textContent = 'OK';
    } catch (_error) {
        text.textContent = siteState.lang === 'tr' ? 'Bazı sistemlere ulaşılamıyor' : 'Some systems are unreachable';
        badge.textContent = '—';
        dot.style.background = '#ff7c78';
        document.querySelectorAll('.service-bar').forEach(bar => { bar.style.opacity = '.35'; });
    }
}

function renderAll(showBanner = true) {
    document.body.classList.remove('menu-open');
    renderHeader();
    renderPage();
    renderFooter();
    if (showBanner) cookieBanner();
    bindEvents();
}

renderAll();
