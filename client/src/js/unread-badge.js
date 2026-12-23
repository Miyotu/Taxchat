// How many messages wait: on the taskbar icon in the app, in the tab title on the web.
// Direct and group messages count one by one, servers only when somebody mentions you.
(function () {
'use strict';

const TITLE = document.title;
let timer = null;
let last = -1;
let missed = 0; // in the chat that is open, while the window is not in front

function total() {
    const chats = (typeof conversations === 'undefined' ? [] : conversations)
        .filter((item) => !(item.isMuted ?? item.is_muted))
        .reduce((sum, item) => sum + Number(item.unreadCount || item.unread_count || 0), 0);
    const servers = (typeof communityServers === 'undefined' ? [] : communityServers)
        .reduce((sum, server) => sum + Number(server.mentions || 0), 0);
    return chats + servers + missed;
}

function picture(count) {
    const size = 32;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    context.fillStyle = '#e5383b';
    context.beginPath();
    context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    context.fill();
    const text = count > 99 ? '99+' : String(count);
    context.fillStyle = '#fff';
    context.font = `700 ${[0, 24, 20, 15][text.length]}px "Segoe UI", sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, size / 2, size / 2 + 1);
    return canvas.toDataURL('image/png');
}

function update() {
    timer = null;
    const count = total();
    if (count === last) return;
    last = count;
    if (window.electronAPI.setUnread) window.electronAPI.setUnread(count, count ? picture(count) : null);
    else document.title = count ? `(${count > 99 ? '99+' : count}) ${TITLE}` : TITLE;
}

window.addMissedMessage = () => {
    missed += 1;
    window.updateUnreadBadge();
};
window.addEventListener('focus', () => {
    missed = 0;
    window.updateUnreadBadge();
});

/** Called wherever a count may have changed; many calls at once are one update. */
window.updateUnreadBadge = () => {
    timer = timer || setTimeout(update, 150);
};
})();
