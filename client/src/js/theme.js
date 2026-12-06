// Theme.js - Theme Management

// Available themes
const themes = ['dark', 'light', 'purple', 'classic', 'sage', 'midnight', 'carbon', 'alloy', 'slate'];

// Font sizes
const fontSizes = {
    small: '13px',
    medium: '15px',
    large: '17px'
};

const fontFamilyMap = {
    system: "'Segoe UI', -apple-system, BlinkMacSystemFont, 'Roboto', 'Helvetica Neue', sans-serif",
    inter: "'Inter', 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Roboto', 'Helvetica Neue', sans-serif",
    roboto: "'Roboto', 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
    source: "'Source Sans 3', 'Segoe UI', -apple-system, BlinkMacSystemFont, 'Roboto', sans-serif",
    serif: "'Merriweather', 'Georgia', serif",
    mono: "'JetBrains Mono', 'Fira Code', 'Courier New', monospace"
};

const uiDensityScale = {
    compact: 0.85,
    comfortable: 1,
    wide: 1.15
};

const uiDensitySidebarWidth = {
    compact: '280px',
    comfortable: '320px',
    wide: '360px'
};

const cornerScale = {
    sharp: 0.7,
    soft: 1,
    round: 1.25
};

const motionScale = {
    full: 1,
    reduced: 0.6,
    off: 0
};

const iconStrokeWidthMap = {
    thin: '1.5',
    regular: '2',
    bold: '2.6'
};

const iconSetMap = {
    round: { cap: 'round', join: 'round' },
    sharp: { cap: 'butt', join: 'miter' },
    square: { cap: 'square', join: 'bevel' }
};

const messageBubbleSizeMap = {
    compact: {
        paddingY: 'var(--space-2)',
        paddingX: 'var(--space-3)',
        fontSize: 'calc(var(--base-font-size, 1rem) * 0.92)'
    },
    comfortable: {
        paddingY: 'var(--space-3)',
        paddingX: 'var(--space-4)',
        fontSize: 'var(--base-font-size, 1rem)'
    },
    large: {
        paddingY: 'calc(var(--space-4) + 0.1rem)',
        paddingX: 'calc(var(--space-5) + 0.1rem)',
        fontSize: 'calc(var(--base-font-size, 1rem) * 1.08)'
    }
};

const colorVisionModes = {
    off: null,
    protanopia: 'vision-protanopia',
    deuteranopia: 'vision-deuteranopia',
    tritanopia: 'vision-tritanopia',
    achromatopsia: 'vision-achromatopsia'
};

const codeBlockThemes = {
    graphite: {
        bg: '#10131a',
        border: '#232837',
        text: '#e6e6e6',
        headerBg: '#151924',
        headerText: '#aab0bf',
        inlineBg: 'color-mix(in srgb, var(--color-bg-tertiary) 88%, var(--color-primary) 12%)'
    },
    paper: {
        bg: '#f7f7f2',
        border: '#d9d9d1',
        text: '#1a1a1a',
        headerBg: '#efefe8',
        headerText: '#4d4d4d',
        inlineBg: '#ededdd'
    },
    terminal: {
        bg: '#06130f',
        border: '#0f2d22',
        text: '#c7f9e5',
        headerBg: '#0a1f18',
        headerText: '#8be6c8',
        inlineBg: '#0c271e'
    }
};

let themePolicy = {
    manualTheme: 'dark',
    useSystem: false,
    scheduleEnabled: false,
    scheduleStart: '22:00',
    scheduleEnd: '07:00',
    dayTheme: 'light',
    nightTheme: 'dark'
};
let scheduleTimer = null;
let systemMedia = null;
let baseUiVars = null;
let baseRadiusVars = null;
let baseMotionVars = null;
let visionFiltersInjected = false;

function captureCssVars(names) {
    const styles = getComputedStyle(document.documentElement);
    const values = {};
    names.forEach(name => {
        values[name] = styles.getPropertyValue(name).trim();
    });
    return values;
}

function scaleCssValue(value, factor) {
    const parsed = String(value || '').trim().match(/^([0-9]*\.?[0-9]+)([a-z%]*)$/i);
    if (!parsed) return value;
    const num = parseFloat(parsed[1]);
    const unit = parsed[2] || '';
    if (!Number.isFinite(num)) return value;
    const scaled = Math.max(0, num * factor);
    return `${scaled}${unit}`;
}

function parseDuration(value) {
    const parsed = String(value || '').trim().match(/^([0-9]*\.?[0-9]+)(ms|s)(.*)$/i);
    if (!parsed) return null;
    const num = parseFloat(parsed[1]);
    const unit = parsed[2];
    const rest = (parsed[3] || '').trim();
    return { num, unit, rest };
}

function scaleTransition(value, factor) {
    const parsed = parseDuration(value);
    if (!parsed) return value;
    const duration = Math.max(0, parsed.num * factor);
    const suffix = parsed.rest ? ` ${parsed.rest}` : '';
    return `${duration}${parsed.unit}${suffix}`;
}

function ensureBaseUiVars() {
    if (!baseUiVars) {
        baseUiVars = captureCssVars([
            '--space-1',
            '--space-2',
            '--space-3',
            '--space-4',
            '--space-5',
            '--space-6',
            '--space-8',
            '--space-10',
            '--space-12',
            '--sidebar-width'
        ]);
    }
}

function ensureBaseRadiusVars() {
    if (!baseRadiusVars) {
        baseRadiusVars = captureCssVars([
            '--radius-sm',
            '--radius-md',
            '--radius-lg',
            '--radius-xl'
        ]);
    }
}

function ensureBaseMotionVars() {
    if (!baseMotionVars) {
        baseMotionVars = captureCssVars([
            '--transition-fast',
            '--transition-normal',
            '--transition-slow'
        ]);
    }
}

function ensureVisionFilters() {
    if (visionFiltersInjected) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('id', 'vision-filters');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.position = 'absolute';
    svg.style.left = '-9999px';
    svg.style.top = '-9999px';
    svg.innerHTML = `
        <filter id="vision-protanopia">
            <feColorMatrix type="matrix" values="
                0.567 0.433 0 0 0
                0.558 0.442 0 0 0
                0 0.242 0.758 0 0
                0 0 0 1 0" />
        </filter>
        <filter id="vision-deuteranopia">
            <feColorMatrix type="matrix" values="
                0.625 0.375 0 0 0
                0.7 0.3 0 0 0
                0 0.3 0.7 0 0
                0 0 0 1 0" />
        </filter>
        <filter id="vision-tritanopia">
            <feColorMatrix type="matrix" values="
                0.95 0.05 0 0 0
                0 0.433 0.567 0 0
                0 0.475 0.525 0 0
                0 0 0 1 0" />
        </filter>
        <filter id="vision-achromatopsia">
            <feColorMatrix type="matrix" values="
                0.299 0.587 0.114 0 0
                0.299 0.587 0.114 0 0
                0.299 0.587 0.114 0 0
                0 0 0 1 0" />
        </filter>
    `;
    document.body.appendChild(svg);
    visionFiltersInjected = true;
}

async function setUiDensity(density) {
    const level = uiDensityScale[density] ? density : 'comfortable';
    const factor = uiDensityScale[level];
    ensureBaseUiVars();

    Object.entries(baseUiVars).forEach(([key, value]) => {
        if (key === '--sidebar-width') {
            const width = uiDensitySidebarWidth[level] || value;
            document.documentElement.style.setProperty(key, width);
            return;
        }
        document.documentElement.style.setProperty(key, scaleCssValue(value, factor));
    });

    localStorage.setItem('uiDensity', level);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('uiDensity', level);
    }
}

async function setCornerStyle(style) {
    const level = cornerScale[style] ? style : 'soft';
    const factor = cornerScale[level];
    ensureBaseRadiusVars();

    Object.entries(baseRadiusVars).forEach(([key, value]) => {
        document.documentElement.style.setProperty(key, scaleCssValue(value, factor));
    });

    localStorage.setItem('cornerStyle', level);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('cornerStyle', level);
    }
}

async function setMotionIntensity(level) {
    const intensity = motionScale[level] !== undefined ? level : 'full';
    const factor = motionScale[intensity];
    ensureBaseMotionVars();

    Object.entries(baseMotionVars).forEach(([key, value]) => {
        document.documentElement.style.setProperty(key, scaleTransition(value, factor));
    });

    localStorage.setItem('motionIntensity', intensity);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('motionIntensity', intensity);
    }
}

async function setIconStyle(style) {
    const key = iconStrokeWidthMap[style] ? style : 'regular';
    const width = iconStrokeWidthMap[key];
    document.documentElement.style.setProperty('--icon-stroke-width', width);

    localStorage.setItem('iconStyle', key);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('iconStyle', key);
    }
}

async function setIconSet(setName) {
    const key = iconSetMap[setName] ? setName : 'round';
    const values = iconSetMap[key];
    document.documentElement.style.setProperty('--icon-linecap', values.cap);
    document.documentElement.style.setProperty('--icon-linejoin', values.join);

    localStorage.setItem('iconSet', key);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('iconSet', key);
    }
}

async function setColorVisionMode(mode) {
    const key = colorVisionModes[mode] !== undefined ? mode : 'off';
    if (key === 'off') {
        document.documentElement.style.setProperty('--vision-filter', 'contrast(1)');
    } else {
        ensureVisionFilters();
        document.documentElement.style.setProperty('--vision-filter', `url(#${colorVisionModes[key]})`);
    }

    localStorage.setItem('colorVisionMode', key);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('colorVisionMode', key);
    }
}

async function setHighContrast(enabled) {
    const value = enabled ? 'contrast(1.2) saturate(1.05)' : 'contrast(1)';
    document.documentElement.style.setProperty('--contrast-filter', value);
    localStorage.setItem('highContrast', enabled ? 'true' : 'false');
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('highContrast', !!enabled);
    }
}

async function setCodeBlockTheme(themeKey) {
    const theme = codeBlockThemes[themeKey] || codeBlockThemes.graphite;
    document.documentElement.style.setProperty('--code-bg', theme.bg);
    document.documentElement.style.setProperty('--code-border', theme.border);
    document.documentElement.style.setProperty('--code-text', theme.text);
    document.documentElement.style.setProperty('--code-header-bg', theme.headerBg);
    document.documentElement.style.setProperty('--code-header-text', theme.headerText);
    document.documentElement.style.setProperty('--code-inline-bg', theme.inlineBg);

    localStorage.setItem('codeBlockTheme', themeKey in codeBlockThemes ? themeKey : 'graphite');
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('codeBlockTheme', themeKey in codeBlockThemes ? themeKey : 'graphite');
    }
}

// Get current theme from electron store
async function getCurrentTheme() {
    if (window.electronAPI?.store) {
        return await window.electronAPI.store.get('theme') || 'dark';
    }
    return localStorage.getItem('theme') || 'dark';
}

// Set theme
async function setTheme(themeName, options = {}) {
    if (!themes.includes(themeName)) {
        console.error('Invalid theme:', themeName);
        return;
    }

    // Remove old theme classes
    themes.forEach(t => document.body.classList.remove(`theme-${t}`));
    
    // Add new theme class
    document.body.classList.add(`theme-${themeName}`);
    
    // Update CSS link - check for both id variants
    let themeLink = document.getElementById('theme-css') || document.getElementById('theme-style');
    if (themeLink) {
        themeLink.href = `../css/themes/${themeName}.css?v=20261206.3`;
    }

    // Save to both stores for consistency
    if (options.persist !== false) {
        themePolicy.manualTheme = themeName;
        localStorage.setItem('theme', themeName);
        if (window.electronAPI?.store) {
            await window.electronAPI.store.set('theme', themeName);
        }
    }

    // Update theme toggles if exists
    updateThemeToggles(themeName);

    // Dispatch event
    window.dispatchEvent(new CustomEvent('themeChanged', { detail: { theme: themeName } }));
}

// Set font size
async function setFontSize(size) {
    const fontSize = fontSizes[size] || fontSizes.medium;
    document.documentElement.style.setProperty('--base-font-size', fontSize);
    document.body.style.fontSize = fontSize;
    
    localStorage.setItem('fontSize', size);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('fontSize', size);
    }
    
    // Update active state
    document.querySelectorAll('.font-size-option').forEach(opt => {
        opt.classList.toggle('active', opt.dataset.size === size);
    });
}

async function setFontFamily(key) {
    const family = fontFamilyMap[key] || fontFamilyMap.system;
    document.documentElement.style.setProperty('--base-font-family', family);
    localStorage.setItem('fontFamily', key);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('fontFamily', key);
    }
}

async function setLineHeight(value) {
    const lineHeight = value || '1.5';
    document.documentElement.style.setProperty('--base-line-height', lineHeight);
    localStorage.setItem('lineHeight', lineHeight);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('lineHeight', lineHeight);
    }
}

async function setListDensity(density) {
    const map = {
        compact: { padding: '0.5rem', gap: '0.5rem' },
        comfortable: { padding: '0.75rem', gap: '0.75rem' }
    };
    const values = map[density] || map.comfortable;
    document.documentElement.style.setProperty('--list-item-padding', values.padding);
    document.documentElement.style.setProperty('--list-item-gap', values.gap);
    localStorage.setItem('listDensity', density);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('listDensity', density);
    }
}

async function setScrollbarStyle(style) {
    document.body.classList.remove('scrollbar-thin', 'scrollbar-hidden');
    if (style === 'thin') document.body.classList.add('scrollbar-thin');
    if (style === 'hidden') document.body.classList.add('scrollbar-hidden');
    localStorage.setItem('scrollbarStyle', style);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('scrollbarStyle', style);
    }
}

async function setChatWallpaper(dataUrl) {
    const value = dataUrl ? `url("${dataUrl}")` : 'none';
    document.documentElement.style.setProperty('--chat-wallpaper-image', value);
    localStorage.setItem('chatWallpaper', dataUrl || '');
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('chatWallpaper', dataUrl || '');
    }
}

async function setChatWallpaperOpacity(opacity) {
    const value = Math.max(0, Math.min(1, Number(opacity)));
    document.documentElement.style.setProperty('--chat-wallpaper-opacity', value);
    localStorage.setItem('chatWallpaperOpacity', String(value));
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('chatWallpaperOpacity', value);
    }
}

async function setChatWallpaperBlur(blur) {
    const value = Math.max(0, Number(blur) || 0);
    document.documentElement.style.setProperty('--chat-wallpaper-blur', `${value}px`);
    localStorage.setItem('chatWallpaperBlur', String(value));
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('chatWallpaperBlur', value);
    }
}

function hexToRgb(hex) {
    const value = String(hex || '').trim().replace('#', '');
    if (!value) return null;
    if (value.length === 3) {
        const r = parseInt(value[0] + value[0], 16);
        const g = parseInt(value[1] + value[1], 16);
        const b = parseInt(value[2] + value[2], 16);
        return { r, g, b };
    }
    if (value.length === 6) {
        const r = parseInt(value.slice(0, 2), 16);
        const g = parseInt(value.slice(2, 4), 16);
        const b = parseInt(value.slice(4, 6), 16);
        return { r, g, b };
    }
    return null;
}

function getContrastColor(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return '#ffffff';
    const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
    return luminance > 0.6 ? '#111111' : '#ffffff';
}

async function setMessageBubbleColors({ sent, received } = {}) {
    const updates = [];
    if (sent) {
        document.documentElement.style.setProperty('--color-msg-sent', sent);
        document.documentElement.style.setProperty('--color-msg-sent-text', getContrastColor(sent));
        localStorage.setItem('messageSentColor', sent);
        if (window.electronAPI?.store) {
            updates.push(window.electronAPI.store.set('messageSentColor', sent));
        }
    }
    if (received) {
        document.documentElement.style.setProperty('--color-msg-received', received);
        document.documentElement.style.setProperty('--color-msg-received-text', getContrastColor(received));
        localStorage.setItem('messageReceivedColor', received);
        if (window.electronAPI?.store) {
            updates.push(window.electronAPI.store.set('messageReceivedColor', received));
        }
    }
    if (updates.length) {
        await Promise.all(updates);
    }
}

async function setMessageBubbleStyle(style) {
    const next = style === 'flat' ? 'flat' : 'bubble';
    if (document.body) {
        document.body.classList.toggle('bubble-style-flat', next === 'flat');
    }
    localStorage.setItem('messageBubbleStyle', next);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('messageBubbleStyle', next);
    }
}

async function setMessageBubbleSize(size) {
    const config = messageBubbleSizeMap[size] || messageBubbleSizeMap.comfortable;
    document.documentElement.style.setProperty('--message-bubble-padding-y', config.paddingY);
    document.documentElement.style.setProperty('--message-bubble-padding-x', config.paddingX);
    document.documentElement.style.setProperty('--message-text-size', config.fontSize);
    localStorage.setItem('messageBubbleSize', size);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('messageBubbleSize', size);
    }
}

function parseTimeToMinutes(timeStr) {
    const [h, m] = (timeStr || '00:00').split(':').map(v => parseInt(v, 10));
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function isWithinSchedule(start, end) {
    const now = new Date();
    const current = now.getHours() * 60 + now.getMinutes();
    const startMin = parseTimeToMinutes(start);
    const endMin = parseTimeToMinutes(end);
    if (startMin === endMin) return false;
    if (startMin < endMin) {
        return current >= startMin && current < endMin;
    }
    return current >= startMin || current < endMin;
}

function getSystemTheme() {
    if (!systemMedia) return 'light';
    return systemMedia.matches ? 'dark' : 'light';
}

async function applyThemePolicy() {
    if (themePolicy.scheduleEnabled) {
        const useNight = isWithinSchedule(themePolicy.scheduleStart, themePolicy.scheduleEnd);
        const nextTheme = useNight ? themePolicy.nightTheme : themePolicy.dayTheme;
        await setTheme(nextTheme, { persist: false });
        return;
    }
    if (themePolicy.useSystem) {
        const sysTheme = getSystemTheme();
        await setTheme(sysTheme, { persist: false });
        return;
    }
    await setTheme(themePolicy.manualTheme, { persist: false });
}

function getMillisecondsUntilNextScheduleBoundary(start, end) {
    const now = new Date();
    const boundaries = [start, end].map((value) => {
        const minutes = parseTimeToMinutes(value);
        const boundary = new Date(now);
        boundary.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
        if (boundary.getTime() <= now.getTime()) boundary.setDate(boundary.getDate() + 1);
        return boundary.getTime();
    });
    return Math.max(250, Math.min(...boundaries) - now.getTime() + 250);
}

function startThemeScheduleTimer() {
    if (scheduleTimer) clearTimeout(scheduleTimer);
    scheduleTimer = null;
    if (themePolicy.scheduleEnabled) {
        const delay = getMillisecondsUntilNextScheduleBoundary(
            themePolicy.scheduleStart,
            themePolicy.scheduleEnd
        );
        scheduleTimer = setTimeout(async () => {
            await applyThemePolicy();
            startThemeScheduleTimer();
        }, delay);
    }
}

function setupSystemThemeListener() {
    if (systemMedia) {
        systemMedia.removeEventListener?.('change', applyThemePolicy);
    }
    systemMedia = window.matchMedia?.('(prefers-color-scheme: dark)') || null;
    if (systemMedia) {
        systemMedia.addEventListener?.('change', () => applyThemePolicy());
    }
}

async function setThemeSchedule(settings) {
    const preserveCurrentTheme = settings?.preserveCurrentTheme === true;
    themePolicy.scheduleEnabled = !!settings?.enabled;
    themePolicy.scheduleStart = settings?.start || themePolicy.scheduleStart;
    themePolicy.scheduleEnd = settings?.end || themePolicy.scheduleEnd;
    themePolicy.dayTheme = settings?.dayTheme || themePolicy.dayTheme;
    themePolicy.nightTheme = settings?.nightTheme || themePolicy.nightTheme;

    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('themeScheduleEnabled', themePolicy.scheduleEnabled);
        await window.electronAPI.store.set('themeScheduleStart', themePolicy.scheduleStart);
        await window.electronAPI.store.set('themeScheduleEnd', themePolicy.scheduleEnd);
        await window.electronAPI.store.set('themeScheduleDayTheme', themePolicy.dayTheme);
        await window.electronAPI.store.set('themeScheduleNightTheme', themePolicy.nightTheme);
    }
    startThemeScheduleTimer();
    if (!preserveCurrentTheme || !themePolicy.scheduleEnabled) {
        await applyThemePolicy();
    }
}

async function setSystemThemeEnabled(enabled) {
    themePolicy.useSystem = !!enabled;
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('themeUseSystem', themePolicy.useSystem);
    }
    setupSystemThemeListener();
    await applyThemePolicy();
}

// Set rounded bubbles
async function setRoundedBubbles(enabled) {
    const radius = enabled ? '18px' : '4px';
    document.documentElement.style.setProperty('--message-border-radius', radius);
    
    localStorage.setItem('roundedBubbles', enabled);
    if (window.electronAPI?.store) {
        await window.electronAPI.store.set('roundedBubbles', enabled);
    }
}

// Toggle between themes
function toggleTheme() {
    getCurrentTheme().then(currentTheme => {
        const currentIndex = themes.indexOf(currentTheme);
        const nextIndex = (currentIndex + 1) % themes.length;
        setTheme(themes[nextIndex]);
    });
}

// Cycle through themes
function cycleTheme() {
    toggleTheme();
}

// Update theme toggle buttons/radios
function updateThemeToggles(themeName) {
    // Update radio buttons
    const radios = document.querySelectorAll('input[name="theme"]');
    radios.forEach(radio => {
        radio.checked = radio.value === themeName;
    });

    // Update theme cards
    const cards = document.querySelectorAll('.theme-card');
    cards.forEach(card => {
        const isActive = card.dataset.theme === themeName;
        card.classList.toggle('active', isActive);
    });

    // Update quick toggle button
    const quickToggle = document.getElementById('quick-theme-toggle');
    if (quickToggle) {
        quickToggle.dataset.theme = themeName;
        
        // Update icon
        const icons = quickToggle.querySelectorAll('.theme-icon');
        icons.forEach(icon => {
            icon.classList.add('hidden');
            if (icon.classList.contains(`icon-${themeName}`)) {
                icon.classList.remove('hidden');
            }
        });
    }
}

// Initialize theme
async function initTheme() {
    // Get saved theme from electron store first
    let savedTheme = 'dark';
    let savedFontSize = 'medium';
    let savedRoundedBubbles = true;
    let savedFontFamily = 'system';
    let savedLineHeight = '1.5';
    let savedListDensity = 'comfortable';
    let savedUiDensity = 'comfortable';
    let savedCornerStyle = 'soft';
    let savedMotionIntensity = 'full';
    let savedScrollbarStyle = 'default';
    let savedCodeBlockTheme = 'graphite';
    let savedIconStyle = 'regular';
    let savedColorVisionMode = 'off';
    let savedHighContrast = false;
    let savedIconSet = 'round';
    let savedWallpaper = '';
    let savedWallpaperOpacity = 0;
    let savedWallpaperBlur = 0;
    let savedThemeUseSystem = false;
    let savedScheduleEnabled = false;
    let savedScheduleStart = '22:00';
    let savedScheduleEnd = '07:00';
    let savedScheduleDay = 'light';
    let savedScheduleNight = 'dark';
    let savedMessageBubbleStyle = 'bubble';
    let savedMessageBubbleSize = 'comfortable';
    let savedMessageSentColor = '';
    let savedMessageReceivedColor = '';
    
    if (window.electronAPI?.store) {
        savedTheme = await window.electronAPI.store.get('theme') || 'dark';
        savedFontSize = await window.electronAPI.store.get('fontSize') || 'medium';
        savedRoundedBubbles = await window.electronAPI.store.get('roundedBubbles');
        if (savedRoundedBubbles === undefined) savedRoundedBubbles = true;
        savedFontFamily = await window.electronAPI.store.get('fontFamily') || 'system';
        savedLineHeight = await window.electronAPI.store.get('lineHeight') || '1.5';
        savedListDensity = await window.electronAPI.store.get('listDensity') || 'comfortable';
        savedUiDensity = await window.electronAPI.store.get('uiDensity') || 'comfortable';
        savedCornerStyle = await window.electronAPI.store.get('cornerStyle') || 'soft';
        savedMotionIntensity = await window.electronAPI.store.get('motionIntensity') || 'full';
        savedScrollbarStyle = await window.electronAPI.store.get('scrollbarStyle') || 'default';
        savedCodeBlockTheme = await window.electronAPI.store.get('codeBlockTheme') || 'graphite';
        savedIconStyle = await window.electronAPI.store.get('iconStyle') || 'regular';
        savedColorVisionMode = await window.electronAPI.store.get('colorVisionMode') || 'off';
        savedHighContrast = await window.electronAPI.store.get('highContrast') || false;
        savedIconSet = await window.electronAPI.store.get('iconSet') || 'round';
        savedWallpaper = await window.electronAPI.store.get('chatWallpaper') || '';
        savedWallpaperOpacity = await window.electronAPI.store.get('chatWallpaperOpacity');
        savedWallpaperBlur = await window.electronAPI.store.get('chatWallpaperBlur');
        savedThemeUseSystem = await window.electronAPI.store.get('themeUseSystem') || false;
        savedScheduleEnabled = await window.electronAPI.store.get('themeScheduleEnabled') || false;
        savedScheduleStart = await window.electronAPI.store.get('themeScheduleStart') || '22:00';
        savedScheduleEnd = await window.electronAPI.store.get('themeScheduleEnd') || '07:00';
        savedScheduleDay = await window.electronAPI.store.get('themeScheduleDayTheme') || 'light';
        savedScheduleNight = await window.electronAPI.store.get('themeScheduleNightTheme') || 'dark';
        savedMessageBubbleStyle = await window.electronAPI.store.get('messageBubbleStyle') || 'bubble';
        savedMessageBubbleSize = await window.electronAPI.store.get('messageBubbleSize') || 'comfortable';
        savedMessageSentColor = await window.electronAPI.store.get('messageSentColor') || '';
        savedMessageReceivedColor = await window.electronAPI.store.get('messageReceivedColor') || '';
    } else {
        savedTheme = localStorage.getItem('theme') || 'dark';
        savedFontSize = localStorage.getItem('fontSize') || 'medium';
        savedRoundedBubbles = localStorage.getItem('roundedBubbles') !== 'false';
        savedFontFamily = localStorage.getItem('fontFamily') || 'system';
        savedLineHeight = localStorage.getItem('lineHeight') || '1.5';
        savedListDensity = localStorage.getItem('listDensity') || 'comfortable';
        savedUiDensity = localStorage.getItem('uiDensity') || 'comfortable';
        savedCornerStyle = localStorage.getItem('cornerStyle') || 'soft';
        savedMotionIntensity = localStorage.getItem('motionIntensity') || 'full';
        savedScrollbarStyle = localStorage.getItem('scrollbarStyle') || 'default';
        savedCodeBlockTheme = localStorage.getItem('codeBlockTheme') || 'graphite';
        savedIconStyle = localStorage.getItem('iconStyle') || 'regular';
        savedColorVisionMode = localStorage.getItem('colorVisionMode') || 'off';
        savedHighContrast = localStorage.getItem('highContrast') === 'true';
        savedIconSet = localStorage.getItem('iconSet') || 'round';
        savedWallpaper = localStorage.getItem('chatWallpaper') || '';
        savedWallpaperOpacity = parseFloat(localStorage.getItem('chatWallpaperOpacity') || '0');
        savedWallpaperBlur = parseFloat(localStorage.getItem('chatWallpaperBlur') || '0');
        savedMessageBubbleStyle = localStorage.getItem('messageBubbleStyle') || 'bubble';
        savedMessageBubbleSize = localStorage.getItem('messageBubbleSize') || 'comfortable';
        savedMessageSentColor = localStorage.getItem('messageSentColor') || '';
        savedMessageReceivedColor = localStorage.getItem('messageReceivedColor') || '';
    }

    // Apply saved settings
    themePolicy.manualTheme = savedTheme;
    await setFontSize(savedFontSize);
    await setRoundedBubbles(savedRoundedBubbles);
    await setFontFamily(savedFontFamily);
    await setLineHeight(savedLineHeight);
    await setListDensity(savedListDensity);
    await setUiDensity(savedUiDensity);
    await setCornerStyle(savedCornerStyle);
    await setMotionIntensity(savedMotionIntensity);
    await setScrollbarStyle(savedScrollbarStyle);
    await setIconStyle(savedIconStyle);
    await setIconSet(savedIconSet);
    await setCodeBlockTheme(savedCodeBlockTheme);
    await setColorVisionMode(savedColorVisionMode);
    await setHighContrast(savedHighContrast);
    await setChatWallpaper(savedWallpaper);
    await setChatWallpaperOpacity(savedWallpaperOpacity || 0);
    await setChatWallpaperBlur(savedWallpaperBlur || 0);
    await setMessageBubbleStyle(savedMessageBubbleStyle);
    await setMessageBubbleSize(savedMessageBubbleSize);
    if (savedMessageSentColor || savedMessageReceivedColor) {
        await setMessageBubbleColors({
            sent: savedMessageSentColor || null,
            received: savedMessageReceivedColor || null
        });
    }

    themePolicy.useSystem = savedThemeUseSystem;
    themePolicy.scheduleEnabled = savedScheduleEnabled;
    themePolicy.scheduleStart = savedScheduleStart;
    themePolicy.scheduleEnd = savedScheduleEnd;
    themePolicy.dayTheme = savedScheduleDay;
    themePolicy.nightTheme = savedScheduleNight;
    setupSystemThemeListener();
    startThemeScheduleTimer();
    await applyThemePolicy();

    // Setup theme toggle listeners
    setupThemeListeners();
}

// Setup theme listeners
function setupThemeListeners() {
    // Radio button listeners
    const radios = document.querySelectorAll('input[name="theme"]');
    radios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            if (e.target.checked) {
                setTheme(e.target.value);
            }
        });
    });

    // Theme card listeners
    const cards = document.querySelectorAll('.theme-card');
    cards.forEach(card => {
        card.addEventListener('click', () => {
            const theme = card.dataset.theme;
            if (theme) {
                setTheme(theme);
            }
        });
    });

    // Quick toggle button
    const quickToggle = document.getElementById('quick-theme-toggle');
    if (quickToggle) {
        quickToggle.addEventListener('click', cycleTheme);
    }

    // Keyboard shortcut (Ctrl/Cmd + Shift + T)
    document.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'T') {
            e.preventDefault();
            cycleTheme();
        }
    });
}

// Get theme colors for JavaScript use
function getThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    return {
        bgPrimary: styles.getPropertyValue('--bg-primary').trim(),
        bgSecondary: styles.getPropertyValue('--bg-secondary').trim(),
        bgTertiary: styles.getPropertyValue('--bg-tertiary').trim(),
        textPrimary: styles.getPropertyValue('--text-primary').trim(),
        textSecondary: styles.getPropertyValue('--text-secondary').trim(),
        accent: styles.getPropertyValue('--accent-primary').trim(),
        accentHover: styles.getPropertyValue('--accent-hover').trim(),
        border: styles.getPropertyValue('--border-color').trim(),
        success: styles.getPropertyValue('--success').trim(),
        warning: styles.getPropertyValue('--warning').trim(),
        danger: styles.getPropertyValue('--danger').trim()
    };
}

// Check if dark mode
function isDarkMode() {
    const theme = getCurrentTheme();
    return ['dark', 'purple', 'midnight', 'carbon', 'alloy', 'slate'].includes(theme);
}

// Export functions
window.themeManager = {
    themes,
    fontSizes,
    fontFamilyMap,
    getCurrentTheme,
    setTheme,
    setFontSize,
    setFontFamily,
    setLineHeight,
    setListDensity,
    setUiDensity,
    setCornerStyle,
    setMotionIntensity,
    setScrollbarStyle,
    setIconStyle,
    setIconSet,
    setCodeBlockTheme,
    setColorVisionMode,
    setHighContrast,
    setChatWallpaper,
    setChatWallpaperOpacity,
    setChatWallpaperBlur,
    setMessageBubbleStyle,
    setMessageBubbleSize,
    setMessageBubbleColors,
    setThemeSchedule,
    setSystemThemeEnabled,
    setRoundedBubbles,
    toggleTheme,
    cycleTheme,
    initTheme,
    getThemeColors,
    isDarkMode
};

// Auto-initialize if DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initTheme);
} else {
    window.__aethroThemeReady = initTheme().catch((error) => {
        console.error('Theme init failed:', error);
    });
}
