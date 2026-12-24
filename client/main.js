const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, Notification, session, desktopCapturer, systemPreferences, shell, screen } = require('electron');
const path = require('path');
const Store = require('electron-store');
const { autoUpdater } = require('electron-updater');
const log = require('electron-log');
const stopVoiceHelpers = require('./main-voice')(() => mainWindow);

// Disable GPU cache to prevent error messages
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-gpu-program-cache');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Developer mode flag - set to false for production builds
const isDevelopment = !app.isPackaged;

// Configure logging for auto-updater
log.transports.file.level = 'info';
autoUpdater.logger = log;

// Windows için App User Model ID - Bildirim adı için gerekli
if (process.platform === 'win32') {
    app.setAppUserModelId('AethroWire');
}

const store = new Store();
// See 'get-desktop-sources'. Slower than DirectX, so only where DirectX misses a monitor.
const captureWithoutDirectX = !!store.get('screenCaptureWithoutDirectX');
if (captureWithoutDirectX) app.commandLine.appendSwitch('disable-features', 'DirectXCapturer');
let missingScreens = 0;
let mainWindow;
const desktop = require('./main-desktop')(store, () => mainWindow);
let tray;
let isQuitting = false;
let isInstallingUpdate = false;
const SILENT_UPDATE_RESTART_DELAY_MS = 1500;

// Sadece tek bir instance çalıştır
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', (event, commandLine, workingDirectory) => {
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show(); // it may be hidden in the tray
            mainWindow.focus();
        }
    });
}

function createWindow() {
    // Kaydedilmiş pencere boyutlarını al
    const windowState = store.get('windowState', {
        width: 1200,
        height: 800,
        x: undefined,
        y: undefined
    });

    mainWindow = new BrowserWindow({
        width: windowState.width,
        height: windowState.height,
        x: windowState.x,
        y: windowState.y,
        minWidth: 800,
        minHeight: 600,
        frame: false, // Custom title bar için
        icon: path.join(__dirname, 'assets/images/logo.png'),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'src/preload.js'),
            nodeIntegrationInSubFrames: true,
            webSecurity: false // Allow external API connections
        },
        backgroundColor: '#1a1a2e',
        show: false
    });

    // CSP header'ı kaldır
    mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
        callback({
            responseHeaders: {
                ...details.responseHeaders,
                'Content-Security-Policy': ['']
            }
        });
    });

    // Kamera, mikrofon ve ekran paylaşımı izinlerini otomatik ver
    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
        // clipboard-sanitized-write: the copy buttons. Reading the clipboard stays blocked.
        const allowedPermissions = ['media', 'mediaKeySystem', 'display-capture', 'notifications', 'geolocation', 'clipboard-sanitized-write'];
        console.log('Permission requested:', permission);
        if (allowedPermissions.includes(permission)) {
            callback(true);
        } else {
            callback(false);
        }
    });

    // Ekran paylaşımı için permission check handler
    session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
        if (permission === 'media' || permission === 'display-capture') {
            return true;
        }
        return true;
    });

    // Token varsa direkt ana sayfaya, yoksa login'e git
    const token = store.get('token');
    if (token) {
        mainWindow.loadFile(path.join(__dirname, 'src/pages/main.html'));
    } else {
        mainWindow.loadFile(path.join(__dirname, 'src/pages/login.html'));
    }

    // A page that is replaced leaves no recording and no key watching behind.
    mainWindow.webContents.on('did-navigate', stopVoiceHelpers);
    mainWindow.webContents.on('render-process-gone', stopVoiceHelpers);

    // Pencere hazır olduğunda göster
    mainWindow.once('ready-to-show', () => {
        if (desktop.startsHidden()) {
            mainWindow.once('show', () => mainWindow.maximize()); // maximize() alone would show it
            return;
        }
        mainWindow.maximize();
        mainWindow.show();
    });
    desktop.attach(mainWindow);

    // Pencere kapatma işlemi - system tray'e küçült
    mainWindow.on('close', (event) => {
        if (!isQuitting) {
            event.preventDefault();
            mainWindow.hide();
            return false;
        }
        return true;
    });

    // Pencere boyutu/konumu değiştiğinde kaydet
    mainWindow.on('resize', saveWindowState);
    mainWindow.on('move', saveWindowState);

    // DevTools sadece development modunda aç
    if (isDevelopment) {
        mainWindow.webContents.openDevTools();
    }
}

function saveWindowState() {
    if (!mainWindow) return;
    
    const bounds = mainWindow.getBounds();
    store.set('windowState', {
        width: bounds.width,
        height: bounds.height,
        x: bounds.x,
        y: bounds.y
    });
}

function createTray() {
    try {
        // Logo.png dosyasından tray ikonu oluştur
        const iconPath = path.join(__dirname, 'assets/images/logo.png');
        let trayIcon = nativeImage.createFromPath(iconPath);
        
        // Tray için küçük boyut (16x16 veya 32x32)
        trayIcon = trayIcon.resize({ width: 16, height: 16 });
        
        tray = new Tray(trayIcon);
        
        const contextMenu = Menu.buildFromTemplate([
            {
                label: 'ChatFlow\'u Aç',
                click: () => {
                    mainWindow.show();
                    mainWindow.focus();
                }
            },
            {
                label: 'Ayarlar',
                click: () => {
                    mainWindow.show();
                    mainWindow.webContents.send('navigate', 'settings');
                }
            },
            { type: 'separator' },
            {
                label: 'Çıkış',
                click: () => {
                    isQuitting = true;
                    app.quit();
                }
            }
        ]);

        tray.setToolTip('ChatFlow');
        tray.setContextMenu(contextMenu);

        tray.on('click', () => {
            if (mainWindow.isVisible()) {
                mainWindow.hide();
            } else {
                mainWindow.show();
                mainWindow.focus();
            }
        });

        tray.on('double-click', () => {
            mainWindow.show();
            mainWindow.focus();
        });
        
        console.log('Tray created successfully');
    } catch (e) {
        console.error('Tray creation failed:', e);
        // Tray oluşturulamazsa devam et, uygulama çalışmaya devam etsin
    }
}

// IPC Handlers
ipcMain.handle('get-store-value', (event, key) => {
    return store.get(key);
});

ipcMain.handle('set-store-value', (event, key, value) => {
    if (value === undefined || value === null) {
        store.delete(key);
    } else {
        store.set(key, value);
    }
    return true;
});

ipcMain.handle('delete-store-value', (event, key) => {
    store.delete(key);
    return true;
});

// Pencere kontrolleri
ipcMain.on('minimize-window', () => {
    mainWindow.minimize();
});

ipcMain.on('maximize-window', () => {
    if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
    } else {
        mainWindow.maximize();
    }
});

ipcMain.on('close-window', () => {
    mainWindow.close();
});

// Sayfa değiştirme
ipcMain.on('navigate-to', (event, page) => {
    const pagePath = path.join(__dirname, `src/pages/${page}.html`);
    mainWindow.loadFile(pagePath);
});

// Bildirim göster
ipcMain.on('show-notification', (event, options) => {
    desktop.flash();
    if (Notification.isSupported()) {
        // PNG ikon kullan (Windows SVG desteklemez)
        const iconPath = path.join(__dirname, 'assets/icons/tray-icon.png');
        const fs = require('fs');
        const finalIcon = fs.existsSync(iconPath) ? iconPath : undefined;
        
        const notification = new Notification({
            title: options.title || 'ChatFlow',
            body: options.body || '',
            icon: finalIcon,
            silent: options.silent || false
        });

        notification.on('click', () => {
            mainWindow.show();
            mainWindow.focus();
            if (options.data) {
                mainWindow.webContents.send('notification-clicked', options.data);
            }
        });

        notification.show();
    }
});

// Logout
ipcMain.on('logout', () => {
    store.delete('token');
    store.delete('user');
    store.delete('preferredStatus');
    mainWindow.loadFile(path.join(__dirname, 'src/pages/login.html'));
});

ipcMain.on('open-external', (event, url) => {
    if (typeof url === 'string' && url.startsWith('http')) {
        shell.openExternal(url);
    }
});

// App ready
app.whenReady().then(() => {
    createWindow();
    createTray();
    setupAutoUpdater();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        } else {
            mainWindow.show();
        }
    });
});

// Tüm pencereler kapandığında
app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Uygulama kapanmadan önce
app.on('before-quit', () => {
    isQuitting = true;
});

// ==================== AUTO-UPDATER ====================

function setupAutoUpdater() {
    // Güncellemeleri arka planda indir, indirince sessiz kur.
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = false;

    // Güncelleme kontrolü
    autoUpdater.on('checking-for-update', () => {
        log.info('Güncelleme kontrol ediliyor...');
        sendUpdateStatus('checking');
    });

    // Güncelleme mevcut
    autoUpdater.on('update-available', (info) => {
        log.info('Güncelleme mevcut:', info.version);
        sendUpdateStatus('available', info);
        log.info('Güncelleme arka planda indiriliyor...');
    });

    // Güncelleme yok
    autoUpdater.on('update-not-available', (info) => {
        log.info('Güncelleme yok, mevcut sürüm güncel.');
        sendUpdateStatus('not-available', info);
    });

    // İndirme ilerlemesi
    autoUpdater.on('download-progress', (progress) => {
        log.info(`İndiriliyor: ${Math.round(progress.percent)}%`);
        sendUpdateStatus('downloading', {
            percent: progress.percent,
            transferred: progress.transferred,
            total: progress.total,
            bytesPerSecond: progress.bytesPerSecond
        });
    });

    // İndirme tamamlandı
    autoUpdater.on('update-downloaded', (info) => {
        log.info('Güncelleme indirildi:', info.version);
        const requireSignature = process.env.UPDATE_REQUIRE_SIGNATURE === 'true';
        if (requireSignature && !info?.sha512) {
            log.error('Imzasiz guncelleme reddedildi.');
            sendUpdateStatus('error', { message: 'Imzasiz guncelleme reddedildi.' });
            return;
        }
        sendUpdateStatus('downloaded', info);
        scheduleSilentUpdateInstall(info);
    });

    // Hata
    autoUpdater.on('error', (err) => {
        log.error('Güncelleme hatası:', err);
        sendUpdateStatus('error', { message: err.message });
    });

    // Uygulama başladıktan 5 saniye sonra güncelleme kontrolü
    setTimeout(() => {
        checkForUpdates();
    }, 5000);
}

function sendUpdateStatus(status, data = {}) {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Settings is an iframe inside the main page, and webContents.send() only
    // reaches the top frame.
    mainWindow.webContents.mainFrame.framesInSubtree.forEach((frame) => {
        frame.send('update-status', { status, ...data });
    });
}

function scheduleSilentUpdateInstall(info = {}) {
    if (isInstallingUpdate) {
        return;
    }

    isInstallingUpdate = true;
    log.info('Sessiz guncelleme kurulumu baslatiliyor...', info.version || '');
    sendUpdateStatus('installing', info);

    setTimeout(() => {
        try {
            isQuitting = true;
            autoUpdater.quitAndInstall(true, true);
        } catch (error) {
            isInstallingUpdate = false;
            log.error('Sessiz guncelleme kurulumu baslatilamadi:', error);
            sendUpdateStatus('error', { message: error.message });
        }
    }, SILENT_UPDATE_RESTART_DELAY_MS);
}

function checkForUpdates() {
    if (!app.isPackaged) {
        log.info('Geliştirme modunda güncelleme kontrolü atlandı.');
        return;
    }
    
    autoUpdater.checkForUpdates().catch(err => {
        log.error('Güncelleme kontrolü hatası:', err);
    });
}

// IPC: Manuel güncelleme kontrolü
ipcMain.handle('check-for-updates', async () => {
    try {
        if (!app.isPackaged) {
            return { success: false, message: 'Geliştirme modunda güncelleme kontrolü yapılamaz.' };
        }
        await autoUpdater.checkForUpdates();
        return { success: true };
    } catch (error) {
        log.error('Manuel güncelleme kontrolü hatası:', error);
        return { success: false, message: error.message };
    }
});

// IPC: Güncelleme indir
ipcMain.handle('download-update', async () => {
    try {
        await autoUpdater.downloadUpdate();
        return { success: true };
    } catch (error) {
        log.error('Güncelleme indirme hatası:', error);
        return { success: false, message: error.message };
    }
});

// IPC: Güncellemeyi yükle ve yeniden başlat
ipcMain.handle('install-update', () => {
    scheduleSilentUpdateInstall();
    return { success: true };
});

// IPC: Mevcut versiyon bilgisi
ipcMain.handle('get-app-version', () => {
    return app.getVersion();
});

// IPC: Ekran paylaşımı için kaynakları getir
ipcMain.handle('get-desktop-sources', async () => {
    try {
        const sources = await desktopCapturer.getSources({
            types: ['window', 'screen'],
            thumbnailSize: { width: 320, height: 180 }
        });
        // With two graphics cards (most gaming laptops) DirectX only sees the monitors of the
        // card we run on. The older Windows way sees all of them, but it has to be chosen
        // before the app starts: remember it for the next time.
        const found = sources.filter((source) => source.id.startsWith('screen:')).length;
        missingScreens = Math.max(0, screen.getAllDisplays().length - found);
        if (missingScreens && process.platform === 'win32' && !captureWithoutDirectX) {
            log.warn(`Screen capture: ${missingScreens} monitor(s) missing, next start without DirectX`);
            store.set('screenCaptureWithoutDirectX', true);
        }
        return sources.map(source => ({
            id: source.id,
            name: source.name,
            thumbnail: source.thumbnail.toDataURL()
        }));
    } catch (error) {
        console.error('Error getting desktop sources:', error);
        return [];
    }
});

// IPC: Listede eksik ekran var mı, yeniden başlatmak işe yarar mı
ipcMain.handle('get-screen-capture-state', () => ({
    missing: missingScreens,
    restartHelps: process.platform === 'win32' && !captureWithoutDirectX
}));

ipcMain.on('restart-app', () => {
    isQuitting = true;
    app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--autostart') });
    app.quit();
});

// IPC: Sistem medya izinlerini kontrol et
ipcMain.handle('check-media-permissions', async () => {
    if (process.platform === 'darwin') {
        const cameraStatus = systemPreferences.getMediaAccessStatus('camera');
        const micStatus = systemPreferences.getMediaAccessStatus('microphone');
        const screenStatus = systemPreferences.getMediaAccessStatus('screen');
        return { camera: cameraStatus, microphone: micStatus, screen: screenStatus };
    }
    // Windows ve Linux için her zaman granted döndür
    return { camera: 'granted', microphone: 'granted', screen: 'granted' };
});

// IPC: macOS için medya izni iste
ipcMain.handle('request-media-access', async (event, mediaType) => {
    if (process.platform === 'darwin') {
        return await systemPreferences.askForMediaAccess(mediaType);
    }
    return true;
});
