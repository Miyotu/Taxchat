// "Oynuyor: …" next to people. The app finds the running game (main-desktop.js), the
// server passes its name to friends and members of shared servers.
(function () {
'use strict';

const games = new Map(); // userId -> name
let own = null;

const label = (userId) => {
    const name = games.get(Number(userId));
    return name ? `Oynuyor: ${name}` : '';
};

/** Attributes for an element whose text is the game, or `otherwise` without one. */
window.gameLineAttrs = (userId, otherwise = '') => `data-game-of="${Number(userId)}" data-otherwise="${escapeHtml(otherwise)}"${label(userId) || otherwise ? '' : ' hidden'}`;
window.gameLineText = (userId, otherwise = '') => label(userId) || otherwise;

function paint(userId) {
    const selector = userId == null ? '[data-game-of]' : `[data-game-of="${Number(userId)}"]`;
    document.querySelectorAll(selector).forEach((element) => {
        const text = label(element.dataset.gameOf) || element.dataset.otherwise || '';
        element.textContent = text;
        element.title = label(element.dataset.gameOf);
        element.hidden = !text;
    });
    if (typeof updateChatHeader === 'function') updateChatHeader();
}

function tell() {
    window.socketManager?.socket?.emit('activity:set', { game: own });
}

function bind() {
    const socket = window.socketManager?.socket;
    if (!socket) {
        setTimeout(bind, 1000);
        return;
    }
    socket.on('activity:list', (list) => {
        games.clear();
        Object.entries(list || {}).forEach(([userId, name]) => games.set(Number(userId), String(name)));
        paint();
    });
    socket.on('activity:changed', ({ userId, game } = {}) => {
        if (game) games.set(Number(userId), String(game));
        else games.delete(Number(userId));
        paint(userId);
    });
    // The server forgets a game with the connection it came from.
    const start = () => {
        socket.emit('activity:list');
        if (own) tell();
    };
    socket.on('connect', start);
    if (socket.connected) start();
}
bind();

if (window.electronAPI.games) {
    const changed = (name) => {
        if (name === own) return;
        own = name || null;
        tell();
    };
    window.electronAPI.games.onChange(changed);
    window.electronAPI.games.watch().then(changed).catch(() => {});
}
})();
