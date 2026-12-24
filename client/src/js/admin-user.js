// The account window: everything about one person and every action on them.

const ROLE_LABELS = { user: 'Kullanıcı', 'read-only': 'İzleyici', support: 'Destek', moderator: 'Moderatör', admin: 'Yönetici', superadmin: 'Süper yönetici' };

function personChips(user) {
    return [
        user.role !== 'user' ? chip(ROLE_LABELS[user.role] || user.role, 'accent') : '',
        user.isBanned ? chip(user.bannedUntil ? `Yasaklı · ${dateTime(user.bannedUntil)}` : 'Yasaklı', 'bad') : '',
        user.mutedUntil ? chip(`Susturuldu · ${dateTime(user.mutedUntil)}`, 'warn') : '',
        !user.isActive && !user.isBanned ? chip('Hesap kapalı', 'warn') : '',
        user.riskScore >= 40 ? chip(`Risk ${user.riskScore}`, 'warn') : ''
    ].join('');
}

async function openUser(userId) {
    const path = `/admin/panel/people/${Number(userId)}`;
    const dialog = openDialog({ size: 'account', content: '<p class="empty">Yükleniyor…</p>' });
    let user = null;
    let tab = 'summary';

    const load = async () => {
        try {
            user = (await get(path)).data;
            draw();
        } catch (error) {
            dialog.body.innerHTML = `${empty(error.message)}<div class="dialog-foot"><button type="button" class="btn" data-close>Kapat</button></div>`;
        }
    };
    // After a change the window and the page behind it show the new state.
    const after = async (done) => {
        if (!(await done)) return;
        await load();
        refreshPage();
    };

    const pair = (label, value) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
    const tabs = {
        summary: ['Özet', () => `
            <div class="tiles compact">
                ${[['Özel ve grup mesajı', user.stats.messages], ['Sunucu mesajı', user.stats.serverMessages], ['Arkadaş', user.stats.friends], ['Grup', user.stats.groups]].map(([label, value]) => `<div class="tile"><span>${label}</span><strong>${num(value)}</strong></div>`).join('')}
            </div>
            <h3>Hesap</h3>
            <dl class="pairs">
                ${pair('Kullanıcı ID', `<code>${user.id}</code>`)}
                ${pair('E-posta', `${esc(user.email)} ${user.emailVerifiedAt ? chip('Doğrulandı', 'good') : chip('Doğrulanmadı', 'warn')}`)}
                ${pair('Kayıt tarihi', esc(dateTime(user.createdAt)))}
                ${pair('Son görülme', user.isOnline ? chip('Şu an çevrimiçi', 'good') : esc(dateTime(user.lastSeen)))}
                ${pair('Doğum tarihi', esc(dateOnly(user.birthDate)))}
                ${pair('Dil', esc(user.language || '—'))}
                ${pair('İki adımlı doğrulama', user.twoFactorEnabled ? chip('Açık', 'good') : 'Kapalı')}
                ${pair('Hatalı giriş', `${num(user.failedLogins)}${user.lockedUntil ? ` ${chip(`Kilitli · ${dateTime(user.lockedUntil)}`, 'bad')}` : ''}`)}
                ${pair('Bekleyen şifre sıfırlama', user.passwordResetPendingUntil ? `${esc(dateTime(user.passwordResetPendingUntil))} tarihine kadar` : 'Yok')}
                ${pair('Premium', user.premium ? `${esc(user.premium.plan)} · ${esc(dateOnly(user.premium.expiresAt))} tarihine kadar` : 'Yok')}
                ${pair('Rozetler', user.badges.map((badge) => chip(badge.name)).join('') || 'Yok')}
                ${pair('Risk puanı', `${num(user.risk.score)} / 100`)}
            </dl>
            ${user.bio ? `<h3>Hakkında</h3><p class="prose">${esc(user.bio)}</p>` : ''}
            <h3>Sunucular (${user.servers.length})</h3>
            <div class="chips">${user.servers.map((server) => chip(`${server.name}${server.role === 'owner' ? ' · sahibi' : ''}`)).join('') || '<span class="muted">Hiçbir sunucuda değil.</span>'}</div>`],
        devices: ['Cihaz ve IP', () => `
            <h3>IP adresleri</h3>
            ${table([
                { title: 'IP', cell: (row) => `<code>${esc(row.ip)}</code> ${row.isBanned ? chip('Yasaklı', 'bad') : ''}` },
                { title: 'Son kullanım', cell: (row) => when(row.lastActivity) },
                { title: 'Aynı IP’yi kullananlar', cell: (row) => row.sharedWith.map((other) => `<button type="button" class="link" data-user="${other.id}">@${esc(other.username)}</button>`).join(' ') || '<span class="muted">Yok</span>' },
                { title: '', right: true, cell: (row) => (row.isBanned || row.isProtected ? '' : `<button type="button" class="btn small" data-do="ban-ip" data-ip="${esc(row.ip)}">IP’yi yasakla</button>`) }
            ], user.ips, 'Kayıtlı IP yok.')}
            <h3>Oturumlar ve cihazlar</h3>
            ${table([
                { title: 'Cihaz', cell: (row) => `<span class="device">${icon(row.type === 'mobile' ? 'phone' : 'desktop')}<span><strong>${esc(row.os)}</strong><small>${esc([row.app, row.deviceName].filter(Boolean).join(' · '))}</small></span></span>` },
                { title: 'IP', cell: (row) => `<code>${esc(row.ip || '—')}</code>` },
                { title: 'Son etkinlik', cell: (row) => when(row.lastActivity) },
                { title: 'Durum', cell: (row) => (row.isActive ? chip('Açık', 'good') : chip('Kapalı')) },
                { title: '', right: true, cell: (row) => (row.isActive && user.canManage ? `<button type="button" class="btn small" data-do="close-session" data-id="${row.id}">Kapat</button>` : '') }
            ], user.sessions, 'Oturum yok.')}`],
        moderation: ['Moderasyon', () => `
            <h3>Hakkındaki raporlar (${user.reports.length})</h3>
            ${user.reports.map((report) => `<article class="entry"><header><strong>${esc(report.reason)}</strong>${chip(REPORT_STATUS[report.status]?.[0] || report.status, REPORT_STATUS[report.status]?.[1])}${when(report.createdAt)}</header><p>${esc(report.details || 'Açıklama yok.')}</p><small>Bildiren: @${esc(report.reporter?.username || '?')}</small></article>`).join('') || empty('Rapor yok.')}
            <h3>Uyarılar (${user.warnings.length})</h3>
            ${user.warnings.map((warning) => `<article class="entry"><header><strong>${esc(warning.title)}</strong>${chip(warning.isActive ? 'Açık' : 'Kapandı', warning.isActive ? 'warn' : '')}${when(warning.createdAt)}</header><p>${esc(warning.message)}</p></article>`).join('') || empty('Uyarı yok.')}
            <h3>Yönetici işlemleri</h3>
            <ul class="feed">${user.history.map((entry) => `<li class="feed-row"><div><strong>${esc(entry.actor?.displayName || 'Sistem')}</strong> ${esc(auditLabel(entry))}${auditDetail(entry) ? `<small>${esc(auditDetail(entry))}</small>` : ''}</div>${when(entry.createdAt)}</li>`).join('') || empty('İşlem yok.')}</ul>`],
        activity: ['Etkinlik', () => `<ul class="feed">${user.activity.map((entry) => `<li class="feed-row"><div>${esc(auditLabel(entry))}${entry.ip ? `<small>${esc(entry.ip)}</small>` : ''}</div>${when(entry.createdAt)}</li>`).join('') || empty('Kayıtlı etkinlik yok.')}</ul>`],
        notes: ['Notlar', () => `
            <p class="muted">Notları yalnızca yöneticiler görür.</p>
            <form class="inline-form" data-note><input name="body" maxlength="2000" placeholder="Not yaz…" aria-label="Not" required><button class="btn primary" type="submit">Ekle</button></form>
            ${user.notes.map((note) => `<article class="entry"><header><strong>${esc(note.author?.displayName || 'Yönetici')}</strong>${when(note.createdAt)}<button type="button" class="icon-btn" data-do="delete-note" data-id="${note.id}" aria-label="Notu sil">${icon('trash')}</button></header><p>${esc(note.body)}</p></article>`).join('') || empty('Henüz not yok.')}`]
    };

    const action = (name, iconName, label, tone = '') => `<button type="button" class="action ${tone}" data-do="${name}">${icon(iconName)}${esc(label)}</button>`;
    const verifyMail = () => (user.emailVerifiedAt ? '' : action('verify-mail', 'send', 'Doğrulama maili gönder'));
    const actionsHtml = () => {
        if (!user.canManage) {
            return `<p class="muted">${user.isSelf ? 'Bu senin hesabın.' : 'Bu hesap seninle aynı veya daha yüksek yetkide, işlem yapamazsın.'}</p>${user.isSelf ? `${action('edit', 'edit', 'Profili düzenle')}${action('badge', 'badge', 'Rozet ver')}${verifyMail()}` : ''}`;
        }
        return `
            <h4>İletişim</h4>
            ${action('contact', 'send', 'Mesaj gönder')}
            ${action('reset', 'key', 'Şifre sıfırlama maili')}
            ${verifyMail()}
            ${action('warn', 'alert', 'Uyarı gönder')}
            <h4>Hesap</h4>
            ${action('edit', 'edit', 'Profili düzenle')}
            ${action('email', 'send', 'E-postayı değiştir')}
            ${action('role', 'badge', 'Rolü değiştir')}
            ${action('premium', 'star', user.premium ? 'Premium süresini uzat' : 'Premium ver')}
            ${action('badge', 'badge', 'Rozet ver')}
            ${user.failedLogins || user.lockedUntil ? action('unlock', 'key', 'Giriş kilidini aç') : ''}
            ${user.twoFactorEnabled ? action('2fa', 'key', 'İki adımlı doğrulamayı kapat') : ''}
            <h4>Yaptırım</h4>
            ${user.mutedUntil ? action('unmute', 'mute', 'Susturmayı kaldır') : action('mute', 'mute', 'Sustur')}
            ${action('logout', 'logout', 'Tüm oturumları kapat')}
            ${user.isBanned ? action('unban', 'ban', 'Yasağı kaldır') : action('ban', 'ban', 'Yasakla', 'danger')}
            ${user.isBanned ? '' : action('active', 'ban', user.isActive ? 'Hesabı kapat' : 'Hesabı aç', user.isActive ? 'danger' : '')}`;
    };

    function draw() {
        dialog.body.innerHTML = `
            <aside class="account-side">
                <div class="account-id">${avatar(user, 72)}<h2>${esc(user.displayName)}</h2><p>@${esc(user.username)}${user.isVerified ? ` ${chip('Doğrulanmış', 'good')}` : ''}</p><div class="chips">${personChips(user)}</div></div>
                <div class="account-actions">${actionsHtml()}</div>
            </aside>
            <section class="account-main">
                <header class="account-head"><nav class="tabs" role="tablist">${Object.entries(tabs).map(([key, [label]]) => `<button type="button" role="tab" aria-selected="${key === tab}" data-tab="${key}">${esc(label)}</button>`).join('')}</nav><button type="button" class="icon-btn" data-close aria-label="Kapat">${icon('close')}</button></header>
                <div class="account-panel">${user.isBanned && user.banReason ? `<p class="notice">Yasak sebebi: ${esc(user.banReason)}</p>` : ''}${tabs[tab][1]()}</div>
            </section>`;
    }

    const durationField = (value) => ({ name: 'minutes', label: 'Süre', type: 'select', options: DURATIONS, value });
    const reason = { name: 'reason', label: 'Sebep', max: 255, placeholder: 'Kullanıcıya gösterilir' };
    const post = (suffix, body) => api('POST', `${path}${suffix}`, body || {});
    const handlers = {
        contact: () => formDialog({
            title: `${user.displayName} kişisine yaz`,
            submit: 'Gönder',
            fields: [
                { name: 'channel', label: 'Nasıl gitsin?', type: 'select', options: [['chat', 'Sohbet mesajı (AethroWire hesabından)'], ['notification', 'Uygulama bildirimi'], ['email', 'E-posta']] },
                { name: 'title', label: 'Başlık', max: 200, hint: 'Bildirim ve e-postada kullanılır.' },
                { name: 'message', label: 'Mesaj', type: 'textarea', rows: 6, max: 4000, required: true }
            ],
            onSubmit: (values) => post('/contact', values)
        }),
        reset: () => formDialog({
            title: 'Şifre sıfırlama maili',
            text: `${user.email} adresine sıfırlama kodu gönderilecek.`,
            submit: 'Maili gönder',
            fields: [{ name: 'revoke', label: 'Eski şifreyi hemen geçersiz yap', hint: 'Hesap çalındıysa kullan. Oturumları da kapanır, yeni şifre belirlemeden giremez.', type: 'check' }],
            onSubmit: (values) => post('/password-reset', values)
        }),
        'verify-mail': () => formDialog({ title: 'Doğrulama maili gönder', text: `${user.email} adresine doğrulama bağlantısı gönderilecek.`, submit: 'Gönder', onSubmit: () => post('/verification-mail') }),
        warn: () => formDialog({
            title: 'Uyarı gönder',
            submit: 'Gönder',
            fields: [{ name: 'title', label: 'Başlık', max: 120, required: true }, { name: 'message', label: 'Açıklama', type: 'textarea', max: 2000, required: true }, { name: 'severity', label: 'Önem', type: 'select', options: [['info', 'Bilgi'], ['warning', 'Uyarı'], ['critical', 'Kritik']], value: 'warning' }],
            onSubmit: (values) => post('/warnings', values)
        }),
        edit: () => formDialog({
            title: 'Profili düzenle',
            fields: [
                { name: 'displayName', label: 'Görünen ad', value: user.displayName, max: 100 },
                { name: 'username', label: 'Kullanıcı adı', value: user.username, max: 50 },
                { name: 'bio', label: 'Hakkında', type: 'textarea', value: user.bio, max: 1000 },
                { name: 'isVerified', label: 'Doğrulanmış hesap işareti', type: 'check', value: user.isVerified },
                ...(user.emailVerifiedAt ? [] : [{ name: 'emailVerified', label: 'E-postayı doğrulanmış say', type: 'check' }]),
                ...(user.avatarUrl ? [{ name: 'removeAvatar', label: 'Profil resmini kaldır', type: 'check' }] : []),
                ...(user.bannerUrl ? [{ name: 'removeBanner', label: 'Kapak resmini kaldır', type: 'check' }] : [])
            ],
            onSubmit: ({ username, ...values }) => api('PATCH', path, { ...values, ...(username !== user.username ? { username } : {}) })
        }),
        email: () => formDialog({ title: 'E-postayı değiştir', text: 'Şifre sıfırlama kodları yeni adrese gider.', fields: [{ name: 'email', label: 'Yeni e-posta', type: 'email', value: user.email, required: true }], onSubmit: (values) => api('PUT', `${path}/email`, values) }),
        role: () => formDialog({ title: 'Rolü değiştir', fields: [{ name: 'role', label: 'Rol', type: 'select', options: Object.entries(ROLE_LABELS), value: user.role, hint: 'Panele yalnızca yönetici ve süper yönetici girebilir.' }], onSubmit: (values) => api('PUT', `${path}/role`, values) }),
        premium: async () => {
            const plans = (await get('/premium/plans')).data.filter((plan) => plan.slug !== 'free');
            return formDialog({ title: 'Premium ver', submit: 'Ver', fields: [{ name: 'plan', label: 'Plan', type: 'select', options: plans.map((plan) => [plan.slug, plan.name]) }, { name: 'durationDays', label: 'Gün', type: 'number', min: 1, value: 30 }], onSubmit: (values) => api('POST', '/admin/premium/give', { ...values, username: user.username }) });
        },
        badge: async () => {
            const badges = (await get('/admin/badges')).data.filter((badge) => !user.badges.some((own) => own.id === badge.id));
            if (!badges.length) throw new Error('Verilebilecek başka rozet yok');
            return formDialog({ title: 'Rozet ver', submit: 'Ver', fields: [{ name: 'badge', label: 'Rozet', type: 'select', options: badges.map((badge) => [badge.id, badge.name]) }], onSubmit: (values) => api('POST', `/admin/badges/${values.badge}/grant`, { userIds: [user.id] }) });
        },
        unlock: () => run(() => post('/unlock')),
        '2fa': () => confirmDialog('İki adımlı doğrulamayı kapat', 'Hesap yalnızca şifreyle korunur. Kişinin gerçekten hesap sahibi olduğundan emin ol.', 'Kapat', () => post('/disable-2fa')),
        mute: () => formDialog({ title: 'Sustur', text: 'Bu sürede özel mesaj, grup ve sunucularda yazamaz.', submit: 'Sustur', fields: [{ ...durationField(60), options: DURATIONS.filter(([value]) => value) }, reason], onSubmit: (values) => post('/mute', { ...values, minutes: Number(values.minutes) }) }),
        unmute: () => run(() => post('/mute', { minutes: 0 })),
        ban: () => formDialog({ title: 'Yasakla', text: 'Oturumları hemen kapanır ve yasak bitene kadar giriş yapamaz.', submit: 'Yasakla', danger: true, fields: [durationField(0), reason], onSubmit: (values) => post('/ban', { ...values, minutes: Number(values.minutes) }) }),
        unban: () => run(() => post('/unban')),
        active: () => (user.isActive ? confirmDialog('Hesabı kapat', 'Oturumları kapanır ve sen açana kadar giriş yapamaz. Verileri silinmez.', 'Kapat', () => api('PUT', `${path}/active`, { active: false })) : run(() => api('PUT', `${path}/active`, { active: true }))),
        logout: () => confirmDialog('Tüm oturumları kapat', 'Bütün cihazlarda yeniden giriş yapması gerekir.', 'Kapat', () => api('DELETE', `${path}/sessions`)),
        'close-session': (button) => run(() => api('DELETE', `${path}/sessions/${button.dataset.id}`)),
        'ban-ip': (button) => ipBanDialog(button.dataset.ip),
        'delete-note': (button) => run(() => api('DELETE', `${path}/notes/${button.dataset.id}`))
    };

    dialog.body.addEventListener('click', async (event) => {
        const tabButton = event.target.closest('[data-tab]');
        if (tabButton) {
            tab = tabButton.dataset.tab;
            draw();
            dialog.body.querySelector(`[data-tab="${tab}"]`).focus();
            return;
        }
        const button = event.target.closest('[data-do]');
        if (!button) return;
        try {
            await after(handlers[button.dataset.do](button));
        } catch (error) {
            toast(error.message, 'bad');
        }
    });
    dialog.body.addEventListener('submit', (event) => {
        if (!event.target.matches('[data-note]')) return;
        event.preventDefault();
        after(run(() => post('/notes', { body: event.target.elements.body.value })));
    });
    await load();
}

function ipBanDialog(ip = '') {
    return formDialog({
        title: 'IP yasakla',
        text: 'Bu adresten kimse uygulamaya bağlanamaz. Ev, okul ve mobil ağlarda aynı IP’yi birçok kişi kullanabilir.',
        submit: 'Yasakla',
        danger: true,
        fields: [{ name: 'ip', label: 'IP adresi', value: ip, required: true }, { name: 'minutes', label: 'Süre', type: 'select', options: DURATIONS, value: 10080 }, { name: 'reason', label: 'Sebep', max: 255 }],
        onSubmit: (values) => api('POST', '/admin/panel/ip-bans', { ...values, minutes: Number(values.minutes) })
    });
}
