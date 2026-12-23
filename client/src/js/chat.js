// Chat.js - Main Chat Logic

const API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;
const API_BASE_URL = API_URL.replace(/\/api\/?$/, '');
const SERVER_IMAGE_FILE_PATTERN = /\.(png|jpe?g|webp|gif|svg)$/i;
const SERVER_ASSET_DIR_PATTERN = '(avatars|media|uploads|files|banners|badges|stickers|emojis)';
const MESSAGE_UNDO_MINUTES = 5;
const STRUCTURED_SHARE_PREFIX = '[[chat-share]]';
const PROFILE_ACHIEVEMENTS_ENABLED = false;
const PANEL_RESIZE_STORE_KEYS = Object.freeze({
    sidebar: 'chatSidebarWidth',
    server: 'serverSidebarWidth',
    info: 'chatInfoPanelWidth'
});
const PANEL_RESIZE_DEFAULTS = Object.freeze({
    sidebar: 320,
    server: 280,
    info: 320
});
const PANEL_RESIZE_LIMITS = Object.freeze({
    sidebar: { min: 250, max: 460 },
    server: { min: 200, max: 460 },
    info: { min: 280, max: 520 }
});
const PANEL_RESIZE_HANDLE_WIDTH = 10;
const PANEL_RESIZE_MIN_CHAT_WIDTH = 420;
const PANEL_RESIZE_ABSOLUTE_MIN = 180;
const PANEL_RESIZE_KEYBOARD_STEP = 24;
const PROFILE_LINK_ICONS = Object.freeze({
    website: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
    github: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.88c-2.78.6-3.37-1.18-3.37-1.18-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.64-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.64 0 0 .84-.27 2.75 1.02A9.6 9.6 0 0 1 12 6.82a9.6 9.6 0 0 1 2.5.34c1.91-1.29 2.75-1.02 2.75-1.02.55 1.37.2 2.39.1 2.64.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.86V21c0 .27.18.58.69.48A10 10 0 0 0 12 2z"/></svg>',
    discord: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 7a12 12 0 0 1 8 0l2 3a14 14 0 0 1 1 7c-2 2-4 3-6 3l-1-2-1 2c-2 0-4-1-6-3a14 14 0 0 1 1-7l2-3z"/><circle cx="9.5" cy="13" r="1" fill="currentColor"/><circle cx="14.5" cy="13" r="1" fill="currentColor"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M5 4l14 16M19 4 5 20"/></svg>',
    instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>',
    youtube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor"/></svg>',
    tiktok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 4v11a4 4 0 1 1-4-4M14 4c1 3 3 4 6 4"/></svg>',
    twitch: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 3h17v12l-5 5h-4l-3 2v-2H4z"/><path d="M10 8v5M15 8v5"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10v7M8 7v.01M12 17v-4a3 3 0 0 1 6 0v4M12 10v7"/></svg>',
    steam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="16" cy="8" r="4"/><circle cx="6" cy="17" r="3"/><path d="m8.5 15.5 4.5-3M3 14l3 3 4 1"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M14 8h4V3h-4c-4 0-6 2-6 6v3H5v5h3v7h5v-7h4l1-5h-5V9c0-.7.3-1 1-1z"/></svg>',
    reddit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="14" r="7"/><circle cx="9" cy="13" r="1" fill="currentColor"/><circle cx="15" cy="13" r="1" fill="currentColor"/><path d="M9 17c2 1 4 1 6 0M13 7l1-4 4 1"/></svg>',
    spotify: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M7 10c4-1 8-.6 11 1M8 14c3-.7 6-.4 9 .7M9 17c2-.4 4-.2 6 .5"/></svg>',
    social: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l2-2"/></svg>'
});

function idsMatch(a, b) {
    if (a === null || a === undefined || b === null || b === undefined) return false;
    return String(a) === String(b);
}

function revealWebApp() {
    document.documentElement.classList.remove('web-session-pending');
}

async function clearWebSessionAndRedirect() {
    document.documentElement.classList.add('web-session-pending');
    try {
        await window.electronAPI.store.delete('token');
        await window.electronAPI.store.delete('refreshToken');
        await window.electronAPI.store.delete('user');
    } catch (_error) {
        // Navigation is still the safest fallback when browser storage is unavailable.
    }
    window.location.replace('/login');
}

async function validateWebSessionBeforeReveal() {
    if (window.location.protocol === 'file:') return true;

    const storedToken = await window.electronAPI.store.get('token');
    const storedUser = await window.electronAPI.store.get('user');
    if (!storedToken || !storedUser) {
        await clearWebSessionAndRedirect();
        return false;
    }

    const requestProfile = (token) => fetch(`${API_URL}/users/me`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store'
    });

    try {
        let token = storedToken;
        let response = await requestProfile(token);

        let refreshFailedTemporarily = false;
        if ((response.status === 401 || response.status === 403) && window.socketManager?.refreshToken) {
            const refreshedToken = await window.socketManager.refreshToken();
            if (refreshedToken) {
                token = refreshedToken;
                response = await requestProfile(token);
            } else if (window.socketManager.lastRefreshFailure?.definitive === false) {
                refreshFailedTemporarily = true;
            }
        }

        if (response.status === 401 || response.status === 403) {
            if (refreshFailedTemporarily) {
                revealWebApp();
                return true;
            }
            await clearWebSessionAndRedirect();
            return false;
        }

        if (response.ok) {
            const data = await response.json();
            if (data.success && data.data) {
                currentUser = normalizeUserMediaFields(data.data);
                await window.electronAPI.store.set('user', currentUser);
                window.currentUser = currentUser;
            }
        }
    } catch (error) {
        // A temporary network failure should not erase a valid offline session.
        console.warn('Web session validation deferred:', error.message);
    }

    revealWebApp();
    return true;
}

function getMessageSenderId(message = {}) {
    return message.senderId ?? message.sender_id ?? message.sender?.id ?? message.sender?.userId;
}

// Check if a deleted message can still be undone
function canUndoMessage(message, deletedAt) {
    if (!message || !deletedAt) return false;
    if (!message.isMine && !idsMatch(getMessageSenderId(message), currentUser?.id)) return false;
    
    const deleteTime = new Date(deletedAt).getTime();
    const now = Date.now();
    const undoWindowMs = MESSAGE_UNDO_MINUTES * 60 * 1000;
    
    return (now - deleteTime) < undoWindowMs;
}

// State
// ---- In-app confirm dialog --------------------------------------------------------
// Promise-based replacement for window.confirm() that follows the theme.
function appConfirm({ title = 'Emin misin?', message = '', confirmLabel = 'Onayla', cancelLabel = 'İptal', danger = true } = {}) {
    const modal = document.getElementById('app-confirm-modal');
    if (!modal) return Promise.resolve(window.confirm(message || title));
    const ok = document.getElementById('app-confirm-ok');
    const cancel = document.getElementById('app-confirm-cancel');
    document.getElementById('app-confirm-title').textContent = title;
    document.getElementById('app-confirm-message').textContent = message;
    ok.textContent = confirmLabel;
    cancel.textContent = cancelLabel;
    ok.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;
    modal.classList.toggle('is-danger', danger);
    modal.classList.remove('hidden');
    const previousFocus = document.activeElement;
    setTimeout(() => (danger ? cancel : ok).focus(), 30);

    return new Promise((resolve) => {
        const finish = (result) => {
            modal.classList.add('hidden');
            ok.removeEventListener('click', onOk);
            modal.querySelectorAll('[data-confirm-cancel]').forEach((el) => el.removeEventListener('click', onCancel));
            document.removeEventListener('keydown', onKey, true);
            previousFocus?.focus?.();
            resolve(result);
        };
        const onOk = () => finish(true);
        const onCancel = () => finish(false);
        const onKey = (event) => {
            if (event.key === 'Escape') { event.stopPropagation(); finish(false); }
            if (event.key === 'Enter' && document.activeElement === ok) { event.preventDefault(); finish(true); }
        };
        ok.addEventListener('click', onOk);
        modal.querySelectorAll('[data-confirm-cancel]').forEach((el) => el.addEventListener('click', onCancel));
        document.addEventListener('keydown', onKey, true);
    });
}
window.appConfirm = appConfirm;

// Any avatar that fails to load falls back to the default picture instead of its alt text.
document.addEventListener('error', (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.avatarFallback) return;
    const hint = `${img.id} ${img.className} ${img.alt}`.toLowerCase();
    if (!hint.includes('avatar')) return;
    img.dataset.avatarFallback = '1';
    img.src = '../../assets/images/default-avatar.svg';
}, true);

let currentUser = null;
let currentConversation = null;
let conversations = [];
let typingTimeout = null;
let friendsCache = [];
let contactTagsCache = [];
let newChatMode = 'chat';
let pendingExternalLink = null;
let editingContactId = null;
let voiceRecorder = null;
let voiceRecordingChunks = [];
let isVoiceRecording = false;
let voiceRecordingStartedAt = null;
let voiceRecordingTimer = null;
let conversationWallpapers = {};
let pendingWallpaperConversationId = null;
let interactionAssets = {
    emojis: [],
    stickers: [],
    stickerPacks: []
};
let interactionAssetsLoaded = false;
let interactionAssetsLoadPromise = null;
let customEmojiLookup = new Map();
let activeExpressionTab = 'emoji';
let chatFileDragDepth = 0;
let activeSharePickerMode = null;
let sharedDateReminders = [];
let reminderMonitorHandle = null;
let panelWidths = { ...PANEL_RESIZE_DEFAULTS };
let activePanelResize = null;
let panelResizeListenersBound = false;
let currentProfileUserId = null;
let currentProfileData = null;
let miniProfileActiveUserId = null;
const profileDataCache = new Map();

// Admin state
let isAdmin = false;
let adminCommands = [];

// Gizli (tek görüntülemelik) mesaj durumu — metin sadece bellekte tutulur, DOM/DB'ye yazılmaz
const secretMessageStore = new Map(); // secretId -> { text, durationSeconds, conversationId, viewed }
const secretMessageTimers = new Map(); // secretId -> timeoutId

// Lazy loading state
let isLoadingMessages = false;
let hasMoreMessages = true;
let oldestMessageId = null;
const MESSAGES_PER_PAGE = 10;

// Pickers
let emojiPicker = null;
let gifPicker = null;
let stickerPicker = null;

// DOM Elements
const chatList = document.getElementById('chat-list');
const chatItemsContainer = document.getElementById('chat-items');
const groupList = document.getElementById('group-list');
const groupItemsContainer = document.getElementById('group-items');
const contactList = document.getElementById('contact-list');
const chatArea = document.getElementById('chat-area');
const chatEmpty = document.getElementById('chat-empty');
const chatActive = document.getElementById('chat-active');
const chatMessages = document.getElementById('chat-messages');
const chatDropzone = document.getElementById('chat-dropzone');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const typingIndicator = document.getElementById('typing-indicator');

function getAppContainerElement() {
    return document.querySelector('.app-container');
}

function getPanelResizeHandle(panelName) {
    return document.getElementById(panelName === 'info' ? 'info-panel-resizer' : 'sidebar-resizer');
}

// The left panel keeps one width for chats and another for servers.
function activeSidebarPanel() {
    return document.getElementById('chat-sidebar')?.classList.contains('is-server-mode') ? 'server' : 'sidebar';
}

function isDesktopResizableLayout() {
    return window.innerWidth > 720;
}

function isInfoPanelCurrentlyVisible() {
    const infoPanel = document.getElementById('info-panel');
    return Boolean(infoPanel) && !infoPanel.classList.contains('hidden') && isDesktopResizableLayout();
}

// Servers show their icon rail (72px) next to the channels unless it is docked.
function getPanelResizeMinWidth(panelName) {
    const railVisible = panelName === 'server' && !document.documentElement.classList.contains('server-dock-on');
    return PANEL_RESIZE_LIMITS[panelName].min + (railVisible ? 72 : 0);
}

function getPanelResizeMaxWidth(panelName) {
    const container = getAppContainerElement();
    const containerWidth = container?.clientWidth || window.innerWidth || 0;
    const otherPanelWidth = panelName === 'info'
        ? panelWidths[activeSidebarPanel()]
        : (isInfoPanelCurrentlyVisible() ? panelWidths.info : 0);
    const visibleHandleCount = isInfoPanelCurrentlyVisible() ? 2 : 1;
    const availableWidth = containerWidth
        - otherPanelWidth
        - (visibleHandleCount * PANEL_RESIZE_HANDLE_WIDTH)
        - PANEL_RESIZE_MIN_CHAT_WIDTH;

    return Math.min(
        PANEL_RESIZE_LIMITS[panelName].max,
        Math.max(PANEL_RESIZE_ABSOLUTE_MIN, availableWidth)
    );
}

function clampPanelWidth(panelName, width) {
    const maxWidth = getPanelResizeMaxWidth(panelName);
    const minWidth = Math.min(getPanelResizeMinWidth(panelName), maxWidth);
    const numericWidth = Number.isFinite(Number(width)) ? Number(width) : PANEL_RESIZE_DEFAULTS[panelName];

    return Math.round(Math.min(Math.max(numericWidth, minWidth), maxWidth));
}

function updatePanelResizeAria(panelName) {
    const handle = getPanelResizeHandle(panelName);
    if (!handle) return;

    const maxWidth = getPanelResizeMaxWidth(panelName);
    const minWidth = Math.min(getPanelResizeMinWidth(panelName), maxWidth);
    handle.setAttribute('aria-valuemin', String(Math.round(minWidth)));
    handle.setAttribute('aria-valuemax', String(Math.round(maxWidth)));
    handle.setAttribute('aria-valuenow', String(Math.round(panelWidths[panelName])));
}

function applyPanelWidths() {
    const sidebarPanel = activeSidebarPanel();
    panelWidths[sidebarPanel] = clampPanelWidth(sidebarPanel, panelWidths[sidebarPanel]);
    panelWidths.info = clampPanelWidth('info', panelWidths.info);

    document.documentElement.style.setProperty('--sidebar-width', `${panelWidths[sidebarPanel]}px`);
    document.documentElement.style.setProperty('--info-panel-width', `${panelWidths.info}px`);

    updatePanelResizeAria(sidebarPanel);
    updatePanelResizeAria('info');
}

async function loadStoredPanelWidths() {
    const store = window.electronAPI?.store;
    if (!store?.get) return;

    try {
        await Promise.all(Object.entries(PANEL_RESIZE_STORE_KEYS).map(async ([panelName, key]) => {
            const width = Number(await store.get(key));
            if (width > 0) panelWidths[panelName] = width;
        }));
    } catch (error) {
        console.warn('Panel widths could not be restored:', error);
    }
}

async function savePanelWidth(panelName) {
    const store = window.electronAPI?.store;
    if (!store?.set) return;

    try {
        await store.set(PANEL_RESIZE_STORE_KEYS[panelName], panelWidths[panelName]);
    } catch (error) {
        console.warn(`Panel width could not be saved for ${panelName}:`, error);
    }
}

function updatePanelResizeHandleState() {
    const sidebarHandle = getPanelResizeHandle('sidebar');
    const infoHandle = getPanelResizeHandle('info');
    const isDesktop = isDesktopResizableLayout();
    const infoVisible = isInfoPanelCurrentlyVisible();

    sidebarHandle?.classList.toggle('hidden', !isDesktop);
    infoHandle?.classList.toggle('hidden', !isDesktop || !infoVisible);

    if (!isDesktop && activePanelResize) {
        stopPanelResize();
    }
    if (!infoVisible && activePanelResize?.panelName === 'info') {
        stopPanelResize();
    }
}

function resetPanelWidth(panelName) {
    panelWidths[panelName] = PANEL_RESIZE_DEFAULTS[panelName];
    applyPanelWidths();
    void savePanelWidth(panelName);
}

function adjustPanelWidthFromKeyboard(panelName, movementDirection) {
    const widthDelta = panelName === 'info'
        ? movementDirection * -PANEL_RESIZE_KEYBOARD_STEP
        : movementDirection * PANEL_RESIZE_KEYBOARD_STEP;

    panelWidths[panelName] = clampPanelWidth(panelName, panelWidths[panelName] + widthDelta);
    applyPanelWidths();
    void savePanelWidth(panelName);
}

function handlePanelResizeKeydown(event, panelName) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        return;
    }

    event.preventDefault();

    if (event.key === 'Home') {
        panelWidths[panelName] = clampPanelWidth(panelName, getPanelResizeMinWidth(panelName));
    } else if (event.key === 'End') {
        panelWidths[panelName] = clampPanelWidth(panelName, getPanelResizeMaxWidth(panelName));
    } else {
        adjustPanelWidthFromKeyboard(panelName, event.key === 'ArrowRight' ? 1 : -1);
        return;
    }

    applyPanelWidths();
    void savePanelWidth(panelName);
}

function startPanelResize(event, panelName) {
    if (!isDesktopResizableLayout()) return;
    if (event.button !== undefined && event.button !== 0) return;

    const container = getAppContainerElement();
    const handle = getPanelResizeHandle(panelName);
    if (!container || !handle) return;

    event.preventDefault();

    activePanelResize = {
        panelName,
        startX: event.clientX,
        startWidth: panelWidths[panelName]
    };

    container.classList.add('panel-resizing');
    handle.classList.add('dragging');
}

function handlePanelResizeMove(event) {
    if (!activePanelResize) return;

    const deltaX = event.clientX - activePanelResize.startX;
    const nextWidth = activePanelResize.panelName === 'info'
        ? activePanelResize.startWidth - deltaX
        : activePanelResize.startWidth + deltaX;

    panelWidths[activePanelResize.panelName] = clampPanelWidth(activePanelResize.panelName, nextWidth);
    applyPanelWidths();
}

function stopPanelResize() {
    if (!activePanelResize) return;

    const container = getAppContainerElement();
    const panelName = activePanelResize.panelName;
    getPanelResizeHandle(panelName)?.classList.remove('dragging');
    container?.classList.remove('panel-resizing');
    activePanelResize = null;
    void savePanelWidth(panelName);
}

function setupPanelResizeEventListeners() {
    if (panelResizeListenersBound) return;
    panelResizeListenersBound = true;

    ['sidebar', 'info'].forEach((panelName) => {
        const handle = getPanelResizeHandle(panelName);
        if (!handle) return;

        const target = () => (panelName === 'info' ? 'info' : activeSidebarPanel());
        handle.addEventListener('pointerdown', (event) => startPanelResize(event, target()));
        handle.addEventListener('dblclick', () => resetPanelWidth(target()));
        handle.addEventListener('keydown', (event) => handlePanelResizeKeydown(event, target()));
    });

    document.addEventListener('pointermove', handlePanelResizeMove);
    document.addEventListener('pointerup', stopPanelResize);
    document.addEventListener('pointercancel', stopPanelResize);
    window.addEventListener('resize', () => {
        stopPanelResize();
        applyPanelWidths();
        updatePanelResizeHandleState();
    });
}

async function initializeResizablePanels() {
    setupPanelResizeEventListeners();
    await loadStoredPanelWidths();
    applyPanelWidths();
    updatePanelResizeHandleState();
}

// Initialize
async function init() {
    console.log('Chat.js init() called');
    try {
        if (!(await validateWebSessionBeforeReveal())) return;

        // Setup event listeners FIRST (before any async operations)
        console.log('Setting up event listeners...');
        setupEventListeners();
        console.log('Event listeners setup complete');
        
        // Listen for notification clicks
        window.electronAPI.on('notification-clicked', (data) => {
            if (data?.conversationId) {
                openConversation(data.conversationId);
            }
        });
        
        // Get user from store
        currentUser = await window.electronAPI.store.get('user');
        console.log('Current user:', currentUser);
        if (!currentUser) {
            window.electronAPI.navigate('login');
            return;
        }
        currentUser = normalizeUserMediaFields(currentUser);
        await window.electronAPI.store.set('user', currentUser);
        window.currentUser = currentUser;

        await initializeResizablePanels();

        await initializeSharedDateReminders();

        await loadConversationWallpapers();

        // Update UI with user info
        updateUserProfile();

        await loadInteractionAssets();

        // Initialize pickers
        initializePickers();

        // Connect socket
        try {
            console.log('Connecting socket...');
            // Setup socket listeners FIRST (before connection)
            setupSocketListeners();
            console.log('Socket listeners setup');
            
            await window.socketManager.connect();
            console.log('Socket connected successfully');
        } catch (socketError) {
            console.error('Socket connection error:', socketError);
            // Continue without socket - basic functionality should still work
            // Listeners are already set up, they'll work when socket reconnects
        }

        // Load conversations
        try {
            console.log('Loading conversations...');
            await loadConversations();
            console.log('Conversations loaded');
        } catch (loadError) {
            console.error('Load conversations error:', loadError);
        }
        
        // Load friend requests count (for badge)
        try {
            await loadFriendRequestsCount();
            await loadFriends(); // Load friends list on init
        } catch (error) {
            console.error('Load friends error:', error);
        }

        // Load active warnings (admin modal)
        try {
            await loadUserWarnings();
        } catch (error) {
            console.error('Load warnings error:', error);
        }
        
        // Check admin status and load commands
        try {
            await checkAdminStatus();
        } catch (error) {
            console.error('Check admin status error:', error);
        }
        
        console.log('Chat initialized successfully');
    } catch (error) {
        console.error('Init error:', error);
    } finally {
        finishAppBoot();
    }
}

function finishAppBoot() {
    const themeReady = window.__aethroThemeReady || Promise.resolve();
    const timeout = new Promise((resolve) => setTimeout(resolve, 8000));
    Promise.race([themeReady.catch(() => {}), timeout]).finally(() => {
        try {
            applyPanelWidths();
        } catch (_error) {
            // The splash still closes if the saved panel width cannot be restored.
        }
        document.documentElement.classList.add('app-ready');
    });
}

// Initialize emoji, gif, sticker pickers
function initializePickers() {
    // Emoji picker
    emojiPicker = new EmojiPicker('emoji-picker', (emoji) => {
        const value = resolveEmojiInsertValue(emoji);
        insertAtCursor(messageInput, value);
        closeExpressionPicker();
    }, {
        customEmojis: interactionAssets.emojis
    });

    // GIF picker
    gifPicker = new GifPicker('gif-picker', (gifUrl) => {
        sendGifMessage(gifUrl);
        closeExpressionPicker();
    });

    // Sticker picker
    stickerPicker = new StickerPicker('sticker-picker', (sticker) => {
        sendStickerMessage(sticker);
        closeExpressionPicker();
    }, {
        customPacks: interactionAssets.stickerPacks
    });
}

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
    // Pictures that ship with the app (the bot's avatar) need no download.
    if (/^(?:\.\.\/\.\.)?\/assets\/images\//.test(value)) return `../../${value.replace(/^(?:\.\.\/)*\/?/, '')}`;
    if (/^[A-Za-z]:[\\/]/.test(value)) {
        return `file:///${value.replace(/\\/g, '/')}`;
    }

    if (value.startsWith('//')) {
        const protocolRelativePath = value.replace(/^\/+/, '');
        if (!protocolRelativePath.includes('/') || /^api\//i.test(protocolRelativePath) || /^avatars\//i.test(protocolRelativePath)) {
            const assetPath = normalizeServerAssetPath(protocolRelativePath, fallbackDir);
            return assetPath ? `${API_BASE_URL}${assetPath}` : '';
        }

        try {
            const parsed = new URL(`https:${value}`);
            if (shouldRewriteAssetHost(parsed.hostname)) {
                const assetPath = normalizeServerAssetPath(parsed.pathname, fallbackDir);
                return assetPath ? `${API_BASE_URL}${assetPath}${parsed.search || ''}` : API_BASE_URL;
            }
            return `https:${value}`;
        } catch (e) {
            const assetPath = normalizeServerAssetPath(protocolRelativePath, fallbackDir);
            return assetPath ? `${API_BASE_URL}${assetPath}` : '';
        }
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
        try {
            const parsed = new URL(value);
            if (shouldRewriteAssetHost(parsed.hostname)) {
                const assetPath = normalizeServerAssetPath(parsed.pathname, fallbackDir);
                return assetPath ? `${API_BASE_URL}${assetPath}${parsed.search || ''}` : API_BASE_URL;
            }
        } catch (e) {
            const fallbackPath = value.replace(/^https?:\/\/\.?[^/]*\/?/i, '');
            const assetPath = normalizeServerAssetPath(fallbackPath || value, fallbackDir);
            return assetPath ? `${API_BASE_URL}${assetPath}` : '';
        }
        return value;
    }

    const assetPath = normalizeServerAssetPath(value, fallbackDir);
    return assetPath ? `${API_BASE_URL}${assetPath}` : '';
}

function resolveAssetUrl(url) {
    return resolveServerAssetUrl(url);
}

function normalizeEmojiAssetEntry(item = {}) {
    return {
        ...item,
        imageUrl: item?.imageUrl ? resolveAssetUrl(item.imageUrl) : ''
    };
}

function normalizeStickerAssetEntry(item = {}) {
    return {
        ...item,
        imageUrl: item?.imageUrl ? resolveAssetUrl(item.imageUrl) : ''
    };
}

function normalizeInteractionAssets(data = {}) {
    const emojis = (Array.isArray(data.emojis) ? data.emojis : []).map(normalizeEmojiAssetEntry);
    const stickers = (Array.isArray(data.stickers) ? data.stickers : []).map(normalizeStickerAssetEntry);
    const stickerPacks = (Array.isArray(data.stickerPacks) ? data.stickerPacks : []).map((pack) => ({
        ...pack,
        stickers: (Array.isArray(pack?.stickers) ? pack.stickers : []).map(normalizeStickerAssetEntry)
    }));
    return { emojis, stickerPacks, stickers };
}

function updateInteractionAssetState(data = {}) {
    interactionAssets = normalizeInteractionAssets(data);
    customEmojiLookup = new Map(
        interactionAssets.emojis
            .filter((item) => item?.shortcode)
            .map((item) => [String(item.shortcode).toLowerCase(), item])
    );

    emojiPicker?.setCustomEmojis?.(interactionAssets.emojis);
    stickerPicker?.setCustomPacks?.(interactionAssets.stickerPacks);
}

async function loadInteractionAssets(force = false) {
    if (!force && interactionAssetsLoaded) {
        return interactionAssets;
    }
    if (!force && interactionAssetsLoadPromise) {
        return interactionAssetsLoadPromise;
    }

    interactionAssetsLoadPromise = (async () => {
        try {
            const token = await window.electronAPI.store.get('token');
            const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
            const response = await fetch(`${API_URL}/chats/assets/catalog`, {
                headers
            });
            const data = await response.json();
            if (data?.success) {
                updateInteractionAssetState(data.data);
                interactionAssetsLoaded = true;
                return interactionAssets;
            }
        } catch (error) {
            console.warn('Interaction assets load failed:', error);
        } finally {
            interactionAssetsLoadPromise = null;
        }

        updateInteractionAssetState();
        interactionAssetsLoaded = true;
        return interactionAssets;
    })();

    return interactionAssetsLoadPromise;
}

function hasUnknownCustomEmojiShortcode(content) {
    if (!content || typeof content !== 'string') return false;

    const matches = content.match(/:([a-z0-9_-]{2,32}):/gi);
    if (!matches?.length) return false;

    return matches.some((token) => {
        const shortcode = token.slice(1, -1).toLowerCase();
        return shortcode && !customEmojiLookup.has(shortcode);
    });
}

async function ensureInteractionAssetsForMessage(message) {
    const content = typeof message?.content === 'string' ? message.content : '';
    if (!hasUnknownCustomEmojiShortcode(content)) {
        return;
    }

    await loadInteractionAssets(true);
}

function resolveEmojiInsertValue(emoji) {
    if (typeof emoji === 'string') {
        return emoji;
    }

    if (!emoji || typeof emoji !== 'object') {
        return '';
    }

    if (emoji.imageUrl && emoji.shortcode) {
        return `:${emoji.shortcode}:`;
    }

    return emoji.unicode || (emoji.shortcode ? `:${emoji.shortcode}:` : '');
}

// Insert text at cursor position
function insertAtCursor(element, text) {
    if (!element) return;
    
    const start = element.selectionStart;
    const end = element.selectionEnd;
    const value = element.value;
    
    element.value = value.substring(0, start) + text + value.substring(end);
    element.selectionStart = element.selectionEnd = start + text.length;
    element.focus();
}

// Send GIF message
async function sendGifMessage(gifUrl) {
    if (!currentConversation || !gifUrl) return;
    
    // Send via socket for real-time
    if (window.socketManager?.socket) {
        window.socketManager.socket.emit('message:send', {
            conversationId: currentConversation.id,
            content: '',
            messageType: 'gif',
            fileUrl: gifUrl
        });
    }
}

// Send Sticker message
async function sendStickerMessage(sticker) {
    if (!currentConversation || !sticker) return;
    
    if (window.socketManager?.socket) {
        window.socketManager.socket.emit('message:send', {
            conversationId: currentConversation.id,
            content: sticker.emoji || sticker.name || '',
            messageType: 'sticker',
            fileUrl: sticker.imageUrl || undefined
        });
    }
}

// Update user profile in sidebar
function updateUserProfile() {
    const userAvatar = document.getElementById('user-avatar');
    const userName = document.getElementById('user-name');
    const userStatus = document.getElementById('user-status-text');

    if (userAvatar) {
        const rawAvatar = currentUser.avatarUrl || currentUser.avatar_url || currentUser.profilePicture;
        userAvatar.src = rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_AVATAR;
    }
    if (userName) {
        userName.textContent = currentUser.displayName;
        userName.classList.add('user-profile-trigger');
        userName.dataset.userId = String(currentUser?.id || '');
    }
    applyOwnStatusUi(currentUser.status || 'online');
    window.electronAPI?.store?.get('preferredStatus').then((saved) => {
        if (!['online', 'away', 'busy', 'offline'].includes(saved)) return;
        currentUser.status = saved;
        applyOwnStatusUi(saved);
        window.refreshServerMembers?.();
    }).catch(() => {});
}

const OWN_STATUS_LABELS = {
    online: 'Çevrimiçi',
    away: 'Uzakta',
    busy: 'Rahatsız Etmeyin',
    offline: 'Görünmez'
};

function applyOwnStatusUi(status) {
    const indicator = document.getElementById('user-status-indicator');
    const text = document.getElementById('user-status-text');
    if (indicator) indicator.className = `status-indicator ${status}`;
    if (text) text.textContent = OWN_STATUS_LABELS[status] || 'Çevrimiçi';
}

// Helper to get full avatar URL
function getAvatarUrl(url) {
    return resolveServerAssetUrl(url, 'avatars') || DEFAULT_AVATAR;
}

function normalizeMediaUrl(url) {
    return resolveAssetUrl(url);
}

function normalizeUserMediaFields(user = {}) {
    const normalized = { ...user };
    const rawAvatar = normalized.avatarUrl || normalized.avatar_url || normalized.profilePicture;
    const avatarUrl = rawAvatar ? getAvatarUrl(rawAvatar) : '';
    if (avatarUrl && avatarUrl !== DEFAULT_AVATAR) {
        normalized.avatarUrl = avatarUrl;
        normalized.avatar_url = avatarUrl;
        normalized.profilePicture = avatarUrl;
    }

    const rawBanner = normalized.profileBannerUrl || normalized.profile_banner_url || normalized.bannerUrl || normalized.banner_url;
    const bannerUrl = rawBanner ? normalizeMediaUrl(rawBanner) : '';
    if (bannerUrl) {
        normalized.profileBannerUrl = bannerUrl;
        normalized.profile_banner_url = bannerUrl;
    }

    const rawBadgeIcon = normalized.badgeIconUrl || normalized.badge_icon_url;
    const badgeIconUrl = rawBadgeIcon ? normalizeMediaUrl(rawBadgeIcon) : '';
    if (badgeIconUrl) {
        normalized.badgeIconUrl = badgeIconUrl;
        normalized.badge_icon_url = badgeIconUrl;
    }

    return normalized;
}

function buildStructuredShareContent(payload) {
    return `${STRUCTURED_SHARE_PREFIX}${JSON.stringify(payload)}`;
}

function generateStructuredShareId(prefix) {
    const safePrefix = String(prefix || 'share').replace(/[^a-z0-9_-]/gi, '').toLowerCase() || 'share';
    const randomChunk = Math.random().toString(36).slice(2, 10);
    return `${safePrefix}-${Date.now()}-${randomChunk}`;
}

function parseStructuredShareContent(content) {
    if (typeof content !== 'string' || !content.startsWith(STRUCTURED_SHARE_PREFIX)) {
        return null;
    }

    const rawPayload = content.slice(STRUCTURED_SHARE_PREFIX.length).trim();
    if (!rawPayload) {
        return null;
    }

    try {
        const payload = JSON.parse(rawPayload);
        if (payload && typeof payload === 'object' && ['contact', 'group', 'event', 'date', 'location', 'reminder'].includes(payload.kind)) {
            return payload;
        }
    } catch (error) {
        console.warn('Structured share parse failed:', error);
    }

    return null;
}

function getStructuredSharePayload(message) {
    return parseStructuredShareContent(message?.content);
}

function getDerivedMessageType(message) {
    if (message?.poll) {
        return 'poll';
    }

    const structuredShare = getStructuredSharePayload(message);
    switch (structuredShare?.kind) {
        case 'contact':
            return 'contact_share';
        case 'group':
            return 'group_share';
        case 'event':
            return 'event_share';
        case 'date':
            return 'date_share';
        case 'location':
            return 'location_share';
        case 'reminder':
            return 'reminder_share';
        default:
            return message?.messageType || message?.message_type || 'text';
    }
}

function encodeSharePayloadForAttribute(payload) {
    return encodeURIComponent(JSON.stringify(payload));
}

function decodeSharePayloadFromAttribute(value) {
    if (!value) return null;
    try {
        return JSON.parse(decodeURIComponent(value));
    } catch (error) {
        console.warn('Decode share payload failed:', error);
        return null;
    }
}

function getScheduleShareTimestamp(payload) {
    if (!payload || typeof payload !== 'object') return '';
    if (payload.kind === 'reminder') {
        return payload.remindAt || payload.targetAt || '';
    }
    return payload.targetAt || payload.remindAt || '';
}

function getReminderActionLabels(payload) {
    if (payload?.kind === 'reminder') {
        return {
            idle: 'Aynisini Kur',
            ready: 'Kuruldu'
        };
    }

    return {
        idle: 'Hatirlatici Olustur',
        ready: 'Hatirlatici Kuruldu'
    };
}

function getFiniteCoordinateValue(value) {
    if (value === null || value === undefined || value === '') {
        return null;
    }

    const numericValue = Number(value);
    return Number.isFinite(numericValue) ? numericValue : null;
}

function buildLocationShareMapUrl(payload = {}) {
    const latitude = getFiniteCoordinateValue(payload?.latitude);
    const longitude = getFiniteCoordinateValue(payload?.longitude);

    if (latitude !== null && longitude !== null) {
        return `https://www.google.com/maps?q=${encodeURIComponent(`${latitude},${longitude}`)}`;
    }

    const query = String(payload?.address || payload?.title || payload?.note || '').trim();
    if (!query) {
        return '';
    }

    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function formatDateTimeLabel(value, { includeWeekday = false } = {}) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('tr-TR', {
        weekday: includeWeekday ? 'long' : undefined,
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function formatDateRangeLabel(startValue, endValue) {
    const start = new Date(startValue);
    const end = new Date(endValue);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return '';
    }

    const sameDay = start.toDateString() === end.toDateString();
    if (sameDay) {
        return `${start.toLocaleDateString('tr-TR', {
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        })} • ${start.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })} - ${end.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
    }

    return `${formatDateTimeLabel(startValue)} - ${formatDateTimeLabel(endValue)}`;
}

function getProfileDesignValue(profile) {
    const candidate = String(profile?.profileDesign || profile?.profile_design || 'aurora').trim().toLowerCase();
    return ['aurora', 'ember', 'ocean', 'graphite'].includes(candidate) ? candidate : 'aurora';
}

function formatProfileNumber(value) {
    return new Intl.NumberFormat('tr-TR').format(Number.isFinite(Number(value)) ? Number(value) : 0);
}

function formatProfileMinutes(value) {
    const minutes = Math.max(0, Number(value || 0));
    if (minutes >= 60) {
        const hours = Math.floor(minutes / 60);
        const remainingMinutes = minutes % 60;
        return remainingMinutes ? `${hours} sa ${remainingMinutes} dk` : `${hours} sa`;
    }
    return `${minutes} dk`;
}

function detectProfileLinkPlatform(url, requestedPlatform = '') {
    const requested = String(requestedPlatform || '').trim().toLowerCase();
    let hostname = '';
    try {
        hostname = new URL(String(url || '').trim()).hostname.toLowerCase().replace(/^www\./, '');
    } catch (_error) {
        return PROFILE_LINK_ICONS[requested] ? requested : 'website';
    }

    const platformDomains = [
        ['github', ['github.com']],
        ['discord', ['discord.com', 'discord.gg']],
        ['x', ['x.com', 'twitter.com']],
        ['instagram', ['instagram.com']],
        ['youtube', ['youtube.com', 'youtu.be']],
        ['tiktok', ['tiktok.com']],
        ['twitch', ['twitch.tv']],
        ['linkedin', ['linkedin.com']],
        ['steam', ['steamcommunity.com', 'steampowered.com']],
        ['facebook', ['facebook.com', 'fb.com']],
        ['reddit', ['reddit.com']],
        ['spotify', ['spotify.com']]
    ];
    const match = platformDomains.find(([, domains]) => domains.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`)));
    return match?.[0] || (PROFILE_LINK_ICONS[requested] ? requested : 'website');
}

function getProfileLinkIconMarkup(link) {
    const platform = detectProfileLinkPlatform(link?.url, link?.platform || link?.key);
    return PROFILE_LINK_ICONS[platform] || PROFILE_LINK_ICONS.website;
}

function resolveProfileLinks(profile) {
    if (Array.isArray(profile?.links)) {
        return profile.links.filter((item) => item?.url);
    }

    const source = profile?.profileLinks || {};
    if (Array.isArray(source?.entries)) {
        return source.entries.filter((item) => item?.url);
    }
    return ['website', 'github', 'social']
        .filter((key) => source[key])
        .map((key) => ({
            key,
            label: key === 'website' ? 'Website' : key === 'github' ? 'GitHub' : 'Baglanti',
            url: source[key]
        }));
}

// Profile badges (Beta Kullanıcısı, admin-given ones). builtin:* icons ship
// with the app so they work without an upload.
const BUILTIN_BADGE_ICONS = {
    beta: '<img src="../../assets/images/badge-beta.png" alt="">'
};
const DEFAULT_BADGE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z" fill="var(--badge-color,#5865f2)"/><path d="m8.5 12 2.5 2.5 4.5-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function profileBadgeList(profile) {
    return Array.isArray(profile?.badges) ? profile.badges.filter((badge) => badge && badge.name) : [];
}

// The account's own badge image (e.g. the owner badge) comes before the rest.
function fullProfileBadgeList(profile) {
    const own = profile?.badgeIconUrl
        ? [{ name: profile.badgeLabel || 'Rozet', iconUrl: profile.badgeIconUrl, color: profile.badgeColor }]
        : [];
    return [...own, ...profileBadgeList(profile)];
}

function badgeIconMarkup(badge) {
    const icon = String(badge?.iconUrl || '');
    if (icon.startsWith('builtin:')) return BUILTIN_BADGE_ICONS[icon.slice(8)] || DEFAULT_BADGE_ICON;
    if (icon) return `<img src="${normalizeMediaUrl(icon)}" alt="">`;
    return DEFAULT_BADGE_ICON;
}

function badgeStyle(badge) {
    return /^#[0-9a-f]{6}$/i.test(badge?.color || '') ? ` style="--badge-color:${badge.color}"` : '';
}

// rarity: { rarityLabel, rarityColor } of a profile badge, shown under its name.
function badgeTipAttrs(name, description = '', rarity = null) {
    const label = [name, rarity?.rarityLabel, description].filter(Boolean).join(' — ');
    const tag = rarity?.rarityLabel ? ` data-badge-tip-rarity="${escapeHtml(rarity.rarityLabel)}" data-badge-tip-color="${escapeHtml(rarity.rarityColor || '')}"` : '';
    return `${tag} data-badge-tip="${escapeHtml(name)}" data-badge-tip-text="${escapeHtml(description)}" aria-label="${escapeHtml(label)}"`;
}

// One tooltip on <body>, so profile cards with overflow:hidden can't clip it.
(() => {
    let tip = null;
    let target = null;
    const hide = () => {
        target = null;
        tip?.classList.remove('is-visible');
    };
    const show = (element) => {
        target = element;
        if (!tip) {
            tip = document.createElement('div');
            tip.className = 'badge-tooltip';
            tip.setAttribute('role', 'tooltip');
            tip.append(document.createElement('strong'), document.createElement('em'), document.createElement('span'));
            document.body.appendChild(tip);
        }
        tip.firstChild.textContent = element.dataset.badgeTip;
        tip.children[1].textContent = element.dataset.badgeTipRarity || '';
        tip.children[1].style.color = element.dataset.badgeTipColor || '';
        tip.lastChild.textContent = element.dataset.badgeTipText || '';
        const rect = element.getBoundingClientRect();
        const left = rect.left + rect.width / 2 - tip.offsetWidth / 2;
        const above = rect.top - tip.offsetHeight - 8;
        tip.style.left = `${Math.max(8, Math.min(left, window.innerWidth - tip.offsetWidth - 8))}px`;
        tip.style.top = `${above >= 8 ? above : rect.bottom + 8}px`;
        tip.classList.add('is-visible');
    };
    document.addEventListener('pointerover', (event) => {
        const element = event.target.closest?.('[data-badge-tip]');
        if (!element) hide();
        else if (element !== target) show(element);
    });
    document.documentElement.addEventListener('pointerleave', hide);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide);
    document.addEventListener('click', hide);
})();

function buildProfileBadgeMarkup(profile) {
    const items = profileBadgeList(profile).map((badge) => `
        <span class="profile-view-badge profile-badge-item"${badgeStyle(badge)}${badgeTipAttrs(badge.name, badge.description, badge)}>
            <span class="profile-badge-icon">${badgeIconMarkup(badge)}</span>${escapeHtml(badge.name)}
        </span>`);
    if (profile?.isVerified) {
        items.push('<span class="profile-view-badge">Dogrulandi</span>');
    }
    if (profile?.badgeLabel || profile?.badgeIconUrl) {
        const badgeText = profile.badgeLabel || 'Ozel Rozet';
        const badgeColor = profile.badgeColor ? `style="border-color:${escapeHtml(profile.badgeColor)}; color:${escapeHtml(profile.badgeColor)};"` : '';
        const badgeImage = profile.badgeIconUrl
            ? `<img src="${normalizeMediaUrl(profile.badgeIconUrl)}" alt="${escapeHtml(badgeText)}">`
            : '';
        items.push(`<span class="profile-view-badge" ${badgeColor}>${badgeImage}${escapeHtml(badgeText)}</span>`);
    }
    return items.join('');
}

function buildProfileMetaMarkup(profile) {
    const joinDateLabel = profile?.joinDate
        ? new Date(profile.joinDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
        : 'Bilinmiyor';
    const stats = profile?.stats || {};

    return [
        `<span class="profile-meta-chip">Katilim: ${escapeHtml(joinDateLabel)}</span>`,
        `<span class="profile-meta-chip">${formatProfileNumber(stats.messagesSent || 0)} mesaj</span>`,
        `<span class="profile-meta-chip">${formatProfileNumber(stats.groupsCreated || 0)} grup</span>`,
        `<span class="profile-meta-chip">${escapeHtml(formatProfileMinutes(stats.voiceMinutes || 0))} sesli</span>`,
        `<span class="profile-meta-chip">${escapeHtml(formatProfileMinutes(stats.appMinutes || 0))} uygulama</span>`
    ].join('');
}

function buildProfileLinksMarkup(profile, { mini = false } = {}) {
    const links = resolveProfileLinks(profile);
    if (!links.length) {
        return mini ? '' : '<div class="profile-view-empty">Baglanti eklenmemis.</div>';
    }

    const className = mini ? 'mini-profile-link' : 'profile-link-button';
    return links.map((link) => `
        <button type="button" class="${className}" data-profile-link="${escapeHtml(link.url)}">
            <span class="profile-link-button-icon" aria-hidden="true">${getProfileLinkIconMarkup(link)}</span>
            <span>${escapeHtml(link.label || 'Bağlantı')}</span>
        </button>
    `).join('');
}

function buildProfileAchievementsMarkup(profile, { mini = false } = {}) {
    if (!PROFILE_ACHIEVEMENTS_ENABLED) return '';

    const achievements = Array.isArray(profile?.achievements?.featured)
        ? profile.achievements.featured
        : [];
    if (!achievements.length) {
        return mini
            ? ''
            : '<div class="profile-view-empty">Vitrine eklenmis basarim yok.</div>';
    }

    return achievements.map((achievement) => {
        const imageMarkup = achievement?.imageUrl
            ? `<img src="${normalizeMediaUrl(achievement.imageUrl)}" alt="${escapeHtml(achievement.name || 'Basarim')}">`
            : '<span>★</span>';
        if (mini) {
            return `
                <div class="mini-profile-achievement">
                    <div class="profile-achievement-art-view">${imageMarkup}</div>
                    <strong>${escapeHtml(achievement.name || 'Basarim')}</strong>
                </div>
            `;
        }

        return `
            <div class="profile-achievement-card-view">
                <div class="profile-achievement-art-view">${imageMarkup}</div>
                <strong>${escapeHtml(achievement.name || 'Basarim')}</strong>
                <span>${escapeHtml(achievement.description || '')}</span>
            </div>
        `;
    }).join('');
}

function applyProfileBannerVisual(profile, bannerElement, fallbackElement) {
    if (!bannerElement || !fallbackElement) return;
    const bannerUrl = profile?.profileBannerUrl || profile?.profile_banner_url || '';

    if (bannerUrl) {
        bannerElement.style.backgroundImage = `url('${normalizeMediaUrl(bannerUrl)}')`;
        fallbackElement.classList.add('hidden');
    } else {
        bannerElement.style.backgroundImage = 'none';
        fallbackElement.classList.remove('hidden');
    }
}

// ---- Full profile modal (Discord-like "member profile") --------------------
let developerModeEnabled = false;
let profileModalTab = 'overview';

async function refreshDeveloperMode() {
    try {
        developerModeEnabled = !!(await window.electronAPI.store.get('developerMode'));
    } catch (_error) {
        developerModeEnabled = false;
    }
    return developerModeEnabled;
}

const PF_ICONS = {
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    message: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z"/></svg>',
    addFriend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>',
    friend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m16 11 2 2 4-4"/></svg>',
    call: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>',
    activity: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="m7 14 3-3 3 3 4-5"/></svg>',
    users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 6 6 6-6 6"/></svg>',
    external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    laptop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>',
    block: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 21V4h11l-1 4h6v9h-9l1-4H4"/></svg>',
    removeFriend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 11h-6"/></svg>',
    id: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15V9M11 9v6h1.5a3 3 0 0 0 0-6z"/></svg>'
};

function profileDisplayName(user) {
    return user?.displayName || user?.display_name || user?.username || 'Kullanıcı';
}

function profileNotesKey() {
    return `profileNotes:${window.currentUser?.id || currentUser?.id || 'me'}`;
}

async function loadProfileNote(userId) {
    try {
        const notes = (await window.electronAPI.store.get(profileNotesKey())) || {};
        return String(notes[userId] || '');
    } catch (_error) {
        return '';
    }
}

let profileNoteTimer = null;
function saveProfileNote(userId, text) {
    clearTimeout(profileNoteTimer);
    profileNoteTimer = setTimeout(async () => {
        try {
            const notes = (await window.electronAPI.store.get(profileNotesKey())) || {};
            if (text.trim()) notes[userId] = text.slice(0, 500);
            else delete notes[userId];
            await window.electronAPI.store.set(profileNotesKey(), notes);
        } catch (error) {
            console.warn('Profile note could not be saved:', error);
        }
    }, 400);
}

function pfMiniAvatar(user, size = 'sm') {
    const name = profileDisplayName(user);
    const url = user?.avatarUrl ? getAvatarUrl(user.avatarUrl) : '';
    return url && url !== DEFAULT_AVATAR
        ? `<img class="pf-mini-avatar is-${size}" src="${url}" alt="${escapeHtml(name)}" onerror="this.src='${DEFAULT_AVATAR}'">`
        : `<span class="pf-mini-avatar is-${size} is-letter">${escapeHtml(name.charAt(0).toUpperCase())}</span>`;
}

function pfLinkHost(url) {
    try {
        return new URL(url).hostname.replace(/^www\./, '');
    } catch (_error) {
        return '';
    }
}

function pfOverviewHtml(user, note) {
    const joinDate = user?.joinDate
        ? new Date(user.joinDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
        : 'Bilinmiyor';
    const stats = user?.stats || {};
    const links = resolveProfileLinks(user);
    const mutualFriends = user?.mutualFriends || { count: 0, users: [] };
    const shownFriends = (mutualFriends.users || []).slice(0, 5);
    const extraFriends = Math.max(0, (mutualFriends.count || 0) - shownFriends.length);

    const linksCard = `
        <section class="pf-box">
            <h4 class="pf-box-title">Bağlantılar</h4>
            ${links.length ? `<div class="pf-links">${links.map((link) => `
                <button type="button" class="pf-link-row" data-profile-link="${escapeHtml(link.url)}">
                    <span class="pf-link-icon">${getProfileLinkIconMarkup(link)}</span>
                    <span class="pf-link-text"><strong>${escapeHtml(link.label || pfLinkHost(link.url) || 'Bağlantı')}</strong><small>${escapeHtml(pfLinkHost(link.url))}</small></span>
                    <span class="pf-link-go">${PF_ICONS.external}</span>
                </button>`).join('')}</div>`
                : '<p class="pf-muted">Henüz bağlantı eklenmemiş.</p>'}
        </section>`;

    const activityCard = `
        <section class="pf-box">
            <h4 class="pf-box-title">${PF_ICONS.activity}Aktivite</h4>
            <div class="pf-stats">
                <div><strong>${formatProfileNumber(stats.messagesSent || 0)}</strong><span>mesaj</span></div>
                <div><strong>${formatProfileNumber(stats.groupsCreated || 0)}</strong><span>grup kurdu</span></div>
                <div><strong>${escapeHtml(formatProfileMinutes(stats.voiceMinutes || 0))}</strong><span>sesli sohbet</span></div>
                <div><strong>${escapeHtml(formatProfileMinutes(stats.appMinutes || 0))}</strong><span>uygulamada</span></div>
            </div>
        </section>`;

    const mutualCard = !user?.isSelf && mutualFriends.count ? `
        <section class="pf-box pf-span">
            <h4 class="pf-box-title">${PF_ICONS.users}Ortak bağlantılar</h4>
            <div class="pf-mutual-row">
                <div class="pf-avatar-stack">
                    ${shownFriends.map((friend) => `<button type="button" class="pf-stack-item" data-pf-action="open-user" data-user-id="${friend.id}" title="${escapeHtml(profileDisplayName(friend))}">${pfMiniAvatar(friend)}</button>`).join('')}
                    ${extraFriends ? `<span class="pf-stack-more">+${extraFriends}</span>` : ''}
                </div>
                <button type="button" class="pf-see-all" data-pf-action="tab" data-tab="friends">Tümünü gör ${PF_ICONS.chevron}</button>
            </div>
        </section>` : '';

    const noteCard = !user?.isSelf ? `
        <section class="pf-note pf-span">
            <label class="pf-note-label" for="pf-note-input">${PF_ICONS.lock}Kişisel not · Yalnızca sen görebilirsin</label>
            <textarea id="pf-note-input" class="pf-note-input" maxlength="500" rows="2" placeholder="${escapeHtml(profileDisplayName(user))} hakkında bir not ekle…">${escapeHtml(note || '')}</textarea>
        </section>` : '';

    return `
        <div class="pf-grid">
            <div class="pf-col">
                <section class="pf-box">
                    <h4 class="pf-box-title">${PF_ICONS.user}Hakkımda</h4>
                    <p class="pf-bio">${escapeHtml(user?.bio || 'Henüz bir şey yazmamış.')}</p>
                    <div class="pf-divider"></div>
                    <span class="pf-kicker">Üyelik tarihi</span>
                    <p class="pf-date">${PF_ICONS.calendar}${escapeHtml(joinDate)}</p>
                </section>
                ${linksCard}
            </div>
            <div class="pf-col">
                ${activityCard}
            </div>
            ${mutualCard}
            ${noteCard}
        </div>`;
}

function pfFriendsHtml(user) {
    const list = user?.mutualFriends?.users || [];
    if (!list.length) return '<p class="pf-empty">Ortak arkadaşınız yok.</p>';
    return `<div class="pf-list">${list.map((friend) => `
        <button type="button" class="pf-list-row" data-pf-action="open-user" data-user-id="${friend.id}">
            <span class="pf-list-avatar">${pfMiniAvatar(friend, 'md')}<span class="pf-list-status is-${escapeHtml(friend.status || 'offline')}"></span></span>
            <span class="pf-list-text"><strong>${escapeHtml(profileDisplayName(friend))}</strong><small>@${escapeHtml(friend.username || '')}</small></span>
        </button>`).join('')}</div>`;
}

function pfServersHtml(user) {
    const list = user?.mutualServers?.servers || [];
    if (!list.length) return '<p class="pf-empty">Ortak sunucunuz yok.</p>';
    return `<div class="pf-list">${list.map((server) => {
        const icon = server.iconUrl ? normalizeMediaUrl(server.iconUrl) : '';
        const initials = String(server.name || '?').split(/\s+/).map((part) => part.charAt(0)).join('').slice(0, 2).toUpperCase();
        return `
        <button type="button" class="pf-list-row" data-pf-action="open-server" data-server-id="${server.id}">
            <span class="pf-server-icon">${icon ? `<img src="${icon}" alt="">` : escapeHtml(initials)}</span>
            <span class="pf-list-text"><strong>${escapeHtml(server.name || 'Sunucu')}</strong><small>Sunucuya git</small></span>
            <span class="pf-link-go">${PF_ICONS.chevron}</span>
        </button>`;
    }).join('')}</div>`;
}

function pfBadgesHtml(user) {
    const list = fullProfileBadgeList(user);
    if (!list.length) return '<p class="pf-empty">Henüz rozet yok.</p>';
    return `<div class="pf-badge-grid">${list.map((badge) => `
        <div class="pf-badge-card"${badge.rarityColor ? ` style="--badge-color:${escapeHtml(badge.color || badge.rarityColor)};--rarity:${escapeHtml(badge.rarityColor)}"` : badgeStyle(badge)}${badgeTipAttrs(badge.name, badge.description, badge)}>
            <span class="pf-badge-art">${badgeIconMarkup(badge)}</span>
            <strong>${escapeHtml(badge.name)}</strong>
            ${badge.rarityLabel ? `<em>${escapeHtml(badge.rarityLabel)}</em>` : ''}
            ${badge.description ? `<span>${escapeHtml(badge.description)}</span>` : ''}
            ${badge.grantedAt ? `<small>${escapeHtml(new Date(badge.grantedAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }))}</small>` : ''}
        </div>`).join('')}</div>`;
}

function renderProfileModal(user, { note = '' } = {}) {
    user = normalizeUserMediaFields(user || {});
    currentProfileData = user;
    currentProfileUserId = user?.id || null;
    const card = document.getElementById('profile-view-card');
    if (!card) return;

    const name = profileDisplayName(user);
    const avatar = getAvatarUrl(user?.avatarUrl || user?.avatar_url || '');
    const status = MINI_PROFILE_STATUS[user?.status] ? user.status : 'offline';
    const customStatus = user?.customStatus || user?.custom_status || '';
    const isBot = !!user?.isBot;
    const verified = !isBot && !!(user?.isVerified || user?.is_verified);
    const bannerUrl = user?.profileBannerUrl || user?.profile_banner_url || '';
    const badges = fullProfileBadgeList(user);
    const friendCount = user?.mutualFriends?.count || 0;
    const serverCount = user?.mutualServers?.count || 0;
    if (user?.isSelf && ['friends', 'servers'].includes(profileModalTab)) profileModalTab = 'overview';

    const tabs = [
        ['overview', 'Genel bakış'],
        ...(user?.isSelf ? [] : [['friends', `Ortak arkadaşlar ${friendCount}`], ['servers', `Ortak sunucular ${serverCount}`]]),
        ['badges', `Rozetler ${badges.length}`]
    ];
    const panel = profileModalTab === 'friends' ? pfFriendsHtml(user)
        : profileModalTab === 'servers' ? pfServersHtml(user)
            : profileModalTab === 'badges' ? pfBadgesHtml(user)
                : pfOverviewHtml(user, note);

    let actions;
    if (user?.isSelf) {
        actions = `<button type="button" class="pf-btn pf-btn-primary" data-pf-action="edit-profile">${PF_ICONS.edit}Profili düzenle</button>
            <div class="pf-icon-actions">
                <button type="button" class="pf-icon-btn" data-pf-action="more" title="Diğer">${PF_ICONS.more}</button>
            </div>`;
    } else if (isBot) {
        actions = '';
    } else {
        actions = `<button type="button" class="pf-btn pf-btn-primary" data-pf-action="message">${PF_ICONS.message}Mesaj gönder</button>
            <div class="pf-icon-actions">
                ${user?.isFriend
                    ? `<span class="pf-icon-btn is-static" title="Arkadaşsınız">${PF_ICONS.friend}</span>`
                    : `<button type="button" class="pf-icon-btn" data-pf-action="add-friend" title="Arkadaş ekle">${PF_ICONS.addFriend}</button>`}
                <button type="button" class="pf-icon-btn" data-pf-action="call" title="Sesli ara">${PF_ICONS.call}</button>
                <button type="button" class="pf-icon-btn" data-pf-action="more" title="Diğer">${PF_ICONS.more}</button>
            </div>`;
    }

    const smallBadges = [
        ...(verified ? [`<span class="pf-small-badge is-verified"${badgeTipAttrs('Doğrulanmış hesap')}>` + PF_ICONS.shield + '</span>'] : []),
        ...badges.slice(0, 9).map((badge) => `<span class="pf-small-badge"${badgeStyle(badge)}${badgeTipAttrs(badge.name, badge.description, badge)}>${badgeIconMarkup(badge)}</span>`)
    ];

    card.dataset.profileDesign = getProfileDesignValue(user);
    card.innerHTML = `
        <header class="pf-banner${bannerUrl ? ' has-image' : ''}"${bannerUrl ? ` style="background-image:url('${normalizeMediaUrl(bannerUrl)}')"` : ''}>
            <span class="pf-brand">AETHROWIRE</span>
            <button type="button" class="pf-close" data-pf-action="close" aria-label="Kapat">${PF_ICONS.close}</button>
            <span class="pf-banner-tag">MEMBER PROFILE</span>
        </header>
        <div class="pf-head">
            <div class="pf-avatar-col">
                <div class="pf-avatar"><img src="${avatar}" alt="${escapeHtml(name)}" onerror="this.src='${DEFAULT_AVATAR}'"><span class="pf-presence is-${status}" role="img" aria-label="${escapeHtml(MINI_PROFILE_STATUS[status])}" title="${escapeHtml(MINI_PROFILE_STATUS[status])}"></span></div>
            </div>
            <div class="pf-identity">
                <h2>${escapeHtml(name)}${isBot ? BOT_BADGE_HTML : ''}${verified ? `<span class="pf-verified" title="Doğrulanmış">${PF_ICONS.shield}</span>` : ''}</h2>
                <p class="pf-username">@${escapeHtml(user?.username || '')}</p>
                ${smallBadges.length ? `<div class="pf-small-badges">${smallBadges.join('')}</div>` : ''}
                ${customStatus ? `<p class="pf-custom-status">${PF_ICONS.laptop}${escapeHtml(customStatus)}</p>` : ''}
            </div>
            <div class="pf-actions">${actions}</div>
        </div>
        <nav class="pf-tabs" role="tablist">
            ${tabs.map(([key, label]) => `<button type="button" class="pf-tab${profileModalTab === key ? ' is-active' : ''}" data-pf-action="tab" data-tab="${key}" role="tab" aria-selected="${profileModalTab === key}">${escapeHtml(label)}</button>`).join('')}
        </nav>
        <div class="pf-panel">${panel}</div>
        <footer class="pf-footer">
            <span class="pf-identity-tag">${PF_ICONS.shield}AethroWire Identity</span>
            ${developerModeEnabled ? `<button type="button" class="pf-id" data-pf-action="copy-id" title="Kullanıcı ID'sini kopyala">ID: ${escapeHtml(String(user?.id || ''))}${PF_ICONS.copy}</button>` : ''}
        </footer>`;
}

async function copyUserId(userId) {
    try {
        await window.copyText(String(userId));
        showToast('Kullanıcı ID kopyalandı', 'success');
    } catch (_error) {
        showToast('Kopyalanamadı', 'error');
    }
}

async function callUserFromProfile(userId) {
    closeModal('profile-modal');
    hideMiniProfile();
    await startChatWithUser(userId);
    if (currentConversation?.type === 'private') await startCall('voice');
}

async function handleProfileCardClick(event) {
    const target = event.target instanceof Element ? event.target : null;
    const link = target?.closest('[data-profile-link]');
    if (link) {
        event.preventDefault();
        openExternalLinkModal(link.dataset.profileLink);
        return;
    }
    const button = target?.closest('[data-pf-action]');
    if (!button || !currentProfileData) return;
    const profile = currentProfileData;
    switch (button.dataset.pfAction) {
        case 'close':
            closeModal('profile-modal');
            break;
        case 'tab':
            profileModalTab = button.dataset.tab || 'overview';
            renderProfileModal(profile, { note: await loadProfileNote(profile.id) });
            break;
        case 'message':
            closeModal('profile-modal');
            await startChatWithUser(profile.id);
            break;
        case 'edit-profile':
            closeModal('profile-modal');
            openSettingsModal();
            break;
        case 'add-friend':
            button.disabled = true;
            await sendFriendRequest(profile.id);
            break;
        case 'call':
            await callUserFromProfile(profile.id);
            break;
        case 'more':
            await openProfileActionMenu(button, profile, { context: 'full' });
            break;
        case 'copy-id':
            await copyUserId(profile.id);
            break;
        case 'open-user':
            await viewUserProfile(Number(button.dataset.userId));
            break;
        case 'open-server': {
            closeModal('profile-modal');
            const serverId = Number(button.dataset.serverId);
            if (typeof switchTab === 'function') switchTab('servers');
            await window.loadCommunityServers?.();
            if (typeof window.openCommunityServer === 'function') await window.openCommunityServer(serverId);
            break;
        }
        default:
            break;
    }
}

// ---- Profile "…" menu (mini profile and full profile) ----------------------
function closeProfileActionMenu() {
    document.getElementById('profile-action-menu')?.remove();
}

async function openProfileActionMenu(anchor, profile, { context = 'mini' } = {}) {
    const existing = document.getElementById('profile-action-menu');
    if (existing && existing.dataset.userId === String(profile.id) && existing.dataset.context === context) {
        closeProfileActionMenu();
        return;
    }
    closeProfileActionMenu();
    await refreshDeveloperMode();

    const items = [];
    const item = (action, icon, label, extra = '') => `<button type="button" class="pf-menu-item${extra}" data-pf-menu="${action}">${icon}<span>${label}</span></button>`;
    if (context === 'mini') items.push(item('view', PF_ICONS.user, 'Profili görüntüle'));
    if (profile.isSelf) {
        items.push(item('edit-profile', PF_ICONS.edit, 'Profili düzenle'));
    } else if (!profile.isBot) {
        items.push(item('message', PF_ICONS.message, 'Mesaj gönder'));
        items.push(item('call', PF_ICONS.call, 'Sesli ara'));
        items.push('<div class="pf-menu-sep"></div>');
        items.push(profile.isFriend
            ? item('remove-friend', PF_ICONS.removeFriend, 'Arkadaşlıktan çıkar', ' is-danger')
            : item('add-friend', PF_ICONS.addFriend, 'Arkadaş ekle'));
        items.push(item('block', PF_ICONS.block, profile.isBlocked ? 'Engeli kaldır' : 'Engelle', ' is-danger'));
        items.push(item('report', PF_ICONS.flag, 'Bildir', ' is-danger'));
    }
    if (developerModeEnabled) {
        items.push('<div class="pf-menu-sep"></div>');
        items.push(item('copy-id', PF_ICONS.id, "Kullanıcı ID'sini kopyala"));
    }

    const menu = document.createElement('div');
    menu.id = 'profile-action-menu';
    menu.className = 'pf-menu';
    menu.dataset.userId = String(profile.id);
    menu.dataset.context = context;
    menu.setAttribute('role', 'menu');
    menu.innerHTML = items.join('');
    document.body.appendChild(menu);

    const rect = anchor.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    let left = rect.right - width;
    let top = rect.bottom + 6;
    if (left < 8) left = 8;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    menu.addEventListener('click', async (event) => {
        const button = event.target.closest('[data-pf-menu]');
        if (!button) return;
        event.stopPropagation();
        closeProfileActionMenu();
        await runProfileMenuAction(button.dataset.pfMenu, profile);
    });
}

async function runProfileMenuAction(action, profile) {
    currentProfileData = profile;
    currentProfileUserId = profile.id;
    const name = profileDisplayName(profile);
    switch (action) {
        case 'view':
            hideMiniProfile();
            await viewUserProfile(profile.id);
            break;
        case 'edit-profile':
            hideMiniProfile();
            closeModal('profile-modal');
            openSettingsModal();
            break;
        case 'message':
            hideMiniProfile();
            closeModal('profile-modal');
            await startChatWithUser(profile.id);
            break;
        case 'call':
            await callUserFromProfile(profile.id);
            break;
        case 'add-friend':
            await sendFriendRequest(profile.id);
            break;
        case 'remove-friend': {
            const ok = await appConfirm({ title: 'Arkadaşlıktan çıkar', message: `${name} arkadaş listenden çıkarılsın mı?`, confirmLabel: 'Çıkar' });
            if (!ok) return;
            await removeFriend(profile.id);
            updateCachedProfile(profile.id, { isFriend: false });
            break;
        }
        case 'block': {
            if (!profile.isBlocked) {
                const ok = await appConfirm({ title: 'Engelle', message: `${name} engellensin mi? Sana mesaj gönderemez ve seni arayamaz.`, confirmLabel: 'Engelle' });
                if (!ok) return;
            }
            await toggleBlockUser();
            break;
        }
        case 'report':
            hideMiniProfile();
            openModal('report-user-modal');
            break;
        case 'copy-id':
            await copyUserId(profile.id);
            break;
        default:
            break;
    }
}

function updateCachedProfile(userId, changes) {
    const id = Number(userId);
    const cached = profileDataCache.get(id);
    const next = { ...(cached || currentProfileData || {}), ...changes };
    if (cached) profileDataCache.set(id, next);
    if (Number(currentProfileData?.id) === id) currentProfileData = next;
    const modalOpen = !document.getElementById('profile-modal')?.classList.contains('hidden');
    if (modalOpen && Number(currentProfileUserId) === id) {
        loadProfileNote(id).then((note) => renderProfileModal(next, { note }));
    }
    if (miniProfileActiveUserId === id) renderMiniProfile(next);
}

document.addEventListener('click', (event) => {
    if (event.target.closest?.('#profile-action-menu, [data-pf-action="more"], [data-mini-profile-more]')) return;
    closeProfileActionMenu();
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeProfileActionMenu();
});
window.addEventListener('resize', closeProfileActionMenu);
window.addEventListener('message', (event) => {
    if (event.data?.type === 'aethrowire:developer-mode') developerModeEnabled = !!event.data.enabled;
});


const MINI_PROFILE_STATUS = {
    online: 'Çevrimiçi',
    away: 'Boşta',
    busy: 'Rahatsız etmeyin',
    invisible: 'Çevrimdışı',
    offline: 'Çevrimdışı'
};

// The same person in the server that is open right now, or null.
function openServerMember(userId) {
    return typeof findServerMember === 'function' && serverTabActive ? findServerMember(userId) : null;
}

const BOT_BADGE_HTML = '<img class="bot-badge" src="../../assets/images/badge-verified-bot.png" alt="Onaylanmış bot" title="Onaylanmış bot">';

function miniProfileRolesHtml(userId) {
    const member = openServerMember(userId);
    const roles = member ? memberRoles(member) : [];
    return roles.length ? `
        <section class="mp-section">
            <h5>${roles.length > 1 ? 'Roller' : 'Rol'}</h5>
            <div class="mp-roles">${roles.map((role) => `<span class="mp-role"><i style="background:${escapeHtml(role.color || '#99aab5')}"></i><span>${escapeHtml(role.name)}</span></span>`).join('')}</div>
        </section>` : '';
}

// Roles changed while the card is open.
function refreshMiniProfileRoles(userId) {
    const profile = profileDataCache.get(Number(userId));
    if (profile && Number(miniProfileActiveUserId) === Number(userId)) renderMiniProfile(profile);
}

function renderMiniProfile(user) {
    const container = document.getElementById('mini-profile-card');
    if (!container) return;

    user = normalizeUserMediaFields(user || {});
    const isBot = !!user.isBot;
    // A server can give the bot its own name and picture.
    const botMember = isBot ? openServerMember(user.id) : null;
    if (botMember) user = { ...user, displayName: botMember.user.displayName, avatarUrl: botMember.user.avatarUrl, avatar_url: botMember.user.avatarUrl };
    const displayName = user?.displayName || user?.display_name || user?.username || 'Kullanıcı';
    const avatar = getAvatarUrl(user?.avatarUrl || user?.avatar_url || '');
    const status = MINI_PROFILE_STATUS[user?.status] ? user.status : 'offline';
    const customStatus = user?.customStatus || user?.custom_status || '';
    const joinDateLabel = user?.joinDate
        ? new Date(user.joinDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
        : '';
    const bannerUrl = user?.profileBannerUrl || user?.profile_banner_url || '';
    const verified = !isBot && !!(user?.isVerified || user?.is_verified);

    // Badge icons: verified, the account's own badge image, profile badges.
    const icons = [];
    if (verified) {
        icons.push(`<span class="mp-badge-icon is-verified"${badgeTipAttrs('Doğrulanmış hesap')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m5 12 5 5L20 7"/></svg></span>`);
    }
    if (user?.badgeIconUrl) {
        icons.push(`<span class="mp-badge-icon"${badgeTipAttrs(user.badgeLabel || 'Rozet')}><img src="${normalizeMediaUrl(user.badgeIconUrl)}" alt=""></span>`);
    }
    profileBadgeList(user).slice(0, 8).forEach((badge) => {
        icons.push(`<span class="mp-badge-icon mp-profile-badge"${badgeStyle(badge)}${badgeTipAttrs(badge.name, badge.description, badge)}>${badgeIconMarkup(badge)}</span>`);
    });

    let primaryAction = '';
    if (user?.isSelf) {
        primaryAction = `<button type="button" class="mp-btn mp-btn-primary" data-mini-profile-open>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            Profili görüntüle</button>`;
    } else if (!isBot && !user?.isFriend) {
        primaryAction = `<button type="button" class="mp-btn mp-btn-primary" data-mini-profile-add-friend>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/></svg>
            Arkadaş ekle</button>`;
    }

    container.dataset.profileDesign = getProfileDesignValue(user);
    container.innerHTML = `
        <div class="mp-banner${bannerUrl ? ' has-image' : ''}"${bannerUrl ? ` style="background-image:url('${normalizeMediaUrl(bannerUrl)}')"` : ''}>
            <button type="button" class="mp-more" data-mini-profile-more title="Diğer" aria-label="Diğer seçenekler">
                <svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
            </button>
        </div>
        <div class="mp-body">
            <div class="mp-avatar">
                <img src="${avatar}" alt="${escapeHtml(displayName)}" onerror="this.src='${DEFAULT_AVATAR}'">
                <span class="mp-avatar-status is-${status}" title="${escapeHtml(MINI_PROFILE_STATUS[status])}"></span>
            </div>
            <div class="mp-identity">
                <h4>${escapeHtml(displayName)}${isBot ? BOT_BADGE_HTML : ''}${verified ? '<span class="mp-verified" title="Doğrulanmış"><svg viewBox="0 0 24 24"><path fill="currentColor" d="m12 1 2.6 2.2 3.4-.4.9 3.3 3 1.7-1.2 3.2 1.2 3.2-3 1.7-.9 3.3-3.4-.4L12 23l-2.6-2.2-3.4.4-.9-3.3-3-1.7L3.3 13 2.1 9.8l3-1.7.9-3.3 3.4.4z"/><path d="m8 12 3 3 5-6" fill="none" stroke="#fff" stroke-width="2.2"/></svg></span>' : ''}</h4>
                <p class="mp-username">@${escapeHtml(user?.username || '')}</p>
                ${customStatus ? `<p class="mp-status">${escapeHtml(customStatus)}</p>` : ''}
            </div>
            ${icons.length ? `
                <div class="mp-badges">
                    <div class="mp-badge-icons">${icons.join('')}</div>
                </div>` : ''}
            <div class="mp-divider"></div>
            ${miniProfileRolesHtml(user?.id)}
            <section class="mp-section">
                <h5>Hakkımda</h5>
                <p>${escapeHtml(user?.bio || 'Henüz bir şey yazmamış.')}</p>
            </section>
            ${joinDateLabel ? `
                <section class="mp-section">
                    <h5>AethroWire üyeliği</h5>
                    <p>${escapeHtml(joinDateLabel)}</p>
                </section>` : ''}
            <div class="mp-actions">
                ${primaryAction}
                ${user?.isSelf || isBot ? '' : `<button type="button" class="mp-btn mp-btn-outline" data-mini-profile-message>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
                    Mesaj gönder</button>`}
            </div>
        </div>
    `;
}

async function fetchProfileData(userId, { force = false } = {}) {
    const resolvedUserId = Number(userId);
    if (!Number.isInteger(resolvedUserId) || resolvedUserId <= 0) {
        return null;
    }

    if (!force && profileDataCache.has(resolvedUserId)) {
        return profileDataCache.get(resolvedUserId);
    }

    const token = await window.electronAPI.store.get('token');
    const response = await fetch(`${API_URL}/users/${resolvedUserId}`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await response.json();

    if (!data.success) {
        throw new Error(data.message || 'Profil verisi alinamadi');
    }

    const profile = normalizeUserMediaFields(data.data || data.user || {});
    if (profile?.id) {
        profileDataCache.set(Number(profile.id), profile);
    }
    return profile;
}

function positionMiniProfile(anchorElement) {
    const popover = document.getElementById('mini-profile-popover');
    if (!popover || !anchorElement) return;

    const rect = anchorElement.getBoundingClientRect();
    const width = popover.offsetWidth || 360;
    const height = popover.offsetHeight || 320;
    const margin = 12;
    let left = rect.left + (rect.width / 2) - (width / 2);
    let top = rect.bottom + margin;

    left = Math.min(Math.max(margin, left), window.innerWidth - width - margin);
    if (top + height > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - height - margin);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
}

function hideMiniProfile() {
    const popover = document.getElementById('mini-profile-popover');
    if (!popover) return;
    popover.classList.add('hidden');
    miniProfileActiveUserId = null;
}

async function showMiniProfile(userId, anchorElement) {
    try {
        const resolvedUserId = Number(userId);
        if (!Number.isInteger(resolvedUserId) || resolvedUserId <= 0) return;

        const popover = document.getElementById('mini-profile-popover');
        if (!popover) return;

        const profile = await fetchProfileData(resolvedUserId);
        if (!profile) return;

        miniProfileActiveUserId = resolvedUserId;
        renderMiniProfile(profile);
        popover.classList.remove('hidden');
        positionMiniProfile(anchorElement);
    } catch (error) {
        console.error('Mini profile error:', error);
        showToast('Mini profil yuklenemedi', 'error');
    }
}

function getReminderStoreKey() {
    return `sharedDateReminders:${currentUser?.id || 'guest'}`;
}

async function loadSharedDateReminders() {
    try {
        const stored = await window.electronAPI.store.get(getReminderStoreKey());
        sharedDateReminders = Array.isArray(stored) ? stored : [];
    } catch (error) {
        console.warn('Shared date reminders load failed:', error);
        sharedDateReminders = [];
    }
}

async function saveSharedDateReminders() {
    try {
        await window.electronAPI.store.set(getReminderStoreKey(), sharedDateReminders);
    } catch (error) {
        console.warn('Shared date reminders save failed:', error);
    }
}

function getReminderForShare(shareId) {
    if (!shareId) return null;
    return sharedDateReminders.find(reminder => String(reminder.shareId) === String(shareId)) || null;
}

function hasReminderForShare(shareId) {
    return !!getReminderForShare(shareId);
}

function refreshReminderActionButtons() {
    document.querySelectorAll('[data-reminder-share-id]').forEach((button) => {
        if (!(button instanceof HTMLButtonElement)) return;
        const shareId = button.dataset.reminderShareId;
        const reminder = getReminderForShare(shareId);
        const readyLabel = button.dataset.reminderLabelReady || 'Hatirlatici Kuruldu';
        const idleLabel = button.dataset.reminderLabelIdle || 'Hatirlatici Olustur';
        button.disabled = !!reminder;
        button.textContent = reminder ? readyLabel : idleLabel;
    });
}

async function processDueSharedDateReminders() {
    const now = Date.now();
    let changed = false;

    for (const reminder of sharedDateReminders) {
        if (reminder.triggeredAt) continue;
        const remindAt = new Date(reminder.remindAt).getTime();
        if (!Number.isFinite(remindAt) || remindAt > now) continue;

        try {
            const notificationPayload = {
                title: `Hatırlatıcı: ${reminder.title}`,
                body: reminder.note || formatDateTimeLabel(reminder.remindAt),
                data: { conversationId: reminder.conversationId }
            };
            if (window.electronAPI?.notify) {
                await window.electronAPI.notify(notificationPayload);
            } else if (typeof showInAppNotification === 'function') {
                showInAppNotification(notificationPayload.title, notificationPayload.body, null, reminder.conversationId);
            } else {
                showToast(`${notificationPayload.title} - ${notificationPayload.body}`, 'info');
            }
        } catch (error) {
            console.warn('Reminder notification failed:', error);
            showToast(`Hatırlatıcı: ${reminder.title}`, 'info');
        }

        reminder.triggeredAt = new Date().toISOString();
        changed = true;
    }

    if (changed) {
        await saveSharedDateReminders();
        refreshReminderActionButtons();
    }
}

async function initializeSharedDateReminders() {
    await loadSharedDateReminders();
    await processDueSharedDateReminders();

    if (!reminderMonitorHandle) {
        reminderMonitorHandle = setInterval(() => {
            processDueSharedDateReminders();
        }, 30000);
    }
}

async function createReminderFromPayload(payload, conversationId = currentConversation?.id) {
    if (!payload?.shareId || !['date', 'reminder'].includes(payload.kind)) {
        showToast('Hatirlatici verisi okunamadi', 'error');
        return;
    }

    if (hasReminderForShare(payload.shareId)) {
        showToast('Bu tarih için hatırlatıcı zaten oluşturuldu', 'info');
        return;
    }

    const remindAt = new Date(getScheduleShareTimestamp(payload)).getTime();
    if (!Number.isFinite(remindAt)) {
        showToast('Hatirlatici tarihi gecersiz', 'error');
        return;
    }

    if (remindAt <= Date.now()) {
        showToast('Gecmis bir tarih icin hatirlatici olusturulamaz', 'error');
        return;
    }

    sharedDateReminders.push({
        id: generateStructuredShareId('reminder'),
        shareId: payload.shareId,
        conversationId: conversationId || null,
        title: payload.title || (payload.kind === 'reminder' ? 'Hatirlatici' : 'Tarih'),
        note: payload.note || '',
        remindAt: new Date(remindAt).toISOString(),
        createdAt: new Date().toISOString()
    });

    await saveSharedDateReminders();
    refreshReminderActionButtons();
    await loadConversationDateShares();
    showToast(payload.kind === 'reminder' ? 'Hatirlatici kuruldu' : 'Hatirlatici olusturuldu', 'success');
}

function getMessagePreviewText(message, options = {}) {
    const emptyFallback = options.emptyFallback ?? 'Mesaj';
    if (!message) {
        return emptyFallback;
    }

    const structuredShare = getStructuredSharePayload(message);
    if (structuredShare?.kind === 'contact') {
        return '👤 Kişi paylaştı';
    }
    if (structuredShare?.kind === 'group') {
        return '👥 Grup paylaştı';
    }
    if (structuredShare?.kind === 'event') {
        return '🗓️ Etkinlik paylaştı';
    }
    if (structuredShare?.kind === 'date') {
        return '⏰ Tarih paylaştı';
    }
    if (structuredShare?.kind === 'location') {
        return '📍 Konum paylasti';
    }
    if (structuredShare?.kind === 'reminder') {
        return '⏰ Hatirlatici paylasti';
    }

    const messageType = message.messageType || message.message_type || 'text';
    if (messageType !== 'text') {
        return getMessageTypeText(messageType);
    }

    const content = typeof message.content === 'string' ? message.content.trim() : '';
    return content || emptyFallback;
}

// ---- Shared contact / group cards ----
const SPC_ICONS = {
    contact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="10" r="3"/><path d="M7.5 17.5a4.5 4.5 0 0 1 9 0"/></svg>',
    group: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.6"/><path d="M17.5 14.2A5 5 0 0 1 21.500 19"/></svg>',
    addFriend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="10" cy="7" r="3.5"/><path d="M4 20a6 6 0 0 1 9-5.200M18 14v6M15 17h6"/></svg>',
    message: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 17 17 7M9 7h8v8"/></svg>'
};
const SHARE_PREVIEW_TTL = 60 * 1000;
// "contact:5" / "group:9" -> { data, at, failed }. Cards render from the message
// first and are redrawn once the live details arrive.
const sharePreviewCache = new Map();
const sharePreviewRequests = new Set();

const attrText = (value) => escapeHtml(String(value ?? '')).replace(/"/g, '&quot;');

async function fetchGroupSharePreview(groupId) {
    const token = await window.electronAPI.store.get('token');
    const response = await fetch(`${API_URL}/groups/${groupId}/share-preview`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await response.json();
    if (data.success) return { data: data.data };
    // 403: closed to joining, 404: deleted. Anything else is a passing error.
    return { data: null, closed: response.status === 403 || response.status === 404 };
}

function getSharePreview(kind, id) {
    const key = `${kind}:${id}`;
    const cached = sharePreviewCache.get(key);
    if (Number.isInteger(id) && !sharePreviewRequests.has(key) && (!cached || Date.now() - cached.at > SHARE_PREVIEW_TTL)) {
        sharePreviewRequests.add(key);
        const request = kind === 'contact'
            ? fetchProfileData(id, { force: true }).then((data) => ({ data }))
            : fetchGroupSharePreview(id);
        request
            .catch(() => ({ data: cached?.data || null }))
            .then((result) => {
                sharePreviewCache.set(key, { ...result, at: Date.now() });
                redrawShareCards(kind, id);
            })
            .finally(() => sharePreviewRequests.delete(key));
    }
    return cached || {};
}

function redrawShareCards(kind, id) {
    const cards = chatMessages?.querySelectorAll(`.spc[data-share-key="${kind}:${id}"]`) || [];
    if (!cards.length) return;
    const atBottom = chatMessages.scrollHeight - chatMessages.scrollTop - chatMessages.clientHeight < 60;
    cards.forEach((card) => {
        const payload = decodeSharePayloadFromAttribute(card.closest('.message')?.dataset.structuredSharePayload);
        if (payload) card.outerHTML = kind === 'contact' ? renderContactShareContent(payload) : renderGroupShareContent(payload);
    });
    if (atBottom) chatMessages.scrollTop = chatMessages.scrollHeight;
}

function shareCardHtml({ kind, id, label, banner, blurBanner, avatar, fallbackAvatar, title, subtitle, text, details, primary, secondary }) {
    const defaultBanner = `../../assets/images/share-banner-${kind}.svg`;
    return `
        <div class="spc spc-${kind}" data-share-key="${kind}:${id}">
            <div class="spc-label">${SPC_ICONS[kind]}${label}</div>
            <div class="spc-card">
                <div class="spc-banner${banner && blurBanner ? ' is-blurred' : ''}">
                    <img src="${attrText(banner || defaultBanner)}" alt="" onerror="this.onerror=null;this.parentElement.classList.remove('is-blurred');this.src='${defaultBanner}'">
                </div>
                <div class="spc-body">
                    <div class="spc-head">
                        <img class="spc-avatar" src="${attrText(avatar)}" alt="" onerror="this.onerror=null;this.src='${fallbackAvatar}'">
                        <div class="spc-names">
                            <div class="spc-title">${escapeHtml(title)}</div>
                            <div class="spc-subtitle">${escapeHtml(subtitle)}</div>
                        </div>
                    </div>
                    ${text ? `<p class="spc-text">${escapeHtml(text)}</p>` : ''}
                    ${details || ''}
                    <button type="button" class="spc-primary"${primary.action ? ` onclick="${primary.action}"` : ' disabled'}>${primary.icon}${primary.label}</button>
                    <button type="button" class="spc-secondary" onclick="${secondary.action}">${secondary.label}${SPC_ICONS.arrow}</button>
                </div>
            </div>
        </div>
    `;
}

function renderContactShareContent(payload) {
    const userId = parseInt(payload?.userId, 10);
    const profile = getSharePreview('contact', userId).data;
    const isSelf = String(userId) === String(currentUser?.id);
    const isFriend = !!profile?.isFriend || !!friendsCache?.some((friend) => String(friend.id) === String(userId));
    const rawAvatar = profile?.avatarUrl || payload?.avatarUrl;
    const banner = profile?.profileBannerUrl || '';

    const badges = [
        ...(profile?.isVerified ? [`<span class="spc-badge is-verified"${badgeTipAttrs('Doğrulanmış hesap')}>${PF_ICONS.shield}</span>`] : []),
        ...fullProfileBadgeList(profile).slice(0, 8).map((badge) => `<span class="spc-badge"${badgeStyle(badge)}${badgeTipAttrs(badge.name, badge.description, badge)}>${badgeIconMarkup(badge)}</span>`)
    ];

    let primary = { icon: SPC_ICONS.addFriend, label: 'Arkadaş ekle', action: `sendFriendRequest(${userId})` };
    if (isSelf) primary = { icon: SPC_ICONS.contact, label: 'Bu sensin', action: '' };
    else if (isFriend) primary = { icon: SPC_ICONS.message, label: 'Mesaj gönder', action: `startChatWithUser(${userId})` };

    return shareCardHtml({
        kind: 'contact',
        id: userId,
        label: 'Kişi paylaşımı',
        banner: banner ? normalizeMediaUrl(banner) : '',
        avatar: rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_AVATAR,
        fallbackAvatar: DEFAULT_AVATAR,
        title: payload?.displayName || profile?.displayName || payload?.username || 'Kullanıcı',
        subtitle: `@${profile?.username || payload?.username || ''}`,
        text: profile?.bio || '',
        details: badges.length ? `<div class="spc-badges">${badges.join('')}</div>` : '',
        primary,
        secondary: { label: 'Profili görüntüle', action: `viewUserProfile(${userId})` }
    });
}

function renderGroupShareContent(payload) {
    const groupId = parseInt(payload?.groupId, 10);
    const { data: group, closed } = getSharePreview('group', groupId);
    const isMember = !!group?.isMember || conversations.some(
        (conversation) => conversation?.type === 'group' && String(conversation.id) === String(groupId)
    );
    const rawAvatar = group ? group.avatarUrl : payload?.avatarUrl;
    const avatar = rawAvatar ? getAvatarUrl(rawAvatar) : '';
    const memberCount = group?.memberCount ?? payload?.memberCount;
    const isOpen = group ? group.isShareable : !closed;

    let primary = { icon: SPC_ICONS.group, label: 'Gruba katıl', action: `joinSharedGroup(${groupId})` };
    if (isMember) primary = { icon: SPC_ICONS.message, label: 'Grubu aç', action: `openConversation(${groupId})` };
    else if (!isOpen) primary = { icon: SPC_ICONS.group, label: 'Katılıma kapalı', action: '' };

    return shareCardHtml({
        kind: 'group',
        id: groupId,
        label: 'Grup paylaşımı',
        // Groups have no banner of their own, so the picture doubles as one.
        banner: avatar,
        blurBanner: true,
        avatar: avatar || DEFAULT_GROUP,
        fallbackAvatar: DEFAULT_GROUP,
        title: group?.name || payload?.name || 'Grup',
        subtitle: Number.isFinite(memberCount) ? `${memberCount} üye` : 'Grup',
        text: group ? group.description : payload?.description,
        details: `
            <div class="spc-info">
                <span class="spc-online">${group ? `<i></i>${Number(group.onlineCount) || 0} çevrimiçi` : ''}</span>
                <span>${isOpen ? 'Herkese açık' : 'Katılıma kapalı'}</span>
            </div>`,
        primary,
        secondary: { label: 'Grubu görüntüle', action: isMember ? `openGroupInfo(${groupId})` : `openGroupSharePreview(${groupId}, this)` }
    });
}

// Non-members can't open the group info screen, so they get the card's details
// with the full description.
function openGroupSharePreview(groupId, trigger) {
    const payload = decodeSharePayloadFromAttribute(trigger?.closest('.message')?.dataset.structuredSharePayload);
    if (!payload) return;
    document.getElementById('group-share-preview')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'spc-overlay';
    overlay.id = 'group-share-preview';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Grup önizlemesi');
    overlay.innerHTML = renderGroupShareContent(payload);
    const secondary = overlay.querySelector('.spc-secondary');
    secondary.removeAttribute('onclick');
    secondary.textContent = 'Kapat';

    const close = () => {
        overlay.remove();
        document.removeEventListener('keydown', onKeydown, true);
        trigger?.focus?.();
    };
    const onKeydown = (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        close();
    };
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay || event.target.closest('button')) close();
    });
    document.addEventListener('keydown', onKeydown, true);
    document.body.appendChild(overlay);
    (overlay.querySelector('.spc-primary:not(:disabled)') || secondary).focus();
}

function renderEventShareContent(payload) {
    const eventModeLabels = {
        online: 'Çevrimiçi',
        physical: 'Yüz yüze',
        hybrid: 'Hibrit'
    };
    const linkAction = payload?.url
        ? `<a href="${escapeHtml(payload.url)}" class="btn btn-sm btn-secondary external-link" data-url="${escapeHtml(payload.url)}">Bağlantıyı Aç</a>`
        : '';

    return `
        <div class="share-card share-card-event">
            <div class="share-card-badge">Etkinlik</div>
            <div class="share-card-header compact">
                <div class="share-card-meta">
                    <div class="share-card-title">${escapeHtml(payload?.title || 'Etkinlik')}</div>
                    <div class="share-card-subtitle">${escapeHtml(eventModeLabels[payload?.mode] || 'Etkinlik')}</div>
                </div>
            </div>
            <div class="share-card-detail-list">
                <div class="share-card-detail"><strong>Takvim</strong><span>${escapeHtml(formatDateRangeLabel(payload?.startsAt, payload?.endsAt) || 'Tarih yok')}</span></div>
                ${payload?.location ? `<div class="share-card-detail"><strong>Konum</strong><span>${escapeHtml(payload.location)}</span></div>` : ''}
            </div>
            ${payload?.description ? `<div class="share-card-description">${escapeHtml(payload.description)}</div>` : ''}
            <div class="share-card-actions">
                ${linkAction}
            </div>
        </div>
    `;
}

function renderDateShareContent(payload) {
    const reminderCreated = hasReminderForShare(payload?.shareId);
    const encodedPayload = encodeSharePayloadForAttribute(payload);
    const labels = getReminderActionLabels(payload);

    return `
        <div class="share-card share-card-date">
            <div class="share-card-badge">Tarih</div>
            <div class="share-card-header compact">
                <div class="share-card-meta">
                    <div class="share-card-title">${escapeHtml(payload?.title || 'Tarih')}</div>
                    <div class="share-card-subtitle">${escapeHtml(formatDateTimeLabel(getScheduleShareTimestamp(payload), { includeWeekday: true }) || 'Tarih yok')}</div>
                </div>
            </div>
            ${payload?.note ? `<div class="share-card-description">${escapeHtml(payload.note)}</div>` : ''}
            <div class="share-card-actions">
                <button
                    class="btn btn-sm ${reminderCreated ? 'btn-secondary' : 'btn-primary'} shared-reminder-action"
                    data-reminder-share-id="${escapeHtml(payload?.shareId || '')}"
                    data-share-payload="${escapeHtml(encodedPayload)}"
                    data-reminder-label-idle="${escapeHtml(labels.idle)}"
                    data-reminder-label-ready="${escapeHtml(labels.ready)}"
                    ${reminderCreated ? 'disabled' : ''}
                >${reminderCreated ? labels.ready : labels.idle}</button>
            </div>
        </div>
    `;
}

function renderLocationShareContent(payload) {
    const title = payload?.title || payload?.address || 'Konum';
    const address = String(payload?.address || '').trim();
    const note = String(payload?.note || '').trim();
    const latitude = getFiniteCoordinateValue(payload?.latitude);
    const longitude = getFiniteCoordinateValue(payload?.longitude);
    const hasCoordinates = latitude !== null && longitude !== null;
    const coordinatesLabel = hasCoordinates
        ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`
        : '';
    const mapUrl = buildLocationShareMapUrl(payload);
    const liveActive = payload?.live && payload?.liveUntil && new Date(payload.liveUntil).getTime() > Date.now();
    const badge = payload?.live
        ? (liveActive ? `Canlı · ${escapeHtml(liveUntilLabel(payload.liveUntil))}'e kadar` : 'Canlı konum sona erdi')
        : 'Konum';
    const mapPreview = hasCoordinates ? `
            <div class="share-card-map" aria-hidden="true">
                <div class="share-card-map-tiles">${locTilesHtml(latitude, longitude, 15, 320, 140)}</div>
                <svg class="share-card-map-pin" viewBox="0 0 24 32"><path d="M12 0C5.4 0 0 5.2 0 11.6 0 20.3 12 32 12 32s12-11.7 12-20.4C24 5.2 18.6 0 12 0Z"/><circle cx="12" cy="11.5" r="4.6"/></svg>
            </div>` : '';

    return `
        <div class="share-card share-card-location${liveActive ? ' is-live' : ''}">
            ${mapPreview}
            <div class="share-card-badge">${badge}</div>
            <div class="share-card-header compact">
                <div class="share-card-meta">
                    <div class="share-card-title">${escapeHtml(title)}</div>
                    <div class="share-card-subtitle">${escapeHtml(address || (hasCoordinates ? 'Koordinat paylasimi' : 'Konum karti'))}</div>
                </div>
            </div>
            <div class="share-card-detail-list">
                ${address ? `<div class="share-card-detail"><strong>Adres</strong><span>${escapeHtml(address)}</span></div>` : ''}
                ${coordinatesLabel ? `<div class="share-card-detail"><strong>Koordinat</strong><span>${escapeHtml(coordinatesLabel)}</span></div>` : ''}
            </div>
            ${note ? `<div class="share-card-description">${escapeHtml(note)}</div>` : ''}
            <div class="share-card-actions">
                ${mapUrl ? `<a href="${escapeHtml(mapUrl)}" class="btn btn-sm btn-secondary external-link" data-url="${escapeHtml(mapUrl)}">Haritada Ac</a>` : ''}
            </div>
        </div>
    `;
}

function renderReminderShareContent(payload) {
    const reminderCreated = hasReminderForShare(payload?.shareId);
    const encodedPayload = encodeSharePayloadForAttribute(payload);
    const labels = getReminderActionLabels(payload);

    return `
        <div class="share-card share-card-reminder">
            <div class="share-card-badge">Hatirlatici</div>
            <div class="share-card-header compact">
                <div class="share-card-meta">
                    <div class="share-card-title">${escapeHtml(payload?.title || 'Hatirlatici')}</div>
                    <div class="share-card-subtitle">${escapeHtml(formatDateTimeLabel(getScheduleShareTimestamp(payload), { includeWeekday: true }) || 'Zaman yok')}</div>
                </div>
            </div>
            ${payload?.note ? `<div class="share-card-description">${escapeHtml(payload.note)}</div>` : ''}
            <div class="share-card-actions">
                <button
                    class="btn btn-sm ${reminderCreated ? 'btn-secondary' : 'btn-primary'} shared-reminder-action"
                    data-reminder-share-id="${escapeHtml(payload?.shareId || '')}"
                    data-share-payload="${escapeHtml(encodedPayload)}"
                    data-reminder-label-idle="${escapeHtml(labels.idle)}"
                    data-reminder-label-ready="${escapeHtml(labels.ready)}"
                    ${reminderCreated ? 'disabled' : ''}
                >${reminderCreated ? labels.ready : labels.idle}</button>
            </div>
        </div>
    `;
}

async function loadConversationWallpapers() {
    try {
        const stored = await window.electronAPI.store.get('conversationWallpapers');
        conversationWallpapers = stored && typeof stored === 'object' ? stored : {};
    } catch (error) {
        console.warn('Failed to load conversation wallpapers:', error);
        conversationWallpapers = {};
    }
}

async function saveConversationWallpapers() {
    try {
        await window.electronAPI.store.set('conversationWallpapers', conversationWallpapers);
    } catch (error) {
        console.warn('Failed to save conversation wallpapers:', error);
    }
}

function setChatWallpaperImage(dataUrl) {
    const value = dataUrl ? `url("${dataUrl}")` : 'none';
    document.documentElement.style.setProperty('--chat-wallpaper-image', value);
}

async function applyConversationWallpaper(conversationId) {
    const key = conversationId ? String(conversationId) : '';
    const wallpaper = key ? conversationWallpapers[key] : '';
    if (wallpaper) {
        setChatWallpaperImage(wallpaper);
        return;
    }
    try {
        const globalWallpaper = await window.electronAPI.store.get('chatWallpaper');
        setChatWallpaperImage(globalWallpaper || '');
    } catch (error) {
        setChatWallpaperImage('');
    }
}

function openChatWallpaperPicker(conversationId) {
    if (!conversationId) return;
    pendingWallpaperConversationId = String(conversationId);
    const input = document.getElementById('chat-wallpaper-input');
    if (input) {
        input.value = '';
        input.click();
    }
}

async function clearConversationWallpaper(conversationId) {
    const key = conversationId ? String(conversationId) : '';
    if (!key) return;
    if (conversationWallpapers[key]) {
        delete conversationWallpapers[key];
        await saveConversationWallpapers();
    }
    await applyConversationWallpaper(key);
    showToast('Sohbet arka planı sıfırlandı', 'success');
}

async function handleChatWallpaperInputChange(e) {
    const file = e.target.files?.[0];
    const targetConversationId = pendingWallpaperConversationId;
    pendingWallpaperConversationId = null;
    if (!file || !targetConversationId) return;
    if (!file.type.startsWith('image/')) {
        showToast('Lütfen bir resim dosyası seçin', 'error');
        return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
        const result = reader.result;
        if (typeof result !== 'string') return;
        conversationWallpapers[targetConversationId] = result;
        await saveConversationWallpapers();
        await applyConversationWallpaper(targetConversationId);
        showToast('Sohbet arka planı güncellendi', 'success');
    };
    reader.readAsDataURL(file);
}

// Load conversations
async function loadConversations() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        const data = await response.json();
        console.log('Load conversations response:', data);
        
        if (data.success) {
            // Backend returns data.data array
            conversations = data.data || data.conversations || [];
            renderConversations();
            
            // Auto-join all conversations to receive messages
            joinAllConversations();
        }
    } catch (error) {
        console.error('Load conversations error:', error);
    }
}

// Join all conversations to receive messages even when not viewing them
function joinAllConversations() {
    if (!window.socketManager?.isConnected()) {
        console.log('🟠 Socket not connected, cannot join conversations');
        return;
    }
    
    conversations.forEach(conv => {
        console.log(`🔵 Joining conversation room: ${conv.id}`);
        window.socketManager.joinConversation(conv.id);
    });
    console.log(`🟢 Joined ${conversations.length} conversation rooms`);
}

// Render conversations list
function renderConversations() {
    console.log('renderConversations called, conversations count:', conversations.length);
    const emptyChats = document.getElementById('empty-chats');
    const emptyGroups = document.getElementById('empty-groups');

    // Backend uses type: 'private' or 'group', not isGroup boolean
    const privateConversations = conversations.filter(c => c.type === 'private');
    const groupConversations = conversations.filter(c => c.type === 'group');
    
    const mergedPrivateConversations = buildPrivateConversationList(privateConversations);
    const chatItems = mergedPrivateConversations.map(conv => createChatItem(conv));
    const groupItems = groupConversations.map(conv => createChatItem(conv));
    
    console.log('Private chats:', chatItems.length, 'Groups:', groupItems.length);

    // Render private chats - use chatItemsContainer to preserve list-header
    if (chatItemsContainer) {
        if (chatItems.length > 0) {
            chatItemsContainer.innerHTML = chatItems.join('');
            if (emptyChats) {
                emptyChats.classList.add('hidden');
            }
        } else {
            chatItemsContainer.innerHTML = '';
            if (emptyChats) {
                emptyChats.classList.remove('hidden');
            }
        }
    }

    // Render groups - use groupItemsContainer to preserve list-header
    if (groupItemsContainer) {
        if (groupItems.length > 0) {
            groupItemsContainer.innerHTML = groupItems.join('');
            if (emptyGroups) {
                emptyGroups.classList.add('hidden');
            }
        } else {
            groupItemsContainer.innerHTML = '';
            if (emptyGroups) {
                emptyGroups.classList.remove('hidden');
            }
        }
    }
    
    // Re-attach click events to chat items (backup method)
    attachChatItemClickEvents();
}

// Attach click events to chat items - DISABLED, using event delegation instead
function attachChatItemClickEvents() {
    // Event delegation is used in setupEventListeners() 
    // This function is kept for compatibility but does nothing
    console.log('Chat items count:', document.querySelectorAll('.chat-item').length);
}

// Default avatars
const DEFAULT_AVATAR = '../../assets/images/default-avatar.svg';
const DEFAULT_GROUP = '../../assets/images/default-group.svg';

// Create chat item HTML
function createChatItem(conversation) {
    // Backend already provides name, avatarUrl, otherUser
    console.log('Creating chat item for conversation:', conversation.id, conversation.name);
    const isGroup = conversation.type === 'group';
    const name = conversation.name || conversation.otherUser?.displayName || conversation.otherUser?.username || 'Kullanıcı';
    const rawAvatar = conversation.avatarUrl || conversation.otherUser?.avatarUrl || conversation.otherUser?.avatar_url;
    const avatar = rawAvatar ? getAvatarUrl(rawAvatar) : (isGroup ? DEFAULT_GROUP : DEFAULT_AVATAR);
    const lastMessage = conversation.isPlaceholder
        ? 'Henüz mesaj yok'
        : getMessagePreviewText(conversation.lastMessage, { emptyFallback: '' });
    const time = conversation.lastMessage?.createdAt ? formatTime(conversation.lastMessage.createdAt) : '';
    const unread = conversation.unreadCount || 0;
    const isOnline = !isGroup && conversation.otherUser?.status === 'online';
    const userId = !isGroup ? (conversation.otherUser?.id || conversation.otherUser?.user_id) : null;
    const conversationAttr = conversation.id ? `data-conversation-id="${conversation.id}"` : '';
    const userAttr = userId ? `data-user-id="${userId}"` : '';
    const placeholderAttr = conversation.isPlaceholder ? 'data-placeholder="true"' : '';

    return `
        <div class="chat-item${currentConversation?.id === conversation.id ? ' active' : ''}${conversation.isPlaceholder ? ' placeholder' : ''}${unread > 0 ? ' has-unread' : ''}" 
             ${conversationAttr}
             ${userAttr}
             ${placeholderAttr}
             style="cursor: pointer !important;">
            <div class="avatar avatar-md">
                <img src="${avatar}" alt="${escapeHtml(name)}" onerror="this.src='${isGroup ? DEFAULT_GROUP : DEFAULT_AVATAR}'">
                ${isOnline ? '<span class="status-indicator online"></span>' : ''}
            </div>
            <div class="chat-item-info">
                <div class="chat-item-header">
                    <span class="chat-item-name">${escapeHtml(name)}</span>${isGroup && conversation.id ? window.groupCalls?.badge(conversation.id) || '' : ''}
                    <span class="chat-item-time">${time}</span>
                </div>
                <div class="chat-item-preview">
                    <span class="chat-item-message">${escapeHtml(lastMessage)}</span>
                    ${unread > 0 ? `<span class="chat-item-unread">${unread > 99 ? '99+' : unread}</span>` : ''}
                </div>
            </div>
        </div>
    `;
}

// Open conversation
async function openConversation(conversationId) {
    console.log('openConversation called with:', conversationId);
    
    if (!conversationId) {
        console.error('No conversationId provided');
        return;
    }
    
    try {
        hideChatDropzone(true);
        const token = await window.electronAPI.store.get('token');
        console.log('Token exists:', !!token);
        
        if (!token) {
            console.error('No token found');
            return;
        }
        
        // Leave previous conversation (safe check)
        if (currentConversation && window.socketManager?.isConnected()) {
            try {
                window.socketManager.leaveConversation(currentConversation.id);
            } catch (e) {
                console.warn('Error leaving conversation:', e);
            }
        }

        const cachedConversation = conversations.find(conv => String(conv.id) === String(conversationId));
        if (String(currentConversation?.id) !== String(conversationId)) dmAttachments.clear();
        if (cachedConversation) {
            currentConversation = cachedConversation;
            updateChatHeader();
            if (chatMessages) {
                chatMessages.innerHTML = `
                    <div class="messages-loader">
                        <div class="loader-spinner"></div>
                        <span>Mesajlar yükleniyor...</span>
                    </div>
                `;
            }
            if (chatEmpty) chatEmpty.classList.add('hidden');
            if (chatActive) chatActive.classList.remove('hidden');
            document.querySelectorAll('.chat-item').forEach(item => {
                item.classList.toggle('active', item.dataset.conversationId == conversationId);
            });
        }

        // Get conversation details
        console.log('Fetching conversation:', `${API_URL}/chats/${conversationId}`);
        const conversationRequest = fetch(`${API_URL}/chats/${conversationId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const messagesRequest = fetch(`${API_URL}/chats/${conversationId}/messages?limit=${MESSAGES_PER_PAGE}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const wallpaperRequest = applyConversationWallpaper(conversationId).catch((error) => {
            console.warn('Conversation wallpaper could not be applied:', error);
        });

        const response = await conversationRequest;

        if (!response.ok) {
            console.error('HTTP error:', response.status, response.statusText);
            return;
        }

        const data = await response.json();
        console.log('Get conversation response:', data);
        
        if (!data.success) {
            console.error('Failed to get conversation:', data.message);
            return;
        }

        // Backend returns data.data
        currentConversation = data.data || data.conversation;
        console.log('Current conversation set:', currentConversation);

        loadInteractionAssets();

        if (currentConversation.type === 'group') {
            setInfoPanelVisibility(false);
        } else {
            updatePanelResizeHandleState();
        }

        await wallpaperRequest;

        // Check if blocked (for private conversations)
        const isBlocked = currentConversation.isBlocked || currentConversation.otherUser?.isBlocked;
        handleBlockedState(isBlocked);

        // Join conversation room (only if socket is connected)
        if (window.socketManager?.isConnected()) {
            try {
                window.socketManager.joinConversation(conversationId);
            } catch (e) {
                console.warn('Error joining conversation:', e);
            }
        }

        // Reset lazy loading state for new conversation
        isLoadingMessages = false;
        hasMoreMessages = true;
        oldestMessageId = null;

        // Load initial messages (only last MESSAGES_PER_PAGE)
        console.log('Fetching initial messages...');
        const messagesResponse = await messagesRequest;
        const messagesData = await messagesResponse.json();
        console.log('Messages response:', messagesData);
        const messages = messagesData.data || messagesData.messages || [];

        // Track oldest message for pagination
        if (messages.length > 0) {
            oldestMessageId = messages[0].id;
            hasMoreMessages = messages.length >= MESSAGES_PER_PAGE;
        } else {
            hasMoreMessages = false;
        }

        // Update UI
        updateChatHeader();
        renderMessages(messages);
        if (currentConversation.type !== 'group' && isInfoPanelCurrentlyVisible()) {
            updateInfoPanel();
        }
        
        // Setup scroll listener for lazy loading
        setupMessageScrollListener();

        // Show active chat
        console.log('Showing active chat, hiding empty');
        if (chatEmpty) chatEmpty.classList.add('hidden');
        if (chatActive) chatActive.classList.remove('hidden');

        // Mark active in list
        document.querySelectorAll('.chat-item').forEach(item => {
            item.classList.toggle('active', item.dataset.conversationId == conversationId);
        });

        // Mark messages as read
        markMessagesAsRead();

        // Focus message input
        if (messageInput) messageInput.focus();
        console.log('openConversation completed successfully');
    } catch (error) {
        console.error('Open conversation error:', error);
    }
}

async function refreshCurrentConversationMessages() {
    if (!currentConversation) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages?limit=${MESSAGES_PER_PAGE}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        const messages = data.data || data.messages || [];

        if (messages.length > 0) {
            oldestMessageId = messages[0].id;
            hasMoreMessages = messages.length >= MESSAGES_PER_PAGE;
        } else {
            oldestMessageId = null;
            hasMoreMessages = false;
        }

        renderMessages(messages);
        markMessagesAsRead();
    } catch (error) {
        console.error('Refresh conversation messages error:', error);
    }
}

// Update chat header
function updateChatHeader() {
    const chatAvatar = document.getElementById('chat-avatar');
    const chatName = document.getElementById('chat-header-name');
    const chatStatus = document.getElementById('chat-header-status');
    const statusIndicator = document.getElementById('chat-status-indicator');

    window.groupCalls?.render();
    if (!currentConversation) return;

    const isGroup = currentConversation.type === 'group';
    const otherUser = currentConversation.otherUser;
    
    if (isGroup) {
        if (chatAvatar) chatAvatar.src = getAvatarUrl(currentConversation.avatarUrl) || DEFAULT_GROUP;
        if (chatName) chatName.textContent = currentConversation.name || 'Grup';
        if (chatStatus) chatStatus.textContent = `${currentConversation.members?.length || 0} üye`;
        if (statusIndicator) statusIndicator.className = 'status-indicator';
    } else if (otherUser) {
        if (chatAvatar) chatAvatar.src = getAvatarUrl(otherUser.avatarUrl || otherUser.avatar_url);
        if (chatName) chatName.textContent = otherUser.displayName || otherUser.display_name || otherUser.username || 'Kullanıcı';
        if (chatStatus) {
            chatStatus.textContent = otherUser.status === 'online' 
                ? 'Çevrimiçi' 
                : `Son görülme: ${formatTime(otherUser.lastSeen || otherUser.last_seen)}`;
        }
        if (statusIndicator) {
            statusIndicator.className = `status-indicator ${otherUser.status || 'offline'}`;
        }
    } else {
        // Fallback for conversations without otherUser data
        if (chatAvatar) chatAvatar.src = getAvatarUrl(currentConversation.avatarUrl);
        if (chatName) chatName.textContent = currentConversation.name || 'Sohbet';
        if (chatStatus) chatStatus.textContent = '';
        if (statusIndicator) statusIndicator.className = 'status-indicator offline';
    }
}

// Render messages
function renderMessages(messages) {
    if (!chatMessages) return;

    const visibleMessages = (messages || []).filter(
        (message) => !(message.isDeleted || message.is_deleted)
    );
    let html = '';
    let lastDate = null;

    visibleMessages.forEach((message, index) => {
        const messageDate = new Date(message.createdAt).toDateString();
        
        // Add date separator
        if (messageDate !== lastDate) {
            html += createDateSeparator(message.createdAt);
            lastDate = messageDate;
        }

        html += createMessageBubble(message);
    });

    chatMessages.innerHTML = html;
    initializeMessageAudioPlayers(chatMessages);
    refreshReminderActionButtons();
    scrollToBottom();
}

// Setup scroll listener for lazy loading older messages
function setupMessageScrollListener() {
    if (!chatMessages) return;
    
    // Remove old listener if exists
    chatMessages.removeEventListener('scroll', handleMessageScroll);
    chatMessages.addEventListener('scroll', handleMessageScroll);
}

// Handle scroll event for lazy loading
function handleMessageScroll() {
    // If scrolled near top (within 100px), load more messages
    if (chatMessages.scrollTop < 100 && hasMoreMessages && !isLoadingMessages) {
        loadMoreMessages();
    }
}

// Load more (older) messages
async function loadMoreMessages() {
    if (!currentConversation || isLoadingMessages || !hasMoreMessages || !oldestMessageId) {
        return;
    }
    
    isLoadingMessages = true;
    
    // Show loading indicator at top
    const loader = document.createElement('div');
    loader.className = 'messages-loader';
    loader.innerHTML = `
        <div class="loader-spinner"></div>
        <span>Eski mesajlar yükleniyor...</span>
    `;
    chatMessages.insertBefore(loader, chatMessages.firstChild);
    
    // Remember scroll position
    const scrollHeightBefore = chatMessages.scrollHeight;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(
            `${API_URL}/chats/${currentConversation.id}/messages?limit=${MESSAGES_PER_PAGE}&before=${oldestMessageId}`,
            { headers: { 'Authorization': `Bearer ${token}` } }
        );
        
        const data = await response.json();
        const olderMessages = data.data || data.messages || [];
        
        // Remove loader
        loader.remove();
        
        if (olderMessages.length === 0) {
            hasMoreMessages = false;
            // Show "no more messages" indicator
            const noMore = document.createElement('div');
            noMore.className = 'messages-start';
            noMore.innerHTML = `<span>💬 Sohbetin başlangıcı</span>`;
            chatMessages.insertBefore(noMore, chatMessages.firstChild);
            return;
        }
        
        // Update oldest message ID
        oldestMessageId = olderMessages[0].id;
        hasMoreMessages = olderMessages.length >= MESSAGES_PER_PAGE;
        
        // Prepend messages to DOM
        prependMessages(olderMessages);
        
        // Restore scroll position (so user doesn't jump)
        const scrollHeightAfter = chatMessages.scrollHeight;
        chatMessages.scrollTop = scrollHeightAfter - scrollHeightBefore;
        
        console.log(`Loaded ${olderMessages.length} older messages`);
        
    } catch (error) {
        console.error('Error loading more messages:', error);
        loader.remove();
    } finally {
        isLoadingMessages = false;
    }
}

// Prepend older messages to the chat
function prependMessages(messages) {
    if (!chatMessages || messages.length === 0) return;
    const visibleMessages = messages.filter(
        (message) => !(message.isDeleted || message.is_deleted)
    );
    if (visibleMessages.length === 0) return;

    let html = '';
    let lastDate = null;
    
    // Get the date of the first currently visible message
    const firstVisibleMessage = chatMessages.querySelector('.message-bubble');
    const firstVisibleDate = firstVisibleMessage?.dataset.createdAt 
        ? new Date(firstVisibleMessage.dataset.createdAt).toDateString() 
        : null;
    
    visibleMessages.forEach((message, index) => {
        const messageDate = new Date(message.createdAt).toDateString();
        
        // Add date separator if different from previous
        if (messageDate !== lastDate) {
            // Don't add separator if it would be the same as the first visible message's date
            if (index === visibleMessages.length - 1 && messageDate === firstVisibleDate) {
                // Skip - we'll let the existing separator handle it
            } else {
                html += createDateSeparator(message.createdAt);
            }
            lastDate = messageDate;
        }
        
        html += createMessageBubble(message);
    });
    
    // Remove duplicate date separators
    const firstChild = chatMessages.firstElementChild;
    if (firstChild?.classList.contains('date-separator') && lastDate === firstVisibleDate) {
        firstChild.remove();
    }
    
    // Insert at the beginning
    chatMessages.insertAdjacentHTML('afterbegin', html);
    initializeMessageAudioPlayers(chatMessages);
    refreshReminderActionButtons();
}

// Create date separator
function createDateSeparator(dateStr) {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    let text;
    if (date.toDateString() === today.toDateString()) {
        text = 'Bugün';
    } else if (date.toDateString() === yesterday.toDateString()) {
        text = 'Dün';
    } else {
        text = date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
    }

    return `<div class="date-separator"><span>${text}</span></div>`;
}

function formatAudioTime(totalSeconds) {
    const safeSeconds = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
    const minutes = String(Math.floor(safeSeconds / 60)).padStart(2, '0');
    const seconds = String(safeSeconds % 60).padStart(2, '0');
    return `${minutes}:${seconds}`;
}

function updateAudioToggleVisual(button, isPlaying) {
    if (!button) return;

    button.innerHTML = isPlaying
        ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 6.75A.75.75 0 0 1 7.75 6h2.5a.75.75 0 0 1 .75.75v10.5a.75.75 0 0 1-.75.75h-2.5A.75.75 0 0 1 7 17.25V6.75Zm6 0A.75.75 0 0 1 13.75 6h2.5a.75.75 0 0 1 .75.75v10.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1-.75-.75V6.75Z"/></svg>`
        : `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.26 1.54.84l8.2-5.18a1 1 0 0 0 0-1.68l-8.2-5.18A1 1 0 0 0 8 6.82Z"/></svg>`;
    button.setAttribute('aria-label', isPlaying ? 'Ses kaydını duraklat' : 'Ses kaydını oynat');
}

const AUDIO_WAVE_BARS = 44;
const audioWaveCache = new Map(); // url -> Promise<{ peaks, duration }>

function audioDuration(player, audio) {
    if (Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    const stored = Number(player.dataset.duration);
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
}

// Deterministic placeholder bars until (or if) the real waveform is decoded.
function seededWave(seed, count) {
    let h = 2166136261;
    for (const ch of String(seed || 'x')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    const out = [];
    for (let k = 0; k < count; k++) {
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        out.push(0.25 + ((h >>> 0) % 1000) / 1000 * 0.65);
    }
    return out;
}

function decodeAudioWave(url) {
    if (audioWaveCache.has(url)) return audioWaveCache.get(url);
    const job = (async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error('audio fetch failed');
        const buffer = await response.arrayBuffer();
        const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        const ctx = new Ctx(1, 2, 44100);
        const audioBuffer = await ctx.decodeAudioData(buffer);
        const data = audioBuffer.getChannelData(0);
        const block = Math.max(1, Math.floor(data.length / AUDIO_WAVE_BARS));
        const peaks = [];
        for (let k = 0; k < AUDIO_WAVE_BARS; k++) {
            let sum = 0;
            for (let n = 0; n < block; n++) {
                const v = data[k * block + n] || 0;
                sum += v * v;
            }
            peaks.push(Math.sqrt(sum / block));
        }
        const max = Math.max(...peaks, 0.0001);
        return { peaks: peaks.map((v) => Math.max(0.12, v / max)), duration: audioBuffer.duration };
    })();
    audioWaveCache.set(url, job);
    job.catch(() => audioWaveCache.delete(url));
    return job;
}

function renderAudioWave(player, peaks) {
    const wave = player.querySelector('[data-audio-wave]');
    if (!wave) return;
    wave.innerHTML = peaks.map((v) => `<span style="height:${Math.round(v * 100)}%"></span>`).join('');
}

function syncAudioPlayer(player) {
    if (!player) return;

    const audio = player.querySelector('[data-audio-source]');
    const toggle = player.querySelector('[data-audio-toggle]');
    const progress = player.querySelector('[data-audio-progress]');
    const current = player.querySelector('[data-audio-current]');
    const duration = player.querySelector('[data-audio-duration]');
    const wave = player.querySelector('[data-audio-wave]');
    if (!audio || !toggle) return;

    const total = audioDuration(player, audio);
    const currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const ratio = total > 0 ? Math.min(1, currentTime / total) : 0;
    if (progress) progress.value = String(ratio * 100);

    if (current) current.textContent = formatAudioTime(currentTime);
    if (duration) duration.textContent = formatAudioTime(total);
    if (wave) {
        const bars = wave.children;
        const played = Math.round(ratio * bars.length);
        for (let k = 0; k < bars.length; k++) bars[k].classList.toggle('is-played', k < played);
        wave.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    }

    const isPlaying = !audio.paused && !audio.ended;
    player.classList.toggle('is-playing', isPlaying);
    player.classList.toggle('is-error', Boolean(audio.dataset.loadError));
    updateAudioToggleVisual(toggle, isPlaying);
}

function pauseOtherAudioPlayers(activeAudio) {
    document.querySelectorAll('.message-audio-element').forEach((audio) => {
        if (audio !== activeAudio) {
            audio.pause();
        }
    });
}

function bindAudioPlayer(player) {
    if (!player || player.dataset.initialized === 'true') return;

    const audio = player.querySelector('[data-audio-source]');
    const toggle = player.querySelector('[data-audio-toggle]');
    const wave = player.querySelector('[data-audio-wave]');
    const speedBtn = player.querySelector('[data-audio-speed]');
    const volume = player.querySelector('[data-audio-volume]');
    const progress = player.querySelector('[data-audio-progress]');
    const label = player.querySelector('.message-audio-label');
    if (!audio || !toggle) return;

    const sync = () => syncAudioPlayer(player);

    if (wave) {
        renderAudioWave(player, seededWave(player.dataset.waveSeed || audio.src, AUDIO_WAVE_BARS));
        // Note: decoding the file (OfflineAudioContext) crashes the Electron 28
        // renderer on WebM/Opus voice notes, so the bars use a stable pattern.

        const seekTo = (clientX) => {
            const rect = wave.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
            const total = audioDuration(player, audio);
            if (total > 0) audio.currentTime = ratio * total;
            sync();
        };
        let dragging = false;
        wave.addEventListener('pointerdown', (event) => {
            dragging = true;
            wave.setPointerCapture?.(event.pointerId);
            seekTo(event.clientX);
        });
        wave.addEventListener('pointermove', (event) => { if (dragging) seekTo(event.clientX); });
        wave.addEventListener('pointerup', () => { dragging = false; });
        wave.addEventListener('keydown', (event) => {
            const total = audioDuration(player, audio);
            if (!total) return;
            if (event.key === 'ArrowRight') audio.currentTime = Math.min(total, audio.currentTime + 5);
            else if (event.key === 'ArrowLeft') audio.currentTime = Math.max(0, audio.currentTime - 5);
            else return;
            event.preventDefault();
            sync();
        });
    }

    speedBtn?.addEventListener('click', () => {
        const speeds = [1, 1.5, 2];
        const next = speeds[(speeds.indexOf(audio.playbackRate) + 1) % speeds.length] || 1;
        audio.playbackRate = next;
        speedBtn.textContent = `${next}x`;
    });

    volume?.addEventListener('input', () => {
        audio.volume = Number(volume.value);
        player.classList.toggle('is-silent', audio.volume === 0);
    });

    toggle.addEventListener('click', async () => {
        if (audio.dataset.loadError) return;
        try {
            if (!audio.paused) {
                audio.pause();
                return;
            }
            pauseOtherAudioPlayers(audio);
            await audio.play();
        } catch (error) {
            console.warn('Audio playback error:', error);
        } finally {
            sync();
        }
    });

    progress?.addEventListener('input', () => {
        const total = audioDuration(player, audio);
        if (total <= 0) return;
        audio.currentTime = (Number(progress.value) / 100) * total;
        sync();
    });

    // MediaRecorder WebM files report an infinite duration until seeked once.
    audio.addEventListener('loadedmetadata', () => {
        if (!Number.isFinite(audio.duration)) {
            const restore = () => {
                audio.removeEventListener('timeupdate', restore);
                audio.currentTime = 0;
                sync();
            };
            audio.addEventListener('timeupdate', restore);
            try { audio.currentTime = 1e7; } catch (_) { /* ignore */ }
        }
        sync();
    });
    audio.addEventListener('durationchange', sync);
    audio.addEventListener('timeupdate', sync);
    audio.addEventListener('play', sync);
    audio.addEventListener('pause', sync);
    audio.addEventListener('ended', () => {
        audio.currentTime = 0;
        sync();
    });
    audio.addEventListener('error', () => {
        audio.dataset.loadError = 'true';
        if (label) label.textContent = 'Ses kaydı yüklenemedi';
        toggle.disabled = true;
        sync();
    });

    player.dataset.initialized = 'true';
    sync();
}

function initializeMessageAudioPlayers(root = document) {
    root.querySelectorAll('.message-audio-player').forEach(bindAudioPlayer);
}

// Create message bubble
function createMessageBubble(message) {
    const isSent = idsMatch(getMessageSenderId(message), currentUser?.id);
    const sender = message.sender || {};
    const senderName = sender.displayName || sender.display_name || sender.username || 'Kullanıcı';
    const time = formatTime(message.createdAt);
    const status = getMessageStatus(message);
    const isPinned = message.isPinned || message.is_pinned;
    const isStarred = message.isStarred || message.is_starred;
    const isDeleted = message.isDeleted || message.is_deleted;
    const deletedAt = message.deletedAt || message.deleted_at;
    const structuredShare = getStructuredSharePayload(message);
    const derivedMessageType = getDerivedMessageType(message);
    const previewText = getMessagePreviewText(message);
    const isShareCardMessage = ['contact_share', 'group_share', 'event_share', 'date_share', 'location_share', 'reminder_share'].includes(derivedMessageType);
    const isProfileShare = ['contact_share', 'group_share'].includes(derivedMessageType);

    if (isDeleted) {
        return '';
    }

    let contentHtml = '';
    
    // Normalize file URL (backend sends file_url, we use fileUrl)
    const fileUrl = message.fileUrl || message.file_url;
    const fileName = message.fileName || message.file_name || 'Dosya';
    const fileSize = message.fileSize || message.file_size || 0;

    // Handle different message types
    if (isDeleted) {
        contentHtml = `
            <div class="message-deleted">Bu mesaj silindi</div>
            ${canUndoMessage(message, deletedAt) ? `<button class="btn btn-sm undo-delete-btn" onclick="undoDeleteMessage('${message.id}')">Geri Al</button>` : ''}
        `;
    } else switch (derivedMessageType) {
        case 'image':
            const imgUrl = normalizeMediaUrl(fileUrl);
            contentHtml = `
                <div class="message-image">
                    <img src="${imgUrl}" alt="Resim" onclick="openImageViewer('${fileUrl}')">
                </div>
            `;
            if (message.content) {
                contentHtml += `<div class="message-content">${escapeHtml(message.content)}</div>`;
            }
            break;

        case 'video':
            const vidUrl = normalizeMediaUrl(fileUrl);
            contentHtml = `
                <div class="message-video">
                    <video controls preload="metadata">
                        <source src="${vidUrl}" type="video/mp4">
                        Video desteklenmiyor
                    </video>
                </div>
            `;
            break;

        case 'audio':
            const audUrl = normalizeMediaUrl(fileUrl);
            const isVoiceNote = /^voice-note-/i.test(fileName || '') || !fileName;
            contentHtml = `
                <div class="message-audio">
                    <div class="message-audio-player vm-player" data-wave-seed="${escapeHtml(String(message.id || ''))}">
                        <div class="vm-head">
                            <span class="vm-head-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 11v2"/></svg>
                            </span>
                            <div class="vm-head-text">
                                <strong class="message-audio-label">${escapeHtml(isVoiceNote ? 'Sesli mesaj' : fileName)}</strong>
                                <small>${fileSize ? escapeHtml(formatFileSize(fileSize)) : 'Ses kaydı'}</small>
                            </div>
                        </div>
                        <div class="vm-body">
                            <button class="message-audio-toggle vm-play" type="button" data-audio-toggle aria-label="Ses kaydını oynat">
                                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.26 1.54.84l8.2-5.18a1 1 0 0 0 0-1.68l-8.2-5.18A1 1 0 0 0 8 6.82Z"/></svg>
                            </button>
                            <div class="vm-wave" data-audio-wave role="slider" tabindex="0" aria-label="Ses kaydı konumu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div>
                            <button class="vm-speed" type="button" data-audio-speed title="Oynatma hızı">1x</button>
                        </div>
                        <div class="vm-times">
                            <span data-audio-current>00:00</span>
                            <span data-audio-duration>00:00</span>
                        </div>
                        <div class="vm-foot">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                            <input class="vm-volume" type="range" min="0" max="1" step="0.05" value="1" data-audio-volume aria-label="Ses düzeyi">
                        </div>
                        <input class="message-audio-progress" type="range" min="0" max="100" step="0.1" value="0" data-audio-progress hidden aria-hidden="true" tabindex="-1">
                        <audio class="message-audio-element" preload="metadata" src="${audUrl}" data-audio-source>
                            Ses dosyası desteklenmiyor
                        </audio>
                    </div>
                </div>
            `;
            break;

        case 'file':
            const dlUrl = normalizeMediaUrl(fileUrl);
            contentHtml = `
                <a href="${dlUrl}" target="_blank" class="message-file" download="${fileName}">
                    <div class="message-file-icon">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                            <polyline points="14 2 14 8 20 8"/>
                        </svg>
                    </div>
                    <div class="message-file-info">
                        <span class="message-file-name">${escapeHtml(fileName)}</span>
                        <span class="message-file-size">${formatFileSize(fileSize)}</span>
                    </div>
                </a>
            `;
            break;

        case 'sticker':
            // Sticker can be emoji-based (content) or image-based (fileUrl)
            if (fileUrl) {
                contentHtml = `<img src="${normalizeMediaUrl(fileUrl)}" alt="Sticker" class="message-sticker">`;
            } else {
                contentHtml = `<div class="message-sticker-emoji">${message.content}</div>`;
            }
            break;

        case 'gif':
            contentHtml = `<img src="${normalizeMediaUrl(fileUrl || message.content)}" alt="GIF" class="message-gif" loading="lazy">`;
            break;

        case 'poll':
            contentHtml = renderPollContent(message);
            break;

        case 'contact_share':
            contentHtml = renderContactShareContent(structuredShare);
            break;

        case 'group_share':
            contentHtml = renderGroupShareContent(structuredShare);
            break;

        case 'event_share':
            contentHtml = renderEventShareContent(structuredShare);
            break;

        case 'date_share':
            contentHtml = renderDateShareContent(structuredShare);
            break;

        case 'location_share':
            contentHtml = renderLocationShareContent(structuredShare);
            break;

        case 'reminder_share':
            contentHtml = renderReminderShareContent(structuredShare);
            break;

        default:
            contentHtml = `<div class="message-content">${formatMessageContent(message.content)}</div>`;
    }

    if (!isDeleted && derivedMessageType === 'text') {
        const preview = renderLinkPreview(message.content || '');
        if (preview) {
            contentHtml += preview;
        }
    }

    // Reply preview
    let replyHtml = '';
    if (message.replyTo) {
        const replySenderName = message.replyTo.sender?.displayName
            || message.replyTo.sender?.username
            || message.replyTo.senderName
            || 'Kullanıcı';
        const replyPreviewText = getMessagePreviewText(message.replyTo, { emptyFallback: '' });
        replyHtml = `
            <div class="message-reply" onclick="scrollToMessage('${message.replyTo.id}')">
                <span class="message-reply-name">${escapeHtml(replySenderName)}</span>
                <span class="message-reply-text">${escapeHtml(replyPreviewText.substring(0, 50) || '')}</span>
            </div>
        `;
    }

    // Reactions
    let reactionsHtml = '';
    if (message.reactions && message.reactions.length > 0) {
        const groupedReactions = groupReactions(message.reactions);
        reactionsHtml = `
            <div class="message-reactions">
                ${Object.entries(groupedReactions).map(([emoji, users]) => `
                    <span class="reaction${users.includes(currentUser.id) ? ' reacted' : ''}" 
                          onclick="toggleReaction('${message.id}', '${emoji}')">
                        ${emoji} ${users.length}
                    </span>
                `).join('')}
            </div>
        `;
    }

    // Group message with sender name
    const isGroupChat = currentConversation?.type === 'group';
    const rawSenderAvatar = sender.avatarUrl || sender.avatar_url || sender.profilePicture;
    const senderAvatar = rawSenderAvatar ? getAvatarUrl(rawSenderAvatar) : DEFAULT_AVATAR;
    const senderUserId = Number(getMessageSenderId(message) || 0);
    const profileTriggerDataAttrs = senderUserId > 0 ? `data-user-id="${senderUserId}"` : '';
    const profileTriggerClassName = senderUserId > 0 ? ' user-profile-trigger' : '';
    
    let senderHtml = '';
    if (!isSent && isGroupChat) {
        senderHtml = `<span class="message-sender${profileTriggerClassName}" ${profileTriggerDataAttrs}>${escapeHtml(senderName)}</span>`;
    }

    // Show avatar for all received messages (both group and private chats)
    const showAvatar = !isSent;

    return `
        <div class="message ${isSent ? 'sent' : 'received'}${isDeleted ? ' deleted' : ''}${isPinned ? ' pinned' : ''}${isStarred ? ' starred' : ''}" 
             data-message-id="${message.id}"
             data-sender-name="${escapeHtml(senderName)}"
             data-preview-text="${escapeHtml(previewText.substring(0, 120))}"
             ${structuredShare ? `data-structured-share-payload="${escapeHtml(encodeSharePayloadForAttribute(structuredShare))}"` : ''}
             data-created-at="${message.createdAt}"
             data-is-pinned="${isPinned}"
             data-is-starred="${isStarred}"
             data-is-deleted="${isDeleted}"
             data-deleted-at="${deletedAt || ''}"
             oncontextmenu="showMessageContextMenu(event, '${message.id}', ${isSent})">
            ${showAvatar ? `
                <div class="message-with-avatar">
                    <div class="avatar avatar-sm${profileTriggerClassName}" ${profileTriggerDataAttrs}>
                        <img src="${senderAvatar}" alt="" onerror="this.src='${DEFAULT_AVATAR}'">
                    </div>
                    <div>
            ` : ''}
            <div class="message-bubble${isShareCardMessage ? ' message-bubble-share' : ''}${derivedMessageType === 'audio' ? ' message-bubble-audio' : ''}">
                ${senderHtml}
                ${replyHtml}
                ${contentHtml}
                ${isShareCardMessage && !isProfileShare ? '' : `
                    <div class="message-meta">
                        ${message.isEdited ? '<span class="message-edited">düzenlendi</span>' : ''}
                        ${isPinned ? '<span class="message-pin">📌</span>' : ''}
                        ${isStarred ? '<span class="message-star">★</span>' : ''}
                        <span class="message-time">${time}</span>
                        ${isSent ? `<span class="message-status ${getStatusClass(status)}">${getStatusText(status)}</span>` : ''}
                    </div>
                `}
            </div>
            ${reactionsHtml}
            ${showAvatar ? '</div></div>' : ''}
        </div>
    `;
}

// Get status class
function getStatusClass(status) {
    return status === 'Görüldü' ? 'read' : 'sent';
}

// Get status text
function getStatusText(status) {
    return status === 'Görüldü' ? 'Görüldü' : 'Gönderildi';
}

// Group reactions by emoji
function groupReactions(reactions) {
    return reactions.reduce((acc, reaction) => {
        if (!acc[reaction.emoji]) {
            acc[reaction.emoji] = [];
        }
        acc[reaction.emoji].push(reaction.userId);
        return acc;
    }, {});
}

// Get message status text - sadece Gönderildi veya Görüldü
function getMessageStatus(message) {
    if (!message.status) return 'Gönderildi';
    
    // If status is a string
    if (typeof message.status === 'string') {
        const s = message.status.toLowerCase();
        return (s === 'read') ? 'Görüldü' : 'Gönderildi';
    }
    
    // If status is an array of status objects
    if (Array.isArray(message.status) && message.status.length > 0) {
        const allRead = message.status.every(s => s.readAt);
        return allRead ? 'Görüldü' : 'Gönderildi';
    }
    
    // If status is an object with read/delivered flags
    if (typeof message.status === 'object') {
        if (message.status.read || message.status.readAt) return 'Görüldü';
        return 'Gönderildi';
    }

    return 'Gönderildi';
}

// Render link preview for URLs in message content
function renderLinkPreview(content) {
    if (!content) return null;
    
    // URL regex pattern
    const urlRegex = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/gi;
    const urls = content.match(urlRegex);
    
    if (!urls || urls.length === 0) return null;
    
    // Only show preview for the first URL
    const url = urls[0];
    
    try {
        const urlObj = new URL(url);
        const domain = urlObj.hostname.replace('www.', '');
        
        // Create a simple link preview
        return `
            <div class="link-preview" onclick="window.electronAPI.openExternal('${escapeHtml(url)}')">
                <div class="link-preview-content">
                    <div class="link-preview-domain">${escapeHtml(domain)}</div>
                    <div class="link-preview-url">${escapeHtml(url.length > 50 ? url.substring(0, 50) + '...' : url)}</div>
                </div>
                <div class="link-preview-icon">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                        <polyline points="15 3 21 3 21 9"/>
                        <line x1="10" y1="14" x2="21" y2="3"/>
                    </svg>
                </div>
            </div>
        `;
    } catch (e) {
        return null;
    }
}

// Format message content (links, emojis)
function formatMessageContent(content) {
    if (!content) return '';

    const segments = [];
    const regex = /```(\w+)?\n([\s\S]*?)```/g;
    let lastIndex = 0;
    let match;

    while ((match = regex.exec(content)) !== null) {
        const before = content.slice(lastIndex, match.index);
        if (before) segments.push({ type: 'text', value: before });
        segments.push({ type: 'code', lang: (match[1] || '').toLowerCase(), value: match[2] });
        lastIndex = match.index + match[0].length;
    }

    const remaining = content.slice(lastIndex);
    if (remaining) segments.push({ type: 'text', value: remaining });
    if (segments.length === 0) segments.push({ type: 'text', value: content });

    const html = segments.map(segment => {
        if (segment.type === 'code') {
            return renderCodeBlock(segment.value, segment.lang);
        }
        return formatTextSegment(segment.value);
    }).join('');
    return isCustomEmojiOnly(content, customEmojiLookup) ? `<span class="is-emoji-only">${html}</span>` : html;
}

// True when a message is nothing but a few custom emojis (and perhaps normal
// ones), which are then drawn large.
function isCustomEmojiOnly(text, known) {
    let count = 0;
    const rest = String(text || '').replace(/:([a-z0-9_-]{2,32}):/gi, (match, name) => {
        if (!known.has(name) && !known.has(name.toLowerCase())) return match;
        count += 1;
        return '';
    });
    return count > 0 && count <= 27 && !rest.replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u200d\ufe0f\u20e3\s]/gu, '');
}

function renderPollContent(message) {
    const poll = message.poll;
    if (!poll) {
        return `<div class="message-content">Anket verisi bulunamadı</div>`;
    }

    const optionsHtml = (poll.options || []).map(option => {
        const voted = option.votedByMe ? ' voted' : '';
        return `
            <button class="poll-option${voted}" data-poll-id="${poll.id}" data-option-id="${option.id}">
                <span class="poll-option-text">${escapeHtml(option.text)}</span>
                <span class="poll-option-votes">${option.votes}</span>
            </button>
        `;
    }).join('');

    const expires = poll.expiresAt ? formatTime(poll.expiresAt) : null;
    return `
        <div class="poll-card" data-poll-id="${poll.id}">
            <div class="poll-question">${escapeHtml(poll.question)}</div>
            <div class="poll-options">${optionsHtml}</div>
            <div class="poll-meta">
                ${poll.allowMultiple ? 'Çoklu seçim' : 'Tek seçim'}
                ${expires ? ` • Bitiş: ${expires}` : ''}
            </div>
        </div>
    `;
}

function formatTextSegment(text) {
    const inlineRegex = /`([^`]+)`/g;
    let lastIndex = 0;
    let result = '';
    let match;

    while ((match = inlineRegex.exec(text)) !== null) {
        const before = text.slice(lastIndex, match.index);
        result += renderPlainText(before);
        result += `<code class="inline-code">${escapeHtml(match[1])}</code>`;
        lastIndex = match.index + match[0].length;
    }

    result += renderPlainText(text.slice(lastIndex));
    return result;
}

function renderTextWithCustomEmojis(text) {
    if (!text) return '';

    const shortcodeRegex = /:([a-z0-9_-]{2,32}):/gi;
    let html = '';
    let lastIndex = 0;
    let match;

    while ((match = shortcodeRegex.exec(text)) !== null) {
        html += escapeHtml(text.slice(lastIndex, match.index));
        const shortcode = String(match[1] || '').toLowerCase();
        const emoji = customEmojiLookup.get(shortcode);

        if (!emoji) {
            html += escapeHtml(match[0]);
        } else if (emoji.imageUrl) {
            html += `<img src="${emoji.imageUrl}" alt=":${shortcode}:" class="inline-custom-emoji" title=":${shortcode}:">`;
        } else {
            html += escapeHtml(emoji.unicode || match[0]);
        }

        lastIndex = match.index + match[0].length;
    }

    html += escapeHtml(text.slice(lastIndex));
    return html;
}

function renderPlainText(text) {
    if (!text) return '';

    const urlRegex = /(https?:\/\/[^\s]+)/g;
    let result = '';
    let lastIndex = 0;
    let match;

    while ((match = urlRegex.exec(text)) !== null) {
        result += renderTextWithCustomEmojis(text.slice(lastIndex, match.index));
        const safeUrl = escapeHtml(match[0]);
        result += `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="external-link" data-url="${safeUrl}">${safeUrl}</a>`;
        lastIndex = match.index + match[0].length;
    }

    result += renderTextWithCustomEmojis(text.slice(lastIndex));
    return result.replace(/\n/g, '<br>');
}

function canUndoMessage(message, deletedAt) {
    if (!message || !deletedAt) return false;
    const ageMs = Date.now() - new Date(deletedAt).getTime();
    return ageMs >= 0 && ageMs <= MESSAGE_UNDO_MINUTES * 60 * 1000;
}

function renderLinkPreview(content) {
    if (!content) return '';
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const match = content.match(urlRegex);
    if (!match || !match[0]) return '';
    let url = match[0];
    let domain = '';
    let path = '';
    try {
        const parsed = new URL(url);
        domain = parsed.hostname;
        path = parsed.pathname.length > 1 ? parsed.pathname.slice(0, 60) : '';
        url = parsed.toString();
    } catch {
        domain = url;
    }
    return `
        <a class="link-preview external-link" data-url="${url}" href="${url}" target="_blank" rel="noopener noreferrer">
            <div class="link-preview-domain">${escapeHtml(domain)}</div>
            <div class="link-preview-title">${escapeHtml(path || url)}</div>
        </a>
    `;
}

function renderCodeBlock(code, lang) {
    const safeLang = (lang || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const label = safeLang || 'code';
    const safeCode = escapeHtml(code || '');
    return `
        <div class="code-block-wrapper">
            <div class="code-block-header">
                <span class="code-lang">${escapeHtml(label)}</span>
            </div>
            <pre class="code-block" data-lang="${label}"><code>${safeCode}</code></pre>
        </div>
    `;
}

// Send message
async function sendMessage() {
    const content = messageInput?.value.trim();
    if (!currentConversation) return;
    if (dmAttachments.count) {
        const files = dmAttachments.take();
        if (content) {
            messageInput.value = '';
            messageInput.style.height = 'auto';
            window.socketManager.stopTyping(currentConversation.id);
            window.socketManager.sendMessage(currentConversation.id, content, replyingToMessageId);
            if (replyingToMessageId) cancelReply();
        }
        for (const file of files) await uploadAndSendFile(file);
        return;
    }
    if (!content) return;

    // Check if it's a command
    if (content.startsWith('/')) {
        // Clear input first
        messageInput.value = '';
        messageInput.style.height = 'auto';
        hideCommandMenu();
        
        // Execute command
        await executeCommand(content);
        return;
    }

    // Clear input
    messageInput.value = '';
    messageInput.style.height = 'auto';

    // Stop typing
    window.socketManager.stopTyping(currentConversation.id);

    // Send via socket with optional reply
    const messageData = {
        conversationId: currentConversation.id,
        content: content,
        replyToId: replyingToMessageId || null
    };
    
    window.socketManager.sendMessage(currentConversation.id, content, replyingToMessageId);
    
    // Clear reply
    if (replyingToMessageId) {
        cancelReply();
    }
}

// Setup event listeners
function setupEventListeners() {
    // Title bar controls
    document.getElementById('minimize-btn')?.addEventListener('click', () => {
        window.electronAPI.window.minimize();
    });

    document.getElementById('maximize-btn')?.addEventListener('click', () => {
        window.electronAPI.window.maximize();
    });

    document.getElementById('close-btn')?.addEventListener('click', () => {
        window.electronAPI.window.close();
    });

    chatMessages?.addEventListener('click', (event) => {
        const link = event.target.closest('a.external-link');
        if (!link) return;
        event.preventDefault();
        const url = link.dataset.url || link.href;
        openExternalLinkModal(url);
    });

    // Gizli mesajı görüntüle
    chatMessages?.addEventListener('click', (event) => {
        const revealBtn = event.target instanceof Element
            ? event.target.closest('[data-secret-reveal]')
            : null;
        if (!revealBtn) return;
        event.preventDefault();
        revealSecretMessage(revealBtn.dataset.secretReveal);
    });

    chatMessages?.addEventListener('click', (event) => {
        const option = event.target.closest('.poll-option');
        if (!option) return;
        const pollId = option.dataset.pollId;
        const optionId = option.dataset.optionId;
        if (pollId && optionId) {
            votePoll(pollId, [optionId]);
        }
    });

    chatMessages?.addEventListener('click', (event) => {
        const reminderButton = event.target.closest('.shared-reminder-action');
        if (!reminderButton) return;
        const payload = decodeSharePayloadFromAttribute(reminderButton.dataset.sharePayload);
        createReminderFromPayload(payload, currentConversation?.id);
    });

    // Any avatar/name marked as a profile trigger (DMs, server messages, member lists).
    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest('.user-profile-trigger');
        if (!trigger || trigger.id === 'user-name') return;
        event.preventDefault();
        event.stopPropagation();
        const userId = Number(trigger.dataset.userId);
        if (Number.isInteger(userId) && userId > 0) {
            showMiniProfile(userId, trigger);
        }
    });

    document.getElementById('confirm-external-link')?.addEventListener('click', () => {
        confirmExternalLink();
    });

    document.getElementById('settings-btn')?.addEventListener('click', () => {
        openSettingsModal();
    });

    document.getElementById('settings-modal-close')?.addEventListener('click', closeSettingsModal);
    document.getElementById('settings-modal')?.addEventListener('click', (event) => {
        if (event.target?.id === 'settings-modal') closeSettingsModal();
    });
    window.addEventListener('message', async (event) => {
        if (event.data?.type === 'aethro-settings-dirty') settingsFrameDirty = !!event.data.dirty;
        if (event.data?.type === 'aethro-settings-close') closeSettingsModal();
        if (event.data?.type === 'aethro-theme' && window.themeManager?.setTheme) {
            window.themeManager.setTheme(event.data.theme);
        }
        if (event.data?.type === 'aethro-admin') {
            document.getElementById('rail-admin')?.classList.toggle('hidden', !event.data.visible);
        }
        if (event.data?.type === 'aethro-session-request') {
            const frame = document.getElementById('settings-frame');
            const user = await window.electronAPI?.store?.get('user');
            const token = await window.electronAPI?.store?.get('token');
            frame?.contentWindow?.postMessage({ type: 'aethro-session', user, token }, '*');
        }
    });

    document.getElementById('rail-add-person')?.addEventListener('click', () => {
        openNewChatModal('add-friend');
    });
    document.getElementById('rail-groups')?.addEventListener('click', () => {
        switchTab('groups');
    });
    document.getElementById('rail-chats')?.addEventListener('click', () => switchTab('chats'));
    document.getElementById('rail-friends')?.addEventListener('click', () => switchTab('friends'));
    document.getElementById('rail-admin')?.addEventListener('click', () => {
        // The panel is a page of its own, so a conversation cannot go on behind it.
        if (window.callDock?.inConversation() && !confirm('Yönetim paneline geçersen konuşmadan ayrılırsın. Devam edilsin mi?')) return;
        window.electronAPI?.navigate('admin');
    });

    document.getElementById('user-name')?.addEventListener('click', (event) => {
        event.stopPropagation();
        if (currentUser?.id) {
            showMiniProfile(currentUser.id, event.currentTarget);
        }
    });

    document.getElementById('profile-view-card')?.addEventListener('click', handleProfileCardClick);
    document.getElementById('profile-view-card')?.addEventListener('input', (event) => {
        if (event.target?.id === 'pf-note-input' && currentProfileUserId) saveProfileNote(currentProfileUserId, event.target.value);
    });

    document.getElementById('mini-profile-card')?.addEventListener('click', async (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const linkButton = target?.closest('[data-profile-link]');
        if (linkButton) {
            event.preventDefault();
            openExternalLinkModal(linkButton.dataset.profileLink);
            return;
        }

        const moreButton = target?.closest('[data-mini-profile-more]');
        if (moreButton && miniProfileActiveUserId) {
            const profile = profileDataCache.get(Number(miniProfileActiveUserId)) || await fetchProfileData(miniProfileActiveUserId);
            if (profile) await openProfileActionMenu(moreButton, profile, { context: 'mini' });
            return;
        }

        const openButton = target?.closest('[data-mini-profile-open]');
        if (openButton && miniProfileActiveUserId) {
            const targetUserId = miniProfileActiveUserId;
            hideMiniProfile();
            await viewUserProfile(targetUserId);
            return;
        }

        const addFriendButton = target?.closest('[data-mini-profile-add-friend]');
        if (addFriendButton && miniProfileActiveUserId && !addFriendButton.disabled) {
            addFriendButton.disabled = true;
            await sendFriendRequest(miniProfileActiveUserId);
            addFriendButton.innerHTML = 'İstek gönderildi';
            return;
        }

        const messageButton = target?.closest('[data-mini-profile-message]');
        if (messageButton && miniProfileActiveUserId && !messageButton.disabled) {
            // hideMiniProfile() resets miniProfileActiveUserId, so keep the id first.
            const targetUserId = miniProfileActiveUserId;
            hideMiniProfile();
            await startChatWithUser(targetUserId);
        }
    });

    document.getElementById('group-info-modal')?.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const tab = target?.closest('[data-group-info-tab]');
        if (!tab) return;

        const targetPanel = tab.dataset.groupInfoTab;
        document.querySelectorAll('#group-info-modal [data-group-info-tab]').forEach((button) => {
            button.classList.toggle('active', button === tab);
        });
        document.querySelectorAll('#group-info-modal [data-group-info-panel]').forEach((panel) => {
            panel.classList.toggle('active', panel.dataset.groupInfoPanel === targetPanel);
        });
    });

    document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const trigger = target?.closest('.user-profile-trigger');
        const popover = target?.closest('#mini-profile-popover');
        const ownName = target?.closest('#user-name');
        if (trigger || popover || ownName) return;
        hideMiniProfile();
    });

    window.addEventListener('resize', hideMiniProfile);
    chatMessages?.addEventListener('scroll', hideMiniProfile);

    // Status dropdown
    const statusDropdown = document.getElementById('status-dropdown');
    const statusTrigger = document.getElementById('status-dropdown-trigger');
    const statusText = document.getElementById('user-status-text');
    
    statusTrigger?.addEventListener('click', (e) => {
        e.stopPropagation();
        statusDropdown?.classList.toggle('hidden');
    });
    
    statusText?.addEventListener('click', (e) => {
        e.stopPropagation();
        statusDropdown?.classList.toggle('hidden');
    });
    
    document.querySelectorAll('.status-option').forEach(option => {
        option.addEventListener('click', async (e) => {
            e.stopPropagation();
            const status = option.dataset.status;
            await changeUserStatus(status);
            statusDropdown?.classList.add('hidden');
        });
    });
    
    // Close dropdown when clicking outside
    document.addEventListener('click', () => {
        statusDropdown?.classList.add('hidden');
    });

    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.dataset.tab;
            switchTab(tab);
        });
    });

    // Search
    document.getElementById('search-input')?.addEventListener('input', (e) => {
        searchConversations(e.target.value);
    });

    // Send message
    sendBtn?.addEventListener('click', sendMessage);

    messageInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    messageInput?.addEventListener('paste', handleMessageInputPaste);

    // Auto-resize textarea and handle commands
    messageInput?.addEventListener('input', () => {
        messageInput.style.height = 'auto';
        messageInput.style.height = Math.min(messageInput.scrollHeight, 108) + 'px';

        // Check for command input (starts with /)
        const text = messageInput.value;
        if (text.startsWith('/')) {
            handleCommandInput(text);
        } else {
            hideCommandMenu();
        }

        // Handle typing indicator
        if (currentConversation && !text.startsWith('/')) {
            window.socketManager.startTyping(currentConversation.id);

            if (typingTimeout) clearTimeout(typingTimeout);
            typingTimeout = setTimeout(() => {
                window.socketManager.stopTyping(currentConversation.id);
            }, 2000);
        }
    });

    document.getElementById('attachment-menu-btn')?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleAttachmentMenu();
    });

    document.getElementById('expression-btn')?.addEventListener('click', (event) => {
        event.stopPropagation();
        toggleExpressionPicker(activeExpressionTab || 'emoji');
    });

    document.getElementById('expression-picker-close')?.addEventListener('click', closeExpressionPicker);
    document.getElementById('expression-picker')?.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        closeExpressionPicker();
        messageInput?.focus();
    });
    document.querySelectorAll('[data-expression-tab]').forEach((button) => {
        button.addEventListener('click', () => {
            setExpressionTab(button.dataset.expressionTab);
            focusExpressionSearch();
        });
    });
    document.querySelectorAll('[data-attachment-action]').forEach((button) => {
        button.addEventListener('click', () => handleAttachmentAction(button.dataset.attachmentAction));
    });

    document.getElementById('file-input')?.addEventListener('change', handleFileSelect);
    document.getElementById('chat-wallpaper-input')?.addEventListener('change', handleChatWallpaperInputChange);
    document.addEventListener('dragenter', handleDocumentFileDragEnter);
    document.addEventListener('dragover', handleDocumentFileDragOver);
    document.addEventListener('dragleave', handleDocumentFileDragLeave);
    document.addEventListener('drop', handleDocumentFileDrop);
    chatActive?.addEventListener('dragover', handleChatAreaFileDragOver);
    chatActive?.addEventListener('drop', handleChatAreaFileDrop);

    // Call buttons
    document.getElementById('voice-call-btn')?.addEventListener('click', () => startCall('voice'));
    document.getElementById('video-call-btn')?.addEventListener('click', () => startCall('video'));
    document.getElementById('screen-share-btn')?.addEventListener('click', () => {
        if (window.callDock.isBusy()) window.callDock.show();
        else if (currentConversation) startCall('voice');
    });

    // Info panel
    document.getElementById('chat-info-btn')?.addEventListener('click', toggleInfoPanel);
    document.getElementById('close-info-btn')?.addEventListener('click', () => {
        setInfoPanelVisibility(false);
    });

    // Info panel search
    document.getElementById('info-search-btn')?.addEventListener('click', () => {
        const query = document.getElementById('info-message-search')?.value;
        if (query) searchMessagesInPanel(query);
    });
    document.getElementById('info-message-search')?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            const query = e.target.value;
            if (query) searchMessagesInPanel(query);
        }
    });

    // Info panel collapsible sections
    document.querySelectorAll('.info-section-header.collapsible').forEach(header => {
        header.addEventListener('click', () => {
            header.classList.toggle('collapsed');
            const targetId = header.dataset.target;
            const content = document.getElementById(targetId);
            content?.classList.toggle('hidden');
        });
    });

    initInfoPanelActions();
    initShareSheets();
    initAddFriendForm();
    initMessageSearchFilters();

    // Message search
    document.getElementById('search-messages-btn')?.addEventListener('click', toggleMessageSearch);
    document.getElementById('close-message-search')?.addEventListener('click', closeMessageSearch);
    document.getElementById('message-search-input')?.addEventListener('input', debounce(searchMessages, 300));
    document.getElementById('prev-search-result')?.addEventListener('click', () => navigateSearchResult(-1));
    document.getElementById('next-search-result')?.addEventListener('click', () => navigateSearchResult(1));

    // New chat/group buttons
    document.getElementById('new-chat-btn')?.addEventListener('click', () => openNewChatModal('chat'));
    document.getElementById('new-group-btn')?.addEventListener('click', () => openModal('new-group-modal'));
    document.getElementById('add-contact-btn')?.addEventListener('click', () => openNewChatModal('chat'));
    
    // Header add buttons (always visible)
    document.getElementById('add-chat-btn')?.addEventListener('click', () => openNewChatModal('chat'));
    document.getElementById('add-group-btn')?.addEventListener('click', () => openModal('new-group-modal'));
    document.getElementById('add-friend-btn')?.addEventListener('click', () => openNewChatModal('add-friend'));
    document.getElementById('find-friends-btn')?.addEventListener('click', () => openNewChatModal('add-friend'));

    // Profile modal buttons

    // Group member search
    document.getElementById('group-member-search')?.addEventListener('input', debounce(searchGroupMembers, 300));

    // Create group button
    document.getElementById('create-group-btn')?.addEventListener('click', createGroup);

    // Chat item click delegation
    document.getElementById('chat-list')?.addEventListener('click', (e) => {
        const chatItem = e.target.closest('.chat-item');
        console.log('Chat item clicked:', chatItem);
        if (chatItem) {
            const conversationId = chatItem.dataset.conversationId;
            const userId = chatItem.dataset.userId;
            console.log('Opening conversation:', conversationId);
            if (conversationId) {
                openConversation(conversationId);
            } else if (userId) {
                startChatWithUser(userId);
            }
        }
    });

    // Chat item right-click context menu
    document.getElementById('chat-list')?.addEventListener('contextmenu', (e) => {
        const chatItem = e.target.closest('.chat-item');
        if (chatItem) {
            e.preventDefault();
            const conversationId = chatItem.dataset.conversationId;
            const userId = chatItem.dataset.userId;
            if (!conversationId && userId) {
                showFriendContextMenu(e, userId);
            } else {
                showChatContextMenu(e, chatItem);
            }
        }
    });

    document.getElementById('group-list')?.addEventListener('click', (e) => {
        const chatItem = e.target.closest('.chat-item');
        console.log('Group item clicked:', chatItem);
        if (chatItem) {
            const conversationId = chatItem.dataset.conversationId;
            console.log('Opening group conversation:', conversationId);
            if (conversationId) openConversation(conversationId);
        }
    });

    // Group list right-click context menu
    document.getElementById('group-list')?.addEventListener('contextmenu', (e) => {
        const chatItem = e.target.closest('.chat-item');
        if (chatItem) {
            e.preventDefault();
            showChatContextMenu(e, chatItem, true);
        }
    });

    // Friends list right-click context menu
    document.getElementById('friends-list')?.addEventListener('contextmenu', (e) => {
        const friendItem = e.target.closest('.friend-item');
        if (friendItem) {
            e.preventDefault();
            const userId = friendItem.dataset.userId;
            const contactId = friendItem.dataset.contactId;
            if (userId) showFriendContextMenu(e, userId, contactId);
        }
    });

    // Modal close
    document.querySelectorAll('.modal-close').forEach(btn => {
        btn.addEventListener('click', () => {
            const modal = btn.closest('.modal');
            if (modal?.id) {
                closeModal(modal.id);
            }
        });
    });

    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
        backdrop.addEventListener('click', () => {
            const modal = backdrop.closest('.modal');
            if (modal?.id) {
                closeModal(modal.id);
            }
        });
    });

    document.getElementById('save-contact-btn')?.addEventListener('click', saveContactEdits);
    document.getElementById('create-tag-btn')?.addEventListener('click', createContactTag);
    document.getElementById('submit-report-btn')?.addEventListener('click', submitUserReport);
    document.getElementById('dismiss-warning-btn')?.addEventListener('click', dismissActiveWarning);
    document.getElementById('create-event-share-btn')?.addEventListener('click', createEventShare);
    document.getElementById('create-date-share-btn')?.addEventListener('click', createDateShare);
    document.getElementById('create-location-share-btn')?.addEventListener('click', createLocationShare);
    document.getElementById('fill-current-location-btn')?.addEventListener('click', fillCurrentLocationFields);
    document.getElementById('create-reminder-share-btn')?.addEventListener('click', createReminderShare);
    document.getElementById('create-poll-btn')?.addEventListener('click', createPoll);
    document.getElementById('add-poll-option-btn')?.addEventListener('click', () => addPollOptionField());
    document.getElementById('poll-option-list')?.addEventListener('click', (event) => {
        const removeBtn = event.target.closest('.poll-option-remove');
        if (!removeBtn) return;
        removeBtn.closest('.poll-option-row')?.remove();
        syncPollOptionIndexes();
    });
    document.getElementById('voice-note-btn')?.addEventListener('click', toggleVoiceNoteRecording);
    document.getElementById('voice-note-pause')?.addEventListener('click', toggleVoiceNotePause);
    document.getElementById('voice-note-cancel')?.addEventListener('click', () => finishVoiceNote(false));
    document.getElementById('voice-note-send')?.addEventListener('click', () => finishVoiceNote(true));

    // Hide context menu on click
    document.addEventListener('click', () => {
        document.getElementById('context-menu')?.classList.add('hidden');
    });

    document.addEventListener('click', (event) => {
        const target = event.target;
        if (!(target instanceof HTMLElement)) return;
        if (!target.closest('#expression-picker') && !target.closest('#expression-btn')) {
            closeExpressionPicker();
        }
        if (!target.closest('#attachment-menu') && !target.closest('#attachment-menu-btn')) {
            closeAttachmentMenu();
        }
    });

    // User search
    document.getElementById('user-search-input')?.addEventListener('input', debounce(searchUsers, 300));
    document.getElementById('share-picker-search')?.addEventListener('input', (event) => {
        renderSharePickerResults(event.target.value || '');
    });
    document.getElementById('info-dates-list')?.addEventListener('click', (event) => {
        const reminderButton = event.target.closest('.info-date-reminder-btn');
        if (reminderButton) {
            const payload = decodeSharePayloadFromAttribute(reminderButton.dataset.sharePayload);
            createReminderFromPayload(payload, currentConversation?.id);
            return;
        }

        const dateItem = event.target.closest('.info-date-item');
        if (dateItem?.dataset.messageId) {
            scrollToMessage(dateItem.dataset.messageId);
        }
    });
    document.getElementById('group-dates-list')?.addEventListener('click', (event) => {
        const reminderButton = event.target.closest('.info-date-reminder-btn');
        if (reminderButton) {
            const payload = decodeSharePayloadFromAttribute(reminderButton.dataset.sharePayload);
            createReminderFromPayload(payload, currentConversation?.id);
            return;
        }

        const dateItem = event.target.closest('.info-date-item');
        if (dateItem?.dataset.messageId) {
            scrollToMessage(dateItem.dataset.messageId);
            closeModal('group-info-modal');
        }
    });

    // Group info modal event listeners
    document.getElementById('add-group-member-btn')?.addEventListener('click', () => {
        document.getElementById('group-add-member-section')?.classList.toggle('hidden');
    });

    document.getElementById('add-member-search')?.addEventListener('input', debounce(searchAddMember, 300));

    document.getElementById('change-group-avatar-btn')?.addEventListener('click', () => {
        document.getElementById('group-avatar-input')?.click();
    });

    document.getElementById('group-avatar-input')?.addEventListener('change', (e) => {
        if (e.target.files?.[0]) {
            updateGroupAvatar(e.target.files[0]);
        }
    });

    document.getElementById('edit-group-name-btn')?.addEventListener('click', editGroupName);
    document.getElementById('group-shareable-toggle')?.addEventListener('change', (event) => {
        updateGroupShareableSetting(event.target.checked);
    });
    document.getElementById('add-group-custom-emoji-btn')?.addEventListener('click', addGroupCustomEmoji);
    document.getElementById('generate-group-invite-btn')?.addEventListener('click', createGroupInviteCode);
    document.getElementById('copy-group-invite-btn')?.addEventListener('click', copyGroupInviteCode);

    document.getElementById('leave-group-btn')?.addEventListener('click', leaveGroupConfirm);
    document.getElementById('delete-group-btn')?.addEventListener('click', deleteGroupConfirm);
}

// Setup socket listeners
function setupSocketListeners() {
    // Handle auth errors - redirect to login when tokens are expired
    window.socketManager.on('auth-error', (data) => {
        console.error('🔴 Authentication error:', data?.reason);
        if (window.location.protocol !== 'file:') {
            document.documentElement.classList.add('web-session-pending');
        }
        showToast && showToast('Oturum süresi doldu, giriş sayfasına yönlendiriliyorsunuz...', 'error');
        setTimeout(async () => {
            try {
                await window.electronAPI.store.delete('token');
                await window.electronAPI.store.delete('refreshToken');
                await window.electronAPI.store.delete('user');
            } catch (e) { /* ignore */ }
            window.electronAPI.navigate('login');
        }, 1500);
    });

    window.socketManager.on('socket-error', (data) => {
        const message = data?.message;
        if (message) {
            showToast(message, 'error');
        }
    });

    window.socketManager.on('new-message', (data) => {
        console.log('New message received:', data);
        const message = data.message || data;
        const conversationId = data.conversationId || message.conversationId;
        const derivedMessageType = getDerivedMessageType(message);
        // Çoklu cihaz: bu, bizim başka bir cihazdan gönderdiğimiz mesaj olabilir.
        const isOwnMessage = idsMatch(getMessageSenderId(message), currentUser?.id);

        if (idsMatch(conversationId, currentConversation?.id)) {
            appendMessage(message);
            if (!isOwnMessage) markMessagesAsRead();
            // Aktif sohbetin önizlemesini de güncelle (badge olmadan)
            updateConversationPreview(conversationId, message, false);
            if (derivedMessageType === 'date_share' || derivedMessageType === 'reminder_share') {
                loadConversationDateShares();
            }
        } else {
            // Kendi mesajımızsa okunmamış rozeti artırma
            updateConversationPreview(conversationId, message, !isOwnMessage);
        }

        // Show notification for messages from others
        if (!isOwnMessage) {
            showNotification(message);
        }
    });

    window.socketManager.on('message-sent', (data) => {
        console.log('Message sent confirmation:', data);
        const message = data.message || data;
        const conversationId = data.conversationId || message.conversationId;
        const derivedMessageType = getDerivedMessageType(message);
        
        // Only append if we're in the same conversation
        if (idsMatch(conversationId, currentConversation?.id)) {
            appendMessage(message);
            if (derivedMessageType === 'date_share' || derivedMessageType === 'reminder_share') {
                loadConversationDateShares();
            }
        }
        
        // Update conversation preview
        updateConversationPreview(conversationId, message, false);
    });

    window.socketManager.on('message-updated', (data) => {
        updateMessageInUI(data.message);
    });

    window.socketManager.on('message-deleted', (data) => {
        markMessageDeleted(data.messageId, data.deletedAt);
    });

    // Çoklu cihaz: başka bir cihazda okundu işaretlenince bu cihazda da senkronla
    window.socketManager.on('conversation-read-sync', (data) => {
        const conversationId = data?.conversationId;
        if (conversationId == null) return;
        clearUnreadBadge(conversationId);
        if (idsMatch(conversationId, currentConversation?.id)) {
            chatMessages?.querySelectorAll('.message.received').forEach((m) => {
                m.dataset.read = 'true';
            });
        }
    });

    // Gizli (tek görüntülemelik) mesaj olayları
    window.socketManager.on('secret-receive', (data) => handleSecretReceive(data));
    window.socketManager.on('secret-sent', (data) => handleSecretSent(data));
    window.socketManager.on('secret-viewed', (data) => handleSecretViewed(data));
    window.socketManager.on('secret-error', (data) => {
        showToast(data?.message || 'Gizli mesaj hatası', 'error');
    });

    const handleMessageRead = (data = {}) => {
        const rawIds = [
            ...(Array.isArray(data.messageIds) ? data.messageIds : []),
            ...(Array.isArray(data.messages) ? data.messages.map(message => message?.id || message?.messageId) : []),
            data.messageId,
            data.id
        ];
        const messageIds = [...new Set(rawIds.filter(Boolean).map(id => String(id)))];
        messageIds.forEach(msgId => updateMessageStatus(msgId, 'read'));
    };

    window.socketManager.on('message-read', handleMessageRead);
    window.socketManager.on('message:read', handleMessageRead);

    window.socketManager.on('user-typing', (data) => {
        if (idsMatch(data.conversationId, currentConversation?.id)) {
            showTypingIndicator(data);
        }
    });

    window.socketManager.on('user-stopped-typing', (data) => {
        if (idsMatch(data.conversationId, currentConversation?.id)) {
            hideTypingIndicator(data.userId);
        }
    });

    window.socketManager.on('user-online', (data) => {
        updateUserStatus(data.userId, 'online');
    });

    window.socketManager.on('user-offline', (data) => {
        updateUserStatus(data.userId, 'offline');
    });

    // Kullanıcı durumu değişikliği (çevrimiçi, meşgul, uzakta, çevrimdışı)
    window.socketManager.on('user-status-changed', (data) => {
        console.log('🔵 User status changed:', data);
        updateUserStatus(data.userId, data.status);
    });

    window.socketManager.on('incoming-call', (data) => {
        handleIncomingCall(data);
    });
    
    // Grup event'leri - gerçek zamanlı güncelleme
    window.socketManager.on('group-joined', async (data) => {
        console.log('🔵 Gruba eklendim:', data);
        // Sohbet listesini yenile
        await loadConversations();
        const prefs = getNotificationPrefs();
        if (!prefs.globalMute && prefs.notifySystem && !isDndActive(prefs)) {
            showToast(`"${data.groupName}" grubuna eklendiniz`, 'success');
        }
    });

    window.socketManager.on('group-member-added', async (data) => {
        console.log('🔵 Gruba yeni üye eklendi:', data);
        // Eğer şu an bu gruptaysak, üye listesini güncelle
        if (currentConversation?.id === data.conversationId) {
            // Grup bilgilerini yenile
            await openConversation(data.conversationId);
        }
    });
    
    // Friend request events
    window.socketManager.on('friend-request', (data) => {
        console.log('🔵 New friend request received:', data);
        loadFriendRequests();
        const prefs = getNotificationPrefs();
        if (!prefs.globalMute && prefs.notifySystem && !isDndActive(prefs)) {
            showToast(`${data.sender?.display_name || data.sender?.username || 'Birisi'} size arkadaşlık isteği gönderdi!`);
        }
    });
    
    window.socketManager.on('friend-accepted', (data) => {
        console.log('🔵 Friend request accepted:', data);
        loadFriends();
        loadConversations();
        const prefs = getNotificationPrefs();
        if (!prefs.globalMute && prefs.notifySystem && !isDndActive(prefs)) {
            showToast('Arkadaşlık isteğiniz kabul edildi!');
        }
    });

    window.socketManager.on('notification', (data) => {
        const prefs = getNotificationPrefs();
        if (prefs.globalMute || !prefs.notifySystem || isDndActive(prefs)) return;
        const title = data?.title || 'Sistem bildirimi';
        const body = data?.body || '';
        showInAppNotification(title, body, null, null);
        if (prefs.sounds) {
            playNotificationSound(prefs.notificationSoundType);
        }
        if (data?.announcementId) {
            markAnnouncementRead(data.announcementId);
        }
    });
    
    // When socket reconnects, rejoin all conversations
    window.socketManager.on('connection-status', (data) => {
        console.log('🔵 Connection status changed:', data);
        if (data.connected) {
            // Rejoin all conversations after reconnection
            joinAllConversations();
        }
    });
}

// Helper functions
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function formatTime(dateStr) {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const now = new Date();
    const diff = now - date;

    if (diff < 60000) return 'Şimdi';
    if (diff < 3600000) return `${Math.floor(diff / 60000)} dk`;
    const timeFormat = localStorage.getItem('timeFormat') === '12' ? '12' : '24';
    const dateFormat = localStorage.getItem('dateFormat') || 'locale';

    if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString('tr-TR', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: timeFormat === '12'
        });
    }

    if (dateFormat === 'iso') {
        const yyyy = date.getFullYear();
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
    }
    if (dateFormat === 'numeric') {
        const dd = String(date.getDate()).padStart(2, '0');
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const yyyy = date.getFullYear();
        return `${dd}.${mm}.${yyyy}`;
    }
    return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
}

function formatFileSize(bytes) {
    if (!bytes) return '';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
}

function scrollToBottom() {
    if (chatMessages) {
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
}

function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.getElementById('rail-chats')?.classList.toggle('active', tab === 'chats');
    document.getElementById('rail-friends')?.classList.toggle('active', tab === 'friends');
    document.getElementById('rail-groups')?.classList.toggle('active', tab === 'groups');
    document.getElementById('rail-servers')?.classList.toggle('active', tab === 'servers');
    const sidebarHeading = document.getElementById('sidebar-heading');
    if (sidebarHeading) {
        sidebarHeading.textContent = tab === 'friends' ? 'Arkadaşlar' : tab === 'groups' ? 'Gruplar' : tab === 'servers' ? 'Sunucular' : 'Sohbetler';
    }

    const serverMode = tab === 'servers';
    document.getElementById('chat-list')?.classList.toggle('hidden', tab !== 'chats');
    document.getElementById('group-list')?.classList.toggle('hidden', tab !== 'groups');
    document.getElementById('friends-list')?.classList.toggle('hidden', tab !== 'friends');
    document.getElementById('server-panel')?.classList.toggle('hidden', !serverMode);
    document.querySelector('.sidebar-search')?.classList.toggle('hidden', serverMode);
    document.getElementById('server-stage')?.classList.toggle('hidden', !serverMode);
    window.onServerTabChange?.(serverMode);
    if (serverMode) {
        document.getElementById('chat-empty')?.classList.add('hidden');
        document.getElementById('chat-active')?.classList.add('hidden');
        window.loadCommunityServers?.();
    } else {
        document.getElementById('chat-empty')?.classList.toggle('hidden', !!currentConversation);
        document.getElementById('chat-active')?.classList.toggle('hidden', !currentConversation);
    }
    
    // Load friends and requests when switching to friends tab
    if (tab === 'friends') {
        loadFriends();
        loadFriendRequests();
    }
}

function settingsFrameUrl() {
    if (window.location.protocol === 'file:') return 'settings.html?embed=1';
    return '/settings?embed=1';
}

function openSettingsModal() {
    const modal = document.getElementById('settings-modal');
    const frame = document.getElementById('settings-frame');
    if (frame && !frame.getAttribute('src')) frame.src = settingsFrameUrl();
    modal?.classList.remove('hidden');
}

let settingsFrameDirty = false;

function closeSettingsModal() {
    if (settingsFrameDirty) {
        document.getElementById('settings-frame')?.contentWindow?.postMessage({ type: 'aethro-settings-nudge' }, '*');
        return;
    }
    document.getElementById('settings-modal')?.classList.add('hidden');
}

function openModal(modalId) {
    closeAttachmentMenu();
    closeExpressionPicker();
    document.getElementById(modalId)?.classList.remove('hidden');
}

function buildPrivateConversationList(privateConversations) {
    const convs = Array.isArray(privateConversations) ? privateConversations : [];
    const convByUserId = new Map();
    convs.forEach(conv => {
        const userId = conv.otherUser?.id || conv.otherUser?.user_id;
        if (userId) {
            convByUserId.set(String(userId), conv);
        }
    });

    const placeholders = (friendsCache || []).filter(friend => !convByUserId.has(String(friend.id))).map(friend => ({
        id: null,
        type: 'private',
        name: friend.displayName || friend.username,
        avatarUrl: friend.avatarUrl,
        otherUser: {
            id: friend.id,
            username: friend.username,
            displayName: friend.displayName,
            avatarUrl: friend.avatarUrl,
            status: friend.status,
            lastSeen: friend.lastSeen
        },
        lastMessage: null,
        lastMessageAt: null,
        unreadCount: 0,
        isPlaceholder: true
    }));

    const sortedConversations = [...convs].sort((a, b) => {
        if (!a.lastMessageAt && !b.lastMessageAt) return 0;
        if (!a.lastMessageAt) return 1;
        if (!b.lastMessageAt) return -1;
        return new Date(b.lastMessageAt) - new Date(a.lastMessageAt);
    });

    const sortedPlaceholders = placeholders.sort((a, b) => {
        const nameA = (a.name || '').toLowerCase();
        const nameB = (b.name || '').toLowerCase();
        return nameA.localeCompare(nameB, 'tr');
    });

    return [...sortedConversations, ...sortedPlaceholders];
}

function openNewChatModal(mode = 'chat') {
    newChatMode = mode;
    const modal = document.getElementById('new-chat-modal');
    const title = modal?.querySelector('.modal-header h3');
    const input = document.getElementById('user-search-input');
    const results = document.getElementById('user-search-results');
    const noteGroup = document.getElementById('friend-request-note-group');
    const noteInput = document.getElementById('friend-request-note');
    
    if (title) {
        title.textContent = mode === 'add-friend' ? 'Arkadaş Ekle' : 'Yeni Sohbet';
    }
    if (input) {
        input.value = '';
        input.placeholder = mode === 'add-friend' ? '@kullanıcıadı' : 'Arkadaş ara...';
    }
    modal?.classList.toggle('is-add-friend', mode === 'add-friend');
    const sendBtn = document.getElementById('add-friend-send-btn');
    if (sendBtn) sendBtn.disabled = true;
    if (results) {
        results.innerHTML = '';
    }
    if (noteInput) noteInput.value = '';
    // The add-friend form is just a username field (no note, no result list).
    if (noteGroup) noteGroup.classList.add('hidden');
    
    openModal('new-chat-modal');
    
    if (mode === 'chat') {
        renderFriendSearchResults(filterFriends(''));
    }
}

function closeModal(modalId) {
    document.getElementById(modalId)?.classList.add('hidden');
    if (modalId === 'link-warning-modal') {
        pendingExternalLink = null;
    }
    if (modalId === 'poll-modal') {
        resetPollForm();
    }
    if (modalId === 'share-picker-modal') {
        activeSharePickerMode = null;
        const list = document.getElementById('share-picker-list');
        const search = document.getElementById('share-picker-search');
        if (list) list.innerHTML = '';
        if (search) search.value = '';
    }
    if (modalId === 'event-share-modal') {
        resetEventShareForm();
    }
    if (modalId === 'date-share-modal') {
        resetDateShareForm();
    }
    if (modalId === 'group-info-modal') {
        resetGroupInviteState();
        resetGroupCustomEmojiForm();
        document.getElementById('group-add-member-section')?.classList.add('hidden');
        const addMemberSearch = document.getElementById('add-member-search');
        const addMemberResults = document.getElementById('add-member-results');
        if (addMemberSearch) addMemberSearch.value = '';
        if (addMemberResults) addMemberResults.innerHTML = '';
    }
}

let warningQueue = [];
let activeWarningId = null;

async function loadUserWarnings() {
    const token = await window.electronAPI.store.get('token');
    const response = await fetch(`${API_URL}/users/me/warnings`, {
        headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await response.json();
    if (!data.success) return;
    warningQueue = data.data || [];
    showNextWarning();
}

function showNextWarning() {
    if (!warningQueue.length) return;
    const warning = warningQueue.shift();
    activeWarningId = warning.id;
    const title = document.getElementById('user-warning-title');
    const message = document.getElementById('user-warning-message');
    if (title) title.textContent = warning.title || 'Uyarı';
    if (message) message.textContent = warning.message || '';
    openModal('user-warning-modal');
}

async function dismissActiveWarning() {
    if (!activeWarningId) return closeModal('user-warning-modal');
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/warnings/${activeWarningId}/dismiss`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Uyarı kapatılamadı', 'error');
        }
    } catch (error) {
        console.error('Dismiss warning error:', error);
    }
    closeModal('user-warning-modal');
    activeWarningId = null;
    showNextWarning();
}

function openExternalLinkModal(url) {
    if (!url) return;
    pendingExternalLink = url;
    const urlEl = document.getElementById('link-warning-url');
    if (urlEl) urlEl.textContent = url;
    openModal('link-warning-modal');
}

function confirmExternalLink() {
    if (!pendingExternalLink) return;
    if (window.electronAPI?.openExternal) {
        window.electronAPI.openExternal(pendingExternalLink);
    } else {
        window.open(pendingExternalLink, '_blank', 'noopener');
    }
    pendingExternalLink = null;
    closeModal('link-warning-modal');
}

async function viewUserProfile(userId) {
    try {
        const [user, note] = await Promise.all([
            fetchProfileData(userId, { force: true }),
            loadProfileNote(userId),
            refreshDeveloperMode()
        ]);
        if (!user) return;

        profileModalTab = 'overview';
        closeProfileActionMenu();
        renderProfileModal(user, { note });
        hideMiniProfile();
        openModal('profile-modal');
    } catch (error) {
        console.error('View profile error:', error);
        showToast('Profil yuklenemedi', 'error');
    }
}

// Block/Unblock user
async function toggleBlockUser() {
    if (!currentProfileUserId) return;
    const userId = Number(currentProfileUserId);
    const isBlocked = !!currentProfileData?.isBlocked;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/${userId}/block`, {
            method: isBlocked ? 'DELETE' : 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            showToast(isBlocked ? 'Engel kaldırıldı' : 'Kullanıcı engellendi', 'success');
            updateCachedProfile(userId, { isBlocked: !isBlocked });
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Block/unblock error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

async function appendMessage(message) {
    if (!chatMessages || !message) return;
    
    // Prevent duplicate messages
    const existingMessage = chatMessages.querySelector(`[data-message-id="${message.id}"]`);
    if (existingMessage) {
        console.log('Duplicate message prevented:', message.id);
        return;
    }

    await ensureInteractionAssetsForMessage(message);

    if (chatMessages.querySelector(`[data-message-id="${message.id}"]`)) {
        return;
    }
    
    const html = createMessageBubble(message);
    chatMessages.insertAdjacentHTML('beforeend', html);
    initializeMessageAudioPlayers(chatMessages);
    refreshReminderActionButtons();
    scrollToBottom();
}

function showTypingIndicator(data) {
    if (!typingIndicator) return;
    // Backend sends: { conversationId, userId, username }
    // Support both old format (user object) and new format (flat data)
    const displayName = data.displayName || data.username || data.user?.displayName || 'Kullanıcı';
    typingIndicator.querySelector('.typing-name').textContent = displayName + ' yazıyor';
    typingIndicator.classList.remove('hidden');
}

function hideTypingIndicator(userId) {
    typingIndicator?.classList.add('hidden');
}

// Handle blocked state - disable/enable message input
function handleBlockedState(isBlocked) {
    const inputArea = document.querySelector('.chat-input-area');
    const blockedNotice = document.getElementById('blocked-notice');
    
    if (isBlocked) {
        // Disable input
        if (messageInput) {
            messageInput.disabled = true;
            messageInput.placeholder = 'Bu kullanıcıya mesaj gönderemezsiniz';
        }
        if (sendBtn) sendBtn.disabled = true;
        
        // Show blocked notice if not exists
        if (!blockedNotice && inputArea) {
            const notice = document.createElement('div');
            notice.id = 'blocked-notice';
            notice.className = 'blocked-notice';
            notice.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <circle cx="12" cy="12" r="10"/>
                    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                </svg>
                <span>Bu kullanıcı engellenmiş veya sizi engellemiş</span>
            `;
            inputArea.insertAdjacentElement('beforebegin', notice);
        }
    } else {
        // Enable input
        if (messageInput) {
            messageInput.disabled = false;
            messageInput.placeholder = 'Mesaj yazın...';
        }
        if (sendBtn) sendBtn.disabled = false;
        
        // Remove blocked notice
        if (blockedNotice) blockedNotice.remove();
    }
}

async function markMessagesAsRead() {
    if (!currentConversation) return;
    
    const unreadMessages = chatMessages?.querySelectorAll('.message.received:not([data-read="true"])');
    if (unreadMessages && unreadMessages.length > 0) {
        const messageIds = Array.from(unreadMessages).map(m => m.dataset.messageId);
        if (window.socketManager?.isConnected?.()) {
            window.socketManager.markAsRead(currentConversation.id, messageIds);
        } else {
            try {
                const token = await window.electronAPI.store.get('token');
                await fetch(`${API_URL}/chats/${currentConversation.id}/read`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ messageIds })
                });
            } catch (error) {
                console.warn('REST mark-as-read failed:', error);
            }
        }
        unreadMessages.forEach(m => m.dataset.read = 'true');
    }
    
    // Clear unread badge in conversation list
    clearUnreadBadge(currentConversation.id);
}

function clearUnreadBadge(conversationId) {
    const conversationKey = String(conversationId);

    conversations = conversations.map((conversation) => {
        if (String(conversation.id) !== conversationKey) return conversation;
        return {
            ...conversation,
            unreadCount: 0,
            unread_count: 0
        };
    });

    if (currentConversation && String(currentConversation.id) === conversationKey) {
        currentConversation.unreadCount = 0;
        currentConversation.unread_count = 0;
    }

    document.querySelectorAll(`[data-conversation-id="${conversationId}"]`).forEach((convElement) => {
        const unreadBadge = convElement.querySelector('.chat-item-unread');
        if (unreadBadge) unreadBadge.remove();
    });
}

async function submitUserReport() {
    if (!currentProfileUserId) return;
    const reason = document.getElementById('report-reason')?.value;
    const details = document.getElementById('report-details')?.value?.trim();
    if (!reason) {
        showToast('Rapor nedeni gerekli', 'error');
        return;
    }
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/${currentProfileUserId}/report`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ reason, details: details || null })
        });
        const data = await response.json();
        if (data.success) {
            showToast('Rapor gönderildi', 'success');
            closeModal('report-user-modal');
            document.getElementById('report-details').value = '';
        } else {
            showToast(data.message || 'Rapor gönderilemedi', 'error');
        }
    } catch (error) {
        console.error('Report user error:', error);
        showToast('Rapor gönderilemedi', 'error');
    }
}

function getNotificationSetting(key, fallback) {
    const raw = localStorage.getItem(key);
    if (raw === null || raw === undefined) return fallback;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return raw;
}

function getNotificationPrefs() {
    return {
        globalMute: getNotificationSetting('globalMute', false) === true,
        inAppNotifications: getNotificationSetting('inAppNotifications', true) !== false,
        desktopNotifications: getNotificationSetting('notifications', true) !== false,
        sounds: getNotificationSetting('sounds', true) !== false,
        messagePreview: getNotificationSetting('messagePreview', true) !== false,
        notifyDM: getNotificationSetting('notifyDM', true) !== false,
        notifyGroup: getNotificationSetting('notifyGroup', true) !== false,
        notifyMentions: getNotificationSetting('notifyMentions', true) !== false,
        notifySystem: getNotificationSetting('notifySystem', true) !== false,
        notificationSoundType: getNotificationSetting('notificationSoundType', 'default') || 'default',
        vibrationNotifications: getNotificationSetting('vibrationNotifications', false) === true,
        dndMode: getNotificationSetting('dndMode', false) === true,
        dndStart: getNotificationSetting('dndStart', '22:00') || '22:00',
        dndEnd: getNotificationSetting('dndEnd', '08:00') || '08:00'
    };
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
    if (startMin === endMin) return true;
    if (startMin < endMin) {
        return current >= startMin && current < endMin;
    }
    return current >= startMin || current < endMin;
}

function isDndActive(prefs) {
    if (!prefs.dndMode) return false;
    return isWithinSchedule(prefs.dndStart, prefs.dndEnd);
}

function isMention(message) {
    const content = message?.content || '';
    if (!content || !currentUser) return false;
    const mentions = [];
    if (currentUser.username) mentions.push(currentUser.username);
    if (currentUser.displayName) mentions.push(currentUser.displayName);
    if (mentions.length === 0) return false;
    const escaped = mentions.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const regex = new RegExp(`(^|\\s)@(${escaped.join('|')})(\\b|\\s|$)`, 'i');
    return regex.test(content);
}

function shouldNotifyMessage(message, conversation, prefs) {
    if (prefs.globalMute) return false;
    if (isDndActive(prefs)) return false;
    const muted = conversation?.isMuted ?? conversation?.is_muted;
    if (muted) return false;

    const isGroup = conversation?.type === 'group';
    const mention = isMention(message);

    if (isGroup) {
        if (mention) return prefs.notifyMentions;
        return prefs.notifyGroup;
    }
    return prefs.notifyDM;
}

let notificationAudioContext = null;
function getNotificationAudioContext() {
    if (!notificationAudioContext) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        notificationAudioContext = new AudioCtx();
    }
    return notificationAudioContext;
}

function playBeep(freq, duration, volume = 0.2) {
    const ctx = getNotificationAudioContext();
    if (!ctx) return;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = freq;
    gain.gain.value = volume;
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration);
}

function playNotificationSound(type) {
    try {
        if (type === 'soft') {
            playBeep(320, 0.12, 0.15);
            return;
        }
        if (type === 'sharp') {
            playBeep(880, 0.08, 0.2);
            return;
        }
        if (type === 'ping') {
            playBeep(660, 0.08, 0.18);
            setTimeout(() => playBeep(880, 0.08, 0.18), 120);
            return;
        }
        playBeep(440, 0.12, 0.18);
    } catch (error) {
        console.warn('Notification sound error:', error);
    }
}

function showNotification(message) {
    console.log('showNotification called with:', message);

    const prefs = getNotificationPrefs();
    
    // Find conversation for context
    const conversation = conversations.find(c => c.id === message.conversationId || c.id == message.conversationId);
    const isGroup = conversation?.type === 'group';

    if (!shouldNotifyMessage(message, conversation, prefs)) {
        return;
    }
    
    // Get sender info
    const senderName = message.sender?.displayName || message.sender?.display_name || 
                       message.sender?.username || 'Bilinmeyen';
    const senderAvatar = message.sender?.avatarUrl || message.sender?.avatar_url;
    
    // Build notification title
    let title = senderName;
    if (isGroup && conversation?.name) {
        title = `${senderName} - ${conversation.name}`;
    }
    
    // Build notification body based on message type
    let body = '';
    const derivedMessageType = getDerivedMessageType(message);
    switch (derivedMessageType) {
        case 'image':
            body = '📷 Fotoğraf gönderdi';
            break;
        case 'video':
            body = '🎥 Video gönderdi';
            break;
        case 'audio':
            body = '🎵 Sesli mesaj gönderdi';
            break;
        case 'file':
            body = '📎 Dosya gönderdi';
            break;
        case 'sticker':
            body = '🎭 Sticker gönderdi';
            break;
        case 'gif':
            body = '🎬 GIF gönderdi';
            break;
        case 'poll':
            body = '📊 Anket paylaştı';
            break;
        case 'contact_share':
            body = '👤 Bir kişi paylaştı';
            break;
        case 'group_share':
            body = '👥 Bir grup paylaştı';
            break;
        case 'event_share':
            body = '🗓️ Bir etkinlik paylaştı';
            break;
        case 'date_share':
            body = '⏰ Bir tarih paylaştı';
            break;
        case 'location_share':
            body = '📍 Bir konum paylasti';
            break;
        case 'reminder_share':
            body = '⏰ Bir hatirlatici paylasti';
            break;
        default:
            body = prefs.messagePreview
                ? (getMessagePreviewText(message, { emptyFallback: 'Yeni mesaj' }).substring(0, 100) || 'Yeni mesaj')
                : 'Yeni mesaj';
    }

    if (!prefs.messagePreview && isGroup && conversation?.name) {
        body = 'Grup mesajı';
    }
    
    console.log('Sending notification:', { title, body });
    
    // Show in-app notification
    if (prefs.inAppNotifications) {
        showInAppNotification(title, body, senderAvatar, message.conversationId);
    }
    
    // Also send desktop notification
    if (prefs.desktopNotifications) {
        window.electronAPI.notify({
            title: title,
            body: body,
            data: { conversationId: message.conversationId }
        });
    }

    if (prefs.sounds) {
        playNotificationSound(prefs.notificationSoundType);
    }

    if (prefs.vibrationNotifications && navigator?.vibrate) {
        navigator.vibrate([35, 20, 35]);
    }
}

// In-app notification system
function showInAppNotification(title, body, avatarUrl, conversationId) {
    // Remove existing notification if any
    const existingNotif = document.querySelector('.in-app-notification');
    if (existingNotif) existingNotif.remove();
    
    const notification = document.createElement('div');
    notification.className = 'in-app-notification';
    notification.dataset.conversationId = conversationId;
    
    const avatar = avatarUrl ? getAvatarUrl(avatarUrl) : DEFAULT_AVATAR;
    
    notification.innerHTML = `
        <div class="in-app-notification-avatar">
            <img src="${avatar}" alt="" onerror="this.src='${DEFAULT_AVATAR}'">
        </div>
        <div class="in-app-notification-content">
            <div class="in-app-notification-title">${escapeHtml(title)}</div>
            <div class="in-app-notification-body">${escapeHtml(body)}</div>
        </div>
        <button class="in-app-notification-close" onclick="event.stopPropagation(); this.parentElement.remove();">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
        </button>
        <div class="in-app-notification-progress"></div>
    `;
    
    // Click to open conversation
    notification.addEventListener('click', () => {
        if (conversationId) {
            openConversation(conversationId);
        }
        notification.remove();
    });
    
    document.body.appendChild(notification);
    
    // Animate in
    requestAnimationFrame(() => {
        notification.classList.add('show');
    });
    
    // Auto remove after 4 seconds
    setTimeout(() => {
        notification.classList.remove('show');
        setTimeout(() => notification.remove(), 400);
    }, 4000);
}

async function searchUsers(e) {
    const query = e.target.value.trim().replace(/^@/, '');
    
    if (newChatMode === 'chat') {
        renderFriendSearchResults(filterFriends(query));
        return;
    }

    if (query.length < 2) {
        document.getElementById('user-search-results').innerHTML = '';
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/search?q=${encodeURIComponent(query)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        const data = await response.json();
        console.log('Search response:', data);
        
        if (data.success) {
            // Backend returns data.data array
            const users = data.data || data.users || [];
            lastFriendSearchUsers = users;
            if (newChatMode !== 'add-friend') renderUserSearchResults(users);
        }
    } catch (error) {
        console.error('Search users error:', error);
    }
}

function filterFriends(query) {
    const q = (query || '').toLowerCase();
    if (!friendsCache || friendsCache.length === 0) return [];
    if (!q) return friendsCache;
    return friendsCache.filter(friend => {
        const name = (friend.displayName || '').toLowerCase();
        const username = (friend.username || '').toLowerCase();
        return name.includes(q) || username.includes(q);
    });
}

function renderFriendSearchResults(friends) {
    const container = document.getElementById('user-search-results');
    if (!container) return;

    if (!friends || friends.length === 0) {
        container.innerHTML = '<div class="no-results">Arkadaş bulunamadı</div>';
        return;
    }

    container.innerHTML = friends.map(friend => {
        const avatarUrl = friend.avatarUrl ? getAvatarUrl(friend.avatarUrl) : DEFAULT_AVATAR;
        const status = friend.status || 'offline';
        return `
            <div class="user-search-item" data-user-id="${friend.id}">
                <div class="avatar avatar-md">
                    <img src="${avatarUrl}" alt="">
                    <span class="status-indicator ${status}"></span>
                </div>
                <div class="user-search-item-info">
                    <span class="user-search-item-name">${escapeHtml(friend.displayName || friend.username)}</span>
                    <span class="user-search-item-username">@${escapeHtml(friend.username || '')}</span>
                </div>
                <button class="btn btn-sm btn-primary start-chat-action" data-user-id="${friend.id}" onclick="event.stopPropagation(); startChatWithUser(${friend.id})">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                    </svg>
                    Sohbet Aç
                </button>
            </div>
        `;
    }).join('');

    container.querySelectorAll('.user-search-item').forEach(item => {
        item.addEventListener('click', () => {
            const userId = item.dataset.userId;
            if (userId) startChatWithUser(userId);
        });
    });
}

function renderUserSearchResults(users) {
    const container = document.getElementById('user-search-results');
    if (!container) return;

    const filteredUsers = (users || []).filter(user => {
        if (!user) return false;
        if (currentUser && String(user.id) === String(currentUser.id)) return false;
        return true;
    });

    if (!filteredUsers || filteredUsers.length === 0) {
        container.innerHTML = '<div class="no-results">Kullanıcı bulunamadı</div>';
        return;
    }

    container.innerHTML = filteredUsers.map(user => {
        const isFriend = friendsCache?.some(friend => String(friend.id) === String(user.id));
        const avatarUrl = user.avatar_url || user.avatarUrl || user.profilePicture;
        const status = user.status || 'offline';
        const actionButton = isFriend
            ? `<button class="btn btn-sm btn-secondary start-chat-action" data-user-id="${user.id}" onclick="event.stopPropagation(); startChatWithUser(${user.id})">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                    </svg>
                    Sohbet Aç
                </button>`
            : `<button class="btn btn-sm btn-primary add-friend-action" data-user-id="${user.id}" onclick="event.stopPropagation(); sendFriendRequest(${user.id})">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                        <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                        <circle cx="8.5" cy="7" r="4"/>
                        <line x1="20" y1="8" x2="20" y2="14"/>
                        <line x1="23" y1="11" x2="17" y2="11"/>
                    </svg>
                    Ekle
                </button>`;
        
        return `
        <div class="user-search-item" data-user-id="${user.id}">
            <div class="avatar avatar-md">
                <img src="${avatarUrl ? getAvatarUrl(avatarUrl) : DEFAULT_AVATAR}" alt="">
                <span class="status-indicator ${status}"></span>
            </div>
            <div class="user-search-item-info">
                <span class="user-search-item-name">${escapeHtml(user.display_name || user.displayName || user.username)}</span>
                <span class="user-search-item-username">@${escapeHtml(user.username)}</span>
            </div>
            ${actionButton}
        </div>
    `}).join('');

    // Add click handlers for starting chat
    container.querySelectorAll('.user-search-item').forEach(item => {
        item.addEventListener('click', (e) => {
            // Don't start chat if add button was clicked
            if (e.target.closest('.add-friend-action')) return;
            const userId = item.dataset.userId;
            const isFriend = friendsCache?.some(friend => String(friend.id) === String(userId));
            if (userId && isFriend) startChatWithUser(userId);
        });
    });
}

// Group creation state
let selectedGroupMembers = [];

async function searchGroupMembers(e) {
    const query = e.target.value.trim();
    if (query.length < 2) {
        document.getElementById('member-search-results').innerHTML = '';
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/search?q=${encodeURIComponent(query)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });

        const data = await response.json();
        if (data.success) {
            const users = data.data || data.users || [];
            renderGroupMemberResults(users);
        }
    } catch (error) {
        console.error('Search group members error:', error);
    }
}

function renderGroupMemberResults(users) {
    const container = document.getElementById('member-search-results');
    if (!container) return;

    // Filter out already selected members
    const filteredUsers = users.filter(u => !selectedGroupMembers.find(m => m.id === u.id));

    if (filteredUsers.length === 0) {
        container.innerHTML = '<div class="no-results">Kullanıcı bulunamadı</div>';
        return;
    }

    container.innerHTML = filteredUsers.map(user => {
        const displayName = user.display_name || user.displayName || user.username;
        const rawAvatar = user.avatar_url || user.avatarUrl || user.profilePicture;
        const avatar = rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_AVATAR;
        return `
        <div class="member-search-item" data-user-id="${user.id}" data-user-name="${escapeHtml(displayName)}">
            <div class="avatar avatar-sm">
                <img src="${avatar}" alt="" onerror="this.src='${DEFAULT_AVATAR}'">
            </div>
            <span class="member-name">${escapeHtml(displayName)}</span>
            <span class="member-username">@${escapeHtml(user.username)}</span>
            <button class="btn btn-icon btn-sm add-member-btn">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="12" y1="5" x2="12" y2="19"/>
                    <line x1="5" y1="12" x2="19" y2="12"/>
                </svg>
            </button>
        </div>
    `}).join('');

    // Add click handlers
    container.querySelectorAll('.member-search-item').forEach(item => {
        item.addEventListener('click', () => {
            addGroupMember(item.dataset.userId, item.dataset.userName);
        });
    });
}

function addGroupMember(userId, displayName) {
    if (selectedGroupMembers.find(m => m.id === userId)) return;
    
    selectedGroupMembers.push({ id: userId, displayName });
    renderSelectedMembers();
    document.getElementById('member-search-results').innerHTML = '';
    document.getElementById('group-member-search').value = '';
}

function removeGroupMember(userId) {
    selectedGroupMembers = selectedGroupMembers.filter(m => m.id !== userId);
    renderSelectedMembers();
}

function renderSelectedMembers() {
    const container = document.getElementById('selected-members');
    if (!container) return;

    container.innerHTML = selectedGroupMembers.map(member => `
        <div class="selected-member-tag" data-user-id="${member.id}">
            <span>${escapeHtml(member.displayName)}</span>
            <button class="btn btn-icon btn-xs remove-member-btn" onclick="removeGroupMember('${member.id}')">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"/>
                    <line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
            </button>
        </div>
    `).join('');
}

async function createGroup() {
    const groupName = document.getElementById('group-name')?.value.trim();
    const groupDescription = document.getElementById('group-description')?.value.trim();

    if (!groupName) {
        showToast('Grup adı gerekli', 'error');
        return;
    }

    if (selectedGroupMembers.length === 0) {
        showToast('En az bir üye ekleyin', 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: groupName,
                description: groupDescription,
                memberIds: selectedGroupMembers.map(m => m.id)
            })
        });

        const data = await response.json();
        if (data.success) {
            document.getElementById('new-group-modal')?.classList.add('hidden');
            // Reset form
            document.getElementById('group-name').value = '';
            document.getElementById('group-description').value = '';
            selectedGroupMembers = [];
            renderSelectedMembers();
            document.getElementById('member-search-results').innerHTML = '';
            
            await loadConversations();
            if (data.data?.id) {
                openConversation(data.data.id);
            }
            showToast('Grup oluşturuldu!', 'success');
        } else {
            showToast(data.message || 'Grup oluşturulamadı', 'error');
        }
    } catch (error) {
        console.error('Create group error:', error);
        showToast('Grup oluşturulurken hata oluştu', 'error');
    }
}

function showToast(message, type = 'info') {
    // Önceki toast'ı kaldır
    const existingToast = document.getElementById('toast');
    if (existingToast) existingToast.remove();

    const toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast ' + type;
    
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
    
    // Animasyon için küçük gecikme
    setTimeout(() => toast.classList.add('show'), 10);
    
    // 3 saniye sonra kaldır
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 400);
    }, 3000);
}

async function startCall(type) {
    console.log('startCall called with type:', type);
    console.log('currentConversation:', currentConversation);
    
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'error');
        return;
    }
    if (window.callDock.isBusy()) {
        window.callDock.show();
        showToast('Zaten bir aramadasın', 'warning');
        return;
    }
    
    // For private conversations
    if (currentConversation.type === 'private' && currentConversation.otherUser) {
        const callData = {
            type: type, // 'voice' or 'video'
            conversationId: currentConversation.id,
            targetUser: currentConversation.otherUser
        };
        
        console.log('Storing call data:', callData);
        
        // The call page reads this when it opens.
        await window.electronAPI.store.set('outgoingCall', callData);
        
        // Verify data was stored
        window.electronAPI.store.get('outgoingCall').then(data => {
            console.log('Verified stored data:', data);
        });
        
        window.callDock.open();
    } else if (currentConversation.type === 'group') {
        // Discord tarzı grup araması - tüm grup üyelerini arar
        // One call per group: whoever presses the button joins it.
        if (window.groupCalls?.find(currentConversation.id)) {
            window.groupCalls.join(currentConversation.id);
            return;
        }
        const groupMembers = currentConversation.members || [];
        const targetUserIds = groupMembers
            .filter(m => m.userId !== currentUser.id && m.user_id !== currentUser.id)
            .map(m => m.userId || m.user_id);
        
        if (targetUserIds.length === 0) {
            showToast('Grupta başka üye yok', 'warning');
            return;
        }
        
        const callData = {
            type: type,
            conversationId: currentConversation.id,
            isGroupCall: true,
            groupName: currentConversation.name,
            targetUserIds: targetUserIds
        };
        
        console.log('Storing group call data:', callData);
        await window.electronAPI.store.set('outgoingCall', callData);
        window.callDock.open();
    }
}

function handleFileSelect(e) {
    const files = e.target.files;
    queueFilesForUpload(files);
    
    // Reset input
    e.target.value = '';
}

function isFileDragEvent(event) {
    const types = Array.from(event.dataTransfer?.types || []);
    return types.includes('Files');
}

function canUseChatFileDrop() {
    return !!currentConversation
        && !!chatActive
        && !chatActive.classList.contains('hidden')
        && !messageInput?.disabled;
}

function showChatDropzone() {
    if (!chatDropzone || !canUseChatFileDrop()) return;
    chatDropzone.classList.remove('hidden');
}

function hideChatDropzone(force = false) {
    if (force) {
        chatFileDragDepth = 0;
    }
    chatDropzone?.classList.add('hidden');
}

function queueFilesForUpload(fileList, { showUnavailableToast = true } = {}) {
    const files = Array.from(fileList || []).filter((file) => file instanceof File);
    if (!files.length) return;

    if (!currentConversation) {
        if (showUnavailableToast) {
            showToast('Once bir sohbet secin', 'warning');
        }
        return;
    }

    if (messageInput?.disabled) {
        if (showUnavailableToast) {
            showToast('Bu sohbete dosya gonderemezsiniz', 'warning');
        }
        return;
    }

    dmAttachments.add(files);
    messageInput?.focus();
}

// ---- Pending attachments (shared by DM and server composers) ---------------
// Pasted, dropped or picked files wait above the message box and are sent
// together with the text when the user presses Enter, like Discord.
const COMPOSER_ATTACHMENT_LIMIT = 10;

function createComposerAttachments(trayId) {
    const items = [];
    const tray = () => document.getElementById(trayId);

    const fileIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
    const trashIcon = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7z"/></svg>';
    const eyeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';

    function render() {
        const el = tray();
        if (!el) return;
        el.classList.toggle('hidden', !items.length);
        el.parentElement?.classList.toggle('has-attachments', items.length > 0);
        el.innerHTML = items.map((item, index) => `
            <div class="composer-attachment" data-index="${index}" title="${escapeComposerText(item.file.name)}">
                <div class="composer-attachment-actions">
                    ${item.preview ? `<button type="button" data-attachment-action="view" title="Görüntüle" aria-label="Görüntüle">${eyeIcon}</button>` : ''}
                    <button type="button" class="is-danger" data-attachment-action="remove" title="Eki kaldır" aria-label="Eki kaldır">${trashIcon}</button>
                </div>
                <div class="composer-attachment-thumb">
                    ${item.preview ? `<img src="${item.preview}" alt="">` : `<span class="composer-attachment-icon">${fileIcon}</span>`}
                </div>
                <span class="composer-attachment-name">${escapeComposerText(item.file.name || 'dosya')}</span>
            </div>
        `).join('');
    }

    function add(fileList) {
        const files = Array.from(fileList || []).filter((file) => file instanceof File);
        let skipped = 0;
        files.forEach((file) => {
            if (items.length >= COMPOSER_ATTACHMENT_LIMIT) { skipped += 1; return; }
            const named = file.name ? file : new File([file], `image.${(file.type.split('/')[1] || 'png')}`, { type: file.type });
            const preview = /^image\//.test(named.type) ? URL.createObjectURL(named) : '';
            items.push({ file: named, preview });
        });
        if (skipped) window.showToast?.(`En fazla ${COMPOSER_ATTACHMENT_LIMIT} dosya eklenebilir`, 'warning');
        render();
        return files.length - skipped;
    }

    function remove(index) {
        const [item] = items.splice(index, 1);
        if (item?.preview) URL.revokeObjectURL(item.preview);
        render();
    }

    // Hands the files to the caller and empties the tray.
    function take() {
        const files = items.map((item) => item.file);
        items.splice(0).forEach((item) => item.preview && setTimeout(() => URL.revokeObjectURL(item.preview), 60000));
        render();
        return files;
    }

    function clear() {
        items.splice(0).forEach((item) => item.preview && URL.revokeObjectURL(item.preview));
        render();
    }

    document.addEventListener('click', (event) => {
        const button = event.target.closest?.(`#${trayId} [data-attachment-action]`);
        if (!button) return;
        event.preventDefault();
        const index = Number(button.closest('.composer-attachment')?.dataset.index);
        const item = items[index];
        if (!item) return;
        if (button.dataset.attachmentAction === 'remove') remove(index);
        if (button.dataset.attachmentAction === 'view' && item.preview) {
            if (typeof openImageViewer === 'function') openImageViewer(item.preview);
            else window.open(item.preview);
        }
    });

    return { add, take, clear, get count() { return items.length; } };
}

function escapeComposerText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function clipboardFiles(clipboard) {
    const files = Array.from(clipboard?.items || [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file) => file instanceof File);
    if (!files.length && clipboard?.files?.length) files.push(...Array.from(clipboard.files));
    return files;
}

const dmAttachments = createComposerAttachments('dm-pending-attachments');
window.createComposerAttachments = createComposerAttachments;
window.clipboardFiles = clipboardFiles;

function handleMessageInputPaste(event) {
    const clipboard = event.clipboardData;
    if (!clipboard || !messageInput) return;

    const pastedFiles = Array.from(clipboard.items || [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((file) => file instanceof File);
    if (!pastedFiles.length && clipboard.files?.length) {
        pastedFiles.push(...Array.from(clipboard.files).filter((file) => file instanceof File));
    }

    if (pastedFiles.length) {
        event.preventDefault();
        queueFilesForUpload(pastedFiles, { showUnavailableToast: true });
        return;
    }

    const pastedText = clipboard.getData('text/plain');
    if (!pastedText) return;

    event.preventDefault();
    const selectionStart = Number.isInteger(messageInput.selectionStart)
        ? messageInput.selectionStart
        : messageInput.value.length;
    const selectionEnd = Number.isInteger(messageInput.selectionEnd)
        ? messageInput.selectionEnd
        : selectionStart;

    if (typeof messageInput.setRangeText === 'function') {
        messageInput.setRangeText(pastedText, selectionStart, selectionEnd, 'end');
    } else {
        messageInput.value = `${messageInput.value.slice(0, selectionStart)}${pastedText}${messageInput.value.slice(selectionEnd)}`;
        const caret = selectionStart + pastedText.length;
        messageInput.setSelectionRange?.(caret, caret);
    }
    messageInput.dispatchEvent(new Event('input', { bubbles: true }));
}

function handleDocumentFileDragEnter(event) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    chatFileDragDepth += 1;
    showChatDropzone();
}

function handleDocumentFileDragOver(event) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();

    if (canUseChatFileDrop()) {
        event.dataTransfer.dropEffect = 'copy';
        showChatDropzone();
    } else {
        event.dataTransfer.dropEffect = 'none';
        hideChatDropzone();
    }
}

function handleDocumentFileDragLeave(event) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    chatFileDragDepth = Math.max(0, chatFileDragDepth - 1);
    if (chatFileDragDepth === 0) {
        hideChatDropzone();
    }
}

function handleDocumentFileDrop(event) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    hideChatDropzone(true);
}

function handleChatAreaFileDragOver(event) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();

    if (canUseChatFileDrop()) {
        event.dataTransfer.dropEffect = 'copy';
        showChatDropzone();
    }
}

function handleChatAreaFileDrop(event) {
    if (!isFileDragEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    hideChatDropzone(true);
    queueFilesForUpload(event.dataTransfer?.files, { showUnavailableToast: true });
}

async function uploadAndSendFile(file) {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }
    
    // Show upload progress
    const progressId = `upload-${Date.now()}`;
    showUploadProgress(progressId, file.name);
    
    try {
        const token = await window.electronAPI.store.get('token');
        const formData = new FormData();
        formData.append('file', file);
        
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/upload`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`
            },
            body: formData
        });
        
        const data = await response.json();
        console.log('Upload response:', data);
        
        if (data.success) {
            hideUploadProgress(progressId);
            
            // Append message locally
            if (data.data) {
                appendMessage(data.data);
                updateConversationPreview(currentConversation.id, data.data, false);
                
                // Notify other users via socket (just broadcast, don't create new message)
                if (window.socketManager?.socket) {
                    window.socketManager.socket.emit('message:file-uploaded', {
                        conversationId: currentConversation.id,
                        message: data.data
                    });
                }
            }
        } else {
            hideUploadProgress(progressId);
            showToast(data.message || 'Dosya yüklenemedi', 'error');
        }
    } catch (error) {
        console.error('Upload error:', error);
        hideUploadProgress(progressId);
        showToast('Dosya yüklenirken hata oluştu', 'error');
    }
}

function showUploadProgress(id, fileName) {
    const container = document.getElementById('chat-messages');
    if (!container) return;
    
    const progressDiv = document.createElement('div');
    progressDiv.id = id;
    progressDiv.className = 'upload-progress-item';
    progressDiv.innerHTML = `
        <div class="upload-progress-content">
            <div class="upload-progress-icon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="17 8 12 3 7 8"/>
                    <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
            </div>
            <div class="upload-progress-info">
                <span class="upload-progress-name">${escapeHtml(fileName)}</span>
                <div class="upload-progress-bar">
                    <div class="upload-progress-fill"></div>
                </div>
            </div>
        </div>
    `;
    container.appendChild(progressDiv);
    container.scrollTop = container.scrollHeight;
}

function hideUploadProgress(id) {
    const el = document.getElementById(id);
    if (el) {
        el.remove();
    }
}

function setExpressionTab(tab) {
    activeExpressionTab = tab || 'emoji';
    document.querySelectorAll('[data-expression-tab]').forEach((button) => {
        button.classList.toggle('active', button.dataset.expressionTab === activeExpressionTab);
    });
    document.querySelectorAll('[data-expression-panel]').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.expressionPanel !== activeExpressionTab);
    });
}

function closeExpressionPicker() {
    document.getElementById('expression-picker')?.classList.add('hidden');
}

function toggleExpressionPicker(tab = 'emoji') {
    const picker = document.getElementById('expression-picker');
    if (!picker) return;

    const shouldOpen = picker.classList.contains('hidden') || activeExpressionTab !== tab;
    setExpressionTab(tab);
    picker.classList.toggle('hidden', !shouldOpen);
    if (shouldOpen) {
        closeAttachmentMenu();
        focusExpressionSearch();
    }
}

function focusExpressionSearch() {
    const pickers = { emoji: emojiPicker, sticker: stickerPicker, gif: gifPicker };
    requestAnimationFrame(() => pickers[activeExpressionTab]?.focusSearch?.());
}

function toggleEmojiPicker() {
    toggleExpressionPicker('emoji');
}

function toggleGifPicker() {
    toggleExpressionPicker('gif');
}

function toggleStickerPicker() {
    toggleExpressionPicker('sticker');
}

function closeAttachmentMenu() {
    document.getElementById('attachment-menu')?.classList.add('hidden');
}

function toggleAttachmentMenu() {
    const menu = document.getElementById('attachment-menu');
    if (!menu) return;
    const shouldOpen = menu.classList.contains('hidden');
    menu.classList.toggle('hidden', !shouldOpen);
    if (shouldOpen) {
        closeExpressionPicker();
    }
}

async function openSharePicker(mode) {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }
    activeSharePickerMode = mode;

    if (mode === 'contact' && (!friendsCache || friendsCache.length === 0)) {
        await loadFriends();
    }
    if (mode === 'group' && (!conversations || conversations.length === 0)) {
        await loadConversations();
    }

    const title = document.getElementById('share-picker-title');
    const subtitle = document.getElementById('share-picker-subtitle');
    const searchInput = document.getElementById('share-picker-search');
    const emptyState = document.getElementById('share-picker-empty');

    if (title) {
        title.textContent = mode === 'contact' ? 'Kişi Paylaş' : 'Grup Paylaş';
    }
    if (subtitle) {
        subtitle.textContent = mode === 'contact'
            ? 'Yalnızca arkadaş listenizdeki kişileri kart olarak paylaşabilirsiniz.'
            : 'Yalnızca içinde olduğunuz ve paylaşılabilir olarak açılmış grupları paylaşabilirsiniz.';
    }
    if (searchInput) {
        searchInput.value = '';
        searchInput.placeholder = mode === 'contact' ? 'Arkadaş ara...' : 'Grup ara...';
    }
    if (emptyState) {
        emptyState.textContent = mode === 'contact'
            ? 'Paylaşılacak arkadaş bulunamadı.'
            : 'Paylaşılacak grup bulunamadı.';
    }

    renderSharePickerResults('');
    openModal('share-picker-modal');
}

function getSharePickerItems(query = '') {
    const normalizedQuery = String(query || '').trim().toLowerCase();

    if (activeSharePickerMode === 'contact') {
        const items = Array.isArray(friendsCache) ? friendsCache : [];
        return items.filter(friend => {
            if (!normalizedQuery) return true;
            const displayName = (friend.displayName || '').toLowerCase();
            const username = (friend.username || '').toLowerCase();
            return displayName.includes(normalizedQuery) || username.includes(normalizedQuery);
        });
    }

    if (activeSharePickerMode === 'group') {
        const items = (Array.isArray(conversations) ? conversations : []).filter(conversation => conversation?.type === 'group');
        return items.filter(group => {
            if (!normalizedQuery) return true;
            const name = (group.name || '').toLowerCase();
            const description = (group.description || '').toLowerCase();
            return name.includes(normalizedQuery) || description.includes(normalizedQuery);
        });
    }

    return [];
}

function renderSharePickerResults(query = '') {
    const container = document.getElementById('share-picker-list');
    const emptyState = document.getElementById('share-picker-empty');
    if (!container || !emptyState) return;

    const items = getSharePickerItems(query);
    if (items.length === 0) {
        container.innerHTML = '';
        emptyState.classList.remove('hidden');
        return;
    }

    emptyState.classList.add('hidden');

    if (activeSharePickerMode === 'contact') {
        container.innerHTML = items.map(friend => {
            const avatar = friend.avatarUrl ? getAvatarUrl(friend.avatarUrl) : DEFAULT_AVATAR;
            const label = friend.nickname || friend.displayName || friend.username || 'Kullanıcı';
            return `
                <div class="share-picker-item">
                    <div class="avatar avatar-md">
                        <img src="${avatar}" alt="${escapeHtml(label)}" onerror="this.src='${DEFAULT_AVATAR}'">
                    </div>
                    <div class="share-picker-item-meta">
                        <div class="share-picker-item-title">${escapeHtml(label)}</div>
                        <div class="share-picker-item-subtitle">@${escapeHtml(friend.username || '')}</div>
                    </div>
                    <button class="btn btn-sm btn-primary" onclick="shareSelectedContact(${friend.id})">Paylaş</button>
                </div>
            `;
        }).join('');
        return;
    }

    container.innerHTML = items.map(group => {
        const avatar = group.avatarUrl ? getAvatarUrl(group.avatarUrl) : DEFAULT_GROUP;
        const isShareable = !!group.isShareable;
        const memberCount = Number.isFinite(group.memberCount) ? `${group.memberCount} üye` : 'Grup';
        return `
            <div class="share-picker-item${isShareable ? '' : ' disabled'}">
                <div class="avatar avatar-md">
                    <img src="${avatar}" alt="${escapeHtml(group.name || 'Grup')}" onerror="this.src='${DEFAULT_GROUP}'">
                </div>
                <div class="share-picker-item-meta">
                    <div class="share-picker-item-title">${escapeHtml(group.name || 'Grup')}</div>
                    <div class="share-picker-item-subtitle">
                        ${escapeHtml(memberCount)}
                        ${!isShareable ? ' • Paylaşılabilir kapalı' : ''}
                    </div>
                </div>
                <button class="btn btn-sm ${isShareable ? 'btn-primary' : 'btn-secondary'}" ${isShareable ? `onclick="shareSelectedGroup(${group.id})"` : 'disabled'}>
                    ${isShareable ? 'Paylaş' : 'Kapalı'}
                </button>
            </div>
        `;
    }).join('');
}

async function sendStructuredShareMessage(payload) {
    if (!currentConversation || !payload) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }

    const content = buildStructuredShareContent(payload);
    const replyToId = replyingToMessageId || null;

    if (window.socketManager?.isConnected()) {
        window.socketManager.sendMessage(currentConversation.id, content, replyToId);
    } else {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                content,
                replyToId
            })
        });
        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Paylaşım gönderilemedi', 'error');
            return;
        }
        appendMessage(data.data);
        updateConversationPreview(currentConversation.id, data.data, false);
    }

    if (replyingToMessageId) {
        cancelReply();
    }
}

async function shareSelectedContact(userId) {
    const friend = friendsCache.find(item => String(item.id) === String(userId));
    if (!friend) {
        showToast('Paylaşılacak kişi bulunamadı', 'error');
        return;
    }

    await sendStructuredShareMessage({
        kind: 'contact',
        userId: friend.id
    });
    closeModal('share-picker-modal');
}

async function shareSelectedGroup(groupId) {
    const group = conversations.find(item => item?.type === 'group' && String(item.id) === String(groupId));
    if (!group) {
        showToast('Paylaşılacak grup bulunamadı', 'error');
        return;
    }
    if (!group.isShareable) {
        showToast('Önce grup ayarlarından paylaşılabilir seçeneğini açın', 'error');
        return;
    }

    await sendStructuredShareMessage({
        kind: 'group',
        groupId: group.id
    });
    closeModal('share-picker-modal');
}

async function joinSharedGroup(groupId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${groupId}/share-join`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Gruba katılınamadı', 'error');
            return;
        }
        await loadConversations();
        const conversationId = data.data?.conversationId || groupId;
        if (conversationId) {
            await openConversation(conversationId);
        }
        showToast(data.message || 'Gruba katıldınız', 'success');
    } catch (error) {
        console.error('Join shared group error:', error);
        showToast('Gruba katılırken hata oluştu', 'error');
    }
}

// ---- Share sheets (poll / event / date / reminder) helpers --------------------
function pad2(n) { return String(n).padStart(2, '0'); }
function toLocalDateValue(date) { return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`; }
function toLocalTimeValue(date) { return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`; }
function toLocalDateTimeValue(date) { return `${toLocalDateValue(date)}T${toLocalTimeValue(date)}`; }

// Combines "<prefix>-day" + "<prefix>-time" into the hidden "<prefix>-target-at".
function syncWhenFields(prefix) {
    const day = document.getElementById(`${prefix}-day`)?.value;
    const time = document.getElementById(`${prefix}-time`)?.value || '09:00';
    const target = document.getElementById(`${prefix}-target-at`);
    if (target) target.value = day ? `${day}T${time}` : '';
}

function applyWhenPreset(prefix, preset) {
    const now = new Date();
    const d = new Date(now);
    let time = document.getElementById(`${prefix}-time`)?.value || '09:00';
    switch (preset) {
        case 'today': break;
        case 'tomorrow': d.setDate(d.getDate() + 1); break;
        case 'weekend': d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7 || 7)); break;
        case 'nextweek': d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); break;
        case 'in30': d.setMinutes(d.getMinutes() + 30); time = toLocalTimeValue(d); break;
        case 'in60': d.setHours(d.getHours() + 1); time = toLocalTimeValue(d); break;
        case 'tonight': time = '20:00'; if (now.getHours() >= 20) d.setDate(d.getDate() + 1); break;
        case 'tomorrow9': d.setDate(d.getDate() + 1); time = '09:00'; break;
        default: return;
    }
    const dayInput = document.getElementById(`${prefix}-day`);
    const timeInput = document.getElementById(`${prefix}-time`);
    if (dayInput) dayInput.value = toLocalDateValue(d);
    if (timeInput) timeInput.value = time;
    syncWhenFields(prefix);
}

function setActiveChip(group, chip) {
    group?.querySelectorAll('.loc-chip').forEach((el) => el.classList.toggle('active', el === chip));
}

function setEventMode(mode) {
    const value = mode === 'online' ? 'online' : 'physical';
    const input = document.getElementById('event-mode');
    if (input) input.value = value;
    document.querySelectorAll('[data-segment="event-mode"] button').forEach((btn) => btn.classList.toggle('active', btn.dataset.value === value));
    document.getElementById('event-location')?.classList.toggle('hidden', value !== 'physical');
    document.getElementById('event-url')?.classList.toggle('hidden', value !== 'online');
}

function syncEventTimes() {
    const day = document.getElementById('event-day')?.value;
    const start = document.getElementById('event-start-time')?.value || '20:00';
    const end = document.getElementById('event-end-time')?.value || start;
    const startsAt = document.getElementById('event-starts-at');
    const endsAt = document.getElementById('event-ends-at');
    if (!day) {
        if (startsAt) startsAt.value = '';
        if (endsAt) endsAt.value = '';
        return;
    }
    const startDate = new Date(`${day}T${start}`);
    const endDate = new Date(`${day}T${end}`);
    // An end time before the start means the event runs past midnight.
    if (endDate <= startDate) endDate.setDate(endDate.getDate() + 1);
    if (startsAt) startsAt.value = toLocalDateTimeValue(startDate);
    if (endsAt) endsAt.value = toLocalDateTimeValue(endDate);
}

function initShareSheets() {
    document.querySelectorAll('[data-preset-target]').forEach((group) => {
        const prefix = group.dataset.presetTarget;
        group.addEventListener('click', (event) => {
            const chip = event.target.closest('.loc-chip');
            if (!chip) return;
            setActiveChip(group, chip);
            applyWhenPreset(prefix, chip.dataset.preset);
        });
        ['day', 'time'].forEach((part) => {
            document.getElementById(`${prefix}-${part}`)?.addEventListener('input', () => {
                setActiveChip(group, null);
                syncWhenFields(prefix);
            });
        });
    });
    document.querySelector('[data-chip-group="poll-duration"]')?.addEventListener('click', (event) => {
        const chip = event.target.closest('.loc-chip');
        if (!chip) return;
        setActiveChip(chip.parentElement, chip);
        const minutes = Number(chip.dataset.minutes) || 0;
        const input = document.getElementById('poll-expires-at');
        if (input) input.value = minutes ? toLocalDateTimeValue(new Date(Date.now() + minutes * 60000)) : '';
    });
    document.querySelector('[data-segment="event-mode"]')?.addEventListener('click', (event) => {
        const btn = event.target.closest('button[data-value]');
        if (btn) setEventMode(btn.dataset.value);
    });
}

function resetEventShareForm() {
    const fields = ['event-title', 'event-description', 'event-starts-at', 'event-ends-at', 'event-url', 'event-location'];
    fields.forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.value = '';
    });
    const dayInput = document.getElementById('event-day');
    if (dayInput) dayInput.value = toLocalDateValue(new Date());
    const startTime = document.getElementById('event-start-time');
    const endTime = document.getElementById('event-end-time');
    if (startTime) startTime.value = '20:00';
    if (endTime) endTime.value = '22:00';
    setEventMode('physical');
}

function openEventShareModal() {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }
    resetEventShareForm();
    openModal('event-share-modal');
}

async function createEventShare() {
    syncEventTimes();
    const title = document.getElementById('event-title')?.value?.trim();
    const description = document.getElementById('event-description')?.value?.trim();
    const startsAt = document.getElementById('event-starts-at')?.value;
    const endsAt = document.getElementById('event-ends-at')?.value;
    const mode = document.getElementById('event-mode')?.value || 'physical';
    const url = document.getElementById('event-url')?.value?.trim();
    const location = document.getElementById('event-location')?.value?.trim();

    if (!title) {
        showToast('Etkinlik adı gerekli', 'error');
        return;
    }
    if (!startsAt || !endsAt) {
        showToast('Başlangıç ve bitiş tarihi gerekli', 'error');
        return;
    }
    if (new Date(endsAt).getTime() < new Date(startsAt).getTime()) {
        showToast('Bitiş tarihi başlangıçtan önce olamaz', 'error');
        return;
    }
    if (mode === 'online' && !url) {
        showToast('Çevrimiçi etkinlik için bağlantı gerekli', 'error');
        return;
    }

    await sendStructuredShareMessage({
        kind: 'event',
        shareId: generateStructuredShareId('event'),
        title,
        description,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        mode,
        url: url || null,
        location: location || null
    });
    closeModal('event-share-modal');
}

function resetDateShareForm() {
    const fields = ['date-share-title', 'date-share-target-at'];
    fields.forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.value = '';
    });
    const group = document.querySelector('[data-preset-target="date-share"]');
    const tomorrow = group?.querySelector('[data-preset="tomorrow"]');
    setActiveChip(group, tomorrow);
    applyWhenPreset('date-share', 'tomorrow');
}

function openDateShareModal() {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }
    resetDateShareForm();
    openModal('date-share-modal');
}

async function createDateShare() {
    syncWhenFields('date-share');
    const title = document.getElementById('date-share-title')?.value?.trim();
    const targetAt = document.getElementById('date-share-target-at')?.value;
    const note = document.getElementById('date-share-note')?.value?.trim();

    if (!title) {
        showToast('Tarih başlığı gerekli', 'error');
        return;
    }
    if (!targetAt) {
        showToast('Tarih seçmelisiniz', 'error');
        return;
    }
    if (new Date(targetAt).getTime() <= Date.now()) {
        showToast('Gelecekte bir tarih seçin', 'error');
        return;
    }

    await sendStructuredShareMessage({
        kind: 'date',
        shareId: generateStructuredShareId('date'),
        title,
        targetAt: new Date(targetAt).toISOString(),
        note
    });
    await loadConversationDateShares();
    closeModal('date-share-modal');
}

// ---- Location share: map picker -------------------------------------------------
// Tiles: Esri Canvas basemaps (no key, works from file://). Search / reverse geocoding: Nominatim.
const LOC_TILE = 256;
const LOC_MIN_ZOOM = 3;
const LOC_MAX_ZOOM = 16; // Esri Canvas tiles stop at 16
const LOC_DEFAULT = { lat: 41.0369, lon: 28.985, zoom: 15 }; // Taksim, İstanbul
const locState = {
    lat: LOC_DEFAULT.lat,
    lon: LOC_DEFAULT.lon,
    zoom: LOC_DEFAULT.zoom,
    place: null,          // { name, address }
    mode: 'selected',
    liveMinutes: 60,
    geocodeTimer: null,
    geocodeSeq: 0,
    initialized: false
};
let activeLiveLocation = null; // { messageId, conversationId, until, watchId, lastLat, lastLon, lastSent }

function locProject(lat, lon, zoom) {
    const scale = LOC_TILE * Math.pow(2, zoom);
    const sin = Math.sin((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180);
    return {
        x: ((lon + 180) / 360) * scale,
        y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
    };
}

function locUnproject(x, y, zoom) {
    const scale = LOC_TILE * Math.pow(2, zoom);
    const lon = (x / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * y) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat, lon };
}

function locTileStyle() {
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--color-bg-primary').trim();
    const m = bg.match(/^#?([0-9a-f]{6})$/i);
    if (!m) return 'World_Dark_Gray_Base';
    const n = parseInt(m[1], 16);
    const luminance = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return luminance > 0.6 ? 'World_Light_Gray_Base' : 'World_Dark_Gray_Base';
}

// Tile mosaic (HTML) centred on lat/lon for a box of `width` x `height`.
function locTilesHtml(lat, lon, zoom, width, height) {
    const z = Math.round(zoom);
    const center = locProject(lat, lon, z);
    const left = center.x - width / 2;
    const top = center.y - height / 2;
    const max = Math.pow(2, z);
    const style = locTileStyle();
    const x0 = Math.floor(left / LOC_TILE);
    const y0 = Math.floor(top / LOC_TILE);
    const x1 = Math.floor((left + width) / LOC_TILE);
    const y1 = Math.floor((top + height) / LOC_TILE);
    const html = [];
    for (let ty = y0; ty <= y1; ty++) {
        if (ty < 0 || ty >= max) continue;
        for (let tx = x0; tx <= x1; tx++) {
            const wrapped = ((tx % max) + max) % max;
            html.push(`<img src="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/${style}/MapServer/tile/${z}/${ty}/${wrapped}" alt="" draggable="false" style="left:${Math.round(tx * LOC_TILE - left)}px;top:${Math.round(ty * LOC_TILE - top)}px">`);
        }
    }
    return html.join('');
}

function renderLocTiles(layer, lat, lon, zoom, width, height) {
    if (layer) layer.innerHTML = locTilesHtml(lat, lon, zoom, width, height);
}

function drawLocMap() {
    const map = document.getElementById('loc-map');
    if (!map) return;
    renderLocTiles(document.getElementById('loc-map-tiles'), locState.lat, locState.lon, locState.zoom, map.clientWidth, map.clientHeight);
}

function setLocCenter(lat, lon, zoom = locState.zoom, { geocode = true } = {}) {
    locState.lat = Math.max(-85, Math.min(85, lat));
    locState.lon = ((lon + 540) % 360) - 180;
    locState.zoom = Math.max(LOC_MIN_ZOOM, Math.min(LOC_MAX_ZOOM, Math.round(zoom)));
    drawLocMap();
    if (geocode) scheduleLocReverseGeocode();
}

function setLocPlace(name, address, status = 'ready') {
    locState.place = name ? { name, address: address || '' } : null;
    const nameEl = document.getElementById('loc-place-name');
    const addrEl = document.getElementById('loc-place-address');
    const badge = document.getElementById('loc-place-badge');
    if (nameEl) nameEl.textContent = name || 'Seçili nokta';
    if (addrEl) addrEl.textContent = address || `${locState.lat.toFixed(5)}, ${locState.lon.toFixed(5)}`;
    if (badge) {
        badge.textContent = status === 'loading' ? 'Aranıyor…' : status === 'error' ? 'Adres yok' : 'Hazır';
        badge.dataset.status = status;
    }
}

function scheduleLocReverseGeocode() {
    clearTimeout(locState.geocodeTimer);
    setLocPlace(locState.place?.name || 'Seçili nokta', 'Adres aranıyor…', 'loading');
    locState.geocodeTimer = setTimeout(locReverseGeocode, 700);
}

async function locReverseGeocode() {
    const seq = ++locState.geocodeSeq;
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=tr&zoom=17&lat=${locState.lat}&lon=${locState.lon}`;
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        const data = await response.json();
        if (seq !== locState.geocodeSeq) return;
        const a = data.address || {};
        const name = data.name || a.amenity || a.attraction || a.road || a.neighbourhood || a.suburb || 'Seçili nokta';
        const parts = [a.suburb || a.neighbourhood, a.town || a.city || a.county || a.province, a.country].filter(Boolean);
        setLocPlace(name, [...new Set(parts)].join(', ') || data.display_name || '', 'ready');
    } catch (error) {
        if (seq !== locState.geocodeSeq) return;
        setLocPlace('Seçili nokta', '', 'error');
    }
}

async function locSearch(query) {
    const box = document.getElementById('loc-search-results');
    if (!box) return;
    const q = String(query || '').trim();
    if (q.length < 2) {
        box.classList.add('hidden');
        return;
    }
    box.classList.remove('hidden');
    box.innerHTML = '<div class="loc-search-empty">Aranıyor…</div>';
    try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&accept-language=tr&limit=6&q=${encodeURIComponent(q)}`;
        const response = await fetch(url, { headers: { Accept: 'application/json' } });
        const results = await response.json();
        if (!Array.isArray(results) || !results.length) {
            box.innerHTML = '<div class="loc-search-empty">Sonuç bulunamadı</div>';
            return;
        }
        box.innerHTML = results.map((item) => {
            const name = item.name || String(item.display_name || '').split(',')[0];
            return `<button type="button" class="loc-search-item" data-lat="${escapeHtml(item.lat)}" data-lon="${escapeHtml(item.lon)}" data-name="${escapeHtml(name)}" data-address="${escapeHtml(item.display_name || '')}">
                <strong>${escapeHtml(name)}</strong><span>${escapeHtml(item.display_name || '')}</span>
            </button>`;
        }).join('');
    } catch (error) {
        box.innerHTML = '<div class="loc-search-empty">Arama yapılamadı. İnternet bağlantını kontrol et.</div>';
    }
}

function getDevicePosition() {
    return new Promise((resolve, reject) => {
        if (!navigator?.geolocation) {
            reject(new Error('unsupported'));
            return;
        }
        navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
    });
}

async function locGoToDevice() {
    const badge = document.getElementById('loc-place-badge');
    if (badge) { badge.textContent = 'Konum alınıyor…'; badge.dataset.status = 'loading'; }
    try {
        const position = await getDevicePosition();
        setLocCenter(position.coords.latitude, position.coords.longitude, Math.max(locState.zoom, 16));
        return position;
    } catch (error) {
        console.error('Location lookup error:', error);
        showToast('Cihaz konumu alınamadı. Haritadan bir nokta seçebilirsin.', 'error');
        setLocPlace(locState.place?.name || 'Seçili nokta', locState.place?.address || '', 'ready');
        return null;
    }
}

function setLocMode(mode) {
    locState.mode = mode;
    const label = document.getElementById('loc-mode-label');
    if (label) label.textContent = mode === 'current' ? 'Mevcut konum' : mode === 'live' ? 'Canlı konum' : 'Seçili konum';
    document.getElementById('loc-live-durations')?.classList.toggle('hidden', mode !== 'live');
    if (mode === 'current' || mode === 'live') locGoToDevice();
}

function initLocationPicker() {
    if (locState.initialized) return;
    const map = document.getElementById('loc-map');
    if (!map) return;
    locState.initialized = true;

    let drag = null;
    map.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        const c = locProject(locState.lat, locState.lon, locState.zoom);
        drag = { x: event.clientX, y: event.clientY, cx: c.x, cy: c.y, moved: false };
        map.setPointerCapture?.(event.pointerId);
        map.classList.add('is-dragging');
    });
    map.addEventListener('pointermove', (event) => {
        if (!drag) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
        const p = locUnproject(drag.cx - dx, drag.cy - dy, locState.zoom);
        setLocCenter(p.lat, p.lon, locState.zoom, { geocode: false });
    });
    const endDrag = () => {
        if (!drag) return;
        const moved = drag.moved;
        drag = null;
        map.classList.remove('is-dragging');
        if (moved) {
            if (locState.mode !== 'selected') {
                document.querySelector('input[name="loc-mode"][value="selected"]').checked = true;
                setLocMode('selected');
            }
            scheduleLocReverseGeocode();
        }
    };
    map.addEventListener('pointerup', endDrag);
    map.addEventListener('pointercancel', endDrag);
    map.addEventListener('wheel', (event) => {
        event.preventDefault();
        setLocCenter(locState.lat, locState.lon, locState.zoom + (event.deltaY < 0 ? 1 : -1), { geocode: false });
    }, { passive: false });
    map.addEventListener('keydown', (event) => {
        const step = 60;
        const c = locProject(locState.lat, locState.lon, locState.zoom);
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (moves[event.key]) {
            event.preventDefault();
            const p = locUnproject(c.x + moves[event.key][0], c.y + moves[event.key][1], locState.zoom);
            setLocCenter(p.lat, p.lon);
        } else if (event.key === '+' || event.key === '=') {
            setLocCenter(locState.lat, locState.lon, locState.zoom + 1, { geocode: false });
        } else if (event.key === '-') {
            setLocCenter(locState.lat, locState.lon, locState.zoom - 1, { geocode: false });
        }
    });

    document.getElementById('loc-zoom-in')?.addEventListener('click', () => setLocCenter(locState.lat, locState.lon, locState.zoom + 1, { geocode: false }));
    document.getElementById('loc-zoom-out')?.addEventListener('click', () => setLocCenter(locState.lat, locState.lon, locState.zoom - 1, { geocode: false }));
    document.getElementById('loc-locate-btn')?.addEventListener('click', locGoToDevice);

    let searchTimer = null;
    const input = document.getElementById('loc-search-input');
    input?.addEventListener('input', () => {
        clearTimeout(searchTimer);
        // Nominatim asks for at most one request per second.
        searchTimer = setTimeout(() => locSearch(input.value), 900);
    });
    document.getElementById('loc-search-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        clearTimeout(searchTimer);
        locSearch(input.value);
    });
    document.getElementById('loc-search-results')?.addEventListener('click', (event) => {
        const item = event.target.closest('.loc-search-item');
        if (!item) return;
        document.getElementById('loc-search-results').classList.add('hidden');
        document.querySelector('input[name="loc-mode"][value="selected"]').checked = true;
        setLocMode('selected');
        setLocCenter(Number(item.dataset.lat), Number(item.dataset.lon), 16, { geocode: false });
        const parts = String(item.dataset.address || '').split(',').map((part) => part.trim());
        setLocPlace(item.dataset.name, parts.slice(1, 4).join(', '), 'ready');
    });

    document.querySelectorAll('input[name="loc-mode"]').forEach((radio) => {
        radio.addEventListener('change', () => setLocMode(radio.value));
    });
    document.getElementById('loc-live-durations')?.addEventListener('click', (event) => {
        const chip = event.target.closest('.loc-chip');
        if (!chip) return;
        locState.liveMinutes = Number(chip.dataset.minutes) || 60;
        document.querySelectorAll('#loc-live-durations .loc-chip').forEach((el) => el.classList.toggle('active', el === chip));
    });
}

function resetLocationShareForm() {
    const input = document.getElementById('loc-search-input');
    if (input) input.value = '';
    document.getElementById('loc-search-results')?.classList.add('hidden');
    const selected = document.querySelector('input[name="loc-mode"][value="selected"]');
    if (selected) selected.checked = true;
    locState.mode = 'selected';
    document.getElementById('loc-live-durations')?.classList.add('hidden');
    const label = document.getElementById('loc-mode-label');
    if (label) label.textContent = 'Seçili konum';
}

function parseCoordinateInput(value) {
    const normalized = String(value || '').trim().replace(',', '.');
    if (!normalized) return null;
    const numericValue = Number(normalized);
    return Number.isFinite(numericValue) ? numericValue : Number.NaN;
}

function openLocationShareModal() {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }
    initLocationPicker();
    resetLocationShareForm();
    openModal('location-share-modal');
    requestAnimationFrame(() => {
        setLocCenter(locState.lat, locState.lon, locState.zoom);
    });
}

// Kept for the old "Cihazdan Al" entry point.
function fillCurrentLocationFields() {
    locGoToDevice();
}

function liveUntilLabel(until) {
    const date = new Date(until);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
}

async function createLocationShare() {
    const button = document.getElementById('create-location-share-btn');
    if (button) button.disabled = true;
    try {
        let lat = locState.lat;
        let lon = locState.lon;
        if (locState.mode === 'current' || locState.mode === 'live') {
            const position = await getDevicePosition().catch(() => null);
            if (!position) {
                showToast('Cihaz konumu alınamadı. "Seçili konum" ile haritadan paylaşabilirsin.', 'error');
                return;
            }
            lat = position.coords.latitude;
            lon = position.coords.longitude;
        }
        const live = locState.mode === 'live';
        const until = live ? new Date(Date.now() + locState.liveMinutes * 60000).toISOString() : null;
        const payload = {
            kind: 'location',
            shareId: generateStructuredShareId('location'),
            title: locState.mode === 'selected' ? (locState.place?.name || 'Konum') : (live ? 'Canlı konum' : 'Mevcut konum'),
            address: locState.mode === 'selected' ? (locState.place?.address || '') : '',
            note: '',
            latitude: Number(lat.toFixed(6)),
            longitude: Number(lon.toFixed(6)),
            mode: locState.mode,
            live,
            liveUntil: until
        };
        await sendStructuredShareMessage(payload);
        closeModal('location-share-modal');
        if (live) startLiveLocationUpdates(payload);
    } finally {
        if (button) button.disabled = false;
    }
}

// Live location: after sending, keep the card's coordinates fresh by editing the
// message while the app is open, until the chosen time runs out.
function startLiveLocationUpdates(payload) {
    stopLiveLocationUpdates();
    const conversationId = currentConversation?.id;
    if (!conversationId || !navigator?.geolocation) return;
    const state = { payload, conversationId, until: new Date(payload.liveUntil).getTime(), lastLat: payload.latitude, lastLon: payload.longitude, lastSent: Date.now(), messageId: null };
    activeLiveLocation = state;
    state.watchId = navigator.geolocation.watchPosition(async (position) => {
        if (activeLiveLocation !== state) return;
        if (Date.now() > state.until) {
            stopLiveLocationUpdates();
            return;
        }
        const { latitude, longitude } = position.coords;
        const movedMeters = Math.hypot((latitude - state.lastLat) * 111320, (longitude - state.lastLon) * 111320 * Math.cos(latitude * Math.PI / 180));
        if (movedMeters < 25 || Date.now() - state.lastSent < 60000) return;
        if (!state.messageId) {
            const el = [...document.querySelectorAll('.message.sent[data-structured-share-payload]')]
                .find((node) => String(node.dataset.structuredSharePayload || '').includes(payload.shareId));
            state.messageId = el?.dataset.messageId || null;
        }
        if (!state.messageId) return;
        const updated = { ...payload, latitude: Number(latitude.toFixed(6)), longitude: Number(longitude.toFixed(6)) };
        try {
            const token = await window.electronAPI.store.get('token');
            await fetch(`${API_URL}/chats/${state.conversationId}/messages/${state.messageId}`, {
                method: 'PUT',
                headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: buildStructuredShareContent(updated) })
            });
            state.lastLat = latitude;
            state.lastLon = longitude;
            state.lastSent = Date.now();
        } catch (error) {
            console.warn('Live location update failed:', error);
        }
    }, () => stopLiveLocationUpdates(), { enableHighAccuracy: true, maximumAge: 30000 });
    state.stopTimer = setTimeout(stopLiveLocationUpdates, Math.max(0, state.until - Date.now()));
}

function stopLiveLocationUpdates() {
    if (!activeLiveLocation) return;
    if (activeLiveLocation.watchId != null) navigator.geolocation.clearWatch(activeLiveLocation.watchId);
    clearTimeout(activeLiveLocation.stopTimer);
    activeLiveLocation = null;
}

function resetReminderShareForm() {
    const fields = ['reminder-share-title', 'reminder-share-target-at'];
    fields.forEach((id) => {
        const element = document.getElementById(id);
        if (element) element.value = '';
    });
    const group = document.querySelector('[data-preset-target="reminder-share"]');
    setActiveChip(group, group?.querySelector('[data-preset="in60"]'));
    applyWhenPreset('reminder-share', 'in60');
}

function openReminderShareModal() {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }
    resetReminderShareForm();
    openModal('reminder-share-modal');
}

async function createReminderShare() {
    syncWhenFields('reminder-share');
    const title = document.getElementById('reminder-share-title')?.value?.trim();
    const remindAt = document.getElementById('reminder-share-target-at')?.value;
    const note = document.getElementById('reminder-share-note')?.value?.trim();

    if (!title) {
        showToast('Hatirlatici basligi gerekli', 'error');
        return;
    }
    if (!remindAt) {
        showToast('Hatirlatma zamani secmelisiniz', 'error');
        return;
    }
    if (new Date(remindAt).getTime() <= Date.now()) {
        showToast('Gelecekte bir zaman secin', 'error');
        return;
    }

    const payload = {
        kind: 'reminder',
        shareId: generateStructuredShareId('reminder'),
        title,
        remindAt: new Date(remindAt).toISOString(),
        note
    };

    await sendStructuredShareMessage(payload);
    await createReminderFromPayload(payload, currentConversation?.id);
    await loadConversationDateShares();
    closeModal('reminder-share-modal');
}

function handleAttachmentAction(action) {
    switch (action) {
        case 'file':
            document.getElementById('file-input')?.click();
            break;
        case 'poll':
            openPollModal();
            break;
        case 'contact':
            openSharePicker('contact');
            break;
        case 'group':
            openSharePicker('group');
            break;
        case 'event':
            openEventShareModal();
            break;
        case 'date':
            openDateShareModal();
            break;
        case 'location':
            openLocationShareModal();
            break;
        case 'reminder':
            openReminderShareModal();
            break;
        default:
            break;
    }

    closeAttachmentMenu();
}

function toggleInfoPanel() {
    if (!currentConversation) return;
    
    const infoPanel = document.getElementById('info-panel');
    
    // If it's a group, open group info modal instead
    if (currentConversation.type === 'group') {
        openGroupInfo(currentConversation.id);
    } else {
        setInfoPanelVisibility(Boolean(infoPanel?.classList.contains('hidden')));
    }
}

function setInfoPanelVisibility(isVisible) {
    const infoPanel = document.getElementById('info-panel');
    if (!infoPanel) return;

    infoPanel.classList.toggle('hidden', !isVisible);
    updatePanelResizeHandleState();

    if (isVisible) {
        applyPanelWidths();
        updateInfoPanel();
    }
}

// Update info panel content
function updateInfoPanel() {
    if (!currentConversation) return;
    
    const otherUser = currentConversation.otherUser;
    if (!otherUser) return;
    
    // Update avatar and name
    const infoAvatar = document.getElementById('info-avatar');
    const infoName = document.getElementById('info-name');
    const infoStatus = document.getElementById('info-status');
    
    if (infoAvatar) infoAvatar.src = getAvatarUrl(otherUser.avatarUrl || otherUser.avatar_url);
    if (infoName) infoName.textContent = otherUser.displayName || otherUser.display_name || otherUser.username || 'Kullanıcı';
    const infoUsername = document.getElementById('info-username');
    if (infoUsername) infoUsername.textContent = otherUser.username ? `@${otherUser.username}` : '';
    if (infoStatus) {
        const online = otherUser.status === 'online';
        infoStatus.textContent = online
            ? 'Çevrimiçi'
            : `Son görülme: ${formatTime(otherUser.lastSeen || otherUser.last_seen)}`;
        infoStatus.classList.toggle('is-online', online);
    }
    updateInfoMuteLabels();
    
    // Load media and files
    loadConversationMedia();
    loadConversationDateShares();
    loadPinnedMessages();
    loadStarredMessages();
}

async function loadConversationDateShares(conversationId = currentConversation?.id, listId = 'info-dates-list') {
    if (!conversationId) return;
    const list = document.getElementById(listId);
    if (!list) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${conversationId}/messages?limit=100`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        const messages = Array.isArray(data.data) ? data.data : [];
        const dateMessages = messages
            .map((message) => ({
                message,
                payload: getStructuredSharePayload(message)
            }))
            .filter((entry) => ['date', 'reminder'].includes(entry.payload?.kind))
            .sort((a, b) => new Date(getScheduleShareTimestamp(a.payload)) - new Date(getScheduleShareTimestamp(b.payload)));

        if (dateMessages.length === 0) {
            list.innerHTML = '<p class="empty-text">Henüz takvim veya hatirlatici paylasimi yok</p>';
            return;
        }

        list.innerHTML = dateMessages.map(({ message, payload }) => {
            const reminderCreated = hasReminderForShare(payload.shareId);
            const labels = getReminderActionLabels(payload);
            const shareLabel = payload.kind === 'reminder' ? 'Hatirlatici' : 'Tarih';
            return `
                <div class="info-date-item${payload.kind === 'reminder' ? ' reminder' : ''}" data-message-id="${message.id}">
                    <div class="info-date-main">
                        <div class="info-date-title">${escapeHtml(payload.title || shareLabel)}</div>
                        <div class="info-date-subtitle">${escapeHtml(`${shareLabel} • ${formatDateTimeLabel(getScheduleShareTimestamp(payload), { includeWeekday: true })}`)}</div>
                        ${payload.note ? `<div class="info-date-note">${escapeHtml(payload.note)}</div>` : ''}
                    </div>
                    <button
                        class="btn btn-sm ${reminderCreated ? 'btn-secondary' : 'btn-primary'} info-date-reminder-btn"
                        data-reminder-share-id="${escapeHtml(payload.shareId)}"
                        data-share-payload="${escapeHtml(encodeSharePayloadForAttribute(payload))}"
                        data-reminder-label-idle="${escapeHtml(labels.idle)}"
                        data-reminder-label-ready="${escapeHtml(labels.ready)}"
                        ${reminderCreated ? 'disabled' : ''}
                    >${reminderCreated ? labels.ready : labels.idle}</button>
                </div>
            `;
        }).join('');
    } catch (error) {
        console.error('Load date shares error:', error);
        list.innerHTML = '<p class="empty-text">Tarihler yüklenemedi</p>';
    }
}

async function markAnnouncementRead(announcementId) {
    try {
        const token = await window.electronAPI.store.get('token');
        if (!token) return;
        await fetch(`${API_URL}/users/me/announcements/${announcementId}/read`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
    } catch (error) {
        console.error('Mark announcement read error:', error);
    }
}

// Search messages in info panel
async function searchMessagesInPanel(query) {
    if (!query || !currentConversation) return;
    
    const resultsContainer = document.getElementById('info-search-results');
    if (!resultsContainer) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/search?q=${encodeURIComponent(query)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success && data.data?.length > 0) {
            resultsContainer.classList.remove('hidden');
            resultsContainer.innerHTML = data.data.map(msg => `
                <div class="info-search-result" data-message-id="${msg.id}">
                    <div class="info-search-result-text">${msg.content}</div>
                    <div class="info-search-result-date">${formatTime(msg.createdAt || msg.created_at)}</div>
                </div>
            `).join('');
            
            // Add click handlers to scroll to message
            resultsContainer.querySelectorAll('.info-search-result').forEach(el => {
                el.addEventListener('click', () => scrollToMessage(el.dataset.messageId));
            });
        } else {
            resultsContainer.classList.remove('hidden');
            resultsContainer.innerHTML = '<p class="empty-text">Sonuç bulunamadı</p>';
        }
    } catch (error) {
        console.error('Error searching messages:', error);
    }
}

// Load conversation media
async function loadConversationMedia() {
    if (!currentConversation) return;
    
    const mediaGrid = document.getElementById('info-media-grid');
    const filesList = document.getElementById('info-files-list');
    const linksList = document.getElementById('info-links-list');
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/media`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Render media
            if (mediaGrid && data.media?.length > 0) {
                mediaGrid.innerHTML = data.media.map(item => `
                    <div class="media-grid-item" data-url="${normalizeMediaUrl(item.url)}">
                        ${item.type === 'video' 
                            ? `<video src="${normalizeMediaUrl(item.url)}"></video>` 
                            : `<img src="${normalizeMediaUrl(item.url)}" alt="">`}
                    </div>
                `).join('');
            }
            
            // Render files
            if (filesList && data.files?.length > 0) {
                filesList.innerHTML = data.files.map(file => `
                    <div class="file-item" data-url="${normalizeMediaUrl(file.url)}">
                        <div class="file-item-icon">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                                <polyline points="14 2 14 8 20 8"/>
                            </svg>
                        </div>
                        <div class="file-item-info">
                            <div class="file-item-name">${file.name}</div>
                            <div class="file-item-size">${formatFileSize(file.size)}</div>
                        </div>
                    </div>
                `).join('');
            }
            
            // Render links
            if (linksList && data.links?.length > 0) {
                linksList.innerHTML = data.links.map(link => `
                    <a href="${link.url}" target="_blank" rel="noopener noreferrer" class="link-item external-link" data-url="${link.url}">
                        <div class="link-item-icon">
                            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                            </svg>
                        </div>
                        <div class="link-item-info">
                            <div class="link-item-url">${link.url}</div>
                            <div class="link-item-title">${link.title || ''}</div>
                        </div>
                    </a>
                `).join('');
            }
        }
    } catch (error) {
        console.error('Error loading conversation media:', error);
    }
}

function searchConversations(query) {
    const items = document.querySelectorAll('.chat-item');
    items.forEach(item => {
        const name = item.querySelector('.chat-item-name')?.textContent.toLowerCase();
        item.style.display = name?.includes(query.toLowerCase()) ? 'flex' : 'none';
    });
}

// Change current user's status
async function changeUserStatus(status) {
    try {
        const token = await window.electronAPI.store.get('token');
        
        const response = await fetch(`${API_URL}/users/me/status`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ status })
        });
        
        const data = await response.json();
        
        if (data.success) {
            // Update local user status
            currentUser.status = status;
            await window.electronAPI.store.set('user', currentUser);
            await window.electronAPI.store.set('preferredStatus', status);
            window.refreshServerMembers?.();
            
            // Update UI
            const statusIndicator = document.getElementById('user-status-indicator');
            const statusText = document.getElementById('user-status-text');
            
            if (statusIndicator) {
                statusIndicator.className = `status-indicator ${status}`;
            }
            
            const statusLabels = {
                online: 'Çevrimiçi',
                away: 'Uzakta',
                busy: 'Rahatsız Etmeyin',
                offline: 'Görünmez'
            };
            
            if (statusText) {
                statusText.textContent = statusLabels[status] || 'Çevrimiçi';
            }
            
            // Notify via socket
            window.socketManager.updateStatus(status);
            
            console.log('Status updated to:', status);
        } else {
            console.error('Failed to update status:', data.message);
        }
    } catch (error) {
        console.error('Change status error:', error);
    }
}

function updateUserStatus(userId, status) {
    const friend = friendsCache?.find(f => String(f.id) === String(userId));
    if (friend) {
        friend.status = status;
    }

    // Update in chat list
    document.querySelectorAll('.chat-item').forEach(item => {
        const indicator = item.querySelector('.status-indicator');
        if (indicator && item.dataset.userId == userId) {
            indicator.className = `status-indicator ${status}`;
        }
    });
    
    // Update in friends list
    document.querySelectorAll('.friend-item').forEach(item => {
        const indicator = item.querySelector('.status-indicator');
        if (indicator && item.dataset.userId == userId) {
            indicator.className = `status-indicator ${status}`;
        }
    });

    // Update in chat header if current conversation
    if (currentConversation) {
        const otherUser = currentConversation.members?.find(m => m.userId == userId || m.user_id == userId);
        if (otherUser) {
            updateChatHeader();
        }
    }
}

// ---- Voice note recording ------------------------------------------------
// While recording, the input turns into a bar: live waveform, timer,
// pause/resume, discard and send (WhatsApp/Discord style).
let voiceNoteCancelled = false;
let voiceNotePausedMs = 0;
let voiceNotePausedAt = null;
let voiceNoteAudioContext = null;
let voiceNoteAnalyser = null;
let voiceNoteWaveTimer = null;
const voiceNoteLevels = [];

async function toggleVoiceNoteRecording() {
    if (!currentConversation) {
        showToast('Önce bir sohbet seçin', 'warning');
        return;
    }

    if (isVoiceRecording && voiceRecorder) {
        finishVoiceNote(true);
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        voiceRecorder = new MediaRecorder(stream);
        voiceRecordingChunks = [];
        isVoiceRecording = true;
        voiceNoteCancelled = false;
        voiceNotePausedMs = 0;
        voiceNotePausedAt = null;
        voiceRecordingStartedAt = Date.now();
        voiceNoteLevels.length = 0;
        startVoiceNoteWaveform(stream);
        updateVoiceNoteUI(true);

        voiceRecorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) {
                voiceRecordingChunks.push(event.data);
            }
        };

        voiceRecorder.onstop = async () => {
            isVoiceRecording = false;
            voiceRecorder = null;
            stopVoiceNoteWaveform();
            updateVoiceNoteUI(false);
            stream.getTracks().forEach(track => track.stop());

            const chunks = voiceRecordingChunks;
            voiceRecordingChunks = [];
            if (voiceNoteCancelled || !chunks.length) return;
            const blob = new Blob(chunks, { type: 'audio/webm' });
            const file = new File([blob], `voice-note-${Date.now()}.webm`, { type: 'audio/webm' });
            await uploadAndSendFile(file);
        };

        voiceRecorder.start(250);
    } catch (error) {
        console.error('Voice note error:', error);
        showToast('Mikrofon erişimi sağlanamadı', 'error');
        updateVoiceNoteUI(false);
    }
}

function finishVoiceNote(send) {
    if (!voiceRecorder) return;
    voiceNoteCancelled = !send;
    if (voiceRecorder.state === 'paused') voiceRecorder.resume();
    voiceRecorder.stop();
}

function toggleVoiceNotePause() {
    if (!voiceRecorder) return;
    if (voiceRecorder.state === 'recording') {
        voiceRecorder.pause();
        voiceNotePausedAt = Date.now();
    } else if (voiceRecorder.state === 'paused') {
        voiceRecorder.resume();
        if (voiceNotePausedAt) voiceNotePausedMs += Date.now() - voiceNotePausedAt;
        voiceNotePausedAt = null;
    }
    document.getElementById('voice-note-bar')?.classList.toggle('is-paused', voiceRecorder.state === 'paused');
    const pauseBtn = document.getElementById('voice-note-pause');
    if (pauseBtn) {
        const paused = voiceRecorder.state === 'paused';
        pauseBtn.title = paused ? 'Devam et' : 'Duraklat';
        pauseBtn.setAttribute('aria-label', pauseBtn.title);
    }
}

function voiceNoteElapsedSeconds() {
    if (!voiceRecordingStartedAt) return 0;
    const pausedNow = voiceNotePausedAt ? Date.now() - voiceNotePausedAt : 0;
    return Math.max(0, Math.floor((Date.now() - voiceRecordingStartedAt - voiceNotePausedMs - pausedNow) / 1000));
}

function startVoiceNoteWaveform(stream) {
    try {
        voiceNoteAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        const source = voiceNoteAudioContext.createMediaStreamSource(stream);
        voiceNoteAnalyser = voiceNoteAudioContext.createAnalyser();
        voiceNoteAnalyser.fftSize = 512;
        source.connect(voiceNoteAnalyser);
        const data = new Uint8Array(voiceNoteAnalyser.fftSize);
        voiceNoteWaveTimer = setInterval(() => {
            if (voiceRecorder?.state === 'paused') return;
            voiceNoteAnalyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let k = 0; k < data.length; k++) {
                const v = (data[k] - 128) / 128;
                sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            voiceNoteLevels.push(Math.min(1, rms * 4.5));
            if (voiceNoteLevels.length > 400) voiceNoteLevels.shift();
            renderVoiceNoteWave();
        }, 120);
    } catch (error) {
        console.warn('Voice note waveform unavailable:', error);
    }
}

function stopVoiceNoteWaveform() {
    if (voiceNoteWaveTimer) clearInterval(voiceNoteWaveTimer);
    voiceNoteWaveTimer = null;
    voiceNoteAnalyser = null;
    voiceNoteAudioContext?.close().catch(() => {});
    voiceNoteAudioContext = null;
}

function renderVoiceNoteWave() {
    const wave = document.getElementById('voice-note-wave');
    if (!wave) return;
    const barSlot = 7; // 3px bar + 4px gap
    const count = Math.max(8, Math.floor(wave.clientWidth / barSlot));
    const recent = voiceNoteLevels.slice(-count);
    const padded = new Array(Math.max(0, count - recent.length)).fill(0).concat(recent);
    if (wave.childElementCount !== count) {
        wave.innerHTML = '<span></span>'.repeat(count);
    }
    const bars = wave.children;
    for (let k = 0; k < count; k++) {
        const level = padded[k];
        bars[k].style.height = `${Math.max(12, Math.round(level * 100))}%`;
        bars[k].classList.toggle('is-quiet', level < 0.04);
    }
}

function updateVoiceNoteUI(recording) {
    const btn = document.getElementById('voice-note-btn');
    const input = document.getElementById('message-input');
    const bar = document.getElementById('voice-note-bar');
    const shell = document.querySelector('.chat-input-area .chat-input-shell');
    const timer = document.getElementById('voice-note-bar-time');
    if (btn) btn.classList.toggle('recording', recording);
    bar?.classList.toggle('hidden', !recording);
    bar?.classList.remove('is-paused');
    shell?.classList.toggle('hidden', recording);
    document.getElementById('voice-note-status')?.classList.add('hidden');
    if (input) input.placeholder = 'Mesaj yazın...';

    if (!recording) {
        voiceRecordingStartedAt = null;
        if (voiceRecordingTimer) {
            clearInterval(voiceRecordingTimer);
            voiceRecordingTimer = null;
        }
        if (timer) timer.textContent = '00:00';
        const wave = document.getElementById('voice-note-wave');
        if (wave) wave.innerHTML = '';
        input?.focus();
        return;
    }

    const syncTimer = () => {
        if (!timer) return;
        const elapsed = voiceNoteElapsedSeconds();
        timer.textContent = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
    };
    syncTimer();
    renderVoiceNoteWave();
    if (voiceRecordingTimer) clearInterval(voiceRecordingTimer);
    voiceRecordingTimer = setInterval(syncTimer, 250);
}

function updateMessageInUI(message) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${message.id}"]`);
    if (msgElement) {
        const content = msgElement.querySelector('.message-content');
        if (content) {
            content.innerHTML = formatMessageContent(message.content);
        }
        const edited = msgElement.querySelector('.message-edited');
        if (!edited) {
            const meta = msgElement.querySelector('.message-meta');
            if (meta) {
                meta.insertAdjacentHTML('afterbegin', '<span class="message-edited">düzenlendi</span>');
            }
        }
    }
}

function removeMessageFromUI(messageId) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (msgElement) {
        msgElement.remove();
    }
}

async function loadPinnedMessages() {
    if (!currentConversation) return;
    const list = document.getElementById('info-pinned-list');
    if (!list) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/pinned`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success && data.data?.length) {
            list.innerHTML = data.data.map(item => `
                <div class="pinned-item" data-message-id="${item.id}">
                    <div class="pinned-text">${escapeHtml(getMessagePreviewText(item, { emptyFallback: '' }))}</div>
                    <div class="pinned-meta">${escapeHtml(item.senderName || '')}</div>
                </div>
            `).join('');
            list.querySelectorAll('.pinned-item').forEach(el => {
                el.addEventListener('click', () => scrollToMessage(el.dataset.messageId));
            });
        } else {
            list.innerHTML = '<p class="empty-text">Henüz sabitlenmiş mesaj yok</p>';
        }
    } catch (error) {
        console.error('Load pinned error:', error);
    }
}

async function loadStarredMessages() {
    if (!currentConversation) return;
    const list = document.getElementById('info-starred-list');
    if (!list) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/starred`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success && data.data?.length) {
            list.innerHTML = data.data.map(item => `
                <div class="starred-item" data-message-id="${item.id}">
                    <div class="starred-text">${escapeHtml(getMessagePreviewText(item, { emptyFallback: '' }))}</div>
                </div>
            `).join('');
            list.querySelectorAll('.starred-item').forEach(el => {
                el.addEventListener('click', () => scrollToMessage(el.dataset.messageId));
            });
        } else {
            list.innerHTML = '<p class="empty-text">Henüz yıldızlı mesaj yok</p>';
        }
    } catch (error) {
        console.error('Load starred error:', error);
    }
}

function markMessageDeleted(messageId, deletedAt) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (!msgElement) return;
    msgElement.remove();
}

function restoreMessageContent(messageId, content) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (!msgElement) return;
    msgElement.dataset.isDeleted = 'false';
    msgElement.classList.remove('deleted');
    const bubble = msgElement.querySelector('.message-bubble');
    if (bubble) {
        bubble.innerHTML = `
            <div class="message-content">${formatMessageContent(content)}</div>
            <div class="message-meta">
                <span class="message-time">${formatTime(new Date())}</span>
            </div>
        `;
    }
}

// ---- Gizli (tek görüntülemelik) mesaj ----

// Alıcı: gizli mesaj geldi
function handleSecretReceive(data) {
    if (!data || !data.secretId) return;
    secretMessageStore.set(data.secretId, {
        text: data.text || '',
        durationSeconds: Number(data.durationSeconds) || 10,
        conversationId: data.conversationId,
        viewed: false
    });

    // Aktif sohbet bu değilse sadece bildirim göster
    if (!idsMatch(data.conversationId, currentConversation?.id)) {
        showToast(`${data.senderName || 'Biri'} size gizli bir mesaj gönderdi`, 'info');
        return;
    }
    renderSecretBubble(data, false);
    scrollToBottom();
}

// Gönderen: gizli mesaj karşı tarafa iletildi
function handleSecretSent(data) {
    if (!data || !data.secretId) return;
    // Gönderen tarafında da süreyi sakla (görüldü sonrası imha zamanlaması için)
    secretMessageStore.set(data.secretId, {
        text: '',
        durationSeconds: Number(data.durationSeconds) || 10,
        conversationId: data.conversationId,
        viewed: false
    });
    if (!idsMatch(data.conversationId, currentConversation?.id)) {
        showToast('Gizli mesaj gönderildi', 'success');
        return;
    }
    renderSecretBubble({ ...data, senderName: '' }, true);
    scrollToBottom();
}

// Gönderen: alıcı gizli mesajı görüntüledi
function handleSecretViewed(data) {
    if (!data || !data.secretId) return;
    const el = chatMessages?.querySelector(`[data-secret-id="${data.secretId}"]`);
    if (!el) return;
    // Sadece gönderen tarafındaki (sent) baloncuk için "görüldü" ve otomatik silme
    if (!el.classList.contains('sent')) return;
    const statusEl = el.querySelector('.secret-status');
    if (statusEl) statusEl.textContent = 'Görüldü — imha ediliyor';
    const stored = secretMessageStore.get(data.secretId);
    const duration = (stored?.durationSeconds || 10) * 1000;
    scheduleSecretRemoval(data.secretId, duration);
}

function renderSecretBubble(data, isSent) {
    if (!chatMessages) return;
    if (chatMessages.querySelector(`[data-secret-id="${data.secretId}"]`)) return;

    const wrapper = document.createElement('div');
    wrapper.className = `message ${isSent ? 'sent' : 'received'} message-secret`;
    wrapper.dataset.secretId = data.secretId;

    if (isSent) {
        wrapper.innerHTML = `
            <div class="message-bubble message-secret-bubble">
                <div class="secret-header">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                        <path d="M12 3l8 4v5c0 5-3.5 9.5-8 10-4.5-.5-8-5-8-10V7l8-4z"/>
                    </svg>
                    <span>Gizli mesaj</span>
                </div>
                <div class="secret-status">Gönderildi — henüz görülmedi</div>
                <div class="message-meta">
                    <span class="message-time">${formatTime(new Date())}</span>
                </div>
            </div>
        `;
    } else {
        wrapper.innerHTML = `
            <div class="message-bubble message-secret-bubble">
                <div class="secret-header">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
                        <path d="M12 3l8 4v5c0 5-3.5 9.5-8 10-4.5-.5-8-5-8-10V7l8-4z"/>
                    </svg>
                    <span>Gizli mesaj</span>
                </div>
                <button type="button" class="secret-reveal-btn" data-secret-reveal="${data.secretId}">
                    Görüntülemek için dokun (tek seferlik)
                </button>
                <div class="secret-status">${escapeHtml(data.senderName || '')}</div>
                <div class="message-meta">
                    <span class="message-time">${formatTime(new Date())}</span>
                </div>
            </div>
        `;
    }
    chatMessages.appendChild(wrapper);
}

function revealSecretMessage(secretId) {
    const stored = secretMessageStore.get(secretId);
    const el = chatMessages?.querySelector(`[data-secret-id="${secretId}"]`);
    if (!stored || !el || stored.viewed) return;
    stored.viewed = true;

    const bubble = el.querySelector('.message-secret-bubble');
    if (bubble) {
        const revealBtn = bubble.querySelector('.secret-reveal-btn');
        if (revealBtn) revealBtn.remove();
        const contentEl = document.createElement('div');
        contentEl.className = 'message-content secret-revealed';
        contentEl.innerHTML = formatMessageContent(stored.text);
        const statusEl = bubble.querySelector('.secret-status');
        bubble.insertBefore(contentEl, statusEl || null);
        if (statusEl) statusEl.textContent = `${stored.durationSeconds} sn sonra silinecek`;
    }

    // Gönderene "görüldü" bildir
    window.socketManager?.viewSecretMessage(secretId, stored.conversationId);

    // Metni bellekten hemen temizle (yeniden görüntülenemez)
    stored.text = '';
    scheduleSecretRemoval(secretId, stored.durationSeconds * 1000);
}

function scheduleSecretRemoval(secretId, delayMs) {
    if (secretMessageTimers.has(secretId)) return;
    const timer = setTimeout(() => {
        const el = chatMessages?.querySelector(`[data-secret-id="${secretId}"]`);
        if (el) el.remove();
        secretMessageStore.delete(secretId);
        secretMessageTimers.delete(secretId);
    }, Math.max(1000, delayMs || 10000));
    secretMessageTimers.set(secretId, timer);
}

function updateMessageStatus(messageId, status) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (msgElement) {
        const statusElement = msgElement.querySelector('.message-status');
        if (statusElement) {
            const normalizedStatus = String(status || '').toLowerCase();
            const isRead = normalizedStatus === 'read' || normalizedStatus === 'görüldü' || normalizedStatus === 'goruldu';
            statusElement.classList.remove('sent', 'read');
            msgElement.dataset.messageStatus = isRead ? 'read' : 'sent';
            if (isRead) {
                statusElement.textContent = 'Görüldü';
                statusElement.classList.add('read');
            } else {
                statusElement.textContent = 'Gönderildi';
                statusElement.classList.add('sent');
            }
        }
    }
}

function updateConversationPreview(conversationId, message, incrementUnread = true) {
    console.log('updateConversationPreview called:', conversationId, message);
    const conversationKey = String(conversationId);
    const isActiveConversation = idsMatch(currentConversation?.id, conversationId);
    const isIncomingUnread = incrementUnread && !idsMatch(getMessageSenderId(message), currentUser?.id) && !isActiveConversation;

    conversations = conversations.map((conversation) => {
        if (String(conversation.id) !== conversationKey) return conversation;
        return {
            ...conversation,
            lastMessage: message,
            lastMessageAt: message.createdAt || message.created_at || conversation.lastMessageAt,
            unreadCount: isIncomingUnread
                ? (Number(conversation.unreadCount || conversation.unread_count || 0) + 1)
                : (isActiveConversation ? 0 : Number(conversation.unreadCount || conversation.unread_count || 0)),
            unread_count: isIncomingUnread
                ? (Number(conversation.unreadCount || conversation.unread_count || 0) + 1)
                : (isActiveConversation ? 0 : Number(conversation.unreadCount || conversation.unread_count || 0))
        };
    });
    
    // conversationId string veya number olabilir, her ikisini de dene
    let convElement = document.querySelector(`[data-conversation-id="${conversationId}"]`);
    if (!convElement) {
        convElement = document.querySelector(`[data-conversation-id="${String(conversationId)}"]`);
    }
    if (!convElement) {
        convElement = document.querySelector(`[data-conversation-id="${parseInt(conversationId)}"]`);
    }
    
    console.log('Found conversation element:', convElement);
    
    if (convElement) {
        // Update message preview
        const preview = convElement.querySelector('.chat-item-message');
        const time = convElement.querySelector('.chat-item-time');
        console.log('Preview element:', preview, 'Time element:', time);
        
        if (preview) {
            const newContent = getMessagePreviewText(message);
            console.log('Setting preview to:', newContent);
            preview.textContent = newContent;
        }
        if (time) {
            time.textContent = formatTime(message.createdAt || message.created_at);
        }
        
        // Update unread badge
        if (isIncomingUnread) {
            let unreadBadge = convElement.querySelector('.chat-item-unread');
            if (unreadBadge) {
                const currentCount = parseInt(unreadBadge.textContent) || 0;
                unreadBadge.textContent = currentCount + 1;
            } else {
                // Create new badge
                const previewDiv = convElement.querySelector('.chat-item-preview');
                if (previewDiv) {
                    const badge = document.createElement('span');
                    badge.className = 'chat-item-unread';
                    badge.textContent = '1';
                    previewDiv.appendChild(badge);
                }
            }
            
            // Add flash animation for new message
            convElement.classList.add('new-message-flash');
            setTimeout(() => convElement.classList.remove('new-message-flash'), 2000);
        }
        
        // Move conversation to top
        const parent = convElement.parentElement;
        if (parent && parent.firstChild !== convElement) {
            parent.insertBefore(convElement, parent.firstChild);
        }
    } else {
        console.log('Conversation element not found! All conversation IDs:', 
            Array.from(document.querySelectorAll('[data-conversation-id]')).map(el => el.dataset.conversationId));
    }
}

function getMessageTypeText(messageType) {
    const types = {
        image: '📷 Fotoğraf',
        video: '🎥 Video',
        audio: '🎵 Ses',
        file: '📎 Dosya',
        sticker: '🎭 Sticker',
        gif: '🎬 GIF',
        poll: '📊 Anket',
        contact_share: '👤 Kişi paylaştı',
        group_share: '👥 Grup paylaştı',
        event_share: '🗓️ Etkinlik paylaştı',
        date_share: '⏰ Tarih paylaştı',
        location_share: '📍 Konum paylasti',
        reminder_share: '⏰ Hatirlatici paylasti'
    };
    return types[messageType] || 'Mesaj';
}

function showMessageContextMenu(event, messageId, isSent) {
    event.preventDefault();
    
    const contextMenu = document.getElementById('context-menu');
    if (!contextMenu) return;

    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    const isPinned = msgElement?.dataset.isPinned === 'true';
    const isStarred = msgElement?.dataset.isStarred === 'true';
    const isDeleted = msgElement?.dataset.isDeleted === 'true';
    const deletedAt = msgElement?.dataset.deletedAt;
    const allowUndo = isDeleted && canUndoMessage({ id: messageId }, deletedAt);

    const menuItems = [
        { icon: 'reply', text: 'Yanıtla', action: `replyToMessage('${messageId}')` },
        { icon: 'forward', text: 'İlet', action: `forwardMessage('${messageId}')` },
        { icon: 'copy', text: 'Kopyala', action: `copyMessage('${messageId}')` },
        { icon: 'reaction', text: 'Tepki Ekle', action: `showReactionPicker('${messageId}')` },
        { icon: 'pin', text: isPinned ? 'Sabitlemeyi Kaldır' : 'Sabitle', action: `togglePinMessage('${messageId}', ${!isPinned})` },
        { icon: 'star', text: isStarred ? 'Yıldızı Kaldır' : 'Yıldızla', action: `toggleStarMessage('${messageId}', ${!isStarred})` }
    ];

    if (allowUndo) {
        menuItems.push({ icon: 'undo', text: 'Geri Al', action: `undoDeleteMessage('${messageId}')` });
    }

    if (isSent && !isDeleted) {
        menuItems.push({ icon: 'edit', text: 'Düzenle', action: `editMessage('${messageId}')` });
        menuItems.push({ icon: 'delete', text: 'Sil', action: `deleteMessage('${messageId}')`, danger: true });
    }

    contextMenu.innerHTML = `
        <ul class="context-menu-list">
            ${menuItems.map(item => `
                <li class="context-menu-item${item.danger ? ' danger' : ''}" onclick="${item.action}">
                    ${item.text}
                </li>
            `).join('')}
        </ul>
    `;

    // Position context menu within viewport
    contextMenu.classList.remove('hidden');
    
    const menuRect = contextMenu.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    
    let left = event.pageX;
    let top = event.pageY;
    
    // Check right edge
    if (left + menuRect.width > viewportWidth - 10) {
        left = viewportWidth - menuRect.width - 10;
    }
    
    // Check bottom edge
    if (top + menuRect.height > viewportHeight - 10) {
        top = viewportHeight - menuRect.height - 10;
    }
    
    // Ensure not negative
    left = Math.max(10, left);
    top = Math.max(10, top);
    
    contextMenu.style.left = left + 'px';
    contextMenu.style.top = top + 'px';
}

function toggleReaction(messageId, emoji) {
    // Check if already reacted
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    const reaction = msgElement?.querySelector(`.reaction[data-emoji="${emoji}"]`);
    
    if (reaction?.classList.contains('reacted')) {
        window.socketManager.removeReaction(messageId, emoji);
    } else {
        window.socketManager.addReaction(messageId, emoji);
    }
}

async function handleIncomingCall(data) {
    const prefs = getNotificationPrefs();
    const allowSystem = !prefs.globalMute && prefs.notifySystem && !isDndActive(prefs);

    if (allowSystem && prefs.desktopNotifications) {
        // Show incoming call notification
        window.electronAPI.notify({
            title: 'Gelen Arama',
            body: `${data.caller.displayName} arıyor...`,
            data: { callId: data.callId }
        });
    }

    // The running conversation goes first; the caller hears it ringing until it times out.
    if (window.callDock.isBusy()) {
        showToast(`${escapeHtml(data.caller?.displayName || 'Biri')} seni arıyor. Şu an başka bir aramadasın.`, 'info');
        return;
    }
    await window.electronAPI.store.set('incomingCall', data);
    window.callDock.open();
}

// Show context menu for chat items
function showChatContextMenu(e, chatItem, isGroup = false) {
    const contextMenu = document.getElementById('context-menu');
    if (!contextMenu) return;

    const conversationId = chatItem.dataset.conversationId;
    const conversation = conversations.find(c => c.id == conversationId);
    const fallbackUserId = chatItem.dataset.userId;
    const isMuted = conversation?.isMuted ?? conversation?.is_muted;
    const muteLabel = isMuted ? 'Bildirimleri Aç' : 'Bildirimleri Kapat';
    
    let menuItems = '';
    
    if (isGroup) {
        // Grup menüsü
        menuItems = `
            <li class="context-menu-item" data-action="open" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                Sohbeti Aç
            </li>
            <li class="context-menu-item" data-action="mute" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M11 5L6 9H2v6h4l5 4V5z"/>
                    <line x1="23" y1="9" x2="17" y2="15"/>
                    <line x1="17" y1="9" x2="23" y2="15"/>
                </svg>
                ${muteLabel}
            </li>
            <li class="context-menu-item" data-action="wallpaper" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                    <circle cx="8.5" cy="8.5" r="1.5"/>
                    <path d="M21 15l-5-5L5 21"/>
                </svg>
                Arka Planı Değiştir
            </li>
            <li class="context-menu-item" data-action="wallpaper-clear" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M3 3l18 18"/>
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                </svg>
                Arka Planı Sıfırla
            </li>
            <li class="context-menu-divider"></li>
            <li class="context-menu-item danger" data-action="leave" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                    <polyline points="16 17 21 12 16 7"/>
                    <line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
                Gruptan Ayrıl
            </li>
        `;
    } else {
        // Özel sohbet menüsü
        const otherUserId = conversation?.otherUser?.id || fallbackUserId;
        menuItems = `
            <li class="context-menu-item" data-action="open" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                Sohbeti Aç
            </li>
            <li class="context-menu-item" data-action="profile" data-id="${otherUserId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                    <circle cx="12" cy="7" r="4"/>
                </svg>
                Profili Görüntüle
            </li>
            <li class="context-menu-item" data-action="mute" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M11 5L6 9H2v6h4l5 4V5z"/>
                    <line x1="23" y1="9" x2="17" y2="15"/>
                    <line x1="17" y1="9" x2="23" y2="15"/>
                </svg>
                ${muteLabel}
            </li>
            <li class="context-menu-item" data-action="wallpaper" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                    <circle cx="8.5" cy="8.5" r="1.5"/>
                    <path d="M21 15l-5-5L5 21"/>
                </svg>
                Arka Planı Değiştir
            </li>
            <li class="context-menu-item" data-action="wallpaper-clear" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M3 3l18 18"/>
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
                </svg>
                Arka Planı Sıfırla
            </li>
            <li class="context-menu-divider"></li>
            <li class="context-menu-item danger" data-action="remove-friend" data-id="${otherUserId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                    <circle cx="8.5" cy="7" r="4"/>
                    <line x1="18" y1="8" x2="23" y2="13"/>
                    <line x1="23" y1="8" x2="18" y2="13"/>
                </svg>
                Arkadaşlıktan Çıkar
            </li>
            <li class="context-menu-item danger" data-action="block" data-id="${otherUserId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <circle cx="12" cy="12" r="10"/>
                    <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                </svg>
                Kullanıcıyı Engelle
            </li>
            <li class="context-menu-item danger" data-action="delete" data-id="${conversationId}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                    <polyline points="3 6 5 6 21 6"/>
                    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
                Sohbeti Sil
            </li>
        `;
    }

    contextMenu.querySelector('.context-menu-list').innerHTML = menuItems;
    
    // Position menu
    const menuWidth = 200;
    const menuHeight = 320;
    let x = e.clientX;
    let y = e.clientY;
    
    if (x + menuWidth > window.innerWidth) x = window.innerWidth - menuWidth - 10;
    if (y + menuHeight > window.innerHeight) y = window.innerHeight - menuHeight - 10;
    
    contextMenu.style.left = x + 'px';
    contextMenu.style.top = y + 'px';
    contextMenu.classList.remove('hidden');

    // Add click handlers
    contextMenu.querySelectorAll('.context-menu-item').forEach(item => {
        item.onclick = () => handleChatContextAction(item.dataset.action, item.dataset.id, item.dataset.contactId);
    });
}

// Handle context menu actions
async function handleChatContextAction(action, id, contactId) {
    const contextMenu = document.getElementById('context-menu');
    contextMenu?.classList.add('hidden');
    
    switch (action) {
        case 'open':
            openConversation(id);
            break;
        case 'start-chat':
            if (id) startChatWithUser(id);
            break;
        case 'profile':
            if (id) viewUserProfile(id);
            break;
        case 'mute':
            if (id) {
                const conv = conversations.find(c => c.id == id);
                const currentlyMuted = conv?.isMuted ?? conv?.is_muted;
                await toggleConversationMute(id, !currentlyMuted);
            }
            break;
        case 'wallpaper':
            if (id) openChatWallpaperPicker(id);
            break;
        case 'wallpaper-clear':
            if (id) await clearConversationWallpaper(id);
            break;
        case 'remove-friend':
            if (id && await appConfirm({ title: 'Arkadaşlıktan çıkar', message: 'Bu kişiyi arkadaş listenden çıkarmak istediğine emin misin?', confirmLabel: 'Çıkar' })) {
                await removeFriend(id);
            }
            break;
        case 'toggle-favorite':
            if (contactId) {
                await toggleFavoriteContact(contactId);
            }
            break;
        case 'edit-contact':
            if (contactId) {
                openEditContactModal(contactId);
            }
            break;
        case 'block':
            if (id) await blockUserFromMenu(id);
            break;
        case 'delete':
            if (await appConfirm({ title: 'Sohbeti sil', message: 'Bu sohbet ve içindeki mesajlar listenden silinecek. Bu işlem geri alınamaz.', confirmLabel: 'Sohbeti sil' })) {
                await deleteConversation(id);
            }
            break;
        case 'leave':
            if (await appConfirm({ title: 'Gruptan ayrıl', message: 'Bu gruptan ayrılmak istediğine emin misin? Tekrar katılmak için davet gerekir.', confirmLabel: 'Ayrıl' })) {
                await leaveGroup(id);
            }
            break;
    }
}

async function toggleConversationMute(conversationId, mute) {
    if (!conversationId) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const url = `${API_URL}/chats/${conversationId}/mute`;
        const response = await fetch(url, {
            method: mute ? 'POST' : 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: mute ? JSON.stringify({}) : undefined
        });
        const data = await response.json();
        if (data.success) {
            const conv = conversations.find(c => c.id == conversationId);
            if (conv) {
                conv.isMuted = mute;
            }
            showToast(mute ? 'Bildirimler kapatıldı' : 'Bildirimler açıldı');
            renderConversations();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Mute/unmute error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

// Block user from context menu
async function blockUserFromMenu(userId) {
    if (!userId) return;
    
    if (!await appConfirm({ title: 'Kullanıcıyı engelle', message: 'Engellediğin kişi sana mesaj gönderemez ve seni arayamaz.', confirmLabel: 'Engelle' })) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/${userId}/block`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Kullanıcı engellendi');
            // Refresh conversations
            await loadConversations();
        } else {
            showToast(data.message || 'Engelleme başarısız', 'error');
        }
    } catch (error) {
        console.error('Block user error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Remove friend
async function removeFriend(userId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/${userId}/friend`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Arkadaşlıktan çıkarıldı');
            // Reload friends and conversations to update lists
            await loadFriends();
            await loadConversations();
        } else {
            showToast(data.message || 'Arkadaşlıktan çıkarma başarısız', 'error');
        }
    } catch (error) {
        console.error('Remove friend error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Delete conversation
async function deleteConversation(conversationId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${conversationId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Sohbet silindi');
            // Remove from list
            document.querySelector(`[data-conversation-id="${conversationId}"]`)?.remove();
            // Clear chat area if this was active
            if (currentConversation?.id == conversationId) {
                currentConversation = null;
                if (chatEmpty) chatEmpty.classList.remove('hidden');
                if (chatActive) chatActive.classList.add('hidden');
            }
        } else {
            showToast(data.message || 'Silme başarısız', 'error');
        }
    } catch (error) {
        console.error('Delete conversation error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Leave group
async function leaveGroup(conversationId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${conversationId}/leave`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Gruptan ayrıldınız');
            document.querySelector(`[data-conversation-id="${conversationId}"]`)?.remove();
            if (currentConversation?.id == conversationId) {
                currentConversation = null;
                if (chatEmpty) chatEmpty.classList.remove('hidden');
                if (chatActive) chatActive.classList.add('hidden');
            }
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Leave group error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// showToast fonksiyonu yukarıda tanımlandı - duplicate kaldırıldı

// ============================================
// Group Info Functions
// ============================================

let currentGroupInfo = null;
let currentUserRole = null;
let currentGroupMembers = [];
let currentGroupInviteCode = '';

function resetGroupInviteState() {
    currentGroupInviteCode = '';

    const codeInput = document.getElementById('group-invite-code');
    const meta = document.getElementById('group-invite-meta');
    const result = document.getElementById('group-invite-result');
    const expiryInput = document.getElementById('group-invite-expiry');
    const maxUsesInput = document.getElementById('group-invite-max-uses');
    const singleUseToggle = document.getElementById('group-invite-single-use');

    if (codeInput) codeInput.value = '';
    if (meta) meta.textContent = '';
    result?.classList.add('hidden');
    if (expiryInput) expiryInput.value = '';
    if (maxUsesInput) maxUsesInput.value = '';
    if (singleUseToggle) singleUseToggle.checked = false;
}

function renderGroupInviteState(isAdmin) {
    const generateBtn = document.getElementById('generate-group-invite-btn');
    const controls = document.getElementById('group-invite-controls');
    const hint = document.getElementById('group-invite-hint');

    generateBtn?.classList.toggle('hidden', !isAdmin);
    controls?.classList.toggle('hidden', !isAdmin);

    if (hint) {
        hint.textContent = isAdmin
            ? 'İstersen süreli veya sınırlı kullanımlı davet kodu üretebilirsin.'
            : 'Sadece grup yöneticileri yeni davet kodu oluşturabilir.';
    }
}

function describeGroupInviteOptions({ expiresAt, maxUses, singleUse }) {
    const parts = [];

    if (expiresAt) {
        parts.push(`Son kullanım: ${formatDateTimeLabel(expiresAt)}`);
    } else {
        parts.push('Süre sınırı yok');
    }

    if (singleUse) {
        parts.push('Tek kullanımlık');
    } else if (maxUses) {
        parts.push(`En fazla ${maxUses} kullanım`);
    } else {
        parts.push('Kullanım limiti yok');
    }

    return parts.join(' • ');
}

async function copyGroupInviteCode() {
    if (!currentGroupInviteCode) return;

    try {
        await window.copyText(currentGroupInviteCode);
        showToast('Davet kodu kopyalandı', 'success');
    } catch (error) {
        console.error('Copy invite code error:', error);
        showToast('Davet kodu kopyalanamadı', 'error');
    }
}

async function createGroupInviteCode() {
    if (!currentGroupInfo?.id) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const expiresInMinutesRaw = document.getElementById('group-invite-expiry')?.value.trim();
        const maxUsesRaw = document.getElementById('group-invite-max-uses')?.value.trim();
        const singleUse = !!document.getElementById('group-invite-single-use')?.checked;
        const payload = {};

        if (expiresInMinutesRaw) {
            const parsedExpiry = parseInt(expiresInMinutesRaw, 10);
            if (!Number.isFinite(parsedExpiry) || parsedExpiry < 1) {
                showToast('Geçerlilik süresi en az 1 dakika olmalı', 'error');
                return;
            }
            payload.expiresInMinutes = parsedExpiry;
        }
        if (maxUsesRaw) {
            const parsedMaxUses = parseInt(maxUsesRaw, 10);
            if (!Number.isFinite(parsedMaxUses) || parsedMaxUses < 1) {
                showToast('Kullanım limiti en az 1 olmalı', 'error');
                return;
            }
            payload.maxUses = parsedMaxUses;
        }
        if (singleUse) {
            payload.singleUse = true;
        }

        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/invites`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Davet kodu oluşturulamadı', 'error');
            return;
        }

        currentGroupInviteCode = data.data?.token || '';
        const codeInput = document.getElementById('group-invite-code');
        const meta = document.getElementById('group-invite-meta');

        if (codeInput) codeInput.value = currentGroupInviteCode;
        if (meta) {
            meta.textContent = describeGroupInviteOptions({
                expiresAt: data.data?.expiresAt,
                maxUses: data.data?.maxUses,
                singleUse: data.data?.singleUse
            });
        }
        document.getElementById('group-invite-result')?.classList.toggle('hidden', !currentGroupInviteCode);
        showToast('Davet kodu oluşturuldu', 'success');
    } catch (error) {
        console.error('Create group invite code error:', error);
        showToast('Davet kodu oluşturulurken hata oluştu', 'error');
    }
}

function resetGroupCustomEmojiForm() {
    const nameInput = document.getElementById('group-custom-emoji-name');
    const shortcodeInput = document.getElementById('group-custom-emoji-shortcode');
    const fileInput = document.getElementById('group-custom-emoji-file');

    if (nameInput) nameInput.value = '';
    if (shortcodeInput) shortcodeInput.value = '';
    if (fileInput) fileInput.value = '';
}

function renderGroupCustomEmojiSection(isManager) {
    const summary = document.getElementById('group-custom-emoji-summary');
    const hint = document.getElementById('group-custom-emoji-hint');
    const controls = document.getElementById('group-custom-emoji-controls');
    const list = document.getElementById('group-custom-emoji-list');
    const addButton = document.getElementById('add-group-custom-emoji-btn');
    if (!currentGroupInfo || !summary || !hint || !controls || !list) return;

    const emojis = (Array.isArray(currentGroupInfo?.customEmojis) ? currentGroupInfo.customEmojis : [])
        .map(normalizeEmojiAssetEntry);
    currentGroupInfo.customEmojis = emojis;

    const rawLimit = Number(currentGroupInfo?.customEmojiLimit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? rawLimit : 10;
    const count = emojis.length;
    const remaining = Math.max(limit - count, 0);
    const tier = String(currentGroupInfo?.customEmojiOwnerTier || 'free').replace(/^premium-/, '');
    const ownerName = currentGroupInfo?.customEmojiOwner?.displayName
        || currentGroupInfo?.customEmojiOwner?.username
        || 'Grup sahibi';

    summary.innerHTML = `
        <span class="group-custom-emoji-pill">${count} / ${limit} emoji</span>
        <span class="group-custom-emoji-pill muted">Sahip planı: ${escapeHtml(tier)}</span>
    `;
    hint.textContent = isManager
        ? `${ownerName} planına göre ${limit} slot var. Bu emojiler tüm sohbetlerde ve gruplarda kullanılabilir.${remaining > 0 ? ` ${remaining} slot boş.` : ' Limit doldu.'}`
        : 'Bu grubun emojileri uygulama genelinde kullanılabilir. Yükleme ve kaldırma sadece grup yöneticilerinde.';

    controls.classList.toggle('hidden', !isManager);
    if (addButton) {
        addButton.disabled = !isManager || remaining <= 0;
    }

    if (!emojis.length) {
        list.innerHTML = '<p class="empty-text">Henüz grup emojisi yok.</p>';
        return;
    }

    list.innerHTML = emojis.map((emoji) => `
        <div class="group-custom-emoji-item">
            <div class="group-custom-emoji-preview">
                ${emoji.imageUrl
                    ? `<img src="${emoji.imageUrl}" alt="${escapeHtml(emoji.name || emoji.shortcode)}">`
                    : `<span>${escapeHtml(emoji.unicode || '🙂')}</span>`}
            </div>
            <div class="group-custom-emoji-meta">
                <div class="group-custom-emoji-name">${escapeHtml(emoji.name || emoji.shortcode || 'Özel Emoji')}</div>
                <div class="group-custom-emoji-shortcode">:${escapeHtml(emoji.shortcode || '')}:</div>
            </div>
            ${isManager ? `
                <button class="btn btn-secondary btn-sm" onclick="removeGroupCustomEmojiById('${emoji.id}')" type="button">Kaldır</button>
            ` : ''}
        </div>
    `).join('');
}

async function addGroupCustomEmoji() {
    if (!currentGroupInfo?.id) return;

    const file = document.getElementById('group-custom-emoji-file')?.files?.[0];
    const name = document.getElementById('group-custom-emoji-name')?.value?.trim();
    const shortcode = document.getElementById('group-custom-emoji-shortcode')?.value?.trim();
    const currentCount = Array.isArray(currentGroupInfo?.customEmojis) ? currentGroupInfo.customEmojis.length : 0;
    const limit = Number(currentGroupInfo?.customEmojiLimit) || 10;

    if (!file) {
        showToast('Emoji için bir görsel seçin', 'error');
        return;
    }
    if (!file.type.startsWith('image/')) {
        showToast('Sadece görsel dosyaları emoji olarak yüklenebilir', 'error');
        return;
    }
    if (currentCount >= limit) {
        showToast(`Bu grup en fazla ${limit} emoji tutabilir`, 'error');
        return;
    }

    try {
        const token = await window.electronAPI.store.get('token');
        const formData = new FormData();
        formData.append('emoji', file);
        if (name) formData.append('name', name);
        if (shortcode) formData.append('shortcode', shortcode);

        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/custom-emojis`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });

        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Grup emojisi eklenemedi', 'error');
            return;
        }

        const emoji = normalizeEmojiAssetEntry(data.data?.emoji || {});
        const existing = Array.isArray(currentGroupInfo.customEmojis) ? currentGroupInfo.customEmojis : [];
        currentGroupInfo.customEmojis = emoji?.id
            ? [emoji, ...existing.filter((item) => String(item.id) !== String(emoji.id))]
            : existing;
        currentGroupInfo.customEmojiCount = Number(data.data?.count) || currentGroupInfo.customEmojis.length;
        currentGroupInfo.customEmojiLimit = Number(data.data?.limit) || currentGroupInfo.customEmojiLimit;

        resetGroupCustomEmojiForm();
        renderGroupCustomEmojiSection(['owner', 'admin'].includes(currentUserRole));
        await loadInteractionAssets();
        showToast(data.message || 'Grup emojisi eklendi', 'success');
    } catch (error) {
        console.error('Add group custom emoji error:', error);
        showToast('Grup emojisi eklenirken hata oluştu', 'error');
    }
}

async function removeGroupCustomEmojiById(emojiId) {
    if (!currentGroupInfo?.id || !emojiId) return;
    if (!await appConfirm({ title: 'Emojiyi kaldır', message: 'Bu grup emojisi kaldırılacak.', confirmLabel: 'Kaldır' })) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/custom-emojis/${emojiId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });

        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Grup emojisi kaldırılamadı', 'error');
            return;
        }

        currentGroupInfo.customEmojis = (Array.isArray(currentGroupInfo.customEmojis) ? currentGroupInfo.customEmojis : [])
            .filter((emoji) => String(emoji.id) !== String(emojiId));
        currentGroupInfo.customEmojiCount = Number(data.data?.count) || currentGroupInfo.customEmojis.length;
        currentGroupInfo.customEmojiLimit = Number(data.data?.limit) || currentGroupInfo.customEmojiLimit;

        renderGroupCustomEmojiSection(['owner', 'admin'].includes(currentUserRole));
        await loadInteractionAssets();
        showToast(data.message || 'Grup emojisi kaldırıldı', 'success');
    } catch (error) {
        console.error('Remove group custom emoji error:', error);
        showToast('Grup emojisi kaldırılırken hata oluştu', 'error');
    }
}

async function openGroupInfo(groupId) {
    try {
        const token = await window.electronAPI.store.get('token');
        
        // Load group info
        const groupResponse = await fetch(`${API_URL}/groups/${groupId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const groupData = await groupResponse.json();
        
        if (!groupData.success) {
            showToast(groupData.message || 'Grup bilgileri yüklenemedi', 'error');
            return;
        }
        
        currentGroupInfo = {
            ...groupData.data,
            customEmojis: (Array.isArray(groupData.data?.customEmojis) ? groupData.data.customEmojis : []).map(normalizeEmojiAssetEntry)
        };
        resetGroupInviteState();
        resetGroupCustomEmojiForm();
        document.getElementById('group-add-member-section')?.classList.add('hidden');
        document.getElementById('add-member-search').value = '';
        document.getElementById('add-member-results').innerHTML = '';
        
        // Load members
        const membersResponse = await fetch(`${API_URL}/groups/${groupId}/members`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const membersData = await membersResponse.json();
        currentGroupMembers = Array.isArray(membersData.data) ? membersData.data : [];
        
        // Find current user's role
        const currentUserId = currentUser?.id ?? (await window.electronAPI.store.get('user'))?.id;
        const currentMember = currentGroupMembers.find(m => String(m.userId) === String(currentUserId));
        currentUserRole = currentMember?.role || 'member';
        
        // Update UI
        document.getElementById('group-info-avatar').src = currentGroupInfo.avatarUrl ? getAvatarUrl(currentGroupInfo.avatarUrl) : DEFAULT_GROUP;
        document.getElementById('group-info-name').textContent = currentGroupInfo.name;
        document.getElementById('group-info-description').textContent = currentGroupInfo.description || 'Açıklama yok';
        document.getElementById('group-member-count').textContent = currentGroupInfo.memberCount;
        document.getElementById('group-max-members').textContent = currentGroupInfo.maxMembers === -1 ? '∞' : currentGroupInfo.maxMembers;
        const shareToggle = document.getElementById('group-shareable-toggle');
        const shareHint = document.getElementById('group-shareable-hint');
        
        // Show/hide admin controls
        const isAdmin = ['owner', 'admin'].includes(currentUserRole);
        const isOwner = currentUserRole === 'owner';
        
        document.getElementById('change-group-avatar-btn')?.classList.toggle('hidden', !isAdmin);
        document.getElementById('edit-group-name-btn')?.classList.toggle('hidden', !isAdmin);
        document.getElementById('add-group-member-btn')?.classList.toggle('hidden', !isAdmin);
        document.getElementById('leave-group-btn')?.classList.toggle('hidden', isOwner);
        document.getElementById('delete-group-btn')?.classList.toggle('hidden', !isOwner);
        if (shareToggle) {
            shareToggle.checked = !!currentGroupInfo.isShareable;
            shareToggle.disabled = !isAdmin;
        }
        if (shareHint) {
            shareHint.textContent = isAdmin
                ? 'Açıldığında üyeler bu grubu sohbetlerde kart olarak paylaşabilir.'
                : 'Sadece grup yöneticileri paylaşılabilir ayarını değiştirebilir.';
        }
        renderGroupInviteState(isAdmin);
        renderGroupCustomEmojiSection(isAdmin);
        
        // Render members
        renderGroupMembers(currentGroupMembers, currentUserRole);
        loadConversationDateShares(groupId, 'group-dates-list');
        resetGroupInfoTabs();
        
        // Open modal
        openModal('group-info-modal');
    } catch (error) {
        console.error('Open group info error:', error);
        showToast('Grup bilgileri yüklenirken hata oluştu', 'error');
    }
}

function resetGroupInfoTabs() {
    document.querySelectorAll('#group-info-modal [data-group-info-tab]').forEach((button) => {
        button.classList.toggle('active', button.dataset.groupInfoTab === 'general');
    });
    document.querySelectorAll('#group-info-modal [data-group-info-panel]').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.groupInfoPanel === 'general');
    });
}

function renderGroupMembers(members, currentRole) {
    const container = document.getElementById('group-members-list');
    if (!container) return;
    
    const currentUserId = String(currentUser?.id || '');
    const canKickMembers = ['owner', 'admin'].includes(currentRole);
    const canManageRoles = currentRole === 'owner';
    
    container.innerHTML = members.map(member => {
        const user = member.user || {};
        const displayName = user.display_name || user.displayName || user.username || 'Bilinmeyen';
        const rawAvatar = user.avatar_url || user.avatarUrl;
        const avatar = rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_AVATAR;
        const roleLabel = getRoleLabel(member.role);
        const roleClass = member.role;
        const isSelf = String(member.userId) === currentUserId;
        const showRoleButton = canManageRoles && member.role !== 'owner' && !isSelf;
        const showKickButton = canKickMembers && member.role !== 'owner' && !isSelf;
        
        return `
        <div class="group-member-item" data-user-id="${member.userId}">
            <div class="avatar avatar-sm">
                <img src="${avatar}" alt="" onerror="this.src='${DEFAULT_AVATAR}'">
                <span class="status-indicator ${user.status || 'offline'}"></span>
            </div>
            <div class="group-member-info">
                <div class="group-member-name">
                    ${escapeHtml(displayName)}
                    ${member.role !== 'member' ? `<span class="group-member-role ${roleClass}">${roleLabel}</span>` : ''}
                </div>
                <div class="group-member-username">@${escapeHtml(user.username || '')}</div>
            </div>
            ${showRoleButton || showKickButton ? `
            <div class="group-member-actions">
                ${showRoleButton ? `
                <button class="btn btn-icon btn-sm" onclick="changeGroupMemberRole('${member.userId}')" title="Rol Değiştir">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                        <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"/>
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>
                    </svg>
                </button>
                ` : ''}
                ${showKickButton ? `
                <button class="btn btn-icon btn-sm btn-danger" onclick="removeGroupMemberById('${member.userId}')" title="Çıkar">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                        <line x1="18" y1="6" x2="6" y2="18"/>
                        <line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                </button>
                ` : ''}
            </div>
            ` : ''}
        </div>
    `}).join('');
}

function getRoleLabel(role) {
    const labels = {
        owner: 'Sahip',
        admin: 'Yönetici',
        moderator: 'Moderatör',
        member: 'Üye'
    };
    return labels[role] || role;
}

async function removeGroupMemberById(userId) {
    if (!currentGroupInfo?.id) return;
    
    if (!await appConfirm({ title: 'Üyeyi çıkar', message: 'Bu üye gruptan çıkarılacak.', confirmLabel: 'Çıkar' })) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/members/${userId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Üye gruptan çıkarıldı', 'success');
            openGroupInfo(currentGroupInfo.id); // Refresh
        } else {
            showToast(data.message || 'Üye çıkarılamadı', 'error');
        }
    } catch (error) {
        console.error('Remove member error:', error);
        showToast('Üye çıkarılırken hata oluştu', 'error');
    }
}

async function changeGroupMemberRole(userId) {
    if (!currentGroupInfo?.id) return;
    
    const newRole = prompt('Yeni rol girin (admin, moderator, member):');
    if (!newRole || !['admin', 'moderator', 'member'].includes(newRole)) {
        showToast('Geçersiz rol', 'error');
        return;
    }
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/members/${userId}/role`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ role: newRole })
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Rol güncellendi', 'success');
            openGroupInfo(currentGroupInfo.id); // Refresh
        } else {
            showToast(data.message || 'Rol güncellenemedi', 'error');
        }
    } catch (error) {
        console.error('Change role error:', error);
        showToast('Rol değiştirilirken hata oluştu', 'error');
    }
}

async function addMemberToGroup(userId) {
    if (!currentGroupInfo?.id) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/members`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ userId })
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Üye eklendi', 'success');
            document.getElementById('group-add-member-section')?.classList.add('hidden');
            document.getElementById('add-member-search').value = '';
            document.getElementById('add-member-results').innerHTML = '';
            openGroupInfo(currentGroupInfo.id); // Refresh
        } else {
            showToast(data.message || 'Üye eklenemedi', 'error');
        }
    } catch (error) {
        console.error('Add member error:', error);
        showToast('Üye eklenirken hata oluştu', 'error');
    }
}

async function searchAddMember(e) {
    const query = e.target.value.trim();
    const container = document.getElementById('add-member-results');
    
    if (query.length < 2) {
        container.innerHTML = '';
        return;
    }
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/search?q=${encodeURIComponent(query)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        if (data.success) {
            const existingMemberIds = new Set(currentGroupMembers.map(member => String(member.userId)));
            const users = (data.data || []).filter((user) => (
                !existingMemberIds.has(String(user.id))
                && String(user.id) !== String(currentUser?.id)
            ));

            if (!users.length) {
                container.innerHTML = '<p class="empty-text">Eklenebilecek uygun kullanıcı bulunamadı.</p>';
                return;
            }

            container.innerHTML = users.map(user => {
                const displayName = user.display_name || user.displayName || user.username;
                const rawAvatar = user.avatar_url || user.avatarUrl || user.profilePicture;
                const avatar = rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_AVATAR;
                return `
                <div class="member-search-item" onclick="addMemberToGroup('${user.id}')">
                    <div class="avatar avatar-sm">
                        <img src="${avatar}" alt="">
                    </div>
                    <span class="member-name">${escapeHtml(displayName)}</span>
                    <span class="member-username">@${escapeHtml(user.username)}</span>
                    <button class="btn btn-icon btn-sm add-member-btn">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <line x1="12" y1="5" x2="12" y2="19"/>
                            <line x1="5" y1="12" x2="19" y2="12"/>
                        </svg>
                    </button>
                </div>
            `}).join('');
        }
    } catch (error) {
        console.error('Search add member error:', error);
    }
}

async function updateGroupAvatar(file) {
    if (!currentGroupInfo?.id || !file) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const formData = new FormData();
        formData.append('avatar', file);
        
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/avatar`, {
            method: 'PUT',
            headers: { 'Authorization': `Bearer ${token}` },
            body: formData
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Grup fotoğrafı güncellendi', 'success');
            currentGroupInfo.avatarUrl = data.data?.avatarUrl || currentGroupInfo.avatarUrl;
            document.getElementById('group-info-avatar').src = currentGroupInfo.avatarUrl ? getAvatarUrl(currentGroupInfo.avatarUrl) : DEFAULT_GROUP;
            await loadConversations();
        } else {
            showToast(data.message || 'Fotoğraf güncellenemedi', 'error');
        }
    } catch (error) {
        console.error('Update avatar error:', error);
        showToast('Fotoğraf güncellenirken hata oluştu', 'error');
    }
}

async function editGroupName() {
    if (!currentGroupInfo?.id) return;
    
    const newName = prompt('Yeni grup adı:', currentGroupInfo.name);
    if (newName === null) return;

    const trimmedName = newName.trim();
    if (!trimmedName) {
        showToast('Grup adı boş bırakılamaz', 'error');
        return;
    }

    const currentDescription = currentGroupInfo.description || '';
    const newDescription = prompt('Grup açıklaması:', currentDescription);
    if (newDescription === null) return;

    const trimmedDescription = newDescription.trim();
    const shouldUpdate = trimmedName !== currentGroupInfo.name || trimmedDescription !== currentDescription;
    if (!shouldUpdate) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                name: trimmedName,
                description: trimmedDescription
            })
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Grup bilgileri güncellendi', 'success');
            document.getElementById('group-info-name').textContent = trimmedName;
            document.getElementById('group-info-description').textContent = trimmedDescription || 'Açıklama yok';
            currentGroupInfo.name = trimmedName;
            currentGroupInfo.description = trimmedDescription;
            await loadConversations();
        } else {
            showToast(data.message || 'Grup bilgileri güncellenemedi', 'error');
        }
    } catch (error) {
        console.error('Edit group name error:', error);
        showToast('Grup bilgileri güncellenirken hata oluştu', 'error');
    }
}

async function updateGroupShareableSetting(isShareable) {
    if (!currentGroupInfo?.id) return;

    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ isShareable: !!isShareable })
        });

        const data = await response.json();
        if (!data.success) {
            showToast(data.message || 'Paylaşım ayarı güncellenemedi', 'error');
            const toggle = document.getElementById('group-shareable-toggle');
            if (toggle) {
                toggle.checked = !isShareable;
            }
            return;
        }

        currentGroupInfo.isShareable = !!isShareable;
        await loadConversations();
        showToast(isShareable ? 'Grup paylaşılabilir olarak açıldı' : 'Grup paylaşımı kapatıldı', 'success');
    } catch (error) {
        console.error('Update group shareable error:', error);
        const toggle = document.getElementById('group-shareable-toggle');
        if (toggle) {
            toggle.checked = !isShareable;
        }
        showToast('Paylaşım ayarı güncellenirken hata oluştu', 'error');
    }
}

async function deleteGroupConfirm() {
    if (!currentGroupInfo?.id) return;
    
    if (!await appConfirm({ title: 'Grubu sil', message: 'Grup tüm üyeler için silinecek. Bu işlem geri alınamaz.', confirmLabel: 'Grubu sil' })) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Grup silindi', 'success');
            closeModal('group-info-modal');
            currentConversation = null;
            await loadConversations();
            document.getElementById('chat-messages').innerHTML = '';
            document.querySelector('.chat-header')?.classList.add('hidden');
        } else {
            showToast(data.message || 'Grup silinemedi', 'error');
        }
    } catch (error) {
        console.error('Delete group error:', error);
        showToast('Grup silinirken hata oluştu', 'error');
    }
}

async function leaveGroupConfirm() {
    if (!currentGroupInfo?.id) return;
    
    if (!await appConfirm({ title: 'Gruptan ayrıl', message: 'Bu gruptan ayrılmak istediğine emin misin? Tekrar katılmak için davet gerekir.', confirmLabel: 'Ayrıl' })) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/groups/${currentGroupInfo.id}/leave`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        if (data.success) {
            showToast('Gruptan ayrıldınız', 'success');
            closeModal('group-info-modal');
            currentConversation = null;
            await loadConversations();
            document.getElementById('chat-messages').innerHTML = '';
            document.querySelector('.chat-header')?.classList.add('hidden');
        } else {
            showToast(data.message || 'Gruptan ayrılınamadı', 'error');
        }
    } catch (error) {
        console.error('Leave group error:', error);
        showToast('Gruptan ayrılırken hata oluştu', 'error');
    }
}

// ============================================
// Message Edit/Delete Functions
// ============================================

let editingMessageId = null;

async function editMessage(messageId) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (!msgElement) return;
    
    const contentElement = msgElement.querySelector('.message-content');
    if (!contentElement) return;
    
    const currentContent = contentElement.textContent;
    
    // Create inline edit input
    editingMessageId = messageId;
    const originalHtml = contentElement.innerHTML;
    
    contentElement.innerHTML = `
        <div class="message-edit-container">
            <textarea class="message-edit-input" id="edit-input-${messageId}">${escapeHtml(currentContent)}</textarea>
            <div class="message-edit-actions">
                <button class="btn btn-sm btn-secondary" onclick="cancelEditMessage('${messageId}', \`${escapeHtml(originalHtml)}\`)">İptal</button>
                <button class="btn btn-sm btn-primary" onclick="saveEditMessage('${messageId}')">Kaydet</button>
            </div>
        </div>
    `;
    
    // Focus on textarea
    const textarea = document.getElementById(`edit-input-${messageId}`);
    if (textarea) {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
}

function cancelEditMessage(messageId, originalHtml) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    const contentElement = msgElement?.querySelector('.message-content');
    if (contentElement) {
        contentElement.innerHTML = originalHtml;
    }
    editingMessageId = null;
}

async function saveEditMessage(messageId) {
    const textarea = document.getElementById(`edit-input-${messageId}`);
    if (!textarea) return;
    
    const newContent = textarea.value.trim();
    if (!newContent) {
        showToast('Mesaj boş olamaz', 'error');
        return;
    }
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/${messageId}`, {
            method: 'PUT',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ content: newContent })
        });
        
        const data = await response.json();
        if (data.success) {
            // Update message in UI
            const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
            const contentElement = msgElement?.querySelector('.message-content');
            if (contentElement) {
                contentElement.innerHTML = escapeHtml(newContent);
                
                // Add edited indicator if not present
                if (!msgElement.querySelector('.message-edited')) {
                    const timeElement = msgElement.querySelector('.message-time');
                    if (timeElement) {
                        const editedSpan = document.createElement('span');
                        editedSpan.className = 'message-edited';
                        editedSpan.textContent = ' (düzenlendi)';
                        timeElement.appendChild(editedSpan);
                    }
                }
            }
            editingMessageId = null;
            showToast('Mesaj düzenlendi', 'success');
        } else {
            showToast(data.message || 'Mesaj düzenlenemedi', 'error');
        }
    } catch (error) {
        console.error('Edit message error:', error);
        showToast('Mesaj düzenlenirken hata oluştu', 'error');
    }
}

async function deleteMessage(messageId) {
    if (!await appConfirm({ title: 'Mesajı sil', message: 'Bu mesaj silinecek.', confirmLabel: 'Sil' })) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/${messageId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        if (data.success) {
            markMessageDeleted(messageId, new Date().toISOString());
            showToast('Mesaj silindi', 'success');
        } else {
            showToast(data.message || 'Mesaj silinemedi', 'error');
        }
    } catch (error) {
        console.error('Delete message error:', error);
        showToast('Mesaj silinirken hata oluştu', 'error');
    }
}

async function undoDeleteMessage(messageId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/${messageId}/undo`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            restoreMessageContent(messageId, data.data?.content || '');
            showToast('Mesaj geri alındı', 'success');
        } else {
            showToast(data.message || 'Geri alma başarısız', 'error');
        }
    } catch (error) {
        console.error('Undo delete error:', error);
        showToast('Geri alma başarısız', 'error');
    }
}

async function togglePinMessage(messageId, shouldPin) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/${messageId}/pin`, {
            method: shouldPin ? 'POST' : 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
            if (msgElement) {
                msgElement.dataset.isPinned = String(shouldPin);
                msgElement.classList.toggle('pinned', shouldPin);
            }
            await loadPinnedMessages();
            showToast(shouldPin ? 'Mesaj sabitlendi' : 'Sabitleme kaldırıldı', 'success');
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Pin message error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function toggleStarMessage(messageId, shouldStar) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/${messageId}/star`, {
            method: shouldStar ? 'POST' : 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
            if (msgElement) {
                msgElement.dataset.isStarred = String(shouldStar);
                msgElement.classList.toggle('starred', shouldStar);
            }
            await loadStarredMessages();
            showToast(shouldStar ? 'Mesaj yıldızlandı' : 'Yıldız kaldırıldı', 'success');
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Star message error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

function copyMessage(messageId) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    const contentElement = msgElement?.querySelector('.message-content');
    const textToCopy = contentElement?.textContent || msgElement?.dataset.previewText || '';
    if (!textToCopy) return;
    window.copyText(textToCopy)
        .then(() => showToast('Kopyalandı', 'success'))
        .catch(() => showToast('Kopyalanamadı', 'error'));
}

function replyToMessage(messageId) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (!msgElement) return;
    
    const senderName = msgElement.dataset.senderName || 'Kullanıcı';
    const content = (msgElement.querySelector('.message-content')?.textContent || msgElement.dataset.previewText || '').substring(0, 50);
    
    // Show reply preview above input
    showReplyPreview(messageId, senderName, content);
}

let replyingToMessageId = null;

function showReplyPreview(messageId, senderName, content) {
    replyingToMessageId = messageId;
    
    // Remove existing reply preview
    let existingPreview = document.getElementById('reply-preview');
    if (existingPreview) {
        existingPreview.remove();
    }
    
    // Create new reply preview
    const replyPreview = document.createElement('div');
    replyPreview.id = 'reply-preview';
    replyPreview.className = 'reply-preview';
    
    // Insert before chat-input-area (above the input box)
    const inputArea = document.querySelector('.chat-input-area');
    if (inputArea && inputArea.parentNode) {
        inputArea.parentNode.insertBefore(replyPreview, inputArea);
    }
    
    replyPreview.innerHTML = `
        <div class="reply-preview-indicator">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <polyline points="9 14 4 9 9 4"/>
                <path d="M20 20v-7a4 4 0 0 0-4-4H4"/>
            </svg>
            <span>Yanıtlanıyor</span>
        </div>
        <div class="reply-preview-content">
            <span class="reply-preview-sender">${escapeHtml(senderName)}</span>
            <span class="reply-preview-text">${escapeHtml(content)}${content.length >= 50 ? '...' : ''}</span>
        </div>
        <button class="btn btn-icon btn-sm reply-preview-close" onclick="cancelReply()">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
        </button>
    `;
    
    // Focus on message input
    document.getElementById('message-input')?.focus();
}

function cancelReply() {
    replyingToMessageId = null;
    const replyPreview = document.getElementById('reply-preview');
    if (replyPreview) {
        replyPreview.remove();
    }
}

function showReactionPicker(messageId) {
    const msgElement = chatMessages?.querySelector(`[data-message-id="${messageId}"]`);
    if (!msgElement) return;
    
    // Quick reactions
    const reactions = ['👍', '❤️', '😂', '😮', '😢', '😡'];
    
    // Create reaction picker
    let picker = document.getElementById('quick-reaction-picker');
    if (!picker) {
        picker = document.createElement('div');
        picker.id = 'quick-reaction-picker';
        picker.className = 'quick-reaction-picker';
        document.body.appendChild(picker);
    }
    
    picker.innerHTML = reactions.map(emoji => 
        `<button class="quick-reaction-btn" onclick="toggleReaction('${messageId}', '${emoji}')">${emoji}</button>`
    ).join('');
    
    // Position near message
    const rect = msgElement.getBoundingClientRect();
    picker.style.top = `${rect.top - 50}px`;
    picker.style.left = `${rect.left + rect.width / 2 - 100}px`;
    picker.classList.remove('hidden');
    
    // Hide on click outside
    setTimeout(() => {
        document.addEventListener('click', function hideReactionPicker() {
            picker.classList.add('hidden');
            document.removeEventListener('click', hideReactionPicker);
        });
    }, 100);
}

// Make functions globally available
window.openConversation = openConversation;
window.startChatWithUser = startChatWithUser;
window.toggleReaction = toggleReaction;
window.showMessageContextMenu = showMessageContextMenu;
window.removeGroupMember = removeGroupMember;
window.showChatContextMenu = showChatContextMenu;
window.openGroupInfo = openGroupInfo;
window.removeGroupMemberById = removeGroupMemberById;
window.removeGroupCustomEmojiById = removeGroupCustomEmojiById;
window.changeGroupMemberRole = changeGroupMemberRole;
window.addMemberToGroup = addMemberToGroup;
window.editMessage = editMessage;
window.cancelEditMessage = cancelEditMessage;
window.saveEditMessage = saveEditMessage;
window.deleteMessage = deleteMessage;
window.copyMessage = copyMessage;
window.replyToMessage = replyToMessage;
window.cancelReply = cancelReply;
window.showReactionPicker = showReactionPicker;
window.forwardMessage = forwardMessage;
window.scrollToMessage = scrollToMessage;

// Message Search State
let searchResults = [];

// ---- Chat info panel (redesigned) ---------------------------------------------
function currentConversationMuted() {
    const conv = conversations.find((c) => c.id == currentConversation?.id) || currentConversation;
    return !!(conv?.isMuted ?? conv?.is_muted);
}

function updateInfoMuteLabels() {
    const muted = currentConversationMuted();
    const quick = document.getElementById('info-mute-label');
    const row = document.getElementById('info-mute-row-label');
    if (quick) quick.textContent = muted ? 'Sessizde' : 'Bildirim';
    if (row) row.textContent = muted ? 'Bildirimleri aç' : 'Bildirimleri sessize al';
    document.getElementById('info-mute-btn')?.classList.toggle('is-active', muted);
}

// Counts next to "Medya / Dosyalar / ..." follow whatever the loaders render.
function updateInfoCounts() {
    const count = (selector) => document.querySelectorAll(selector).length;
    const set = (id, n) => {
        const el = document.getElementById(id);
        if (el) el.textContent = n > 0 ? String(n) : '';
    };
    const media = count('#info-media-grid .media-grid-item');
    set('info-count-media', media);
    set('info-count-files', count('#info-files-list .file-item'));
    set('info-count-links', count('#info-links-list .link-item'));
    set('info-count-pinned', count('#info-pinned-list .pinned-item'));
    set('info-count-starred', count('#info-starred-list .starred-item'));
    set('info-count-dates', count('#info-dates-list .info-date-item'));

    const preview = document.getElementById('info-media-preview');
    const grid = document.getElementById('info-media-preview-grid');
    const label = document.getElementById('info-media-preview-count');
    if (preview && grid) {
        const items = [...document.querySelectorAll('#info-media-grid .media-grid-item')].slice(0, 3);
        preview.classList.toggle('hidden', items.length === 0);
        // Only rebuild when the first three items actually change; rebuilding on
        // every pass re-triggers the observer below and loops forever.
        const signature = items.map((item) => item.dataset.url || '').join('|');
        if (grid.dataset.signature === signature) {
            if (label) label.textContent = media ? `${media} öğe` : '';
            return;
        }
        grid.dataset.signature = signature;
        grid.innerHTML = items.map((item) => {
            const url = item.dataset.url || '';
            const isVideo = !!item.querySelector('video');
            return `<button type="button" class="info-media-thumb" data-url="${escapeHtml(url)}">${isVideo
                ? `<video src="${escapeHtml(url)}" muted preload="metadata"></video>`
                : `<img src="${escapeHtml(url)}" alt="" loading="lazy">`}</button>`;
        }).join('');
        if (label) label.textContent = media ? `${media} öğe` : '';
    }
}

function initInfoPanelActions() {
    const content = document.querySelector('#info-panel .info-panel-content');
    if (content && window.MutationObserver) {
        let queued = false;
        new MutationObserver((mutations) => {
            // Ignore our own writes (preview grid, counters) to avoid a feedback loop.
            const relevant = mutations.some((mutation) => {
                const target = mutation.target instanceof Element ? mutation.target : mutation.target.parentElement;
                return target && !target.closest('#info-media-preview, .info-row-count');
            });
            if (!relevant || queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                updateInfoCounts();
            });
        }).observe(content, { childList: true, subtree: true });
    }

    document.getElementById('info-call-btn')?.addEventListener('click', () => startCall('voice'));
    document.getElementById('info-video-btn')?.addEventListener('click', () => startCall('video'));
    document.getElementById('info-profile-btn')?.addEventListener('click', () => {
        const id = currentConversation?.otherUser?.id || currentConversation?.otherUser?.user_id;
        if (id) viewUserProfile(id);
    });
    const toggleMute = async () => {
        if (!currentConversation?.id) return;
        await toggleConversationMute(currentConversation.id, !currentConversationMuted());
        const conv = conversations.find((c) => c.id == currentConversation.id);
        if (conv) currentConversation.isMuted = conv.isMuted;
        updateInfoMuteLabels();
    };
    document.getElementById('info-mute-btn')?.addEventListener('click', toggleMute);
    document.getElementById('info-mute-row')?.addEventListener('click', toggleMute);
    document.getElementById('info-search-row')?.addEventListener('click', () => {
        const panel = document.getElementById('message-search-panel');
        if (panel?.classList.contains('hidden')) toggleMessageSearch();
        document.getElementById('message-search-input')?.focus();
    });
    document.getElementById('info-customize-row')?.addEventListener('click', () => {
        if (currentConversation?.id) openChatWallpaperPicker(currentConversation.id);
    });
    document.getElementById('block-user-btn')?.addEventListener('click', () => {
        const id = currentConversation?.otherUser?.id || currentConversation?.otherUser?.user_id;
        if (id) blockUserFromMenu(id);
    });
    document.getElementById('delete-chat-btn')?.addEventListener('click', async () => {
        if (!currentConversation?.id) return;
        if (await appConfirm({ title: 'Sohbeti sil', message: 'Bu sohbet ve içindeki mesajlar listenden silinecek. Bu işlem geri alınamaz.', confirmLabel: 'Sohbeti sil' })) {
            await deleteConversation(currentConversation.id);
        }
    });
    document.getElementById('info-media-preview-grid')?.addEventListener('click', (event) => {
        const thumb = event.target.closest('.info-media-thumb');
        if (thumb?.dataset.url && typeof openImageViewer === 'function') openImageViewer(thumb.dataset.url);
    });
}

// ---- Add friend (by username) ---------------------------------------------------
let lastFriendSearchUsers = [];

function initAddFriendForm() {
    const input = document.getElementById('user-search-input');
    const send = document.getElementById('add-friend-send-btn');
    if (!input || !send) return;
    input.addEventListener('input', () => {
        send.disabled = input.value.replace(/^@/, '').trim().length < 2;
    });
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && newChatMode === 'add-friend' && !send.disabled) {
            event.preventDefault();
            send.click();
        }
    });
    send.addEventListener('click', async () => {
        const username = input.value.replace(/^@/, '').trim().toLowerCase();
        if (username.length < 2) return;
        send.disabled = true;
        try {
            let match = lastFriendSearchUsers.find((user) => String(user.username || '').toLowerCase() === username);
            if (!match) {
                const token = await window.electronAPI.store.get('token');
                const response = await fetch(`${API_URL}/users/search?q=${encodeURIComponent(username)}`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                const data = await response.json();
                const users = data.data || data.users || [];
                match = users.find((user) => String(user.username || '').toLowerCase() === username);
            }
            if (!match) {
                showToast(`@${username} adlı kullanıcı bulunamadı`, 'error');
                return;
            }
            await sendFriendRequest(match.id);
        } catch (error) {
            console.error('Add friend error:', error);
            showToast('İstek gönderilemedi', 'error');
        } finally {
            send.disabled = input.value.replace(/^@/, '').trim().length < 2;
        }
    });
}

// ---- Message search filters & recent searches -------------------------------------
const RECENT_SEARCH_KEY = 'aethrowire.recentMessageSearches';

function loadRecentSearches() {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]');
        return Array.isArray(list) ? list.filter((item) => typeof item === 'string').slice(0, 6) : [];
    } catch (_) {
        return [];
    }
}

function saveRecentSearch(query) {
    const value = String(query || '').trim();
    if (value.length < 2) return;
    const list = [value, ...loadRecentSearches().filter((item) => item !== value)].slice(0, 6);
    try { localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(list)); } catch (_) { /* ignore */ }
}

function renderMessageSearchHome() {
    const input = document.getElementById('message-search-input');
    const home = document.getElementById('msg-search-home');
    const empty = !input?.value.trim();
    home?.classList.toggle('hidden', !empty);
    const recentWrap = document.getElementById('msg-search-recent');
    const list = document.getElementById('msg-search-recent-list');
    const recent = loadRecentSearches();
    recentWrap?.classList.toggle('hidden', recent.length === 0);
    if (list) {
        list.innerHTML = recent.map((item) => `
            <button class="msg-search-recent-item" type="button" data-recent-search="${escapeHtml(item)}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></svg>
                <span>${escapeHtml(item)}</span>
                <svg class="msg-search-recent-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 17 7 7M7 15V7h8"/></svg>
            </button>
        `).join('');
    }
}

// "kimden:ali tarih:dün var:dosya sabit:evet merhaba" -> { text, from, date, has, pinned }
function parseMessageSearchQuery(raw) {
    const result = { text: '', from: '', date: '', has: [], pinned: false };
    const rest = [];
    String(raw || '').trim().split(/\s+/).forEach((part) => {
        const match = part.match(/^(kimden|tarih|var|sabit):(.*)$/i);
        if (!match) {
            if (part) rest.push(part);
            return;
        }
        const key = match[1].toLocaleLowerCase('tr');
        const value = match[2].toLocaleLowerCase('tr');
        if (key === 'kimden') result.from = value.replace(/^@/, '');
        else if (key === 'tarih') result.date = value;
        else if (key === 'var' && value) result.has.push(value);
        else if (key === 'sabit') result.pinned = value !== 'hayır';
    });
    result.text = rest.join(' ').toLocaleLowerCase('tr');
    return result;
}

function hasSearchFilters(parsed) {
    return !!(parsed.from || parsed.date || parsed.has.length || parsed.pinned);
}

function messageMatchesDate(createdAt, dateFilter) {
    if (!dateFilter) return true;
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return false;
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const today = startOfDay(new Date());
    const day = startOfDay(date);
    if (dateFilter === 'bugün' || dateFilter === 'bugun') return day === today;
    if (dateFilter === 'dün' || dateFilter === 'dun') return day === today - 86400000;
    if (dateFilter === 'hafta') return day >= today - 6 * 86400000;
    if (dateFilter === 'ay') return day >= today - 30 * 86400000;
    const m = dateFilter.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
    if (m) return day === new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
    return true;
}

// Filters run on the messages loaded in the conversation view.
function searchMessagesWithFilters(parsed) {
    const container = document.getElementById('chat-messages');
    searchResults = [];
    container?.querySelectorAll('.message[data-message-id]').forEach((el) => {
        const content = el.querySelector('.message-content')?.textContent || el.dataset.previewText || '';
        const sender = (el.dataset.senderName || '').toLocaleLowerCase('tr');
        const isMine = el.classList.contains('sent');
        if (parsed.text && !content.toLocaleLowerCase('tr').includes(parsed.text)) return;
        if (parsed.from) {
            const me = parsed.from === 'ben' || parsed.from === 'sen';
            if (me ? !isMine : !sender.includes(parsed.from)) return;
        }
        if (parsed.pinned && el.dataset.isPinned !== 'true') return;
        if (!messageMatchesDate(el.dataset.createdAt, parsed.date)) return;
        for (const has of parsed.has) {
            if (has.startsWith('dosya') && !el.querySelector('.message-image, .message-video, .message-audio, .message-file, [class*="message-file"]')) return;
            if (has.startsWith('bağlantı') || has.startsWith('baglanti') || has === 'link') {
                if (!el.querySelector('a.external-link, a[href^="http"]')) return;
            }
        }
        searchResults.push({
            id: el.dataset.messageId,
            content: content || el.dataset.previewText || '',
            sender: isMine ? 'Sen' : (el.dataset.senderName || 'Kullanıcı'),
            time: formatTime(el.dataset.createdAt)
        });
    });
    renderSearchResults(parsed.text);
}

function initMessageSearchFilters() {
    const input = document.getElementById('message-search-input');
    if (!input) return;
    input.addEventListener('input', renderMessageSearchHome);
    input.addEventListener('focus', renderMessageSearchHome);
    input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') saveRecentSearch(input.value);
        if (event.key === 'Escape') closeMessageSearch();
    });
    document.getElementById('msg-search-home')?.addEventListener('click', (event) => {
        const filter = event.target.closest('[data-search-filter]');
        const recent = event.target.closest('[data-recent-search]');
        if (event.target.closest('#msg-search-clear-recent')) {
            try { localStorage.removeItem(RECENT_SEARCH_KEY); } catch (_) { /* ignore */ }
            renderMessageSearchHome();
            return;
        }
        if (filter) {
            const token = filter.dataset.searchFilter;
            input.value = `${input.value.trim()} ${token}`.trim() + (token.endsWith(':') ? '' : ' ');
        } else if (recent) {
            input.value = recent.dataset.recentSearch;
        } else {
            return;
        }
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    document.getElementById('message-search-results')?.addEventListener('click', () => saveRecentSearch(input.value));
    document.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && currentConversation) {
            event.preventDefault();
            const panel = document.getElementById('message-search-panel');
            if (panel?.classList.contains('hidden')) toggleMessageSearch();
            input.focus();
            input.select();
        }
    });
    renderMessageSearchHome();
}

let currentSearchIndex = -1;

// Toggle message search panel
function toggleMessageSearch() {
    const panel = document.getElementById('message-search-panel');
    if (panel) {
        panel.classList.toggle('hidden');
        if (!panel.classList.contains('hidden')) {
            document.getElementById('message-search-input')?.focus();
        } else {
            closeMessageSearch();
        }
    }
}

// Close message search
function closeMessageSearch() {
    const panel = document.getElementById('message-search-panel');
    const input = document.getElementById('message-search-input');
    const results = document.getElementById('message-search-results');
    const nav = document.getElementById('message-search-nav');
    
    if (panel) panel.classList.add('hidden');
    if (input) input.value = '';
    if (results) results.innerHTML = '';
    if (nav) nav.classList.add('hidden');
    renderMessageSearchHome();
    
    searchResults = [];
    currentSearchIndex = -1;
    
    // Remove highlights
    document.querySelectorAll('.message-bubble.highlight').forEach(el => {
        el.classList.remove('highlight');
    });
}

// Search messages in current conversation
async function searchMessages(e) {
    const parsed = parseMessageSearchQuery(e.target.value);
    if (hasSearchFilters(parsed) && currentConversation) {
        searchMessagesWithFilters(parsed);
        return;
    }
    const query = e.target.value.trim().toLowerCase();
    const resultsContainer = document.getElementById('message-search-results');
    const nav = document.getElementById('message-search-nav');
    
    if (!query || query.length < 2 || !currentConversation) {
        if (resultsContainer) resultsContainer.innerHTML = '';
        if (nav) nav.classList.add('hidden');
        searchResults = [];
        return;
    }
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/messages/search?q=${encodeURIComponent(query)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success && data.data) {
            searchResults = data.data;
            renderSearchResults(query);
        } else {
            // Local search fallback
            searchMessagesLocally(query);
        }
    } catch (error) {
        console.error('Search error:', error);
        // Fallback to local search
        searchMessagesLocally(query);
    }
}

// Local search in loaded messages
function searchMessagesLocally(query) {
    const messagesContainer = document.getElementById('chat-messages');
    if (!messagesContainer) return;
    
    const messages = messagesContainer.querySelectorAll('.message');
    searchResults = [];
    
    messages.forEach(msgEl => {
        const content = msgEl.querySelector('.message-content')?.textContent?.toLowerCase();
        if (content && content.includes(query)) {
            const messageId = msgEl.dataset.messageId;
            const senderEl = msgEl.querySelector('.message-sender');
            const timeEl = msgEl.querySelector('.message-time');
            
            searchResults.push({
                id: messageId,
                content: msgEl.querySelector('.message-content')?.textContent,
                sender: senderEl?.textContent || 'Sen',
                time: timeEl?.textContent || ''
            });
        }
    });
    
    renderSearchResults(query);
}

// Render search results
function renderSearchResults(query) {
    const resultsContainer = document.getElementById('message-search-results');
    const nav = document.getElementById('message-search-nav');
    
    if (!resultsContainer) return;
    
    if (searchResults.length === 0) {
        resultsContainer.innerHTML = '<div class="no-results" style="padding: 12px; text-align: center; color: var(--color-text-tertiary);">Sonuç bulunamadı</div>';
        if (nav) nav.classList.add('hidden');
        return;
    }
    
    resultsContainer.innerHTML = searchResults.slice(0, 10).map((result, index) => {
        // Escape first (message text is user content), then highlight the query.
        const safeContent = escapeHtml(result.content || '');
        const highlightedContent = query
            ? safeContent.replace(new RegExp(`(${escapeRegExp(escapeHtml(query))})`, 'gi'), '<mark>$1</mark>')
            : safeContent;
        return `
            <div class="message-search-result-item" onclick="scrollToMessage('${result.id}', ${index})">
                <div class="result-info">
                    <span class="result-sender">${escapeHtml(result.sender || 'Kullanıcı')}</span>
                    <div class="result-content">${highlightedContent || ''}</div>
                    <span class="result-time">${escapeHtml(result.time || '')}</span>
                </div>
            </div>
        `;
    }).join('');
    
    if (nav && searchResults.length > 0) {
        nav.classList.remove('hidden');
        updateSearchCount();
    }
    
    currentSearchIndex = 0;
}

// Navigate search results
function navigateSearchResult(direction) {
    if (searchResults.length === 0) return;
    
    currentSearchIndex += direction;
    if (currentSearchIndex < 0) currentSearchIndex = searchResults.length - 1;
    if (currentSearchIndex >= searchResults.length) currentSearchIndex = 0;
    
    const result = searchResults[currentSearchIndex];
    if (result) {
        scrollToMessage(result.id, currentSearchIndex);
    }
    updateSearchCount();
}

// Update search count display
function updateSearchCount() {
    const countEl = document.getElementById('message-search-count');
    if (countEl) {
        countEl.textContent = `${currentSearchIndex + 1} / ${searchResults.length}`;
    }
}

// Scroll to message
function scrollToMessage(messageId, index = -1) {
    const messageEl = document.querySelector(`.message[data-message-id="${messageId}"]`);
    if (messageEl) {
        messageEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        
        // Highlight effect
        const bubble = messageEl.querySelector('.message-bubble');
        if (bubble) {
            bubble.classList.add('highlight');
            setTimeout(() => bubble.classList.remove('highlight'), 2000);
        }
        
        if (index >= 0) {
            currentSearchIndex = index;
            updateSearchCount();
        }
    }
}

// Escape regex special characters
function escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Forward message
let forwardingMessage = null;

function forwardMessage(messageId) {
    const messageEl = document.querySelector(`.message[data-message-id="${messageId}"]`);
    if (!messageEl) return;
    
    // Get message type and content
    const imageEl = messageEl.querySelector('.message-image img');
    const videoEl = messageEl.querySelector('.message-video video');
    const gifEl = messageEl.querySelector('.message-gif');
    const stickerEl = messageEl.querySelector('.message-sticker-emoji');
    const contentEl = messageEl.querySelector('.message-content');
    
    const senderEl = messageEl.querySelector('.message-sender');
    const sender = senderEl?.textContent || 'Sen';
    const structuredSharePayload = decodeSharePayloadFromAttribute(messageEl.dataset.structuredSharePayload);
    
    let content = '';
    let messageType = 'text';
    let fileUrl = null;
    let previewHtml = '';
    
    // Helper to extract path from full URL
    const extractPath = (url) => {
        if (!url) return null;
        try {
            // If it's already a relative path, return as is
            if (url.startsWith('/')) return url;
            // Extract path from full URL
            const urlObj = new URL(url);
            return urlObj.pathname;
        } catch {
            return url;
        }
    };
    
    if (imageEl) {
        messageType = 'image';
        fileUrl = extractPath(imageEl.src);
        content = '📷 Fotoğraf';
        previewHtml = `<img src="${imageEl.src}" class="forward-preview-image" alt="Resim">`;
    } else if (structuredSharePayload) {
        messageType = 'text';
        content = buildStructuredShareContent(structuredSharePayload);
        previewHtml = `<div class="forward-preview-text">${escapeHtml(messageEl.dataset.previewText || getMessagePreviewText({ content }))}</div>`;
    } else if (videoEl) {
        messageType = 'video';
        const videoSrc = videoEl.querySelector('source')?.src;
        fileUrl = extractPath(videoSrc);
        content = '🎥 Video';
        previewHtml = `<div class="forward-preview-media">🎥 Video</div>`;
    } else if (gifEl) {
        messageType = 'gif';
        fileUrl = extractPath(gifEl.src);
        content = '🎬 GIF';
        previewHtml = `<img src="${gifEl.src}" class="forward-preview-image" alt="GIF">`;
    } else if (stickerEl) {
        messageType = 'sticker';
        content = stickerEl.textContent;
        previewHtml = `<div class="forward-preview-sticker">${content}</div>`;
    } else if (contentEl) {
        content = contentEl.textContent;
        previewHtml = `<div class="forward-preview-text">${escapeHtml(content.substring(0, 150))}${content.length > 150 ? '...' : ''}</div>`;
    }
    
    forwardingMessage = {
        id: messageId,
        content: content,
        sender: sender,
        messageType: messageType,
        fileUrl: fileUrl
    };
    
    // Show forward modal
    const modal = document.getElementById('forward-modal');
    const preview = document.getElementById('forward-message-preview');
    
    if (preview) {
        preview.innerHTML = `
            <div class="forward-preview-header">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
                    <polyline points="15 14 20 9 15 4"/>
                    <path d="M4 20v-7a4 4 0 0 1 4-4h12"/>
                </svg>
                <span>${escapeHtml(sender)}</span>
            </div>
            ${previewHtml}
        `;
    }
    
    // Load conversations
    loadForwardConversations();
    
    if (modal) {
        modal.classList.remove('hidden');
    }
}

async function votePoll(pollId, optionIds) {
    try {
        const token = await window.electronAPI.store.get('token');
        if (!currentConversation) return;
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/polls/${pollId}/vote`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ optionIds })
        });
        const data = await response.json();
        if (data.success) {
            await refreshCurrentConversationMessages();
        } else {
            showToast(data.message || 'Oy kullanılamadı', 'error');
        }
    } catch (error) {
        console.error('Vote poll error:', error);
        showToast('Oy kullanılamadı', 'error');
    }
}

function openPollModal() {
    resetPollForm();
    openModal('poll-modal');
}

function createPollOptionRow(value = '') {
    const row = document.createElement('div');
    row.className = 'poll-option-row';
    row.innerHTML = `
        <span class="poll-option-index"></span>
        <input type="text" class="poll-option-input" placeholder="Seçenek">
        <button class="btn btn-icon btn-sm poll-option-remove" type="button" title="Seçeneği kaldır">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
        </button>
    `;
    const input = row.querySelector('.poll-option-input');
    if (input) input.value = value;
    return row;
}

function syncPollOptionIndexes() {
    const rows = document.querySelectorAll('#poll-option-list .poll-option-row');
    rows.forEach((row, index) => {
        const badge = row.querySelector('.poll-option-index');
        const input = row.querySelector('.poll-option-input');
        const removeBtn = row.querySelector('.poll-option-remove');
        if (badge) badge.textContent = String(index + 1);
        if (input) input.placeholder = `Seçenek ${index + 1}`;
        if (removeBtn) {
            removeBtn.classList.toggle('hidden', rows.length <= 2);
        }
    });
}

function ensureMinimumPollOptions() {
    const container = document.getElementById('poll-option-list');
    if (!container) return;

    while (container.children.length < 2) {
        container.appendChild(createPollOptionRow());
    }

    syncPollOptionIndexes();
}

function addPollOptionField(value = '') {
    const container = document.getElementById('poll-option-list');
    if (!container) return;
    if (container.children.length >= 8) {
        showToast('En fazla 8 seçenek ekleyebilirsiniz', 'warning');
        return;
    }

    container.appendChild(createPollOptionRow(value));
    syncPollOptionIndexes();
}

function resetPollForm() {
    const container = document.getElementById('poll-option-list');
    if (container) {
        container.innerHTML = '';
        container.appendChild(createPollOptionRow());
        container.appendChild(createPollOptionRow());
    }
    document.getElementById('poll-question').value = '';
    document.getElementById('poll-allow-multiple').checked = false;
    document.getElementById('poll-expires-at').value = '';
    const durationGroup = document.querySelector('[data-chip-group="poll-duration"]');
    setActiveChip(durationGroup, durationGroup?.querySelector('[data-minutes="0"]'));
    ensureMinimumPollOptions();
}

async function createPoll() {
    try {
        if (!currentConversation) return;
        const question = document.getElementById('poll-question')?.value?.trim();
        const optionInputs = document.querySelectorAll('.poll-option-input');
        const options = [...new Set(Array.from(optionInputs).map(input => input.value.trim()).filter(Boolean))];
        const allowMultiple = document.getElementById('poll-allow-multiple')?.checked;
        const expiresAtRaw = document.getElementById('poll-expires-at')?.value;
        const expiresAt = expiresAtRaw ? new Date(expiresAtRaw) : null;

        if (!question || options.length < 2) {
            showToast('Anket için soru ve en az 2 seçenek gerekli', 'error');
            return;
        }

        if (expiresAt && Number.isNaN(expiresAt.getTime())) {
            showToast('Geçerli bir bitiş tarihi girin', 'error');
            return;
        }

        if (expiresAt && expiresAt.getTime() <= Date.now()) {
            showToast('Bitiş tarihi gelecekte olmalı', 'error');
            return;
        }

        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats/${currentConversation.id}/polls`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                question,
                options,
                allowMultiple,
                expiresAt: expiresAt ? expiresAt.toISOString() : undefined
            })
        });
        const data = await response.json();
        if (data.success) {
            closeModal('poll-modal');
            resetPollForm();
            await refreshCurrentConversationMessages();
        } else {
            showToast(data.message || 'Anket oluşturulamadı', 'error');
        }
    } catch (error) {
        console.error('Create poll error:', error);
        showToast('Anket oluşturulamadı', 'error');
    }
}

// Load conversations for forwarding
async function loadForwardConversations() {
    const container = document.getElementById('forward-conversation-list');
    if (!container) return;
    
    container.innerHTML = '<div class="loading">Yükleniyor...</div>';
    
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/chats`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success && data.data) {
            container.innerHTML = data.data
                .filter(conv => conv.id !== currentConversation?.id)
                .map(conv => {
                    const otherUser = conv.otherUser || conv.other_user || null;
                    const name = conv.type === 'group'
                        ? (conv.name || 'Grup')
                        : (conv.name || otherUser?.displayName || otherUser?.display_name || otherUser?.username || 'Kullanıcı');
                    const rawAvatar = conv.type === 'group'
                        ? (conv.avatarUrl || conv.avatar_url)
                        : (conv.avatarUrl || conv.avatar_url || otherUser?.avatarUrl || otherUser?.avatar_url);
                    const avatar = conv.type === 'group'
                        ? (rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_GROUP)
                        : (rawAvatar ? getAvatarUrl(rawAvatar) : DEFAULT_AVATAR);
                    const type = conv.type === 'group' ? 'Grup' : 'Özel sohbet';
                    
                    return `
                        <div class="forward-conversation-item" onclick="sendForwardedMessage('${conv.id}')">
                            <div class="avatar">
                                <img src="${avatar}" alt="" onerror="this.src='${conv.type === 'group' ? DEFAULT_GROUP : DEFAULT_AVATAR}'">
                            </div>
                            <div class="conv-info">
                                <span class="conv-name">${escapeHtml(name)}</span>
                                <span class="conv-type">${type}</span>
                            </div>
                        </div>
                    `;
                }).join('');
                
            if (container.innerHTML === '') {
                container.innerHTML = '<div class="no-results" style="padding: 20px; text-align: center;">Başka sohbet yok</div>';
            }
        }
    } catch (error) {
        console.error('Load conversations error:', error);
        container.innerHTML = '<div class="error">Yüklenemedi</div>';
    }
}

// Send forwarded message
async function sendForwardedMessage(conversationId) {
    if (!forwardingMessage) return;
    
    try {
        const token = await window.electronAPI.store.get('token');
        
        let messageContent = '';
        let messageType = 'text';
        let fileUrl = null;
        
        // Handle different message types
        if (forwardingMessage.messageType === 'image' || forwardingMessage.messageType === 'gif') {
            // For images/gifs, include the URL and mark as forwarded
            messageContent = `↪️ ${forwardingMessage.sender} tarafından iletildi`;
            messageType = forwardingMessage.messageType;
            fileUrl = forwardingMessage.fileUrl;
        } else if (forwardingMessage.messageType === 'sticker') {
            messageContent = forwardingMessage.content;
            messageType = 'sticker';
        } else {
            // Text message - format nicely
            messageContent = `↪️ ${forwardingMessage.sender}: "${forwardingMessage.content}"`;
            messageType = 'text';
        }
        
        const body = {
            content: messageContent,
            messageType: messageType
        };
        
        if (fileUrl) {
            body.fileUrl = fileUrl;
        }
        
        const response = await fetch(`${API_URL}/chats/${conversationId}/messages`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(body)
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Mesaj iletildi', 'success');
            closeModal('forward-modal');
            forwardingMessage = null;
        } else {
            showToast(data.message || 'İletme başarısız', 'error');
        }
    } catch (error) {
        console.error('Forward error:', error);
        showToast('İletme hatası', 'error');
    }
}

window.sendForwardedMessage = sendForwardedMessage;

// Image Viewer
function openImageViewer(imageUrl) {
    // Create or get image viewer modal
    let viewer = document.getElementById('image-viewer-modal');
    
    if (!viewer) {
        viewer = document.createElement('div');
        viewer.id = 'image-viewer-modal';
        viewer.className = 'image-viewer-modal';
        viewer.innerHTML = `
            <div class="image-viewer-backdrop" onclick="closeImageViewer()"></div>
            <div class="image-viewer-content">
                <img src="" alt="Görüntü" id="image-viewer-img">
                <button class="image-viewer-close" onclick="closeImageViewer()">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <line x1="18" y1="6" x2="6" y2="18"/>
                        <line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                </button>
                <div class="image-viewer-actions">
                    <a id="image-viewer-download" href="" download class="btn btn-icon" title="İndir">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                            <polyline points="7 10 12 15 17 10"/>
                            <line x1="12" y1="15" x2="12" y2="3"/>
                        </svg>
                    </a>
                </div>
            </div>
        `;
        document.body.appendChild(viewer);
    }
    
    // Set image source
    const fullUrl = normalizeMediaUrl(imageUrl);
    const img = document.getElementById('image-viewer-img');
    const downloadLink = document.getElementById('image-viewer-download');
    
    if (img) img.src = fullUrl;
    if (downloadLink) downloadLink.href = fullUrl;
    
    viewer.classList.add('active');
    
    // Close on escape
    document.addEventListener('keydown', handleImageViewerEscape);
}

function closeImageViewer() {
    const viewer = document.getElementById('image-viewer-modal');
    if (viewer) {
        viewer.classList.remove('active');
    }
    document.removeEventListener('keydown', handleImageViewerEscape);
}

function handleImageViewerEscape(e) {
    if (e.key === 'Escape') {
        closeImageViewer();
    }
}

window.openImageViewer = openImageViewer;
window.closeImageViewer = closeImageViewer;

// ==================== FRIENDS SYSTEM ====================

// Load friends list
async function loadFriends() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/contacts`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        const friendItems = document.getElementById('friend-items');
        const emptyFriends = document.getElementById('empty-friends');
        
        if (!friendItems) return;

        if (data.success && data.data && data.data.length > 0) {
            friendsCache = data.data.map(entry => {
                const user = entry.user || entry.ContactUser || entry;
                if (!user || !user.id) return null;
                const nickname = entry.nickname || null;
                const displayName = nickname || user.displayName || user.display_name || user.username;
                return {
                    contactId: entry.id,
                    id: user.id,
                    username: user.username,
                    displayName: displayName,
                    nickname: nickname,
                    avatarUrl: user.avatarUrl || user.avatar_url,
                    status: user.status || 'offline',
                    lastSeen: user.lastSeen || user.last_seen || null,
                    isFavorite: !!entry.isFavorite,
                    note: entry.note || '',
                    tags: entry.tags || []
                };
            }).filter(Boolean);

            friendsCache.sort((a, b) => {
                if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
                return (a.displayName || '').localeCompare(b.displayName || '', 'tr');
            });

            friendItems.innerHTML = friendsCache.map(friend => {
                const avatarUrl = friend.avatarUrl ? getAvatarUrl(friend.avatarUrl) : DEFAULT_AVATAR;
                const status = friend.status || 'offline';
                const statusText = {
                    'online': 'Çevrimiçi',
                    'away': 'Uzakta',
                    'busy': 'Rahatsız Etmeyin',
                    'offline': 'Çevrimdışı'
                }[status] || 'Çevrimdışı';
                const tagsHtml = friend.tags?.length
                    ? `<div class="friend-item-tags">${friend.tags.map(tag => `
                            <span class="friend-tag" style="border-color:${tag.color || 'var(--color-border)'}; color:${tag.color || 'var(--color-text-secondary)'}">${escapeHtml(tag.name)}</span>
                        `).join('')}</div>`
                    : '';
                
                return `
                    <div class="friend-item${friend.isFavorite ? ' favorite' : ''}" data-user-id="${friend.id}" data-contact-id="${friend.contactId}" onclick="startChatWithUser(${friend.id})">
                        <div class="avatar avatar-md">
                            <img src="${avatarUrl}" alt="${escapeHtml(friend.displayName || friend.username)}" onerror="this.src='${DEFAULT_AVATAR}'">
                            <span class="status-indicator ${status}"></span>
                        </div>
                        <div class="friend-item-info">
                            <div class="friend-item-name">${escapeHtml(friend.displayName || friend.username)}${friend.isFavorite ? ' ★' : ''}</div>
                            <div class="friend-item-status">${statusText}</div>
                            ${tagsHtml}
                        </div>
                    </div>
                `;
            }).join('');
            
            emptyFriends?.classList.add('hidden');
        } else {
            friendsCache = [];
            friendItems.innerHTML = '';
            emptyFriends?.classList.remove('hidden');
        }

        renderConversations();
        
        const modal = document.getElementById('new-chat-modal');
        const searchInput = document.getElementById('user-search-input');
        if (modal && !modal.classList.contains('hidden') && newChatMode === 'chat') {
            const query = searchInput?.value || '';
            renderFriendSearchResults(filterFriends(query));
        }
    } catch (error) {
        console.error('Load friends error:', error);
    }
}

async function loadContactTags() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/contacts/tags`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (data.success) {
            contactTagsCache = data.data || [];
        }
    } catch (error) {
        console.error('Load contact tags error:', error);
    }
}

function renderContactTagList(selectedIds = []) {
    const list = document.getElementById('contact-tag-list');
    if (!list) return;
    if (!contactTagsCache.length) {
        list.innerHTML = '<div class="empty-text">Etiket yok</div>';
        return;
    }
    list.innerHTML = contactTagsCache.map(tag => {
        const checked = selectedIds.includes(tag.id);
        const color = tag.color || 'var(--color-border)';
        return `
            <label class="tag-chip" style="border-color:${color}; color:${color}">
                <input type="checkbox" value="${tag.id}" ${checked ? 'checked' : ''}>
                ${escapeHtml(tag.name)}
            </label>
        `;
    }).join('');
}

async function openEditContactModal(contactId) {
    const contact = friendsCache.find(f => String(f.contactId) === String(contactId));
    if (!contact) return;
    editingContactId = contact.contactId;
    await loadContactTags();
    renderContactTagList((contact.tags || []).map(t => t.id));
    const nicknameInput = document.getElementById('contact-nickname');
    const noteInput = document.getElementById('contact-note');
    const favoriteInput = document.getElementById('contact-favorite');
    if (nicknameInput) nicknameInput.value = contact.nickname || '';
    if (noteInput) noteInput.value = contact.note || '';
    if (favoriteInput) favoriteInput.checked = !!contact.isFavorite;
    openModal('edit-contact-modal');
}

async function saveContactEdits() {
    if (!editingContactId) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const nickname = document.getElementById('contact-nickname')?.value?.trim();
        const note = document.getElementById('contact-note')?.value?.trim();
        const isFavorite = document.getElementById('contact-favorite')?.checked;
        const selectedTagIds = Array.from(document.querySelectorAll('#contact-tag-list input[type="checkbox"]:checked'))
            .map(el => parseInt(el.value, 10))
            .filter(Boolean);

        const response = await fetch(`${API_URL}/users/me/contacts/${editingContactId}`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                nickname: nickname || null,
                note: note || null,
                isFavorite: !!isFavorite,
                tagIds: selectedTagIds
            })
        });
        const data = await response.json();
        if (data.success) {
            showToast('Arkadaş güncellendi', 'success');
            closeModal('edit-contact-modal');
            await loadFriends();
        } else {
            showToast(data.message || 'Güncelleme başarısız', 'error');
        }
    } catch (error) {
        console.error('Save contact error:', error);
        showToast('Güncelleme başarısız', 'error');
    }
}

async function toggleFavoriteContact(contactId) {
    const contact = friendsCache.find(f => String(f.contactId) === String(contactId));
    if (!contact) return;
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/contacts/${contactId}`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ isFavorite: !contact.isFavorite })
        });
        const data = await response.json();
        if (data.success) {
            await loadFriends();
        } else {
            showToast(data.message || 'İşlem başarısız', 'error');
        }
    } catch (error) {
        console.error('Toggle favorite error:', error);
        showToast('İşlem başarısız', 'error');
    }
}

async function createContactTag() {
    const name = document.getElementById('new-tag-name')?.value?.trim();
    const color = document.getElementById('new-tag-color')?.value;
    if (!name) {
        showToast('Etiket adı gerekli', 'error');
        return;
    }
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/contacts/tags`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ name, color })
        });
        const data = await response.json();
        if (data.success) {
            document.getElementById('new-tag-name').value = '';
            await loadContactTags();
            renderContactTagList(
                Array.from(document.querySelectorAll('#contact-tag-list input[type="checkbox"]:checked'))
                    .map(el => parseInt(el.value, 10))
                    .filter(Boolean)
            );
        } else {
            showToast(data.message || 'Etiket oluşturulamadı', 'error');
        }
    } catch (error) {
        console.error('Create tag error:', error);
        showToast('Etiket oluşturulamadı', 'error');
    }
}

// Context menu for friends list / placeholders
function showFriendContextMenu(e, userId, contactId) {
    const contextMenu = document.getElementById('context-menu');
    if (!contextMenu) return;

    const friend = friendsCache?.find(f => String(f.id) === String(userId));
    const favoriteLabel = friend?.isFavorite ? 'Favoriden Çıkar' : 'Favori Yap';

    const menuItems = `
        <li class="context-menu-item" data-action="start-chat" data-id="${userId}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
            </svg>
            Sohbeti Aç
        </li>
        <li class="context-menu-item" data-action="toggle-favorite" data-id="${userId}" data-contact-id="${contactId || ''}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
            </svg>
            ${favoriteLabel}
        </li>
        <li class="context-menu-item" data-action="edit-contact" data-id="${userId}" data-contact-id="${contactId || ''}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
            Etiket/Not Düzenle
        </li>
        <li class="context-menu-item" data-action="profile" data-id="${userId}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                <circle cx="12" cy="7" r="4"/>
            </svg>
            Profili Görüntüle
        </li>
        <li class="context-menu-divider"></li>
        <li class="context-menu-item danger" data-action="remove-friend" data-id="${userId}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                <circle cx="8.5" cy="7" r="4"/>
                <line x1="18" y1="8" x2="23" y2="13"/>
                <line x1="23" y1="8" x2="18" y2="13"/>
            </svg>
            Arkadaşlıktan Çıkar
        </li>
        <li class="context-menu-item danger" data-action="block" data-id="${userId}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16">
                <circle cx="12" cy="12" r="10"/>
                <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
            </svg>
            Kullanıcıyı Engelle
        </li>
    `;

    contextMenu.querySelector('.context-menu-list').innerHTML = menuItems;

    const menuWidth = 200;
    const menuHeight = 280;
    let x = e.clientX;
    let y = e.clientY;
    
    if (x + menuWidth > window.innerWidth) x = window.innerWidth - menuWidth - 10;
    if (y + menuHeight > window.innerHeight) y = window.innerHeight - menuHeight - 10;
    
    contextMenu.style.left = x + 'px';
    contextMenu.style.top = y + 'px';
    contextMenu.classList.remove('hidden');

    contextMenu.querySelectorAll('.context-menu-item').forEach(item => {
        item.onclick = () => handleChatContextAction(item.dataset.action, item.dataset.id);
    });
}

// Load friend requests
async function loadFriendRequests() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/friend-requests`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        const requestsContainer = document.getElementById('friend-requests');
        const requestsSection = document.getElementById('friend-requests-section');
        const requestCount = document.getElementById('request-count');
        const badge = document.getElementById('friend-request-badge');
        
        if (!requestsContainer) return;
        
        if (data.success && data.data && data.data.length > 0) {
            const requests = data.data;
            
            requestsContainer.innerHTML = requests.map(request => {
                const sender = request.Sender || request.sender || request;
                const avatarUrl = sender.avatar_url ? getAvatarUrl(sender.avatar_url) : DEFAULT_AVATAR;
                const note = request.message ? `<div class="friend-request-note">${escapeHtml(request.message)}</div>` : '';
                
                return `
                    <div class="friend-request-item" data-request-id="${request.id}">
                        <div class="avatar avatar-md">
                            <img src="${avatarUrl}" alt="${sender.display_name || sender.username}" onerror="this.src='${DEFAULT_AVATAR}'">
                        </div>
                        <div class="friend-request-info">
                            <div class="friend-request-name">${escapeHtml(sender.display_name || sender.username)}</div>
                            <div class="friend-request-username">@${escapeHtml(sender.username)}</div>
                            ${note}
                        </div>
                        <div class="friend-request-actions">
                            <button class="btn-accept" onclick="acceptFriendRequest(${request.id})" title="Kabul Et">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" width="16" height="16">
                                    <polyline points="20 6 9 17 4 12"/>
                                </svg>
                            </button>
                            <button class="btn-decline" onclick="declineFriendRequest(${request.id})" title="Reddet">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" width="16" height="16">
                                    <line x1="18" y1="6" x2="6" y2="18"/>
                                    <line x1="6" y1="6" x2="18" y2="18"/>
                                </svg>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');
            
            requestsSection?.classList.remove('hidden');
            if (requestCount) requestCount.textContent = requests.length;
            if (badge) {
                badge.textContent = requests.length;
                badge.classList.remove('hidden');
            }
        } else {
            requestsContainer.innerHTML = '<p style="color: var(--color-text-tertiary); font-size: 12px; text-align: center; padding: 8px;">Bekleyen istek yok</p>';
            if (requestCount) requestCount.textContent = '0';
            if (badge) badge.classList.add('hidden');
        }
    } catch (error) {
        console.error('Load friend requests error:', error);
    }
}

// Load friend requests count only (for badge on init)
async function loadFriendRequestsCount() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/friend-requests`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        const badge = document.getElementById('friend-request-badge');
        
        if (data.success && data.data && data.data.length > 0) {
            if (badge) {
                badge.textContent = data.data.length;
                badge.classList.remove('hidden');
            }
        } else {
            if (badge) badge.classList.add('hidden');
        }
    } catch (error) {
        console.error('Load friend requests count error:', error);
    }
}

// Accept friend request
async function acceptFriendRequest(requestId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/friend-requests/${requestId}/accept`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Arkadaşlık isteği kabul edildi!');
            loadFriendRequests();
            loadFriends();
            await loadConversations(); // Yeni sohbet oluşmuş
            
            // Eğer conversation ID döndüyse direkt aç
            if (data.conversationId) {
                switchTab('chats');
                setTimeout(() => openConversation(data.conversationId), 300);
            }
        } else {
            showToast(data.message || 'İstek kabul edilemedi', 'error');
        }
    } catch (error) {
        console.error('Accept friend request error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Decline friend request
async function declineFriendRequest(requestId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/users/me/friend-requests/${requestId}/reject`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Arkadaşlık isteği reddedildi');
            loadFriendRequests();
        } else {
            showToast(data.message || 'İstek reddedilemedi', 'error');
        }
    } catch (error) {
        console.error('Decline friend request error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Send friend request (from search results)
async function sendFriendRequest(userId) {
    try {
        const targetId = parseInt(userId, 10);
        if (!Number.isInteger(targetId)) {
            showToast('Geçersiz kullanıcı', 'error');
            return;
        }
        if (currentUser && targetId === currentUser.id) {
            showToast('Kendinize arkadaşlık isteği gönderemezsiniz', 'error');
            return;
        }
        const token = await window.electronAPI.store.get('token');
        const note = document.getElementById('friend-request-note')?.value?.trim();
        const response = await fetch(`${API_URL}/users/me/friend-requests`, {
            method: 'POST',
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ userId: targetId, message: note || undefined })
        });
        
        const data = await response.json();
        
        if (data.success) {
            showToast('Arkadaşlık isteği gönderildi!');
            closeModal('new-chat-modal');
        } else {
            showToast(data.message || 'İstek gönderilemedi', 'error');
        }
    } catch (error) {
        console.error('Send friend request error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// Start chat with existing friend
async function startChatWithUser(userId) {
    try {
        const token = await window.electronAPI.store.get('token');
        const targetId = parseInt(userId, 10);
        if (!Number.isInteger(targetId)) {
            showToast('Geçersiz kullanıcı', 'error');
            return;
        }
        const response = await fetch(`${API_URL}/chats`, {
            method: 'POST',
            headers: { 
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ userId: targetId })
        });
        const data = await response.json();
        if (data.success) {
            await loadConversations();
            const conversationId = data.data?.id || data.conversation?.id || data.conversationId;
            if (conversationId) {
                openConversation(conversationId);
            }
            closeModal('new-chat-modal');
            const searchInput = document.getElementById('user-search-input');
            const searchResults = document.getElementById('user-search-results');
            if (searchInput) searchInput.value = '';
            if (searchResults) searchResults.innerHTML = '';
            switchTab('chats');
        } else {
            showToast(data.message || 'Sohbet oluşturulamadı', 'error');
        }
    } catch (error) {
        console.error('Start chat error:', error);
        showToast('Bir hata oluştu', 'error');
    }
}

// ================ ADMIN COMMANDS SYSTEM ================

function parseCommandArgs(commandText) {
    return (commandText || '').match(/"[^"]+"|\S+/g) || [];
}

function stripQuotes(value) {
    return String(value || '').replace(/^"|"$/g, '');
}

function findMention(args) {
    return args.find(arg => arg.startsWith('@')) || '';
}

async function resolveUserId(token, raw) {
    const cleaned = String(raw || '').replace('@', '').trim();
    if (!cleaned) return null;
    if (/^\d+$/.test(cleaned)) return parseInt(cleaned, 10);

    try {
        const response = await fetch(`${API_URL}/users/search?q=${encodeURIComponent(cleaned)}&limit=5`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        const data = await response.json();
        if (!data.success || !Array.isArray(data.data)) return null;
        const exact = data.data.find(u => (u.username || '').toLowerCase() === cleaned.toLowerCase());
        return (exact || data.data[0])?.id || null;
    } catch (error) {
        console.warn('Resolve user failed:', error);
        return null;
    }
}

function handleAdminReauth(responseData) {
    if (responseData?.code === 'REAUTH_REQUIRED') {
        showToast('Admin işlemi için yeniden doğrulama gerekli (Ayarlar > Güvenlik).', 'error');
        return true;
    }
    return false;
}

// Check admin status
async function checkAdminStatus() {
    try {
        const token = await window.electronAPI.store.get('token');
        const response = await fetch(`${API_URL}/admin/commands`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        const data = await response.json();
        if (data.success) {
            isAdmin = data.isAdmin;
            adminCommands = data.commands || [];
            document.getElementById('rail-admin')?.classList.toggle('hidden', !isAdmin);
            console.log('Admin status:', isAdmin, 'Commands:', adminCommands.length);
        }
    } catch (error) {
        console.error('Check admin status error:', error);
    }
}

// Show command menu
function showCommandMenu(filter = '') {
    // Only show if user is admin
    if (!isAdmin || adminCommands.length === 0) return;
    
    // Remove existing menu
    hideCommandMenu();
    
    // Filter commands
    const filteredCommands = adminCommands.filter(cmd => 
        cmd.command.toLowerCase().includes(filter.toLowerCase()) ||
        cmd.description.toLowerCase().includes(filter.toLowerCase())
    );
    
    if (filteredCommands.length === 0) return;
    
    // Create menu
    const menu = document.createElement('div');
    menu.id = 'command-menu';
    menu.className = 'command-menu';
    
    menu.innerHTML = `
        <div class="command-menu-header">
            <span>⚡ Admin Komutları</span>
        </div>
        <div class="command-menu-list">
            ${filteredCommands.map((cmd, index) => `
                <div class="command-menu-item ${index === 0 ? 'selected' : ''}" 
                     data-command="${cmd.command}"
                     onclick="selectCommand('${cmd.command}')">
                    <div class="command-name">${cmd.command}</div>
                    <div class="command-desc">${cmd.description}</div>
                    <div class="command-usage">${cmd.usage}</div>
                </div>
            `).join('')}
        </div>
    `;
    
    // Position above input
    const inputArea = document.querySelector('.chat-input-area');
    if (inputArea) {
        inputArea.style.position = 'relative';
        inputArea.insertBefore(menu, inputArea.firstChild);
    }
}

// Hide command menu
function hideCommandMenu() {
    const menu = document.getElementById('command-menu');
    if (menu) menu.remove();
}

// Select command from menu
function selectCommand(command) {
    if (messageInput) {
        messageInput.value = command + ' ';
        messageInput.focus();
    }
    hideCommandMenu();
}

// Handle command input
function handleCommandInput(text) {
    if (!text.startsWith('/')) {
        hideCommandMenu();
        return false;
    }
    
    // Show command menu with filter
    const filter = text.substring(1); // Remove the /
    showCommandMenu(filter);
    return true;
}

// Execute command
async function executeCommand(commandText) {
    if (!commandText.startsWith('/')) return false;
    if (!isAdmin) {
        showToast('Bu işlem için admin yetkisi gerekli', 'error');
        return true;
    }
    
    const parts = parseCommandArgs(commandText).map(stripQuotes);
    const command = (parts[0] || '').toLowerCase();
    
    try {
        const token = await window.electronAPI.store.get('token');
        
        switch (command) {
            case '/clear':
                // /clear [number|all]
                const countArg = parts[1] || '10';
                
                if (!currentConversation) {
                    showToast('Önce bir sohbet seçin', 'error');
                    return true;
                }
                
                const clearResponse = await fetch(`${API_URL}/admin/clear/${currentConversation.id}`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ count: countArg })
                });
                
                const clearData = await clearResponse.json();
                if (handleAdminReauth(clearData)) return true;
                if (clearData.success) {
                    showToast(clearData.message, 'success');
                    // Reload messages
                    const messagesResponse = await fetch(`${API_URL}/chats/${currentConversation.id}/messages?limit=${MESSAGES_PER_PAGE}`, {
                        headers: { 'Authorization': `Bearer ${token}` }
                    });
                    const messagesData = await messagesResponse.json();
                    renderMessages(messagesData.data || []);
                } else {
                    showToast(clearData.message, 'error');
                }
                break;
                
            case '/premium':
                // /premium ver|al [plan] [user]
                const action = parts[1]?.toLowerCase();
                
                if (action === 'ver') {
                    // /premium ver basic @username veya /premium ver pro @username
                    const planOrUser = parts[2];
                    const plan = planOrUser?.startsWith('@') ? 'basic' : (planOrUser || 'basic');
                    const username = (parts[3] || (planOrUser?.startsWith('@') ? planOrUser : '') || '').replace('@', '');
                    
                    if (!username) {
                        showToast('Kullanım: /premium ver [basic|pro|ultimate] @kullanıcı', 'error');
                        return true;
                    }
                    
                    const giveResponse = await fetch(`${API_URL}/admin/premium/give`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({ username, plan })
                    });
                    
                    const giveData = await giveResponse.json();
                    if (handleAdminReauth(giveData)) return true;
                    showToast(giveData.message, giveData.success ? 'success' : 'error');
                    
                } else if (action === 'al') {
                    // /premium al @username
                    const username = parts[2]?.replace('@', '') || '';
                    
                    if (!username) {
                        showToast('Kullanım: /premium al @kullanıcı', 'error');
                        return true;
                    }
                    
                    const removeResponse = await fetch(`${API_URL}/admin/premium/remove`, {
                        method: 'POST',
                        headers: {
                            'Authorization': `Bearer ${token}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({ username })
                    });
                    
                    const removeData = await removeResponse.json();
                    if (handleAdminReauth(removeData)) return true;
                    showToast(removeData.message, removeData.success ? 'success' : 'error');
                    
                } else {
                    showToast('Kullanım: /premium ver|al [plan] @kullanıcı', 'error');
                }
                break;

            case '/badge': {
                const action = parts[1]?.toLowerCase();
                const mention = findMention(parts);
                const username = mention.replace('@', '');
                if (!username) {
                    showToast('Kullanım: /badge ver "Rozet" @kullanıcı [#RRGGBB] | /badge sil @kullanıcı', 'error');
                    return true;
                }

                const colorToken = parts.find(p => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(p));
                const labelTokens = parts.slice(2).filter(p => p !== mention && p !== colorToken);
                const badgeLabel = action === 'ver' ? labelTokens.join(' ').trim() : null;
                const badgeColor = colorToken || null;

                if (action !== 'ver' && action !== 'sil') {
                    showToast('Kullanım: /badge ver "Rozet" @kullanıcı [#RRGGBB] | /badge sil @kullanıcı', 'error');
                    return true;
                }
                if (action === 'ver' && !badgeLabel) {
                    showToast('Rozet adı gerekli', 'error');
                    return true;
                }

                const badgeResponse = await fetch(`${API_URL}/admin/badge`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ username, badgeLabel, badgeColor })
                });
                const badgeData = await badgeResponse.json();
                if (handleAdminReauth(badgeData)) return true;
                showToast(badgeData.message, badgeData.success ? 'success' : 'error');
                break;
            }

            case '/verify':
            case '/unverify': {
                const mention = findMention(parts);
                const username = mention.replace('@', '');
                if (!username) {
                    showToast('Kullanım: /verify @kullanıcı | /unverify @kullanıcı', 'error');
                    return true;
                }
                const isVerified = command === '/verify';
                const verifyResponse = await fetch(`${API_URL}/admin/badge`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ username, isVerified })
                });
                const verifyData = await verifyResponse.json();
                if (handleAdminReauth(verifyData)) return true;
                showToast(verifyData.message, verifyData.success ? 'success' : 'error');
                break;
            }

            case '/role': {
                const role = parts[1] === 'set' ? parts[2] : parts[1];
                const mention = findMention(parts);
                if (!role || !mention) {
                    showToast('Kullanım: /role [user|moderator|support|read-only|admin|superadmin] @kullanıcı', 'error');
                    return true;
                }
                const userId = await resolveUserId(token, mention);
                if (!userId) {
                    showToast('Kullanıcı bulunamadı', 'error');
                    return true;
                }
                const roleResponse = await fetch(`${API_URL}/admin/users/role`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ userId, role })
                });
                const roleData = await roleResponse.json();
                if (handleAdminReauth(roleData)) return true;
                showToast(roleData.message, roleData.success ? 'success' : 'error');
                break;
            }

            case '/ban': {
                const mention = findMention(parts);
                if (!mention) {
                    showToast('Kullanım: /ban [gün] @kullanıcı [sebep]', 'error');
                    return true;
                }
                const userId = await resolveUserId(token, mention);
                if (!userId) {
                    showToast('Kullanıcı bulunamadı', 'error');
                    return true;
                }
                const daysToken = parts.find(p => /^\d+$/.test(p));
                const until = daysToken ? new Date(Date.now() + parseInt(daysToken, 10) * 24 * 60 * 60 * 1000).toISOString() : null;
                const reason = parts
                    .slice(1)
                    .filter(p => p !== mention && p !== daysToken)
                    .join(' ')
                    .trim();
                const banResponse = await fetch(`${API_URL}/admin/users/ban`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ userId, until, reason: reason || null })
                });
                const banData = await banResponse.json();
                if (handleAdminReauth(banData)) return true;
                showToast(banData.message, banData.success ? 'success' : 'error');
                break;
            }

            case '/unban': {
                const mention = findMention(parts);
                if (!mention) {
                    showToast('Kullanım: /unban @kullanıcı', 'error');
                    return true;
                }
                const userId = await resolveUserId(token, mention);
                if (!userId) {
                    showToast('Kullanıcı bulunamadı', 'error');
                    return true;
                }
                const unbanResponse = await fetch(`${API_URL}/admin/users/unban`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ userId })
                });
                const unbanData = await unbanResponse.json();
                if (handleAdminReauth(unbanData)) return true;
                showToast(unbanData.message, unbanData.success ? 'success' : 'error');
                break;
            }

            case '/restrict':
            case '/unrestrict': {
                const mention = findMention(parts);
                if (!mention) {
                    showToast('Kullanım: /restrict [gün] @kullanıcı | /unrestrict @kullanıcı', 'error');
                    return true;
                }
                const userId = await resolveUserId(token, mention);
                if (!userId) {
                    showToast('Kullanıcı bulunamadı', 'error');
                    return true;
                }
                const daysToken = parts.find(p => /^\d+$/.test(p));
                const until = command === '/unrestrict'
                    ? null
                    : (daysToken ? new Date(Date.now() + parseInt(daysToken, 10) * 24 * 60 * 60 * 1000).toISOString() : null);
                const restrictResponse = await fetch(`${API_URL}/admin/users/restrict`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ userId, until })
                });
                const restrictData = await restrictResponse.json();
                if (handleAdminReauth(restrictData)) return true;
                showToast(restrictData.message, restrictData.success ? 'success' : 'error');
                break;
            }

            case '/force-reset': {
                const mention = findMention(parts);
                if (!mention) {
                    showToast('Kullanım: /force-reset on|off @kullanıcı', 'error');
                    return true;
                }
                const userId = await resolveUserId(token, mention);
                if (!userId) {
                    showToast('Kullanıcı bulunamadı', 'error');
                    return true;
                }
                const enabledToken = parts.find(p => ['on', 'off', 'true', 'false', '1', '0'].includes(p.toLowerCase()));
                const enabled = enabledToken ? ['on', 'true', '1'].includes(enabledToken.toLowerCase()) : true;
                const resetResponse = await fetch(`${API_URL}/admin/users/force-reset`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ userId, enabled })
                });
                const resetData = await resetResponse.json();
                if (handleAdminReauth(resetData)) return true;
                showToast(resetData.message, resetData.success ? 'success' : 'error');
                break;
            }

            case '/sessions': {
                const action = parts[1]?.toLowerCase();
                const mention = findMention(parts);
                if (action !== 'close' || !mention) {
                    showToast('Kullanım: /sessions close @kullanıcı', 'error');
                    return true;
                }
                const userId = await resolveUserId(token, mention);
                if (!userId) {
                    showToast('Kullanıcı bulunamadı', 'error');
                    return true;
                }
                const sessionsResponse = await fetch(`${API_URL}/admin/users/close-sessions`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ userId })
                });
                const sessionsData = await sessionsResponse.json();
                if (handleAdminReauth(sessionsData)) return true;
                showToast(sessionsData.message, sessionsData.success ? 'success' : 'error');
                break;
            }
                
            case '/gizlimesaj': {
                if (!currentConversation) {
                    showToast('Önce bir sohbet seçin', 'error');
                    return true;
                }
                // /gizlimesaj [süre_sn] mesaj  (süre opsiyonel, varsayılan 10)
                const rest = commandText.replace(/^\/gizlimesaj\s*/i, '');
                const durationMatch = rest.match(/^(\d{1,3})\s+([\s\S]+)$/);
                let duration = 10;
                let secretText = rest.trim();
                if (durationMatch) {
                    duration = parseInt(durationMatch[1], 10);
                    secretText = durationMatch[2].trim();
                }
                if (!secretText) {
                    showToast('Kullanım: /gizlimesaj [süre_sn] mesaj', 'error');
                    return true;
                }
                if (!window.socketManager?.connected) {
                    showToast('Bağlantı yok, gizli mesaj gönderilemedi', 'error');
                    return true;
                }
                window.socketManager.sendSecretMessage(currentConversation.id, secretText, duration);
                break;
            }

            default:
                showToast(`Bilinmeyen komut: ${command}`, 'error');
        }
        
        return true;
    } catch (error) {
        console.error('Execute command error:', error);
        showToast('Komut çalıştırılırken hata oluştu', 'error');
        return true;
    }
}

// Make functions globally available
window.acceptFriendRequest = acceptFriendRequest;
window.declineFriendRequest = declineFriendRequest;
window.sendFriendRequest = sendFriendRequest;
window.startChatWithUser = startChatWithUser;
window.shareSelectedContact = shareSelectedContact;
window.shareSelectedGroup = shareSelectedGroup;
window.joinSharedGroup = joinSharedGroup;
window.openGroupSharePreview = openGroupSharePreview;
window.selectCommand = selectCommand;

// Initialize on load
init();
