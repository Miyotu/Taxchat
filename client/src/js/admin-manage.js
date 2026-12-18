// Windows of the admin panel for one server or group (rules, members, actions),
// the rules that apply to all of them, and the badge editor. Forms are drawn from
// the sections the API sends (server/src/utils/moderationRules.js).

// ---- Rule forms ----------------------------------------------------------------

function ruleFieldHtml(field, value, inherited) {
    const id = `rule-${field.key}`;
    const hint = field.hint ? `<small>${esc(field.hint)}</small>` : '';
    if (field.type === 'toggle') {
        return `<label class="rule rule-toggle" data-rule="${field.key}"><span><b>${esc(field.label)}</b>${hint}</span><input type="checkbox" role="switch" class="switch" id="${id}"${value ? ' checked' : ''}></label>`;
    }
    let control;
    if (field.type === 'number') {
        const placeholder = field.nullable && inherited !== undefined ? `Genel kural: ${inherited ? num(inherited) : 'sınırsız'}` : '';
        control = `<input type="number" id="${id}" min="${field.min}" max="${field.max}" step="1" value="${esc(value ?? '')}" placeholder="${esc(placeholder)}">`;
    } else if (field.type === 'textarea') control = `<textarea id="${id}" rows="3" maxlength="${field.max}">${esc(value)}</textarea>`;
    else control = `<input type="text" id="${id}" maxlength="${field.max}" value="${esc(value)}" autocomplete="off">`;
    return `<div class="rule${field.type === 'number' ? ' is-number' : ''}" data-rule="${field.key}"><label for="${id}">${esc(field.label)}</label>${control}${hint}</div>`;
}

const ruleFormHtml = ({ sections, values, inherited = {} }) => `<form class="rules">
    <div class="rule-grid">${sections.map((section) => `<fieldset class="card"><legend>${esc(section.title)}</legend>${section.hint ? `<small class="rule-hint">${esc(section.hint)}</small>` : ''}${section.fields.map((field) => ruleFieldHtml(field, values[field.key], inherited[field.key])).join('')}</fieldset>`).join('')}</div>
    <footer class="rule-foot"><p class="form-error" role="alert" hidden></p><button type="submit" class="btn primary">Kaydet</button></footer></form>`;

// Wires conditional fields and saving. save(values) should return the API call.
function bindRuleForm(root, sections, save) {
    const form = root.querySelector('form.rules');
    const fields = sections.flatMap((section) => section.fields);
    const read = (field) => {
        const input = form.querySelector(`#rule-${field.key}`);
        if (field.type === 'toggle') return input.checked;
        if (field.type === 'number') return input.value === '' ? null : Number(input.value);
        return input.value;
    };
    const sync = () => fields.filter((field) => field.showIf).forEach((field) => {
        const other = fields.find((item) => item.key === field.showIf.key);
        form.querySelector(`[data-rule="${field.key}"]`).hidden = !field.showIf.values.includes(read(other));
    });
    sync();
    form.addEventListener('change', sync);
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('[type="submit"]');
        const error = form.querySelector('.form-error');
        button.disabled = true;
        error.hidden = true;
        try {
            const result = await save(Object.fromEntries(fields.map((field) => [field.key, read(field)])));
            if (result?.message) toast(result.message);
        } catch (problem) {
            error.textContent = problem.message;
            error.hidden = false;
        }
        button.disabled = false;
    });
}

async function openGlobalRules(kind) {
    const { data } = await get(`/admin/panel/rules/${kind}`);
    const dialog = openDialog({ title: kind === 'servers' ? 'Genel sunucu kuralları' : 'Genel grup kuralları', size: 'medium', content: ruleFormHtml(data) });
    bindRuleForm(dialog.body, data.sections, async (values) => {
        const result = await api('PUT', `/admin/panel/rules/${kind}`, values);
        dialog.close();
        return result;
    });
}

// ---- One server or group ----------------------------------------------------------

const picture = (url, name, size = 72) => (url
    ? `<img class="thing-img" width="${size}" height="${size}" src="${esc(mediaUrl(url))}" alt="">`
    : `<span class="thing-img" style="width:${size}px;height:${size}px;font-size:${Math.round(size / 2.6)}px">${esc(String(name || '?').trim().slice(0, 2).toLocaleUpperCase('tr'))}</span>`);

const statList = (items) => `<dl class="thing-stats">${items.map(([label, value]) => `<div><dt>${label}</dt><dd>${typeof value === 'number' ? num(value) : esc(value)}</dd></div>`).join('')}</dl>`;
const sideAction = (name, iconName, label, tone = '') => `<button type="button" class="action ${tone}" data-act="${name}">${icon(iconName)}${label}</button>`;
const rowButton = (name, id, label, tone = '') => `<button type="button" class="btn small ${tone}" data-act="${name}" data-id="${esc(id)}">${label}</button>`;

// base: API path. side(data): left column. tabs(data, context): { key: { title, html, bind } }.
// actions: what [data-act] buttons do; each returns the API result with fresh data.
async function openThing({ base, side, tabs, actions }) {
    let { data } = await get(base);
    let tab = 'settings';
    let changed = false;
    const dialog = openDialog({ size: 'account', content: '<aside class="account-side"></aside><section class="account-main"></section>', onClose: () => changed && refreshPage() });
    const draw = () => {
        const list = tabs(data, context);
        dialog.body.querySelector('.account-side').innerHTML = side(data);
        dialog.body.querySelector('.account-main').innerHTML = `<header class="account-head"><div class="tabs" role="tablist">${Object.entries(list).map(([key, item]) => `<button type="button" role="tab" data-tab="${key}" aria-selected="${key === tab}">${item.title}</button>`).join('')}</div><button type="button" class="icon-btn" data-close aria-label="Kapat">${icon('close')}</button></header><div class="account-panel">${list[tab].html}</div>`;
        list[tab].bind?.(dialog.body.querySelector('.account-panel'));
    };
    // Every change answers with the new details, so the window never shows old ones.
    const apply = (result) => {
        if (result?.data?.id) data = result.data;
        changed = true;
        draw();
        return result;
    };
    const context = { get data() { return data; }, apply, close: () => { changed = true; dialog.close(); } };
    dialog.body.addEventListener('click', async (event) => {
        const tabButton = event.target.closest('[data-tab]');
        if (tabButton) { tab = tabButton.dataset.tab; draw(); return; }
        const button = event.target.closest('[data-act]');
        if (!button) return;
        button.disabled = true;
        await actions[button.dataset.act](button, context);
        if (button.isConnected) button.disabled = false;
    });
    dialog.body.addEventListener('change', async (event) => {
        const input = event.target.closest('[data-change]');
        if (input && !(await run(async () => apply(await actions[input.dataset.change](input, context))))) draw();
    });
    draw();
    return dialog;
}

// Asks, then shows the fresh details.
const confirmed = (context, title, text, submit, request) => confirmDialog(title, text, submit, async () => context.apply(await request()));
const askOwner = (context, path, text) => formDialog({
    title: 'Sahipliği devret', text, submit: 'Devret', danger: true,
    fields: [{ name: 'username', label: 'Yeni sahibin kullanıcı adı', required: true }],
    onSubmit: async (values) => context.apply(await api('POST', path, values))
});

function openServerAdmin(id) {
    const base = `/admin/panel/servers/${Number(id)}`;
    return openThing({
        base,
        side: (data) => `<div class="account-id">${picture(data.iconUrl, data.name)}<h2>${esc(data.name)}</h2><p>Kuruluş: ${esc(dateOnly(data.createdAt))}</p>
            <div class="chips">${data.values.verified ? chip('Onaylı', 'accent') : ''}${data.values.frozen ? chip('Donduruldu', 'bad') : chip('Açık', 'good')}${data.stats.bot ? chip('Bot açık') : ''}</div></div>
            ${statList([['Sahibi', data.owner ? `@${data.owner.username}` : '—'], ['Üye', data.stats.members], ['Kanal', data.stats.channels], ['Rol', data.stats.roles], ['Emoji', data.stats.emojis], ['Mesaj', data.stats.messages]])}
            <div class="account-actions"><h4>İşlemler</h4>${sideAction('icon', 'image', 'Simgeyi değiştir')}${data.iconUrl ? sideAction('iconRemove', 'close', 'Simgeyi kaldır') : ''}${sideAction('owner', 'key', 'Sahipliği devret')}${sideAction('remove', 'trash', 'Sunucuyu sil', 'danger')}</div>`,
        tabs: (data, context) => ({
            settings: { title: 'Ayarlar', html: ruleFormHtml(data), bind: (root) => bindRuleForm(root, data.sections, async (values) => context.apply(await api('PUT', `${base}/settings`, values))) },
            members: { title: `Üyeler (${num(data.stats.members)})`, html: table([{ title: 'Üye', cell: (row) => person(row) }, { title: 'Rol', cell: (row) => (row.role === 'owner' ? chip('Sahip', 'accent') : row.isBot ? chip('Bot') : 'Üye') }, { title: 'Katılma', cell: (row) => when(row.joinedAt) }, { title: '', right: true, cell: (row) => (row.role === 'owner' || row.isBot ? '' : rowButton('kick', row.id, 'Çıkar', 'danger')) }], data.members, 'Üye yok.') },
            channels: { title: `Kanallar (${num(data.channels.length)})`, html: table([{ title: 'Kanal', cell: (row) => `${row.type === 'voice' ? '<span class="muted">Ses</span> ' : '# '}${esc(row.name)}` }, { title: 'Mesaj', right: true, cell: (row) => (row.type === 'voice' ? '—' : num(row.messages)) }, { title: '', right: true, cell: (row) => rowButton('channel', row.id, 'Sil', 'danger') }], data.channels, 'Kanal yok.') },
            invites: { title: `Davetler (${num(data.invites.length)})`, html: `${data.invites.length ? `<div class="toolbar end"><button type="button" class="btn danger" data-act="invites">Tüm davetleri iptal et</button></div>` : ''}${table([{ title: 'Kod', cell: (row) => `<code>${esc(row.code)}</code>` }, { title: 'Oluşturan', cell: (row) => person(row.creator) }, { title: 'Kullanım', right: true, cell: (row) => `${num(row.uses)}${row.maxUses ? ` / ${num(row.maxUses)}` : ''}` }, { title: 'Bitiş', cell: (row) => esc(row.expiresAt ? dateTime(row.expiresAt) : 'Süresiz') }], data.invites, 'Davet yok.')}` },
            bans: { title: `Yasaklar (${num(data.bans.length)})`, html: table([{ title: 'Kişi', cell: (row) => person(row.user) }, { title: 'Sebep', cell: (row) => esc(row.reason || '—') }, { title: 'Tarih', cell: (row) => when(row.createdAt) }, { title: '', right: true, cell: (row) => rowButton('unban', row.user.id, 'Yasağı kaldır') }], data.bans, 'Yasaklı kişi yok.') }
        }),
        actions: {
            icon: (_button, ctx) => formDialog({
                title: 'Simgeyi değiştir', fields: [{ name: 'icon', label: 'Resim (PNG, JPG, GIF veya WEBP)', type: 'file', accept: 'image/png,image/jpeg,image/gif,image/webp', required: true }],
                onSubmit: async ({ icon: file }) => { const form = new FormData(); form.append('icon', file); return ctx.apply(await api('POST', `${base}/icon`, form)); }
            }),
            iconRemove: (_button, ctx) => run(async () => ctx.apply(await api('POST', `${base}/icon`, { remove: true }))),
            owner: (_button, ctx) => askOwner(ctx, `${base}/owner`, 'Yeni sahip sunucunun üyesi olmalı. Eski sahip normal üye olur.'),
            kick: (button, ctx) => confirmed(ctx, 'Üye çıkarılsın mı?', 'Yeni bir davetle tekrar katılabilir.', 'Çıkar', () => api('DELETE', `${base}/members/${button.dataset.id}`)),
            channel: (button, ctx) => confirmed(ctx, 'Kanal silinsin mi?', 'İçindeki bütün mesajlar da kalıcı olarak silinir.', 'Kanalı sil', () => api('DELETE', `${base}/channels/${button.dataset.id}`)),
            invites: (_button, ctx) => confirmed(ctx, 'Tüm davetler iptal edilsin mi?', 'Paylaşılmış davet bağlantıları çalışmaz olur.', 'İptal et', () => api('DELETE', `${base}/invites`)),
            unban: (button, ctx) => run(async () => ctx.apply(await api('DELETE', `${base}/bans/${button.dataset.id}`))),
            remove: async (_button, ctx) => {
                if (await confirmDialog(`“${ctx.data.name}” silinsin mi?`, 'Bütün kanalları ve mesajları kalıcı olarak silinir. Geri alınamaz.', 'Sunucuyu sil', () => api('DELETE', base))) ctx.close();
            }
        }
    });
}

const GROUP_ROLES = { owner: 'Sahip', admin: 'Yönetici', moderator: 'Moderatör', member: 'Üye' };

function openGroupAdmin(id) {
    const base = `/admin/panel/groups/${Number(id)}`;
    return openThing({
        base,
        side: (data) => `<div class="account-id">${picture(data.avatarUrl, data.name)}<h2>${esc(data.name)}</h2><p>Kuruluş: ${esc(dateOnly(data.createdAt))}</p>
            <div class="chips">${!data.isActive ? chip('Kapalı', 'warn') : data.values.frozen ? chip('Donduruldu', 'bad') : chip('Açık', 'good')}</div></div>
            ${statList([['Sahibi', data.owner ? `@${data.owner.username}` : '—'], ['Üye', data.stats.members], ['Mesaj', data.stats.messages], ['Özel emoji', data.stats.emojis], ['Davet linki', data.stats.invites]])}
            <div class="account-actions"><h4>İşlemler</h4><button type="button" class="action" data-close data-go="messages:conversationId=${data.id}">${icon('message')}Mesajları incele</button>${data.avatarUrl ? sideAction('avatar', 'image', 'Grup resmini kaldır') : ''}${sideAction('owner', 'key', 'Sahipliği devret')}${data.stats.invites ? sideAction('invites', 'close', 'Davet linklerini iptal et') : ''}${data.isActive ? sideAction('shut', 'ban', 'Grubu kapat', 'danger') : sideAction('open', 'refresh', 'Grubu yeniden aç')}</div>`,
        tabs: (data, context) => ({
            settings: { title: 'Ayarlar', html: ruleFormHtml(data), bind: (root) => bindRuleForm(root, data.sections, async (values) => context.apply(await api('PUT', `${base}/settings`, values))) },
            members: { title: `Üyeler (${num(data.stats.members)})`, html: table([
                { title: 'Üye', cell: (row) => person(row) },
                { title: 'Rol', cell: (row) => (row.role === 'owner' ? chip('Sahip', 'accent') : `<select data-change="role" data-id="${row.id}" aria-label="Rol">${['admin', 'moderator', 'member'].map((role) => `<option value="${role}"${role === row.role ? ' selected' : ''}>${GROUP_ROLES[role]}</option>`).join('')}</select>`) },
                { title: 'Katılma', cell: (row) => when(row.joinedAt) },
                { title: '', right: true, cell: (row) => (row.role === 'owner' ? '' : rowButton('kick', row.id, 'Çıkar', 'danger')) }
            ], data.members, 'Üye yok.') }
        }),
        actions: {
            avatar: (_button, ctx) => run(async () => ctx.apply(await api('DELETE', `${base}/avatar`))),
            owner: (_button, ctx) => askOwner(ctx, `${base}/owner`, 'Yeni sahip grubun üyesi olmalı. Eski sahip yönetici olur.'),
            role: (select) => api('PUT', `${base}/members/${select.dataset.id}/role`, { role: select.value }),
            kick: (button, ctx) => confirmed(ctx, 'Üye çıkarılsın mı?', 'Gruba yeniden davet edilebilir.', 'Çıkar', () => api('DELETE', `${base}/members/${button.dataset.id}`)),
            invites: (_button, ctx) => confirmed(ctx, 'Davet linkleri iptal edilsin mi?', 'Paylaşılmış linkler çalışmaz olur.', 'İptal et', () => api('DELETE', `${base}/invites`)),
            shut: (_button, ctx) => confirmed(ctx, 'Grup kapatılsın mı?', 'Üyelerin sohbet listesinden kalkar. Mesajlar silinmez, grubu sonra yeniden açabilirsin.', 'Grubu kapat', () => api('PUT', `${base}/active`, { active: false })),
            open: (_button, ctx) => run(async () => ctx.apply(await api('PUT', `${base}/active`, { active: true })))
        }
    });
}

// ---- Badges ------------------------------------------------------------------------

function badgeArt(badge) {
    if (badge.iconUrl === 'builtin:beta') return '<img src="../../assets/images/badge-beta.png" alt="">';
    if (badge.iconUrl && !badge.iconUrl.startsWith('builtin:')) return `<img src="${esc(mediaUrl(badge.iconUrl))}" alt="">`;
    const color = /^#[0-9a-f]{6}$/i.test(badge.color || '') ? badge.color : (badge.rarityColor || '#5865f2');
    return `<span style="color:${color}">${icon('badge')}</span>`;
}

// The server takes PNG, JPG, GIF and WEBP; anything else the browser can draw
// (ICO, SVG, BMP) is sent as a PNG.
async function toUploadable(file, limit = 256) {
    if (['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.type)) return file;
    const image = new Image();
    image.src = URL.createObjectURL(file);
    try {
        await image.decode();
        const width = image.naturalWidth || limit;
        const height = image.naturalHeight || limit;
        const scale = Math.min(1, limit / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
        return new File([blob], 'image.png', { type: 'image/png' });
    } catch (_error) {
        throw new Error('Resim okunamadı. PNG, JPG, GIF veya WEBP deneyin.');
    } finally {
        URL.revokeObjectURL(image.src);
    }
}

const BADGE_IMAGE_MAX = 2 * 1024 * 1024;

// Resolves true when saved. Uploading, text and rarity; a live preview beside them.
function badgeEditor(badge, rarities) {
    return new Promise((resolve) => {
        let saved = false;
        let file = null;
        let url = badge?.iconUrl && !badge.iconUrl.startsWith('builtin:') ? mediaUrl(badge.iconUrl) : '';
        let blobUrl = '';
        const local = (value) => (value ? new Date(new Date(value) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
        const dialog = openDialog({
            title: badge ? 'Rozeti düzenle' : 'Yeni rozet',
            size: 'badge-editor',
            onClose: () => { if (blobUrl) URL.revokeObjectURL(blobUrl); resolve(saved); },
            content: `<form class="badge-form" novalidate>
                <div class="badge-side">
                    <label class="badge-drop" data-drop tabindex="0"><input type="file" name="image" accept="image/*" tabindex="-1"><span class="badge-drop-art" data-art></span><strong data-drop-title></strong><small>PNG, WEBP, GIF veya JPG · en fazla 2 MB<br>Kare ve şeffaf zeminli resim en iyi görünür</small></label>
                    <div class="badge-preview" aria-hidden="true"><small>Profilde böyle görünür</small><div class="badge-preview-card"><span data-preview-art></span><strong data-preview-name></strong><p data-preview-text></p><em data-preview-rarity></em></div></div>
                </div>
                <div class="badge-main">
                    <div class="field"><label for="badge-name">Rozet adı</label><input id="badge-name" name="name" maxlength="80" value="${esc(badge?.name || '')}" placeholder="Örneğin: İlk Destekçi" autocomplete="off"></div>
                    <div class="field"><label for="badge-text">Açıklama</label><textarea id="badge-text" name="description" rows="3" maxlength="255" placeholder="Bu rozet neden veriliyor?">${esc(badge?.description || '')}</textarea></div>
                    <fieldset class="rarities"><legend>Nadirlik</legend>${rarities.map((rarity) => `<label class="rarity" style="--rarity:${esc(rarity.color)}"><input type="radio" name="rarity" value="${esc(rarity.key)}"${rarity.key === (badge?.rarity || 'common') ? ' checked' : ''}><i></i><span>${esc(rarity.label)}</span></label>`).join('')}</fieldset>
                    <details class="badge-more"${badge?.autoRule === 'register_before' || badge?.isActive === false ? ' open' : ''}><summary>Diğer ayarlar</summary>
                        <label class="check"><input type="checkbox" role="switch" class="switch" name="isActive"${badge?.isActive === false ? '' : ' checked'}><span>Profillerde görünsün</span></label>
                        <label class="check"><input type="checkbox" role="switch" class="switch" name="auto"${badge?.autoRule === 'register_before' ? ' checked' : ''}><span>Kayıt olan herkese otomatik ver<small>Var olan kullanıcılara da hemen verilir.</small></span></label>
                        <div class="field" data-until><label for="badge-until">Otomatik verme bitişi</label><input type="datetime-local" id="badge-until" name="autoUntil" value="${local(badge?.autoUntil)}"><small>Boş bırakırsan süresiz.</small></div>
                    </details>
                    <p class="form-error" role="alert" hidden></p>
                </div>
                <footer class="dialog-foot"><button type="button" class="btn" data-close>Vazgeç</button><button type="submit" class="btn primary">${badge ? 'Kaydet' : 'Rozeti oluştur'}</button></footer></form>`
        });
        const form = dialog.body.querySelector('form');
        const $ = (selector) => form.querySelector(selector);
        const error = $('.form-error');
        const fail = (message) => { error.textContent = message; error.hidden = !message; };
        const draw = () => {
            const rarity = rarities.find((item) => item.key === form.elements.rarity.value) || rarities[0];
            const art = url ? `<img src="${esc(url)}" alt="">` : badge ? badgeArt(badge) : icon('image');
            form.style.setProperty('--rarity', rarity.color);
            $('[data-art]').innerHTML = art;
            $('[data-preview-art]').innerHTML = url || badge ? art : icon('badge');
            $('[data-drop-title]').textContent = url ? 'Başka resim seç' : 'Resim yükle veya buraya sürükle';
            $('[data-preview-name]').textContent = form.elements.name.value.trim() || 'Rozet adı';
            $('[data-preview-text]').textContent = form.elements.description.value.trim() || 'Açıklama';
            $('[data-preview-rarity]').textContent = rarity.label;
            $('[data-until]').hidden = !form.elements.auto.checked;
        };
        const choose = async (picked) => {
            if (!picked) return;
            fail('');
            try {
                const ready = await toUploadable(picked, 512);
                if (ready.size > BADGE_IMAGE_MAX) throw new Error('Rozet resmi en fazla 2 MB olabilir');
                file = ready;
                if (blobUrl) URL.revokeObjectURL(blobUrl);
                blobUrl = URL.createObjectURL(ready);
                url = blobUrl;
                draw();
            } catch (problem) {
                fail(problem.message);
            }
        };
        const drop = $('[data-drop]');
        form.elements.image.addEventListener('change', (event) => choose(event.target.files[0]));
        ['dragenter', 'dragover'].forEach((name) => drop.addEventListener(name, (event) => { event.preventDefault(); drop.classList.add('is-over'); }));
        ['dragleave', 'drop'].forEach((name) => drop.addEventListener(name, (event) => { event.preventDefault(); drop.classList.remove('is-over'); }));
        drop.addEventListener('drop', (event) => choose(event.dataTransfer.files[0]));
        drop.addEventListener('keydown', (event) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); form.elements.image.click(); } });
        form.addEventListener('input', draw);
        form.addEventListener('change', draw);
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            if (!url && !badge) return fail('Önce rozet resmini yükle');
            if (!form.elements.name.value.trim()) return fail('Rozet adını yaz');
            fail('');
            const button = form.querySelector('[type="submit"]');
            button.disabled = true;
            const auto = form.elements.auto.checked;
            const body = new FormData();
            body.append('name', form.elements.name.value.trim());
            body.append('description', form.elements.description.value.trim());
            body.append('rarity', form.elements.rarity.value);
            // Badges made earlier keep their own colour until their rarity changes.
            if (form.elements.rarity.value !== badge?.rarity) body.append('color', rarities.find((item) => item.key === form.elements.rarity.value).color);
            body.append('isActive', String(form.elements.isActive.checked));
            body.append('autoRule', auto ? 'register_before' : 'none');
            body.append('autoUntil', auto && form.elements.autoUntil.value ? new Date(form.elements.autoUntil.value).toISOString() : '');
            if (file) body.append('image', file);
            try {
                const result = await api(badge ? 'PATCH' : 'POST', `/admin/badges${badge ? `/${badge.id}` : ''}`, body);
                toast(result.message);
                saved = true;
                dialog.close();
            } catch (problem) {
                fail(problem.message);
                button.disabled = false;
            }
            return undefined;
        });
        draw();
    });
}
