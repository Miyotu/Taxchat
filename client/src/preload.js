const { contextBridge, ipcRenderer } = require('electron');

// Sound of a screen share: PCM from main-voice.js for the frame that asked for it.
let onShareAudio = null;
ipcRenderer.on('share-audio-data', (event, id, data) => onShareAudio?.(id, data));
ipcRenderer.on('share-audio-ended', (event, id) => onShareAudio?.(id, null));

// API'leri renderer process'e expose et
contextBridge.exposeInMainWorld('electronAPI', {
    // Store işlemleri
    store: {
        get: (key) => ipcRenderer.invoke('get-store-value', key),
        set: (key, value) => ipcRenderer.invoke('set-store-value', key, value),
        delete: (key) => ipcRenderer.invoke('delete-store-value', key)
    },

    // Pencere kontrolleri
    window: {
        minimize: () => ipcRenderer.send('minimize-window'),
        maximize: () => ipcRenderer.send('maximize-window'),
        close: () => ipcRenderer.send('close-window')
    },

    // Navigasyon
    navigate: (page) => ipcRenderer.send('navigate-to', page),

    // Bildirim
    notify: (options) => ipcRenderer.send('show-notification', options),

    // Logout
    logout: () => ipcRenderer.send('logout'),

    // External link
    openExternal: (url) => ipcRenderer.send('open-external', url),

    // Auto-Updater
    updater: {
        checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
        downloadUpdate: () => ipcRenderer.invoke('download-update'),
        installUpdate: () => ipcRenderer.invoke('install-update'),
        getAppVersion: () => ipcRenderer.invoke('get-app-version'),
        onUpdateStatus: (callback) => {
            ipcRenderer.on('update-status', (event, data) => callback(data));
        },
        removeUpdateListener: () => {
            ipcRenderer.removeAllListeners('update-status');
        }
    },

    // Event listeners
    on: (channel, callback) => {
        const validChannels = ['navigate', 'notification-clicked', 'theme-changed', 'update-status'];
        if (validChannels.includes(channel)) {
            ipcRenderer.on(channel, (event, ...args) => callback(...args));
        }
    },

    // Event listener kaldır
    removeAllListeners: (channel) => {
        const validChannels = ['navigate', 'notification-clicked', 'theme-changed', 'update-status'];
        if (validChannels.includes(channel)) {
            ipcRenderer.removeAllListeners(channel);
        }
    },

    // Ekran paylaşımı
    getDesktopSources: () => ipcRenderer.invoke('get-desktop-sources'),
    /** After getDesktopSources: { missing: monitors not in the list, restartHelps } */
    getScreenCaptureState: () => ipcRenderer.invoke('get-screen-capture-state'),
    restartApp: () => ipcRenderer.send('restart-app'),

    shareAudio: {
        /** Resolves with an id, or null when the sound cannot be recorded. */
        start: (sourceId) => ipcRenderer.invoke('share-audio-start', sourceId),
        stop: (id) => ipcRenderer.send('share-audio-stop', id),
        /** callback(id, bytes), bytes is null when the recording ended by itself */
        listen: (callback) => { onShareAudio = callback; }
    },

    // Keys that also work while another program is in front
    voiceKeys: {
        watch: (bindings) => ipcRenderer.invoke('voice-keys-watch', bindings),
        stop: () => ipcRenderer.send('voice-keys-stop'),
        onKey: (callback) => { ipcRenderer.on('voice-key', (event, name, down) => callback(name, down)); }
    },

    // Unread messages on the taskbar icon; image is a data URL of the number
    setUnread: (count, image) => ipcRenderer.send('unread-count', count, image),

    // Name of the running game, or null
    games: {
        watch: () => ipcRenderer.invoke('game-watch'),
        onChange: (callback) => { ipcRenderer.on('game-changed', (event, name) => callback(name)); }
    },

    // Medya izinleri
    checkMediaPermissions: () => ipcRenderer.invoke('check-media-permissions'),
    requestMediaAccess: (mediaType) => ipcRenderer.invoke('request-media-access', mediaType)
});

// Platform bilgisi
contextBridge.exposeInMainWorld('platform', process.platform);

// Title bar buttons never take focus. Otherwise the window gives it back to them
// on restore: a focus ring shows up by itself and Space minimises the app again.
window.addEventListener('mousedown', (event) => {
    if (event.target?.closest?.('.title-bar-btn')) event.preventDefault();
}, true);
