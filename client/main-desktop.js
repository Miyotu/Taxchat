// Windows side of the app window: unread count on the taskbar, starting with the
// computer, and which game is running.
const { app, ipcMain, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const GAMES = require('./main-games');

const AUTOSTART_FLAG = '--autostart';
const GAME_POLL_MS = 15000;
const isWindows = process.platform === 'win32';

module.exports = (store, getWindow) => {
    const on = (key) => store.get(key) !== false;
    const live = () => {
        const window = getWindow();
        return window && !window.isDestroyed() ? window : null;
    };

    // ---- Unread count -------------------------------------------------------------
    // The page draws the number (it has a canvas), Windows only shows small pictures.

    let badge = { count: 0, image: null };

    function drawBadge() {
        const window = live();
        if (!window) return;
        const shown = on('taskbarBadge') && badge.count > 0;
        if (isWindows) {
            const image = shown && badge.image ? nativeImage.createFromDataURL(badge.image) : null;
            window.setOverlayIcon(image, shown ? `${badge.count} okunmamış mesaj` : '');
        } else {
            app.setBadgeCount(shown ? badge.count : 0);
        }
    }

    function clearBadge() {
        badge = { count: 0, image: null };
        drawBadge();
        live()?.flashFrame(false);
    }

    ipcMain.on('unread-count', (_event, count, image) => {
        badge = {
            count: Math.max(0, Number(count) || 0),
            image: typeof image === 'string' && image.startsWith('data:image/png;base64,') ? image : null
        };
        drawBadge();
    });
    ipcMain.on('logout', clearBadge);
    store.onDidChange('taskbarBadge', drawBadge);

    /** A message arrived: blink until the window is used, like other chat apps. */
    function flash() {
        const window = live();
        if (window && on('taskbarFlash') && !window.isFocused()) window.flashFrame(true);
    }

    // ---- Start with the computer ----------------------------------------------------
    // Written only when the setting changes, so turning it off in the Task Manager stays.

    store.onDidChange('startWithComputer', (enabled) => {
        if (!app.isPackaged) return; // would register electron.exe itself
        app.setLoginItemSettings({ openAtLogin: !!enabled, args: [AUTOSTART_FLAG] });
    });

    /** True when Windows started us and the user wants the window to stay away. */
    const startsHidden = () => process.argv.includes(AUTOSTART_FLAG) && on('startInTray');

    // ---- Running game -----------------------------------------------------------------
    // Only the names in the process list and Steam's own "running game" entry are read;
    // no game is opened or touched. Nothing but the game's name leaves this file.

    let system = null;
    let gameTimer = null;
    let game = null;

    function loadSystem() {
        if (system) return system;
        const koffi = require('koffi');
        const kernel32 = koffi.load('kernel32.dll');
        const advapi32 = koffi.load('advapi32.dll');
        const Entry = koffi.struct('PROCESSENTRY32W', {
            dwSize: 'uint32', cntUsage: 'uint32', th32ProcessID: 'uint32', th32DefaultHeapID: 'uintptr_t',
            th32ModuleID: 'uint32', cntThreads: 'uint32', th32ParentProcessID: 'uint32', pcPriClassBase: 'int32',
            dwFlags: 'uint32', szExeFile: koffi.array('char16', 260)
        });
        system = {
            entrySize: koffi.sizeof(Entry),
            snapshot: kernel32.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)'),
            first: kernel32.func('bool __stdcall Process32FirstW(intptr_t snapshot, _Inout_ PROCESSENTRY32W *entry)'),
            next: kernel32.func('bool __stdcall Process32NextW(intptr_t snapshot, _Inout_ PROCESSENTRY32W *entry)'),
            close: kernel32.func('bool __stdcall CloseHandle(intptr_t handle)'),
            read: advapi32.func('int32 __stdcall RegGetValueW(intptr_t key, str16 subKey, str16 name, uint32 flags, void *type, _Out_ uint8 *data, _Inout_ uint32 *size)')
        };
        return system;
    }

    function processNames() {
        const { entrySize, snapshot, first, next, close } = loadSystem();
        const names = new Set();
        const handle = snapshot(0x2, 0); // TH32CS_SNAPPROCESS
        if (Number(handle) === -1) return names;
        try {
            const entry = { dwSize: entrySize };
            for (let more = first(handle, entry); more; more = next(handle, entry)) names.add(String(entry.szExeFile).toLowerCase());
        } finally {
            close(handle);
        }
        return names;
    }

    function steamValue(name, type) {
        const data = Buffer.alloc(1040);
        const size = [data.length];
        // HKEY_CURRENT_USER; type: 0x2 text, 0x10 number
        if (loadSystem().read(-2147483647, 'Software\\Valve\\Steam', name, type, null, data, size) !== 0) return null;
        return type === 0x10 ? data.readUInt32LE(0) : data.toString('utf16le', 0, size[0]).replace(/\0+$/, '');
    }

    const steamNames = new Map();
    function steamGame() {
        const id = steamValue('RunningAppID', 0x10);
        if (!id || GAMES.notGames.has(id)) return null;
        if (steamNames.has(id)) return steamNames.get(id);
        let name = null;
        try {
            const root = path.join(steamValue('SteamPath', 0x2), 'steamapps');
            const libraries = fs.readFileSync(path.join(root, 'libraryfolders.vdf'), 'utf8');
            const folders = [root, ...[...libraries.matchAll(/"path"\s+"([^"]+)"/g)].map((match) => path.join(match[1].replace(/\\\\/g, '\\'), 'steamapps'))];
            const manifest = folders.map((folder) => path.join(folder, `appmanifest_${id}.acf`)).find((file) => fs.existsSync(file));
            name = manifest ? /"name"\s+"([^"]+)"/.exec(fs.readFileSync(manifest, 'utf8'))?.[1] || null : null;
        } catch (_error) { /* not installed the usual way */ }
        steamNames.set(id, name);
        return name;
    }

    function findGame() {
        const running = processNames();
        const known = Object.keys(GAMES.byProcess).find((name) => running.has(name));
        if (known) return GAMES.byProcess[known];
        return running.has('steam.exe') ? steamGame() : null; // the entry can outlive a crashed Steam
    }

    function setGame(name) {
        if (name === game) return;
        game = name;
        live()?.webContents.send('game-changed', game);
    }

    function checkGame() {
        try {
            setGame(on('showGameActivity') ? findGame() : null);
        } catch (error) {
            console.error('Game detection stopped:', error.message);
            stopGames();
        }
    }

    function stopGames() {
        clearInterval(gameTimer);
        gameTimer = null;
        game = null;
    }

    // The main page asks for it; login and other pages never do.
    ipcMain.handle('game-watch', () => {
        if (!isWindows) return null;
        stopGames();
        gameTimer = setInterval(checkGame, GAME_POLL_MS);
        checkGame();
        return game;
    });
    store.onDidChange('showGameActivity', () => { if (gameTimer) checkGame(); });

    return {
        flash,
        startsHidden,
        /** For every new window. */
        attach(window) {
            window.on('focus', () => window.flashFrame(false));
            window.on('show', drawBadge); // hiding in the tray removes the taskbar button
            window.webContents.on('did-navigate', stopGames);
        }
    };
};
