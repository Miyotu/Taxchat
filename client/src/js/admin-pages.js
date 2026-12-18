// Admin panel pages and menu. A page is { title, text, load(view) }: load fills the
// view, and view.on registers what its buttons ([data-do]) do.

const REPORT_STATUS = { open: ['Açık', 'bad'], reviewing: ['İnceleniyor', 'warn'], resolved: ['Çözüldü', 'good'], rejected: ['Reddedildi', ''] };
const MESSAGE_TYPES = { text: 'Metin', image: 'Resim', video: 'Video', audio: 'Ses', file: 'Dosya', gif: 'GIF', sticker: 'Çıkartma', poll: 'Anket', system: 'Sistem' };

// Search box, filter buttons and paging for the long lists.
async function listPage(view, { path, placeholder, filters, extra = '', columns, emptyText }) {
    const query = view.query;
    view.root.innerHTML = `
        <div class="toolbar">
            <label class="search">${icon('search')}<input type="search" value="${esc(query.search || '')}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></label>
            ${filters ? `<div class="segments" role="group">${filters.options.map(([value, label]) => `<button type="button" data-filter="${esc(value)}" aria-pressed="${(query[filters.name] || '') === value}">${esc(label)}</button>`).join('')}</div>` : ''}
            ${extra}
        </div><div class="card flush" data-list><p class="empty">Yükleniyor…</p></div>`;
    const list = view.root.querySelector('[data-list]');
    let latest = 0;
    const load = async () => {
        const turn = latest += 1;
        const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
        try {
            const result = await get(`${path}?${params}`);
            if (turn === latest && list.isConnected) list.innerHTML = table(columns, result.data, emptyText) + pager(result);
        } catch (error) {
            if (turn === latest) list.innerHTML = empty(error.message);
        }
    };
    let timer;
    view.root.querySelector('input[type="search"]').addEventListener('input', (event) => {
        clearTimeout(timer);
        timer = setTimeout(() => { query.search = event.target.value.trim(); query.page = ''; load(); }, 300);
    });
    view.root.querySelector('.toolbar').addEventListener('click', (event) => {
        const button = event.target.closest('[data-filter]');
        if (!button) return;
        query[filters.name] = button.dataset.filter;
        query.page = '';
        button.parentElement.querySelectorAll('button').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
        load();
    });
    view.root.querySelector('.toolbar').addEventListener('change', (event) => {
        if (!event.target.matches('select[name]')) return;
        query[event.target.name] = event.target.value;
        query.page = '';
        load();
    });
    list.addEventListener('click', (event) => {
        const button = event.target.closest('[data-page]');
        if (button) { query.page = button.dataset.page; load(); }
    });
    await load();
}

const section = (title, body, actions = '') => `<section class="card"><header class="card-head"><h2>${esc(title)}</h2>${actions}</header>${body}</section>`;
const addButton = (label, name = 'add') => `<button type="button" class="btn primary" data-do="${name}">${icon('plus')}${esc(label)}</button>`;

const PAGES = {
    overview: {
        title: 'Genel bakış',
        text: 'Uygulamanın bugünkü durumu ve ilgilenmen gerekenler.',
        async load(view) {
            const { data } = await get('/admin/panel/overview');
            const change = (now, before) => {
                if (!before) return now ? 'önceki 7 günde yoktu' : 'değişim yok';
                const percent = Math.round(((now - before) / before) * 100);
                return `${percent > 0 ? '▲' : percent < 0 ? '▼' : '='} %${Math.abs(percent)} önceki 7 güne göre`;
            };
            const tile = (label, value, note) => `<div class="tile"><span>${esc(label)}</span><strong>${num(value)}</strong><small>${esc(note)}</small></div>`;
            const todo = [
                ['reports', data.attention.openReports, 'açık rapor'], ['media', data.attention.flaggedMedia, 'işaretli medya'],
                ['people:muted', data.attention.muted, 'susturulmuş kullanıcı'], ['people:banned', data.attention.banned, 'yasaklı kullanıcı']
            ];
            const most = Math.max(...data.platforms.map((item) => item.count), 1);
            view.root.innerHTML = `
                <div class="tiles">
                    ${tile('Şu an çevrimiçi', data.users.online, `son 24 saatte ${num(data.users.activeDay)} kişi girdi`)}
                    ${tile('Toplam kullanıcı', data.users.total, `bugün ${num(data.users.newToday)} yeni kayıt`)}
                    ${tile('Yeni kayıt (7 gün)', data.users.newWeek, change(data.users.newWeek, data.users.newPrevious))}
                    ${tile('Mesaj (7 gün)', data.messages.week, change(data.messages.week, data.messages.previous))}
                </div>
                <div class="todo">${todo.map(([target, count, label]) => `<button type="button" data-go="${target}" class="${count && target.length < 8 ? 'hot' : ''}"><strong>${num(count)}</strong> ${label}</button>`).join('')}</div>
                <section class="card"><header class="card-head">
                    <div class="segments" role="group" data-metric>${[['messages', 'Mesaj'], ['writers', 'Yazan kişi'], ['signups', 'Yeni kayıt']].map(([key, label], index) => `<button type="button" data-key="${key}" aria-pressed="${!index}">${label}</button>`).join('')}</div>
                    <div class="segments" role="group" data-days>${[7, 30, 90].map((days) => `<button type="button" data-key="${days}" aria-pressed="${days === 30}">${days} gün</button>`).join('')}</div>
                </header><div class="chart" data-chart></div><details class="chart-table"><summary>Tablo olarak göster</summary><div data-table></div></details></section>
                <div class="columns" data-count="${data.risky.length ? 5 : 4}">
                    ${section('Bekleyen raporlar', `<ul class="feed">${data.reports.map((report) => `<li class="feed-row"><div>${person(report.target, report.reason)}</div>${when(report.createdAt)}</li>`).join('') || empty('Bekleyen rapor yok.')}</ul>`)}
                    ${section('Son kayıt olanlar', `<ul class="feed">${data.recentUsers.map((user) => `<li class="feed-row"><div>${person(user)}</div>${when(user.createdAt)}</li>`).join('')}</ul>`)}
                    ${section('Son yönetici işlemleri', `<ul class="feed">${data.actions.map((entry) => auditRow(entry)).join('') || empty('Henüz işlem yok.')}</ul>`)}
                    ${section('Cihazlar (son 30 gün)', data.platforms.length ? `<ul class="bars">${data.platforms.map((item) => `<li><span>${esc(item.name)}</span><i><b style="width:${(item.count / most) * 100}%"></b></i><strong>${num(item.count)}</strong></li>`).join('')}</ul>
                        <dl class="pairs two"><div><dt>Sunucu</dt><dd>${num(data.totals.servers)}</dd></div><div><dt>Grup</dt><dd>${num(data.totals.groups)}</dd></div><div><dt>Arama (7 gün)</dt><dd>${num(data.totals.calls)}</dd></div><div><dt>Premium üye</dt><dd>${num(data.totals.premium)}</dd></div></dl>` : empty('Henüz veri yok.'))}
                    ${data.risky.length ? section('Riskli hesaplar', `<ul class="feed">${data.risky.map((user) => `<li class="feed-row"><div>${person(user)}</div>${chip(`Risk ${user.riskScore}`, 'warn')}</li>`).join('')}</ul>`) : ''}
                </div>`;
            let metric = 'messages';
            let days = 30;
            let points = [];
            const labels = { messages: 'Mesaj', writers: 'Yazan kişi', signups: 'Yeni kayıt' };
            const draw = () => {
                const host = view.root.querySelector('[data-chart]');
                if (!host) return;
                lineChart(host, points.map((point) => ({ day: point.day, value: point[metric] })), labels[metric]);
                view.root.querySelector('[data-table]').innerHTML = table([{ title: 'Gün', cell: (row) => esc(dateOnly(`${row.day}T12:00:00`)) }, ...Object.entries(labels).map(([key, title]) => ({ title, right: true, cell: (row) => num(row[key]) }))], [...points].reverse());
            };
            const loadSeries = async () => {
                try {
                    points = (await get(`/admin/panel/series?days=${days}`)).data;
                    draw();
                } catch (error) {
                    toast(error.message, 'bad');
                }
            };
            const pick = (selector, apply) => view.root.querySelector(selector).addEventListener('click', (event) => {
                const button = event.target.closest('[data-key]');
                if (!button) return;
                button.parentElement.querySelectorAll('button').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
                apply(button.dataset.key);
            });
            pick('[data-metric]', (key) => { metric = key; draw(); });
            pick('[data-days]', (key) => { days = Number(key); loadSeries(); });
            view.onResize = draw;
            setBadge('reports', data.attention.openReports);
            setBadge('media', data.attention.flaggedMedia);
            await loadSeries();
        }
    },

    people: {
        title: 'Kullanıcılar',
        text: 'Bir kişiye tıklayınca tüm bilgileri ve işlemleri açılır.',
        load: (view) => listPage(view, {
            path: '/admin/panel/people',
            placeholder: 'Ad, e-posta, kullanıcı ID veya IP ara',
            filters: { name: 'filter', options: [['', 'Tümü'], ['online', 'Çevrimiçi'], ['new', 'Yeni'], ['muted', 'Susturulmuş'], ['banned', 'Yasaklı'], ['risky', 'Riskli'], ['staff', 'Ekip'], ['closed', 'Kapalı']] },
            extra: `<select name="sort" aria-label="Sıralama">${[['', 'En yeni'], ['seen', 'Son görülen'], ['old', 'En eski'], ['risk', 'Risk puanı'], ['name', 'Ada göre']].map(([value, label]) => `<option value="${value}"${(view.query.sort || '') === value ? ' selected' : ''}>${label}</option>`).join('')}</select>`,
            columns: [
                { title: 'Kullanıcı', cell: (user) => `<span class="with-dot${user.isOnline ? ' on' : ''}">${person(user)}</span>` },
                { title: 'E-posta', cell: (user) => esc(user.email) },
                { title: 'Durum', cell: (user) => personChips(user) || '<span class="muted">Normal</span>' },
                { title: 'Sistem', cell: (user) => (user.lastSession ? `${esc(user.lastSession.os)}<small class="sub">${esc(user.lastSession.app)}</small>` : '—') },
                { title: 'Son IP', cell: (user) => `<code>${esc(user.lastSession?.ip || '—')}</code>` },
                { title: 'Son görülme', cell: (user) => (user.isOnline ? 'çevrimiçi' : when(user.lastSeen)) },
                { title: 'Kayıt', cell: (user) => when(user.createdAt) }
            ],
            emptyText: 'Bu aramaya uyan kullanıcı yok.'
        })
    },

    servers: {
        title: 'Sunucular',
        text: 'Kullanıcıların kurduğu topluluk sunucuları.',
        load(view) {
            view.on({ open: (button) => openServerAdmin(button.dataset.id), rules: () => openGlobalRules('servers') });
            return listPage(view, {
                path: '/admin/panel/servers',
                placeholder: 'Sunucu adı ara',
                extra: `<button type="button" class="btn push" data-do="rules">${icon('filter')}Genel kurallar</button>`,
                columns: [
                    { title: 'Sunucu', cell: (row) => `<button type="button" class="person thing" data-do="open" data-id="${row.id}">${picture(row.iconUrl, row.name, 36)}<span><strong>${esc(row.name)}</strong><small>#${row.id}</small></span></button>` },
                    { title: 'Sahibi', cell: (row) => person(row.owner) },
                    { title: 'Durum', cell: (row) => `${row.frozen ? chip('Donduruldu', 'bad') : chip('Açık', 'good')}${row.verified ? chip('Onaylı', 'accent') : ''}` },
                    { title: 'Üye', right: true, cell: (row) => num(row.members) },
                    { title: 'Kanal', right: true, cell: (row) => num(row.channels) },
                    { title: 'Mesaj', right: true, cell: (row) => num(row.messages) },
                    { title: 'Kuruluş', cell: (row) => when(row.createdAt) },
                    { title: '', right: true, cell: (row) => `<button type="button" class="btn small" data-do="open" data-id="${row.id}">Yönet</button>` }
                ],
                emptyText: 'Sunucu yok.'
            });
        }
    },

    groups: {
        title: 'Gruplar',
        text: 'Grup sohbetleri, kuralları ve üyeleri.',
        load(view) {
            view.on({ open: (button) => openGroupAdmin(button.dataset.id), rules: () => openGlobalRules('groups') });
            return listPage(view, {
                path: '/admin/panel/groups',
                placeholder: 'Grup adı ara',
                filters: { name: 'filter', options: [['', 'Tümü'], ['active', 'Açık'], ['closed', 'Kapalı']] },
                extra: `<button type="button" class="btn push" data-do="rules">${icon('filter')}Genel kurallar</button>`,
                columns: [
                    { title: 'Grup', cell: (row) => `<button type="button" class="person thing" data-do="open" data-id="${row.id}">${picture(row.avatarUrl, row.name, 36)}<span><strong>${esc(row.name)}</strong><small>${esc(row.description || `#${row.id}`)}</small></span></button>` },
                    { title: 'Sahibi', cell: (row) => person(row.owner) },
                    { title: 'Durum', cell: (row) => (!row.isActive ? chip('Kapalı', 'warn') : row.frozen ? chip('Donduruldu', 'bad') : chip('Açık', 'good')) },
                    { title: 'Üye', right: true, cell: (row) => num(row.members) },
                    { title: 'Mesaj', right: true, cell: (row) => num(row.messages) },
                    { title: 'Kuruluş', cell: (row) => when(row.createdAt) },
                    { title: '', right: true, cell: (row) => `<button type="button" class="btn small" data-do="open" data-id="${row.id}">Yönet</button>` }
                ],
                emptyText: 'Grup yok.'
            });
        }
    },

    reports: {
        title: 'Raporlar',
        text: 'Kullanıcıların birbirini ve mesajları bildirmesi.',
        async load(view) {
            const status = view.query.status ?? 'open';
            const { data } = await get(`/admin/reports${status ? `?status=${status}` : ''}`);
            const user = (row) => (row ? { id: row.id, username: row.username, displayName: row.username, avatarUrl: row.avatar_url } : null);
            view.root.innerHTML = `<div class="toolbar"><div class="segments" role="group">${[['open', 'Açık'], ['reviewing', 'İnceleniyor'], ['resolved', 'Çözüldü'], ['rejected', 'Reddedildi'], ['', 'Tümü']].map(([value, label]) => `<button type="button" data-do="status" data-value="${value}" aria-pressed="${value === status}">${label}</button>`).join('')}</div></div>
                <div class="report-grid">${data.map((report) => `<article class="card report"><header>${person(user(report.target), 'bildirilen')}${chip(REPORT_STATUS[report.status]?.[0] || report.status, REPORT_STATUS[report.status]?.[1])}${when(report.createdAt)}</header>
                    <h3>${esc(report.reason)}</h3><p class="prose">${esc(report.details || 'Açıklama yazılmamış.')}</p>
                    <footer><span class="muted">Bildiren: ${report.reporter ? `<button type="button" class="link" data-user="${report.reporter.id}">@${esc(report.reporter.username)}</button>` : 'bilinmiyor'}</span>
                    ${[['reviewing', 'İncelemeye al'], ['resolved', 'Çözüldü'], ['rejected', 'Reddet'], ['open', 'Yeniden aç']].filter(([value]) => value !== report.status && (value !== 'open' || ['resolved', 'rejected'].includes(report.status)) && (value !== 'reviewing' || report.status === 'open')).map(([value, label]) => `<button type="button" class="btn small${value === 'resolved' ? ' primary' : ''}" data-do="set" data-id="${report.id}" data-value="${value}">${label}</button>`).join('')}</footer></article>`).join('') || `<div class="card">${empty('Bu durumda rapor yok.')}</div>`}</div>`;
            view.on({
                status: (button) => { view.query.status = button.dataset.value; refreshPage(); },
                set: async (button) => { if (await run(() => api('PATCH', `/admin/reports/${button.dataset.id}`, { status: button.dataset.value }))) refreshPage(); }
            });
        }
    },

    messages: {
        title: 'Mesaj inceleme',
        text: 'Gizlilik için liste kendiliğinden dolmaz; bir kullanıcı veya sohbet seçerek ara.',
        async load(view) {
            const { userId = '', conversationId = '', deleted = '' } = view.query;
            view.root.innerHTML = `<form class="toolbar" data-search><input name="userId" inputmode="numeric" placeholder="Kullanıcı ID" aria-label="Kullanıcı ID" value="${esc(userId)}"><input name="conversationId" inputmode="numeric" placeholder="Sohbet ID" aria-label="Sohbet ID" value="${esc(conversationId)}">
                <select name="deleted" aria-label="Silinenler">${[['', 'Silinmemiş'], ['all', 'Silinenler dahil'], ['only', 'Yalnızca silinenler']].map(([value, label]) => `<option value="${value}"${value === deleted ? ' selected' : ''}>${label}</option>`).join('')}</select><button class="btn primary" type="submit">Ara</button></form><div class="card flush" data-result>${empty('Aramak için kullanıcı veya sohbet ID gir.')}</div>`;
            view.root.querySelector('[data-search]').addEventListener('submit', (event) => {
                event.preventDefault();
                Object.assign(view.query, Object.fromEntries(new FormData(event.target)));
                refreshPage();
            });
            view.on({
                remove: (button) => confirmDialog('Mesaj silinsin mi?', 'Sohbette “silindi” olarak görünür, içeriği burada saklanır.', 'Sil', () => api('POST', `/admin/messages/${button.dataset.id}/delete`)).then((done) => done && refreshPage()),
                async edits(button) {
                    const edits = (await get(`/admin/messages/${button.dataset.id}/edits`)).data;
                    openDialog({ title: 'Düzenleme geçmişi', size: 'wide', content: edits.map((edit) => `<article class="entry"><header><strong>@${esc(edit.editor?.username || '?')}</strong>${when(edit.editedAt)}</header><p><del>${esc(edit.oldContent)}</del></p><p>${esc(edit.newContent)}</p></article>`).join('') || empty('Kayıtlı düzenleme yok.') });
                }
            });
            if (!userId && !conversationId) return;
            const params = new URLSearchParams({ limit: 200, ...(userId && { userId }), ...(conversationId && { conversationId }), ...(deleted === 'all' && { includeDeleted: 'true' }), ...(deleted === 'only' && { deletedOnly: 'true' }) });
            const { data } = await get(`/admin/messages?${params}`);
            view.root.querySelector('[data-result]').innerHTML = table([
                { title: 'Gönderen', cell: (row) => person(row.sender) },
                { title: 'Mesaj', cell: (row) => `<div class="prose clamp">${esc((row.isDeleted ? row.deletedContent : row.content) || row.fileName || '—')}</div>${row.isDeleted ? chip('Silindi', 'bad') : ''}${row.messageType !== 'text' ? chip(MESSAGE_TYPES[row.messageType] || row.messageType) : ''}` },
                { title: 'Sohbet', cell: (row) => `${row.conversation?.type === 'group' ? esc(row.conversation.name || 'Grup') : 'Özel'}<small class="sub">#${row.conversationId}</small>` },
                { title: 'Zaman', cell: (row) => when(row.createdAt) },
                { title: '', right: true, cell: (row) => `${row.isEdited ? `<button type="button" class="btn small" data-do="edits" data-id="${row.id}">Geçmiş</button> ` : ''}${row.isDeleted ? '' : `<button type="button" class="btn small danger" data-do="remove" data-id="${row.id}">Sil</button>`}` }
            ], data, 'Mesaj bulunamadı.');
        }
    },

    media: {
        title: 'Medya',
        text: 'İncelenmesi için işaretlenen dosyalar.',
        async load(view) {
            const all = view.query.status === 'all';
            const { data } = await get(`/admin/media?limit=100${all ? '' : '&status=flagged'}`);
            view.root.innerHTML = `<div class="toolbar"><div class="segments" role="group"><button type="button" data-do="scope" data-value="" aria-pressed="${!all}">İşaretlenenler</button><button type="button" data-do="scope" data-value="all" aria-pressed="${all}">Son gönderilenler</button></div></div>
                ${data.length ? `<div class="media-grid">${data.map((item) => {
                    const url = esc(mediaUrl(item.fileUrl));
                    const preview = ['image', 'sticker'].includes(item.messageType) ? `<img src="${url}" alt="" loading="lazy">` : item.messageType === 'video' ? `<video src="${url}" controls preload="metadata"></video>` : item.messageType === 'audio' ? `<audio src="${url}" controls preload="none"></audio>` : `<span>${icon('list')}${esc(item.fileName || 'Dosya')}</span>`;
                    const open = item.flag?.status === 'open';
                    return `<article class="card media"><div class="media-view">${preview}</div><div class="media-info">${item.sender ? person({ ...item.sender, displayName: item.sender.display_name }) : ''}<small class="muted">${esc(MESSAGE_TYPES[item.messageType] || item.messageType)} · ${bytes(item.fileSize)}</small>${open && item.flag.reason ? `<p>${esc(item.flag.reason)}</p>` : ''}
                        <footer>${open ? `<button type="button" class="btn small primary" data-do="review" data-id="${item.id}">Sorun yok</button>` : `<button type="button" class="btn small" data-do="flag" data-id="${item.id}">İşaretle</button>`}<button type="button" class="btn small danger" data-do="remove" data-id="${item.id}">Sil</button></footer></div></article>`;
                }).join('')}</div>` : `<div class="card">${empty(all ? 'Medya yok.' : 'İşaretlenmiş medya yok.')}</div>`}`;
            view.on({
                scope: (button) => { view.query.status = button.dataset.value; refreshPage(); },
                review: async (button) => { if (await run(() => api('POST', `/admin/media/${button.dataset.id}/review`))) refreshPage(); },
                flag: (button) => formDialog({ title: 'Medyayı işaretle', submit: 'İşaretle', fields: [{ name: 'reason', label: 'Sebep', max: 255 }], onSubmit: (values) => api('POST', `/admin/media/${button.dataset.id}/flag`, values) }).then((done) => done && refreshPage()),
                remove: (button) => confirmDialog('Mesaj silinsin mi?', 'Dosyanın bulunduğu mesaj sohbette “silindi” olarak görünür.', 'Sil', () => api('POST', `/admin/messages/${button.dataset.id}/delete`)).then((done) => done && refreshPage())
            });
        }
    },

    sessions: {
        title: 'Oturum ve IP',
        text: 'Kimin hangi cihazdan ve adresten bağlandığı, engellenen adresler.',
        async load(view) {
            const bans = (await get('/admin/panel/ip-bans')).data;
            const list = { ...view, root: document.createElement('div') };
            view.root.innerHTML = section('Yasaklı IP adresleri', table([
                { title: 'IP', cell: (row) => `<code>${esc(row.ip)}</code>` },
                { title: 'Sebep', cell: (row) => esc(row.reason || '—') },
                { title: 'Bitiş', cell: (row) => (row.isActive ? esc(row.expiresAt ? dateTime(row.expiresAt) : 'Süresiz') : chip('Süresi doldu')) },
                { title: 'Ekleyen', cell: (row) => esc(row.author?.displayName || '—') },
                { title: '', right: true, cell: (row) => `<button type="button" class="btn small" data-do="unban" data-id="${row.id}">Kaldır</button>` }
            ], bans, 'Yasaklı IP yok.'), addButton('IP yasakla'));
            view.root.appendChild(list.root);
            view.on({
                add: () => ipBanDialog().then((done) => done && refreshPage()),
                ban: (button) => ipBanDialog(button.dataset.ip).then((done) => done && refreshPage()),
                unban: async (button) => { if (await run(() => api('DELETE', `/admin/panel/ip-bans/${button.dataset.id}`))) refreshPage(); }
            });
            await listPage(list, {
                path: '/admin/panel/sessions',
                placeholder: 'Kullanıcı, IP veya cihaz ara',
                filters: { name: 'active', options: [['', 'Tümü'], ['true', 'Açık oturumlar']] },
                columns: [
                    { title: 'Kullanıcı', cell: (row) => person(row.user) },
                    { title: 'Cihaz', cell: (row) => `<span class="device">${icon(row.type === 'mobile' ? 'phone' : 'desktop')}<span><strong>${esc(row.os)}</strong><small>${esc(row.app)}</small></span></span>` },
                    { title: 'IP', cell: (row) => `<code>${esc(row.ip || '—')}</code>` },
                    { title: 'Son etkinlik', cell: (row) => when(row.lastActivity) },
                    { title: 'Durum', cell: (row) => (row.isActive ? chip('Açık', 'good') : chip('Kapalı')) },
                    { title: '', right: true, cell: (row) => (row.ip ? `<button type="button" class="btn small" data-do="ban" data-ip="${esc(row.ip)}">IP’yi yasakla</button>` : '') }
                ],
                emptyText: 'Oturum yok.'
            });
        }
    },

    filters: {
        title: 'İçerik filtreleri',
        text: 'Özel mesaj ve gruplarda yasaklı kelimeler: mesaj engellenir ya da yalnızca işaretlenir.',
        async load(view) {
            const { data } = await get('/admin/content-filters');
            view.root.innerHTML = section('Filtreler', table([
                { title: 'Kelime veya desen', cell: (row) => `<code>${esc(row.pattern)}</code>` },
                { title: 'Tür', cell: (row) => (row.filter_type === 'regex' ? 'Regex' : 'Kelime') },
                { title: 'Ne olsun', cell: (row) => (row.action_type === 'block' ? chip('Engelle', 'bad') : chip('İşaretle', 'warn')) },
                { title: '', right: true, cell: (row) => `<button type="button" class="btn small" data-do="remove" data-id="${row.id}">Sil</button>` }
            ], data, 'Filtre yok.'), addButton('Filtre ekle'));
            view.on({
                add: () => formDialog({ title: 'Filtre ekle', submit: 'Ekle', fields: [{ name: 'pattern', label: 'Kelime veya desen', required: true }, { name: 'actionType', label: 'Ne olsun', type: 'select', options: [['block', 'Mesajı engelle'], ['flag', 'Yalnızca işaretle']] }, { name: 'filterType', label: 'Tür', type: 'select', options: [['keyword', 'Kelime'], ['regex', 'Regex (ileri düzey)']] }, { name: 'caseSensitive', label: 'Büyük/küçük harf duyarlı', type: 'check' }], onSubmit: (values) => api('POST', '/admin/content-filters', values) }).then((done) => done && refreshPage()),
                remove: async (button) => { if (await run(() => api('DELETE', `/admin/content-filters/${button.dataset.id}`))) refreshPage(); }
            });
        }
    },

    announcements: {
        title: 'Duyurular',
        text: 'Herkese bildirim gönder, kaç kişinin okuduğunu gör.',
        async load(view) {
            const { data } = await get('/admin/announcements');
            view.root.innerHTML = section('Gönderilen duyurular', data.map((item) => `<article class="entry"><header><strong>${esc(item.title)}</strong>${when(item.createdAt)}</header><p>${esc(item.body)}</p><footer><span class="muted">${num(item.readCount)} / ${num(item.totalRecipients)} kişi okudu</span><button type="button" class="btn small" data-do="reads" data-id="${item.id}">Kim okudu?</button></footer></article>`).join('') || empty('Henüz duyuru yok.'), addButton('Yeni duyuru'));
            view.on({
                add: () => formDialog({ title: 'Yeni duyuru', text: 'Tüm kullanıcılara bildirim olarak gider ve geri alınamaz.', submit: 'Herkese gönder', fields: [{ name: 'title', label: 'Başlık', max: 200, required: true }, { name: 'body', label: 'İçerik', type: 'textarea', rows: 6, required: true }], onSubmit: (values) => api('POST', '/admin/notifications', { ...values, broadcast: true }) }).then((done) => done && refreshPage()),
                async reads(button) {
                    const reads = (await get(`/admin/announcements/${button.dataset.id}/reads`)).data.filter((row) => row.user);
                    openDialog({ title: 'Okunma durumu', size: 'wide', content: table([{ title: 'Kullanıcı', cell: (row) => person({ ...row.user, displayName: row.user.display_name }) }, { title: 'Durum', cell: (row) => (row.isRead ? chip('Okudu', 'good') : 'Okumadı') }, { title: 'Zaman', cell: (row) => when(row.readAt) }], reads, 'Alıcı yok.') });
                }
            });
        }
    },

    warnings: {
        title: 'Uyarılar',
        text: 'Kullanıcılara gönderilen uyarılar. Yeni uyarıyı kişinin penceresinden gönderirsin.',
        async load(view) {
            const { data } = await get('/admin/warnings');
            view.root.innerHTML = `<div class="card flush">${table([
                { title: 'Kullanıcı', cell: (row) => `<button type="button" class="link" data-user="${row.user_id}">#${row.user_id}</button>` },
                { title: 'Uyarı', cell: (row) => `<strong>${esc(row.title)}</strong><small class="sub">${esc(row.message)}</small>` },
                { title: 'Önem', cell: (row) => chip({ info: 'Bilgi', warning: 'Uyarı', critical: 'Kritik' }[row.severity] || row.severity, row.severity === 'critical' ? 'bad' : row.severity === 'warning' ? 'warn' : '') },
                { title: 'Durum', cell: (row) => (row.is_active ? 'Açık' : 'Kapandı') },
                { title: 'Tarih', cell: (row) => when(row.created_at) },
                { title: '', right: true, cell: (row) => (row.is_active ? `<button type="button" class="btn small" data-do="dismiss" data-id="${row.id}">Kapat</button>` : '') }
            ], data, 'Uyarı yok.')}</div>`;
            view.on({ dismiss: async (button) => { if (await run(() => api('POST', `/admin/warnings/${button.dataset.id}/dismiss`))) refreshPage(); } });
        }
    },

    badges: {
        title: 'Rozetler',
        text: 'Profilde görünen rozetler ve sahipleri.',
        async load(view) {
            const { data, rarities } = await get('/admin/badges');
            view.root.innerHTML = `<div class="toolbar end">${addButton('Rozet oluştur')}</div><div class="badge-grid">${data.map((badge) => `<article class="card badge-card" style="--rarity:${esc(badge.rarityColor)}"><header><div class="badge-art">${badgeArt(badge)}</div><span class="rarity-tag">${esc(badge.rarityLabel)}</span></header><h3>${esc(badge.name)}</h3><p>${esc(badge.description || 'Açıklama yok.')}</p>
                <small class="muted">${num(badge.holderCount)} kişide · ${badge.autoRule === 'register_before' ? (badge.autoUntil ? `${esc(dateTime(badge.autoUntil))} tarihine kadar kayıt olanlara otomatik` : 'kayıt olan herkese otomatik') : 'elle verilir'}</small>${badge.isActive ? '' : chip('Pasif', 'warn')}
                <footer><button type="button" class="btn small primary" data-do="holders" data-id="${badge.id}">Ver / sahipler</button><button type="button" class="btn small" data-do="edit" data-id="${badge.id}">Düzenle</button><button type="button" class="btn small danger" data-do="remove" data-id="${badge.id}">Sil</button></footer></article>`).join('') || empty('Rozet yok.')}</div>`;
            const find = (button) => data.find((badge) => badge.id === Number(button.dataset.id));
            const edit = (badge) => badgeEditor(badge, rarities).then((done) => done && refreshPage());
            view.on({
                add: () => edit(null),
                edit: (button) => edit(find(button)),
                remove: (button) => confirmDialog(`“${find(button).name}” silinsin mi?`, `${num(find(button).holderCount)} kişinin profilinden de kalkar. Geri alınamaz.`, 'Sil', () => api('DELETE', `/admin/badges/${button.dataset.id}`)).then((done) => done && refreshPage()),
                holders(button) {
                    const badge = find(button);
                    const dialog = openDialog({ title: badge.name, size: 'wide', onClose: refreshPage, content: '<form class="inline-form"><input name="usernames" placeholder="Kullanıcı adı veya görünen ad (birden fazlasını virgülle ayır)" aria-label="Kullanıcı adı veya görünen ad" required><button class="btn primary" type="submit">Rozeti ver</button></form><div data-holders></div>' });
                    const draw = async () => {
                        const { data: holders } = await get(`/admin/badges/${badge.id}/users`);
                        dialog.body.querySelector('[data-holders]').innerHTML = `<h3>${num(holders.total)} kişi</h3>${table([{ title: 'Kullanıcı', cell: (row) => person(row) }, { title: 'Nasıl', cell: (row) => (row.grantedBy ? 'Yönetici verdi' : 'Otomatik') }, { title: 'Tarih', cell: (row) => when(row.grantedAt) }, { title: '', right: true, cell: (row) => `<button type="button" class="btn small" data-revoke="${row.id}">Geri al</button>` }], holders.users, 'Bu rozet kimsede yok.')}`;
                    };
                    dialog.body.addEventListener('submit', async (event) => {
                        event.preventDefault();
                        if (await run(() => api('POST', `/admin/badges/${badge.id}/grant`, { usernames: event.target.elements.usernames.value }))) { event.target.reset(); draw(); }
                    });
                    dialog.body.addEventListener('click', async (event) => {
                        const target = event.target.closest('[data-revoke]');
                        if (target && await run(() => api('DELETE', `/admin/badges/${badge.id}/users/${target.dataset.revoke}`))) draw();
                    });
                    return draw();
                }
            });
        }
    },

    premium: {
        title: 'Premium',
        text: 'Üyelikler ve hediye kodları.',
        async load(view) {
            const [subscriptions, codes, plans] = await Promise.all([get('/admin/premium/subscriptions'), get('/admin/premium/codes'), get('/premium/plans')]);
            const options = plans.data.filter((plan) => plan.slug !== 'free').map((plan) => [plan.slug, plan.name]);
            view.root.innerHTML = section('Üyelikler', table([
                { title: 'Kullanıcı', cell: (row) => person(row.user) },
                { title: 'Plan', cell: (row) => esc(row.plan?.name || '—') },
                { title: 'Bitiş', cell: (row) => `${esc(dateOnly(row.expiresAt))}<small class="sub">${num(row.daysRemaining)} gün kaldı</small>` },
                { title: '', right: true, cell: (row) => (row.user ? `<button type="button" class="btn small" data-do="take" data-username="${esc(row.user.username)}">Premiumu al</button>` : '') }
            ], subscriptions.data, 'Premium üye yok.'), addButton('Premium ver', 'give')) + section('Kodlar', table([
                { title: 'Kod', cell: (row) => `<code>${esc(row.code)}</code>${row.note ? `<small class="sub">${esc(row.note)}</small>` : ''}` },
                { title: 'Plan', cell: (row) => `${esc(row.plan?.name || '—')} · ${num(row.durationDays)} gün` },
                { title: 'Kullanım', cell: (row) => `${num(row.redeemedCount)} / ${num(row.maxRedemptions)}` },
                { title: 'Son tarih', cell: (row) => esc(row.expiresAt ? dateOnly(row.expiresAt) : 'Yok') },
                { title: 'Durum', cell: (row) => (row.isActive ? chip('Açık', 'good') : chip('Kapalı')) },
                { title: '', right: true, cell: (row) => `<button type="button" class="btn small" data-do="toggle" data-id="${row.id}" data-active="${row.isActive}">${row.isActive ? 'Kapat' : 'Aç'}</button>` }
            ], codes.data, 'Kod yok.'), addButton('Kod oluştur', 'code'));
            const done = (result) => result && refreshPage();
            const common = [{ name: 'plan', label: 'Plan', type: 'select', options }, { name: 'durationDays', label: 'Gün', type: 'number', min: 1, value: 30 }];
            view.on({
                give: () => formDialog({ title: 'Premium ver', submit: 'Ver', fields: [{ name: 'username', label: 'Kullanıcı adı veya e-posta', required: true }, ...common], onSubmit: (values) => api('POST', '/admin/premium/give', values) }).then(done),
                take: (button) => confirmDialog('Premium alınsın mı?', `@${button.dataset.username} premium özelliklerini hemen kaybeder.`, 'Premiumu al', () => api('POST', '/admin/premium/remove', { username: button.dataset.username })).then(done),
                code: () => formDialog({ title: 'Kod oluştur', submit: 'Oluştur', fields: [...common, { name: 'maxRedemptions', label: 'Kaç kişi kullanabilir', type: 'number', min: 1, value: 1 }, { name: 'customCode', label: 'Özel kod', hint: 'Boş bırakırsan rastgele oluşturulur.' }, { name: 'expiresAt', label: 'Son kullanma', type: 'date' }, { name: 'note', label: 'Not' }], onSubmit: (values) => api('POST', '/admin/premium/codes', Object.fromEntries(Object.entries(values).filter(([, value]) => value))) }).then(done),
                toggle: async (button) => done(await run(() => api('PATCH', `/admin/premium/codes/${button.dataset.id}`, { isActive: button.dataset.active !== 'true' })))
            });
        }
    },

    expressions: {
        title: 'Emoji ve çıkartma',
        text: 'Uygulamanın tamamında kullanılabilen özel ifadeler.',
        async load(view) {
            const KEYS = { emoji: 'chat.customEmojis', sticker: 'chat.customStickers' };
            const settings = (await get('/admin/system-settings')).data;
            const read = (key) => {
                try {
                    const list = JSON.parse(settings.find((item) => item.setting_key === key)?.setting_value || '[]');
                    return Array.isArray(list) ? list : [];
                } catch (_error) { return []; }
            };
            const lists = { emoji: read(KEYS.emoji), sticker: read(KEYS.sticker) };
            const save = (kind, list) => api('POST', '/admin/system-settings', { key: KEYS[kind], value: JSON.stringify(list), valueType: 'json' });
            const grid = (kind) => `<div class="expression-grid">${lists[kind].map((item, index) => `<div>${item.imageUrl ? `<img src="${esc(mediaUrl(item.imageUrl))}" alt="">` : `<b>${esc(item.unicode || item.emoji || '')}</b>`}<span>${esc(kind === 'emoji' ? `:${item.shortcode}:` : item.name)}</span><button type="button" class="icon-btn" data-do="remove" data-kind="${kind}" data-index="${index}" aria-label="Sil">${icon('trash')}</button></div>`).join('') || empty('Henüz eklenmemiş.')}</div>`;
            view.root.innerHTML = section('Emojiler', grid('emoji'), addButton('Emoji ekle', 'emoji')) + section('Çıkartmalar', grid('sticker'), addButton('Çıkartma ekle', 'sticker'));
            const uploadImage = async (file) => {
                if (!file) throw new Error('Resim seçin');
                const image = await toUploadable(file);
                if (image.size > 512 * 1024) throw new Error('Resim en fazla 512 KB olabilir');
                const form = new FormData();
                form.append('image', image);
                return (await api('POST', '/admin/expressions/image', form)).data.imageUrl;
            };
            const done = (result) => result && refreshPage();
            const slug = (value) => value.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
            view.on({
                emoji: () => formDialog({
                    title: 'Emoji ekle',
                    submit: 'Ekle',
                    fields: [{ name: 'shortcode', label: 'Kısa ad', placeholder: 'parti_kedisi', required: true }, { name: 'image', label: 'Resim (en fazla 512 KB)', type: 'file', required: true }],
                    async onSubmit({ shortcode, image }) {
                        const name = slug(shortcode);
                        if (!name) throw new Error('Kısa adda harf veya rakam olmalı');
                        await save('emoji', [{ id: name, name, shortcode: name, unicode: '', imageUrl: await uploadImage(image), category: 'custom' }, ...lists.emoji.filter((item) => item.shortcode !== name)]);
                        return { message: 'Emoji eklendi' };
                    }
                }).then(done),
                sticker: () => formDialog({
                    title: 'Çıkartma ekle',
                    submit: 'Ekle',
                    fields: [{ name: 'name', label: 'Ad', required: true }, { name: 'pack', label: 'Paket', value: 'Topluluk' }, { name: 'image', label: 'Resim (en fazla 512 KB)', type: 'file', required: true }],
                    async onSubmit({ name, pack, image }) {
                        const id = slug(`${pack}_${name}`);
                        await save('sticker', [{ id, pack: pack || 'Topluluk', icon: '✨', name, emoji: '', imageUrl: await uploadImage(image) }, ...lists.sticker.filter((item) => item.id !== id)]);
                        return { message: 'Çıkartma eklendi' };
                    }
                }).then(done),
                remove: (button) => confirmDialog('Silinsin mi?', 'Bu ifade artık kullanılamaz.', 'Sil', async () => {
                    await save(button.dataset.kind, lists[button.dataset.kind].filter((_, index) => index !== Number(button.dataset.index)));
                    return { message: 'Silindi' };
                }).then(done)
            });
        }
    },

    system: {
        title: 'Sistem durumu',
        text: 'API sunucusunun sağlığı.',
        async load(view) {
            const { data } = await get('/admin/panel/system');
            const uptime = `${Math.floor(data.uptime / 86400)} gün ${Math.floor((data.uptime % 86400) / 3600)} saat ${Math.floor((data.uptime % 3600) / 60)} dk`;
            const usage = (label, used, total) => `<div class="meter"><span>${label}<b>${bytes(used)} / ${bytes(total)}</b></span><i><b style="width:${Math.min(100, (used / total) * 100)}%"></b></i></div>`;
            view.root.innerHTML = `<div class="tiles">
                    <div class="tile"><span>Veritabanı</span><strong>${data.database.latency.toLocaleString('tr-TR')} ms</strong><small>${data.database.latency < 100 ? 'hızlı yanıt veriyor' : 'yavaş yanıt veriyor'}</small></div>
                    <div class="tile"><span>Canlı bağlantı</span><strong>${num(data.sockets)}</strong><small>${num(data.online)} farklı kişi</small></div>
                    <div class="tile"><span>Çalışma süresi</span><strong class="text">${uptime}</strong><small>son yeniden başlatmadan beri</small></div>
                    <div class="tile"><span>E-posta</span><strong class="text">${data.mail ? 'Ayarlı' : 'Ayarlı değil'}</strong><small>${data.mail ? 'test ederek doğrula' : 'SMTP bilgileri eksik'}</small></div>
                </div>
                <div class="columns" data-count="2">${section('Kaynaklar', usage('Bellek', data.memory.total - data.memory.free, data.memory.total) + (data.disk ? usage('Disk', data.disk.total - data.disk.free, data.disk.total) : '') + `<dl class="pairs"><div><dt>API’nin kullandığı bellek</dt><dd>${bytes(data.memory.used)}</dd></div><div><dt>İşlemci</dt><dd>${data.cpu.cores} çekirdek</dd></div><div><dt>İşletim sistemi</dt><dd>${esc(data.platform)}</dd></div><div><dt>Node.js</dt><dd>${esc(data.node)}</dd></div><div><dt>Veritabanı sürümü</dt><dd>${esc(data.database.version || '—')}</dd></div><div><dt>Senin IP adresin</dt><dd><code>${esc(data.yourIp)}</code></dd></div></dl>`)}
                ${section('E-posta testi', '<p class="muted">Kendi adresine bir test maili gönderir. Şifre sıfırlama maillerinin gidip gitmediğini böyle anlarsın.</p>', '<button type="button" class="btn" data-do="mail">Test maili gönder</button>')}</div>`;
            view.on({ mail: () => run(() => api('POST', '/admin/panel/system/test-mail')) });
        }
    },

    audit: {
        title: 'Denetim kaydı',
        text: 'Panelde ve uygulamada kimin ne yaptığı.',
        load: (view) => listPage(view, {
            path: '/admin/panel/audit',
            placeholder: 'Kullanıcı adı, işlem veya IP ara',
            filters: { name: 'scope', options: [['', 'Yönetici işlemleri'], ['all', 'Tüm kayıtlar']] },
            columns: [
                { title: 'Kim', cell: (row) => (row.actor ? person(row.actor) : '<span class="muted">Sistem</span>') },
                { title: 'Ne yaptı', cell: (row) => `${esc(auditLabel(row))}${auditDetail(row) ? `<small class="sub">${esc(auditDetail(row))}</small>` : ''}` },
                { title: 'Kime', cell: (row) => (row.target ? person(row.target) : esc(row.targetId ? `${row.targetType} #${row.targetId}` : '—')) },
                { title: 'IP', cell: (row) => `<code>${esc(row.ip || '—')}</code>` },
                { title: 'Zaman', cell: (row) => when(row.createdAt) }
            ],
            emptyText: 'Kayıt yok.'
        })
    }
};

const MENU = [
    ['', [['overview', 'home']]],
    ['Topluluk', [['people', 'users'], ['servers', 'server'], ['groups', 'group']]],
    ['Güvenlik', [['reports', 'flag'], ['messages', 'message'], ['media', 'image'], ['sessions', 'globe'], ['filters', 'filter']]],
    ['İletişim', [['announcements', 'megaphone'], ['warnings', 'alert']]],
    ['Ödüller', [['badges', 'badge'], ['premium', 'star'], ['expressions', 'smile']]],
    ['Sistem', [['system', 'pulse'], ['audit', 'list']]]
];

// ---- Navigation ---------------------------------------------------------------------------

let currentView = null;
let currentPage = 'overview';

function setBadge(page, count) {
    const badge = document.querySelector(`[data-go="${page}"] .count`);
    if (badge) { badge.textContent = count > 99 ? '99+' : count; badge.hidden = !count; }
}

async function showPage(id, query = {}) {
    currentPage = Object.hasOwn(PAGES, id) ? id : 'overview';
    const page = PAGES[currentPage];
    document.querySelectorAll('.menu [data-go]').forEach((button) => {
        if (button.dataset.go === currentPage) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
    });
    document.getElementById('page-title').textContent = page.title;
    document.getElementById('page-text').textContent = page.text;
    const root = document.createElement('div');
    root.className = 'page';
    const view = { root, query, actions: {}, on(actions) { Object.assign(view.actions, actions); } };
    root.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-do]');
        if (!button || !view.actions[button.dataset.do]) return;
        try { await view.actions[button.dataset.do](button); } catch (error) { toast(error.message, 'bad'); }
    });
    const host = document.getElementById('page-host');
    const sameHeight = currentView && host.firstChild ? host.scrollTop : 0;
    currentView = view;
    host.replaceChildren(root);
    root.innerHTML = '<p class="empty">Yükleniyor…</p>';
    try {
        await page.load(view);
    } catch (error) {
        root.innerHTML = `<div class="card">${empty(error.message)}</div>`;
    }
    if (currentView === view) host.scrollTop = view.keepScroll ? sameHeight : 0;
}

function refreshPage() {
    return showPage(currentPage, currentView?.query || {});
}

document.addEventListener('click', (event) => {
    const user = event.target.closest('[data-user]');
    if (user) {
        openUser(user.dataset.user);
        return;
    }
    const go = event.target.closest('[data-go]');
    if (!go) return;
    // "people:banned" opens a filter, "messages:conversationId=5" a search.
    const [page, detail] = go.dataset.go.split(':');
    const query = detail ? (detail.includes('=') ? Object.fromEntries(new URLSearchParams(detail)) : { filter: detail }) : {};
    showPage(page, query);
});

let resizeTimer;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => currentView?.onResize?.(), 150);
});

// ---- Start ----------------------------------------------------------------------------------

function applyTheme(theme) {
    document.getElementById('theme-style').href = `../css/themes/${theme}.css?v=20261207.1`;
    document.documentElement.dataset.mode = theme === 'light' ? 'light' : 'dark';
}

(async function start() {
    const known = ['alloy', 'carbon', 'classic', 'dark', 'light', 'midnight', 'purple', 'sage', 'slate'];
    const theme = () => (known.includes(localStorage.getItem('theme')) ? localStorage.getItem('theme') : 'dark');
    applyTheme(theme());
    document.getElementById('menu').innerHTML = MENU.map(([title, items]) => `${title ? `<h2>${title}</h2>` : ''}${items.map(([id, iconName]) => `<button type="button" data-go="${id}">${icon(iconName)}<span>${PAGES[id].title}</span><b class="count" hidden></b></button>`).join('')}`).join('');
    document.getElementById('theme-btn').innerHTML = `${icon('theme')}<span>Açık / koyu tema</span>`;
    document.getElementById('back-btn').innerHTML = `${icon('back')}<span>Uygulamaya dön</span>`;
    document.getElementById('refresh-btn').innerHTML = icon('refresh');
    document.getElementById('theme-btn').addEventListener('click', () => {
        localStorage.setItem('theme', theme() === 'light' ? 'dark' : 'light');
        applyTheme(theme());
    });
    document.getElementById('back-btn').addEventListener('click', () => window.electronAPI.navigate('main'));
    document.getElementById('refresh-btn').addEventListener('click', refreshPage);
    document.getElementById('minimize-btn').addEventListener('click', () => window.electronAPI.window.minimize());
    document.getElementById('maximize-btn').addEventListener('click', () => window.electronAPI.window.maximize());
    document.getElementById('close-btn').addEventListener('click', () => window.electronAPI.window.close());
    try {
        const status = await get('/admin/status');
        if (!status.isAdmin) throw new Error('Bu panele yalnızca yöneticiler girebilir.');
        await showPage('overview');
    } catch (error) {
        document.getElementById('menu').innerHTML = '';
        document.getElementById('page-host').innerHTML = `<div class="page"><div class="card">${empty(error.message)}</div></div>`;
    }
}());
