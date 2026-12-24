// Settings.js - Settings Page Logic - FULLY WORKING VERSION

const API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;
const BASE_URL = API_URL.replace(/\/api\/?$/, '');
const SERVER_IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp|gif|svg)$/i;
const SERVER_ASSET_DIR_PATTERN = '(avatars|media|uploads|files|banners|badges|stickers|emojis)';

// State
let currentUser = null;
let currentSettings = {};
let currentSection = 'profile';
let twoFactorBackupCodes = [];
let premiumPlans = [];
let profileLinkEntries = [];
let draggedProfileLinkId = null;
let profileLinkDragEndedAt = 0;
let activeAppearanceTab = 'theme';
let activeAppearancePreviewMode = 'theme';
let appearanceBaselineSettings = null;
const settingsDashboardBaselines = new Map();
let currentPremiumStatus = {
    plan: null,
    subscription: null,
    isPremium: false
};

function readSettingsDashboardState(section) {
    if (!section) return [];

    return Array.from(section.querySelectorAll('input[id], select[id], textarea[id]'))
        .filter((control) => {
            const type = String(control.type || '').toLowerCase();
            return !('notASetting' in control.dataset) && !['button', 'submit', 'reset', 'file', 'hidden', 'password', 'text', 'email', 'url'].includes(type);
        })
        .map((control) => ({
            id: control.id,
            kind: (control.type === 'checkbox' || control.type === 'radio') ? 'checked' : 'value',
            value: (control.type === 'checkbox' || control.type === 'radio') ? control.checked : control.value
        }));
}

function applySettingsDashboardState(section, state) {
    if (!section || !Array.isArray(state)) return;

    state.forEach((entry) => {
        const control = document.getElementById(entry.id);
        if (!control || !section.contains(control)) return;

        const previousValue = entry.kind === 'checked' ? control.checked : control.value;
        if (entry.kind === 'checked') {
            control.checked = Boolean(entry.value);
        } else {
            control.value = String(entry.value ?? '');
        }

        const nextValue = entry.kind === 'checked' ? control.checked : control.value;
        if (previousValue === nextValue) return;

        if (control.type === 'range') {
            control.dispatchEvent(new Event('input', { bubbles: true }));
        }
        control.dispatchEvent(new Event('change', { bubbles: true }));
    });
}

function captureSettingsBaselines() {
    document.querySelectorAll('[data-settings-dashboard]').forEach((section) => {
        settingsDashboardBaselines.set(section.id, readSettingsDashboardState(section));
    });
}

// ===== SAVE BAR =====
// Changes are only staged until the user presses save. Dirty is worked out by
// comparing the controls with their baselines, so undoing a change by hand
// hides the bar again.
const stagedSettings = new Map();
let settingsReady = false;
let settingsDirty = false;
let settingsSaving = false;
let saveBarFrame = 0;
let profileBaseline = null;
let savedBubbleColors = { sent: '', received: '' };

function dirtyDashboards() {
    return Array.from(document.querySelectorAll('[data-settings-dashboard]')).filter((section) => (
        JSON.stringify(readSettingsDashboardState(section)) !== JSON.stringify(settingsDashboardBaselines.get(section.id))
    ));
}

function isAppearanceDirty() {
    return !!appearanceBaselineSettings
        && JSON.stringify(captureAppearanceSettings()) !== JSON.stringify(appearanceBaselineSettings);
}

function readProfileState() {
    return {
        displayName: document.getElementById('profile-displayname')?.value.trim() || '',
        bio: document.getElementById('profile-bio')?.value.trim() || '',
        design: getProfileDesignKey(),
        links: getValidProfileLinkEntries().map((entry) => entry.url)
    };
}

function isProfileDirty() {
    return !!profileBaseline && JSON.stringify(readProfileState()) !== JSON.stringify(profileBaseline);
}

function refreshSaveBar() {
    saveBarFrame = 0;
    if (!settingsReady) return;
    const dirty = isProfileDirty() || isAppearanceDirty() || dirtyDashboards().length > 0;
    if (!dirty && !settingsSaving) stagedSettings.clear();
    const bar = document.getElementById('settings-savebar');
    bar?.classList.toggle('is-visible', dirty);
    if (bar) bar.inert = !dirty;
    document.body.classList.toggle('has-savebar', dirty);
    if (dirty !== settingsDirty) {
        settingsDirty = dirty;
        notifySettingsParent({ type: 'aethro-settings-dirty', dirty });
    }
}

function queueSaveBarRefresh() {
    if (!saveBarFrame) saveBarFrame = setTimeout(refreshSaveBar, 30);
}

function nudgeSaveBar() {
    const bar = document.getElementById('settings-savebar');
    if (!bar) return;
    bar.classList.remove('is-nudged');
    void bar.offsetWidth;
    bar.classList.add('is-nudged');
}

function stageSetting(key, value, onSaved) {
    stagedSettings.set(key, { value, onSaved });
    queueSaveBarRefresh();
}

// Returns false (and tells the user) when the server refuses; the changes then
// stay staged.
async function persistStagedSettings() {
    const entries = Array.from(stagedSettings);
    const payload = {};
    entries.forEach(([key, { value }]) => {
        if (BACKEND_SETTING_KEYS[key]) payload[BACKEND_SETTING_KEYS[key]] = value;
    });
    if (Object.keys(payload).length) {
        const data = await fetchJsonWithAuth(`${API_URL}/users/me/settings`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!data?.success) {
            if (data) showToast(data.message || 'Ayarlar kaydedilemedi', 'error');
            return false;
        }
    }
    for (const [key, { value, onSaved }] of entries) {
        await window.electronAPI.store.set(key, value);
        if (LOCAL_SETTING_KEYS.has(key)) localStorage.setItem(key, String(value));
        onSaved?.(value);
    }
    stagedSettings.clear();
    return true;
}

async function saveAllSettings() {
    refreshSaveBar();
    if (settingsSaving || !settingsDirty) return;
    settingsSaving = true;
    const content = document.querySelector('.settings-content');
    const saveButton = document.getElementById('settings-savebar-save');
    if (content) content.inert = true;
    if (saveButton) saveButton.disabled = true;
    try {
        if (isProfileDirty() && !(await saveProfileForm())) return;
        if (!(await persistStagedSettings())) return;
        captureSettingsBaselines();
        captureAppearanceBaseline();
        showToast('Değişiklikler kaydedildi', 'success');
    } catch (error) {
        console.error('Save settings error:', error);
        showToast('Sunucuya ulaşılamadı. Değişiklikler kaydedilmedi.', 'error');
    } finally {
        settingsSaving = false;
        if (content) content.inert = false;
        if (saveButton) saveButton.disabled = false;
        refreshSaveBar();
    }
}

async function resetAllSettings() {
    if (settingsSaving) return;
    settingsSaving = true;
    try {
        const dashboards = dirtyDashboards();
        if (isAppearanceDirty()) await restoreAppearanceBaseline();
        dashboards.forEach((section) => applySettingsDashboardState(section, settingsDashboardBaselines.get(section.id)));
        if (isProfileDirty()) {
            currentUser = { ...currentUser, profileDesign: profileBaseline.design, profile_design: profileBaseline.design };
            populateProfileForm();
        }
        stagedSettings.clear();
    } finally {
        settingsSaving = false;
        refreshSaveBar();
    }
}

function setupSaveBar() {
    document.getElementById('settings-savebar-save')?.addEventListener('click', saveAllSettings);
    document.getElementById('settings-savebar-reset')?.addEventListener('click', resetAllSettings);
    const content = document.querySelector('.settings-content');
    ['input', 'change', 'click', 'drop', 'dragend'].forEach((type) => content?.addEventListener(type, queueSaveBarRefresh));
    window.addEventListener('message', (event) => {
        if (event.data?.type === 'aethro-settings-nudge') nudgeSaveBar();
    });
}

let emailChangeState = {
    requestId: null,
    twoFactorEnabled: false,
    busy: false,
    step: 'consent'
};


const PROFILE_DESIGN_LIBRARY = Object.freeze([
    {
        key: 'aurora',
        title: 'Aurora',
        description: 'Parlayan premium kart',
        accent: 'linear-gradient(135deg, #45d1b3, #5b8def)'
    },
    {
        key: 'ember',
        title: 'Ember',
        description: 'Sicak vurgu ve koyu kontrast',
        accent: 'linear-gradient(135deg, #f97316, #ef4444)'
    },
    {
        key: 'ocean',
        title: 'Ocean',
        description: 'Serin mavi tonlu kart',
        accent: 'linear-gradient(135deg, #0ea5e9, #14b8a6)'
    },
    {
        key: 'graphite',
        title: 'Graphite',
        description: 'Daha sade ve keskin sunum',
        accent: 'linear-gradient(135deg, #94a3b8, #475569)'
    }
]);

const MAX_PROFILE_LINKS = 8;
const PROFILE_LINK_PLATFORM_META = Object.freeze({
    website: { label: 'Web Sitesi', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>' },
    github: { label: 'GitHub', icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.88c-2.78.6-3.37-1.18-3.37-1.18-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02A9.6 9.6 0 0 1 12 6.82a9.6 9.6 0 0 1 2.5.34c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.86V21c0 .27.18.58.69.48A10 10 0 0 0 12 2z"/></svg>' },
    discord: { label: 'Discord', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 7a12 12 0 0 1 8 0l2 3a14 14 0 0 1 1 7c-2 2-4 3-6 3l-1-2-1 2c-2 0-4-1-6-3a14 14 0 0 1 1-7l2-3z"/><circle cx="9.5" cy="13" r="1" fill="currentColor"/><circle cx="14.5" cy="13" r="1" fill="currentColor"/></svg>' },
    x: { label: 'X', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 4l14 16M19 4 5 20"/></svg>' },
    instagram: { label: 'Instagram', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>' },
    youtube: { label: 'YouTube', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/></svg>' },
    tiktok: { label: 'TikTok', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 4v11a4 4 0 1 1-4-4M14 4c1 3 3 4 6 4"/></svg>' },
    twitch: { label: 'Twitch', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 3h17v12l-5 5h-4l-3 2v-2H4z"/><path d="M10 8v5M15 8v5"/></svg>' },
    linkedin: { label: 'LinkedIn', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a3 3 0 0 1 6 0v4M12 10v7"/></svg>' },
    steam: { label: 'Steam', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="16" cy="8" r="4"/><circle cx="6" cy="17" r="3"/><path d="m8.5 15.5 4.5-3M3 14l3 3 4 1"/></svg>' },
    facebook: { label: 'Facebook', icon: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 8h4V3h-4c-4 0-6 2-6 6v3H5v5h3v7h5v-7h4l1-5h-5V9c0-.7.3-1 1-1z"/></svg>' },
    reddit: { label: 'Reddit', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="14" r="7"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/><path d="M9 17c2 1 4 1 6 0M13 7l1-4 4 1"/></svg>' },
    spotify: { label: 'Spotify', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M7 10c4-1 8-.6 11 1M8 14c3-.7 6-.4 9 .7M9 17c2-.4 4-.2 6 .5"/></svg>' },
    social: { label: 'Sosyal', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l2-2"/></svg>' }
});

const APPEARANCE_TAB_DEFAULT_PREVIEWS = Object.freeze({
    theme: 'theme',
    messages: 'bubbles',
    layout: 'layout',
    accessibility: 'accessibility',
    advanced: 'icons'
});

function normalizeServerAssetPath(value, fallbackDir = '') {
    const rawPath = String(value || '').trim();
    if (!rawPath) return '';

    const slashedPath = rawPath.replace(/\\/g, '/');
    const apiAssetMatches = [...slashedPath.matchAll(new RegExp(`(?:^|/)api/+${SERVER_ASSET_DIR_PATTERN}/+([^?#\\s]+)`, 'gi'))];
    const directAssetMatches = [...slashedPath.matchAll(new RegExp(`(?:^|/)${SERVER_ASSET_DIR_PATTERN}/+([^?#\\s]+)`, 'gi'))];
    const assetMatch = apiAssetMatches.at(-1) || directAssetMatches.at(-1);

    let normalized = assetMatch
        ? `${assetMatch[1]}/${assetMatch[2]}`
        : slashedPath;

    normalized = normalized
        .replace(/^https?:\/+\.?aethrowire\.com\/?/i, '')
        .replace(/^https?:\/+api\.aethrowire\.com\/?/i, '')
        .replace(/^\.?aethrowire\.com\/?/i, '')
        .replace(/^api\.aethrowire\.com\/?/i, '')
        .replace(/^\/+/, '');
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

function resolveAvatarUrl(url) {
    return resolveServerAssetUrl(url, 'avatars');
}

function normalizeCurrentUserMediaFields(user = {}) {
    const normalized = { ...user };

    const rawAvatar = normalized.avatarUrl || normalized.avatar_url || normalized.profilePicture;
    const avatarUrl = rawAvatar ? resolveAvatarUrl(rawAvatar) : '';
    if (avatarUrl) {
        normalized.avatarUrl = avatarUrl;
        normalized.avatar_url = avatarUrl;
        normalized.profilePicture = avatarUrl;
    }

    const rawBanner = normalized.profileBannerUrl || normalized.profile_banner_url || normalized.bannerUrl || normalized.banner_url;
    const bannerUrl = rawBanner ? resolveMediaUrl(rawBanner) : '';
    if (bannerUrl) {
        normalized.profileBannerUrl = bannerUrl;
        normalized.profile_banner_url = bannerUrl;
    }

    const rawBadgeIcon = normalized.badgeIconUrl || normalized.badge_icon_url;
    const badgeIconUrl = rawBadgeIcon ? resolveMediaUrl(rawBadgeIcon) : '';
    if (badgeIconUrl) {
        normalized.badgeIconUrl = badgeIconUrl;
        normalized.badge_icon_url = badgeIconUrl;
    }

    return normalized;
}

function getCssVarValue(name, fallback = '') {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

async function getAuthToken() {
    return window.electronAPI.store.get('token');
}

async function fetchJsonWithAuth(url, options = {}) {
    const { _authRetry = false, ...fetchOptions } = options;
    const token = await getAuthToken();
    if (!token) {
        window.electronAPI.navigate('login');
        return null;
    }

    const response = await fetch(url, {
        ...fetchOptions,
        headers: {
            'Authorization': `Bearer ${token}`,
            ...(fetchOptions.headers || {})
        }
    });
    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
        if (!_authRetry && window.socketManager?.refreshToken) {
            const refreshedToken = await window.socketManager.refreshToken();
            if (refreshedToken) {
                return fetchJsonWithAuth(url, { ...fetchOptions, _authRetry: true });
            }
            if (window.socketManager.lastRefreshFailure?.definitive === false) {
                showToast('Bağlantı geçici olarak kesildi. Oturumunuz açık tutuluyor.', 'error');
                return null;
            }
        }
        showToast(data.message || 'Oturum geçersiz', 'error');
        window.electronAPI.navigate('login');
        return null;
    }

    return data;
}

function normalizePremiumPlanKey(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^premium-/, '');
}

function formatCurrency(amount, currency = 'TRY') {
    const numericAmount = Number(amount || 0);
    if (currency === 'TRY') return `₺${numericAmount.toFixed(2)}`;
    return `${currency} ${numericAmount.toFixed(2)}`;
}

function findPremiumPlanByKey(value) {
    const normalizedValue = String(value || '').trim();
    if (!normalizedValue) return null;

    return premiumPlans.find((plan) => (
        String(plan.id) === normalizedValue
        || String(plan.slug) === normalizedValue
        || normalizePremiumPlanKey(plan.slug) === normalizePremiumPlanKey(normalizedValue)
    )) || null;
}

function getPremiumFeatureLabel(key) {
    const labels = {
        allThemes: 'Tüm temalara erişim',
        prioritySupport: 'Öncelikli destek',
        adFree: 'Reklamsiz deneyim',
        betaAccess: 'Beta özelliklere erişim',
        customBadges: 'Özel rozetler',
        customStickers: 'Özel çıkartma paketleri',
        animatedAvatar: 'Animasyonlu avatar',
        messageEffects: 'Mesaj efektleri',
        groupAnalytics: 'Grup analitikleri'
    };

    return labels[key] || key;
}

function buildPremiumPlanFeatures(plan) {
    const features = [];

    if (plan?.maxGroupMembers) {
        features.push(`${plan.maxGroupMembers} üye limiti`);
    }
    if (plan?.maxFileSize) {
        features.push(`${formatBytes(plan.maxFileSize)} dosya yükleme`);
    }

    Object.entries(plan?.features || {}).forEach(([key, enabled]) => {
        if (enabled === true) {
            features.push(getPremiumFeatureLabel(key));
        }
    });

    return features.slice(0, 5);
}

function updatePremiumPlansDisplay() {
    document.querySelectorAll('.plan-card').forEach((card) => {
        const planKey = card.dataset.plan;
        const plan = findPremiumPlanByKey(planKey);
        if (!plan) return;

        card.dataset.planId = String(plan.id);

        const title = card.querySelector('.plan-header h3');
        if (title) title.textContent = plan.name;

        const monthlyPrice = card.querySelector('.monthly-price');
        const annualPrice = card.querySelector('.annual-price');
        const annualSavings = card.querySelector('.annual-savings');
        const monthlyAmount = Number(plan.price || 0);
        const discountedAnnual = monthlyAmount * 0.8;
        const yearlySavings = Math.max(0, (monthlyAmount - discountedAnnual) * 12);

        if (monthlyPrice) monthlyPrice.textContent = formatCurrency(monthlyAmount, plan.currency);
        if (annualPrice) annualPrice.textContent = formatCurrency(discountedAnnual, plan.currency);
        if (annualSavings) annualSavings.textContent = `Yillik ${formatCurrency(yearlySavings, plan.currency)} tasarruf`;

        const featureList = card.querySelector('.plan-features');
        const featureItems = buildPremiumPlanFeatures(plan);
        if (featureList && featureItems.length) {
            featureList.innerHTML = featureItems
                .map((item) => `<li class="included">${escapeHtml(item)}</li>`)
                .join('');
        }

        const subscribeButton = card.querySelector('[data-premium-subscribe]');
        if (subscribeButton) {
            const isCurrentPlan = currentPremiumStatus.isPremium && currentPremiumStatus.plan?.id === plan.id;
            subscribeButton.dataset.planId = String(plan.id);
            subscribeButton.textContent = isCurrentPlan ? 'Aktif Plan' : 'Satın Al';
            subscribeButton.disabled = isCurrentPlan;
        }
    });
}

// Initialize
async function init() {
    try {
        console.log('Settings initializing...');
        
        currentUser = await window.electronAPI.store.get('user');
        if (!currentUser && settingsEmbedded) {
            currentUser = await waitForEmbeddedSession();
        }
        if (!currentUser) {
            if (settingsEmbedded) {
                const overlay = document.getElementById('settings-loading-overlay');
                if (overlay) {
                    overlay.innerHTML = '<p>Ayarlar açılamadı. Sayfayı yenileyip tekrar deneyin.</p>';
                }
                return;
            }
            window.electronAPI.navigate('login');
            return;
        }
        currentUser = normalizeCurrentUserMediaFields(currentUser);
        await window.electronAPI.store.set('user', currentUser);

        await loadSettings();

        setupEventListeners();
        setupSaveBar();
        captureSettingsBaselines();
        initializeAppearanceExperience();
        renderProfileDesignOptions();
        populateProfileForm();
        initTheme();
        settingsReady = true;

        const refreshProfileTask = refreshCurrentUser().then(() => {
            // Never overwrite something the user is already typing.
            if (isProfileDirty()) renderEmailField();
            else populateProfileForm();
        });

        const backgroundTasks = [
            refreshProfileTask,
            loadPremiumPlans(),
            loadPremiumSubscription(),
            loadPasskeys(),
            loadAdminStatus()
        ];


        Promise.allSettled(backgroundTasks).then((results) => {
            results.forEach((result) => {
                if (result.status === 'rejected') {
                    console.warn('Settings background task failed:', result.reason);
                }
            });
        });

        console.log('Settings initialized successfully');
    } catch (error) {
        console.error('Settings init error:', error);
    } finally {
        hideSettingsLoader();
    }
}

function hideSettingsLoader() {
    const overlay = document.getElementById('settings-loading-overlay');
    if (!overlay) return;
    overlay.classList.add('is-hidden');
    setTimeout(() => overlay.remove(), 400);
}

// Load settings from store and backend
async function loadSettings() {
    try {
        // Load from local store first
        currentSettings = {
            theme: await window.electronAPI.store.get('theme') || 'dark',
            fontSize: await window.electronAPI.store.get('fontSize') || 'medium',
            roundedBubbles: await window.electronAPI.store.get('roundedBubbles') !== false,
            messageBubbleStyle: await window.electronAPI.store.get('messageBubbleStyle') || 'bubble',
            messageBubbleSize: await window.electronAPI.store.get('messageBubbleSize') || 'comfortable',
            messageSentColor: await window.electronAPI.store.get('messageSentColor') || '',
            messageReceivedColor: await window.electronAPI.store.get('messageReceivedColor') || '',
            fontFamily: await window.electronAPI.store.get('fontFamily') || 'system',
            lineHeight: await window.electronAPI.store.get('lineHeight') || '1.5',
            listDensity: await window.electronAPI.store.get('listDensity') || 'comfortable',
            uiDensity: await window.electronAPI.store.get('uiDensity') || 'comfortable',
            cornerStyle: await window.electronAPI.store.get('cornerStyle') || 'soft',
            motionIntensity: await window.electronAPI.store.get('motionIntensity') || 'full',
            scrollbarStyle: await window.electronAPI.store.get('scrollbarStyle') || 'default',
            iconStyle: await window.electronAPI.store.get('iconStyle') || 'regular',
            iconSet: await window.electronAPI.store.get('iconSet') || 'round',
            codeBlockTheme: await window.electronAPI.store.get('codeBlockTheme') || 'graphite',
            colorVisionMode: await window.electronAPI.store.get('colorVisionMode') || 'off',
            highContrast: await window.electronAPI.store.get('highContrast') || false,
            chatWallpaper: await window.electronAPI.store.get('chatWallpaper') || '',
            chatWallpaperOpacity: await window.electronAPI.store.get('chatWallpaperOpacity'),
            chatWallpaperBlur: await window.electronAPI.store.get('chatWallpaperBlur'),
            timeFormat: await window.electronAPI.store.get('timeFormat') || '24',
            dateFormat: await window.electronAPI.store.get('dateFormat') || 'locale',
            themeUseSystem: await window.electronAPI.store.get('themeUseSystem') || false,
            themeScheduleEnabled: await window.electronAPI.store.get('themeScheduleEnabled') || false,
            themeScheduleStart: await window.electronAPI.store.get('themeScheduleStart') || '22:00',
            themeScheduleEnd: await window.electronAPI.store.get('themeScheduleEnd') || '07:00',
            themeScheduleDay: await window.electronAPI.store.get('themeScheduleDayTheme') || 'light',
            themeScheduleNight: await window.electronAPI.store.get('themeScheduleNightTheme') || 'dark',
            notifications: await window.electronAPI.store.get('notifications') !== false,
            sounds: await window.electronAPI.store.get('sounds') !== false,
            globalMute: await window.electronAPI.store.get('globalMute') || false,
            inAppNotifications: await window.electronAPI.store.get('inAppNotifications') !== false,
            messagePreview: await window.electronAPI.store.get('messagePreview') !== false,
            notifyDM: await window.electronAPI.store.get('notifyDM') !== false,
            notifyGroup: await window.electronAPI.store.get('notifyGroup') !== false,
            notifyMentions: await window.electronAPI.store.get('notifyMentions') !== false,
            notifySystem: await window.electronAPI.store.get('notifySystem') !== false,
            notificationSoundType: await window.electronAPI.store.get('notificationSoundType') || 'default',
            vibrationNotifications: await window.electronAPI.store.get('vibrationNotifications') || false,
            dndMode: await window.electronAPI.store.get('dndMode') || false,
            dndStart: await window.electronAPI.store.get('dndStart') || '22:00',
            dndEnd: await window.electronAPI.store.get('dndEnd') || '08:00',
            taskbarBadge: await window.electronAPI.store.get('taskbarBadge') !== false,
            taskbarFlash: await window.electronAPI.store.get('taskbarFlash') !== false,
            startWithComputer: await window.electronAPI.store.get('startWithComputer') || false,
            startInTray: await window.electronAPI.store.get('startInTray') !== false,
            showGameActivity: await window.electronAPI.store.get('showGameActivity') !== false,
            language: await window.electronAPI.store.get('language') || 'tr',
            showOnlineStatus: await window.electronAPI.store.get('showOnlineStatus') !== false,
            showLastSeen: await window.electronAPI.store.get('showLastSeen') !== false,
            sendReadReceipts: await window.electronAPI.store.get('sendReadReceipts') !== false,
            showTyping: await window.electronAPI.store.get('showTyping') !== false,
            sessionTimeoutMinutes: await window.electronAPI.store.get('sessionTimeoutMinutes') ?? 0,
            locationSharingEnabled: await window.electronAPI.store.get('locationSharingEnabled') ?? false,
            mediaAutoDownload: await window.electronAPI.store.get('mediaAutoDownload') ?? false,
            requireTrustedDevices: await window.electronAPI.store.get('requireTrustedDevices') ?? false,
            ipAllowlistEnabled: await window.electronAPI.store.get('ipAllowlistEnabled') ?? false,
            ipBlocklistEnabled: await window.electronAPI.store.get('ipBlocklistEnabled') ?? false,
            voicePushToTalk: await window.electronAPI.store.get('voicePushToTalk') ?? false,
            voiceActivationThreshold: await window.electronAPI.store.get('voiceActivationThreshold') ?? 35,
            voiceBitrate: await window.electronAPI.store.get('voiceBitrate') ?? 64000,
            voiceEchoCancellation: await window.electronAPI.store.get('voiceEchoCancellation') ?? true,
            voiceNoiseSuppression: await window.electronAPI.store.get('voiceNoiseSuppression') ?? true,
            voiceNoiseMode: await window.electronAPI.store.get('voiceNoiseMode') ?? 'standard', // this device only
            voiceAutoGain: await window.electronAPI.store.get('voiceAutoGain') ?? true
        };

        localStorage.setItem('timeFormat', String(currentSettings.timeFormat));
        localStorage.setItem('dateFormat', String(currentSettings.dateFormat));
        localStorage.setItem('notifications', String(currentSettings.notifications));
        localStorage.setItem('sounds', String(currentSettings.sounds));
        localStorage.setItem('messagePreview', String(currentSettings.messagePreview));
        localStorage.setItem('globalMute', String(currentSettings.globalMute));
        localStorage.setItem('inAppNotifications', String(currentSettings.inAppNotifications));
        localStorage.setItem('notifyDM', String(currentSettings.notifyDM));
        localStorage.setItem('notifyGroup', String(currentSettings.notifyGroup));
        localStorage.setItem('notifyMentions', String(currentSettings.notifyMentions));
        localStorage.setItem('notifySystem', String(currentSettings.notifySystem));
        localStorage.setItem('notificationSoundType', String(currentSettings.notificationSoundType));
        localStorage.setItem('vibrationNotifications', String(currentSettings.vibrationNotifications));
        localStorage.setItem('dndMode', String(currentSettings.dndMode));
        localStorage.setItem('dndStart', String(currentSettings.dndStart));
        localStorage.setItem('dndEnd', String(currentSettings.dndEnd));

        // Try to load from backend and sync
        try {
            const token = await window.electronAPI.store.get('token');
            if (token) {
                const response = await fetch(`${API_URL}/users/me/settings`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await response.json();
                if (data.success && data.data) {
                    // Merge backend settings
                    currentSettings.notifications = data.data.notificationsEnabled ?? currentSettings.notifications;
                    currentSettings.sounds = data.data.notificationSound ?? currentSettings.sounds;
                    currentSettings.showOnlineStatus = data.data.showOnlineStatus ?? currentSettings.showOnlineStatus;
                    currentSettings.showLastSeen = data.data.showLastSeen ?? currentSettings.showLastSeen;
                    currentSettings.sendReadReceipts = data.data.showReadReceipts ?? currentSettings.sendReadReceipts;
                    currentSettings.sessionTimeoutMinutes = data.data.sessionTimeoutMinutes ?? currentSettings.sessionTimeoutMinutes;
                    currentSettings.locationSharingEnabled = data.data.locationSharingEnabled ?? currentSettings.locationSharingEnabled;
                    currentSettings.mediaAutoDownload = data.data.mediaAutoDownload ?? currentSettings.mediaAutoDownload;
                    currentSettings.requireTrustedDevices = data.data.requireTrustedDevices ?? currentSettings.requireTrustedDevices;
                    currentSettings.ipAllowlistEnabled = data.data.ipAllowlistEnabled ?? currentSettings.ipAllowlistEnabled;
                    currentSettings.ipBlocklistEnabled = data.data.ipBlocklistEnabled ?? currentSettings.ipBlocklistEnabled;
                    currentSettings.voicePushToTalk = data.data.voicePushToTalk ?? currentSettings.voicePushToTalk;
                    currentSettings.voiceActivationThreshold = data.data.voiceActivationThreshold ?? currentSettings.voiceActivationThreshold;
                    currentSettings.voiceBitrate = data.data.voiceBitrate ?? currentSettings.voiceBitrate;
                    currentSettings.voiceEchoCancellation = data.data.voiceEchoCancellation ?? currentSettings.voiceEchoCancellation;
                    currentSettings.voiceNoiseSuppression = data.data.voiceNoiseSuppression ?? currentSettings.voiceNoiseSuppression;
                    currentSettings.voiceAutoGain = data.data.voiceAutoGain ?? currentSettings.voiceAutoGain;
                    await window.electronAPI.store.set('sessionTimeoutMinutes', currentSettings.sessionTimeoutMinutes);
                    await window.electronAPI.store.set('locationSharingEnabled', currentSettings.locationSharingEnabled);
                    await window.electronAPI.store.set('mediaAutoDownload', currentSettings.mediaAutoDownload);
                    await window.electronAPI.store.set('requireTrustedDevices', currentSettings.requireTrustedDevices);
                    await window.electronAPI.store.set('ipAllowlistEnabled', currentSettings.ipAllowlistEnabled);
                    await window.electronAPI.store.set('ipBlocklistEnabled', currentSettings.ipBlocklistEnabled);
                    await window.electronAPI.store.set('voicePushToTalk', currentSettings.voicePushToTalk);
                    await window.electronAPI.store.set('voiceActivationThreshold', currentSettings.voiceActivationThreshold);
                    await window.electronAPI.store.set('voiceBitrate', currentSettings.voiceBitrate);
                    await window.electronAPI.store.set('voiceEchoCancellation', currentSettings.voiceEchoCancellation);
                    await window.electronAPI.store.set('voiceNoiseSuppression', currentSettings.voiceNoiseSuppression);
                    await window.electronAPI.store.set('voiceAutoGain', currentSettings.voiceAutoGain);
                }
            }
        } catch (backendError) {
            console.warn('Could not load settings from backend:', backendError);
        }

        applySettingsToUI();
    } catch (error) {
        console.error('Error loading settings:', error);
    }
}

// Apply settings to UI
function applySettingsToUI() {
    // Theme options
    document.querySelectorAll('.theme-option').forEach(opt => {
        opt.classList.toggle('active', opt.dataset.theme === currentSettings.theme);
    });

    // Font size options
    document.querySelectorAll('.font-size-option').forEach(opt => {
        opt.classList.toggle('active', opt.dataset.size === currentSettings.fontSize);
    });

    // Rounded bubbles toggle
    const roundedBubbles = document.getElementById('rounded-bubbles');
    if (roundedBubbles) roundedBubbles.checked = currentSettings.roundedBubbles;

    const bubbleStyle = document.getElementById('bubble-style');
    if (bubbleStyle) bubbleStyle.value = currentSettings.messageBubbleStyle || 'bubble';

    const bubbleSize = document.getElementById('bubble-size');
    if (bubbleSize) bubbleSize.value = currentSettings.messageBubbleSize || 'comfortable';

    const bubbleSentColor = document.getElementById('bubble-sent-color');
    if (bubbleSentColor) {
        bubbleSentColor.value = currentSettings.messageSentColor || getCssVarValue('--color-msg-sent', '#5865F2');
    }

    const bubbleReceivedColor = document.getElementById('bubble-received-color');
    if (bubbleReceivedColor) {
        bubbleReceivedColor.value = currentSettings.messageReceivedColor || getCssVarValue('--color-msg-received', '#1a1a1a');
    }

    const fontFamily = document.getElementById('font-family');
    if (fontFamily) fontFamily.value = currentSettings.fontFamily;

    const lineHeight = document.getElementById('line-height');
    if (lineHeight) lineHeight.value = currentSettings.lineHeight;

    const listDensity = document.getElementById('list-density');
    if (listDensity) listDensity.value = currentSettings.listDensity;

    const uiDensity = document.getElementById('ui-density');
    if (uiDensity) uiDensity.value = currentSettings.uiDensity;

    const cornerStyle = document.getElementById('corner-style');
    if (cornerStyle) cornerStyle.value = currentSettings.cornerStyle;

    const motionIntensity = document.getElementById('motion-intensity');
    if (motionIntensity) motionIntensity.value = currentSettings.motionIntensity;

    const scrollbarStyle = document.getElementById('scrollbar-style');
    if (scrollbarStyle) scrollbarStyle.value = currentSettings.scrollbarStyle;

    const iconStyle = document.getElementById('icon-style');
    if (iconStyle) iconStyle.value = currentSettings.iconStyle;

    const iconSet = document.getElementById('icon-set');
    if (iconSet) iconSet.value = currentSettings.iconSet;

    const codeBlockTheme = document.getElementById('code-block-theme');
    if (codeBlockTheme) codeBlockTheme.value = currentSettings.codeBlockTheme;

    const colorVision = document.getElementById('color-vision');
    if (colorVision) colorVision.value = currentSettings.colorVisionMode;

    const highContrast = document.getElementById('high-contrast');
    if (highContrast) highContrast.checked = !!currentSettings.highContrast;

    const timeFormat = document.getElementById('time-format');
    if (timeFormat) timeFormat.value = currentSettings.timeFormat;

    const dateFormat = document.getElementById('date-format');
    if (dateFormat) dateFormat.value = currentSettings.dateFormat;

    const themeSystem = document.getElementById('theme-system');
    if (themeSystem) themeSystem.checked = currentSettings.themeUseSystem;

    const scheduleToggle = document.getElementById('theme-schedule-toggle');
    const schedulePanel = document.getElementById('theme-schedule');
    if (scheduleToggle) scheduleToggle.checked = currentSettings.themeScheduleEnabled;
    if (schedulePanel) schedulePanel.classList.toggle('hidden', !currentSettings.themeScheduleEnabled);

    const scheduleStart = document.getElementById('theme-schedule-start');
    if (scheduleStart) scheduleStart.value = currentSettings.themeScheduleStart;
    const scheduleEnd = document.getElementById('theme-schedule-end');
    if (scheduleEnd) scheduleEnd.value = currentSettings.themeScheduleEnd;
    const themeDay = document.getElementById('theme-day');
    if (themeDay) themeDay.value = currentSettings.themeScheduleDay;
    const themeNight = document.getElementById('theme-night');
    if (themeNight) themeNight.value = currentSettings.themeScheduleNight;

    const wallpaperOpacity = document.getElementById('chat-wallpaper-opacity');
    if (wallpaperOpacity) {
        const rawValue = typeof currentSettings.chatWallpaperOpacity === 'string'
            ? parseFloat(currentSettings.chatWallpaperOpacity)
            : currentSettings.chatWallpaperOpacity;
        const value = Number.isFinite(rawValue) ? rawValue : 0;
        wallpaperOpacity.value = Math.round(value * 100);
        const output = document.getElementById('chat-wallpaper-opacity-value');
        if (output) output.textContent = `${Math.round(value * 100)}%`;
    }
    const wallpaperBlur = document.getElementById('chat-wallpaper-blur');
    if (wallpaperBlur) {
        const rawValue = typeof currentSettings.chatWallpaperBlur === 'string'
            ? parseFloat(currentSettings.chatWallpaperBlur)
            : currentSettings.chatWallpaperBlur;
        const value = Number.isFinite(rawValue) ? rawValue : 0;
        wallpaperBlur.value = value;
        const output = document.getElementById('chat-wallpaper-blur-value');
        if (output) output.textContent = `${value}px`;
    }

    // Notification toggles
    const allNotificationsEnabled = document.getElementById('all-notifications-enabled');
    if (allNotificationsEnabled) allNotificationsEnabled.checked = !currentSettings.globalMute;

    const inAppNotif = document.getElementById('in-app-notifications');
    if (inAppNotif) inAppNotif.checked = currentSettings.inAppNotifications;

    const desktopNotif = document.getElementById('desktop-notifications');
    if (desktopNotif) desktopNotif.checked = currentSettings.notifications;

    const soundNotif = document.getElementById('sound-notifications');
    if (soundNotif) soundNotif.checked = currentSettings.sounds;

    const notificationSoundType = document.getElementById('notification-sound-type');
    if (notificationSoundType) notificationSoundType.value = currentSettings.notificationSoundType;

    const vibrationNotif = document.getElementById('vibration-notifications');
    if (vibrationNotif) vibrationNotif.checked = currentSettings.vibrationNotifications;

    DESKTOP_SETTINGS.forEach(([id, key]) => {
        const control = document.getElementById(id);
        if (control) control.checked = currentSettings[key];
    });

    // Privacy toggles
    const showOnline = document.getElementById('show-online-status');
    if (showOnline) showOnline.checked = currentSettings.showOnlineStatus;

    const showLastSeen = document.getElementById('show-last-seen');
    if (showLastSeen) showLastSeen.checked = currentSettings.showLastSeen;

    const sendRead = document.getElementById('send-read-receipts');
    if (sendRead) sendRead.checked = currentSettings.sendReadReceipts;

    const showTyping = document.getElementById('show-typing');
    if (showTyping) showTyping.checked = currentSettings.showTyping;

    const locationSharing = document.getElementById('location-sharing');
    if (locationSharing) locationSharing.checked = !!currentSettings.locationSharingEnabled;

    const mediaAutoDownload = document.getElementById('media-auto-download');
    if (mediaAutoDownload) mediaAutoDownload.checked = !!currentSettings.mediaAutoDownload;

    const requireTrustedDevices = document.getElementById('require-trusted-devices');
    if (requireTrustedDevices) requireTrustedDevices.checked = !!currentSettings.requireTrustedDevices;

    const ipAllowlist = document.getElementById('ip-allowlist');
    if (ipAllowlist) ipAllowlist.checked = !!currentSettings.ipAllowlistEnabled;

    const ipBlocklist = document.getElementById('ip-blocklist');
    if (ipBlocklist) ipBlocklist.checked = !!currentSettings.ipBlocklistEnabled;

    const voicePushToTalk = document.getElementById('voice-push-to-talk');
    if (voicePushToTalk) voicePushToTalk.checked = !!currentSettings.voicePushToTalk;

    const voiceActivation = document.getElementById('voice-activation-threshold');
    const voiceActivationValue = document.getElementById('voice-activation-threshold-value');
    if (voiceActivation) {
        const value = Number.isFinite(currentSettings.voiceActivationThreshold)
            ? currentSettings.voiceActivationThreshold
            : 35;
        voiceActivation.value = String(value);
        if (voiceActivationValue) voiceActivationValue.textContent = String(value);
    }

    const voiceBitrate = document.getElementById('voice-bitrate');
    const voiceBitrateValue = document.getElementById('voice-bitrate-value');
    if (voiceBitrate) {
        const value = Number.isFinite(currentSettings.voiceBitrate)
            ? currentSettings.voiceBitrate
            : 64000;
        voiceBitrate.value = String(value);
        if (voiceBitrateValue) voiceBitrateValue.textContent = formatBitrate(value);
    }

    const voiceEcho = document.getElementById('voice-echo-cancellation');
    if (voiceEcho) voiceEcho.checked = !!currentSettings.voiceEchoCancellation;

    const voiceNoise = document.getElementById('voice-noise-suppression');
    if (voiceNoise) voiceNoise.checked = !!currentSettings.voiceNoiseSuppression;
    const voiceNoiseMode = document.getElementById('voice-noise-mode');
    if (voiceNoiseMode) voiceNoiseMode.value = currentSettings.voiceNoiseMode === 'strong' ? 'strong' : 'standard';

    const voiceAutoGain = document.getElementById('voice-auto-gain');
    if (voiceAutoGain) voiceAutoGain.checked = !!currentSettings.voiceAutoGain;

    const sessionTimeout = document.getElementById('session-timeout');
    if (sessionTimeout) {
        sessionTimeout.value = String(currentSettings.sessionTimeoutMinutes ?? 0);
    }

    const messagePreview = document.getElementById('message-preview');
    if (messagePreview) messagePreview.checked = currentSettings.messagePreview;

    const notifyDM = document.getElementById('notify-dm');
    if (notifyDM) notifyDM.checked = currentSettings.notifyDM;

    const notifyGroup = document.getElementById('notify-group');
    if (notifyGroup) notifyGroup.checked = currentSettings.notifyGroup;

    const notifyMentions = document.getElementById('notify-mentions');
    if (notifyMentions) notifyMentions.checked = currentSettings.notifyMentions;

    const notifySystem = document.getElementById('notify-system');
    if (notifySystem) notifySystem.checked = currentSettings.notifySystem;

    const dndMode = document.getElementById('dnd-mode');
    if (dndMode) dndMode.checked = currentSettings.dndMode;
    const dndSchedule = document.getElementById('dnd-schedule');
    if (dndSchedule) dndSchedule.classList.toggle('hidden', !currentSettings.dndMode);

    const dndStart = document.getElementById('dnd-start');
    if (dndStart) dndStart.value = currentSettings.dndStart || '22:00';
    const dndEnd = document.getElementById('dnd-end');
    if (dndEnd) dndEnd.value = currentSettings.dndEnd || '08:00';

    document.querySelectorAll('select').forEach((select) => select.refreshThemedButton?.());
    document.querySelectorAll('input[type="range"]').forEach(updateRangeFill);
}

async function refreshCurrentUser() {
    try {
        const token = await window.electronAPI.store.get('token');
        if (!token) return;

        const response = await fetch(`${API_URL}/users/me`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success && data.data) {
            const merged = normalizeCurrentUserMediaFields({ ...currentUser, ...data.data });
            currentUser = merged;
            await window.electronAPI.store.set('user', currentUser);
        }
    } catch (error) {
        console.warn('Failed to refresh profile:', error);
    }
}

async function loadPremiumPlans() {
    try {
        const response = await fetch(`${API_URL}/premium/plans`);
        const data = await response.json();
        if (data.success) {
            premiumPlans = (data.data || []).filter((plan) => plan.slug !== 'free');
            updatePremiumPlansDisplay();
        }
    } catch (error) {
        console.warn('Premium plans could not be loaded:', error);
    }
}

async function loadPremiumSubscription() {
    try {
        const data = await fetchJsonWithAuth(`${API_URL}/premium/subscription`);
        if (!data?.success) return;

        currentPremiumStatus = data.data || {
            plan: null,
            subscription: null,
            isPremium: false
        };

        const tier = normalizePremiumPlanKey(currentPremiumStatus.plan?.slug || 'free') || 'free';
        currentUser = {
            ...currentUser,
            premiumTier: tier
        };
        await window.electronAPI.store.set('user', currentUser);

        updatePremiumDisplay();
        updatePremiumPlansDisplay();
    } catch (error) {
        console.warn('Premium subscription could not be loaded:', error);
    }
}

function getProfileDesignKey() {
    const candidate = String(currentUser?.profileDesign || currentUser?.profile_design || 'aurora').trim().toLowerCase();
    return PROFILE_DESIGN_LIBRARY.some((item) => item.key === candidate) ? candidate : 'aurora';
}

function getProfileBannerUrl() {
    const rawBanner = currentUser?.profileBannerUrl || currentUser?.profile_banner_url || '';
    return rawBanner ? resolveMediaUrl(rawBanner) : '';
}

function formatProfileLinkValue(value) {
    const rawValue = String(value || '').trim();
    if (!rawValue) return '';

    try {
        const parsed = new URL(rawValue);
        const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, '');
        return `${parsed.hostname}${path}`;
    } catch {
        return rawValue.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    }
}

function escapeProfileLinkAttribute(value) {
    return escapeHtml(String(value ?? ''))
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function createProfileLinkId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `profile-link-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function detectProfileLinkPlatform(url, requestedPlatform = '') {
    const requested = String(requestedPlatform || '').trim().toLowerCase();

    let hostname = '';
    try {
        hostname = new URL(String(url || '').trim()).hostname.toLowerCase().replace(/^www\./, '');
    } catch (_error) {
        return requested && PROFILE_LINK_PLATFORM_META[requested] ? requested : 'website';
    }

    if (hostname === 'github.com' || hostname.endsWith('.github.com')) return 'github';
    if (hostname === 'discord.com' || hostname === 'discord.gg' || hostname.endsWith('.discord.com')) return 'discord';
    if (hostname === 'x.com' || hostname === 'twitter.com' || hostname.endsWith('.twitter.com')) return 'x';
    if (hostname === 'instagram.com' || hostname.endsWith('.instagram.com')) return 'instagram';
    if (hostname === 'youtube.com' || hostname === 'youtu.be' || hostname.endsWith('.youtube.com')) return 'youtube';
    if (hostname === 'tiktok.com' || hostname.endsWith('.tiktok.com')) return 'tiktok';
    if (hostname === 'twitch.tv' || hostname.endsWith('.twitch.tv')) return 'twitch';
    if (hostname === 'linkedin.com' || hostname.endsWith('.linkedin.com')) return 'linkedin';
    if (hostname === 'steamcommunity.com' || hostname === 'steampowered.com' || hostname.endsWith('.steampowered.com')) return 'steam';
    if (hostname === 'facebook.com' || hostname === 'fb.com' || hostname.endsWith('.facebook.com')) return 'facebook';
    if (hostname === 'reddit.com' || hostname.endsWith('.reddit.com')) return 'reddit';
    if (hostname === 'spotify.com' || hostname.endsWith('.spotify.com')) return 'spotify';
    return requested && PROFILE_LINK_PLATFORM_META[requested] ? requested : 'website';
}

function getProfileLinkMeta(platform, url = '') {
    const detectedPlatform = detectProfileLinkPlatform(url, platform);
    return {
        platform: detectedPlatform,
        ...(PROFILE_LINK_PLATFORM_META[detectedPlatform] || PROFILE_LINK_PLATFORM_META.website)
    };
}

function getProfileLinkIconMarkup(platform, url = '') {
    return getProfileLinkMeta(platform, url).icon;
}

function createEmptyProfileLink() {
    return {
        id: createProfileLinkId(),
        platform: 'website',
        label: PROFILE_LINK_PLATFORM_META.website.label,
        url: ''
    };
}

function normalizeClientProfileLinks(user = {}) {
    const profileLinks = user?.profileLinks ?? user?.profile_links ?? {};
    let source = [];

    if (Array.isArray(user?.links)) {
        source = user.links;
    } else if (Array.isArray(profileLinks)) {
        source = profileLinks;
    } else if (Array.isArray(profileLinks?.entries)) {
        source = profileLinks.entries;
    } else {
        source = ['website', 'github', 'social']
            .filter((key) => profileLinks?.[key])
            .map((key) => ({ platform: key, key, url: profileLinks[key] }));
    }

    const seenUrls = new Set();
    return source.slice(0, MAX_PROFILE_LINKS).reduce((entries, item) => {
        const rawUrl = String(item?.url || item?.value || '').trim();
        if (!rawUrl || seenUrls.has(rawUrl.toLowerCase())) return entries;
        seenUrls.add(rawUrl.toLowerCase());
        const meta = getProfileLinkMeta(item?.platform || item?.key, rawUrl);
        entries.push({
            id: String(item?.id || createProfileLinkId()),
            platform: meta.platform,
            label: String(item?.label || meta.label).trim().slice(0, 40) || meta.label,
            url: rawUrl
        });
        return entries;
    }, []);
}

function getValidProfileLinkEntries() {
    return profileLinkEntries
        .map((entry) => ({ ...entry, url: String(entry.url || '').trim() }))
        .filter((entry) => entry.url);
}

function renderProfileLinkEditor({ focusId = '' } = {}) {
    const container = document.getElementById('profile-links-list');
    if (!container) return;

    if (!profileLinkEntries.length) profileLinkEntries = [createEmptyProfileLink()];
    container.innerHTML = profileLinkEntries.map((entry, index) => {
        const meta = getProfileLinkMeta(entry.platform, entry.url);
        return `
            <div class="profile-link-row" data-profile-link-id="${escapeProfileLinkAttribute(entry.id)}" draggable="true">
                <button
                    type="button"
                    class="profile-link-grip"
                    data-profile-link-grip="${escapeProfileLinkAttribute(entry.id)}"
                    aria-label="${index + 1}. bağlantıyı aşağı taşı"
                    title="Sürükleyin veya aşağı taşımak için tıklayın"
                >
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="8" cy="6" r="1.6"/><circle cx="16" cy="6" r="1.6"/>
                        <circle cx="8" cy="12" r="1.6"/><circle cx="16" cy="12" r="1.6"/>
                        <circle cx="8" cy="18" r="1.6"/><circle cx="16" cy="18" r="1.6"/>
                    </svg>
                </button>
                <div class="profile-link-kind">
                    <span class="profile-link-kind-icon">${meta.icon}</span>
                    <span class="profile-link-kind-label">${escapeHtml(meta.label)}</span>
                </div>
                <input
                    type="url"
                    value="${escapeProfileLinkAttribute(entry.url)}"
                    data-profile-link-url="${escapeProfileLinkAttribute(entry.id)}"
                    aria-label="${escapeProfileLinkAttribute(meta.label)} bağlantısı"
                    placeholder="https://..."
                    autocomplete="url"
                >
                <button type="button" class="profile-link-clear" data-remove-profile-link="${escapeProfileLinkAttribute(entry.id)}" aria-label="Bağlantıyı kaldır">×</button>
            </div>
        `;
    }).join('');

    const addButton = document.getElementById('profile-add-link-btn');
    if (addButton instanceof HTMLButtonElement) {
        addButton.disabled = profileLinkEntries.length >= MAX_PROFILE_LINKS;
        addButton.title = addButton.disabled ? `En fazla ${MAX_PROFILE_LINKS} bağlantı ekleyebilirsiniz` : '';
    }

    if (focusId) {
        container.querySelector(`[data-profile-link-url="${CSS.escape(focusId)}"]`)?.focus();
    }
}

function syncProfileLinkOrderFromDom() {
    const order = Array.from(document.querySelectorAll('#profile-links-list [data-profile-link-id]'))
        .map((row) => row.dataset.profileLinkId);
    const byId = new Map(profileLinkEntries.map((entry) => [entry.id, entry]));
    profileLinkEntries = order.map((id) => byId.get(id)).filter(Boolean);
}

function moveProfileLinkDown(id) {
    if (profileLinkEntries.length < 2) return;
    const index = profileLinkEntries.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    const nextIndex = index === profileLinkEntries.length - 1 ? 0 : index + 1;
    const [entry] = profileLinkEntries.splice(index, 1);
    profileLinkEntries.splice(nextIndex, 0, entry);
    renderProfileLinkEditor();
    renderProfileShowcase();
}

function updateProfileLinkRowPresentation(row, entry) {
    if (!(row instanceof HTMLElement)) return;
    const meta = getProfileLinkMeta(entry.platform, entry.url);
    entry.platform = meta.platform;
    entry.label = meta.label;
    const icon = row.querySelector('.profile-link-kind-icon');
    const label = row.querySelector('.profile-link-kind-label');
    if (icon) icon.innerHTML = meta.icon;
    if (label) label.textContent = meta.label;
}


function renderProfileDesignOptions() {
    const container = document.getElementById('profile-design-options');
    if (!container) return;

    const activeDesign = getProfileDesignKey();
    container.innerHTML = PROFILE_DESIGN_LIBRARY.map((design) => `
        <button
            type="button"
            class="profile-design-option${design.key === activeDesign ? ' active' : ''}"
            data-profile-design="${design.key}"
        >
            <span class="profile-design-swatch" style="background:${design.accent};"></span>
            <strong>${escapeHtml(design.title)}</strong>
            <span>${escapeHtml(design.description)}</span>
        </button>
    `).join('');
}

const SHOWCASE_SHIELD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" fill="currentColor"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Same order as the full profile: verified, own badge image, then the rest.
function showcaseBadges() {
    const item = (name, content, color = '') => `<span class="showcase-badge" title="${escapeProfileLinkAttribute(name)}"${color ? ` style="color:${color}"` : ''}>${content}</span>`;
    const image = (url) => `<img src="${escapeProfileLinkAttribute(url)}" alt="">`;
    const items = [];
    if (currentUser?.isVerified || currentUser?.is_verified) items.push(item('Doğrulanmış hesap', SHOWCASE_SHIELD, '#23a55a'));
    const ownBadge = currentUser?.badgeIconUrl || currentUser?.badge_icon_url;
    if (ownBadge) items.push(item(currentUser.badgeLabel || 'Rozet', image(resolveMediaUrl(ownBadge))));
    (Array.isArray(currentUser?.badges) ? currentUser.badges : []).filter((badge) => badge?.name).slice(0, 8).forEach((badge) => {
        const icon = String(badge.iconUrl || '');
        let content = SHOWCASE_SHIELD;
        if (icon === 'builtin:beta') content = image('../../assets/images/badge-beta.png');
        else if (icon && !icon.startsWith('builtin:')) content = image(resolveMediaUrl(icon));
        items.push(item([badge.name, badge.rarityLabel].filter(Boolean).join(' · '), content, /^#[0-9a-f]{6}$/i.test(badge.color || '') ? badge.color : ''));
    });
    return items;
}

function renderProfileShowcase() {
    const showcase = document.getElementById('profile-showcase');
    if (!showcase) return;

    const displayName = document.getElementById('profile-displayname')?.value?.trim()
        || currentUser?.displayName
        || currentUser?.display_name
        || currentUser?.username
        || 'Kullanıcı';
    const bio = document.getElementById('profile-bio')?.value?.trim()
        || currentUser?.bio
        || currentUser?.about
        || 'Burada profil bannerin ve bağlantıların görünür.';

    const avatarUrl = resolveAvatarUrl(currentUser?.avatarUrl || currentUser?.avatar_url || currentUser?.profilePicture || '')
        || getDefaultAvatar();
    const bannerUrl = getProfileBannerUrl();
    const designKey = getProfileDesignKey();
    const links = getValidProfileLinkEntries().map((entry) => {
        const meta = getProfileLinkMeta(entry.platform, entry.url);
        return { ...entry, platform: meta.platform, label: meta.label };
    });

    const badges = showcaseBadges();

    showcase.dataset.profileDesign = designKey;
    showcase.innerHTML = `
        <div class="profile-showcase-card" data-profile-design="${designKey}" tabindex="-1">
            <button type="button" class="profile-showcase-banner profile-showcase-upload-target" data-profile-upload="banner">
                ${bannerUrl ? '' : '<div class="profile-showcase-banner-fallback"></div>'}
                <span class="profile-showcase-upload-overlay">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                        <circle cx="12" cy="13" r="4"/>
                    </svg>
                    Banner Yükle
                </span>
            </button>
            <div class="profile-showcase-body">
                <div class="profile-showcase-head">
                    <div class="profile-showcase-avatar-wrap">
                    <button type="button" class="avatar avatar-xl profile-showcase-avatar-upload" data-profile-upload="avatar">
                        <img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(displayName)}">
                        <span class="profile-showcase-avatar-overlay">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18">
                                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                                <circle cx="12" cy="13" r="4"/>
                            </svg>
                        </span>
                    </button>
                    <span class="profile-showcase-status" title="Çevrimiçi"></span>
                    </div>
                    <div class="profile-showcase-meta">
                        <h3>${escapeHtml(displayName)}</h3>
                        <p class="profile-showcase-username">@${escapeHtml(currentUser?.username || '')}</p>
                        ${badges.length ? `<div class="showcase-badges">${badges.join('')}</div>` : ''}
                        <p class="profile-showcase-bio">${escapeHtml(bio)}</p>
                        <div class="profile-showcase-links">
                            ${links.length ? links.map((link) => `
                                <span class="profile-link-chip">
                                    <span class="profile-link-chip-icon">${getProfileLinkIconMarkup(link.platform, link.url)}</span>
                                    <strong>${escapeHtml(link.label)}</strong>
                                    <span class="profile-link-chip-value">${escapeHtml(formatProfileLinkValue(link.url))}</span>
                                </span>
                            `).join('') : '<span class="profile-link-empty">Bağlantı eklediğinizde burada görünür.</span>'}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    const banner = showcase.querySelector('.profile-showcase-banner');
    if (banner instanceof HTMLElement && bannerUrl) {
        banner.style.backgroundImage = `url(${JSON.stringify(bannerUrl)})`;
    }

    const avatar = showcase.querySelector('.profile-showcase-avatar-upload img');
    if (avatar instanceof HTMLImageElement) {
        avatar.addEventListener('error', () => {
            avatar.src = getDefaultAvatar();
        }, { once: true });
    }
}

async function handleBannerUpload(event) {

    const file = event?.target?.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        showToast('Banner için görsel seçmelisin', 'error');
        event.target.value = '';
        return;
    }

    if (file.size > 8 * 1024 * 1024) {
        showToast('Banner dosyası 8 MB altında olmalı', 'error');
        event.target.value = '';
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const formData = new FormData();
        formData.append('banner', file);

        const response = await fetch(`${API_URL}/users/me/banner`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        const data = await response.json();

        if (data.success) {
            currentUser = {
                ...currentUser,
                profileBannerUrl: data.data?.bannerUrl || currentUser.profileBannerUrl,
                profile_banner_url: data.data?.bannerUrl || currentUser.profile_banner_url
            };
            await window.electronAPI.store.set('user', currentUser);
            renderProfileShowcase();
            showToast(data.message || 'Banner güncellendi', 'success');
        } else {
            showToast(data.message || 'Banner yüklenemedi', 'error');
        }
    } catch (error) {
        console.error('Banner upload error:', error);
        showToast('Banner yüklenemedi', 'error');
    } finally {
        if (event?.target) event.target.value = '';
    }
}

async function deleteProfileBanner() {
    try {
        const data = await fetchJsonWithAuth(`${API_URL}/users/me/banner`, {
            method: 'DELETE'
        });

        if (!data?.success) {
            showToast(data?.message || 'Banner kaldırılamadı', 'error');
            return;
        }

        currentUser = {
            ...currentUser,
            profileBannerUrl: null,
            profile_banner_url: null
        };
        await window.electronAPI.store.set('user', currentUser);
        renderProfileShowcase();
        showToast(data.message || 'Banner kaldırıldı', 'success');
    } catch (error) {
        console.error('Delete banner error:', error);
        showToast('Banner kaldırılamadı', 'error');
    }
}

async function redeemPremiumCode() {
    const codeInput = document.getElementById('premium-redeem-code');
    const code = codeInput?.value?.trim();
    if (!code) {
        showToast('Premium kodu gerekli', 'error');
        return;
    }

    try {
        const data = await fetchJsonWithAuth(`${API_URL}/premium/redeem-code`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code })
        });

        if (data?.success) {
            if (codeInput) codeInput.value = '';
            showToast(data.message || 'Premium kodu kullanıldı', 'success');
            await loadPremiumSubscription();
        } else {
            showToast(data?.message || 'Premium kodu kullanılamadı', 'error');
        }
    } catch (error) {
        console.error('Redeem premium code error:', error);
        showToast('Premium kodu kullanılamadı', 'error');
    }
}

async function subscribeToPremium(planId) {
    try {
        const plan = findPremiumPlanByKey(planId);
        if (!plan) {
            showToast('Plan bilgisi yüklenemedi', 'error');
            return;
        }

        const data = await fetchJsonWithAuth(`${API_URL}/premium/subscribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                planId: plan.id,
                paymentMethod: 'manual'
            })
        });

        if (data?.success) {
            showToast(`${plan.name} planınız etkinleştirildi`, 'success');
            await loadPremiumSubscription();
        } else {
            showToast(data?.message || 'Plan satın alınamadı', 'error');
        }
    } catch (error) {
        console.error('Subscribe to premium error:', error);
        showToast('Plan satın alınamadı', 'error');
    }
}

// Populate profile form with current user data
function renderEmailField() {
    const emailInput = document.getElementById('profile-email');
    const emailHint = document.getElementById('profile-email-hint');
    const changeButton = document.getElementById('profile-email-change-btn');
    const availableAt = new Date(currentUser?.emailChangeAvailableAt || NaN);
    const locked = !!currentUser?.emailChangeLocked && availableAt.getTime() > Date.now();
    if (emailInput) emailInput.value = currentUser?.email || '';
    if (changeButton) changeButton.disabled = locked;
    if (emailHint) {
        emailHint.textContent = locked
            ? `E-posta adresinizi ${availableAt.toLocaleDateString('tr-TR')} tarihinden sonra yeniden değiştirebilirsiniz.`
            : 'Değiştirmek için mevcut ve yeni adresinize kod gönderilir. Yılda bir kez değiştirilebilir.';
    }
}

function populateProfileForm() {
    currentUser = normalizeCurrentUserMediaFields(currentUser || {});

    // Profile avatar
    const avatar = document.getElementById('profile-avatar');
    if (avatar) {
        const rawAvatar = currentUser.avatarUrl || currentUser.avatar_url || currentUser.profilePicture;
        avatar.src = rawAvatar ? resolveAvatarUrl(rawAvatar) : getDefaultAvatar();
        avatar.onerror = () => avatar.src = getDefaultAvatar();
    }

    // Profile form fields
    const usernameInput = document.getElementById('profile-username');
    if (usernameInput) usernameInput.value = currentUser.username || '';

    const displayNameInput = document.getElementById('profile-displayname');
    if (displayNameInput) displayNameInput.value = currentUser.displayName || currentUser.display_name || '';

    renderEmailField();

    const bioInput = document.getElementById('profile-bio');
    if (bioInput) {
        bioInput.value = currentUser.bio || currentUser.about || '';
        updateBioCounter();
    }

    const badges = document.getElementById('profile-badges');
    if (badges) {
        const items = [];
        if (currentUser.isVerified || currentUser.is_verified) {
            items.push('<span class="profile-badge profile-badge-verified">Doğrulandı</span>');
        }
        const badgeImageUrl = currentUser.badgeIconUrl || currentUser.badge_icon_url;
        if (badgeImageUrl) items.push(`<img class="profile-badge-image" src="${escapeHtml(resolveMediaUrl(badgeImageUrl))}" alt="Rozet">`);
        badges.innerHTML = items.length ? items.join('') : '';
    }

    const bannerStatus = document.getElementById('profile-banner-status');
    if (bannerStatus) {
        bannerStatus.textContent = getProfileBannerUrl()
            ? 'Aktif banner yüklü'
            : 'Henüz banner yüklenmedi';
    }

    profileLinkEntries = normalizeClientProfileLinks(currentUser);
    if (!profileLinkEntries.length) profileLinkEntries = [createEmptyProfileLink()];
    renderProfileLinkEditor();

    renderProfileDesignOptions();
    renderProfileShowcase();
    profileBaseline = readProfileState();
    queueSaveBarRefresh();

    // Update current plan display

    updatePremiumDisplay();
}

// Get default avatar as data URI
function getDefaultAvatar() {
    return "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Ccircle cx='50' cy='50' r='50' fill='%232d2d44'/%3E%3Ccircle cx='50' cy='35' r='18' fill='%234a4a6a'/%3E%3Cellipse cx='50' cy='80' rx='30' ry='25' fill='%234a4a6a'/%3E%3C/svg%3E";
}

// Update bio character counter
function updateBioCounter() {
    const bioInput = document.getElementById('profile-bio');
    const counter = document.getElementById('bio-count');
    if (bioInput && counter) {
        counter.textContent = bioInput.value.length;
    }
}

// Initialize theme
function initTheme() {
    const themeLink = document.getElementById('theme-style');
    if (themeLink && currentSettings.theme) {
        themeLink.href = `../css/themes/${currentSettings.theme}.css?v=20261017.1`;
    }
}

function cloneAppearanceSettings(value) {
    return JSON.parse(JSON.stringify(value || {}));
}

function captureAppearanceSettings() {
    const activeTheme = document.querySelector('.theme-option.active')?.dataset.theme || currentSettings.theme || 'dark';
    const activeFontSize = document.querySelector('.font-size-option.active')?.dataset.size || currentSettings.fontSize || 'medium';
    const readValue = (id, fallback) => document.getElementById(id)?.value ?? fallback;
    const readChecked = (id, fallback = false) => document.getElementById(id)?.checked ?? fallback;

    return {
        theme: activeTheme,
        fontSize: activeFontSize,
        roundedBubbles: readChecked('rounded-bubbles', currentSettings.roundedBubbles !== false),
        messageBubbleStyle: readValue('bubble-style', currentSettings.messageBubbleStyle || 'bubble'),
        messageBubbleSize: readValue('bubble-size', currentSettings.messageBubbleSize || 'comfortable'),
        messageSentColor: readValue('bubble-sent-color', currentSettings.messageSentColor || '#5865F2'),
        messageReceivedColor: readValue('bubble-received-color', currentSettings.messageReceivedColor || '#1a1a1a'),
        fontFamily: readValue('font-family', currentSettings.fontFamily || 'system'),
        lineHeight: readValue('line-height', currentSettings.lineHeight || '1.5'),
        listDensity: readValue('list-density', currentSettings.listDensity || 'comfortable'),
        uiDensity: readValue('ui-density', currentSettings.uiDensity || 'comfortable'),
        cornerStyle: readValue('corner-style', currentSettings.cornerStyle || 'soft'),
        motionIntensity: readValue('motion-intensity', currentSettings.motionIntensity || 'full'),
        scrollbarStyle: readValue('scrollbar-style', currentSettings.scrollbarStyle || 'default'),
        iconStyle: readValue('icon-style', currentSettings.iconStyle || 'regular'),
        iconSet: readValue('icon-set', currentSettings.iconSet || 'round'),
        codeBlockTheme: readValue('code-block-theme', currentSettings.codeBlockTheme || 'graphite'),
        chatWallpaper: currentSettings.chatWallpaper || '',
        chatWallpaperOpacity: Math.max(0, Math.min(1, Number(readValue('chat-wallpaper-opacity', 0)) / 100)),
        chatWallpaperBlur: Math.max(0, Number(readValue('chat-wallpaper-blur', 0)) || 0),
        timeFormat: readValue('time-format', currentSettings.timeFormat || '24'),
        dateFormat: readValue('date-format', currentSettings.dateFormat || 'locale'),
        themeUseSystem: readChecked('theme-system', !!currentSettings.themeUseSystem),
        themeSchedule: {
            enabled: readChecked('theme-schedule-toggle', !!currentSettings.themeScheduleEnabled),
            start: readValue('theme-schedule-start', currentSettings.themeScheduleStart || '22:00'),
            end: readValue('theme-schedule-end', currentSettings.themeScheduleEnd || '07:00'),
            dayTheme: readValue('theme-day', currentSettings.themeScheduleDay || 'light'),
            nightTheme: readValue('theme-night', currentSettings.themeScheduleNight || 'dark')
        },
        colorVisionMode: readValue('color-vision', currentSettings.colorVisionMode || 'off'),
        highContrast: readChecked('high-contrast', !!currentSettings.highContrast)
    };
}

function getAppearancePreviewMetadata(mode) {
    const metadata = {
        theme: ['Tema görünümü', 'Tema seçiminizin genel arayüze etkisini görün.'],
        schedule: ['Tema zaman planı', 'Gündüz ve gece geçiş saatlerini, mevcut temayı değiştirmeden düzenleyin.'],
        typography: ['Yazı ön izlemesi', 'Boyut, yazı tipi ve satır aralığını tek metinde karşılaştırın.'],
        bubbles: ['Mesaj baloncukları', 'Yalnızca gönderilen ve gelen mesaj baloncukları gösteriliyor.'],
        list: ['Liste yoğunluğu', 'Sohbet listesindeki satır aralıklarını karşılaştırın.'],
        layout: ['Arayüz yerleşimi', 'Panel oranları ve arayüz yoğunluğunu görün.'],
        corners: ['Köşe stili', 'Kartların ve butonların köşe karakterini görün.'],
        wallpaper: ['Sohbet arka planı', 'Görsel, opaklık ve bulanıklık değerlerini görün.'],
        datetime: ['Tarih ve saat', 'Seçtiğiniz biçimin konuşmalarda nasıl görüneceğini görün.'],
        scrollbar: ['Kaydırma çubuğu', 'Kaydırma çubuğu stilini örnek içerikte deneyin.'],
        icons: ['İkon stili', 'Çizgi kalınlığı ve ikon köşe dilini karşılaştırın.'],
        accessibility: ['Erişilebilirlik', 'Renk görüşü ve kontrast ayarlarının etkisini görün.'],
        motion: ['Animasyon yoğunluğu', 'Hareket seviyesini küçük bir örnekle kontrol edin.'],
        code: ['Kod bloğu', 'Kod bloğu temasının mesaj içindeki görünümünü görün.'],
        transfer: ['Tema aktarımı', 'Görünüm ayarlarınızı tek bir tema dosyasında taşıyın.']
    };
    return metadata[mode] || metadata.theme;
}

function formatAppearancePreviewDate(date, format) {
    if (format === 'iso') return date.toISOString().slice(0, 10);
    if (format === 'numeric') {
        return `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
    }
    return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function renderAppearancePreview(mode = activeAppearancePreviewMode) {
    const stage = document.getElementById('appearance-preview-stage');
    const content = document.getElementById('appearance-preview-content');
    if (!(stage instanceof HTMLElement) || !(content instanceof HTMLElement)) return;

    activeAppearancePreviewMode = mode;
    const settings = captureAppearanceSettings();
    const [title, description] = getAppearancePreviewMetadata(mode);
    const titleElement = document.getElementById('appearance-preview-title');
    const descriptionElement = document.getElementById('appearance-preview-description');
    if (titleElement) titleElement.textContent = title;
    if (descriptionElement) descriptionElement.textContent = description;

    const fontFamilies = {
        system: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        inter: 'Inter, system-ui, sans-serif',
        roboto: 'Roboto, system-ui, sans-serif',
        source: '"Source Sans 3", "Source Sans Pro", system-ui, sans-serif',
        serif: 'Georgia, "Times New Roman", serif',
        mono: 'ui-monospace, SFMono-Regular, Consolas, monospace'
    };
    const fontSizes = { small: '12px', medium: '14px', large: '17px' };
    const cornerRadii = { sharp: '4px', soft: '14px', round: '24px' };
    const previewRadius = mode === 'bubbles' && !settings.roundedBubbles
        ? '4px'
        : cornerRadii[settings.cornerStyle] || cornerRadii.soft;

    stage.dataset.previewKind = mode;
    stage.style.setProperty('--preview-sent', /^#[0-9a-f]{6}$/i.test(settings.messageSentColor) ? settings.messageSentColor : '#5865F2');
    stage.style.setProperty('--preview-received', /^#[0-9a-f]{6}$/i.test(settings.messageReceivedColor) ? settings.messageReceivedColor : '#1a1a1a');
    stage.style.setProperty('--preview-radius', previewRadius);
    stage.style.setProperty('--preview-font-size', fontSizes[settings.fontSize] || fontSizes.medium);
    stage.style.setProperty('--preview-line-height', settings.lineHeight || '1.5');
    stage.style.setProperty('--preview-font-family', fontFamilies[settings.fontFamily] || fontFamilies.system);
    stage.classList.toggle('is-high-contrast', settings.highContrast);
    content.className = 'appearance-preview-content';
    content.style.filter = '';

    const bubbleClass = settings.messageBubbleStyle === 'flat' ? ' is-flat' : '';
    const bubbleSizeClass = settings.messageBubbleSize === 'compact'
        ? ' compact'
        : settings.messageBubbleSize === 'large'
            ? ' large'
            : '';

    if (mode === 'bubbles') {
        content.innerHTML = `
            <div class="appearance-bubble-preview${bubbleSizeClass}">
                <div class="appearance-preview-bubble${bubbleClass}">Bu baloncuk gelen mesajların görünümünü gösterir.</div>
                <div class="appearance-preview-bubble sent${bubbleClass}">Bu da gönderdiğiniz mesajın görünümü.</div>
            </div>
        `;
        return;
    }

    if (mode === 'typography') {
        content.innerHTML = `
            <article class="appearance-typography-preview">
                <h4>Okunaklı ve size uygun</h4>
                <p>AethroWire konuşmalarındaki metinler seçtiğiniz yazı tipi, boyut ve satır aralığıyla böyle görünecek. Uzun mesajlarda rahat okumayı burada kontrol edebilirsiniz.</p>
            </article>
        `;
        return;
    }

    if (mode === 'list') {
        const rows = ['AethroWire Ekibi', 'Selin Akman', 'Proje Grubu', 'Kerem Yılmaz'];
        content.innerHTML = `
            <div class="appearance-list-preview${settings.listDensity === 'compact' ? ' compact' : ''}">
                ${rows.map((name, index) => `
                    <div class="appearance-list-row${index === 0 ? ' active' : ''}">
                        <span class="appearance-list-avatar"></span>
                        <div><strong>${escapeHtml(name)}</strong><div class="appearance-list-line" style="width:${74 - index * 8}%"></div></div>
                        <span class="appearance-list-time">${22 - index}:4${index}</span>
                    </div>
                `).join('')}
            </div>
        `;
        return;
    }

    if (mode === 'layout') {
        content.innerHTML = `
            <div class="appearance-layout-preview ${escapeHtml(settings.uiDensity)}">
                <div class="appearance-layout-column">${'<span class="appearance-layout-line"></span>'.repeat(7)}</div>
                <div class="appearance-layout-column"><span class="appearance-layout-line accent" style="width:55%"></span>${'<span class="appearance-layout-line"></span>'.repeat(5)}</div>
                <div class="appearance-layout-column">${'<span class="appearance-layout-line"></span>'.repeat(4)}</div>
            </div>
        `;
        return;
    }

    if (mode === 'corners') {
        content.innerHTML = `
            <div class="appearance-corners-preview">
                <div class="appearance-corner-sample"><strong>Kart</strong><button type="button" tabindex="-1">Buton</button></div>
                <div class="appearance-corner-sample"><strong>Panel</strong><button type="button" tabindex="-1">İşlem</button></div>
            </div>
        `;
        return;
    }

    if (mode === 'wallpaper') {
        const wallpaper = String(settings.chatWallpaper || '');
        const safeWallpaper = /^(data:image\/(?:png|jpe?g|webp|gif);base64,|https?:\/\/)/i.test(wallpaper) ? wallpaper : '';
        stage.style.setProperty('--preview-wallpaper-image', safeWallpaper ? `url(${JSON.stringify(safeWallpaper)})` : 'none');
        stage.style.setProperty('--preview-wallpaper-opacity', String(settings.chatWallpaperOpacity));
        stage.style.setProperty('--preview-wallpaper-blur', `${settings.chatWallpaperBlur}px`);
        content.innerHTML = `
            <div class="appearance-wallpaper-preview">
                <div class="appearance-preview-bubble sent">Arka plan ayarınız burada görünür.</div>
            </div>
        `;
        return;
    }

    if (mode === 'datetime') {
        const now = new Date();
        const time = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: settings.timeFormat === '12' });
        content.innerHTML = `
            <div class="appearance-datetime-preview">
                <time class="appearance-preview-clock">${escapeHtml(time)}</time>
                <strong>${escapeHtml(formatAppearancePreviewDate(now, settings.dateFormat))}</strong>
                <div class="appearance-preview-bubble sent">Mesaj zamanı · ${escapeHtml(time)}</div>
            </div>
        `;
        return;
    }

    if (mode === 'schedule') {
        const themeLabels = {
            dark: 'Karanlık', light: 'Aydınlık', purple: 'Mor', classic: 'Klasik', sage: 'Adaçayı',
            midnight: 'Midnight', carbon: 'Carbon', alloy: 'Alloy', slate: 'Slate'
        };
        const schedule = settings.themeSchedule;
        content.innerHTML = `
            <div class="appearance-schedule-preview">
                <div class="appearance-schedule-status">
                    <div><span>Şu an kullanılan tema</span><strong>${escapeHtml(themeLabels[settings.theme] || settings.theme)}</strong></div>
                    <span class="appearance-schedule-badge ${schedule.enabled ? 'enabled' : ''}">${schedule.enabled ? 'Plan açık' : 'Plan kapalı'}</span>
                </div>
                <div class="appearance-schedule-track" aria-hidden="true"><span></span></div>
                <div class="appearance-schedule-periods">
                    <div><span>☀️ Gündüz · ${escapeHtml(schedule.end)}</span><strong>${escapeHtml(themeLabels[schedule.dayTheme] || schedule.dayTheme)}</strong></div>
                    <div><span>🌙 Gece · ${escapeHtml(schedule.start)}</span><strong>${escapeHtml(themeLabels[schedule.nightTheme] || schedule.nightTheme)}</strong></div>
                </div>
                <p>Planı açmak mevcut temayı değiştirmez. Tema yalnızca belirlediğiniz geçiş saati geldiğinde değişir.</p>
            </div>
        `;
        return;
    }

    if (mode === 'icons') {
        content.innerHTML = `
            <div class="appearance-icons-preview">
                <span class="appearance-preview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></span>
                <span class="appearance-preview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 5h16v11H8l-4 4z"/></svg></span>
                <span class="appearance-preview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 7H3s3 0 3-7M10 19h4"/></svg></span>
                <span class="appearance-preview-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16v.01"/></svg></span>
            </div>
        `;
        const strokeWidth = { thin: '1.3', regular: '2', bold: '2.8' }[settings.iconStyle] || '2';
        const lineCap = settings.iconSet === 'sharp' ? 'butt' : 'round';
        content.querySelectorAll('svg').forEach((icon) => {
            icon.setAttribute('stroke-width', strokeWidth);
            icon.setAttribute('stroke-linecap', lineCap);
            icon.setAttribute('stroke-linejoin', lineCap === 'round' ? 'round' : 'miter');
        });
        return;
    }

    if (mode === 'accessibility') {
        content.innerHTML = `
            <div class="appearance-accessibility-preview" style="${settings.highContrast ? 'outline:3px solid currentColor;' : ''}">
                <div class="appearance-accessibility-row"><strong>Durum renkleri</strong><span class="appearance-accessibility-dots"><span></span><span></span><span></span><span></span></span></div>
                <div class="appearance-accessibility-row"><span>Birincil metin</span><strong>Yüksek okunabilirlik</strong></div>
                <div class="appearance-accessibility-row"><span>İkincil metin</span><span>Yardımcı açıklama</span></div>
            </div>
        `;
        return;
    }

    if (mode === 'motion') {
        content.innerHTML = `<div class="appearance-motion-preview ${escapeHtml(settings.motionIntensity)}"><span class="appearance-motion-orbit"></span></div>`;
        return;
    }

    if (mode === 'scrollbar') {
        content.innerHTML = `
            <div class="appearance-scroll-preview scrollbar-${escapeHtml(settings.scrollbarStyle)}">
                ${Array.from({ length: 8 }, (_, index) => `<div class="appearance-scroll-item">Örnek içerik ${index + 1}</div>`).join('')}
            </div>
        `;
        return;
    }

    if (mode === 'code') {
        content.innerHTML = `
            <div class="appearance-code-preview ${escapeHtml(settings.codeBlockTheme)}">
                <header>javascript</header>
                <pre><code>const message = 'Merhaba AethroWire';\nawait channel.send(message);</code></pre>
            </div>
        `;
        return;
    }

    if (mode === 'transfer') {
        content.innerHTML = `
            <div class="appearance-transfer-preview">
                <span class="appearance-transfer-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M12 12v6M9 15l3 3 3-3"/></svg></span>
                <div><strong>AethroWire-tema.json</strong><p>Tema, mesajlar, yerleşim ve erişilebilirlik ayarları</p></div>
                <span class="appearance-transfer-badge">JSON</span>
            </div>
        `;
        return;
    }

    content.innerHTML = `
        <div class="appearance-theme-preview">
            <aside class="appearance-theme-sidebar">
                <div class="appearance-theme-brand"><span>AW</span>AethroWire</div>
                <div class="appearance-theme-contact active"><span class="appearance-theme-avatar">A</span>Ekibimiz</div>
                <div class="appearance-theme-contact"><span class="appearance-theme-avatar">S</span>Selin</div>
                <div class="appearance-theme-contact"><span class="appearance-theme-avatar">P</span>Proje</div>
            </aside>
            <div class="appearance-theme-chat">
                <header class="appearance-theme-chat-head">AethroWire Ekibi</header>
                <div class="appearance-theme-messages">
                    <div class="appearance-preview-bubble${bubbleClass}">Yeni görünüm ayarları hazır.</div>
                    <div class="appearance-preview-bubble sent${bubbleClass}">Tema uygulamaya uyum sağladı.</div>
                </div>
                <div class="appearance-theme-composer">Bir mesaj yazın...</div>
            </div>
        </div>
    `;
}

function activateAppearanceTab(tab, { updatePreview = true } = {}) {
    const validTab = APPEARANCE_TAB_DEFAULT_PREVIEWS[tab] ? tab : 'theme';
    activeAppearanceTab = validTab;
    document.querySelectorAll('[data-appearance-tab]').forEach((button) => {
        const active = button.dataset.appearanceTab === validTab;
        button.classList.toggle('active', active);
        button.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('[data-appearance-panel]').forEach((panel) => {
        panel.classList.toggle('is-active', panel.dataset.appearancePanel === validTab);
    });
    if (updatePreview) renderAppearancePreview(APPEARANCE_TAB_DEFAULT_PREVIEWS[validTab]);
}

function initializeAppearanceExperience() {
    const section = document.getElementById('appearance-section');
    if (!(section instanceof HTMLElement) || section.dataset.appearanceReady === 'true') return;
    section.dataset.appearanceReady = 'true';
    captureAppearanceBaseline();
    activateAppearanceTab(activeAppearanceTab, { updatePreview: false });
    renderAppearancePreview(activeAppearancePreviewMode);

    section.addEventListener('click', (event) => {
        const tab = event.target.closest('[data-appearance-tab]');
        if (tab instanceof HTMLElement) {
            activateAppearanceTab(tab.dataset.appearanceTab);
            return;
        }

        const card = event.target.closest('[data-preview-mode]');
        if (card instanceof HTMLElement) {
            requestAnimationFrame(() => renderAppearancePreview(card.dataset.previewMode));
        }
    });

    const updatePreviewFromControl = (event) => {
        const card = event.target.closest('[data-preview-mode]');
        if (!(card instanceof HTMLElement)) return;
        requestAnimationFrame(() => renderAppearancePreview(card.dataset.previewMode));
    };
    section.addEventListener('input', updatePreviewFromControl);
    section.addEventListener('change', updatePreviewFromControl);
}

function captureAppearanceBaseline() {
    appearanceBaselineSettings = cloneAppearanceSettings(captureAppearanceSettings());
    savedBubbleColors = {
        sent: currentSettings.messageSentColor || '',
        received: currentSettings.messageReceivedColor || ''
    };
}

async function restoreAppearanceBaseline() {
    const colors = savedBubbleColors;
    await applyAppearanceSettings({
        ...cloneAppearanceSettings(appearanceBaselineSettings),
        messageSentColor: colors.sent,
        messageReceivedColor: colors.received
    });
    // An unset colour means "use the theme's own", which no setter can restore.
    const unset = [
        [colors.sent, 'messageSentColor', '--color-msg-sent', 'bubble-sent-color'],
        [colors.received, 'messageReceivedColor', '--color-msg-received', 'bubble-received-color']
    ].filter(([value]) => !value);
    for (const [, key, cssVar, inputId] of unset) {
        document.documentElement.style.removeProperty(cssVar);
        document.documentElement.style.removeProperty(`${cssVar}-text`);
        localStorage.removeItem(key);
        await window.electronAPI.store.delete(key);
        currentSettings[key] = '';
        const input = document.getElementById(inputId);
        if (input) input.value = appearanceBaselineSettings[key];
    }
    notifySettingsParent({ type: 'aethro-theme', theme: appearanceBaselineSettings.theme });
}

async function exportThemeSettings() {
    try {
        const appearance = captureAppearanceSettings();

        const payload = {
            version: 1,
            exportedAt: new Date().toISOString(),
            appearance
        };

        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `chatflow-theme-${Date.now()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast('Tema dosyası dışa aktarıldı');
    } catch (error) {
        console.error('Export theme error:', error);
        showToast('Tema dışa aktarılamadı', 'error');
    }
}

async function applyAppearanceSettings(appearance) {
    if (!appearance || typeof appearance !== 'object') return;

    const theme = appearance.theme || 'dark';
    const fontSize = appearance.fontSize || 'medium';
    const roundedBubbles = appearance.roundedBubbles !== false;
    const messageBubbleStyle = appearance.messageBubbleStyle || 'bubble';
    const messageBubbleSize = appearance.messageBubbleSize || 'comfortable';
    const messageSentColor = appearance.messageSentColor || '';
    const messageReceivedColor = appearance.messageReceivedColor || '';
    const fontFamily = appearance.fontFamily || 'system';
    const lineHeight = appearance.lineHeight || '1.5';
    const listDensity = appearance.listDensity || 'comfortable';
    const uiDensity = appearance.uiDensity || 'comfortable';
    const cornerStyle = appearance.cornerStyle || 'soft';
    const motionIntensity = appearance.motionIntensity || 'full';
    const scrollbarStyle = appearance.scrollbarStyle || 'default';
    const iconStyle = appearance.iconStyle || 'regular';
    const iconSet = appearance.iconSet || 'round';
    const codeBlockTheme = appearance.codeBlockTheme || 'graphite';
    const chatWallpaper = appearance.chatWallpaper || '';
    const chatWallpaperOpacity = Number.isFinite(Number(appearance.chatWallpaperOpacity))
        ? Number(appearance.chatWallpaperOpacity)
        : 0;
    const chatWallpaperBlur = Number.isFinite(Number(appearance.chatWallpaperBlur))
        ? Number(appearance.chatWallpaperBlur)
        : 0;
    const timeFormat = appearance.timeFormat === '12' ? '12' : '24';
    const dateFormat = appearance.dateFormat || 'locale';
    const themeUseSystem = !!appearance.themeUseSystem;
    const schedule = appearance.themeSchedule || {};
    const colorVisionMode = appearance.colorVisionMode || 'off';
    const highContrast = !!appearance.highContrast;

    if (window.themeManager?.setTheme) {
        await window.themeManager.setTheme(theme);
    }
    if (window.themeManager?.setFontSize) {
        await window.themeManager.setFontSize(fontSize);
    }
    if (window.themeManager?.setRoundedBubbles) {
        await window.themeManager.setRoundedBubbles(roundedBubbles);
    }
    if (window.themeManager?.setMessageBubbleStyle) {
        await window.themeManager.setMessageBubbleStyle(messageBubbleStyle);
    }
    if (window.themeManager?.setMessageBubbleSize) {
        await window.themeManager.setMessageBubbleSize(messageBubbleSize);
    }
    if (window.themeManager?.setMessageBubbleColors && (messageSentColor || messageReceivedColor)) {
        await window.themeManager.setMessageBubbleColors({
            sent: messageSentColor || null,
            received: messageReceivedColor || null
        });
    }
    if (window.themeManager?.setFontFamily) {
        await window.themeManager.setFontFamily(fontFamily);
    }
    if (window.themeManager?.setLineHeight) {
        await window.themeManager.setLineHeight(lineHeight);
    }
    if (window.themeManager?.setListDensity) {
        await window.themeManager.setListDensity(listDensity);
    }
    if (window.themeManager?.setUiDensity) {
        await window.themeManager.setUiDensity(uiDensity);
    }
    if (window.themeManager?.setCornerStyle) {
        await window.themeManager.setCornerStyle(cornerStyle);
    }
    if (window.themeManager?.setMotionIntensity) {
        await window.themeManager.setMotionIntensity(motionIntensity);
    }
    if (window.themeManager?.setScrollbarStyle) {
        await window.themeManager.setScrollbarStyle(scrollbarStyle);
    }
    if (window.themeManager?.setIconStyle) {
        await window.themeManager.setIconStyle(iconStyle);
    }
    if (window.themeManager?.setIconSet) {
        await window.themeManager.setIconSet(iconSet);
    }
    if (window.themeManager?.setCodeBlockTheme) {
        await window.themeManager.setCodeBlockTheme(codeBlockTheme);
    }
    if (window.themeManager?.setChatWallpaper) {
        await window.themeManager.setChatWallpaper(chatWallpaper);
    }
    if (window.themeManager?.setChatWallpaperOpacity) {
        await window.themeManager.setChatWallpaperOpacity(chatWallpaperOpacity);
    }
    if (window.themeManager?.setChatWallpaperBlur) {
        await window.themeManager.setChatWallpaperBlur(chatWallpaperBlur);
    }
    if (window.themeManager?.setSystemThemeEnabled) {
        await window.themeManager.setSystemThemeEnabled(themeUseSystem);
    }
    if (window.themeManager?.setThemeSchedule) {
        await window.themeManager.setThemeSchedule({
            enabled: !!schedule.enabled,
            start: schedule.start || '22:00',
            end: schedule.end || '07:00',
            dayTheme: schedule.dayTheme || 'light',
            nightTheme: schedule.nightTheme || 'dark'
        });
        currentSettings.themeScheduleEnabled = !!schedule.enabled;
        currentSettings.themeScheduleStart = schedule.start || '22:00';
        currentSettings.themeScheduleEnd = schedule.end || '07:00';
        currentSettings.themeScheduleDay = schedule.dayTheme || 'light';
        currentSettings.themeScheduleNight = schedule.nightTheme || 'dark';
    }
    if (window.themeManager?.setColorVisionMode) {
        await window.themeManager.setColorVisionMode(colorVisionMode);
    }
    if (window.themeManager?.setHighContrast) {
        await window.themeManager.setHighContrast(highContrast);
    }

    await saveSetting('theme', theme);
    await saveSetting('fontSize', fontSize);
    await saveSetting('roundedBubbles', roundedBubbles);
    await saveSetting('messageBubbleStyle', messageBubbleStyle);
    await saveSetting('messageBubbleSize', messageBubbleSize);
    if (messageSentColor) await saveSetting('messageSentColor', messageSentColor);
    if (messageReceivedColor) await saveSetting('messageReceivedColor', messageReceivedColor);
    await saveSetting('fontFamily', fontFamily);
    await saveSetting('lineHeight', lineHeight);
    await saveSetting('listDensity', listDensity);
    await saveSetting('uiDensity', uiDensity);
    await saveSetting('cornerStyle', cornerStyle);
    await saveSetting('motionIntensity', motionIntensity);
    await saveSetting('scrollbarStyle', scrollbarStyle);
    await saveSetting('iconStyle', iconStyle);
    await saveSetting('iconSet', iconSet);
    await saveSetting('codeBlockTheme', codeBlockTheme);
    await saveSetting('chatWallpaper', chatWallpaper);
    await saveSetting('chatWallpaperOpacity', chatWallpaperOpacity);
    await saveSetting('chatWallpaperBlur', chatWallpaperBlur);
    await saveSetting('timeFormat', timeFormat);
    await saveSetting('dateFormat', dateFormat);
    await saveSetting('themeUseSystem', themeUseSystem);
    await saveSetting('themeScheduleEnabled', !!schedule.enabled);
    await saveSetting('themeScheduleStart', schedule.start || '22:00');
    await saveSetting('themeScheduleEnd', schedule.end || '07:00');
    await saveSetting('themeScheduleDayTheme', schedule.dayTheme || 'light');
    await saveSetting('themeScheduleNightTheme', schedule.nightTheme || 'dark');
    await saveSetting('colorVisionMode', colorVisionMode);
    await saveSetting('highContrast', highContrast);

    applySettingsToUI();
    renderAppearancePreview(activeAppearancePreviewMode);
}

async function importThemeSettings(file) {
    if (!file) return;
    try {
        const text = await file.text();
        const data = JSON.parse(text);
        if (!data || typeof data !== 'object' || !data.appearance) {
            showToast('Geçersiz tema dosyası', 'error');
            return;
        }
        await applyAppearanceSettings(data.appearance);
        showToast('Tema içe aktarıldı', 'success');
    } catch (error) {
        console.error('Import theme error:', error);
        showToast('Tema içe aktarılamadı', 'error');
    }
}

// Setup all event listeners
function setupEventListeners() {
    // Title bar controls
    document.getElementById('minimize-btn')?.addEventListener('click', () => {
        window.electronAPI.window.minimize();
    });

    document.getElementById('maximize-btn')?.addEventListener('click', () => {
        window.electronAPI.window.maximize();
    });

    document.getElementById('close-btn')?.addEventListener('click', () => {
        if (settingsDirty) {
            nudgeSaveBar();
            return;
        }
        if (settingsEmbedded) {
            notifySettingsParent({ type: 'aethro-settings-close' });
            return;
        }
        window.electronAPI.window.close();
    });

    // Back button
    document.getElementById('back-btn')?.addEventListener('click', () => {
        if (settingsDirty) {
            nudgeSaveBar();
            return;
        }
        if (settingsEmbedded) {
            notifySettingsParent({ type: 'aethro-settings-close' });
            return;
        }
        window.electronAPI.navigate('main');
    });

    document.getElementById('open-admin-panel-btn')?.addEventListener('click', () => {
        window.electronAPI.navigate('admin');
    });

    setupDeveloperSettings();
    document.addEventListener('input', (event) => {
        if (event.target instanceof HTMLInputElement && event.target.type === 'range') updateRangeFill(event.target);
    });

    // Navigation items
    document.querySelectorAll('.settings-nav-item').forEach(item => {
        item.addEventListener('click', () => {
            navigateToSection(item.dataset.section, item.dataset.appearanceTab);
        });
    });
    document.querySelectorAll('select').forEach((select) => {
        if (select.closest('[data-preview-mode="theme"]')) return;
        mountThemedSelect(select);
    });

    // ===== PROFILE SECTION =====
    
    // Avatar change button
    document.getElementById('change-avatar-btn')?.addEventListener('click', () => {
        document.getElementById('avatar-input')?.click();
    });

    // Avatar input change
    document.getElementById('avatar-input')?.addEventListener('change', handleAvatarUpload);

    document.getElementById('change-banner-btn')?.addEventListener('click', () => {
        document.getElementById('banner-input')?.click();
    });
    document.getElementById('banner-input')?.addEventListener('change', handleBannerUpload);
    document.getElementById('delete-banner-btn')?.addEventListener('click', deleteProfileBanner);

    // Profile form submit

    document.getElementById('profile-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        saveAllSettings();
    });
    document.getElementById('profile-email-change-btn')?.addEventListener('click', openEmailChangeModal);

    document.getElementById('email-change-close')?.addEventListener('click', closeEmailChangeModal);
    document.getElementById('email-change-backdrop')?.addEventListener('click', closeEmailChangeModal);
    document.getElementById('email-change-cancel')?.addEventListener('click', closeEmailChangeModal);
    document.getElementById('email-change-accept')?.addEventListener('click', startEmailChangeFlow);
    document.getElementById('email-change-verify-current')?.addEventListener('click', verifyCurrentEmailChangeCode);
    document.getElementById('email-change-no-access')?.addEventListener('click', () => showEmailChangeStep('recovery'));
    document.getElementById('email-change-recovery-back')?.addEventListener('click', () => showEmailChangeStep('current-code'));
    document.getElementById('email-change-recover')?.addEventListener('click', recoverEmailChangeAccess);
    document.getElementById('email-change-send-new')?.addEventListener('click', sendNewEmailChangeCode);
    document.getElementById('email-change-confirm-new')?.addEventListener('click', confirmNewEmailChangeCode);
    document.getElementById('email-change-modal')?.addEventListener('keydown', handleEmailChangeKeydown);

    // Bio counter
    document.getElementById('profile-bio')?.addEventListener('input', updateBioCounter);
    document.getElementById('profile-displayname')?.addEventListener('input', renderProfileShowcase);
    document.getElementById('profile-bio')?.addEventListener('input', renderProfileShowcase);
    const profileLinksList = document.getElementById('profile-links-list');
    profileLinksList?.addEventListener('input', (event) => {
        const input = event.target.closest('[data-profile-link-url]');
        if (!(input instanceof HTMLInputElement)) return;
        const entry = profileLinkEntries.find((item) => item.id === input.dataset.profileLinkUrl);
        if (!entry) return;
        entry.url = input.value;
        updateProfileLinkRowPresentation(input.closest('[data-profile-link-id]'), entry);
        renderProfileShowcase();
    });
    profileLinksList?.addEventListener('click', (event) => {
        const removeButton = event.target.closest('[data-remove-profile-link]');
        if (removeButton instanceof HTMLElement) {
            profileLinkEntries = profileLinkEntries.filter((entry) => entry.id !== removeButton.dataset.removeProfileLink);
            if (!profileLinkEntries.length) profileLinkEntries = [createEmptyProfileLink()];
            renderProfileLinkEditor();
            renderProfileShowcase();
            return;
        }

        const grip = event.target.closest('[data-profile-link-grip]');
        if (grip instanceof HTMLElement && Date.now() - profileLinkDragEndedAt > 250) {
            moveProfileLinkDown(grip.dataset.profileLinkGrip);
        }
    });
    profileLinksList?.addEventListener('dragstart', (event) => {
        const row = event.target.closest('[data-profile-link-id]');
        if (!(row instanceof HTMLElement)) return;
        draggedProfileLinkId = row.dataset.profileLinkId || null;
        row.classList.add('is-dragging');
        if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', draggedProfileLinkId || '');
        }
    });
    profileLinksList?.addEventListener('dragover', (event) => {
        if (!draggedProfileLinkId) return;
        const targetRow = event.target.closest('[data-profile-link-id]');
        const draggingRow = profileLinksList.querySelector(`[data-profile-link-id="${CSS.escape(draggedProfileLinkId)}"]`);
        if (!(targetRow instanceof HTMLElement) || !(draggingRow instanceof HTMLElement) || targetRow === draggingRow) return;
        event.preventDefault();
        const targetRect = targetRow.getBoundingClientRect();
        const insertAfter = event.clientY > targetRect.top + targetRect.height / 2;
        targetRow.parentNode?.insertBefore(draggingRow, insertAfter ? targetRow.nextSibling : targetRow);
    });
    profileLinksList?.addEventListener('drop', (event) => {
        if (!draggedProfileLinkId) return;
        event.preventDefault();
        syncProfileLinkOrderFromDom();
        renderProfileShowcase();
    });
    profileLinksList?.addEventListener('dragend', () => {
        profileLinksList.querySelectorAll('.is-dragging').forEach((row) => row.classList.remove('is-dragging'));
        syncProfileLinkOrderFromDom();
        draggedProfileLinkId = null;
        profileLinkDragEndedAt = Date.now();
        renderProfileShowcase();
    });
    document.getElementById('profile-design-options')?.addEventListener('click', (event) => {
        const button = event.target.closest('[data-profile-design]');
        if (!(button instanceof HTMLElement)) return;
        currentUser = {
            ...currentUser,
            profileDesign: button.dataset.profileDesign,
            profile_design: button.dataset.profileDesign
        };
        renderProfileDesignOptions();
        renderProfileShowcase();
    });
    document.getElementById('profile-showcase')?.addEventListener('click', (event) => {
        const target = event.target.closest('[data-profile-upload]');
        if (!(target instanceof HTMLElement)) return;
        const inputId = target.dataset.profileUpload === 'banner'
            ? 'banner-input'
            : 'avatar-input';
        document.getElementById(inputId)?.click();
    });
    document.getElementById('profile-add-link-btn')?.addEventListener('click', () => {
        if (profileLinkEntries.length >= MAX_PROFILE_LINKS) {
            showToast(`Profilinize en fazla ${MAX_PROFILE_LINKS} bağlantı ekleyebilirsiniz`, 'info');
            return;
        }
        const entry = createEmptyProfileLink();
        profileLinkEntries.push(entry);
        renderProfileLinkEditor({ focusId: entry.id });
    });

    // Password form submit

    document.getElementById('password-form')?.addEventListener('submit', handlePasswordChange);

    // ===== APPEARANCE SECTION =====
    
    // Theme options
    document.querySelectorAll('.theme-option').forEach(opt => {
        opt.addEventListener('click', () => {
            const theme = opt.dataset.theme;
            setTheme(theme);
        });
    });

    // Theme schedule / system
    const themeSystemToggle = document.getElementById('theme-system');
    themeSystemToggle?.addEventListener('change', async (e) => {
        const enabled = e.target.checked;
        if (window.themeManager?.setSystemThemeEnabled) {
            await window.themeManager.setSystemThemeEnabled(enabled);
        }
        currentSettings.themeUseSystem = enabled;
    });

    const scheduleToggle = document.getElementById('theme-schedule-toggle');
    const schedulePanel = document.getElementById('theme-schedule');
    const scheduleStart = document.getElementById('theme-schedule-start');
    const scheduleEnd = document.getElementById('theme-schedule-end');
    const themeDay = document.getElementById('theme-day');
    const themeNight = document.getElementById('theme-night');

    const applyThemeSchedule = async () => {
        const enabled = !!scheduleToggle?.checked;
        const start = scheduleStart?.value || '22:00';
        const end = scheduleEnd?.value || '07:00';
        const dayTheme = themeDay?.value || 'light';
        const nightTheme = themeNight?.value || 'dark';
        if (window.themeManager?.setThemeSchedule) {
            await window.themeManager.setThemeSchedule({
                enabled,
                start,
                end,
                dayTheme,
                nightTheme,
                preserveCurrentTheme: enabled
            });
        }
        currentSettings.themeScheduleEnabled = enabled;
        currentSettings.themeScheduleStart = start;
        currentSettings.themeScheduleEnd = end;
        currentSettings.themeScheduleDay = dayTheme;
        currentSettings.themeScheduleNight = nightTheme;
    };

    scheduleToggle?.addEventListener('change', () => {
        if (schedulePanel) schedulePanel.classList.toggle('hidden', !scheduleToggle.checked);
        applyThemeSchedule();
    });
    scheduleStart?.addEventListener('change', applyThemeSchedule);
    scheduleEnd?.addEventListener('change', applyThemeSchedule);
    themeDay?.addEventListener('change', applyThemeSchedule);
    themeNight?.addEventListener('change', applyThemeSchedule);

    // Font size options
    document.querySelectorAll('.font-size-option').forEach(opt => {
        opt.addEventListener('click', () => {
            document.querySelectorAll('.font-size-option').forEach(o => o.classList.remove('active'));
            opt.classList.add('active');
            const size = opt.dataset.size;
            if (window.themeManager?.setFontSize) {
                window.themeManager.setFontSize(size);
            }
            saveSetting('fontSize', size);
        });
    });

    // Rounded bubbles toggle
    document.getElementById('rounded-bubbles')?.addEventListener('change', (e) => {
        const enabled = e.target.checked;
        if (window.themeManager?.setRoundedBubbles) {
            window.themeManager.setRoundedBubbles(enabled);
        }
        saveSetting('roundedBubbles', enabled);
    });

    document.getElementById('bubble-style')?.addEventListener('change', (e) => {
        const value = e.target.value || 'bubble';
        if (window.themeManager?.setMessageBubbleStyle) {
            window.themeManager.setMessageBubbleStyle(value);
        }
        saveSetting('messageBubbleStyle', value);
    });

    document.getElementById('bubble-size')?.addEventListener('change', (e) => {
        const value = e.target.value || 'comfortable';
        if (window.themeManager?.setMessageBubbleSize) {
            window.themeManager.setMessageBubbleSize(value);
        }
        saveSetting('messageBubbleSize', value);
    });

    document.getElementById('bubble-sent-color')?.addEventListener('input', (e) => {
        const value = e.target.value;
        if (window.themeManager?.setMessageBubbleColors) {
            window.themeManager.setMessageBubbleColors({ sent: value });
        }
        saveSetting('messageSentColor', value);
    });

    document.getElementById('bubble-received-color')?.addEventListener('input', (e) => {
        const value = e.target.value;
        if (window.themeManager?.setMessageBubbleColors) {
            window.themeManager.setMessageBubbleColors({ received: value });
        }
        saveSetting('messageReceivedColor', value);
    });

    document.getElementById('font-family')?.addEventListener('change', (e) => {
        const value = e.target.value;
        if (window.themeManager?.setFontFamily) {
            window.themeManager.setFontFamily(value);
        }
        saveSetting('fontFamily', value);
    });

    document.getElementById('line-height')?.addEventListener('change', (e) => {
        const value = e.target.value;
        if (window.themeManager?.setLineHeight) {
            window.themeManager.setLineHeight(value);
        }
        saveSetting('lineHeight', value);
    });

    document.getElementById('list-density')?.addEventListener('change', (e) => {
        const value = e.target.value;
        if (window.themeManager?.setListDensity) {
            window.themeManager.setListDensity(value);
        }
        saveSetting('listDensity', value);
    });

    document.getElementById('ui-density')?.addEventListener('change', (e) => {
        const value = e.target.value || 'comfortable';
        if (window.themeManager?.setUiDensity) {
            window.themeManager.setUiDensity(value);
        }
        saveSetting('uiDensity', value);
    });

    document.getElementById('corner-style')?.addEventListener('change', (e) => {
        const value = e.target.value || 'soft';
        if (window.themeManager?.setCornerStyle) {
            window.themeManager.setCornerStyle(value);
        }
        saveSetting('cornerStyle', value);
    });

    document.getElementById('motion-intensity')?.addEventListener('change', (e) => {
        const value = e.target.value || 'full';
        if (window.themeManager?.setMotionIntensity) {
            window.themeManager.setMotionIntensity(value);
        }
        saveSetting('motionIntensity', value);
    });

    document.getElementById('scrollbar-style')?.addEventListener('change', (e) => {
        const value = e.target.value;
        if (window.themeManager?.setScrollbarStyle) {
            window.themeManager.setScrollbarStyle(value);
        }
        saveSetting('scrollbarStyle', value);
    });

    document.getElementById('icon-style')?.addEventListener('change', (e) => {
        const value = e.target.value || 'regular';
        if (window.themeManager?.setIconStyle) {
            window.themeManager.setIconStyle(value);
        }
        saveSetting('iconStyle', value);
    });

    document.getElementById('icon-set')?.addEventListener('change', (e) => {
        const value = e.target.value || 'round';
        if (window.themeManager?.setIconSet) {
            window.themeManager.setIconSet(value);
        }
        saveSetting('iconSet', value);
    });

    document.getElementById('color-vision')?.addEventListener('change', (e) => {
        const value = e.target.value || 'off';
        if (window.themeManager?.setColorVisionMode) {
            window.themeManager.setColorVisionMode(value);
        }
        saveSetting('colorVisionMode', value);
    });

    document.getElementById('high-contrast')?.addEventListener('change', (e) => {
        const enabled = e.target.checked;
        if (window.themeManager?.setHighContrast) {
            window.themeManager.setHighContrast(enabled);
        }
        saveSetting('highContrast', enabled);
    });

    document.getElementById('code-block-theme')?.addEventListener('change', (e) => {
        const value = e.target.value || 'graphite';
        if (window.themeManager?.setCodeBlockTheme) {
            window.themeManager.setCodeBlockTheme(value);
        }
        saveSetting('codeBlockTheme', value);
    });

    document.getElementById('export-theme-btn')?.addEventListener('click', exportThemeSettings);
    document.getElementById('import-theme-input')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        await importThemeSettings(file);
        e.target.value = '';
    });

    document.getElementById('time-format')?.addEventListener('change', (e) => {
        const value = e.target.value === '12' ? '12' : '24';
        saveSetting('timeFormat', value);
    });

    document.getElementById('date-format')?.addEventListener('change', (e) => {
        const value = e.target.value || 'locale';
        saveSetting('dateFormat', value);
    });

    document.getElementById('chat-wallpaper')?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
            showToast('Lütfen bir resim dosyası seçin', 'error');
            return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
            const result = reader.result;
            if (typeof result !== 'string') return;
            if (window.themeManager?.setChatWallpaper) {
                await window.themeManager.setChatWallpaper(result);
            }
            currentSettings.chatWallpaper = result;
            saveSetting('chatWallpaper', result);
            renderAppearancePreview('wallpaper');
        };
        reader.readAsDataURL(file);
    });

    document.getElementById('chat-wallpaper-opacity')?.addEventListener('input', (e) => {
        const value = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
        const normalized = value / 100;
        const output = document.getElementById('chat-wallpaper-opacity-value');
        if (output) output.textContent = `${value}%`;
        if (window.themeManager?.setChatWallpaperOpacity) {
            window.themeManager.setChatWallpaperOpacity(normalized);
        }
        saveSetting('chatWallpaperOpacity', normalized);
    });

    document.getElementById('chat-wallpaper-blur')?.addEventListener('input', (e) => {
        const value = Math.max(0, parseInt(e.target.value, 10) || 0);
        const output = document.getElementById('chat-wallpaper-blur-value');
        if (output) output.textContent = `${value}px`;
        if (window.themeManager?.setChatWallpaperBlur) {
            window.themeManager.setChatWallpaperBlur(value);
        }
        saveSetting('chatWallpaperBlur', value);
    });

    document.getElementById('clear-wallpaper-btn')?.addEventListener('click', async () => {
        const input = document.getElementById('chat-wallpaper');
        if (input) input.value = '';
        if (window.themeManager?.setChatWallpaper) {
            await window.themeManager.setChatWallpaper('');
        }
        if (window.themeManager?.setChatWallpaperOpacity) {
            window.themeManager.setChatWallpaperOpacity(0);
        }
        if (window.themeManager?.setChatWallpaperBlur) {
            window.themeManager.setChatWallpaperBlur(0);
        }
        currentSettings.chatWallpaper = '';
        currentSettings.chatWallpaperOpacity = 0;
        currentSettings.chatWallpaperBlur = 0;
        const opacitySlider = document.getElementById('chat-wallpaper-opacity');
        if (opacitySlider) opacitySlider.value = '0';
        const opacityOutput = document.getElementById('chat-wallpaper-opacity-value');
        if (opacityOutput) opacityOutput.textContent = '0%';
        const blurSlider = document.getElementById('chat-wallpaper-blur');
        if (blurSlider) blurSlider.value = '0';
        const blurOutput = document.getElementById('chat-wallpaper-blur-value');
        if (blurOutput) blurOutput.textContent = '0px';
        saveSetting('chatWallpaper', '');
        saveSetting('chatWallpaperOpacity', 0);
        saveSetting('chatWallpaperBlur', 0);
        renderAppearancePreview('wallpaper');
    });

    // ===== NOTIFICATIONS SECTION =====
    document.getElementById('all-notifications-enabled')?.addEventListener('change', (e) => {
        saveSetting('globalMute', !e.target.checked);
    });

    document.getElementById('in-app-notifications')?.addEventListener('change', (e) => {
        saveSetting('inAppNotifications', e.target.checked);
    });

    document.getElementById('desktop-notifications')?.addEventListener('change', (e) => {
        saveSetting('notifications', e.target.checked);
    });

    document.getElementById('sound-notifications')?.addEventListener('change', (e) => {
        saveSetting('sounds', e.target.checked);
    });

    document.getElementById('notification-sound-type')?.addEventListener('change', (e) => {
        saveSetting('notificationSoundType', e.target.value || 'default');
        window.playNotificationSound?.(e.target.value);
    });

    document.getElementById('vibration-notifications')?.addEventListener('change', (e) => {
        saveSetting('vibrationNotifications', e.target.checked);
    });

    document.getElementById('message-preview')?.addEventListener('change', (e) => {
        saveSetting('messagePreview', e.target.checked);
    });

    document.getElementById('notify-dm')?.addEventListener('change', (e) => {
        saveSetting('notifyDM', e.target.checked);
    });

    document.getElementById('notify-group')?.addEventListener('change', (e) => {
        saveSetting('notifyGroup', e.target.checked);
    });

    document.getElementById('notify-mentions')?.addEventListener('change', (e) => {
        saveSetting('notifyMentions', e.target.checked);
    });

    document.getElementById('notify-system')?.addEventListener('change', (e) => {
        saveSetting('notifySystem', e.target.checked);
    });

    document.getElementById('dnd-mode')?.addEventListener('change', (e) => {
        const schedule = document.getElementById('dnd-schedule');
        if (schedule) {
            schedule.classList.toggle('hidden', !e.target.checked);
        }
        saveSetting('dndMode', e.target.checked);
    });

    document.getElementById('dnd-start')?.addEventListener('change', (e) => {
        saveSetting('dndStart', e.target.value || '22:00');
    });

    document.getElementById('dnd-end')?.addEventListener('change', (e) => {
        saveSetting('dndEnd', e.target.value || '08:00');
    });

    // Only the desktop app has a taskbar icon, a startup entry and sees running games.
    DESKTOP_SETTINGS.forEach(([id, key]) => {
        document.getElementById(id)?.addEventListener('change', (e) => saveSetting(key, e.target.checked));
    });
    document.querySelectorAll('[data-desktop-only]').forEach((element) => {
        element.classList.toggle('hidden', !window.electronAPI.setUnread);
    });

    // ===== PRIVACY SECTION =====
    
    document.getElementById('show-online-status')?.addEventListener('change', (e) => {
        saveSetting('showOnlineStatus', e.target.checked);
    });

    document.getElementById('show-last-seen')?.addEventListener('change', (e) => {
        saveSetting('showLastSeen', e.target.checked);
    });

    document.getElementById('send-read-receipts')?.addEventListener('change', (e) => {
        saveSetting('sendReadReceipts', e.target.checked);
    });

    document.getElementById('show-typing')?.addEventListener('change', (e) => {
        saveSetting('showTyping', e.target.checked);
    });

    // ===== SECURITY SECTION =====
    document.getElementById('location-sharing')?.addEventListener('change', (e) => {
        saveSetting('locationSharingEnabled', e.target.checked);
    });

    document.getElementById('media-auto-download')?.addEventListener('change', (e) => {
        saveSetting('mediaAutoDownload', e.target.checked);
    });

    document.getElementById('require-trusted-devices')?.addEventListener('change', (e) => {
        saveSetting('requireTrustedDevices', e.target.checked);
    });

    document.getElementById('ip-allowlist')?.addEventListener('change', (e) => {
        saveSetting('ipAllowlistEnabled', e.target.checked);
    });

    document.getElementById('ip-blocklist')?.addEventListener('change', (e) => {
        saveSetting('ipBlocklistEnabled', e.target.checked);
    });

    setupVoiceDevices();
    setupVoiceKeys();

    document.getElementById('voice-push-to-talk')?.addEventListener('change', (e) => {
        currentSettings.voicePushToTalk = e.target.checked;
        stageSetting('voicePushToTalk', e.target.checked, (value) => {
            notifySettingsParent({ type: 'aethro-voice-setting', key: 'voicePushToTalk', value });
        });
    });

    const voiceActivation = document.getElementById('voice-activation-threshold');
    const voiceActivationValue = document.getElementById('voice-activation-threshold-value');
    voiceActivation?.addEventListener('input', (e) => {
        const value = Number(e.target.value);
        if (voiceActivationValue) voiceActivationValue.textContent = String(value);
        saveSetting('voiceActivationThreshold', value);
    });

    const voiceBitrate = document.getElementById('voice-bitrate');
    const voiceBitrateValue = document.getElementById('voice-bitrate-value');
    voiceBitrate?.addEventListener('input', (e) => {
        const value = parseInt(e.target.value, 10) || 64000;
        if (voiceBitrateValue) voiceBitrateValue.textContent = formatBitrate(value);
        saveSetting('voiceBitrate', value);
    });

    document.getElementById('voice-echo-cancellation')?.addEventListener('change', (e) => {
        saveSetting('voiceEchoCancellation', e.target.checked);
    });

    document.getElementById('voice-noise-suppression')?.addEventListener('change', (e) => {
        currentSettings.voiceNoiseSuppression = e.target.checked;
        // Once saved it also applies to the conversation that is going on.
        stageSetting('voiceNoiseSuppression', e.target.checked, (value) => {
            notifySettingsParent({ type: 'aethro-voice-setting', key: 'voiceNoiseSuppression', value });
        });
    });

    document.getElementById('voice-noise-mode')?.addEventListener('change', (e) => {
        currentSettings.voiceNoiseMode = e.target.value;
        stageSetting('voiceNoiseMode', e.target.value, (value) => {
            notifySettingsParent({ type: 'aethro-voice-setting', key: 'voiceNoiseMode', value });
        });
    });

    document.getElementById('voice-auto-gain')?.addEventListener('change', (e) => {
        saveSetting('voiceAutoGain', e.target.checked);
    });

    document.getElementById('twofa-setup-btn')?.addEventListener('click', startTwoFactorSetup);
    document.getElementById('twofa-confirm-btn')?.addEventListener('click', confirmTwoFactorSetup);
    document.getElementById('twofa-cancel-btn')?.addEventListener('click', resetTwoFactorSetup);
    document.getElementById('twofa-copy-backup')?.addEventListener('click', copyBackupCodes);
    document.getElementById('twofa-disable-btn')?.addEventListener('click', () => openModal('twofa-disable-modal'));
    document.getElementById('confirm-twofa-disable-btn')?.addEventListener('click', disableTwoFactor);
    document.getElementById('twofa-regenerate-btn')?.addEventListener('click', () => openModal('twofa-regenerate-modal'));
    document.getElementById('confirm-twofa-regenerate-btn')?.addEventListener('click', regenerateBackupCodes);
    document.getElementById('passkey-add-btn')?.addEventListener('click', registerPasskey);
    document.getElementById('passkey-list')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-passkey-delete]');
        if (!btn) return;
        const credentialId = btn.dataset.credentialId;
        if (credentialId) {
            deletePasskey(credentialId);
        }
    });
    document.getElementById('admin-reauth-btn')?.addEventListener('click', () => openModal('admin-reauth-modal'));
    document.getElementById('confirm-admin-reauth-btn')?.addEventListener('click', submitAdminReauth);

    document.getElementById('ip-rule-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        addIpRule();
    });

    document.getElementById('ip-rule-list')?.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-ip-rule-delete]');
        if (!btn) return;
        const ruleId = btn.dataset.ruleId;
        if (ruleId) {
            deleteIpRule(ruleId);
        }
    });

    // ===== ACCOUNT SECTION =====
    document.getElementById('session-timeout')?.addEventListener('change', (e) => {
        const value = parseInt(e.target.value, 10);
        if (Number.isFinite(value)) {
            saveSetting('sessionTimeoutMinutes', value);
        }
    });

    document.getElementById('revoke-others-btn')?.addEventListener('click', revokeOtherSessions);
    document.getElementById('login-history-toggle')?.addEventListener('click', () => {
        loginHistoryExpanded = !loginHistoryExpanded;
        renderLoginHistory();
    });
    document.getElementById('login-history-clear')?.addEventListener('click', clearLoginHistory);

    document.getElementById('sessions-list')?.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('[data-session-action]');
        if (!actionBtn) return;
        const action = actionBtn.dataset.sessionAction;
        const sessionId = actionBtn.dataset.sessionId;
        if (!sessionId) return;

        if (action === 'revoke') {
            revokeSession(sessionId, actionBtn.dataset.isCurrent === 'true');
        } else if (action === 'rename') {
            renameSession(sessionId);
        } else if (action === 'trust') {
            const isTrusted = actionBtn.dataset.isTrusted === 'true';
            toggleTrustSession(sessionId, !isTrusted);
        } else if (action === 'approve') {
            approveSession(sessionId);
        } else if (action === 'deny') {
            denySession(sessionId);
        }
    });

    document.getElementById('deactivate-account-btn')?.addEventListener('click', () => openModal('deactivate-modal'));
    document.getElementById('delete-account-btn')?.addEventListener('click', () => openModal('delete-modal'));
    document.getElementById('confirm-deactivate-btn')?.addEventListener('click', deactivateAccount);
    document.getElementById('confirm-delete-btn')?.addEventListener('click', deleteAccount);

    document.querySelectorAll('[data-modal-close]')?.forEach(el => {
        el.addEventListener('click', () => closeModal(el.dataset.modalClose));
    });

    // ===== PREMIUM BILLING TOGGLE =====
    
    document.getElementById('billing-toggle')?.addEventListener('change', (e) => {
        const isAnnual = e.target.checked;
        document.body.classList.toggle('monthly-billing', !isAnnual);
        
        // Update active state on labels
        document.querySelectorAll('.billing-option').forEach(opt => {
            const isMonthly = opt.dataset.billing === 'monthly';
            opt.classList.toggle('active', isAnnual ? !isMonthly : isMonthly);
        });
    });

    document.getElementById('premium-redeem-btn')?.addEventListener('click', redeemPremiumCode);
    document.getElementById('premium-refresh-btn')?.addEventListener('click', async () => {
        await loadPremiumPlans();
        await loadPremiumSubscription();
    });
    document.querySelectorAll('[data-premium-subscribe]').forEach((button) => {
        button.addEventListener('click', async () => {
            const planId = button.dataset.planId || button.closest('.plan-card')?.dataset.planId || button.dataset.premiumSubscribe;
            await subscribeToPremium(planId);
        });
    });

    // ===== LOGOUT =====
    
    document.getElementById('logout-btn')?.addEventListener('click', logout);
}

// The open menu lives on <body>, so no card can clip it.
let openThemedMenu = null;

function closeThemedMenu() {
    if (!openThemedMenu) return;
    openThemedMenu.menu.remove();
    openThemedMenu.button.setAttribute('aria-expanded', 'false');
    openThemedMenu = null;
}

document.addEventListener('click', closeThemedMenu);
window.addEventListener('resize', closeThemedMenu);
window.addEventListener('blur', closeThemedMenu);
document.addEventListener('scroll', (event) => {
    if (openThemedMenu && !openThemedMenu.menu.contains(event.target)) placeThemedMenu();
}, true);

// Follows its button while the page scrolls; closes once the button is gone.
function placeThemedMenu() {
    const { menu, button } = openThemedMenu;
    const box = button.getBoundingClientRect();
    if (box.bottom < 0 || box.top > window.innerHeight) {
        closeThemedMenu();
        return;
    }
    menu.style.minWidth = `${Math.max(180, box.width)}px`;
    menu.style.maxHeight = '';
    const below = window.innerHeight - box.bottom - 14;
    const above = box.top - 14;
    const openUp = menu.offsetHeight > below && above > below;
    menu.style.maxHeight = `${Math.max(120, openUp ? above : below)}px`;
    menu.style.left = `${Math.max(8, box.right - menu.offsetWidth)}px`;
    menu.style.top = `${openUp ? box.top - menu.offsetHeight - 6 : box.bottom + 6}px`;
}

function openThemedSelect(select, button) {
    const menu = document.createElement('div');
    menu.className = 'themed-select-menu';
    menu.setAttribute('role', 'listbox');
    Array.from(select.options).forEach((option) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'themed-select-option';
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(option.selected));
        item.textContent = option.textContent;
        item.classList.toggle('active', option.selected);
        item.addEventListener('click', () => {
            closeThemedMenu();
            button.focus();
            if (select.value === option.value) return;
            select.value = option.value;
            select.dispatchEvent(new Event('change', { bubbles: true }));
        });
        menu.appendChild(item);
    });
    menu.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' || event.key === 'Tab') {
            event.preventDefault();
            event.stopPropagation();
            closeThemedMenu();
            button.focus();
            return;
        }
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const items = Array.from(menu.children);
        items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
    });

    document.body.appendChild(menu);
    button.setAttribute('aria-expanded', 'true');
    openThemedMenu = { menu, button };
    placeThemedMenu();
    (menu.querySelector('.active') || menu.firstElementChild)?.focus({ preventScroll: true });
}

function mountThemedSelect(select) {
    if (!(select instanceof HTMLSelectElement) || select.dataset.themed === '1') return;
    select.dataset.themed = '1';
    select.classList.add('themed-select-native');
    const name = select.labels?.[0]?.textContent.trim() || '';
    const wrap = document.createElement('div');
    wrap.className = 'themed-select';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'themed-select-button';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    select.refreshThemedButton = () => {
        const value = select.options[select.selectedIndex]?.textContent || '';
        button.textContent = value;
        if (name) button.setAttribute('aria-label', `${name}: ${value}`);
    };
    button.addEventListener('click', (event) => {
        event.stopPropagation();
        const wasOpen = openThemedMenu?.button === button;
        closeThemedMenu();
        if (!wasOpen) openThemedSelect(select, button);
    });
    select.addEventListener('change', select.refreshThemedButton);
    select.after(wrap);
    wrap.append(button);
    select.refreshThemedButton();
}

function updateRangeFill(range) {
    const min = Number(range.min) || 0;
    const max = Number(range.max) || 100;
    range.style.setProperty('--range-fill', `${((Number(range.value) - min) / (max - min)) * 100}%`);
}

function formatBitrate(value) {
    return `${Math.round(value / 1000)} kbps`;
}

// Navigate to section
function navigateToSection(sectionId, appearanceTab) {
    currentSection = sectionId;
    const nextAppearanceTab = appearanceTab || (sectionId === 'appearance' ? activeAppearanceTab : '');

    document.querySelectorAll('.settings-nav-item').forEach(item => {
        if (item.dataset.appearanceTab) {
            item.classList.toggle('active', sectionId === 'appearance' && item.dataset.appearanceTab === nextAppearanceTab);
            return;
        }
        item.classList.toggle('active', item.dataset.section === sectionId && sectionId !== 'appearance');
    });
    document.getElementById('appearance-nav-submenu')?.classList.toggle('is-open', sectionId === 'appearance');

    // Hide all sections, show target
    document.querySelectorAll('.settings-section').forEach(section => {
        const isTarget = section.id === `${sectionId}-section`;
        section.classList.toggle('hidden', !isTarget);
        section.classList.toggle('active', isTarget);
    });

    // Load section-specific data
    if (sectionId === 'blocked') {
        loadBlockedUsers();
    }
    if (sectionId === 'account') {
        loadSessions();
    }
    if (sectionId === 'security') {
        loadTwoFactorStatus();
        loadIpRules();
        loadPasskeys();
        loadAdminStatus();
    }
    if (sectionId === 'premium') {
        loadPremiumPlans();
        loadPremiumSubscription();
    }
    if (sectionId === 'appearance') {
        activateAppearanceTab(nextAppearanceTab, { updatePreview: false });
        renderAppearancePreview(activeAppearancePreviewMode);
    }
}

// Handle avatar upload
async function handleAvatarUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Validate
    if (!file.type.startsWith('image/')) {
        showToast('Lütfen bir resim dosyası seçin', 'error');
        return;
    }

    if (file.size > 5 * 1024 * 1024) {
        showToast('Dosya 5MB\'dan küçük olmalı', 'error');
        return;
    }

    try {
        showToast('Yükleniyor...');

        const formData = new FormData();
        formData.append('avatar', file);

        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/avatar`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });

        const data = await response.json();
        console.log('Avatar upload response:', data);

        if (data.success) {
            // Backend returns avatarUrl in data.data.avatarUrl or data.avatarUrl
            const avatarPath = data.data?.avatarUrl || data.avatarUrl;
            // Build full URL
            const fullAvatarUrl = avatarPath ? resolveAvatarUrl(avatarPath) : null;
            
            if (fullAvatarUrl) {
                currentUser.avatarUrl = avatarPath;
                currentUser.avatar_url = avatarPath;
                currentUser.profilePicture = fullAvatarUrl;
                await window.electronAPI.store.set('user', currentUser);
                
                const avatar = document.getElementById('profile-avatar');
                if (avatar) avatar.src = fullAvatarUrl;
                renderProfileShowcase();
                
                showToast('Profil fotoğrafı güncellendi', 'success');
            } else {
                showToast('Avatar URL alınamadı', 'error');
            }
        } else {
            showToast(data.message || 'Yükleme başarısız', 'error');
        }
    } catch (error) {
        console.error('Avatar upload error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

function resetEmailChangeState() {
    emailChangeState = {
        requestId: null,
        twoFactorEnabled: false,
        busy: false,
        step: 'consent'
    };
}

function setEmailChangeError(message = '', type = 'error') {
    const errorEl = document.getElementById('email-change-error');
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.classList.toggle('hidden', !message);
    errorEl.classList.toggle('is-info', type === 'info');
}

function showEmailChangeStep(step) {
    emailChangeState.step = step;
    setEmailChangeError('');
    document.querySelectorAll('[data-email-change-step]').forEach((section) => {
        section.classList.toggle('hidden', section.dataset.emailChangeStep !== step);
    });

    const stage = step === 'consent' ? 0 : (step === 'current-code' || step === 'recovery') ? 1 : 2;
    document.querySelectorAll('[data-email-change-progress]').forEach((item, index) => {
        item.classList.toggle('is-active', index === stage);
        item.classList.toggle('is-complete', index < stage);
    });

    const focusByStep = {
        'current-code': 'email-change-current-code',
        recovery: 'email-change-password',
        'new-email': 'email-change-new-email',
        'new-code': 'email-change-new-code'
    };
    const focusTarget = document.getElementById(focusByStep[step]);
    if (focusTarget) setTimeout(() => focusTarget.focus(), 0);
}

function setEmailChangeBusy(buttonId, busy, busyLabel = 'İşleniyor...') {
    emailChangeState.busy = busy;
    const button = document.getElementById(buttonId);
    if (!button) return;
    if (busy) {
        button.dataset.originalLabel = button.textContent;
        button.textContent = busyLabel;
    } else if (button.dataset.originalLabel) {
        button.textContent = button.dataset.originalLabel;
        delete button.dataset.originalLabel;
    }
    button.disabled = busy;
}

function openEmailChangeModal() {
    resetEmailChangeState();

    ['email-change-current-code', 'email-change-password', 'email-change-two-factor', 'email-change-new-email', 'email-change-new-code'].forEach((id) => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });

    const modal = document.getElementById('email-change-modal');
    if (!modal) return;
    modal.classList.remove('hidden');
    showEmailChangeStep('consent');
    document.getElementById('email-change-accept')?.focus();
}

function closeEmailChangeModal() {
    if (emailChangeState.busy) return;
    document.getElementById('email-change-modal')?.classList.add('hidden');
    resetEmailChangeState();
    setEmailChangeError('');
}

async function postEmailChange(path, body) {
    return fetchJsonWithAuth(`${API_URL}/users/me/email-change/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
}

async function startEmailChangeFlow() {
    setEmailChangeError('');
    setEmailChangeBusy('email-change-accept', true, 'Kod gönderiliyor...');
    try {
        const data = await postEmailChange('start', { accepted: true });
        if (!data?.success) {
            setEmailChangeError(data?.message || 'E-posta değişikliği başlatılamadı');
            return;
        }
        emailChangeState.requestId = data.data?.requestId;
        emailChangeState.twoFactorEnabled = !!data.data?.twoFactorEnabled;
        const currentAddress = document.getElementById('email-change-current-address');
        if (currentAddress) currentAddress.textContent = data.data?.maskedEmail || 'mevcut e-posta adresinize';
        document.getElementById('email-change-two-factor-group')?.classList.toggle('hidden', !emailChangeState.twoFactorEnabled);
        showEmailChangeStep('current-code');
        if (!data.data?.currentEmailDelivered) {
            setEmailChangeError(data.message || 'Kod gönderilemedi. E-posta adresime erişimim yok seçeneğiyle devam edebilirsiniz.', 'info');
        }
    } catch (error) {
        console.error('Start email change error:', error);
        setEmailChangeError('Sunucuya ulaşılamadı. Lütfen tekrar deneyin.');
    } finally {
        setEmailChangeBusy('email-change-accept', false);
    }
}

async function verifyCurrentEmailChangeCode() {
    const code = document.getElementById('email-change-current-code')?.value.trim();
    if (!/^\d{6}$/.test(code || '')) {
        setEmailChangeError('6 haneli doğrulama kodunu girin.');
        return;
    }
    setEmailChangeError('');
    setEmailChangeBusy('email-change-verify-current', true, 'Doğrulanıyor...');
    try {
        const data = await postEmailChange('verify-current', { requestId: emailChangeState.requestId, code });
        if (!data?.success) {
            setEmailChangeError(data?.message || 'Kod doğrulanamadı');
            return;
        }
        showEmailChangeStep('new-email');
    } catch (error) {
        console.error('Verify current email error:', error);
        setEmailChangeError('Sunucuya ulaşılamadı. Lütfen tekrar deneyin.');
    } finally {
        setEmailChangeBusy('email-change-verify-current', false);
    }
}

async function recoverEmailChangeAccess() {
    const password = document.getElementById('email-change-password')?.value || '';
    const twoFactorCode = document.getElementById('email-change-two-factor')?.value.trim() || '';
    if (!password) {
        setEmailChangeError('Hesap şifrenizi girin.');
        return;
    }
    if (emailChangeState.twoFactorEnabled && !twoFactorCode) {
        setEmailChangeError('İki aşamalı doğrulama veya yedek kodunuzu girin.');
        return;
    }
    setEmailChangeError('');
    setEmailChangeBusy('email-change-recover', true, 'Doğrulanıyor...');
    try {
        const data = await postEmailChange('recover', {
            requestId: emailChangeState.requestId,
            password,
            twoFactorCode: emailChangeState.twoFactorEnabled ? twoFactorCode : undefined
        });
        if (!data?.success) {
            setEmailChangeError(data?.message || 'Hesap sahipliği doğrulanamadı');
            return;
        }
        showEmailChangeStep('new-email');
    } catch (error) {
        console.error('Email recovery verification error:', error);
        setEmailChangeError('Sunucuya ulaşılamadı. Lütfen tekrar deneyin.');
    } finally {
        setEmailChangeBusy('email-change-recover', false);
    }
}

async function sendNewEmailChangeCode() {
    const input = document.getElementById('email-change-new-email');
    const newEmail = input?.value.trim().toLowerCase() || '';
    if (!input?.checkValidity() || !newEmail) {
        setEmailChangeError('Geçerli bir yeni e-posta adresi girin.');
        return;
    }
    if (newEmail === String(currentUser?.email || '').trim().toLowerCase()) {
        setEmailChangeError('Yeni e-posta adresi mevcut adresinizden farklı olmalıdır.');
        return;
    }
    setEmailChangeError('');
    setEmailChangeBusy('email-change-send-new', true, 'Kod gönderiliyor...');
    try {
        const data = await postEmailChange('send-new', { requestId: emailChangeState.requestId, newEmail });
        if (!data?.success) {
            setEmailChangeError(data?.message || 'Yeni e-posta adresine kod gönderilemedi');
            return;
        }
        const newAddress = document.getElementById('email-change-new-address');
        if (newAddress) newAddress.textContent = data.data?.maskedEmail || newEmail;
        showEmailChangeStep('new-code');
    } catch (error) {
        console.error('Send new email code error:', error);
        setEmailChangeError('Sunucuya ulaşılamadı. Lütfen tekrar deneyin.');
    } finally {
        setEmailChangeBusy('email-change-send-new', false);
    }
}

async function confirmNewEmailChangeCode() {
    const code = document.getElementById('email-change-new-code')?.value.trim();
    if (!/^\d{6}$/.test(code || '')) {
        setEmailChangeError('6 haneli doğrulama kodunu girin.');
        return;
    }
    setEmailChangeError('');
    setEmailChangeBusy('email-change-confirm-new', true, 'Değiştiriliyor...');
    try {
        const data = await postEmailChange('confirm-new', { requestId: emailChangeState.requestId, code });
        if (!data?.success) {
            setEmailChangeError(data?.message || 'E-posta adresi değiştirilemedi');
            return;
        }

        const { email, emailChangedAt, emailChangeLocked, emailChangeAvailableAt } = data.data || {};
        currentUser = { ...currentUser, email, emailChangedAt, emailChangeLocked, emailChangeAvailableAt };
        await window.electronAPI.store.set('user', currentUser);

        emailChangeState.busy = false;
        document.getElementById('email-change-modal')?.classList.add('hidden');
        resetEmailChangeState();
        renderEmailField();
        showToast(data.message || 'E-posta adresiniz değiştirildi', 'success');
    } catch (error) {
        console.error('Confirm new email error:', error);
        setEmailChangeError('Sunucuya ulaşılamadı. Lütfen tekrar deneyin.');
    } finally {
        setEmailChangeBusy('email-change-confirm-new', false);
    }
}

function handleEmailChangeKeydown(event) {
    if (emailChangeState.busy) {
        event.preventDefault();
        return;
    }
    if (event.key === 'Escape') {
        closeEmailChangeModal();
        return;
    }
    if (event.key !== 'Enter') return;
    event.preventDefault();
    const actions = {
        consent: startEmailChangeFlow,
        'current-code': verifyCurrentEmailChangeCode,
        recovery: recoverEmailChangeAccess,
        'new-email': sendNewEmailChangeCode,
        'new-code': confirmNewEmailChangeCode
    };
    actions[emailChangeState.step]?.();
}

async function saveProfileDetails(payload) {
    try {
        const data = await fetchJsonWithAuth(`${API_URL}/users/me`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        if (!data?.success) {
            showToast(data?.message || 'Güncelleme başarısız', 'error');
            return { success: false, data };
        }
        currentUser = normalizeCurrentUserMediaFields({ ...currentUser, ...(data.data || {}) });
        await window.electronAPI.store.set('user', currentUser);
        populateProfileForm();
        return { success: true, data };
    } catch (error) {
        console.error('Profile update error:', error);
        showToast('Bir hata oluştu', 'error');
        return { success: false, error };
    }
}

// Returns false when a field is invalid or the server refuses.
async function saveProfileForm() {
    const displayName = document.getElementById('profile-displayname')?.value.trim();
    const bio = document.getElementById('profile-bio')?.value.trim();
    const profileDesign = getProfileDesignKey();
    const invalidProfileLinkInput = Array.from(document.querySelectorAll('[data-profile-link-url]'))
        .find((input) => input instanceof HTMLInputElement && input.value.trim() && !input.checkValidity());
    if (invalidProfileLinkInput instanceof HTMLInputElement) {
        showToast('Bağlantı adresi https:// ile başlayan geçerli bir adres olmalı', 'error');
        invalidProfileLinkInput.focus();
        return false;
    }
    const profileLinks = getValidProfileLinkEntries().map((entry) => {
        const meta = getProfileLinkMeta(entry.platform, entry.url);
        return {
            id: entry.id,
            platform: meta.platform,
            label: meta.label,
            url: entry.url
        };
    });

    if (!displayName) {
        showToast('Görünen ad gerekli', 'error');
        return false;
    }
    const payload = { displayName, bio, profileDesign, profileLinks };
    return (await saveProfileDetails(payload)).success;
}

function validatePasswordStrength(password) {
    const value = String(password || '');
    if (value.length < 8) {
        return { valid: false, message: 'Şifre en az 8 karakter olmalı' };
    }

    const hasLower = /[a-z]/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    const hasDigit = /[0-9]/.test(value);
    const hasSymbol = /[^A-Za-z0-9]/.test(value);
    const categories = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;

    if (categories < 3) {
        return {
            valid: false,
            message: 'Şifre en az üç farklı karakter türü içermeli (büyük, küçük, rakam, sembol)'
        };
    }

    return { valid: true };
}

// Handle password change
async function handlePasswordChange(e) {
    e.preventDefault();

    const currentPassword = document.getElementById('current-password')?.value;
    const newPassword = document.getElementById('new-password')?.value;
    const confirmPassword = document.getElementById('confirm-new-password')?.value;

    if (!currentPassword || !newPassword || !confirmPassword) {
        showToast('Tüm alanları doldurun', 'error');
        return;
    }

    if (newPassword !== confirmPassword) {
        showToast('Yeni şifreler eşleşmiyor', 'error');
        return;
    }

    const strength = validatePasswordStrength(newPassword);
    if (!strength.valid) {
        showToast(strength.message, 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/password`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ currentPassword, newPassword })
        });

        const data = await response.json();

        if (data.success) {
            // Clear form
            document.getElementById('current-password').value = '';
            document.getElementById('new-password').value = '';
            document.getElementById('confirm-new-password').value = '';
            showToast(data.message || 'Şifre değiştirildi. Tüm oturumlar kapatıldı.');
            setTimeout(() => {
                logout();
            }, 800);
        } else {
            showToast(data.message || 'Şifre değiştirilemedi', 'error');
        }
    } catch (error) {
        console.error('Password change error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Set theme
const settingsEmbedded = new URLSearchParams(window.location.search).has('embed');

function notifySettingsParent(message) {
    if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, '*');
    }
}

function waitForEmbeddedSession() {
    return new Promise((resolve) => {
        let settled = false;
        const finish = async (data) => {
            if (settled) return;
            settled = true;
            window.removeEventListener('message', onMessage);
            clearTimeout(timer);
            if (data?.user) {
                await window.electronAPI?.store?.set('user', data.user);
                if (data.token) await window.electronAPI?.store?.set('token', data.token);
            }
            resolve(data?.user || null);
        };
        const onMessage = (event) => {
            if (event.data?.type === 'aethro-session') finish(event.data);
        };
        const timer = setTimeout(() => finish(null), 2000);
        window.addEventListener('message', onMessage);
        notifySettingsParent({ type: 'aethro-session-request' });
    });
}

function setTheme(theme) {
    currentSettings.theme = theme;

    if (window.themeManager?.setTheme) {
        window.themeManager.setTheme(theme);
    } else {
        // Update CSS link
        const themeLink = document.getElementById('theme-style');
        if (themeLink) {
            themeLink.href = `../css/themes/${theme}.css?v=20261017.1`;
        }
    }

    // Update active state
    document.querySelectorAll('.theme-option').forEach(opt => {
        opt.classList.toggle('active', opt.dataset.theme === theme);
    });

    saveSetting('theme', theme);
    notifySettingsParent({ type: 'aethro-theme', theme });
}

const LOCAL_SETTING_KEYS = new Set([
    'timeFormat',
    'dateFormat',
    'notifications',
    'sounds',
    'messagePreview',
    'globalMute',
    'inAppNotifications',
    'notifyDM',
    'notifyGroup',
    'notifyMentions',
    'notifySystem',
    'notificationSoundType',
    'vibrationNotifications',
    'dndMode',
    'dndStart',
    'dndEnd'
]);

// [element id, setting]; main-desktop.js acts on them as soon as they are saved.
const DESKTOP_SETTINGS = [
    ['taskbar-badge', 'taskbarBadge'],
    ['taskbar-flash', 'taskbarFlash'],
    ['start-with-computer', 'startWithComputer'],
    ['start-in-tray', 'startInTray'],
    ['show-game-activity', 'showGameActivity']
];

const BACKEND_SETTING_KEYS = Object.freeze({
    notifications: 'notificationsEnabled',
    sounds: 'notificationSound',
    showOnlineStatus: 'showOnlineStatus',
    showLastSeen: 'showLastSeen',
    sendReadReceipts: 'showReadReceipts',
    showTyping: 'showTyping',
    sessionTimeoutMinutes: 'sessionTimeoutMinutes',
    locationSharingEnabled: 'locationSharingEnabled',
    mediaAutoDownload: 'mediaAutoDownload',
    requireTrustedDevices: 'requireTrustedDevices',
    ipAllowlistEnabled: 'ipAllowlistEnabled',
    ipBlocklistEnabled: 'ipBlocklistEnabled',
    voicePushToTalk: 'voicePushToTalk',
    voiceActivationThreshold: 'voiceActivationThreshold',
    voiceBitrate: 'voiceBitrate',
    voiceEchoCancellation: 'voiceEchoCancellation',
    voiceNoiseSuppression: 'voiceNoiseSuppression',
    voiceAutoGain: 'voiceAutoGain'
});

// The save bar writes staged settings to the store and the server.
async function saveSetting(key, value) {
    currentSettings[key] = value;
    stageSetting(key, value);
}

// Load blocked users
async function loadBlockedUsers() {
    const list = document.getElementById('blocked-list');
    if (!list) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/blocked`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        const data = await response.json();
        console.log('Blocked users response:', data);

        // Backend returns data.data as array directly
        const blockedUsers = data.data || [];
        
        if (data.success && blockedUsers.length > 0) {
            list.innerHTML = blockedUsers.map(user => `
                <div class="blocked-user-item" data-user-id="${user.id}">
                    <div class="avatar avatar-sm">
                        <img src="${escapeHtml(resolveAvatarUrl(user.avatarUrl || user.avatar_url || '') || getDefaultAvatar())}" alt="${escapeHtml(user.displayName || user.username)}">
                    </div>
                    <div class="blocked-user-info">
                        <span class="blocked-user-name">${escapeHtml(user.displayName || user.username)}</span>
                        <span class="blocked-user-username">@${escapeHtml(user.username)}</span>
                    </div>
                    <button class="btn btn-secondary btn-sm unblock-btn" data-user-id="${user.id}">
                        Engeli Kaldır
                    </button>
                </div>
            `).join('');

            list.querySelectorAll('.blocked-user-item img').forEach((avatar) => {
                avatar.addEventListener('error', () => {
                    avatar.src = getDefaultAvatar();
                }, { once: true });
            });

            // Add unblock listeners
            list.querySelectorAll('.unblock-btn').forEach(btn => {
                btn.addEventListener('click', () => unblockUser(btn.dataset.userId));
            });
        } else {
            // Show empty state
            list.innerHTML = `
                <div class="empty-state">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"/>
                        <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                    </svg>
                    <p>Engellenen kullanıcı yok</p>
                </div>
            `;
        }
    } catch (error) {
        console.error('Error loading blocked users:', error);
    }
}

// Unblock user
async function unblockUser(userId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/${userId}/block`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        const data = await response.json();

        if (data.success) {
            document.querySelector(`.blocked-user-item[data-user-id="${userId}"]`)?.remove();
            showToast('Engel kaldırıldı');
            
            // Check if list is now empty
            const list = document.getElementById('blocked-list');
            if (list && list.querySelectorAll('.blocked-user-item').length === 0) {
                list.innerHTML = `
                    <div class="empty-state">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"/>
                            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                        </svg>
                        <p>Engellenen kullanıcı yok</p>
                    </div>
                `;
            }
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Error unblocking user:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Update premium display
function updatePremiumDisplay() {
    const currentPlan = document.getElementById('current-plan');
    if (currentPlan) {
        const tier = normalizePremiumPlanKey(currentPremiumStatus.plan?.slug || currentUser?.premiumTier || 'free') || 'free';
        const badge = currentPlan.querySelector('.plan-badge');
        const planName = document.getElementById('current-plan-name');
        const planMeta = document.getElementById('current-plan-meta');
        if (badge) {
            badge.className = `plan-badge ${tier}`;
            badge.textContent = tier === 'free'
                ? 'Ucretsiz'
                : (currentPremiumStatus.plan?.name || tier.charAt(0).toUpperCase() + tier.slice(1));
        }
        if (planName) {
            planName.textContent = currentPremiumStatus.plan?.name || 'Free';
        }
        if (planMeta) {
            if (currentPremiumStatus.isPremium && currentPremiumStatus.subscription?.expiresAt) {
                planMeta.textContent = `Bitis: ${formatDateTime(currentPremiumStatus.subscription.expiresAt)}`;
            } else {
                planMeta.textContent = 'Aktif premium bulunmuyor';
            }
        }
    }
}

// Logout
async function logout() {
    try {
        // Clear stored data
        await window.electronAPI.store.delete('preferredStatus');
        await window.electronAPI.store.delete('token');
        await window.electronAPI.store.delete('refreshToken');
        await window.electronAPI.store.delete('user');

        // Navigate to login
        window.electronAPI.navigate('login');
    } catch (error) {
        console.error('Logout error:', error);
    }
}

// Show toast notification
function showToast(message, type = 'success') {
    // Remove existing toast if any
    const existingToast = document.getElementById('toast');
    if (existingToast) existingToast.remove();

    const toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = `toast ${type}`;

    const title = type === 'success' ? 'Başarılı!' : type === 'error' ? 'Hata!' : 'Bilgi';
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';

    toast.innerHTML = `
        <div class="toast-icon">
            <span>${icon}</span>
        </div>
        <div class="toast-content">
            <div class="toast-title">${title}</div>
            <div class="toast-message">${message}</div>
        </div>
        <button class="toast-close" onclick="this.parentElement.remove()">
            <span>✕</span>
        </button>
        <div class="toast-progress"></div>
    `;

    document.body.appendChild(toast);
    
    const progress = toast.querySelector('.toast-progress');
    if (progress) progress.style.animationDuration = '4s';

    // Trigger animation
    setTimeout(() => toast.classList.add('show'), 10);

    // Remove after 4 seconds
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 400);
    }, 4000);
}

function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    const inputs = modal.querySelectorAll('input');
    if (inputs.length) {
        inputs.forEach(input => { input.value = ''; });
        inputs[0].focus();
    }
    modal.classList.remove('hidden');
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    modal.classList.add('hidden');
}

// ==================== SECURITY (2FA) ====================
async function loadTwoFactorStatus() {
    const statusEl = document.getElementById('twofa-status');
    if (statusEl) statusEl.textContent = 'Durum: Yükleniyor...';

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/2fa/status`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            if (statusEl) statusEl.textContent = 'Durum: Bilinmiyor';
            return;
        }

        const enabled = !!data.data?.enabled;
        const remaining = data.data?.backupCodesRemaining ?? 0;

        if (statusEl) {
            statusEl.textContent = enabled
                ? `Durum: Açık (Yedek kod: ${remaining})`
                : 'Durum: Kapalı';
        }

        const setupBtn = document.getElementById('twofa-setup-btn');
        const disableBtn = document.getElementById('twofa-disable-btn');
        const regenBtn = document.getElementById('twofa-regenerate-btn');
        if (setupBtn) setupBtn.classList.toggle('hidden', enabled);
        if (disableBtn) disableBtn.classList.toggle('hidden', !enabled);
        if (regenBtn) regenBtn.classList.toggle('hidden', !enabled);

        if (enabled) {
            const setupPanel = document.getElementById('twofa-setup-panel');
            if (setupPanel) setupPanel.classList.add('hidden');
        }
    } catch (error) {
        console.error('Load 2FA status error:', error);
        if (statusEl) statusEl.textContent = 'Durum: Bilinmiyor';
    }
}

function resetTwoFactorSetup() {
    const panel = document.getElementById('twofa-setup-panel');
    const backupPanel = document.getElementById('twofa-backup-panel');
    const qrImage = document.getElementById('twofa-qr-image');
    const secretInput = document.getElementById('twofa-secret');
    const codeInput = document.getElementById('twofa-code');
    const backupList = document.getElementById('twofa-backup-codes');

    if (panel) panel.classList.add('hidden');
    if (backupPanel) backupPanel.classList.add('hidden');
    if (qrImage) qrImage.src = '';
    if (secretInput) secretInput.value = '';
    if (codeInput) codeInput.value = '';
    if (backupList) backupList.innerHTML = '';
    twoFactorBackupCodes = [];
}

async function startTwoFactorSetup() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/2fa/setup`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            showToast(data.message || '2FA kurulumu başlatılamadı', 'error');
            return;
        }

        const qrImage = document.getElementById('twofa-qr-image');
        const secretInput = document.getElementById('twofa-secret');
        const panel = document.getElementById('twofa-setup-panel');
        const backupPanel = document.getElementById('twofa-backup-panel');

        if (qrImage) qrImage.src = data.data.qrDataUrl || '';
        if (secretInput) secretInput.value = data.data.secret || '';
        if (panel) panel.classList.remove('hidden');
        if (backupPanel) backupPanel.classList.add('hidden');
    } catch (error) {
        console.error('Start 2FA setup error:', error);
        showToast('2FA kurulumu başlatılamadı', 'error');
    }
}

async function confirmTwoFactorSetup() {
    const codeInput = document.getElementById('twofa-code');
    const code = codeInput?.value.trim();
    if (!code) {
        showToast('Doğrulama kodu gerekli', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/2fa/enable`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ code })
        });
        const data = await response.json();
        if (!data.success) {
            showToast(data.message || '2FA etkinleştirilemedi', 'error');
            return;
        }

        const panel = document.getElementById('twofa-setup-panel');
        if (panel) panel.classList.add('hidden');
        if (codeInput) codeInput.value = '';

        showBackupCodes(data.data?.backupCodes || []);
        await loadTwoFactorStatus();
        showToast('2FA etkinleştirildi', 'success');
    } catch (error) {
        console.error('Confirm 2FA error:', error);
        showToast('2FA etkinleştirilemedi', 'error');
    }
}

function showBackupCodes(codes) {
    const backupPanel = document.getElementById('twofa-backup-panel');
    const backupList = document.getElementById('twofa-backup-codes');
    twoFactorBackupCodes = Array.isArray(codes) ? codes : [];

    if (backupList) {
        backupList.innerHTML = twoFactorBackupCodes.map(code => `
            <div class="backup-code">${escapeHtml(code)}</div>
        `).join('');
    }
    if (backupPanel) backupPanel.classList.remove('hidden');
}

async function copyBackupCodes() {
    if (!twoFactorBackupCodes.length) {
        showToast('Yedek kod bulunamadı', 'error');
        return;
    }
    try {
        await window.copyText(twoFactorBackupCodes.join('\n'));
        showToast('Yedek kodlar kopyalandı', 'success');
    } catch (error) {
        console.error('Copy backup codes error:', error);
        showToast('Kopyalama başarısız', 'error');
    }
}

async function disableTwoFactor() {
    const password = document.getElementById('twofa-disable-password')?.value;
    const code = document.getElementById('twofa-disable-code')?.value;

    if (!password || !code) {
        showToast('Şifre ve doğrulama kodu gerekli', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/2fa/disable`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ password, code })
        });
        const data = await response.json();
        if (data.success) {
            closeModal('twofa-disable-modal');
            resetTwoFactorSetup();
            await loadTwoFactorStatus();
            showToast('2FA kapatıldı', 'success');
        } else {
            showToast(data.message || '2FA kapatılamadı', 'error');
        }
    } catch (error) {
        console.error('Disable 2FA error:', error);
        showToast('2FA kapatılamadı', 'error');
    }
}

async function regenerateBackupCodes() {
    const password = document.getElementById('twofa-regenerate-password')?.value;
    const code = document.getElementById('twofa-regenerate-code')?.value;

    if (!password || !code) {
        showToast('Şifre ve doğrulama kodu gerekli', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/2fa/backup-codes`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ password, code })
        });
        const data = await response.json();
        if (data.success) {
            closeModal('twofa-regenerate-modal');
            showBackupCodes(data.data?.backupCodes || []);
            await loadTwoFactorStatus();
            showToast('Yedek kodlar yenilendi', 'success');
        } else {
            showToast(data.message || 'Yedek kodlar yenilenemedi', 'error');
        }
    } catch (error) {
        console.error('Regenerate backup codes error:', error);
        showToast('Yedek kodlar yenilenemedi', 'error');
    }
}

// ==================== SECURITY (PASSKEYS) ====================
function supportsPasskeys() {
    return !!window.PublicKeyCredential && typeof navigator.credentials?.create === 'function';
}

function bufferToBase64url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    bytes.forEach((b) => {
        binary += String.fromCharCode(b);
    });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64urlToBuffer(base64url) {
    const base64 = String(base64url || '').replace(/-/g, '+').replace(/_/g, '/');
    const padding = base64.length % 4 ? '='.repeat(4 - (base64.length % 4)) : '';
    const binary = atob(base64 + padding);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
}

function decodeCreationOptions(options) {
    return {
        ...options,
        challenge: base64urlToBuffer(options.challenge),
        user: {
            ...options.user,
            id: base64urlToBuffer(options.user.id)
        },
        excludeCredentials: (options.excludeCredentials || []).map((cred) => ({
            ...cred,
            id: base64urlToBuffer(cred.id)
        }))
    };
}

function decodeRequestOptions(options) {
    return {
        ...options,
        challenge: base64urlToBuffer(options.challenge),
        allowCredentials: (options.allowCredentials || []).map((cred) => ({
            ...cred,
            id: base64urlToBuffer(cred.id)
        }))
    };
}

function encodeCredentialForServer(credential) {
    return {
        id: credential.id,
        rawId: bufferToBase64url(credential.rawId),
        type: credential.type,
        response: {
            attestationObject: credential.response.attestationObject
                ? bufferToBase64url(credential.response.attestationObject)
                : null,
            clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
            authenticatorData: credential.response.authenticatorData
                ? bufferToBase64url(credential.response.authenticatorData)
                : null,
            signature: credential.response.signature
                ? bufferToBase64url(credential.response.signature)
                : null,
            userHandle: credential.response.userHandle
                ? bufferToBase64url(credential.response.userHandle)
                : null
        },
        clientExtensionResults: credential.getClientExtensionResults?.() || {},
        transports: credential.response.getTransports ? credential.response.getTransports() : []
    };
}

async function loadPasskeys() {
    const list = document.getElementById('passkey-list');
    if (!list) return;
    const addBtn = document.getElementById('passkey-add-btn');
    if (addBtn) addBtn.disabled = !supportsPasskeys();

    if (!supportsPasskeys()) {
        list.innerHTML = '<div class="form-hint">Tarayıcı passkey desteklemiyor.</div>';
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/auth/webauthn/credentials`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            list.innerHTML = '<div class="form-hint">Passkey listesi alınamadı.</div>';
            return;
        }

        const items = data.data || [];
        list.innerHTML = items.length
            ? items.map(renderPasskeyItem).join('')
            : '<div class="form-hint">Henüz passkey yok.</div>';
    } catch (error) {
        console.error('Load passkeys error:', error);
        list.innerHTML = '<div class="form-hint">Passkey listesi alınamadı.</div>';
    }
}

function renderPasskeyItem(passkey) {
    const title = passkey.deviceName || 'Passkey';
    const lastUsed = passkey.lastUsedAt ? formatDateTime(passkey.lastUsedAt) : 'Kullanılmadı';
    const createdAt = passkey.createdAt ? formatDateTime(passkey.createdAt) : '-';
    return `
        <div class="passkey-item">
            <div class="passkey-info">
                <div class="passkey-title">${escapeHtml(title)}</div>
                <div class="passkey-meta">Son kullanım: ${escapeHtml(lastUsed)} • Oluşturma: ${escapeHtml(createdAt)}</div>
            </div>
            <div class="passkey-actions">
                <button class="btn btn-sm btn-danger" data-passkey-delete="1" data-credential-id="${passkey.id}">Sil</button>
            </div>
        </div>
    `;
}

async function registerPasskey() {
    if (!supportsPasskeys()) {
        showToast('Passkey desteklenmiyor', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const optionsResponse = await fetch(`${API_URL}/auth/webauthn/register-options`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const optionsData = await optionsResponse.json();
        if (!optionsData.success || !optionsData.data?.options) {
            showToast(optionsData.message || 'Passkey başlatılamadı', 'error');
            return;
        }

        const publicKey = decodeCreationOptions(optionsData.data.options);
        const credential = await navigator.credentials.create({ publicKey });
        if (!credential) {
            showToast('Passkey oluşturulamadı', 'error');
            return;
        }

        const payload = encodeCredentialForServer(credential);
        const deviceName = prompt('Passkey adı (opsiyonel):') || '';

        const verifyResponse = await fetch(`${API_URL}/auth/webauthn/register`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ credential: payload, deviceName })
        });

        const verifyData = await verifyResponse.json();
        if (verifyData.success) {
            showToast('Passkey eklendi', 'success');
            await loadPasskeys();
        } else {
            showToast(verifyData.message || 'Passkey kaydı başarısız', 'error');
        }
    } catch (error) {
        console.error('Register passkey error:', error);
        showToast('Passkey kaydı başarısız', 'error');
    }
}

async function deletePasskey(credentialId) {
    if (!confirm('Passkey silinsin mi?')) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/auth/webauthn/credentials/${credentialId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast('Passkey silindi', 'success');
            await loadPasskeys();
        } else {
            showToast(data.message || 'Passkey silinemedi', 'error');
        }
    } catch (error) {
        console.error('Delete passkey error:', error);
        showToast('Passkey silinemedi', 'error');
    }
}

async function loadAdminStatus() {
    const container = document.getElementById('admin-reauth-group');
    if (!container) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/admin/status`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        const isAdmin = Boolean(data.success && (data.isAdmin || data.isStaff));
        container.classList.toggle('hidden', !isAdmin);
        notifySettingsParent({ type: 'aethro-admin', visible: isAdmin });
    } catch (error) {
        console.error('Load admin status error:', error);
        container.classList.add('hidden');
    }
}

async function submitAdminReauth() {
    const password = document.getElementById('admin-reauth-password')?.value?.trim();
    const code = document.getElementById('admin-reauth-code')?.value?.trim();
    if (!password) {
        showToast('Şifre gerekli', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/auth/reauth`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                password,
                ...(code ? { code } : {})
            })
        });
        const data = await response.json();
        if (data.success) {
            closeModal('admin-reauth-modal');
            showToast('Doğrulama tamamlandı', 'success');
        } else {
            showToast(data.message || 'Doğrulama başarısız', 'error');
        }
    } catch (error) {
        console.error('Admin reauth error:', error);
        showToast('Doğrulama başarısız', 'error');
    }
}

// ==================== SECURITY (IP RULES) ====================
async function loadIpRules() {
    const list = document.getElementById('ip-rule-list');
    if (!list) return;

    list.innerHTML = '<div class="form-hint">Yükleniyor...</div>';

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/ip-rules`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            list.innerHTML = '<div class="form-hint">Kurallar yüklenemedi.</div>';
            showToast(data.message || 'IP kuralları yüklenemedi', 'error');
            return;
        }

        const rules = data.data || [];
        list.innerHTML = rules.length
            ? rules.map(renderIpRuleItem).join('')
            : '<div class="form-hint">Henüz kural yok.</div>';
    } catch (error) {
        console.error('Load IP rules error:', error);
        list.innerHTML = '<div class="form-hint">Kurallar yüklenemedi.</div>';
        showToast('IP kuralları yüklenemedi', 'error');
    }
}

function renderIpRuleItem(rule) {
    const typeLabel = rule.type === 'allow' ? 'İzinli' : 'Engelli';
    const badgeClass = rule.type === 'allow' ? 'allow' : 'block';
    const ipValue = escapeHtml(rule.ip || '');
    const label = rule.label ? `<div class="ip-rule-label">${escapeHtml(rule.label)}</div>` : '';
    const createdAt = rule.createdAt ? formatDateTime(rule.createdAt) : '';
    const createdInfo = createdAt ? `<div class="ip-rule-info">Eklendi: ${escapeHtml(createdAt)}</div>` : '';

    return `
        <div class="ip-rule-item">
            <div class="ip-rule-meta">
                <div class="ip-rule-title">
                    <span class="ip-rule-badge ${badgeClass}">${typeLabel}</span>
                    <span>${ipValue}</span>
                </div>
                ${label}
                ${createdInfo}
            </div>
            <div class="ip-rule-actions">
                <button class="btn btn-sm btn-danger" data-ip-rule-delete data-rule-id="${rule.id}">Sil</button>
            </div>
        </div>
    `;
}

async function addIpRule() {
    const type = document.getElementById('ip-rule-type')?.value || 'allow';
    const ipInput = document.getElementById('ip-rule-ip');
    const labelInput = document.getElementById('ip-rule-label');
    const ip = ipInput?.value.trim() || '';
    const label = labelInput?.value.trim() || '';

    if (!ip) {
        showToast('IP adresi gerekli', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/ip-rules`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ type, ip, label })
        });
        const data = await response.json();
        if (data.success) {
            showToast('IP kuralı eklendi', 'success');
            if (ipInput) ipInput.value = '';
            if (labelInput) labelInput.value = '';
            loadIpRules();
        } else {
            showToast(data.message || 'IP kuralı eklenemedi', 'error');
        }
    } catch (error) {
        console.error('Add IP rule error:', error);
        showToast('IP kuralı eklenemedi', 'error');
    }
}

async function deleteIpRule(ruleId) {
    if (!confirm('Bu IP kuralı silinsin mi?')) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/ip-rules/${ruleId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast('IP kuralı silindi', 'success');
            loadIpRules();
        } else {
            showToast(data.message || 'IP kuralı silinemedi', 'error');
        }
    } catch (error) {
        console.error('Delete IP rule error:', error);
        showToast('IP kuralı silinemedi', 'error');
    }
}

// ==================== SESSIONS ====================
async function loadSessions() {
    const list = document.getElementById('sessions-list');
    const historyList = document.getElementById('login-history-list');
    if (!list || !historyList) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions?includeInactive=true&limit=50`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Oturumlar yüklenemedi', 'error');
            return;
        }

        const sessions = data.data || [];
        const activeSessions = sessions.filter(s => s.isActive || s.pendingApproval);

        list.innerHTML = activeSessions.length
            ? activeSessions.map(renderSessionItem).join('')
            : '<div class="form-hint">Aktif oturum yok</div>';

        loginHistory = sessions;
        renderLoginHistory();
    } catch (error) {
        console.error('Load sessions error:', error);
        showToast('Oturumlar yüklenemedi', 'error');
    }
}

function renderSessionItem(session) {
    const name = session.deviceName || session.deviceInfo || 'Bilinmeyen Cihaz';
    const app = session.appName ? `• ${session.appName}` : '';
    const ip = session.ipAddress ? `IP: ${session.ipAddress}` : 'IP: -';
    const last = session.lastActivity ? formatDateTime(session.lastActivity) : '-';
    const isPending = !!session.pendingApproval;
    const pendingUntil = session.approvalExpiresAt ? formatDateTime(session.approvalExpiresAt) : null;
    const badges = [
        session.isCurrent ? '<span class="session-badge">Bu Cihaz</span>' : '',
        session.isTrusted ? '<span class="session-badge">Güvenli</span>' : '',
        isPending ? '<span class="session-badge">Onay Bekliyor</span>' : ''
    ].join('');
    const metaLine = isPending && pendingUntil
        ? `${escapeHtml(app)} ${escapeHtml(ip)} • Onay Süresi: ${escapeHtml(pendingUntil)}`
        : `${escapeHtml(app)} ${escapeHtml(ip)} • Son: ${escapeHtml(last)}`;

    return `
        <div class="session-item">
            <div class="session-main">
                <div class="session-title">${escapeHtml(name)} ${badges}</div>
                <div class="session-meta">${metaLine}</div>
            </div>
            <div class="session-actions">
                ${isPending
                    ? `<button class="btn btn-sm" data-session-action="approve" data-session-id="${session.id}">Onayla</button>
                       <button class="btn btn-sm btn-danger" data-session-action="deny" data-session-id="${session.id}">Reddet</button>`
                    : `<button class="btn btn-sm" data-session-action="rename" data-session-id="${session.id}">Adlandır</button>
                       <button class="btn btn-sm" data-session-action="trust" data-session-id="${session.id}" data-is-trusted="${session.isTrusted}">${session.isTrusted ? 'Güvensiz' : 'Güvenli'}</button>
                       <button class="btn btn-sm btn-danger" data-session-action="revoke" data-session-id="${session.id}" data-is-current="${session.isCurrent}">Çıkış</button>`
                }
            </div>
        </div>
    `;
}

const LOGIN_HISTORY_PREVIEW = 5;
let loginHistory = [];
let loginHistoryExpanded = false;

function renderLoginHistory() {
    const list = document.getElementById('login-history-list');
    if (!list) return;
    const shown = loginHistoryExpanded ? loginHistory : loginHistory.slice(0, LOGIN_HISTORY_PREVIEW);
    list.innerHTML = shown.length
        ? shown.map(renderHistoryItem).join('')
        : '<div class="form-hint">Geçmiş bulunamadı</div>';

    const hasMore = loginHistory.length > LOGIN_HISTORY_PREVIEW;
    const toggle = document.getElementById('login-history-toggle');
    if (toggle) {
        toggle.classList.toggle('hidden', !hasMore);
        toggle.setAttribute('aria-expanded', String(loginHistoryExpanded));
        toggle.textContent = loginHistoryExpanded ? 'Daha az göster' : `Tümünü göster (${loginHistory.length})`;
    }
    // Open sessions always stay listed, so there must be a closed one to delete.
    const canClear = loginHistory.some((session) => !session.isActive && !session.pendingApproval);
    document.getElementById('login-history-clear')?.classList.toggle('hidden', !canClear);
    document.getElementById('login-history-actions')?.classList.toggle('hidden', !hasMore && !canClear);
}

async function clearLoginHistory() {
    if (!confirm('Giriş geçmişiniz silinsin mi? Açık oturumlarınız kapanmaz.')) return;
    try {
        const data = await fetchJsonWithAuth(`${API_URL}/users/me/sessions/history`, { method: 'DELETE' });
        if (!data?.success) {
            if (data) showToast(data.message || 'Giriş geçmişi silinemedi', 'error');
            return;
        }
        loginHistoryExpanded = false;
        showToast('Giriş geçmişi silindi', 'success');
        loadSessions();
    } catch (error) {
        console.error('Clear login history error:', error);
        showToast('Giriş geçmişi silinemedi', 'error');
    }
}

function renderHistoryItem(session) {
    const name = session.deviceName || session.deviceInfo || 'Bilinmeyen Cihaz';
    const app = session.appName ? `• ${session.appName}` : '';
    const ip = session.ipAddress ? `IP: ${session.ipAddress}` : 'IP: -';
    const created = session.createdAt ? formatDateTime(session.createdAt) : '-';
    const status = session.isActive ? 'Aktif' : 'Kapalı';

    return `
        <div class="session-item">
            <div class="session-main">
                <div class="session-title">${escapeHtml(name)} <span class="session-badge">${status}</span></div>
                <div class="session-meta">${escapeHtml(app)} ${escapeHtml(ip)} • Giriş: ${escapeHtml(created)}</div>
            </div>
        </div>
    `;
}

async function revokeOtherSessions() {
    if (!confirm('Diğer tüm oturumlar kapatılsın mı?')) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions/revoke-others`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast('Diğer oturumlar kapatıldı', 'success');
            loadSessions();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Revoke others error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function revokeSession(sessionId, isCurrent) {
    if (!confirm('Bu oturum kapatılsın mı?')) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions/${sessionId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast('Oturum kapatıldı', 'success');
            if (isCurrent) {
                await logout();
                return;
            }
            loadSessions();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Revoke session error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function renameSession(sessionId) {
    const name = prompt('Cihaz adı girin:');
    if (!name) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions/${sessionId}`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ deviceName: name })
        });
        const data = await response.json();
        if (data.success) {
            showToast('Cihaz adı güncellendi', 'success');
            loadSessions();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Rename session error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function toggleTrustSession(sessionId, isTrusted) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions/${sessionId}`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ isTrusted })
        });
        const data = await response.json();
        if (data.success) {
            showToast(isTrusted ? 'Cihaz güvenli olarak işaretlendi' : 'Güvenli cihaz kaldırıldı', 'success');
            loadSessions();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Trust session error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function approveSession(sessionId) {
    if (!confirm('Bu cihazı onaylamak istiyor musunuz?')) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions/${sessionId}/approve`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast('Cihaz onaylandı', 'success');
            loadSessions();
        } else {
            showToast(data.message || 'Cihaz onaylanamadı', 'error');
        }
    } catch (error) {
        console.error('Approve session error:', error);
        showToast('Cihaz onaylanamadı', 'error');
    }
}

async function denySession(sessionId) {
    if (!confirm('Bu cihaz isteği reddedilsin mi?')) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/sessions/${sessionId}/deny`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast('Cihaz isteği reddedildi', 'success');
            loadSessions();
        } else {
            showToast(data.message || 'Cihaz reddedilemedi', 'error');
        }
    } catch (error) {
        console.error('Deny session error:', error);
        showToast('Cihaz reddedilemedi', 'error');
    }
}

async function deactivateAccount() {
    const password = document.getElementById('deactivate-password-modal')?.value;
    if (!password) {
        showToast('Şifre gerekli', 'error');
        return;
    }
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/deactivate`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ password })
        });
        const data = await response.json();
        if (data.success) {
            showToast('Hesap donduruldu', 'success');
            closeModal('deactivate-modal');
            await logout();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Deactivate account error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function deleteAccount() {
    const password = document.getElementById('delete-password-modal')?.value;
    if (!password) {
        showToast('Şifre gerekli', 'error');
        return;
    }
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/delete`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ password })
        });
        const data = await response.json();
        if (data.success) {
            showToast('Hesap silindi', 'success');
            closeModal('delete-modal');
            await logout();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Delete account error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const dateFormat = currentSettings.dateFormat || 'locale';
    const timeFormat = currentSettings.timeFormat || '24';

    let datePart = '';
    if (dateFormat === 'iso') {
        const yyyy = date.getFullYear();
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        datePart = `${yyyy}-${mm}-${dd}`;
    } else if (dateFormat === 'numeric') {
        const dd = String(date.getDate()).padStart(2, '0');
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const yyyy = date.getFullYear();
        datePart = `${dd}.${mm}.${yyyy}`;
    } else {
        datePart = date.toLocaleDateString('tr-TR', {
            day: '2-digit',
            month: 'short',
            year: 'numeric'
        });
    }

    const timePart = date.toLocaleTimeString('tr-TR', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: timeFormat === '12'
    });

    return `${datePart} ${timePart}`.trim();
}

// ==================== AUTO-UPDATER ====================

let updateAvailable = false;
let updateDownloaded = false;

// Initialize updater UI
async function initUpdater() {
    // Get and display current version
    try {
        const version = await window.electronAPI.updater.getAppVersion();
        const versionEl = document.getElementById('app-version');
        if (versionEl) {
            versionEl.textContent = `Versiyon ${version}`;
        }
    } catch (error) {
        console.error('Error getting app version:', error);
    }

    // Setup update status listener
    window.electronAPI.updater.onUpdateStatus((data) => {
        handleUpdateStatus(data);
    });

    // Check for updates button
    document.getElementById('check-update-btn')?.addEventListener('click', checkForUpdates);

    // Install update button
    document.getElementById('install-update-btn')?.addEventListener('click', installUpdate);
}

// Check for updates
async function checkForUpdates() {
    const btn = document.getElementById('check-update-btn');
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16" class="spinning">
                <path d="M21 12a9 9 0 11-6.219-8.56"/>
                <path d="M21 3v5h-5"/>
            </svg>
            Kontrol ediliyor...
        `;
    }

    try {
        const result = await window.electronAPI.updater.checkForUpdates();
        if (!result.success) {
            showToast(result.message || 'Güncelleme kontrolü başarısız', 'error');
        }
    } catch (error) {
        console.error('Check for updates error:', error);
        showToast('Güncelleme kontrolü başarısız', 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M21 12a9 9 0 11-6.219-8.56"/>
                    <path d="M21 3v5h-5"/>
                </svg>
                Güncelleme Kontrol Et
            `;
        }
    }
}

// Install update
async function installUpdate() {
    try {
        await window.electronAPI.updater.installUpdate();
    } catch (error) {
        console.error('Install update error:', error);
        showToast('Güncelleme yüklenemedi', 'error');
    }
}

// Handle update status changes
function handleUpdateStatus(data) {
    const updateIcon = document.querySelector('.update-icon');
    const updateText = document.querySelector('.update-text');
    const updateSubtext = document.getElementById('update-subtext');
    const progressContainer = document.getElementById('update-progress');
    const progressFill = document.getElementById('progress-fill');
    const progressText = document.getElementById('progress-text');
    const checkBtn = document.getElementById('check-update-btn');
    const installBtn = document.getElementById('install-update-btn');

    switch (data.status) {
        case 'checking':
            if (updateIcon) updateIcon.classList.add('checking');
            if (updateText) updateText.textContent = 'Güncelleme kontrol ediliyor...';
            if (updateSubtext) updateSubtext.textContent = '';
            break;

        case 'available':
            updateAvailable = true;
            updateDownloaded = false;
            if (updateIcon) {
                updateIcon.classList.remove('checking');
                updateIcon.classList.add('success');
            }
            if (updateText) updateText.textContent = `Yeni sürüm mevcut: v${data.version}`;
            if (updateSubtext) updateSubtext.textContent = 'Arka planda indiriliyor...';
            if (installBtn) installBtn.classList.add('hidden');
            break;

        case 'not-available':
            updateAvailable = false;
            updateDownloaded = false;
            if (updateIcon) {
                updateIcon.classList.remove('checking');
                updateIcon.classList.add('success');
            }
            if (updateText) updateText.textContent = 'Uygulama güncel';
            if (updateSubtext) updateSubtext.textContent = 'En son sürümü kullanıyorsunuz.';
            if (installBtn) installBtn.classList.add('hidden');
            if (checkBtn) checkBtn.classList.remove('hidden');
            showToast('Uygulama güncel!', 'success');
            break;

        case 'downloading':
            if (updateIcon) updateIcon.classList.add('checking');
            if (updateText) updateText.textContent = 'Güncelleme indiriliyor...';
            if (progressContainer) progressContainer.classList.remove('hidden');
            if (progressFill) progressFill.style.width = `${data.percent}%`;
            if (progressText) progressText.textContent = `${Math.round(data.percent)}%`;
            if (installBtn) installBtn.classList.add('hidden');
            if (updateSubtext) {
                const downloaded = formatBytes(data.transferred);
                const total = formatBytes(data.total);
                updateSubtext.textContent = `${downloaded} / ${total}`;
            }
            break;

        case 'downloaded':
            updateDownloaded = true;
            if (updateIcon) {
                updateIcon.classList.remove('checking');
                updateIcon.classList.add('success');
            }
            if (updateText) updateText.textContent = 'Güncelleme indirildi';
            if (updateSubtext) updateSubtext.textContent = `v${data.version} sessiz olarak yükleniyor...`;
            if (progressContainer) progressContainer.classList.add('hidden');
            if (checkBtn) checkBtn.classList.add('hidden');
            if (installBtn) installBtn.classList.add('hidden');
            showToast('Güncelleme indirildi, uygulama yeniden başlatılacak.', 'success');
            break;

        case 'installing':
            if (updateIcon) {
                updateIcon.classList.remove('checking');
                updateIcon.classList.add('success');
            }
            if (updateText) updateText.textContent = 'Güncelleme yükleniyor...';
            if (updateSubtext) updateSubtext.textContent = 'Kurulum arka planda tamamlanıyor. Uygulama yeniden başlatılacak.';
            if (progressContainer) progressContainer.classList.add('hidden');
            if (checkBtn) checkBtn.classList.add('hidden');
            if (installBtn) installBtn.classList.add('hidden');
            break;

        case 'error':
            updateDownloaded = false;
            if (updateIcon) {
                updateIcon.classList.remove('checking');
                updateIcon.classList.add('error');
            }
            if (updateText) updateText.textContent = 'Güncelleme hatası';
            if (updateSubtext) updateSubtext.textContent = data.message || 'Bir hata oluştu.';
            if (progressContainer) progressContainer.classList.add('hidden');
            if (installBtn) installBtn.classList.add('hidden');
            if (checkBtn) checkBtn.classList.remove('hidden');
            showToast('Güncelleme hatası: ' + (data.message || 'Bilinmeyen hata'), 'error');
            break;
    }
}

// Format bytes to human readable
function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Add spinning animation for update icon
const updateStyle = document.createElement('style');
updateStyle.textContent = `
    .spinning {
        animation: spin 1s linear infinite;
    }
    @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
    }
`;
document.head.appendChild(updateStyle);

// Initialize updater after main init
setTimeout(initUpdater, 100);

// Initialize on load
init();


// ===== DEVELOPER SECTION =====
// "developerMode" lives in the app store; the main window reads it whenever it
// builds a profile or menu, so the switch applies without a restart.
async function setupDeveloperSettings() {
    const toggle = document.getElementById('developer-mode-toggle');
    const idLabel = document.getElementById('developer-own-id');
    const copyButton = document.getElementById('developer-copy-own-id');
    try {
        if (toggle) toggle.checked = !!(await window.electronAPI.store.get('developerMode'));
        const user = await window.electronAPI.store.get('user');
        if (idLabel && user?.id) idLabel.textContent = String(user.id);
    } catch (error) {
        console.warn('Developer settings could not load:', error);
    }
    if (toggle) rebaseSection(toggle);
    toggle?.addEventListener('change', () => stageSetting('developerMode', toggle.checked, (enabled) => {
        notifySettingsParent({ type: 'aethrowire:developer-mode', enabled });
    }));
    copyButton?.addEventListener('click', async () => {
        const value = idLabel?.textContent?.trim();
        if (!value || value === '—') return;
        try {
            await window.copyText(value);
            if (typeof showToast === 'function') showToast('Kullanıcı ID kopyalandı', 'success');
        } catch (_error) {
            if (typeof showToast === 'function') showToast('Kopyalanamadı', 'error');
        }
    });
}

// These switches load after the other baselines were taken.
function rebaseSection(control) {
    const section = control.closest('[data-settings-dashboard]');
    if (section) settingsDashboardBaselines.set(section.id, readSettingsDashboardState(section));
}

// ---- Voice keys and sounds: kept on this device, saved at once ----------------
async function setupVoiceKeys() {
    const list = document.getElementById('voice-keys');
    const hint = document.getElementById('voice-keys-hint');
    const sounds = document.getElementById('voice-sounds');
    if (!list || !window.VoiceKeys) return;
    const usual = window.electronAPI.voiceKeys && window.platform === 'win32'
        ? 'Oyun gibi başka bir uygulama açıkken de çalışır.'
        : 'Tarayıcıda yalnızca bu sayfa öndeyken çalışır.';
    let bindings = await window.VoiceKeys.load();
    let choosing = null; // name of the row that waits for a key
    let lone = null; // Ctrl, Shift or Alt alone counts when it is let go

    const draw = () => {
        list.querySelectorAll('[data-voice-key]').forEach((row) => {
            const name = row.dataset.voiceKey;
            const button = row.querySelector('.voice-key-choose');
            button.textContent = choosing === name ? 'Bir tuşa bas…' : window.VoiceKeys.describe(bindings[name]);
            button.classList.toggle('is-choosing', choosing === name);
            row.querySelector('.voice-key-clear').classList.toggle('hidden', !bindings[name]);
        });
        hint.textContent = choosing ? 'Vazgeçmek için Esc. Farenin yan tuşlarını da seçebilirsin.' : usual;
    };
    const choose = (name) => {
        choosing = name;
        lone = null;
        // The current key would switch the microphone while it is being replaced.
        notifySettingsParent({ type: 'aethro-voice-keys-choosing', value: !!name });
        draw();
    };
    const set = async (name, binding) => {
        choose(null);
        const same = binding && Object.keys(bindings).find((other) => other !== name && bindings[other]
            && window.VoiceKeys.describe(bindings[other]) === window.VoiceKeys.describe(binding));
        if (same) {
            hint.textContent = 'Bu tuş başka bir kısayolda kullanılıyor.';
            return;
        }
        bindings = { ...bindings, [name]: binding };
        draw();
        await window.VoiceKeys.save(name, binding);
        notifySettingsParent({ type: 'aethro-voice-keys-changed' });
    };

    list.querySelectorAll('[data-voice-key]').forEach((row) => {
        const label = row.querySelector('span').textContent;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn btn-secondary voice-key-choose';
        button.setAttribute('aria-label', `${label}: tuşu değiştir`);
        button.addEventListener('click', () => choose(choosing === row.dataset.voiceKey ? null : row.dataset.voiceKey));
        const clear = document.createElement('button');
        clear.type = 'button';
        clear.className = 'voice-key-clear';
        clear.textContent = '×';
        clear.title = 'Kısayolu kaldır';
        clear.setAttribute('aria-label', `${label}: kısayolu kaldır`);
        clear.addEventListener('click', () => set(row.dataset.voiceKey, null));
        row.append(button, clear);
    });

    const take = (event) => {
        if (!choosing) return;
        const mouse = event.type === 'mousedown';
        if (mouse && [0, 2].includes(event.button)) {
            if (!event.target.closest('.voice-key-choose')) choose(null);
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') {
            choose(null);
            return;
        }
        const binding = window.VoiceKeys.fromEvent(event);
        if (!binding) return;
        if (event.type === 'keydown' && ['Control', 'Shift', 'Alt', 'AltGraph'].includes(event.key)) {
            lone = binding; // maybe the start of a combination
            return;
        }
        set(choosing, binding);
    };
    window.addEventListener('keydown', take, true);
    window.addEventListener('mousedown', take, true);
    window.addEventListener('keyup', (event) => {
        if (!choosing) return;
        event.preventDefault();
        event.stopPropagation();
        if (lone && lone.code === event.code) set(choosing, lone);
    }, true);
    window.addEventListener('blur', () => { if (choosing) choose(null); });

    sounds.checked = (await window.electronAPI.store.get('voiceSounds')) !== false;
    sounds.addEventListener('change', async () => {
        await window.electronAPI.store.set('voiceSounds', sounds.checked);
        window.VoiceSounds.play('join');
    });
    draw();
}

// ---- Microphone / speaker choice and test -----------------------------------
async function setupVoiceDevices() {
    const input = document.getElementById('voice-input-device');
    const output = document.getElementById('voice-output-device');
    const button = document.getElementById('voice-mic-test');
    const status = document.getElementById('voice-mic-test-status');
    const bar = document.querySelector('#voice-mic-meter span');
    const noise = document.getElementById('voice-noise-suppression');
    const noiseMode = document.getElementById('voice-noise-mode');
    if (!input || !output || !button || !navigator.mediaDevices) return;
    const store = window.electronAPI.store;
    let microphone = null;
    let timer = null;

    const fill = async () => {
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        for (const [select, kind, key] of [[input, 'audioinput', 'voiceInputDeviceId'], [output, 'audiooutput', 'voiceOutputDeviceId']]) {
            select.replaceChildren(new Option('Varsayılan', ''));
            devices.filter((device) => device.kind === kind && device.deviceId && device.deviceId !== 'default')
                .forEach((device, index) => select.add(new Option(device.label || `Aygıt ${index + 1}`, device.deviceId)));
            select.value = (await store.get(key)) || '';
            if (select.selectedIndex < 0) select.value = ''; // the saved device is gone
        }
    };
    const stop = () => {
        clearInterval(timer);
        timer = null;
        microphone?.close();
        microphone = null;
        bar.style.width = '0';
        button.textContent = 'Testi başlat';
    };
    const start = async () => {
        const preferences = await window.CallAudio.loadAudioPreferences();
        // The switch may be changed but not saved yet; test what it shows.
        if (noise) preferences.microphone.noiseSuppression = noise.checked;
        if (noiseMode) preferences.microphone.noiseMode = noiseMode.value;
        const opening = microphone = new window.Microphone({
            onProblem: (kind, label) => { status.textContent = window.CallAudio.microphoneProblemText(kind, label); }
        });
        button.textContent = 'Testi durdur';
        status.textContent = 'Konuş: çubuk hareket etmeli.';
        try {
            await opening.open(preferences.microphone);
        } catch (error) {
            if (microphone !== opening) return; // stopped while it was opening
            stop();
            status.textContent = 'Mikrofon açılamadı. Windows mikrofon iznini kontrol et.';
            return;
        }
        fill(); // device names are available once the microphone was allowed
        clearInterval(timer);
        timer = setInterval(() => {
            // Settings closed or another section opened: do not keep listening.
            if (!button.getClientRects().length) {
                stop();
                status.textContent = '';
                return;
            }
            // What the others would hear: with noise suppression the bar rests during noise.
            const level = microphone?.voiceLevel() || 0;
            bar.style.width = `${Math.min(100, Math.sqrt(level) * 180)}%`;
            if (level >= window.CallAudio.SPEAKING_LEVEL) status.textContent = `Sesin geliyor: ${microphone.label || 'mikrofon'}`;
        }, 80);
    };

    button.addEventListener('click', () => (microphone ? stop() : start()));
    input.addEventListener('change', async () => {
        await store.set('voiceInputDeviceId', input.value);
        if (microphone) { stop(); start(); }
    });
    output.addEventListener('change', () => store.set('voiceOutputDeviceId', output.value));
    noise?.addEventListener('change', () => microphone?.change({ noiseSuppression: noise.checked }).catch(() => {}));
    noiseMode?.addEventListener('change', () => microphone?.change({ noiseMode: noiseMode.value }).catch(() => {}));
    // Switched from a conversation, where it was saved at once.
    window.addEventListener('message', (event) => {
        if (event.source !== window.parent || event.data?.type !== 'aethro-voice-setting') return;
        const isMode = event.data.key === 'voiceNoiseMode';
        const control = { voiceNoiseMode: noiseMode, voiceNoiseSuppression: noise, voiceEchoCancellation: document.getElementById('voice-echo-cancellation') }[event.data.key];
        if (!control) return;
        if (isMode) currentSettings.voiceNoiseMode = control.value = event.data.value;
        else currentSettings[event.data.key] = control.checked = !!event.data.value;
        stagedSettings.delete(event.data.key);
        const baseline = settingsDashboardBaselines.get(control.closest('[data-settings-dashboard]')?.id);
        const entry = baseline?.find((item) => item.id === control.id);
        if (entry) entry.value = isMode ? control.value : control.checked;
        queueSaveBarRefresh();
    });
    navigator.mediaDevices.addEventListener?.('devicechange', fill);
    window.addEventListener('pagehide', stop);
    fill();
}
