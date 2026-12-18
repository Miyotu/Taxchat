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
            summary: 'Mesajlaşma, arama ve topluluk uygulaması.',
            product: 'Ürün', company: 'Kaynaklar', policies: 'Politikalar',
            features: 'Özellikler', download: 'İndir', web: 'Web uygulaması', status: 'Sistem durumu',
            help: 'Yardım Merkezi', safety: 'Güvenlik Merkezi', guidelines: 'Topluluk İlkeleri', contact: 'İletişim',
            terms: 'Kullanım Koşulları', privacy: 'Gizlilik', cookies: 'Çerezler', settings: 'Çerez ayarları',
            register: 'Hesap oluştur', login: 'Giriş yap', copyright: '© 2026 AethroWire. Tüm hakları saklıdır.'
        },
        cookie: {
            title: 'Çerez tercihin', body: 'Sitenin çalışması için zorunlu çerezler kullanıyoruz. Diğerlerini açıp kapatmak sana kalmış.',
            accept: 'Tümünü kabul et', manage: 'Tercihleri yönet', modalTitle: 'Çerez tercihleri',
            essential: 'Zorunlu', essentialBody: 'Oturum, güvenlik ve temel sayfa işlevleri için gereklidir.',
            analytics: 'Analitik', analyticsBody: 'Sayfaların nasıl kullanıldığını anlamamıza yardımcı olur.',
            preferences: 'Kişiselleştirme', preferencesBody: 'Dil ve görünüm gibi tercihlerini hatırlar.', save: 'Tercihleri kaydet'
        }
    },
    en: {
        nav: { features: 'Features', download: 'Download', help: 'Help Center', safety: 'Safety', login: 'Log in', open: 'Open in browser' },
        footer: {
            summary: 'An app for messages, calls and communities.',
            product: 'Product', company: 'Resources', policies: 'Policies',
            features: 'Features', download: 'Download', web: 'Web app', status: 'System status',
            help: 'Help Center', safety: 'Safety Center', guidelines: 'Community Guidelines', contact: 'Contact',
            terms: 'Terms of Service', privacy: 'Privacy', cookies: 'Cookies', settings: 'Cookie settings',
            register: 'Create account', login: 'Log in', copyright: '© 2026 AethroWire. All rights reserved.'
        },
        cookie: {
            title: 'Your cookie choice', body: 'We use essential cookies to run the site. The rest are up to you.',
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
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14 0 18M12 3c-3 3.5-3 14 0 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 12l4 4L19 6"/></svg>',
    message: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 5h16v11H9l-5 4V5z"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 20v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 10a4 4 0 100-8 4 4 0 000 8zM22 20v-2a4 4 0 00-3-3.87M16 2.13a4 4 0 010 7.75"/></svg>',
    video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="14" height="14" rx="2"/><path d="M17 10l4-3v10l-4-3"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    mobile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M10 18h4"/></svg>',
    linux: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 16c-2 1-3 3-3 5h14c0-2-1-4-3-5M9 12c-1-4 0-9 3-9s4 5 3 9c0 4-1 6-3 6s-3-2-3-6z"/><path d="M8 12l-3 3M16 12l3 3"/></svg>',
    apple: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.8 12.9c0-2.5 2.1-3.7 2.2-3.8-1.2-1.8-3.1-2-3.8-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.3 2.5 1.3-.1 1.8-.8 3.4-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.2-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4zm-2.7-7.5c.7-.9 1.2-2.1 1.1-3.3-1.1 0-2.4.7-3.2 1.6-.7.8-1.3 2-1.2 3.2 1.2.1 2.5-.6 3.3-1.5z"/></svg>',
    windows: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5.1l7.3-1v7H3v-6zm8.3-1.2L21 2.5v8.6h-9.7V3.9zM3 12.1h7.3v7L3 18v-5.9zm8.3 0H21v8.6l-9.7-1.4v-7.2z"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h6a3 3 0 013 3v13a3 3 0 00-3-3H4V4zM20 4h-4a3 3 0 00-3 3v13a3 3 0 013-3h4V4z"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M15 8l2 2M17 6l2 2"/></svg>',
    sliders: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 18h16M4 12h16M8 3v6M16 9v6M10 15v6"/></svg>'
};

function brand() {
    return '<a class="brand" href="/"><img src="/web/img/logo.png" alt="" width="36" height="36"><span>AethroWire</span></a>';
}

function isCurrent(paths) {
    return paths.includes(siteState.route) ? ' aria-current="page"' : '';
}

function renderHeader() {
    const t = copy[siteState.lang].nav;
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
                <a class="nav-login" href="/login">${t.login}</a>
                <a class="btn btn-primary btn-small" href="${webAppEntryPath()}">${t.open}</a>
                <button class="menu-toggle" id="menu-toggle" aria-label="${siteState.lang === 'tr' ? 'Menü' : 'Menu'}" aria-controls="nav-links" aria-expanded="false">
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
        <div class="footer-brand">${brand()}<p>${t.summary}</p><div class="socials"><a href="https://github.com/Taxperia/AethroWire" target="_blank" rel="noopener noreferrer">GitHub</a><a href="mailto:support@aethrowire.com">support@aethrowire.com</a></div></div>
                <div class="footer-column"><h3>${t.product}</h3><a href="/#features">${t.features}</a><a href="/download">${t.download}</a><a href="${webAppEntryPath()}">${t.web}</a><a href="/status">${t.status}</a></div>
                <div class="footer-column"><h3>${t.company}</h3><a href="/help">${t.help}</a><a href="/safety">${t.safety}</a><a href="/guidelines">${t.guidelines}</a><a href="mailto:support@aethrowire.com">${t.contact}</a></div>
                <div class="footer-column"><h3>${t.policies}</h3><a href="/terms">${t.terms}</a><a href="/privacy">${t.privacy}</a><a href="/cookies">${t.cookies}</a><a href="#cookie-settings" data-cookie-settings>${t.settings}</a></div>
                
            </div>
            <div class="footer-bottom">${t.copyright}</div>
        </div>`;
}

function shot(name, alt, width, height, eager = false) {
    return `<picture><source media="(max-width: 700px)" srcset="/web/img/${name}-m.webp"><img class="shot" src="/web/img/${name}.webp" alt="${alt}" width="${width}" height="${height}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}></picture>`;
}

function homePage() {
    const t = siteState.lang === 'tr' ? {
        title: 'Mesajlaş, ara, birlikte takıl.',
        lead: 'Arkadaşlarınla birebir yazış, grup kur, sesli ve görüntülü konuş. Kalabalıksanız kendi sunucunuzu açın.',
        download: 'Windows için indir', open: 'Tarayıcıda aç',
        heroAlt: 'AethroWire’da Zeynep ile özel sohbet: solda kişisel sohbetler, sağda mesajlar ve gönderilen bir dosya',
        chatTitle: 'Yazmak istemezsen sesini gönder',
        chatBody: 'Özel sohbette mesajın yanında ses kaydı, fotoğraf ve dosya da gönder. Mesajlara tepki ver, yanıtla. Uzun hikâyeyse sohbetten çıkmadan sesli ya da görüntülü ara.',
        chatAlt: 'Elif ile bir sohbet: yazılı mesajlar ve bir ses kaydı',
        groupTitle: 'Planı grupta yapın',
        groupBody: 'Ev arkadaşların, halı saha ekibin, kuzenlerin için ayrı gruplar kur. Karar veremiyorsanız anket açın, yazmakla bitmiyorsa grubu topluca arayın.',
        groupAlt: 'Kamp ekibi grubu: gidilecek yer için bir anket ve altında mesajlar',
        voiceTitle: 'Odaya gir, kim varsa konuş',
        voiceBody: 'Sunucudaki ses kanallarında kimseyi aramana gerek yok. Kanala tıkla, içeridekilerle konuşmaya başla. İstersen kameranı aç veya ekranını paylaş.',
        voiceAlt: 'Salon adlı ses kanalı: dört kişi konuşuyor, Kerem satranç oyununu paylaşıyor',
        serverTitle: 'Kalabalıksanız sunucu kurun',
        serverBody: 'Kanalları konulara göre ayır, rolleri oluştur, kimin ne yapabileceğini seç. Arkadaşlarını davet bağlantısıyla çağır.',
        serverLink: 'Hesap aç ve sunucunu kur',
        serverAlt: 'Cuma Tayfası sunucusu: solda yazı ve ses kanalları, ortada sohbet, sağda üyeler',
        accountTitle: 'Hesabın senin kontrolünde',
        account: [
            ['Girişi güçlendir', 'İki adımlı doğrulamayı aç ya da şifre yerine geçiş anahtarı kullan.'],
            ['Cihazlarını gör', 'Hesabının açık olduğu cihazlara bak, tanımadığını çıkar.'],
            ['Rahatsız edeni engelle', 'Kişiyi profilinden engelle veya bize bildir.']
        ],
        safety: 'Güvenlik hakkında daha fazlası',
        cta: 'Arkadaşlarını çağır, başlayın.', ctaLead: 'Hesap açmak ücretsiz.', ctaCreate: 'Hesap oluştur'
    } : {
        title: 'Message, call, hang out.',
        lead: 'Message friends one to one, start a group, talk over voice and video. Got a bigger crowd? Open your own server.',
        download: 'Download for Windows', open: 'Open in browser',
        heroAlt: 'A private chat with Zeynep in AethroWire: personal chats on the left, messages and a sent file on the right',
        chatTitle: 'Don’t feel like typing? Send a voice message',
        chatBody: 'In a private chat you can send voice messages, photos and files as well as text. React and reply. If it’s a long story, start a voice or video call right from the chat.',
        chatAlt: 'A chat with Elif: text messages and a voice message',
        groupTitle: 'Make the plan in a group',
        groupBody: 'Keep separate groups for your flatmates, your football team and your cousins. Start a poll when nobody can decide, or call the whole group when typing takes too long.',
        groupAlt: 'A group called Kamp ekibi: a poll about where to go, with messages below it',
        voiceTitle: 'Walk in and talk to whoever’s there',
        voiceBody: 'You don’t have to ring anyone in a server’s voice channel. Click it and you’re talking. Turn on your camera or share your screen if you want to.',
        voiceAlt: 'A voice channel with four people, where Kerem is sharing a chess game',
        serverTitle: 'Bigger crowd? Set up a server',
        serverBody: 'Split channels by topic, create roles and choose who can do what. Bring your friends in with an invite link.',
        serverLink: 'Sign up and create a server',
        serverAlt: 'A server called Cuma Tayfası: text and voice channels on the left, the chat in the middle, members on the right',
        accountTitle: 'You stay in control of your account',
        account: [
            ['Lock down sign-in', 'Turn on two-step verification, or use a passkey instead of a password.'],
            ['See your devices', 'Check where your account is signed in and remove any device you don’t recognise.'],
            ['Block people', 'Block someone from their profile, or report them to us.']
        ],
        safety: 'More about safety',
        cta: 'Bring your friends and get started.', ctaLead: 'Creating an account is free.', ctaCreate: 'Create account'
    };

    return `
        <section class="hero"><div class="container">
            <h1>${t.title}</h1><p>${t.lead}</p>
            <div class="hero-actions"><a class="btn btn-light btn-large hero-download" href="/download/windows">${icons.windows} ${t.download}</a><a class="btn btn-deep btn-large" href="${webAppEntryPath()}">${t.open}</a></div>
            ${shot('chat', t.heroAlt, 2200, 1375, true)}
        </div></section>
        <section class="row" id="features"><div class="container row-grid">
            <div class="row-copy"><h2>${t.chatTitle}</h2><p>${t.chatBody}</p></div>${shot('dm', t.chatAlt, 1800, 1350)}
        </div></section>
        <section class="row row-tint"><div class="container row-grid row-flip">
            <div class="row-copy"><h2>${t.groupTitle}</h2><p>${t.groupBody}</p></div>${shot('group', t.groupAlt, 1800, 1350)}
        </div></section>
        <section class="row"><div class="container row-grid">
            <div class="row-copy"><h2>${t.serverTitle}</h2><p>${t.serverBody}</p><a class="row-link" href="/register">${t.serverLink}</a></div>${shot('server', t.serverAlt, 2200, 1375)}
        </div></section>
        <section class="row row-dark"><div class="container">
            <div class="row-head"><h2>${t.voiceTitle}</h2><p>${t.voiceBody}</p></div>${shot('voice', t.voiceAlt, 2200, 1375)}
        </div></section>
        <section class="row"><div class="container account">
            <div><h2>${t.accountTitle}</h2><a class="row-link" href="/safety">${t.safety}</a></div>
            <dl>${t.account.map((item) => `<div><dt>${item[0]}</dt><dd>${item[1]}</dd></div>`).join('')}</dl>
        </div></section>
        ${ctaBlock(t.cta, t.ctaLead, t.open, t.ctaCreate)}`;
}

function ctaBlock(title, lead, primary, secondary) {
    return `<section class="cta"><div class="container"><h2>${title}</h2><p>${lead}</p><div class="cta-actions"><a class="btn btn-light btn-large" href="${webAppEntryPath()}">${primary}</a><a class="btn btn-deep btn-large" href="/register">${secondary}</a></div></div></section>`;
}

function pageHero(title, lead, extra = '') {
    return `<section class="page-hero"><div class="container"><h1>${title}</h1><p>${lead}</p>${extra}</div></section>`;
}

function downloadPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? {
        title: 'Nerede olursan, sohbetin yanında.', lead: 'Masaüstü uygulamasını indir veya hiçbir şey kurmadan tarayıcıda devam et.', 
        primary: 'Windows için AethroWire', primaryBody: 'Daha hızlı başlangıç, masaüstü bildirimleri ve arka planda kesintisiz bağlantı.', download: 'Windows için indir', meta: ['Windows 10+', '64-bit', 'Otomatik güncelleme'],
        options: [['Web uygulaması', 'Kurulum gerektirmez. Modern bir tarayıcı yeterli.', 'Tarayıcıda aç'], ['macOS', 'Apple Silicon ve Intel için masaüstü deneyimi.', 'Sürümleri gör'], ['Linux', 'AppImage paketiyle hızlı kurulum.', 'Sürümleri gör'], ['iOS & Android', 'Mobil uygulamalar geliştirme aşamasında.', 'Yakında']],
        note: 'Kurumsal dağıtım veya eski sürümler için Yardım Merkezi’ndeki kurulum rehberine göz at.', cta: 'Kurulum beklemesin.', ctaLead: 'Web uygulamasını şimdi aç ve kaldığın yerden devam et.', open: 'Tarayıcıda aç', create: 'Hesap oluştur'
    } : {
        title: 'Your conversations, wherever you are.', lead: 'Download the desktop app or keep going in your browser without installing anything.', 
        primary: 'AethroWire for Windows', primaryBody: 'Faster startup, desktop notifications and an uninterrupted background connection.', download: 'Download for Windows', meta: ['Windows 10+', '64-bit', 'Auto updates'],
        options: [['Web app', 'No installation. A modern browser is all you need.', 'Open in browser'], ['macOS', 'Desktop experience for Apple Silicon and Intel.', 'View releases'], ['Linux', 'Quick installation with an AppImage package.', 'View releases'], ['iOS & Android', 'Mobile applications are currently in development.', 'Coming soon']],
        note: 'For enterprise deployment or older versions, see the installation guide in the Help Center.', cta: 'Skip the setup.', ctaLead: 'Open the web app now and continue where you left off.', open: 'Open in browser', create: 'Create account'
    };
    const iconList = [icons.globe, icons.apple, icons.linux, icons.mobile];
    return `${pageHero(t.title,t.lead)}<section class="section"><div class="container download-primary"><article class="platform-card"><div class="platform-logo">${icons.windows}</div><h2>${t.primary}</h2><p>${t.primaryBody}</p><a class="btn btn-primary" href="/download/windows">${icons.download} ${t.download}</a><div class="platform-meta">${t.meta.map(i => `<span>${i}</span>`).join('')}</div></article><div><div class="platforms" id="platforms">${t.options.map((item,index) => `<article class="platform-option">${iconList[index]}<h3>${item[0]}</h3><p>${item[1]}</p>${index === 0 ? `<a class="text-link" href="${webAppEntryPath()}">${item[2]} →</a>` : `<span class="text-link">${index === 3 ? item[2] : (tr ? 'Yakında' : 'Coming soon')}</span>`}</article>`).join('')}</div><div class="system-note">${icons.book}<span>${t.note}</span></div></div></div></section>${ctaBlock(t.cta,t.ctaLead,t.open,t.create)}`;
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
    const t = tr ? { title:'Nasıl yardımcı olabiliriz?', lead:'Hesabından ses ayarlarına kadar aradığın yanıtı hızlıca bul.', placeholder:'Yardım makalelerinde ara…', explore:'Konuları keşfet', articles:'Popüler makaleler', view:'Makaleleri gör', none:'Aramana uygun bir konu bulamadık.', rows:[['Yeni bir cihazda nasıl giriş yaparım?','3 dk. okuma'],['İki adımlı doğrulamayı nasıl açarım?','5 dk. okuma'],['Ses kalitesini nasıl iyileştiririm?','4 dk. okuma'],['Bir toplulukta rolleri nasıl yönetirim?','6 dk. okuma']] } : { title:'How can we help?', lead:'Find the right answer fast, from your account to voice settings.', placeholder:'Search help articles…', explore:'Explore topics', articles:'Popular articles', view:'View articles', none:'We could not find a topic matching your search.', rows:[['How do I sign in on a new device?','3 min read'],['How do I enable two-factor authentication?','5 min read'],['How can I improve voice quality?','4 min read'],['How do I manage roles in a community?','6 min read']] };
    const search = `<div class="help-search-wrap">${icons.search}<input class="help-search" id="help-search" type="search" placeholder="${t.placeholder}" aria-label="${t.placeholder}"></div>`;
    return `${pageHero(t.title,t.lead,search)}<section class="section"><div class="container"><h2 class="block-title">${t.explore}</h2><div class="help-grid" id="help-grid">${renderHelpCards('',t)}</div><div class="section-sm"><h2 class="block-title">${t.articles}</h2><div class="popular-list">${t.rows.map((row,index) => `<a class="article-row" href="/help#article-${index+1}"><strong>${row[0]}</strong><span>${row[1]} →</span></a>`).join('')}</div></div></div></section>`;
}

function renderHelpCards(query, labels) {
    const normalized = query.trim().toLocaleLowerCase(siteState.lang === 'tr' ? 'tr-TR' : 'en-US');
    const topics = helpTopics[siteState.lang].filter(item => !normalized || `${item[0]} ${item[1]} ${item[2]}`.toLocaleLowerCase().includes(normalized));
    if (!topics.length) return `<div class="no-results">${icons.search}<p>${labels.none}</p></div>`;
    return topics.map((item,index) => `<article class="help-card">${icons[item[3]]}<h3>${item[0]}</h3><p>${item[1]}</p><a href="/help#topic-${index+1}">${labels.view} →</a></article>`).join('');
}

function safetyPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? { title:'Bağlantıda kal. Kontrol sende kalsın.', lead:'AethroWire, güvenliği sonradan eklenen bir ayar değil, ürünün temeli olarak ele alır.', cards:[['Hesabını koru','Passkey, 2FA ve güvenilir cihazlarla hesabını güçlendir.'],['Alanını yönet','Roller, izinler ve moderasyon araçlarıyla net sınırlar oluştur.'],['Bir şeyi bildir','Engelleme ve raporlama araçlarına konuşmanın içinden ulaş.']], principles:'Güvenlik ilkelerimiz', intro:'Veri minimizasyonu, şeffaf kontroller ve kullanıcı seçimi; ürün kararlarımızın üç sabit ölçütüdür.', checks:['Yalnızca hizmeti sunmak için gereken verileri işleme','Hassas işlemlerde yeniden doğrulama ve oturum görünürlüğü','Raporlama akışlarında açık durum ve anlaşılır geri bildirim'], cta:'Daha güvenli bir alan kur.', ctaLead:'Hesap güvenliği ayarlarını gözden geçir veya topluluk ilkelerini oku.', open:'Hesap ayarlarını aç', create:'İlkeleri oku' } : { title:'Stay connected. Stay in control.', lead:'AethroWire treats safety as the foundation of the product, not an add-on setting.', cards:[['Protect your account','Strengthen your account with passkeys, 2FA and trusted devices.'],['Manage your space','Set clear boundaries with roles, permissions and moderation tools.'],['Report a concern','Reach blocking and reporting tools from inside the conversation.']], principles:'Our safety principles', intro:'Data minimization, transparent controls and user choice are constant measures for our product decisions.', checks:['Process only the data needed to provide the service','Re-authentication for sensitive actions and clear session visibility','Clear status and understandable feedback in reporting flows'], cta:'Build a safer space.', ctaLead:'Review your account security or read the community guidelines.', open:'Open account settings', create:'Read guidelines' };
    return `${pageHero(t.title,t.lead)}<section class="section"><div class="container"><div class="safety-grid">${t.cards.map((item,index)=>`<article class="safety-card"><h3>${item[0]}</h3><p>${item[1]}</p></article>`).join('')}</div></div></section><section class="section split-section"><div class="container split-grid">${shot('roles', '', 1700, 1181)}<div><h2 class="section-title">${t.principles}</h2><p class="section-lead">${t.intro}</p><ul class="check-list">${t.checks.map(i=>`<li>${icons.check}<span>${i}</span></li>`).join('')}</ul></div></div></section>${ctaBlock(t.cta,t.ctaLead,t.open,t.create).replace(`href="${webAppEntryPath()}"`,'href="/settings"').replace('href="/register"','href="/guidelines"')}`;
}

function statusPage() {
    const tr = siteState.lang === 'tr';
    const t = tr ? { title:'AethroWire servislerini izle.', lead:'API, gerçek zamanlı mesajlaşma ve medya servislerinin güncel durumunu buradan takip edebilirsin.', status:'Durum kontrol ediliyor', time:'Son kontrol: şimdi', services:['Web uygulaması','API ve kimlik doğrulama','Gerçek zamanlı mesajlaşma','Medya ve dosya servisi'], history:'Geçmiş olaylar', historyBody:'Son 30 günde yayınlanmış bir servis olayı bulunmuyor.' } : { title:'Monitor AethroWire services.', lead:'Track the current state of the API, real-time messaging and media services.', status:'Checking status', time:'Last checked: now', services:['Web application','API and authentication','Real-time messaging','Media and file service'], history:'Past incidents', historyBody:'No service incident has been published in the last 30 days.' };
    return `${pageHero(t.title,t.lead)}<section class="section"><div class="container"><div class="status-panel"><div class="status-top"><div class="status-label"><span class="status-dot" id="status-dot"></span><span id="status-copy">${t.status}</span></div><span class="status-time">${t.time}</span></div>${t.services.map((s,index)=>`<div class="service-row"><strong>${s}</strong><div class="service-bar" data-service="${index}"></div></div>`).join('')}</div><div class="section-sm"><h2 class="block-title">${t.history}</h2><p class="section-lead">${t.historyBody}</p></div></div></section>`;
}

const legalDocs = {
    terms: {
        tr: { title:'Kullanım Koşulları', lead:'AethroWire hizmetlerini kullanırken seninle aramızdaki temel kurallar.', sections:[['Koşulların kabulü','AethroWire hesabı oluşturarak veya hizmetlerimizi kullanarak bu koşulları kabul etmiş olursun. Koşulları kabul etmiyorsan hizmeti kullanmamalısın.'],['Hesabın','Hesabındaki bilgilerin doğru tutulmasından ve giriş bilgilerinin korunmasından sen sorumlusun. Yetkisiz kullanım şüphesi olduğunda güvenlik ayarlarından oturumlarını sonlandırmalı ve bize bildirmelisin.'],['Hizmetin kullanımı','Hizmeti yürürlükteki yasalara, Topluluk İlkelerine ve başkalarının haklarına uygun kullanmalısın. Kötüye kullanım, spam, zararlı yazılım dağıtımı ve güvenlik önlemlerini aşma girişimleri yasaktır.'],['İçerik ve haklar','Paylaştığın içerik üzerindeki hakların sana aittir. Hizmeti sunmak, depolamak ve iletmek için gerekli sınırlı teknik izni bize vermiş olursun. Başkalarının fikri haklarını ihlal eden içerik paylaşmamalısın.'],['Hizmet değişiklikleri','Özellikleri güvenlik, performans veya ürün geliştirme amacıyla değiştirebiliriz. Önemli değişiklikleri makul bir süre önce hizmet içinden ya da kayıtlı iletişim kanallarından duyururuz.'],['Hesabın sonlandırılması','Hesabını ayarlardan dondurabilir veya silebilirsin. Ağır ya da tekrarlanan ihlallerde hesabı sınırlandırabilir; mümkün olduğunda sebebi ve itiraz yolunu açıklarız.'],['Sorumluluk ve iletişim','Hizmet geliştirme aşamasında sunulur. Yasaların izin verdiği ölçüde dolaylı kayıplardan sorumlu olmayız. Soruların için legal@aethrowire.com adresine ulaşabilirsin.']] },
        en: { title:'Terms of Service', lead:'The basic rules between you and us when using AethroWire services.', sections:[['Accepting these terms','By creating an AethroWire account or using our services, you agree to these terms. If you do not agree, you should not use the service.'],['Your account','You are responsible for keeping account information accurate and protecting your credentials. If you suspect unauthorized use, end active sessions from security settings and notify us.'],['Using the service','Use the service in compliance with applicable law, the Community Guidelines and the rights of others. Abuse, spam, malware distribution and attempts to bypass security controls are prohibited.'],['Content and rights','You keep the rights to content you share. You give us the limited technical permission needed to host, store and transmit it as part of the service. Do not share content that infringes the rights of others.'],['Service changes','We may change features to improve security, performance or the product. We will provide reasonable notice of material changes through the service or registered contact channels.'],['Ending an account','You can deactivate or delete your account in settings. We may limit accounts for serious or repeated violations and, where possible, explain the reason and appeal path.'],['Liability and contact','The service is provided while under development. To the extent allowed by law, we are not responsible for indirect losses. Contact legal@aethrowire.com with questions.']] }
    },
    privacy: {
        tr: { title:'Gizlilik Bildirimi', lead:'Hangi verileri neden işlediğimizi ve hangi kontrollere sahip olduğunu açıklar.', sections:[['Topladığımız bilgiler','Hesap bilgileri, profil tercihleri, cihaz ve oturum güvenliği verileri ile hizmeti sunmak için gereken mesajlaşma meta verilerini işleriz. Mesaj içeriği yalnızca hizmeti iletmek, saklamak ve güvenliğini sağlamak amacıyla kullanılır.'],['Verileri neden kullanıyoruz','Hizmeti çalıştırmak, hesabını güvene almak, kötüye kullanımı önlemek, destek sunmak ve izin verdiğinde deneyimi iyileştirmek için verileri kullanırız.'],['Hukuki dayanak ve tercihlerin','İşleme; sözleşmenin kurulması, güvenlik için meşru menfaat, yasal yükümlülük veya açık rızana dayanabilir. İsteğe bağlı analitik ve kişiselleştirme tercihlerini çerez ayarlarından değiştirebilirsin.'],['Paylaşım ve hizmet sağlayıcılar','Verileri satmayız. Barındırma, e-posta ve güvenlik gibi hizmetleri sunan sağlayıcılarla yalnızca görevleri için gerekli kapsamda ve koruyucu sözleşmeler altında paylaşabiliriz.'],['Saklama süreleri','Hesap verileri hesabın aktif olduğu sürece; güvenlik kayıtları ve yedekler ise sınırlı operasyonel veya yasal süreler boyunca saklanır. Süre sonunda veriler silinir ya da kimliksiz hale getirilir.'],['Hakların','Erişim, düzeltme, silme, taşıma ve belirli işlemlere itiraz haklarını kullanabilirsin. Hesap ayarlarını kullanabilir veya privacy@aethrowire.com adresine yazabilirsin.'],['Güvenlik ve çocuklar','Şifreleme, erişim kontrolü ve oturum izleme gibi önlemler kullanırız. AethroWire, ülken için dijital rıza yaşının altındaki çocuklara yönelik değildir.']] },
        en: { title:'Privacy Notice', lead:'Explains which data we process, why we process it and the controls available to you.', sections:[['Information we collect','We process account information, profile preferences, device and session security data, and messaging metadata needed to provide the service. Message content is used only to deliver, store and secure the service.'],['Why we use data','We use data to operate the service, secure your account, prevent abuse, provide support and, with your permission, improve the experience.'],['Legal basis and choices','Processing may rely on performing our contract, legitimate security interests, legal obligations or your consent. Change optional analytics and personalization in cookie settings.'],['Sharing and service providers','We do not sell personal data. We may share only what is necessary with providers supporting hosting, email and security, under protective agreements.'],['Retention','Account data is kept while your account is active. Security logs and backups are kept for limited operational or legal periods, then deleted or de-identified.'],['Your rights','You may request access, correction, deletion, portability or object to certain processing. Use account settings or contact privacy@aethrowire.com.'],['Security and children','We use safeguards such as encryption, access control and session monitoring. AethroWire is not directed to children below the digital consent age in their country.']] }
    },
    cookies: {
        tr: { title:'Çerez Politikası', lead:'Çerezlerin ve benzer depolama teknolojilerinin nasıl kullanıldığını açıklar.', sections:[['Çerez nedir?','Çerezler ve yerel depolama, tarayıcının tercihleri ve oturum bilgilerini sınırlı biçimde hatırlamasını sağlar. Bazıları hizmetin çalışması için zorunludur.'],['Zorunlu teknolojiler','Giriş oturumunu sürdürmek, güvenlik tercihlerini uygulamak, dolandırıcılığı önlemek ve dil seçimini hatırlamak için zorunlu depolama kullanırız. Bunlar kapatıldığında hizmetin temel bölümleri çalışmayabilir.'],['Analitik','İzin verdiğinde sayfa görüntüleme ve performans bilgilerini toplu olarak ölçebiliriz. Bu veriler hangi sayfaların iyileştirilmesi gerektiğini anlamamıza yardımcı olur.'],['Kişiselleştirme','Tema, dil ve görünüm gibi seçtiğin ayarları cihazında hatırlamak için yerel depolama kullanabiliriz.'],['Tercihlerini yönetme','Sayfanın altındaki Çerez ayarları bağlantısından isteğe bağlı kategorileri dilediğin zaman açıp kapatabilirsin. Tarayıcı ayarlarından tüm site verilerini de temizleyebilirsin.'],['Saklama ve güncellemeler','Oturum verileri çıkış yaptığında veya süresi dolduğunda; kalıcı tercihler ise silene kadar ya da belirlenen saklama süresi sonunda kaldırılır. Bu politika değiştiğinde güncelleme tarihini yenileriz.']] },
        en: { title:'Cookie Policy', lead:'Explains how cookies and similar storage technologies are used.', sections:[['What are cookies?','Cookies and local storage let a browser remember limited preferences and session information. Some are essential for the service to work.'],['Essential technologies','We use essential storage to maintain sign-in, apply security preferences, prevent fraud and remember language. Core parts of the service may not work if these are disabled.'],['Analytics','With permission, we may measure page views and performance in aggregate. This helps us understand which pages need improvement.'],['Personalization','We may use local storage to remember settings you choose, such as theme, language and appearance.'],['Managing preferences','Use the Cookie settings link in the footer to turn optional categories on or off at any time. You can also clear all site data in browser settings.'],['Retention and updates','Session data is removed after sign-out or expiration. Persistent preferences remain until deletion or the end of a defined retention period. We update the date when this policy changes.']] }
    },
    guidelines: {
        tr: { title:'Topluluk İlkeleri', lead:'AethroWire’da güvenli, saygılı ve üretken alanlar kurmak için ortak standardımız.', sections:[['Birbirine saygı göster','Taciz, nefret söylemi, hedef gösterme, tehdit veya bir kişiyi kimliği üzerinden aşağılayan davranışlara izin verilmez. Tartışırken fikre odaklan, kişiye değil.'],['Güvenliği tehlikeye atma','Şiddet tehdidi, kendine zarar vermeyi teşvik, çocukların cinsel istismarı, insan ticareti veya gerçek dünyada tehlike oluşturabilecek içerikler yasaktır. Acil riskleri yerel acil yardım birimlerine bildir.'],['Mahremiyete dikkat et','Bir kişinin özel bilgilerini izni olmadan paylaşma. Hesap ele geçirme, kimlik avı, kötü amaçlı yazılım ve izinsiz erişim girişimleri yasaktır.'],['İçeriğin sana ait olsun','Telif, marka ve diğer fikri haklara saygı göster. Başkasının içeriğini paylaşma hakkın olduğundan emin ol.'],['Spam ve manipülasyon yapma','İstenmeyen toplu mesaj, yapay etkileşim, sahte hesap ağı, yanıltıcı bağlantı ve platform manipülasyonuna izin verilmez.'],['Yaptırım ve itiraz','İhlalin ağırlığına göre içerik kaldırma, özellik kısıtlama veya hesap kapatma uygulanabilir. Uygun olduğunda kararın sebebi ve itiraz yolu bildirilir.'],['Bize bildir','Bir mesajın bağlam menüsünden rapor gönderebilir veya safety@aethrowire.com adresine ulaşabilirsin. Acil tehlike durumunda önce yerel yetkililerle iletişime geç.']] },
        en: { title:'Community Guidelines', lead:'Our shared standard for building safe, respectful and productive spaces on AethroWire.', sections:[['Treat people with respect','Harassment, hate speech, targeted abuse, threats or degrading people based on identity are not allowed. Debate ideas, not people.'],['Do not endanger safety','Threats of violence, promotion of self-harm, child sexual exploitation, trafficking or content creating real-world danger are prohibited. Report immediate risks to local emergency services.'],['Respect privacy','Do not share private information without permission. Account compromise, phishing, malware and unauthorized access attempts are prohibited.'],['Share content you have rights to','Respect copyright, trademarks and other intellectual property. Make sure you have the right to share another person’s content.'],['No spam or manipulation','Unsolicited bulk messages, artificial engagement, fake account networks, deceptive links and platform manipulation are not allowed.'],['Enforcement and appeals','Depending on severity, we may remove content, restrict features or close accounts. Where appropriate, we provide the reason and an appeal path.'],['Report a concern','Report from a message context menu or contact safety@aethrowire.com. For immediate danger, contact local authorities first.']] }
    }
};

function legalPage(type) {
    const doc = legalDocs[type][siteState.lang];
    const tr = siteState.lang === 'tr';
    const labels = tr ? { updated:'Son güncelleme: 22 Temmuz 2026', contents:'Bu sayfada', note:'Bu metin, ürünün mevcut özelliklerini açıklayan genel bir taslaktır; bulunduğun bölgedeki zorunlu tüketici haklarını sınırlamaz.' } : { updated:'Last updated: July 22, 2026', contents:'On this page', note:'This text is a general draft describing current product features and does not limit mandatory consumer rights in your region.' };
    return `${pageHero(doc.title,doc.lead)}<section class="section"><div class="container legal-layout"><aside class="legal-nav"><strong>${labels.contents}</strong>${doc.sections.map((s,i)=>`<a href="#section-${i+1}">${s[0]}</a>`).join('')}</aside><article class="legal-document"><span class="updated">${labels.updated}</span><div class="legal-note">${labels.note}</div>${doc.sections.map((s,i)=>`<section><h2 id="section-${i+1}">${i+1}. ${s[0]}</h2><p>${s[1]}</p></section>`).join('')}</article></div></section>`;
}

function notFoundPage() {
    const tr = siteState.lang === 'tr';
    return `${pageHero(tr ? 'Bu sayfa biraz uzaklaşmış.' : 'This page wandered off.',tr ? 'Aradığın bağlantı taşınmış veya artık mevcut olmayabilir.' : 'The link may have moved or may no longer exist.')}<section class="section"><div class="container center"><a class="btn btn-dark" href="/">${tr ? 'Ana sayfaya dön' : 'Back to home'} ${icons.arrow}</a></div></section>`;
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
        '/': siteState.lang === 'tr' ? 'AethroWire — Mesajlaşma, arama ve sunucular' : 'AethroWire — Messages, calls and servers',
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
    document.getElementById('cookie-layer').innerHTML = `<div class="cookie-banner" role="dialog" aria-label="${t.title}"><div class="cookie-copy"><strong>${t.title}</strong><p>${t.body}</p></div><div class="cookie-actions"><button class="btn btn-plain" data-cookie-manage>${t.manage}</button><button class="btn btn-primary" data-cookie-accept>${t.accept}</button></div></div>`;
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
    document.getElementById('nav-links')?.addEventListener('click', (event) => {
        if (!event.target.closest('a')) return;
        event.currentTarget.classList.remove('open');
        document.getElementById('menu-toggle')?.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('menu-open');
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
    const dot = document.getElementById('status-dot');
    try {
        const response = await fetch('/health', { cache: 'no-store' });
        if (!response.ok) throw new Error('Unavailable');
        text.textContent = siteState.lang === 'tr' ? 'Tüm sistemler çalışıyor' : 'All systems operational';
    } catch (_error) {
        text.textContent = siteState.lang === 'tr' ? 'Bazı sistemlere ulaşılamıyor' : 'Some systems are unreachable';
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
