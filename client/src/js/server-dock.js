// Beta: servers live in a box in the middle of the main rail instead of their
// own column. The box shows five; hovering it opens a menu with all of them.
// Turned on under Settings > Sunucular ("serverDockBeta" in the app store).
const SERVER_DOCK_SIZE = 5;
let serverDockEnabled = false;
let serverDockTimer = null;

const serverDock = document.getElementById('server-dock');
const serverDockList = document.getElementById('server-dock-list');
const serverDockMore = document.getElementById('server-dock-more');
const serverDockMenu = document.getElementById('server-dock-menu');
const serverDockMenuList = document.getElementById('server-dock-menu-list');

// The open server always stays in the box, taking the last place if needed.
function dockedServers() {
    const docked = communityServers.slice(0, SERVER_DOCK_SIZE);
    const active = communityServers.find((server) => Number(server.id) === Number(activeCommunityServer?.id));
    if (active && !docked.includes(active)) docked[SERVER_DOCK_SIZE - 1] = active;
    return docked;
}

function dockServerState(server) {
    const active = serverTabActive && Number(activeCommunityServer?.id) === Number(server.id);
    return `${active ? ' is-active' : ''}${server.unread && !server.notifications?.muted ? ' has-unread' : ''}`;
}

// Unread counts re-render often; leaving equal markup alone keeps focus and hover.
function setDockHtml(element, html) {
    if (element.dockHtml === html) return;
    const focusedId = element.contains(document.activeElement) ? document.activeElement.dataset.serverId : null;
    element.dockHtml = html;
    element.innerHTML = html;
    if (focusedId) element.querySelector(`[data-server-id="${focusedId}"]`)?.focus();
}

function renderServerDock() {
    if (!serverDock || !serverDockEnabled) return;
    const docked = dockedServers();
    const rest = communityServers.filter((server) => !docked.includes(server));
    setDockHtml(serverDockList, docked.map((server) => `
        <button class="srv-dock-btn${dockServerState(server)}" type="button" data-server-id="${server.id}" aria-label="${escapeServerText(server.name)}">
            <span class="srv-dock-icon">${serverIconHtml(server)}</span>${unreadBadgeHtml(server.mentions)}
        </button>`).join(''));

    const label = rest.length ? `${rest.length} sunucu daha` : 'Sunucu menüsü';
    serverDockMore.setAttribute('aria-label', label);
    serverDockMore.classList.toggle('has-mention', rest.some((server) => server.mentions > 0));
    serverDockMore.classList.toggle('has-unread', rest.some((server) => server.unread && !server.notifications?.muted));
    serverDockMore.textContent = rest.length ? `+${rest.length}` : communityServers.length ? '•••' : '+';

    setDockHtml(serverDockMenuList, communityServers.map((server, index) => `
        <button class="srv-dock-row${dockServerState(server)}" type="button" data-server-id="${server.id}" style="--i:${Math.min(index, 10)}">
            <span class="srv-dock-icon">${serverIconHtml(server)}</span>
            <span class="srv-dock-name">${escapeServerText(server.name)}</span>${unreadBadgeHtml(server.mentions)}
        </button>`).join('') || '<p class="srv-dock-empty">Henüz bir sunucuda değilsin.</p>');
    if (serverDock.classList.contains('is-open')) placeServerDockMenu();
}

// Centred on the box, but kept inside the window.
function placeServerDockMenu() {
    const box = serverDock.getBoundingClientRect();
    const top = document.querySelector('.app-rail').getBoundingClientRect().top + 8;
    const height = serverDockMenu.offsetHeight;
    const wanted = box.top + box.height / 2 - height / 2;
    const y = Math.max(top, Math.min(wanted, window.innerHeight - height - 8));
    serverDockMenu.style.top = `${y - box.top}px`;
}

function setServerDockOpen(open) {
    clearTimeout(serverDockTimer);
    if (!serverDock || serverDock.classList.contains('is-open') === open) return;
    if (open) {
        serverDockMenuList.scrollTop = 0;
        placeServerDockMenu();
    }
    serverDock.classList.toggle('is-open', open);
    serverDock.classList.toggle('is-opening', open);
    serverDockMore.setAttribute('aria-expanded', String(open));
    // Rows animate only on opening, not when an unread count redraws them.
    if (open) setTimeout(() => serverDock.classList.remove('is-opening'), 600);
}

function queueServerDock(open, delay) {
    clearTimeout(serverDockTimer);
    serverDockTimer = setTimeout(() => setServerDockOpen(open), delay);
}

function applyServerDock(enabled) {
    serverDockEnabled = !!enabled;
    document.documentElement.classList.toggle('server-dock-on', serverDockEnabled);
    applyPanelWidths();
    setServerDockOpen(false);
    renderServerDock();
}

async function openDockedServer(serverId) {
    setServerDockOpen(false);
    const alreadyOpen = Number(activeCommunityServer?.id) === Number(serverId);
    if (!serverTabActive) switchTab('servers');
    renderServerDock();
    // Coming back to the open server keeps the channel the user was in.
    if (alreadyOpen) return;
    try {
        await openCommunityServer(serverId);
    } catch (error) {
        showServerToast(error.message);
    }
}

serverDock?.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch') queueServerDock(true, 140);
});
serverDock?.addEventListener('pointerleave', (event) => {
    if (event.pointerType !== 'touch') queueServerDock(false, 220);
});
serverDock?.addEventListener('click', (event) => {
    const server = event.target.closest('[data-server-id]');
    if (server) openDockedServer(server.dataset.serverId);
    else if (event.target.closest('#server-dock-create')) {
        setServerDockOpen(false);
        openCreateServerModal();
    } else if (event.target.closest('#server-dock-more')) setServerDockOpen(true);
});
serverDock?.addEventListener('focusout', (event) => {
    if (event.relatedTarget && !serverDock.contains(event.relatedTarget)) setServerDockOpen(false);
});
serverDock?.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !serverDock.classList.contains('is-open')) return;
    event.stopPropagation();
    serverDockMore.focus();
    setServerDockOpen(false);
});
document.addEventListener('pointerdown', (event) => {
    if (serverDock && !serverDock.contains(event.target)) setServerDockOpen(false);
});
window.addEventListener('resize', () => setServerDockOpen(false));
window.addEventListener('message', (event) => {
    if (event.data?.type === 'aethrowire:server-dock') applyServerDock(event.data.enabled);
});

window.renderServerDock = renderServerDock;
window.electronAPI?.store?.get('serverDockBeta').then(applyServerDock).catch(() => {});
