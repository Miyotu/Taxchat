const API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;
const BASE_URL = API_URL.replace(/\/api\/?$/, '');
const SERVER_IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp|gif|svg)$/i;
const CUSTOM_EMOJIS_KEY = 'chat.customEmojis';
const CUSTOM_STICKERS_KEY = 'chat.customStickers';

let currentSection = 'dashboard';
let inputModalResolve = null;
let inputModalReject = null;
let inputModalFields = [];
let reauthInProgress = false;
let customEmojiLibrary = [];
let customStickerLibrary = [];
let premiumPlanLibrary = [];
let premiumSubscriptionRows = [];
let premiumCodeRows = [];
let achievementRows = [];
let editingAchievementId = null;
let badgePreviewImageData = '';
let dashboardMetricLibrary = [];
let dashboardRangeLibrary = [];

function showToast(message, type = 'info') {
    const title = type === 'error' ? 'Hata!' : type === 'success' ? 'Başarılı!' : 'Bilgi';
    const icon = type === 'error'
        ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff6b6b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
        : type === 'success'
            ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#45d1b3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`
            : `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9aa3c6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    const accent = type === 'error' ? '#ff6b6b' : type === 'success' ? '#45d1b3' : '#9aa3c6';

    const toast = document.createElement('div');
    toast.className = `admin-toast admin-toast-${type}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.innerHTML = `
        <div class="admin-toast-icon" style="background: ${accent}1a; border-color: ${accent}33;">${icon}</div>
        <div class="admin-toast-content">
            <strong class="admin-toast-title" style="color: ${accent};">${title}</strong>
            <span class="admin-toast-message">${escapeHtml(message)}</span>
        </div>
        <button class="admin-toast-close" aria-label="Bildirimi kapat" type="button">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
        <div class="admin-toast-progress" style="background: linear-gradient(90deg, ${accent}, var(--color-primary));"></div>
    `;

    toast.style.position = 'fixed';
    toast.style.top = '24px';
    toast.style.right = '24px';
    toast.style.zIndex = '9999';

    document.body.appendChild(toast);

    const closeBtn = toast.querySelector('.admin-toast-close');
    closeBtn.addEventListener('click', () => {
        toast.classList.add('admin-toast-exit');
        setTimeout(() => toast.remove(), 250);
    });

    setTimeout(() => {
        toast.classList.add('admin-toast-exit');
        setTimeout(() => toast.remove(), 250);
    }, 4000);
}

async function getAuthHeaders() {
    const token = await window.electronAPI.store.get('token');
    if (!token) {
        window.electronAPI.navigate('login');
        return null;
    }
    return { 'Authorization': `Bearer ${token}` };
}

async function fetchJson(url, options = {}) {
    const headers = await getAuthHeaders();
    if (!headers) return null;
    const response = await fetch(url, {
        ...options,
        headers: { ...headers, ...(options.headers || {}) }
    });
    const data = await response.json();
    if (response.status === 401 && data?.code === 'REAUTH_REQUIRED' && !options._reauthTried) {
        const ok = await ensureReauth();
        if (ok) {
            return fetchJson(url, { ...options, _reauthTried: true });
        }
        showToast('Yeniden dogrulama tamamlanmadi', 'error');
        return data;
    }
    if (response.status === 401 && data?.code !== 'REAUTH_REQUIRED') {
        showToast(data.message || 'Oturum geçersiz, tekrar giriş yapın', 'error');
        window.electronAPI.navigate('login');
        return null;
    }
    if (!data?.success && response.status !== 401) {
        showToast(
            data?.message
                || (response.status === 403 ? 'Yetki gerekli' : 'Islem basarisiz'),
            'error'
        );
    }
    return data;
}

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatCount(value) {
    const number = Number(value || 0);
    return new Intl.NumberFormat('tr-TR').format(Number.isFinite(number) ? number : 0);
}

function safeJsonParse(value, fallback = []) {
    if (!value) return fallback;
    try {
        return JSON.parse(value);
    } catch (error) {
        return fallback;
    }
}

function normalizeServerAssetPath(value, fallbackDir = '') {
    const rawPath = String(value || '').trim();
    if (!rawPath) return '';

    let normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    normalized = normalized.replace(/^api\/+/i, '');

    const cleanFallbackDir = fallbackDir.replace(/^\/+|\/+$/g, '');
    if (cleanFallbackDir && !normalized.includes('/') && SERVER_IMAGE_FILE_PATTERN.test(normalized)) {
        normalized = `${cleanFallbackDir}/${normalized}`;
    }

    return normalized ? `/${normalized}` : '';
}

function shouldRewriteAssetHost(hostname) {
    const host = String(hostname || '').toLowerCase();
    return !host
        || host.startsWith('.')
        || host === 'aethrowire.com'
        || host === 'api.aethrowire.com'
        || host.endsWith('.aethrowire.com');
}

function resolveServerAssetUrl(url, fallbackDir = '') {
    if (!url) return '';
    const value = String(url).trim();
    if (!value) return '';
    if (value.startsWith('data:') || value.startsWith('blob:') || value.startsWith('file:')) return value;
    if (/^[A-Za-z]:[\\/]/.test(value)) {
        return `file:///${value.replace(/\\/g, '/')}`;
    }

    if (value.startsWith('//')) {
        const protocolRelativePath = value.replace(/^\/+/, '');
        if (!protocolRelativePath.includes('/') || /^api\//i.test(protocolRelativePath) || /^avatars\//i.test(protocolRelativePath)) {
            const assetPath = normalizeServerAssetPath(protocolRelativePath, fallbackDir);
            return assetPath ? `${BASE_URL}${assetPath}` : '';
        }

        try {
            const parsed = new URL(`https:${value}`);
            if (shouldRewriteAssetHost(parsed.hostname)) {
                const assetPath = normalizeServerAssetPath(parsed.pathname, fallbackDir);
                return assetPath ? `${BASE_URL}${assetPath}${parsed.search || ''}` : BASE_URL;
            }
            return `https:${value}`;
        } catch (e) {
            const assetPath = normalizeServerAssetPath(protocolRelativePath, fallbackDir);
            return assetPath ? `${BASE_URL}${assetPath}` : '';
        }
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
        try {
            const parsed = new URL(value);
            if (shouldRewriteAssetHost(parsed.hostname)) {
                const assetPath = normalizeServerAssetPath(parsed.pathname, fallbackDir);
                return assetPath ? `${BASE_URL}${assetPath}${parsed.search || ''}` : BASE_URL;
            }
        } catch (e) {
            const fallbackPath = value.replace(/^https?:\/\/\.?[^/]*\/?/i, '');
            const assetPath = normalizeServerAssetPath(fallbackPath || value, fallbackDir);
            return assetPath ? `${BASE_URL}${assetPath}` : '';
        }
        return value;
    }

    const assetPath = normalizeServerAssetPath(value, fallbackDir);
    return assetPath ? `${BASE_URL}${assetPath}` : '';
}

function resolveMediaUrl(url) {
    return resolveServerAssetUrl(url);
}

function formatDateTime(value) {
    if (!value) return '-';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '-';
    return date.toLocaleString('tr-TR');
}

function formatFileSize(bytes) {
    const size = Number(bytes);
    if (!Number.isFinite(size) || size <= 0) return '-';
    const units = ['B', 'KB', 'MB', 'GB'];
    let value = size;
    let unitIndex = 0;

    while (value >= 1024 && unitIndex < units.length - 1) {
        value /= 1024;
        unitIndex += 1;
    }

    return `${value.toFixed(value >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

function renderEmptyTableRow(columnCount, message) {
    return `<tr><td colspan="${columnCount}" class="admin-table-empty">${escapeHtml(message)}</td></tr>`;
}

function getModerationMessageTypeLabel(type) {
    const labels = {
        text: 'Text',
        image: 'Image',
        video: 'Video',
        audio: 'Audio',
        file: 'File',
        sticker: 'Sticker',
        gif: 'Gif',
        poll: 'Poll',
        system: 'System'
    };
    return labels[type] || type || 'Mesaj';
}

function updateModerationSummary(messages) {
    const rows = Array.isArray(messages) ? messages : [];
    const deletedCount = rows.filter((message) => message.isDeleted).length;
    const nonTextCount = rows.filter((message) => message.messageType && message.messageType !== 'text').length;
    const senderCount = new Set(rows.map((message) => String(message.senderId || '')).filter(Boolean)).size;

    document.getElementById('moderation-total-count').textContent = formatCount(rows.length);
    document.getElementById('moderation-deleted-count').textContent = formatCount(deletedCount);
    document.getElementById('moderation-nontext-count').textContent = formatCount(nonTextCount);
    document.getElementById('moderation-sender-count').textContent = formatCount(senderCount);
}

function renderModerationContextCell(message) {
    const conversationLabel = message.conversation?.name
        || (message.conversation?.type === 'group' ? `Grup #${message.conversationId}` : `Sohbet #${message.conversationId}`);
    const createdAt = formatDateTime(message.createdAt);
    const conversationMeta = message.conversation?.type === 'group' ? 'Grup sohbeti' : 'Ozel sohbet';

    return `
        <div class="moderation-context">
            <strong>${escapeHtml(conversationLabel || `Sohbet #${message.conversationId}`)}</strong>
            <div class="muted">${escapeHtml(conversationMeta)}</div>
            <div class="muted">Olusturulma: ${escapeHtml(createdAt)}</div>
        </div>
    `;
}

function renderModerationSenderCell(message) {
    const senderName = message.sender?.displayName || message.sender?.username || `Kullanici #${message.senderId}`;
    const senderMeta = message.sender?.username && message.sender?.displayName
        ? `@${message.sender.username}`
        : `ID: ${message.senderId}`;

    return `
        <div class="moderation-user">
            <strong>${escapeHtml(senderName)}</strong>
            <div class="muted">${escapeHtml(senderMeta)}</div>
            <div class="muted">Gonderen ID: ${escapeHtml(String(message.senderId || '-'))}</div>
        </div>
    `;
}

function renderModerationContentCell(message) {
    const isDeleted = !!message.isDeleted;
    const rawText = isDeleted ? (message.deletedContent || message.content || '') : (message.content || '');
    const previewText = rawText
        ? escapeHtml(String(rawText).slice(0, 220))
        : '';
    const fallbackText = message.fileName
        ? `${getModerationMessageTypeLabel(message.messageType)} • ${message.fileName}`
        : `${getModerationMessageTypeLabel(message.messageType)} icerigi`;
    const contentText = previewText || escapeHtml(fallbackText);
    const deletedMeta = isDeleted && message.deletedAt
        ? `Silinme: ${formatDateTime(message.deletedAt)}`
        : message.isEdited && message.editedAt
            ? `Duzenleme: ${formatDateTime(message.editedAt)}`
            : '';

    return `
        <div class="moderation-content">
            <div class="moderation-meta-row">
                <span class="moderation-type-chip">${escapeHtml(getModerationMessageTypeLabel(message.messageType))}</span>
                ${message.isEdited ? '<span class="chip">Duzenlendi</span>' : ''}
                ${isDeleted ? '<span class="chip danger">Silindi</span>' : '<span class="chip">Aktif</span>'}
            </div>
            <div class="moderation-content-preview${previewText ? '' : ' moderation-content-empty'}">${contentText}</div>
            ${deletedMeta ? `<div class="muted">${escapeHtml(deletedMeta)}</div>` : ''}
        </div>
    `;
}

function renderModerationStatusCell(message) {
    const statusBadges = [
        message.isDeleted ? '<span class="chip danger">Silindi</span>' : '<span class="chip">Aktif</span>'
    ];
    if (message.isEdited) {
        statusBadges.push('<span class="chip">Duzenlendi</span>');
    }

    return `
        <div class="moderation-content">
            <div class="moderation-meta-row">${statusBadges.join('')}</div>
            <div class="muted">Tur: ${escapeHtml(getModerationMessageTypeLabel(message.messageType))}</div>
            ${message.fileMimeType ? `<div class="muted">${escapeHtml(message.fileMimeType)}</div>` : ''}
        </div>
    `;
}

function resetModerationFilters() {
    const ids = ['moderation-user-id', 'moderation-conversation-id'];
    ids.forEach((id) => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });

    const typeSelect = document.getElementById('moderation-message-type');
    const limitSelect = document.getElementById('moderation-limit');
    const includeDeleted = document.getElementById('moderation-include-deleted');
    const onlyDeleted = document.getElementById('moderation-only-deleted');

    if (typeSelect) typeSelect.value = '';
    if (limitSelect) limitSelect.value = '100';
    if (includeDeleted) includeDeleted.checked = false;
    if (onlyDeleted) onlyDeleted.checked = false;
}

function buildPremiumCodeCandidate() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const chunk = () => Array.from(
        { length: 4 },
        () => alphabet[Math.floor(Math.random() * alphabet.length)]
    ).join('');
    return `TAX-${chunk()}-${chunk()}`;
}

function normalizePremiumPlanKey(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^premium-/, '');
}

function findPremiumPlan(value) {
    const normalized = String(value || '').trim();
    if (!normalized) return null;

    return premiumPlanLibrary.find((plan) => (
        String(plan.id) === normalized
        || String(plan.slug) === normalized
        || normalizePremiumPlanKey(plan.slug) === normalizePremiumPlanKey(normalized)
    )) || null;
}

function formatRemainingDays(days) {
    const numericDays = Number(days);
    if (!Number.isFinite(numericDays)) return '-';
    if (numericDays <= 0) return 'Bugun';
    if (numericDays === 1) return '1 gun';
    return `${numericDays} gun`;
}

function renderPremiumPlanSelect(selectId) {
    const select = document.getElementById(selectId);
    if (!select) return;

    const currentValue = select.value;
    if (!premiumPlanLibrary.length) return;

    select.innerHTML = premiumPlanLibrary.map((plan) => `
        <option value="${plan.id}">${escapeHtml(plan.name)} (${escapeHtml(normalizePremiumPlanKey(plan.slug))})</option>
    `).join('');

    const selectedPlan = findPremiumPlan(currentValue) || premiumPlanLibrary[0];
    if (selectedPlan) {
        select.value = String(selectedPlan.id);
    }
}

function syncPremiumDurationInput(selectId, inputId) {
    const select = document.getElementById(selectId);
    const input = document.getElementById(inputId);
    if (!select || !input) return;

    const selectedPlan = findPremiumPlan(select.value);
    if (selectedPlan?.durationDays) {
        input.value = String(selectedPlan.durationDays);
    }
}

async function loadPremiumPlans() {
    const data = await fetchJson(`${API_URL}/premium/plans`);
    if (!data?.success) return;

    premiumPlanLibrary = (data.data || []).filter((plan) => plan.slug !== 'free');
    renderPremiumPlanSelect('premium-plan');
    renderPremiumPlanSelect('premium-code-plan');
    syncPremiumDurationInput('premium-plan', 'premium-duration-days');
    syncPremiumDurationInput('premium-code-plan', 'premium-code-duration');
}

function renderMediaFileCell(item) {
    const mediaUrl = resolveMediaUrl(item.fileUrl);
    let thumbHtml = '<div class="media-thumb placeholder">📎</div>';

    if ((item.messageType === 'image' || item.messageType === 'sticker') && mediaUrl) {
        thumbHtml = `<img class="media-thumb" src="${mediaUrl}" alt="${escapeHtml(item.fileName || item.messageType)}">`;
    } else if (item.messageType === 'audio') {
        thumbHtml = '<div class="media-thumb placeholder">🎙️</div>';
    } else if (item.messageType === 'video') {
        thumbHtml = '<div class="media-thumb placeholder">🎥</div>';
    }

    return `
        <div class="media-file-cell">
            ${thumbHtml}
            <div class="media-meta">
                <strong>${escapeHtml(item.fileName || 'Dosya')}</strong>
                <div class="muted">${escapeHtml(item.fileMimeType || item.messageType || '')}</div>
                <div class="muted">${escapeHtml(formatFileSize(item.fileSize))}</div>
            </div>
        </div>
    `;
}

function openMediaPreview(item) {
    const modal = document.getElementById('media-preview-modal');
    const title = document.getElementById('media-preview-title');
    const body = document.getElementById('media-preview-body');
    if (!modal || !title || !body) return;

    const mediaUrl = resolveMediaUrl(item.fileUrl);
    title.textContent = item.fileName || 'Medya Önizleme';

    let previewHtml = `
        <div class="media-preview-surface">
            <div class="media-preview-stage">
                <div class="admin-list-item">Önizleme kullanılamıyor</div>
            </div>
            <div class="media-preview-meta">
                <div>Tür: ${escapeHtml(item.messageType || '-')}</div>
                <div>MIME: ${escapeHtml(item.fileMimeType || '-')}</div>
                <div>Boyut: ${escapeHtml(formatFileSize(item.fileSize))}</div>
                <div>Gönderen: ${escapeHtml(item.senderName || String(item.senderId || '-'))}</div>
                <div>Tarih: ${escapeHtml(formatDateTime(item.createdAt))}</div>
            </div>
        </div>
    `;

    if (mediaUrl) {
        if (item.messageType === 'image' || item.messageType === 'sticker') {
            previewHtml = `
                <div class="media-preview-surface">
                    <div class="media-preview-stage">
                        <img src="${mediaUrl}" alt="${escapeHtml(item.fileName || 'Medya')}">
                    </div>
                    <div class="media-preview-meta">
                        <div>Tür: ${escapeHtml(item.messageType || '-')}</div>
                        <div>MIME: ${escapeHtml(item.fileMimeType || '-')}</div>
                        <div>Boyut: ${escapeHtml(formatFileSize(item.fileSize))}</div>
                        <div>Gönderen: ${escapeHtml(item.senderName || String(item.senderId || '-'))}</div>
                        <div>Tarih: ${escapeHtml(formatDateTime(item.createdAt))}</div>
                        <a class="media-preview-download" href="${mediaUrl}" target="_blank" rel="noopener">Yeni pencerede aç</a>
                    </div>
                </div>
            `;
        } else if (item.messageType === 'audio') {
            previewHtml = `
                <div class="media-preview-surface">
                    <div class="media-preview-stage">
                        <audio controls autoplay src="${mediaUrl}"></audio>
                    </div>
                    <div class="media-preview-meta">
                        <div>Tür: Ses kaydı</div>
                        <div>MIME: ${escapeHtml(item.fileMimeType || '-')}</div>
                        <div>Boyut: ${escapeHtml(formatFileSize(item.fileSize))}</div>
                        <div>Gönderen: ${escapeHtml(item.senderName || String(item.senderId || '-'))}</div>
                        <div>Tarih: ${escapeHtml(formatDateTime(item.createdAt))}</div>
                        <a class="media-preview-download" href="${mediaUrl}" target="_blank" rel="noopener">Harici oynatıcıda aç</a>
                    </div>
                </div>
            `;
        } else if (item.messageType === 'video') {
            previewHtml = `
                <div class="media-preview-surface">
                    <div class="media-preview-stage">
                        <video controls autoplay src="${mediaUrl}"></video>
                    </div>
                    <div class="media-preview-meta">
                        <div>Tür: Video</div>
                        <div>MIME: ${escapeHtml(item.fileMimeType || '-')}</div>
                        <div>Boyut: ${escapeHtml(formatFileSize(item.fileSize))}</div>
                        <div>Gönderen: ${escapeHtml(item.senderName || String(item.senderId || '-'))}</div>
                        <div>Tarih: ${escapeHtml(formatDateTime(item.createdAt))}</div>
                        <a class="media-preview-download" href="${mediaUrl}" target="_blank" rel="noopener">Yeni pencerede aç</a>
                    </div>
                </div>
            `;
        } else {
            previewHtml = `
                <div class="media-preview-surface">
                    <div class="media-preview-stage">
                        <div class="admin-list-item">Bu dosya türü için gömülü önizleme yok.</div>
                    </div>
                    <div class="media-preview-meta">
                        <div>Tür: ${escapeHtml(item.messageType || '-')}</div>
                        <div>MIME: ${escapeHtml(item.fileMimeType || '-')}</div>
                        <div>Boyut: ${escapeHtml(formatFileSize(item.fileSize))}</div>
                        <div>Gönderen: ${escapeHtml(item.senderName || String(item.senderId || '-'))}</div>
                        <div>Tarih: ${escapeHtml(formatDateTime(item.createdAt))}</div>
                        <a class="media-preview-download" href="${mediaUrl}" target="_blank" rel="noopener">Dosyayı aç</a>
                    </div>
                </div>
            `;
        }
    }

    body.innerHTML = previewHtml;
    modal.classList.remove('hidden');
}

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        if (!file) {
            resolve('');
            return;
        }

        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

function renderBadgePreview() {
    const container = document.getElementById('badge-preview-badge');
    const helper = document.getElementById('badge-preview-helper');
    if (!container || !helper) return;

    const badgeLabel = document.getElementById('badge-label')?.value?.trim();
    const badgeColor = document.getElementById('badge-color')?.value?.trim() || '#45d1b3';
    const isVerified = !!document.getElementById('badge-verified')?.checked;
    const removeBadgeImage = !!document.getElementById('badge-remove-image')?.checked;
    const badgeImage = removeBadgeImage ? '' : badgePreviewImageData;
    const badgeText = badgeLabel || (badgeImage ? 'Özel Rozet' : '');
    const chips = [];

    if (isVerified) {
        chips.push('<span class="badge-preview-chip verified">Doğrulandı</span>');
    }

    if (badgeText) {
        chips.push(`
            <span class="badge-preview-chip" style="border-color:${escapeHtml(badgeColor)}; color:${escapeHtml(badgeColor)};">
                ${badgeImage ? `<img class="badge-preview-image" src="${badgeImage}" alt="Rozet görseli">` : ''}
                ${escapeHtml(badgeText)}
            </span>
        `);
    }

    container.innerHTML = chips.length ? chips.join('') : '<span class="muted">Henüz rozet etiketi girilmedi.</span>';

    if (removeBadgeImage) {
        helper.textContent = 'Kaydettiğinde mevcut rozet görseli kaldırılır.';
    } else if (badgeImage) {
        helper.textContent = 'Seçilen görsel, etiketle birlikte profil rozetinde kullanılacak.';
    } else {
        helper.textContent = 'Seçtiğin metin, renk ve görsel burada birlikte önizlenir.';
    }
}

async function refreshBadgePreviewImage() {
    const file = document.getElementById('badge-image-file')?.files?.[0];
    badgePreviewImageData = file ? await readFileAsDataUrl(file) : '';
    renderBadgePreview();
}

async function persistJsonSetting(key, value, description) {
    const data = await fetchJson(`${API_URL}/admin/system-settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            key,
            value: JSON.stringify(value),
            valueType: 'json',
            description
        })
    });

    if (data?.success) {
        await loadSystemSettings();
    }

    return data;
}

function renderCustomEmojiLibrary() {
    const container = document.getElementById('custom-emoji-list');
    if (!container) return;

    if (!customEmojiLibrary.length) {
        container.innerHTML = '<div class="admin-list-item">Henüz özel emoji yok.</div>';
        return;
    }

    container.innerHTML = customEmojiLibrary.map((emoji, index) => `
        <div class="library-item">
            <div class="library-item-media">
                ${emoji.imageUrl
                    ? `<img src="${emoji.imageUrl}" alt="${escapeHtml(emoji.name)}">`
                    : escapeHtml(emoji.unicode || '🙂')}
            </div>
            <div>
                <div class="library-item-title">${escapeHtml(emoji.name || emoji.shortcode)}</div>
                <div class="library-item-subtitle">:${escapeHtml(emoji.shortcode)}: • ${escapeHtml(emoji.category || 'custom')}</div>
            </div>
            <button class="btn btn-secondary" data-action="remove-custom-emoji" data-index="${index}">Kaldır</button>
        </div>
    `).join('');
}

function renderCustomStickerLibrary() {
    const container = document.getElementById('custom-sticker-list');
    if (!container) return;

    if (!customStickerLibrary.length) {
        container.innerHTML = '<div class="admin-list-item">Henüz özel sticker yok.</div>';
        return;
    }

    container.innerHTML = customStickerLibrary.map((sticker, index) => `
        <div class="library-item">
            <div class="library-item-media">
                ${sticker.imageUrl
                    ? `<img src="${sticker.imageUrl}" alt="${escapeHtml(sticker.name)}">`
                    : escapeHtml(sticker.emoji || '✨')}
            </div>
            <div>
                <div class="library-item-title">${escapeHtml(sticker.name || 'Sticker')}</div>
                <div class="library-item-subtitle">${escapeHtml(sticker.pack || 'Topluluk')} • ${escapeHtml(sticker.emoji || 'Görsel')}</div>
            </div>
            <button class="btn btn-secondary" data-action="remove-custom-sticker" data-index="${index}">Kaldır</button>
        </div>
    `).join('');
}

async function loadExpressionLibrary() {
    const data = await fetchJson(`${API_URL}/admin/system-settings`);
    if (!data?.success) return;

    const settings = new Map(data.data.map((setting) => [setting.setting_key, setting]));
    customEmojiLibrary = safeJsonParse(settings.get(CUSTOM_EMOJIS_KEY)?.setting_value, []);
    customStickerLibrary = safeJsonParse(settings.get(CUSTOM_STICKERS_KEY)?.setting_value, []);

    renderCustomEmojiLibrary();
    renderCustomStickerLibrary();
}

async function addCustomEmoji() {
    const name = document.getElementById('custom-emoji-name')?.value?.trim();
    const rawShortcode = document.getElementById('custom-emoji-shortcode')?.value?.trim();
    const unicode = document.getElementById('custom-emoji-unicode')?.value?.trim();
    const category = document.getElementById('custom-emoji-category')?.value?.trim() || 'custom';
    const file = document.getElementById('custom-emoji-file')?.files?.[0];
    const imageUrl = await readFileAsDataUrl(file);
    const shortcode = (rawShortcode || name || '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');

    if (!shortcode) return showToast('Emoji shortcode gerekli', 'error');
    if (!unicode && !imageUrl) return showToast('Emoji karakteri veya görseli gerekli', 'error');

    customEmojiLibrary = customEmojiLibrary.filter((item) => item.shortcode !== shortcode);
    customEmojiLibrary.unshift({
        id: shortcode,
        name: name || shortcode,
        shortcode,
        unicode: unicode || '',
        imageUrl: imageUrl || '',
        category
    });

    const data = await persistJsonSetting(
        CUSTOM_EMOJIS_KEY,
        customEmojiLibrary,
        'Sohbet istemcisinde gösterilen özel emoji tanımları'
    );

    if (data?.success) {
        document.getElementById('custom-emoji-name').value = '';
        document.getElementById('custom-emoji-shortcode').value = '';
        document.getElementById('custom-emoji-unicode').value = '';
        document.getElementById('custom-emoji-category').value = '';
        document.getElementById('custom-emoji-file').value = '';
        renderCustomEmojiLibrary();
        showToast('Özel emoji kaydedildi', 'success');
    }
}

async function addCustomSticker() {
    const pack = document.getElementById('custom-sticker-pack')?.value?.trim() || 'Topluluk';
    const icon = document.getElementById('custom-sticker-icon')?.value?.trim() || '✨';
    const name = document.getElementById('custom-sticker-name')?.value?.trim();
    const emoji = document.getElementById('custom-sticker-emoji')?.value?.trim();
    const file = document.getElementById('custom-sticker-file')?.files?.[0];
    const imageUrl = await readFileAsDataUrl(file);

    if (!name) return showToast('Sticker adı gerekli', 'error');
    if (!emoji && !imageUrl) return showToast('Sticker için görsel veya yedek emoji gerekli', 'error');

    const id = `${pack}_${name}`.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
    customStickerLibrary = customStickerLibrary.filter((item) => item.id !== id);
    customStickerLibrary.unshift({
        id,
        pack,
        icon,
        name,
        emoji: emoji || '',
        imageUrl: imageUrl || ''
    });

    const data = await persistJsonSetting(
        CUSTOM_STICKERS_KEY,
        customStickerLibrary,
        'Sohbet istemcisinde gösterilen özel sticker tanımları'
    );

    if (data?.success) {
        document.getElementById('custom-sticker-pack').value = '';
        document.getElementById('custom-sticker-icon').value = '';
        document.getElementById('custom-sticker-name').value = '';
        document.getElementById('custom-sticker-emoji').value = '';
        document.getElementById('custom-sticker-file').value = '';
        renderCustomStickerLibrary();
        showToast('Özel sticker kaydedildi', 'success');
    }
}

function openInputModal({ title, fields, confirmLabel = 'Onayla' }) {
    const modal = document.getElementById('admin-input-modal');
    const titleEl = document.getElementById('admin-input-title');
    const fieldsEl = document.getElementById('admin-input-fields');
    const confirmBtn = document.getElementById('admin-input-confirm');
    const cancelBtn = document.getElementById('admin-input-cancel');

    if (!modal || !titleEl || !fieldsEl || !confirmBtn || !cancelBtn) {
        return Promise.resolve(null);
    }

    titleEl.textContent = title;
    confirmBtn.textContent = confirmLabel;
    fieldsEl.innerHTML = '';
    inputModalFields = fields;

    fields.forEach((field) => {
        const wrapper = document.createElement('div');
        wrapper.className = `admin-form-field${field.span ? ' admin-form-span' : ''}`;
        const label = document.createElement('label');
        label.textContent = field.label;
        label.setAttribute('for', field.id);
        wrapper.appendChild(label);
        let input;
        if (field.type === 'textarea') {
            input = document.createElement('textarea');
            input.rows = field.rows || 3;
        } else {
            input = document.createElement('input');
            input.type = field.type || 'text';
        }
        input.id = field.id;
        input.placeholder = field.placeholder || '';
        if (field.value) input.value = field.value;
        wrapper.appendChild(input);
        fieldsEl.appendChild(wrapper);
    });

    modal.classList.remove('hidden');

    return new Promise((resolve, reject) => {
        inputModalResolve = resolve;
        inputModalReject = reject;
    });
}

function closeInputModal() {
    const modal = document.getElementById('admin-input-modal');
    if (modal) modal.classList.add('hidden');
    inputModalResolve = null;
    inputModalReject = null;
    inputModalFields = [];
}

async function ensureReauth() {
    if (reauthInProgress) return false;
    reauthInProgress = true;
    try {
        let lastPassword = '';
        let lastCode = '';

        while (true) {
            const result = await openInputModal({
                title: 'Yeniden Doğrula',
                confirmLabel: 'Doğrula',
                fields: [
                    { id: 'reauth-password', label: 'Şifre', type: 'password', placeholder: 'Şifreniz', value: lastPassword },
                    { id: 'reauth-code', label: 'Kod (opsiyonel)', type: 'text', placeholder: '2FA veya yedek kod', value: lastCode }
                ]
            });

            if (!result) return false;

            const password = (result['reauth-password'] || '').trim();
            const code = (result['reauth-code'] || '').trim();
            lastPassword = password;
            lastCode = code;

            if (!password) {
                showToast('Sifre gerekli', 'error');
                continue;
            }

            const headers = await getAuthHeaders();
            if (!headers) return false;
            const response = await fetch(`${API_URL}/auth/reauth`, {
                method: 'POST',
                headers: { ...headers, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    password,
                    ...(code ? { code } : {})
                })
            });
            const data = await response.json();
            if (data?.success) {
                showToast('Dogrulama basarili', 'success');
                return true;
            }

            showToast(data?.message || 'Dogrulama basarisiz', 'error');

            if (response.status !== 400 && response.status !== 401) {
                return false;
            }
        }
    } finally {
        closeInputModal();
        reauthInProgress = false;
    }
}

function switchSection(sectionId) {
    document.querySelectorAll('.admin-section').forEach(section => {
        section.classList.toggle('active', section.id === sectionId);
    });
    document.querySelectorAll('.admin-nav-item').forEach(item => {
        item.classList.toggle('active', item.dataset.section === sectionId);
    });
    currentSection = sectionId;
    const main = document.querySelector('.admin-main');
    if (main) {
        main.scrollTo({ top: 0, behavior: 'smooth' });
    }
}

function ensureDashboardFilters(data) {
    const metricSelect = document.getElementById('dashboard-metric');
    const rangeSelect = document.getElementById('dashboard-range');
    if (!metricSelect || !rangeSelect || !data) return;

    if (Array.isArray(data.availableMetrics) && data.availableMetrics.length) {
        dashboardMetricLibrary = data.availableMetrics;
    }
    if (Array.isArray(data.availableRanges) && data.availableRanges.length) {
        dashboardRangeLibrary = data.availableRanges;
    }

    const metricValue = data.metric?.id || metricSelect.value || 'messagesSent';
    const rangeValue = data.range?.id || rangeSelect.value || 'month';

    metricSelect.innerHTML = dashboardMetricLibrary.map((metric) => (
        `<option value="${escapeHtml(metric.id)}">${escapeHtml(metric.label)}</option>`
    )).join('');
    rangeSelect.innerHTML = dashboardRangeLibrary.map((range) => (
        `<option value="${escapeHtml(range.id)}">${escapeHtml(range.label)}</option>`
    )).join('');

    metricSelect.value = dashboardMetricLibrary.some((metric) => metric.id === metricValue)
        ? metricValue
        : (dashboardMetricLibrary[0]?.id || 'messagesSent');
    rangeSelect.value = dashboardRangeLibrary.some((range) => range.id === rangeValue)
        ? rangeValue
        : (dashboardRangeLibrary[0]?.id || 'month');
}

function renderDashboardSummary(data) {
    const summaryGrid = document.getElementById('dashboard-summary-grid');
    if (!summaryGrid) return;

    const summary = data.summary || {};
    const cards = [
        {
            label: summary.primaryLabel || 'Donem toplami',
            value: formatCount(summary.primaryValue),
            hint: `${data.range?.description || ''}`.trim()
        },
        {
            label: 'Son nokta',
            value: formatCount(summary.latestValue),
            hint: summary.deltaValue
                ? `${summary.deltaValue > 0 ? '+' : ''}${formatCount(summary.deltaValue)} onceki dilime gore`
                : 'Onceki dilime gore degisim yok'
        },
        {
            label: 'Zirve',
            value: formatCount(summary.peakValue),
            hint: summary.peakLabel ? `${summary.peakLabel} bucket zirvesi` : 'Zirve bulunamadi'
        },
        {
            label: 'Ortalama',
            value: formatCount(summary.averageValue),
            hint: `${data.metric?.label || 'Metrik'} icin ortalama yogunluk`
        }
    ];

    summaryGrid.innerHTML = cards.map((card) => `
        <div class="dashboard-summary-card">
            <p>${escapeHtml(card.label)}</p>
            <strong>${escapeHtml(card.value)}</strong>
            <span>${escapeHtml(card.hint)}</span>
        </div>
    `).join('');
}

function renderDashboardAxisLabels(labels) {
    const axis = document.getElementById('dashboard-chart-axis');
    if (!axis) return;

    const visibleIndexes = labels.length <= 6
        ? labels.map((_, index) => index)
        : Array.from(new Set([
            0,
            Math.floor((labels.length - 1) * 0.25),
            Math.floor((labels.length - 1) * 0.5),
            Math.floor((labels.length - 1) * 0.75),
            labels.length - 1
        ]));

    axis.innerHTML = visibleIndexes.map((index) => (
        `<span>${escapeHtml(labels[index] || '')}</span>`
    )).join('');
}

function renderDashboardChart(data) {
    const svg = document.getElementById('dashboard-chart-svg');
    const emptyState = document.getElementById('dashboard-chart-empty');
    const title = document.getElementById('dashboard-chart-title');
    const description = document.getElementById('dashboard-chart-description');
    if (!svg || !emptyState || !title || !description) return;

    const labels = Array.isArray(data.labels) ? data.labels : [];
    const values = Array.isArray(data.values) ? data.values.map((value) => Number(value || 0)) : [];
    const hasData = values.some((value) => value > 0);
    const width = 760;
    const height = 260;
    const padding = { top: 16, right: 18, bottom: 18, left: 18 };
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;
    const maxValue = Math.max(...values, 1);
    const barWidth = values.length ? innerWidth / values.length : innerWidth;

    title.textContent = `${data.metric?.label || 'Trend Analizi'} • ${data.range?.label || ''}`.trim();
    description.textContent = data.metric?.description || 'Secili metrik icin grafik verisi yukleniyor.';

    if (!values.length || !hasData) {
        svg.innerHTML = '';
        emptyState.classList.remove('hidden');
        renderDashboardAxisLabels(labels);
        renderDashboardSummary(data);
        return;
    }

    emptyState.classList.add('hidden');
    const gridLines = [0.25, 0.5, 0.75, 1].map((ratio) => {
        const y = padding.top + (innerHeight * (1 - ratio));
        const value = Math.round(maxValue * ratio);
        return `
            <line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="rgba(255,255,255,0.08)" stroke-width="1" stroke-dasharray="4 6"></line>
            <text x="${padding.left + 6}" y="${y - 6}" fill="rgba(230,235,255,0.55)" font-size="11">${escapeHtml(formatCount(value))}</text>
        `;
    }).join('');

    const bars = values.map((value, index) => {
        const safeValue = Number.isFinite(value) ? value : 0;
        const barHeight = maxValue > 0 ? (safeValue / maxValue) * innerHeight : 0;
        const x = padding.left + (index * barWidth) + Math.max(6, barWidth * 0.12);
        const y = padding.top + innerHeight - barHeight;
        const widthValue = Math.max(10, barWidth - Math.max(12, barWidth * 0.24));
        return `<rect x="${x}" y="${y}" width="${widthValue}" height="${Math.max(barHeight, 4)}" rx="10" fill="rgba(69,209,179,0.28)" stroke="rgba(69,209,179,0.5)" stroke-width="1"></rect>`;
    }).join('');

    const points = values.map((value, index) => {
        const safeValue = Number.isFinite(value) ? value : 0;
        const x = padding.left + (index * barWidth) + (barWidth / 2);
        const y = padding.top + innerHeight - ((safeValue / maxValue) * innerHeight);
        return `${x},${y}`;
    }).join(' ');

    const areaPath = values.map((value, index) => {
        const safeValue = Number.isFinite(value) ? value : 0;
        const x = padding.left + (index * barWidth) + (barWidth / 2);
        const y = padding.top + innerHeight - ((safeValue / maxValue) * innerHeight);
        return `${index === 0 ? 'M' : 'L'} ${x} ${y}`;
    }).join(' ');
    const area = `${areaPath} L ${padding.left + innerWidth} ${padding.top + innerHeight} L ${padding.left} ${padding.top + innerHeight} Z`;

    const dots = values.map((value, index) => {
        const safeValue = Number.isFinite(value) ? value : 0;
        const x = padding.left + (index * barWidth) + (barWidth / 2);
        const y = padding.top + innerHeight - ((safeValue / maxValue) * innerHeight);
        return `<circle cx="${x}" cy="${y}" r="4.5" fill="#7ce7d0" stroke="#0f1728" stroke-width="2"></circle>`;
    }).join('');

    svg.innerHTML = `
        ${gridLines}
        <path d="${area}" fill="rgba(69,209,179,0.12)"></path>
        ${bars}
        <polyline points="${points}" fill="none" stroke="#7ce7d0" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"></polyline>
        ${dots}
    `;

    renderDashboardAxisLabels(labels);
    renderDashboardSummary(data);
}

async function loadDashboardTrend() {
    const metric = document.getElementById('dashboard-metric')?.value || 'messagesSent';
    const range = document.getElementById('dashboard-range')?.value || 'month';
    const url = new URL(`${API_URL}/admin/dashboard/series`);
    url.searchParams.set('metric', metric);
    url.searchParams.set('range', range);
    const data = await fetchJson(url.toString());
    if (!data?.success) return;

    ensureDashboardFilters(data.data);
    renderDashboardChart(data.data);
}

async function ensureAdmin() {
    const data = await fetchJson(`${API_URL}/admin/status`);
    if (!data?.success || (!data.isAdmin && !data.isStaff)) {
        showToast('Admin yetkiniz yok', 'error');
        window.electronAPI.navigate('main');
        return false;
    }
    return true;
}

async function loadDashboard() {
    const data = await fetchJson(`${API_URL}/admin/dashboard`);
    if (!data?.success) return;
    document.getElementById('stat-total-users').textContent = data.data.totalUsers ?? '-';
    document.getElementById('stat-active-users').textContent = data.data.activeUsers ?? '-';
    document.getElementById('stat-active-sessions').textContent = data.data.activeSessions ?? '-';
    document.getElementById('stat-total-conversations').textContent = data.data.totalConversations ?? '-';
    document.getElementById('stat-total-messages').textContent = data.data.totalMessages ?? '-';
    document.getElementById('stat-open-reports').textContent = data.data.openReports ?? '-';
    await loadDashboardTrend();
}

async function loadSuspiciousActivity() {
    const minRisk = document.getElementById('suspicious-min-risk')?.value || '40';
    const url = new URL(`${API_URL}/admin/suspicious`);
    url.searchParams.set('minRisk', minRisk);
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#suspicious-table tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${item.id}</td>
            <td>${item.username}<div class="muted">${item.email}</div></td>
            <td>${item.riskScore}</td>
            <td>${item.ipCount}</td>
            <td>${item.deviceCount}</td>
            <td>${item.failedLogins}</td>
            <td>${item.lockedUntil ? new Date(item.lockedUntil).toLocaleString('tr-TR') : '-'}</td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadUsers() {
    const query = document.getElementById('user-search')?.value?.trim();
    const url = new URL(`${API_URL}/admin/users`);
    if (query) url.searchParams.set('search', query);
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#users-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;

    data.data.forEach(user => {
        const tr = document.createElement('tr');
        const statusChip = user.isBanned ? `<span class="chip danger">Banned</span>` : `<span class="chip">${user.status}</span>`;
        tr.innerHTML = `
            <td>${user.id}</td>
            <td>${user.username}<div class="muted">${user.email}</div></td>
            <td>${user.role}</td>
            <td>${statusChip}</td>
            <td>${user.riskScore}</td>
            <td class="table-actions">
                <button data-action="user-detail" data-id="${user.id}">Detay</button>
                <button data-action="risk-recalc" data-id="${user.id}">Skor</button>
                <button class="primary" data-action="role" data-id="${user.id}">Rol</button>
                <button data-action="restrict" data-id="${user.id}">Kısıtla</button>
                <button data-action="reset" data-id="${user.id}">Reset</button>
                <button data-action="sessions" data-id="${user.id}">Oturum</button>
                <button class="danger" data-action="ban" data-id="${user.id}">${user.isBanned ? 'Unban' : 'Ban'}</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadReports() {
    const status = document.getElementById('report-status-filter')?.value;
    const url = new URL(`${API_URL}/admin/reports`);
    if (status) url.searchParams.set('status', status);
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#reports-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(report => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${report.id}</td>
            <td>${report.reporter?.username || '-'}</td>
            <td>${report.target?.username || '-'}</td>
            <td>${report.reason}</td>
            <td>${report.status}</td>
            <td class="table-actions">
                <button class="primary" data-action="report-status" data-id="${report.id}" data-status="reviewing">İncele</button>
                <button data-action="report-status" data-id="${report.id}" data-status="resolved">Çözüldü</button>
                <button class="danger" data-action="report-status" data-id="${report.id}" data-status="rejected">Reddet</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadGroups() {
    const data = await fetchJson(`${API_URL}/admin/groups`);
    const tbody = document.querySelector('#groups-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(group => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${group.id}</td>
            <td>${group.name || '-'}</td>
            <td>${group.members}</td>
            <td>${group.isActive ? 'Aktif' : 'Pasif'}</td>
            <td>${group.createdBy ?? '-'}</td>
            <td class="table-actions">
                <button class="primary" data-action="group-members" data-id="${group.id}">Üyeler</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadPremiumSubscriptions() {
    const data = await fetchJson(`${API_URL}/admin/premium/subscriptions`);
    const tbody = document.querySelector('#premium-subscriptions-table tbody');
    const summary = document.getElementById('premium-subscriptions-summary');
    if (!tbody) return;

    tbody.innerHTML = '';
    premiumSubscriptionRows = data?.success ? (data.data || []) : [];

    if (summary) {
        summary.textContent = premiumSubscriptionRows.length
            ? `${premiumSubscriptionRows.length} aktif premium kullanici`
            : 'Aktif premium kullanici yok';
    }

    if (!data?.success) return;
    if (!premiumSubscriptionRows.length) {
        tbody.innerHTML = renderEmptyTableRow(7, 'Aktif premium kullanicisi bulunamadi.');
        return;
    }

    premiumSubscriptionRows.forEach((subscription) => {
        const userLabel = subscription.user?.displayName || subscription.user?.username || subscription.user?.email || '-';
        const userMeta = subscription.user?.email || '-';
        const planLabel = subscription.plan?.name || subscription.plan?.slug || '-';
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${subscription.id}</td>
            <td>${escapeHtml(userLabel)}<div class="muted">${escapeHtml(userMeta)}</div></td>
            <td>${escapeHtml(planLabel)}</td>
            <td>${escapeHtml(formatDateTime(subscription.startedAt))}</td>
            <td>${escapeHtml(formatDateTime(subscription.expiresAt))}</td>
            <td>${escapeHtml(formatRemainingDays(subscription.daysRemaining))}</td>
            <td class="table-actions">
                <button class="primary" data-action="premium-sub-edit" data-id="${subscription.id}">Duzenle</button>
                <button class="danger" data-action="premium-sub-remove" data-id="${subscription.id}">Kaldir</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadPremiumCodes() {
    const data = await fetchJson(`${API_URL}/admin/premium/codes`);
    const tbody = document.querySelector('#premium-codes-table tbody');
    const summary = document.getElementById('premium-codes-summary');
    if (!tbody) return;

    tbody.innerHTML = '';
    premiumCodeRows = data?.success ? (data.data || []) : [];

    if (summary) {
        summary.textContent = premiumCodeRows.length
            ? `${premiumCodeRows.length} premium kodu`
            : 'Henüz premium kodu yok';
    }

    if (!data?.success) return;
    if (!premiumCodeRows.length) {
        tbody.innerHTML = renderEmptyTableRow(7, 'Henüz premium kodu olusturulmadi.');
        return;
    }

    premiumCodeRows.forEach((premiumCode) => {
        const statusLabel = premiumCode.isActive ? 'Aktif' : 'Pasif';
        const usageLabel = `${premiumCode.redeemedCount}/${premiumCode.maxRedemptions}`;
        const expiresLabel = premiumCode.expiresAt ? formatDateTime(premiumCode.expiresAt) : 'Suresiz';
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${premiumCode.id}</td>
            <td>${escapeHtml(premiumCode.code)}<div class="muted">${escapeHtml(premiumCode.note || '')}</div></td>
            <td>${escapeHtml(premiumCode.plan?.name || '-')}</td>
            <td>${escapeHtml(String(premiumCode.durationDays || '-'))} gun</td>
            <td>${escapeHtml(usageLabel)}<div class="muted">${escapeHtml(expiresLabel)}</div></td>
            <td>${escapeHtml(statusLabel)}</td>
            <td class="table-actions">
                <button class="primary" data-action="premium-code-edit" data-id="${premiumCode.id}">Duzenle</button>
                <button data-action="premium-code-toggle" data-id="${premiumCode.id}">${premiumCode.isActive ? 'Pasif Yap' : 'Aktif Yap'}</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function resetAchievementForm() {
    editingAchievementId = null;
    const fields = [
        'achievement-name',
        'achievement-slug',
        'achievement-description',
        'achievement-color'
    ];
    fields.forEach((id) => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });
    const imageInput = document.getElementById('achievement-image-file');
    if (imageInput) imageInput.value = '';
    const activity = document.getElementById('achievement-activity');
    if (activity) activity.value = 'first_message';
    const threshold = document.getElementById('achievement-threshold');
    if (threshold) threshold.value = '1';
    const rarity = document.getElementById('achievement-rarity');
    if (rarity) rarity.value = 'common';
    const saveButton = document.getElementById('save-achievement');
    const resetButton = document.getElementById('reset-achievement-form');
    if (saveButton) saveButton.textContent = 'Basarim Ekle';
    resetButton?.classList.add('hidden');
}

function renderAchievementsTable() {
    const tbody = document.querySelector('#achievements-table tbody');
    const summary = document.getElementById('achievement-summary');
    if (!tbody) return;

    tbody.innerHTML = '';
    if (summary) {
        const activeCount = achievementRows.filter((item) => item.isActive).length;
        summary.textContent = achievementRows.length
            ? `${achievementRows.length} basarim • ${activeCount} aktif`
            : 'Basarim tanimi yok';
    }

    if (!achievementRows.length) {
        tbody.innerHTML = renderEmptyTableRow(7, 'Henüz basarim olusturulmadi.');
        return;
    }

    achievementRows.forEach((achievement) => {
        const imageMarkup = achievement.imageUrl
            ? `<img src="${resolveMediaUrl(achievement.imageUrl)}" alt="${escapeHtml(achievement.name)}">`
            : '🏆';
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${achievement.id}</td>
            <td>
                <div class="achievement-table-cell">
                    <div class="achievement-table-art">${imageMarkup}</div>
                    <div>
                        <strong>${escapeHtml(achievement.name)}</strong>
                        <div class="muted">${escapeHtml(achievement.description || '')}</div>
                        <div class="muted">${escapeHtml(achievement.rarity || 'common')}</div>
                    </div>
                </div>
            </td>
            <td>${escapeHtml(achievement.activityLabel || achievement.activityKey || '-')}</td>
            <td>${escapeHtml(String(achievement.threshold || 1))}</td>
            <td>${escapeHtml(formatCount(achievement.earnedCount || 0))}</td>
            <td>${achievement.isActive ? '<span class="chip">Aktif</span>' : '<span class="chip danger">Pasif</span>'}</td>
            <td class="table-actions">
                <button class="primary" data-action="achievement-edit" data-id="${achievement.id}">Duzenle</button>
                <button data-action="achievement-toggle" data-id="${achievement.id}">${achievement.isActive ? 'Pasif Yap' : 'Aktif Yap'}</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadAchievements() {
    const data = await fetchJson(`${API_URL}/admin/achievements`);
    achievementRows = data?.success ? (data.data || []) : [];
    renderAchievementsTable();
}

async function saveAchievement() {
    const name = document.getElementById('achievement-name')?.value?.trim();
    const slug = document.getElementById('achievement-slug')?.value?.trim();
    const description = document.getElementById('achievement-description')?.value?.trim();
    const activityKey = document.getElementById('achievement-activity')?.value;
    const threshold = document.getElementById('achievement-threshold')?.value?.trim();
    const rarity = document.getElementById('achievement-rarity')?.value;
    const color = document.getElementById('achievement-color')?.value?.trim();
    const imageFile = document.getElementById('achievement-image-file')?.files?.[0];

    if (!name || !description) {
        showToast('Basarim adi ve aciklamasi gerekli', 'error');
        return;
    }

    const formData = new FormData();
    formData.append('name', name);
    formData.append('description', description);
    formData.append('activityKey', activityKey || 'first_message');
    formData.append('threshold', threshold || '1');
    formData.append('rarity', rarity || 'common');
    if (slug) formData.append('slug', slug);
    if (color) formData.append('color', color);
    if (imageFile) formData.append('image', imageFile);

    const url = editingAchievementId
        ? `${API_URL}/admin/achievements/${editingAchievementId}`
        : `${API_URL}/admin/achievements`;
    const method = editingAchievementId ? 'PATCH' : 'POST';

    const data = await fetchJson(url, {
        method,
        body: formData
    });

    if (data?.success) {
        showToast(data.message || (editingAchievementId ? 'Basarim guncellendi' : 'Basarim eklendi'), 'success');
        resetAchievementForm();
        await loadAchievements();
    } else {
        showToast(data?.message || 'Basarim kaydedilemedi', 'error');
    }
}

function startAchievementEdit(achievementId) {
    const achievement = achievementRows.find((item) => Number(item.id) === Number(achievementId));
    if (!achievement) return;

    editingAchievementId = achievement.id;
    const fieldMap = {
        'achievement-name': achievement.name || '',
        'achievement-slug': achievement.slug || '',
        'achievement-description': achievement.description || '',
        'achievement-color': achievement.color || '',
        'achievement-threshold': String(achievement.threshold || 1)
    };

    Object.entries(fieldMap).forEach(([id, value]) => {
        const input = document.getElementById(id);
        if (input) input.value = value;
    });

    const activity = document.getElementById('achievement-activity');
    if (activity) activity.value = achievement.activityKey || 'first_message';
    const rarity = document.getElementById('achievement-rarity');
    if (rarity) rarity.value = achievement.rarity || 'common';
    const imageInput = document.getElementById('achievement-image-file');
    if (imageInput) imageInput.value = '';

    const saveButton = document.getElementById('save-achievement');
    const resetButton = document.getElementById('reset-achievement-form');
    if (saveButton) saveButton.textContent = 'Basarimi Guncelle';
    resetButton?.classList.remove('hidden');
    document.getElementById('achievement-name')?.focus();
}

async function toggleAchievementStatus(achievementId) {
    const achievement = achievementRows.find((item) => Number(item.id) === Number(achievementId));
    if (!achievement) return;

    const data = await fetchJson(`${API_URL}/admin/achievements/${achievement.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            name: achievement.name,
            slug: achievement.slug,
            description: achievement.description,
            activityKey: achievement.activityKey,
            threshold: achievement.threshold,
            rarity: achievement.rarity,
            color: achievement.color,
            isActive: !achievement.isActive
        })
    });

    if (data?.success) {
        showToast(data.message || 'Basarim durumu guncellendi', 'success');
        await loadAchievements();
    } else {
        showToast(data?.message || 'Basarim durumu guncellenemedi', 'error');
    }
}

async function loadMessages() {
    const userId = document.getElementById('moderation-user-id')?.value?.trim();
    const conversationId = document.getElementById('moderation-conversation-id')?.value?.trim();
    const messageType = document.getElementById('moderation-message-type')?.value;
    const limit = document.getElementById('moderation-limit')?.value || '100';
    const includeDeleted = document.getElementById('moderation-include-deleted')?.checked;
    const onlyDeleted = document.getElementById('moderation-only-deleted')?.checked;
    const url = new URL(`${API_URL}/admin/messages`);
    if (userId) url.searchParams.set('userId', userId);
    if (conversationId) url.searchParams.set('conversationId', conversationId);
    if (messageType) url.searchParams.set('messageType', messageType);
    if (limit) url.searchParams.set('limit', limit);
    if (includeDeleted || onlyDeleted) url.searchParams.set('includeDeleted', 'true');
    if (onlyDeleted) url.searchParams.set('deletedOnly', 'true');
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#messages-table tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!data?.success) {
        updateModerationSummary([]);
        return;
    }

    const rows = data.data || [];
    updateModerationSummary(rows);

    if (!rows.length) {
        tbody.innerHTML = renderEmptyTableRow(6, 'Filtrelere uygun moderasyon kaydı bulunamadı.');
        return;
    }

    rows.forEach((msg) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${msg.id}</td>
            <td>${renderModerationContextCell(msg)}</td>
            <td>${renderModerationSenderCell(msg)}</td>
            <td>${renderModerationContentCell(msg)}</td>
            <td>${renderModerationStatusCell(msg)}</td>
            <td class="table-actions">
                <button data-action="message-edits" data-id="${msg.id}">Geçmiş</button>
                ${msg.isDeleted ? '' : `<button class="danger" data-action="message-delete" data-id="${msg.id}">Sil</button>`}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadMedia() {
    const type = document.getElementById('media-type-filter')?.value;
    const status = document.getElementById('media-status-filter')?.value;
    const url = new URL(`${API_URL}/admin/media`);
    if (type) url.searchParams.set('type', type);
    if (status) url.searchParams.set('status', status);
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#media-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    const mediaItems = (data.data || []).filter((item) => item.messageType !== 'gif');
    if (!mediaItems.length) {
        tbody.innerHTML = renderEmptyTableRow(6, 'Gösterilecek medya kaydı bulunamadı.');
        return;
    }
    mediaItems.forEach(item => {
        const flagStatus = item.flag?.status === 'open' ? 'Flagli' : item.flag ? 'İncelendi' : '-';
        const senderName = item.sender?.display_name || item.sender?.username || String(item.senderId || '-');
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${item.id}</td>
            <td>${item.messageType}</td>
            <td>${escapeHtml(senderName)}</td>
            <td>${renderMediaFileCell(item)}</td>
            <td>${flagStatus}</td>
            <td class="table-actions">
                <button
                    data-action="media-open"
                    data-url="${item.fileUrl || ''}"
                    data-type="${item.messageType || ''}"
                    data-name="${escapeHtml(item.fileName || '')}"
                    data-mime="${escapeHtml(item.fileMimeType || '')}"
                    data-size="${item.fileSize || ''}"
                    data-created-at="${item.createdAt || ''}"
                    data-sender="${escapeHtml(senderName)}"
                    data-sender-id="${item.senderId || ''}"
                >Aç</button>
                <button data-action="media-flag" data-id="${item.id}">Flag</button>
                <button data-action="media-review" data-id="${item.id}">Temiz</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadIpHistory() {
    const userId = document.getElementById('ip-history-user-id')?.value?.trim();
    const ip = document.getElementById('ip-history-ip')?.value?.trim();
    const deviceId = document.getElementById('ip-history-device-id')?.value?.trim();
    const activeOnly = document.getElementById('ip-history-active-only')?.checked;
    const from = document.getElementById('ip-history-from')?.value;
    const to = document.getElementById('ip-history-to')?.value;
    const url = new URL(`${API_URL}/admin/ip-history`);
    if (userId) url.searchParams.set('userId', userId);
    if (ip) url.searchParams.set('ip', ip);
    if (deviceId) url.searchParams.set('deviceId', deviceId);
    if (activeOnly) url.searchParams.set('activeOnly', 'true');
    if (from) url.searchParams.set('from', from);
    if (to) url.searchParams.set('to', to);
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#ip-history-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    if (!data.data?.length) {
        tbody.innerHTML = renderEmptyTableRow(7, 'IP veya cihaz geçmişi bulunamadı.');
        return;
    }
    data.data.forEach(item => {
        const deviceLabel = item.devices?.length ? item.devices.join(', ') : (item.deviceName || item.deviceId || '-');
        const appLabel = item.apps?.length ? item.apps.join(', ') : (item.appName || '-');
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${item.id}</td>
            <td>${item.userId}</td>
            <td>${item.ip || '-'}<div class="muted">${item.sessionCount || 1} oturum</div></td>
            <td>${escapeHtml(deviceLabel)}</td>
            <td>${escapeHtml(appLabel)}<div class="muted">Son: ${escapeHtml(formatDateTime(item.lastActivity))}</div></td>
            <td>${item.isActive ? 'Aktif' : 'Kapalı'}</td>
            <td class="table-actions">
                <button data-action="ip-block" data-user="${item.userId}" data-ip="${item.ip || ''}">IP Blok</button>
                <button data-action="device-block" data-user="${item.userId}" data-device="${item.deviceId || ''}">Cihaz Blok</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function exportIpHistory() {
    const headers = await getAuthHeaders();
    if (!headers) return;
    const userId = document.getElementById('ip-history-user-id')?.value?.trim();
    const ip = document.getElementById('ip-history-ip')?.value?.trim();
    const deviceId = document.getElementById('ip-history-device-id')?.value?.trim();
    const activeOnly = document.getElementById('ip-history-active-only')?.checked;
    const from = document.getElementById('ip-history-from')?.value;
    const to = document.getElementById('ip-history-to')?.value;
    const url = new URL(`${API_URL}/admin/ip-history/export`);
    if (userId) url.searchParams.set('userId', userId);
    if (ip) url.searchParams.set('ip', ip);
    if (deviceId) url.searchParams.set('deviceId', deviceId);
    if (activeOnly) url.searchParams.set('activeOnly', 'true');
    if (from) url.searchParams.set('from', from);
    if (to) url.searchParams.set('to', to);

    const response = await fetch(url.toString(), { headers });
    if (!response.ok) {
        showToast('Export başarısız', 'error');
        return;
    }

    const blob = await response.blob();
    const link = document.createElement('a');
    const now = new Date();
    const fileName = `ip_history_${now.toISOString().replace(/[:.]/g, '-')}.csv`;
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
}

async function exportCsv(url, filenamePrefix) {
    const headers = await getAuthHeaders();
    if (!headers) return;
    const response = await fetch(url, { headers });
    if (!response.ok) {
        showToast('Export başarısız', 'error');
        return;
    }
    const blob = await response.blob();
    const link = document.createElement('a');
    const now = new Date();
    link.href = URL.createObjectURL(blob);
    link.download = `${filenamePrefix}_${now.toISOString().replace(/[:.]/g, '-')}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
}

async function openPdf(url) {
    const headers = await getAuthHeaders();
    if (!headers) return;
    const response = await fetch(url, { headers });
    if (!response.ok) {
        showToast('Export başarısız', 'error');
        return;
    }
    const html = await response.text();
    const win = window.open('', '_blank');
    if (win) {
        win.document.write(html);
        win.document.close();
    } else {
        showToast('Popup engellendi', 'error');
    }
}

async function loadWarnings() {
    const data = await fetchJson(`${API_URL}/admin/warnings`);
    const tbody = document.querySelector('#warnings-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(warn => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${warn.id}</td>
            <td>${warn.user_id}</td>
            <td>${warn.title}</td>
            <td>${warn.severity}</td>
            <td>${warn.is_active ? 'Aktif' : 'Kapalı'}</td>
            <td class="table-actions">
                <button data-action="warning-dismiss" data-id="${warn.id}">Kapat</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadContentFilters() {
    const data = await fetchJson(`${API_URL}/admin/content-filters`);
    const tbody = document.querySelector('#filters-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    if (!data.data?.length) {
        tbody.innerHTML = renderEmptyTableRow(6, 'Henüz içerik filtresi tanımlanmadı.');
        return;
    }
    data.data.forEach(filter => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${filter.id}</td>
            <td>${escapeHtml(filter.pattern)}</td>
            <td>${filter.filter_type}</td>
            <td>${filter.action_type}</td>
            <td>${filter.case_sensitive ? 'Duyarlı' : 'Esnek'}</td>
            <td class="table-actions">
                <button class="danger" data-action="filter-delete" data-id="${filter.id}">Sil</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadSystemSettings() {
    const data = await fetchJson(`${API_URL}/admin/system-settings`);
    const tbody = document.querySelector('#system-settings-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(setting => {
        const rawValue = setting.setting_value ?? '';
        const valuePreview = String(rawValue).length > 120
            ? `${String(rawValue).slice(0, 120)}...`
            : String(rawValue);
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${setting.setting_key}</td>
            <td>${escapeHtml(valuePreview)}</td>
            <td>${setting.value_type}</td>
            <td>${setting.description ?? ''}</td>
        `;
        tbody.appendChild(tr);
    });
    renderCustomEmojiLibrary();
    renderCustomStickerLibrary();
}

async function loadFeatureFlags() {
    const data = await fetchJson(`${API_URL}/admin/feature-flags`);
    const tbody = document.querySelector('#flags-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(flag => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${flag.flag_key}</td>
            <td>${flag.enabled ? 'Enabled' : 'Disabled'}</td>
            <td>${flag.description ?? ''}</td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadAuditLogs() {
    const userId = document.getElementById('audit-user-id')?.value?.trim();
    const action = document.getElementById('audit-action')?.value?.trim();
    const url = new URL(`${API_URL}/admin/audit-logs`);
    if (userId) url.searchParams.set('userId', userId);
    if (action) url.searchParams.set('action', action);
    const data = await fetchJson(url.toString());
    const tbody = document.querySelector('#audit-table tbody');
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(log => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${log.id}</td>
            <td>${log.userId ?? '-'}</td>
            <td>${log.action}</td>
            <td>${new Date(log.createdAt).toLocaleString('tr-TR')}</td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadAnnouncements() {
    const data = await fetchJson(`${API_URL}/admin/announcements`);
    const tbody = document.querySelector('#announcements-table tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!data?.success) return;
    data.data.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${item.id}</td>
            <td>${item.title}</td>
            <td>${item.totalRecipients}</td>
            <td>${item.readCount}</td>
            <td>${new Date(item.createdAt).toLocaleString('tr-TR')}</td>
            <td class="table-actions">
                <button class="primary" data-action="announcement-reads" data-id="${item.id}">Detay</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function loadUserDetail(userId) {
    const data = await fetchJson(`${API_URL}/admin/users/${userId}/overview`);
    if (!data?.success) return;
    const modal = document.getElementById('user-detail-modal');
    const body = document.getElementById('user-detail-body');
    const user = data.data.user;
    document.getElementById('user-detail-title').textContent = `${user.username} • ${user.email}`;

    const buildList = (items, formatter) => {
        if (!items?.length) return '<div class="admin-list-item">Kayıt yok</div>';
        return items.map((item) => `<div class="admin-list-item">${formatter(item)}</div>`).join('');
    };

    body.innerHTML = `
        <div class="admin-detail-grid">
            <div class="admin-detail-card">
                <h4>Profil</h4>
                <div>Kullanıcı: ${user.username}</div>
                <div>Rol: ${user.role}</div>
                <div>Durum: ${user.status}</div>
                <div>Risk: ${user.riskScore}</div>
                <div>Ban: ${user.isBanned ? 'Evet' : 'Hayır'}</div>
                <div>Oluşturma: ${new Date(user.createdAt).toLocaleString('tr-TR')}</div>
            </div>
            <div class="admin-detail-card">
                <h4>İstatistik</h4>
                <div>Mesaj sayısı: ${data.data.messageCount}</div>
                <div>Son görülme: ${user.lastSeen ? new Date(user.lastSeen).toLocaleString('tr-TR') : '-'}</div>
            </div>
            <div class="admin-detail-card">
                <h4>Risk Sinyalleri</h4>
                <div>Skor: ${data.data.risk?.score ?? user.riskScore}</div>
                <div>Başarısız giriş: ${data.data.risk?.signals?.failedLogins ?? 0}</div>
                <div>Kilitli deneme: ${data.data.risk?.signals?.lockedAttempts ?? 0}</div>
                <div>IP sayısı: ${data.data.risk?.signals?.ipCount ?? 0}</div>
                <div>Cihaz sayısı: ${data.data.risk?.signals?.deviceCount ?? 0}</div>
                <div>Açık rapor: ${data.data.risk?.signals?.openReports ?? 0}</div>
                <div>Aktif uyarı: ${data.data.risk?.signals?.activeWarnings ?? 0}</div>
            </div>
        </div>
        <div class="admin-detail-card">
            <h4>IP / Cihaz Geçmişi</h4>
            <div class="admin-list">${buildList(data.data.sessions, (s) => `${s.ip_address || '-'} • ${s.device_name || 'Cihaz'} • ${s.app_name || '-'} • ${s.is_active ? 'Aktif' : 'Kapalı'}`)}</div>
        </div>
        <div class="admin-detail-card">
            <h4>Son Raporlar</h4>
            <div class="admin-list">${buildList(data.data.reports, (r) => `${r.reason} • ${r.status} • ${new Date(r.created_at).toLocaleString('tr-TR')}`)}</div>
        </div>
        <div class="admin-detail-card">
            <h4>Son Uyarılar</h4>
            <div class="admin-list">${buildList(data.data.warnings, (w) => `${w.title} • ${w.severity} • ${w.is_active ? 'Aktif' : 'Kapalı'}`)}</div>
        </div>
        <div class="admin-detail-card">
            <h4>Giriş Denemeleri (Email)</h4>
            <div class="admin-list">${buildList(data.data.authAttempts, (a) => `${a.identifier} • ${a.attempts} • ${a.locked_until ? `Kilitli: ${new Date(a.locked_until).toLocaleString('tr-TR')}` : 'Açık'}`)}</div>
        </div>
        <div class="admin-detail-card">
            <h4>Audit Log</h4>
            <div class="admin-list">${buildList(data.data.auditLogs, (l) => `${l.action} • ${new Date(l.created_at).toLocaleString('tr-TR')}`)}</div>
        </div>
    `;
    modal.classList.remove('hidden');
}

async function handleUserAction(action, userId) {
    if (action === 'ban') {
        const result = await openInputModal({
            title: 'Ban Uygula',
            confirmLabel: 'Banla',
            fields: [
                { id: 'ban-reason', label: 'Ban nedeni (opsiyonel)', type: 'text', placeholder: 'Sebep' },
                { id: 'ban-until', label: 'Bitiş tarihi (YYYY-MM-DD) opsiyonel', type: 'text', placeholder: '2026-02-01' }
            ]
        });
        if (!result) return;
        const reason = result['ban-reason'] || '';
        const until = result['ban-until'] || '';
        const data = await fetchJson(`${API_URL}/admin/users/ban`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, reason, until: until || null })
        });
        if (data?.success) showToast('Ban uygulandı', 'success');
    }
    if (action === 'unban') {
        const data = await fetchJson(`${API_URL}/admin/users/unban`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId })
        });
        if (data?.success) showToast('Ban kaldırıldı', 'success');
    }
    if (action === 'restrict') {
        const result = await openInputModal({
            title: 'Kısıtlama',
            confirmLabel: 'Kaydet',
            fields: [
                { id: 'restrict-until', label: 'Kısıtlama bitiş tarihi (YYYY-MM-DD)', type: 'text', placeholder: '2026-02-01' }
            ]
        });
        if (!result) return;
        const until = result['restrict-until'];
        if (!until) return showToast('Tarih gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/users/restrict`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, until })
        });
        if (data?.success) showToast('Kısıtlama güncellendi', 'success');
    }
    if (action === 'reset') {
        const data = await fetchJson(`${API_URL}/admin/users/force-reset`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, enabled: true })
        });
        if (data?.success) showToast('Reset zorlandı', 'success');
    }
    if (action === 'sessions') {
        const data = await fetchJson(`${API_URL}/admin/users/close-sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId })
        });
        if (data?.success) showToast('Oturumlar kapatıldı', 'success');
    }
    if (action === 'role') {
        const result = await openInputModal({
            title: 'Rol Değiştir',
            confirmLabel: 'Kaydet',
            fields: [
                { id: 'role-name', label: 'Rol (user/moderator/support/read-only/admin/superadmin)', type: 'text', placeholder: 'user' }
            ]
        });
        if (!result) return;
        const role = result['role-name'];
        if (!role) return;
        const data = await fetchJson(`${API_URL}/admin/users/role`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, role })
        });
        if (data?.success) showToast('Rol güncellendi', 'success');
    }
    await loadUsers();
}

async function createPremiumCode() {
    const plan = document.getElementById('premium-code-plan')?.value;
    const durationDays = document.getElementById('premium-code-duration')?.value?.trim();
    const maxRedemptions = document.getElementById('premium-code-max-redemptions')?.value?.trim();
    const code = document.getElementById('premium-code-value')?.value?.trim();
    const expiresAt = document.getElementById('premium-code-expires-at')?.value;
    const note = document.getElementById('premium-code-note')?.value?.trim();

    if (!plan) return showToast('Premium plan secin', 'error');
    if (!durationDays) return showToast('Kod suresi gerekli', 'error');

    const data = await fetchJson(`${API_URL}/admin/premium/codes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            planId: plan,
            durationDays,
            maxRedemptions,
            code,
            expiresAt: expiresAt || null,
            note
        })
    });

    if (data?.success) {
        const createdCode = data.data?.code || data.data?.codeValue || data.data?.code;
        showToast(createdCode ? `Kod olusturuldu: ${createdCode}` : 'Premium kodu olusturuldu', 'success');
        document.getElementById('premium-code-value').value = '';
        document.getElementById('premium-code-note').value = '';
        document.getElementById('premium-code-expires-at').value = '';
        await loadPremiumCodes();
    }
}

async function openPremiumSubscriptionEditor(subscriptionId) {
    const subscription = premiumSubscriptionRows.find((row) => row.id === subscriptionId);
    if (!subscription) {
        showToast('Premium abonelik kaydi bulunamadi', 'error');
        return;
    }

    const result = await openInputModal({
        title: 'Premium Abonelik Duzenle',
        confirmLabel: 'Kaydet',
        fields: [
            {
                id: 'premium-sub-plan',
                label: 'Plan (basic/pro/ultimate veya slug)',
                type: 'text',
                value: subscription.plan?.displayKey || normalizePremiumPlanKey(subscription.plan?.slug || '')
            },
            {
                id: 'premium-sub-extend-days',
                label: 'Eklenecek gun',
                type: 'number',
                value: '30'
            }
        ]
    });

    if (!result) return;

    const plan = result['premium-sub-plan']?.trim();
    const extendDays = result['premium-sub-extend-days']?.trim();
    if (!plan && !extendDays) {
        return showToast('Plan veya sure girin', 'error');
    }

    const data = await fetchJson(`${API_URL}/admin/premium/subscriptions/${subscriptionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            plan: plan || undefined,
            extendDays: extendDays || undefined
        })
    });

    if (data?.success) {
        showToast('Premium abonelik guncellendi', 'success');
        await loadPremiumSubscriptions();
    }
}

async function removePremiumForSubscription(subscriptionId) {
    const subscription = premiumSubscriptionRows.find((row) => row.id === subscriptionId);
    if (!subscription?.user?.username) {
        showToast('Premium kullanicisi bulunamadi', 'error');
        return;
    }

    const data = await fetchJson(`${API_URL}/admin/premium/remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: subscription.user.username })
    });

    if (data?.success) {
        showToast('Premium kaldirildi', 'success');
        await loadPremiumSubscriptions();
    }
}

async function openPremiumCodeEditor(codeId) {
    const premiumCode = premiumCodeRows.find((row) => row.id === codeId);
    if (!premiumCode) {
        showToast('Premium kodu bulunamadi', 'error');
        return;
    }

    const result = await openInputModal({
        title: 'Premium Kodu Duzenle',
        confirmLabel: 'Kaydet',
        fields: [
            {
                id: 'premium-code-edit-value',
                label: 'Kod',
                type: 'text',
                value: premiumCode.code || ''
            },
            {
                id: 'premium-code-edit-plan',
                label: 'Plan (basic/pro/ultimate veya slug)',
                type: 'text',
                value: premiumCode.plan?.displayKey || normalizePremiumPlanKey(premiumCode.plan?.slug || '')
            },
            {
                id: 'premium-code-edit-duration',
                label: 'Sure (gun)',
                type: 'number',
                value: String(premiumCode.durationDays || 30)
            },
            {
                id: 'premium-code-edit-max',
                label: 'Maksimum kullanim',
                type: 'number',
                value: String(premiumCode.maxRedemptions || 1)
            },
            {
                id: 'premium-code-edit-expires-at',
                label: 'Kod son kullanma (YYYY-MM-DD, bos = suresiz)',
                type: 'text',
                value: premiumCode.expiresAt ? new Date(premiumCode.expiresAt).toISOString().slice(0, 10) : ''
            },
            {
                id: 'premium-code-edit-note',
                label: 'Not',
                type: 'text',
                value: premiumCode.note || '',
                span: true
            },
            {
                id: 'premium-code-edit-active',
                label: 'Aktif mi? (true/false)',
                type: 'text',
                value: premiumCode.isActive ? 'true' : 'false'
            }
        ]
    });

    if (!result) return;

    const data = await fetchJson(`${API_URL}/admin/premium/codes/${codeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            code: result['premium-code-edit-value']?.trim(),
            plan: result['premium-code-edit-plan']?.trim(),
            durationDays: result['premium-code-edit-duration']?.trim(),
            maxRedemptions: result['premium-code-edit-max']?.trim(),
            expiresAt: result['premium-code-edit-expires-at']?.trim(),
            note: result['premium-code-edit-note'],
            isActive: result['premium-code-edit-active']?.trim()
        })
    });

    if (data?.success) {
        showToast('Premium kodu guncellendi', 'success');
        await loadPremiumCodes();
    }
}

async function togglePremiumCodeStatus(codeId) {
    const premiumCode = premiumCodeRows.find((row) => row.id === codeId);
    if (!premiumCode) {
        showToast('Premium kodu bulunamadi', 'error');
        return;
    }

    const data = await fetchJson(`${API_URL}/admin/premium/codes/${codeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            isActive: !premiumCode.isActive
        })
    });

    if (data?.success) {
        showToast(!premiumCode.isActive ? 'Premium kodu aktif edildi' : 'Premium kodu pasif yapildi', 'success');
        await loadPremiumCodes();
    }
}

async function init() {
    document.getElementById('minimize-btn')?.addEventListener('click', () => window.electronAPI.window.minimize());
    document.getElementById('maximize-btn')?.addEventListener('click', () => window.electronAPI.window.maximize());
    document.getElementById('close-btn')?.addEventListener('click', () => window.electronAPI.window.close());
    document.getElementById('back-to-app')?.addEventListener('click', () => window.electronAPI.navigate('main'));

    document.querySelectorAll('.admin-nav-item').forEach(item => {
        item.addEventListener('click', () => {
            switchSection(item.dataset.section);
        });
    });

    document.getElementById('refresh-dashboard')?.addEventListener('click', loadDashboard);
    document.getElementById('refresh-dashboard-trend')?.addEventListener('click', loadDashboardTrend);
    document.getElementById('dashboard-metric')?.addEventListener('change', loadDashboardTrend);
    document.getElementById('dashboard-range')?.addEventListener('change', loadDashboardTrend);
    document.getElementById('refresh-suspicious')?.addEventListener('click', loadSuspiciousActivity);
    document.getElementById('suspicious-min-risk')?.addEventListener('change', loadSuspiciousActivity);
    document.getElementById('refresh-users')?.addEventListener('click', loadUsers);
    document.getElementById('user-search')?.addEventListener('change', loadUsers);
    document.getElementById('refresh-reports')?.addEventListener('click', loadReports);
    document.getElementById('export-reports-csv')?.addEventListener('click', async () => {
        const status = document.getElementById('report-status-filter')?.value;
        const url = new URL(`${API_URL}/admin/reports/export`);
        if (status) url.searchParams.set('status', status);
        await exportCsv(url.toString(), 'user_reports');
    });
    document.getElementById('export-reports-pdf')?.addEventListener('click', async () => {
        const status = document.getElementById('report-status-filter')?.value;
        const url = new URL(`${API_URL}/admin/reports/export`);
        if (status) url.searchParams.set('status', status);
        url.searchParams.set('format', 'pdf');
        await openPdf(url.toString());
    });
    document.getElementById('report-status-filter')?.addEventListener('change', loadReports);
    document.getElementById('refresh-groups')?.addEventListener('click', loadGroups);
    document.getElementById('load-messages')?.addEventListener('click', loadMessages);
    document.getElementById('reset-moderation-filters')?.addEventListener('click', async () => {
        resetModerationFilters();
        await loadMessages();
    });
    document.getElementById('moderation-message-type')?.addEventListener('change', loadMessages);
    document.getElementById('moderation-limit')?.addEventListener('change', loadMessages);
    document.getElementById('moderation-include-deleted')?.addEventListener('change', (event) => {
        if (!event.target.checked) {
            const onlyDeleted = document.getElementById('moderation-only-deleted');
            if (onlyDeleted) onlyDeleted.checked = false;
        }
        loadMessages();
    });
    document.getElementById('moderation-only-deleted')?.addEventListener('change', (event) => {
        if (event.target.checked) {
            const includeDeleted = document.getElementById('moderation-include-deleted');
            if (includeDeleted) includeDeleted.checked = true;
        }
        loadMessages();
    });
    ['moderation-user-id', 'moderation-conversation-id'].forEach((id) => {
        document.getElementById(id)?.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                loadMessages();
            }
        });
    });
    document.getElementById('refresh-media')?.addEventListener('click', loadMedia);
    document.getElementById('media-type-filter')?.addEventListener('change', loadMedia);
    document.getElementById('media-status-filter')?.addEventListener('change', loadMedia);
    document.getElementById('refresh-ip-history')?.addEventListener('click', loadIpHistory);
    document.getElementById('export-ip-history')?.addEventListener('click', exportIpHistory);
    document.getElementById('ip-history-active-only')?.addEventListener('change', loadIpHistory);
    document.getElementById('block-device-btn')?.addEventListener('click', async () => {
        const userId = document.getElementById('block-user-id')?.value?.trim();
        const ipAddress = document.getElementById('block-ip')?.value?.trim();
        const deviceId = document.getElementById('block-device-id')?.value?.trim();
        const label = document.getElementById('block-label')?.value?.trim();
        if (!userId || (!ipAddress && !deviceId)) {
            return showToast('User ID ve ip/device gerekli', 'error');
        }
        const data = await fetchJson(`${API_URL}/admin/device-block`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, ipAddress, deviceId, label })
        });
        if (data?.success) {
            showToast('Blok kuralı eklendi', 'success');
            loadIpHistory();
        }
    });
    document.getElementById('refresh-warnings')?.addEventListener('click', loadWarnings);
    document.getElementById('add-filter')?.addEventListener('click', async () => {
        const pattern = document.getElementById('filter-pattern')?.value?.trim();
        const filterType = document.getElementById('filter-type')?.value;
        const actionType = document.getElementById('filter-action')?.value;
        const caseSensitive = document.getElementById('filter-case-sensitive')?.checked;
        if (!pattern) return showToast('Pattern gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/content-filters`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pattern, filterType, actionType, caseSensitive })
        });
        if (data?.success) {
            showToast(data.message || 'Filtre eklendi', 'success');
            document.getElementById('filter-pattern').value = '';
            document.getElementById('filter-case-sensitive').checked = false;
            loadContentFilters();
        }
    });
    document.getElementById('save-system-setting')?.addEventListener('click', async () => {
        const key = document.getElementById('system-setting-key')?.value?.trim();
        const value = document.getElementById('system-setting-value')?.value?.trim();
        const valueType = document.getElementById('system-setting-type')?.value;
        if (!key) return showToast('Anahtar gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/system-settings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key, value, valueType })
        });
        if (data?.success) {
            showToast('Ayar güncellendi', 'success');
            loadSystemSettings();
        }
    });
    document.getElementById('save-flag')?.addEventListener('click', async () => {
        const key = document.getElementById('flag-key')?.value?.trim();
        const enabled = document.getElementById('flag-enabled')?.value === 'true';
        const description = document.getElementById('flag-desc')?.value?.trim();
        if (!key) return showToast('Flag key gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/feature-flags`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key, enabled, description })
        });
        if (data?.success) {
            showToast('Flag güncellendi', 'success');
            loadFeatureFlags();
        }
    });
    document.getElementById('refresh-audit')?.addEventListener('click', loadAuditLogs);
    document.getElementById('export-audit-csv')?.addEventListener('click', async () => {
        const userId = document.getElementById('audit-user-id')?.value?.trim();
        const action = document.getElementById('audit-action')?.value?.trim();
        const url = new URL(`${API_URL}/admin/audit-logs/export`);
        if (userId) url.searchParams.set('userId', userId);
        if (action) url.searchParams.set('action', action);
        await exportCsv(url.toString(), 'audit_logs');
    });
    document.getElementById('export-audit-pdf')?.addEventListener('click', async () => {
        const userId = document.getElementById('audit-user-id')?.value?.trim();
        const action = document.getElementById('audit-action')?.value?.trim();
        const url = new URL(`${API_URL}/admin/audit-logs/export`);
        if (userId) url.searchParams.set('userId', userId);
        if (action) url.searchParams.set('action', action);
        url.searchParams.set('format', 'pdf');
        await openPdf(url.toString());
    });
    document.getElementById('refresh-announcements')?.addEventListener('click', loadAnnouncements);
    document.getElementById('refresh-achievements')?.addEventListener('click', loadAchievements);
    document.getElementById('save-achievement')?.addEventListener('click', saveAchievement);
    document.getElementById('reset-achievement-form')?.addEventListener('click', resetAchievementForm);
    document.getElementById('create-warning')?.addEventListener('click', async () => {
        const userId = document.getElementById('warning-user-id')?.value?.trim();
        if (!userId) return showToast('Kullanıcı ID gerekli', 'error');
        const result = await openInputModal({
            title: 'Uyarı Gönder',
            confirmLabel: 'Gönder',
            fields: [
                { id: 'warning-title', label: 'Uyarı başlığı', type: 'text', placeholder: 'Başlık' },
                { id: 'warning-message', label: 'Uyarı mesajı', type: 'textarea', rows: 4, placeholder: 'Mesaj', span: true }
            ]
        });
        if (!result) return;
        const title = result['warning-title'];
        const message = result['warning-message'];
        if (!title || !message) return showToast('Başlık ve mesaj gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/warnings`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId, title, message })
        });
        if (data?.success) {
            showToast('Uyarı gönderildi', 'success');
            loadWarnings();
        }
    });

    document.getElementById('notification-broadcast')?.addEventListener('change', (event) => {
        const checked = event.target.checked;
        const userIdInput = document.getElementById('notification-user-id');
        if (userIdInput) {
            userIdInput.disabled = checked;
            if (checked) userIdInput.value = '';
        }
    });

    document.querySelectorAll('[data-open-section]').forEach((item) => {
        item.addEventListener('click', () => {
            const sectionId = item.dataset.openSection;
            if (sectionId) switchSection(sectionId);
        });
    });

    document.querySelectorAll('[data-scroll-target]').forEach((item) => {
        item.addEventListener('click', () => {
            const targetId = item.dataset.scrollTarget;
            const target = targetId ? document.getElementById(targetId) : null;
            target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });

    ['badge-label', 'badge-color', 'badge-verified', 'badge-remove-image'].forEach((id) => {
        const input = document.getElementById(id);
        input?.addEventListener('input', renderBadgePreview);
        input?.addEventListener('change', renderBadgePreview);
    });

    document.getElementById('badge-image-file')?.addEventListener('change', refreshBadgePreviewImage);

    document.getElementById('send-notification')?.addEventListener('click', async () => {
        const broadcast = document.getElementById('notification-broadcast')?.checked;
        const userId = document.getElementById('notification-user-id')?.value?.trim();
        const title = document.getElementById('notification-title')?.value?.trim();
        const body = document.getElementById('notification-body')?.value?.trim();
        if (!title || !body) return showToast('Başlık ve içerik gerekli', 'error');
        if (!broadcast && !userId) return showToast('Kullanıcı ID gerekli', 'error');

        const data = await fetchJson(`${API_URL}/admin/notifications`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                userId: broadcast ? null : userId,
                title,
                body,
                broadcast: !!broadcast
            })
        });

        if (data?.success) {
            showToast(broadcast ? 'Duyuru gönderildi' : 'Bildirim gönderildi', 'success');
            document.getElementById('notification-title').value = '';
            document.getElementById('notification-body').value = '';
            if (broadcast) {
                loadAnnouncements();
            }
        }
    });

    document.getElementById('save-badge')?.addEventListener('click', async () => {
        const userId = document.getElementById('badge-user-id')?.value?.trim();
        const username = document.getElementById('badge-username')?.value?.trim();
        const badgeLabel = document.getElementById('badge-label')?.value?.trim();
        const badgeColor = document.getElementById('badge-color')?.value?.trim();
        const isVerified = document.getElementById('badge-verified')?.checked;
        const badgeImageFile = document.getElementById('badge-image-file')?.files?.[0];
        const removeBadgeImage = document.getElementById('badge-remove-image')?.checked;
        if (!userId && !username) return showToast('Kullanıcı ID veya username gerekli', 'error');
        if (!badgeLabel && !badgeColor && !isVerified && !badgeImageFile && !removeBadgeImage) {
            return showToast('En az bir rozet alanı doldur', 'error');
        }

        const formData = new FormData();
        if (userId) formData.append('userId', userId);
        if (username) formData.append('username', username);
        if (badgeLabel) formData.append('badgeLabel', badgeLabel);
        if (badgeColor) formData.append('badgeColor', badgeColor);
        formData.append('isVerified', isVerified ? 'true' : 'false');
        if (badgeImageFile) formData.append('badgeImage', badgeImageFile);
        if (removeBadgeImage) formData.append('removeBadgeImage', 'true');

        const data = await fetchJson(`${API_URL}/admin/badge`, {
            method: 'POST',
            body: formData
        });

        if (data?.success) {
            showToast('Rozet güncellendi', 'success');
            const imageInput = document.getElementById('badge-image-file');
            const removeInput = document.getElementById('badge-remove-image');
            if (imageInput) imageInput.value = '';
            if (removeInput) removeInput.checked = false;
            badgePreviewImageData = '';
            renderBadgePreview();
        }
    });

    document.getElementById('add-custom-emoji')?.addEventListener('click', addCustomEmoji);
    document.getElementById('add-custom-sticker')?.addEventListener('click', addCustomSticker);
    document.getElementById('premium-plan')?.addEventListener('change', () => syncPremiumDurationInput('premium-plan', 'premium-duration-days'));
    document.getElementById('premium-code-plan')?.addEventListener('change', () => syncPremiumDurationInput('premium-code-plan', 'premium-code-duration'));
    document.getElementById('refresh-premium-subscriptions')?.addEventListener('click', loadPremiumSubscriptions);
    document.getElementById('refresh-premium-codes')?.addEventListener('click', loadPremiumCodes);
    document.getElementById('premium-code-generate')?.addEventListener('click', () => {
        const input = document.getElementById('premium-code-value');
        if (input) input.value = buildPremiumCodeCandidate();
    });
    document.getElementById('premium-code-create')?.addEventListener('click', createPremiumCode);

    document.getElementById('premium-give')?.addEventListener('click', async () => {
        const username = document.getElementById('premium-username')?.value?.trim();
        const plan = document.getElementById('premium-plan')?.value;
        const durationDays = document.getElementById('premium-duration-days')?.value?.trim();
        if (!username) return showToast('Username/email gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/premium/give`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, plan, durationDays })
        });
        if (data?.success) {
            showToast('Premium verildi', 'success');
            loadPremiumSubscriptions();
        }
    });

    document.getElementById('premium-remove')?.addEventListener('click', async () => {
        const username = document.getElementById('premium-username')?.value?.trim();
        if (!username) return showToast('Username/email gerekli', 'error');
        const data = await fetchJson(`${API_URL}/admin/premium/remove`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username })
        });
        if (data?.success) {
            showToast('Premium kaldırıldı', 'success');
            loadPremiumSubscriptions();
        }
    });

    document.body.addEventListener('click', async (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        if (target.dataset.action === 'user-detail') {
            await loadUserDetail(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'ban') {
            const userId = parseInt(target.dataset.id, 10);
            const row = target.closest('tr');
            const isBanned = row?.querySelector('.chip.danger');
            await handleUserAction(isBanned ? 'unban' : 'ban', userId);
        }
        if (target.dataset.action === 'restrict') {
            await handleUserAction('restrict', parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'reset') {
            await handleUserAction('reset', parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'sessions') {
            await handleUserAction('sessions', parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'role') {
            await handleUserAction('role', parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'risk-recalc') {
            const userId = parseInt(target.dataset.id, 10);
            const data = await fetchJson(`${API_URL}/admin/users/${userId}/risk-score`, {
                method: 'POST'
            });
            if (data?.success) {
                showToast('Risk skoru güncellendi', 'success');
                loadUsers();
            }
        }
        if (target.dataset.action === 'premium-sub-edit') {
            await openPremiumSubscriptionEditor(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'premium-sub-remove') {
            await removePremiumForSubscription(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'premium-code-edit') {
            await openPremiumCodeEditor(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'premium-code-toggle') {
            await togglePremiumCodeStatus(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'achievement-edit') {
            startAchievementEdit(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'achievement-toggle') {
            await toggleAchievementStatus(parseInt(target.dataset.id, 10));
        }
        if (target.dataset.action === 'report-status') {
            const reportId = target.dataset.id;
            const status = target.dataset.status;
            const data = await fetchJson(`${API_URL}/admin/reports/${reportId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status })
            });
            if (data?.success) {
                showToast('Rapor güncellendi', 'success');
                loadReports();
            }
        }
        if (target.dataset.action === 'message-delete') {
            const messageId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/messages/${messageId}/delete`, {
                method: 'POST'
            });
            if (data?.success) {
                showToast('Mesaj silindi', 'success');
                loadMessages();
            }
        }
        if (target.dataset.action === 'media-open') {
            openMediaPreview({
                fileUrl: target.dataset.url || '',
                messageType: target.dataset.type || '',
                fileName: target.dataset.name || '',
                fileMimeType: target.dataset.mime || '',
                fileSize: target.dataset.size || '',
                createdAt: target.dataset.createdAt || '',
                senderName: target.dataset.sender || '',
                senderId: target.dataset.senderId || ''
            });
        }
        if (target.dataset.action === 'media-flag') {
            const messageId = target.dataset.id;
            const reason = prompt('Flag nedeni (opsiyonel):') || '';
            const data = await fetchJson(`${API_URL}/admin/media/${messageId}/flag`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason })
            });
            if (data?.success) {
                showToast('Medya işaretlendi', 'success');
                loadMedia();
            }
        }
        if (target.dataset.action === 'media-review') {
            const messageId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/media/${messageId}/review`, { method: 'POST' });
            if (data?.success) {
                showToast('Medya incelendi', 'success');
                loadMedia();
            }
        }
        if (target.dataset.action === 'ip-block') {
            const userId = target.dataset.user;
            const ipAddress = target.dataset.ip;
            if (!ipAddress) return;
            const data = await fetchJson(`${API_URL}/admin/device-block`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, ipAddress })
            });
            if (data?.success) {
                showToast('IP bloklandı', 'success');
                loadIpHistory();
            }
        }
        if (target.dataset.action === 'device-block') {
            const userId = target.dataset.user;
            const deviceId = target.dataset.device;
            if (!deviceId) return;
            const data = await fetchJson(`${API_URL}/admin/device-block`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, deviceId })
            });
            if (data?.success) {
                showToast('Cihaz bloklandı', 'success');
                loadIpHistory();
            }
        }
        if (target.dataset.action === 'message-edits') {
            const messageId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/messages/${messageId}/edits`);
            if (data?.success) {
                const body = document.getElementById('message-edit-body');
                body.innerHTML = (data.data || []).map((edit) => {
                    const editor = edit.editor?.display_name || edit.editor?.username || '-';
                    const when = edit.editedAt ? new Date(edit.editedAt).toLocaleString('tr-TR') : '-';
                    return `
                        <div class="admin-detail-card">
                            <div><strong>${escapeHtml(editor)}</strong> • ${escapeHtml(when)}</div>
                            <div class="muted">Önce:</div>
                            <div>${escapeHtml((edit.oldContent || '').slice(0, 600))}</div>
                            <div class="muted" style="margin-top:8px;">Sonra:</div>
                            <div>${escapeHtml((edit.newContent || '').slice(0, 600))}</div>
                        </div>
                    `;
                }).join('') || '<div class="admin-list-item">Kayıt yok</div>';
                document.getElementById('message-edit-modal')?.classList.remove('hidden');
            }
        }
        if (target.dataset.action === 'announcement-reads') {
            const announcementId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/announcements/${announcementId}/reads`);
            if (data?.success) {
                const body = document.getElementById('announcement-reads-body');
                body.innerHTML = (data.data || []).map((row) => {
                    const name = row.user?.display_name || row.user?.username || row.user?.email || '-';
                    const status = row.isRead ? 'Okundu' : 'Okunmadı';
                    const when = row.readAt ? new Date(row.readAt).toLocaleString('tr-TR') : '-';
                    return `<div class="admin-list-item">${name} • ${status} • ${when}</div>`;
                }).join('') || '<div class="admin-list-item">Kayıt yok</div>';
                document.getElementById('announcement-reads-modal')?.classList.remove('hidden');
            }
        }
        if (target.dataset.action === 'warning-dismiss') {
            const warningId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/warnings/${warningId}/dismiss`, { method: 'POST' });
            if (data?.success) {
                showToast('Uyarı kapatıldı', 'success');
                loadWarnings();
            }
        }
        if (target.dataset.action === 'remove-custom-emoji') {
            const index = parseInt(target.dataset.index, 10);
            if (!Number.isFinite(index)) return;
            customEmojiLibrary.splice(index, 1);
            const data = await persistJsonSetting(
                CUSTOM_EMOJIS_KEY,
                customEmojiLibrary,
                'Sohbet istemcisinde gösterilen özel emoji tanımları'
            );
            if (data?.success) {
                renderCustomEmojiLibrary();
                showToast('Özel emoji kaldırıldı', 'success');
            }
        }
        if (target.dataset.action === 'remove-custom-sticker') {
            const index = parseInt(target.dataset.index, 10);
            if (!Number.isFinite(index)) return;
            customStickerLibrary.splice(index, 1);
            const data = await persistJsonSetting(
                CUSTOM_STICKERS_KEY,
                customStickerLibrary,
                'Sohbet istemcisinde gösterilen özel sticker tanımları'
            );
            if (data?.success) {
                renderCustomStickerLibrary();
                showToast('Özel sticker kaldırıldı', 'success');
            }
        }
        if (target.dataset.action === 'filter-delete') {
            const filterId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/content-filters/${filterId}`, { method: 'DELETE' });
            if (data?.success) {
                showToast('Filtre silindi', 'success');
                loadContentFilters();
            }
        }
        if (target.dataset.action === 'group-members') {
            const groupId = target.dataset.id;
            const data = await fetchJson(`${API_URL}/admin/groups/${groupId}/members`);
            if (data?.success) {
                const body = document.getElementById('group-members-body');
                body.innerHTML = data.data.map((member) => `
                    <div class="admin-list-item">${member.user?.username || '-'} • ${member.role}</div>
                `).join('') || '<div class="admin-list-item">Kayıt yok</div>';
                document.getElementById('group-members-modal')?.classList.remove('hidden');
            }
        }
    });

    document.querySelectorAll('[data-modal-close]').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.dataset.modalClose;
            document.getElementById(targetId)?.classList.add('hidden');
            if (targetId === 'media-preview-modal') {
                const body = document.getElementById('media-preview-body');
                if (body) body.innerHTML = '';
            }
            if (targetId === 'admin-input-modal' && inputModalResolve) {
                inputModalResolve(null);
                inputModalResolve = null;
                inputModalReject = null;
                inputModalFields = [];
            }
        });
    });

    document.getElementById('admin-input-cancel')?.addEventListener('click', () => {
        if (inputModalResolve) inputModalResolve(null);
        closeInputModal();
    });

    document.getElementById('admin-input-confirm')?.addEventListener('click', () => {
        const values = {};
        inputModalFields.forEach((field) => {
            const el = document.getElementById(field.id);
            values[field.id] = el ? el.value : '';
        });
        if (inputModalResolve) inputModalResolve(values);
        closeInputModal();
    });

    document.querySelectorAll('.admin-modal-backdrop').forEach(backdrop => {
        backdrop.addEventListener('click', () => {
            const modal = backdrop.closest('.admin-modal');
            modal?.classList.add('hidden');
            if (modal?.id === 'media-preview-modal') {
                const body = document.getElementById('media-preview-body');
                if (body) body.innerHTML = '';
            }
            if (modal?.id === 'admin-input-modal' && inputModalResolve) {
                inputModalResolve(null);
                inputModalResolve = null;
                inputModalReject = null;
                inputModalFields = [];
            }
        });
    });

    if (!(await ensureAdmin())) return;

    renderBadgePreview();
    resetAchievementForm();
    await loadPremiumPlans();
    await loadDashboard();
    await loadSuspiciousActivity();
    await loadUsers();
    await loadReports();
    await loadGroups();
    await loadMessages();
    await loadPremiumSubscriptions();
    await loadPremiumCodes();
    await loadAchievements();
    await loadMedia();
    await loadIpHistory();
    await loadWarnings();
    await loadContentFilters();
    await loadSystemSettings();
    await loadExpressionLibrary();
    await loadFeatureFlags();
    await loadAuditLogs();
    await loadAnnouncements();
}

document.addEventListener('DOMContentLoaded', init);
