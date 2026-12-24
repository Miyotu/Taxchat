// Admin panel core: API access, dialogs, tables, paging and the chart.
// admin-user.js (account window) and admin-pages.js (pages, menu) build on it.

const API_URL = window.location.protocol === 'file:' ? 'https://api.aethrowire.com/api' : `${window.location.origin}/api`;
const DEFAULT_AVATAR = '../../assets/images/default-avatar.svg';

// ---- Formatting ---------------------------------------------------------------

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const num = (value) => new Intl.NumberFormat('tr-TR').format(Number(value) || 0);
const dateTime = (value) => (value ? new Date(value).toLocaleString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const dateOnly = (value) => (value ? new Date(value).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
const bytes = (value) => {
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let size = Number(value) || 0;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return `${size.toLocaleString('tr-TR', { maximumFractionDigits: unit > 2 ? 1 : 0 })} ${units[unit]}`;
};

function ago(value) {
    if (!value) return '—';
    const seconds = Math.round((Date.now() - new Date(value)) / 1000);
    if (seconds < 60) return 'az önce';
    for (const [size, name] of [[86400 * 365, 'yıl'], [86400 * 30, 'ay'], [86400, 'gün'], [3600, 'saat'], [60, 'dk']]) {
        if (seconds >= size) return `${Math.floor(seconds / size)} ${name} önce`;
    }
    return '—';
}
const when = (value) => `<time title="${esc(dateTime(value))}">${esc(ago(value))}</time>`;

function mediaUrl(url, folder = '') {
    const value = String(url || '').trim();
    if (!value) return '';
    if (/^(https?:|data:image\/|blob:)/i.test(value)) return value;
    if (value.startsWith('/assets/images/')) return `../..${value}`; // ships with the app
    const clean = value.replace(/\\/g, '/').replace(/^\/+/, '').replace(/^api\/+/i, '');
    return `${API_URL.replace(/\/api$/, '')}/${folder && !clean.includes('/') ? `${folder}/` : ''}${clean}`;
}

const ICONS = {
    home: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-4H4zM14 8h6V4h-6z"/>',
    users: '<path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 20v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    group: '<path d="M21 11.5a8.4 8.4 0 0 1-12 7.6L3 21l1.9-6A8.4 8.4 0 1 1 21 11.5z"/>',
    flag: '<path d="M5 21V4h13l-2.5 4.5L18 13H5"/>',
    message: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
    megaphone: '<path d="M4 10v4h3l9 5V5l-9 5z"/><path d="M19 9a4 4 0 0 1 0 6"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    badge: '<path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/>',
    star: '<path d="m12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8z"/>',
    smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14.5a5 5 0 0 0 8 0M9 9.5h.01M15 9.5h.01"/>',
    pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    back: '<path d="M15 18 9 12l6-6"/>',
    theme: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4 7 7 0 0 0 20 14.5z"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4zM22 9l-6 6M16 9l6 6"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>',
    send: '<path d="M21 3 3 10l7 3 3 7z"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    trash: '<path d="M3 6h18M19 6v14H5V6M8 6V3h8v3"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>'
};
const icon = (name) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

// ---- Small building blocks -------------------------------------------------------

const avatar = (user, size = 32) => `<img class="avatar-img" width="${size}" height="${size}" src="${esc(mediaUrl(user?.avatarUrl, 'avatars') || DEFAULT_AVATAR)}" alt="" onerror="this.onerror=null;this.src='${DEFAULT_AVATAR}'">`;
const chip = (label, tone = '') => `<span class="chip ${tone}">${esc(label)}</span>`;
const empty = (message) => `<p class="empty">${esc(message)}</p>`;

// A person anywhere in the panel; a click opens the account window.
function person(user, extra = '') {
    if (!user) return '<span class="muted">Bilinmiyor</span>';
    return `<button type="button" class="person" data-user="${Number(user.id)}">${avatar(user)}<span><strong>${esc(user.displayName || user.username)}</strong><small>@${esc(user.username)}${extra ? ` · ${esc(extra)}` : ''}</small></span></button>`;
}

function table(columns, rows, emptyText = 'Kayıt yok.') {
    if (!rows.length) return empty(emptyText);
    return `<div class="table-wrap"><table><thead><tr>${columns.map((column) => `<th${column.right ? ' class="right"' : ''}>${esc(column.title)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((row) => `<tr>${columns.map((column) => `<td${column.right ? ' class="right"' : ''}>${column.cell(row)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

const pager = (result) => (result.pages > 1 ? `
    <div class="pager"><span>${num(result.total)} kayıt · sayfa ${result.page} / ${result.pages}</span>
        <button type="button" class="btn" data-page="${result.page - 1}"${result.page <= 1 ? ' disabled' : ''}>Önceki</button>
        <button type="button" class="btn" data-page="${result.page + 1}"${result.page >= result.pages ? ' disabled' : ''}>Sonraki</button></div>` : `<div class="pager"><span>${num(result.total)} kayıt</span></div>`);

function toast(message, tone = 'good') {
    const box = document.getElementById('toasts');
    const item = document.createElement('div');
    item.className = `toast ${tone}`;
    item.setAttribute('role', tone === 'bad' ? 'alert' : 'status');
    item.textContent = message;
    box.appendChild(item);
    setTimeout(() => item.remove(), tone === 'bad' ? 6000 : 3500);
}

// ---- API ----------------------------------------------------------------------------

// Resolves with the response body; throws with the server's message otherwise.
async function api(method, path, body, retried = false) {
    const token = await window.electronAPI.store.get('token');
    if (!token) {
        window.electronAPI.navigate('login');
        throw new Error('Oturum bulunamadı');
    }
    const isForm = body instanceof FormData;
    const response = await fetch(`${API_URL}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? (isForm ? body : JSON.stringify(body)) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (data.code === 'REAUTH_REQUIRED' && !retried) {
        if (!(await askPassword())) throw new Error('İşlem iptal edildi');
        return api(method, path, body, true);
    }
    if (response.status === 401 && data.code !== 'REAUTH_REQUIRED' && path !== '/auth/reauth') {
        window.electronAPI.navigate('login');
    }
    if (!response.ok || data.success === false) {
        throw new Error(data.message || (response.status === 404 ? 'API bu özelliği henüz desteklemiyor, sunucuyu güncelle' : 'İşlem başarısız'));
    }
    return data;
}
const get = (path) => api('GET', path);

// Runs an action, shows the result as a toast and reports whether it worked.
async function run(action) {
    try {
        const result = await action();
        if (result?.message) toast(result.message);
        return true;
    } catch (error) {
        toast(error.message, 'bad');
        return false;
    }
}

// Only for role, e-mail and 2FA changes and deleting a server; valid for 12 hours.
let passwordPrompt = null;
function askPassword() {
    passwordPrompt ||= formDialog({
        title: 'Şifreni doğrula',
        text: 'Bu işlem kritik olduğu için şifren gerekiyor. 12 saat boyunca tekrar sorulmaz.',
        submit: 'Doğrula',
        fields: [{ name: 'password', label: 'Şifre', type: 'password', required: true }, { name: 'code', label: 'İki adımlı doğrulama kodu (açıksa)' }],
        onSubmit: (values) => api('POST', '/auth/reauth', { password: values.password, ...(values.code ? { code: values.code } : {}) })
    }).finally(() => { passwordPrompt = null; });
    return passwordPrompt;
}

// ---- Dialogs ----------------------------------------------------------------------------

const dialogs = [];

function openDialog({ title = '', content = '', size = '', onClose } = {}) {
    const root = document.createElement('div');
    root.className = 'dialog';
    root.innerHTML = `<div class="dialog-box ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1">
        ${title ? `<header class="dialog-head"><h2>${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Kapat">${icon('close')}</button></header>` : ''}
        <div class="dialog-body">${content}</div></div>`;
    const previous = document.activeElement;
    const dialog = {
        root,
        body: root.querySelector('.dialog-body'),
        close() {
            if (!root.isConnected) return;
            root.remove();
            dialogs.splice(dialogs.indexOf(dialog), 1);
            if (previous?.isConnected) previous.focus();
            onClose?.();
        }
    };
    root.addEventListener('mousedown', (event) => { if (event.target === root) dialog.close(); });
    root.addEventListener('click', (event) => { if (event.target.closest('[data-close]')) dialog.close(); });
    document.body.appendChild(root);
    dialogs.push(dialog);
    (root.querySelector('input, textarea, select') || root.querySelector('.dialog-box')).focus();
    return dialog;
}

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') dialogs.at(-1)?.close();
});

function fieldHtml(field) {
    const id = `field-${field.name}`;
    const common = `id="${id}" name="${esc(field.name)}"${field.required ? ' required' : ''}${field.max ? ` maxlength="${field.max}"` : ''} placeholder="${esc(field.placeholder || '')}"`;
    if (field.type === 'check') return `<label class="check"><input type="checkbox" role="switch" class="switch" name="${esc(field.name)}"${field.value ? ' checked' : ''}><span>${esc(field.label)}${field.hint ? `<small>${esc(field.hint)}</small>` : ''}</span></label>`;
    let control;
    if (field.type === 'textarea') control = `<textarea ${common} rows="${field.rows || 4}">${esc(field.value || '')}</textarea>`;
    else if (field.type === 'select') control = `<select ${common}>${field.options.map(([value, label]) => `<option value="${esc(value)}"${String(value) === String(field.value ?? '') ? ' selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
    else control = `<input type="${field.type || 'text'}" ${common}${field.type === 'file' ? ` accept="${esc(field.accept || 'image/*')}"` : ` value="${esc(field.value ?? '')}"`}${field.min !== undefined ? ` min="${field.min}"` : ''} autocomplete="${field.type === 'password' ? 'current-password' : 'off'}">`;
    return `<div class="field"><label for="${id}">${esc(field.label)}</label>${control}${field.hint ? `<small>${esc(field.hint)}</small>` : ''}</div>`;
}

// Resolves true after onSubmit succeeded, false when closed.
function formDialog({ title, text = '', fields = [], submit = 'Kaydet', danger = false, onSubmit }) {
    return new Promise((resolve) => {
        let done = false;
        const dialog = openDialog({
            title,
            size: 'small',
            content: `<form>${text ? `<p class="dialog-text">${esc(text)}</p>` : ''}${fields.map(fieldHtml).join('')}<p class="form-error" role="alert" hidden></p>
                <footer class="dialog-foot"><button type="button" class="btn" data-close>Vazgeç</button><button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(submit)}</button></footer></form>`,
            onClose: () => resolve(done)
        });
        const form = dialog.body.querySelector('form');
        form.addEventListener('submit', async (event) => {
            event.preventDefault();
            const values = {};
            fields.forEach((field) => {
                const input = form.elements[field.name];
                values[field.name] = field.type === 'check' ? input.checked : (field.type === 'file' ? input.files[0] || null : input.value.trim());
            });
            const button = form.querySelector('[type="submit"]');
            const error = form.querySelector('.form-error');
            button.disabled = true;
            error.hidden = true;
            try {
                const result = await onSubmit(values);
                if (result?.message) toast(result.message);
                done = true;
                dialog.close();
            } catch (problem) {
                error.textContent = problem.message;
                error.hidden = false;
                button.disabled = false;
            }
        });
    });
}

const confirmDialog = (title, text, submit, onSubmit) => formDialog({ title, text, submit, danger: true, onSubmit });

const DURATIONS = [[10, '10 dakika'], [60, '1 saat'], [1440, '1 gün'], [10080, '7 gün'], [43200, '30 gün'], [0, 'Süresiz']];

// ---- Chart ---------------------------------------------------------------------------------

// One measure over days: thin line, light area, crosshair with tooltip, arrow keys work too.
function lineChart(host, points, label) {
    const width = Math.max(320, host.clientWidth);
    const height = 220;
    const pad = { top: 12, right: 12, bottom: 24, left: 44 };
    const peak = Math.max(...points.map((point) => point.value), 1);
    const rough = peak / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = Math.max(1, [1, 2, 5, 10].find((factor) => factor * power >= rough) * power);
    const top = Math.ceil(peak / step) * step;
    const x = (index) => pad.left + (index / Math.max(1, points.length - 1)) * (width - pad.left - pad.right);
    const y = (value) => height - pad.bottom - (value / top) * (height - pad.top - pad.bottom);
    const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`).join('');
    const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
    const every = Math.ceil(points.length / 7);
    const short = (day) => new Date(`${day}T12:00:00`).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
    host.innerHTML = `
        <svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}: günlük değerler, en yüksek ${num(Math.max(...points.map((point) => point.value)))}" tabindex="0">
            ${ticks.map((tick) => `<line class="grid" x1="${pad.left}" x2="${width - pad.right}" y1="${y(tick)}" y2="${y(tick)}"/><text x="${pad.left - 8}" y="${y(tick) + 4}" text-anchor="end">${num(tick)}</text>`).join('')}
            ${points.map((point, index) => (index % every === 0 ? `<text x="${x(index)}" y="${height - 6}" text-anchor="${index ? 'middle' : 'start'}">${esc(short(point.day))}</text>` : '')).join('')}
            <path class="area" d="${line}L${x(points.length - 1)} ${y(0)}L${x(0)} ${y(0)}Z"/><path class="line" d="${line}"/>
            <g class="cursor" hidden><line y1="${pad.top}" y2="${height - pad.bottom}"/><circle r="5"/></g>
        </svg><div class="chart-tip" hidden></div>`;
    const svg = host.querySelector('svg');
    const cursor = host.querySelector('.cursor');
    const tip = host.querySelector('.chart-tip');
    let active = points.length - 1;
    const show = (index) => {
        active = Math.max(0, Math.min(points.length - 1, index));
        const left = x(active);
        cursor.removeAttribute('hidden');
        cursor.querySelector('line').setAttribute('x1', left);
        cursor.querySelector('line').setAttribute('x2', left);
        cursor.querySelector('circle').setAttribute('cx', left);
        cursor.querySelector('circle').setAttribute('cy', y(points[active].value));
        tip.hidden = false;
        tip.innerHTML = `<strong>${num(points[active].value)}</strong><span>${esc(label)} · ${active === points.length - 1 ? 'bugün (gün bitmedi)' : esc(short(points[active].day))}</span>`;
        tip.style.left = `${Math.min(Math.max(left - tip.offsetWidth / 2, 0), width - tip.offsetWidth)}px`;
        tip.style.top = `${Math.max(0, y(points[active].value) - tip.offsetHeight - 12)}px`;
    };
    const hide = () => { cursor.setAttribute('hidden', ''); tip.hidden = true; };
    svg.addEventListener('pointermove', (event) => {
        const ratio = (event.clientX - svg.getBoundingClientRect().left - pad.left) / (width - pad.left - pad.right);
        show(Math.round(ratio * (points.length - 1)));
    });
    svg.addEventListener('pointerleave', hide);
    svg.addEventListener('focus', () => show(active));
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowLeft') show(active - 1);
        if (event.key === 'ArrowRight') show(active + 1);
    });
}

// ---- Audit texts ---------------------------------------------------------------------------------

const AUDIT_LABELS = {
    'admin.user_mute': 'susturdu', 'admin.user_unmute': 'susturmasını kaldırdı', 'admin.user_ban': 'yasakladı', 'admin.user_unban': 'yasağını kaldırdı',
    'admin.user_password_reset_mail': 'şifre sıfırlama maili gönderdi', 'admin.user_verification_mail': 'doğrulama maili gönderdi', 'admin.user_contact': 'mesaj gönderdi', 'admin.user_profile_update': 'profilini düzenledi',
    'admin.user_email_update': 'e-postasını değiştirdi', 'admin.user_role_set': 'rolünü değiştirdi', 'admin.user_2fa_disable': 'iki adımlı doğrulamasını kapattı',
    'admin.user_unlock': 'giriş kilidini açtı', 'admin.user_enable': 'hesabını açtı', 'admin.user_disable': 'hesabını kapattı', 'admin.user_sessions_clear': 'oturumunu kapattı',
    'admin.user_warning_create': 'uyarı gönderdi', 'admin.user_warning_dismiss': 'uyarıyı kapattı', 'admin.user_restrict': 'kısıtladı', 'admin.user_force_reset': 'şifre yenilemeye zorladı',
    'admin.rules_update': 'genel kuralları değiştirdi', 'admin.server_settings': 'sunucu ayarlarını değiştirdi', 'admin.server_icon': 'sunucu simgesini değiştirdi', 'admin.server_transfer': 'sunucuyu devretti',
    'admin.server_member_remove': 'sunucudan üye çıkardı', 'admin.server_channel_delete': 'kanal sildi', 'admin.server_invites_clear': 'sunucu davetlerini iptal etti', 'admin.server_unban': 'sunucu yasağını kaldırdı',
    'admin.group_settings': 'grup ayarlarını değiştirdi', 'admin.group_open': 'grubu yeniden açtı', 'admin.group_close': 'grubu kapattı', 'admin.group_avatar_remove': 'grup resmini kaldırdı', 'admin.group_transfer': 'grubu devretti',
    'admin.group_role': 'grup rolü değiştirdi', 'admin.group_member_remove': 'gruptan üye çıkardı', 'admin.group_invites_clear': 'grup davetlerini iptal etti',
    'admin.ip_ban': 'IP yasakladı', 'admin.ip_unban': 'IP yasağını kaldırdı', 'admin.server_delete': 'sunucu sildi', 'admin.report_update': 'raporu güncelledi',
    'admin.message_delete': 'mesaj sildi', 'admin.media_flag': 'medyayı işaretledi', 'admin.media_reviewed': 'medyayı inceledi', 'admin.content_filter_create': 'filtre ekledi',
    'admin.content_filter_delete': 'filtre sildi', 'admin.notification_broadcast': 'duyuru gönderdi', 'admin.notification_user': 'bildirim gönderdi',
    'admin.badge_create': 'rozet oluşturdu', 'admin.badge_update': 'rozeti düzenledi', 'admin.badge_delete': 'rozeti sildi', 'admin.badge_grant': 'rozet verdi', 'admin.badge_revoke': 'rozeti geri aldı', 'admin.badge_set': 'etiketini değiştirdi',
    'admin.premium_give': 'premium verdi', 'admin.premium_remove': 'premiumu aldı', 'admin.premium_code_create': 'premium kodu oluşturdu', 'admin.premium_code_update': 'premium kodunu düzenledi',
    'admin.system_setting_set': 'emoji/çıkartma kitaplığını güncelledi',
    'auth.login': 'giriş yaptı', 'auth.logout': 'çıkış yaptı', 'auth.reauth': 'şifresini doğruladı', 'auth.register': 'kayıt oldu', 'message.file_upload': 'dosya gönderdi',
    'message.link_warning': 'şüpheli link paylaştı', 'message.content_filter_blocked': 'filtreye takıldı (engellendi)', 'message.content_filter_flagged': 'filtreye takıldı (işaretlendi)'
};
const auditLabel = (entry) => AUDIT_LABELS[entry.action] || entry.action;

function auditDetail(entry) {
    const meta = entry.metadata;
    if (!meta || typeof meta !== 'object') return '';
    const parts = [];
    if (meta.minutes !== undefined && /mute|ban/.test(entry.action) && !/un(mute|ban)/.test(entry.action)) parts.push(DURATIONS.find(([value]) => value === meta.minutes)?.[1] || `${meta.minutes} dk`);
    if (meta.previous) parts.push(`${meta.previous} → ${meta.role || meta.email || ''}`);
    ['reason', 'title', 'message', 'name', 'username', 'ip', 'plan', 'slug', 'status'].forEach((key) => { if (meta[key] && typeof meta[key] !== 'object') parts.push(meta[key]); });
    return parts.join(' · ');
}

const auditRow = (entry, withActor = true) => `
    <li class="feed-row"><div>${withActor ? `<strong>${esc(entry.actor?.displayName || 'Sistem')}</strong> ` : ''}${entry.target && withActor ? `<button type="button" class="link" data-user="${Number(entry.target.id)}">@${esc(entry.target.username)}</button> için: ` : ''}${esc(auditLabel(entry))}
        ${auditDetail(entry) ? `<small>${esc(auditDetail(entry))}</small>` : ''}</div>${when(entry.createdAt)}</li>`;
