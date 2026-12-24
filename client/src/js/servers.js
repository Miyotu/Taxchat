const SERVER_API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;

let communityServers = [];
let activeCommunityServer = null;
let activeServerChannelId = null;
// On narrow windows the member list floats over the chat, so start with it closed.
let serverMembersVisible = window.innerWidth > 1100;
let serverInfoVisible = false;
let serverTabActive = false;
let lastRenderedServerMessage = null;
const seenServerMessageIds = new Set();
const serverVoicePresence = new Map(); // channelId -> participants[]
let activeVoiceChannelId = null;       // voice channel shown on the stage
const SERVER_GROUP_WINDOW_MS = 5 * 60 * 1000;

const VOICE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
const PIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 17v5"/><path d="M9 10.76V4h6v6.76l3 3.24v2H6v-2z"/></svg>';

function escapeServerText(value) {
    return String(value || '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[char]));
}

function serverMediaUrl(url) {
    if (!url) return '../../assets/images/default-avatar.svg';
    // Pictures that ship with the app (the bot's avatar) need no download.
    if (/^(?:\.\.\/\.\.)?\/assets\/images\//.test(url)) return `../../${url.replace(/^(?:\.\.\/)*\/?/, '')}`;
    if (/^https?:/i.test(url) || url.startsWith('data:')) return url;
    const base = SERVER_API_URL.replace(/\/api\/?$/, '');
    return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
}

function botBadgeHtml(user) {
    return user?.isBot ? '<img class="bot-badge" src="../../assets/images/badge-verified-bot.png" alt="Onaylanmış bot" title="Onaylanmış bot">' : '';
}

function verifiedServerHtml(server) {
    return server?.verified ? '<img class="bot-badge" src="../../assets/images/badge-verified-bot.png" alt="Onaylı sunucu" title="Onaylı sunucu">' : '';
}

function renderServerTitle() {
    const title = document.getElementById('server-channel-title');
    if (title && activeCommunityServer) title.innerHTML = `${escapeServerText(activeCommunityServer.name)}${verifiedServerHtml(activeCommunityServer)}`;
}

function serverInitials(name) {
    const words = String(name || '?').trim().split(/\s+/).filter(Boolean);
    const letters = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
    return letters.toLocaleUpperCase('tr');
}

function serverIconHtml(server) {
    return server?.iconUrl
        ? `<img src="${escapeServerText(serverMediaUrl(server.iconUrl))}" alt="">`
        : escapeServerText(serverInitials(server?.name));
}

function formatServerTime(value, withDate = false) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const time = date.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    if (!withDate) return time;
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return `Bugün ${time}`;
    if (date.toDateString() === yesterday.toDateString()) return `Dün ${time}`;
    return `${date.toLocaleDateString('tr-TR')} ${time}`;
}

async function serverAuthFetch(path, options = {}) {
    const token = await window.electronAPI?.store?.get('token');
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData;
    if (options.body && !isForm) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${SERVER_API_URL}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) {
        // A bare 404 from the API's catch-all means this API build has no /servers routes yet.
        if (response.status === 404 && String(data.path || '').startsWith('/api/servers')) {
            throw new Error('Bağlı olduğun AethroWire sunucusu bu özelliği henüz desteklemiyor. Sunucu (API) güncellendiğinde çalışacak.');
        }
        throw Object.assign(new Error(data.message || 'İstek başarısız'), { retryAfter: data.retryAfter });
    }
    return data;
}

function showServerToast(message) {
    if (typeof window.showToast === 'function') {
        window.showToast(message, 'error');
    } else {
        console.warn(message);
    }
}

function bindServerSocket() {
    const socket = window.socketManager?.socket;
    if (!socket) {
        setTimeout(bindServerSocket, 1000);
        return;
    }
    if (socket.__aethroServerBound) return;
    socket.__aethroServerBound = true;
    socket.on('server:message', (message) => appendServerMessage(message));
    socket.on('server:message-pinned', (message) => applyPinnedState(message));
    socket.on('srvvoice:presence', (data) => {
        if (!data?.channelId) return;
        serverVoicePresence.set(Number(data.channelId), data.participants || []);
        if (Number(data.serverId) === Number(activeCommunityServer?.id)) {
            renderServerChannels();
            renderVoiceStage();
        }
    });
}

// ---- Panels visibility --------------------------------------------------

function updateServerSidePanels() {
    // Discord hides the member list in voice channels; the stage needs the room.
    const open = serverTabActive && !!activeCommunityServer && !activeVoiceChannelId;
    document.getElementById('server-members')?.classList.toggle('hidden', !open || !serverMembersVisible || serverInfoVisible);
    document.getElementById('server-info-panel')?.classList.toggle('hidden', !open || !serverInfoVisible);
    document.getElementById('server-members-btn')?.classList.toggle('is-active', open && serverMembersVisible && !serverInfoVisible);
    document.getElementById('server-info-btn')?.classList.toggle('is-active', open && serverInfoVisible);
}

function onServerTabChange(active) {
    serverTabActive = !!active;
    document.getElementById('chat-sidebar')?.classList.toggle('is-server-mode', serverTabActive);
    applyPanelWidths();
    if (!serverTabActive) closeServerPopovers();
    else if (findServerChannel(activeServerChannelId)?.unread) scheduleMarkRead();
    updateServerSidePanels();
    window.renderServerDock?.();
}

function closeServerPopovers() {
    document.getElementById('server-pins-popover')?.classList.add('hidden');
    document.getElementById('server-pins-btn')?.classList.remove('is-active');
}

// ---- Server list ----------------------------------------------------------

async function loadCommunityServers() {
    bindServerSocket();
    try {
        const data = await serverAuthFetch('/servers');
        communityServers = data.data || [];
    } catch (error) {
        console.error('Sunucular yüklenemedi:', error);
    }
    refreshUnreadUi();
}


let openServerRequest = 0;

async function openCommunityServer(serverId) {
    const request = ++openServerRequest;
    const data = await serverAuthFetch(`/servers/${serverId}`);
    if (request !== openServerRequest) return; // another server or a channel was opened meanwhile
    activeCommunityServer = data.data;
    activeServerChannelId = null;
    Object.entries(activeCommunityServer.voicePresence || {}).forEach(([id, list]) => {
        serverVoicePresence.set(Number(id), list || []);
    });
    window.socketManager?.socket?.emit('srvvoice:presence-request', { serverId: activeCommunityServer.id });
    closeServerPopovers();
    document.getElementById('server-home')?.classList.add('hidden');
    document.getElementById('server-channels')?.classList.remove('hidden');
    renderServerTitle();
    applyServerPermissions();
    setServerReply(null);
    closeServerSearch();
    closeServerMenu();
    window.renderServerDock?.();
    renderServerChannels();
    renderServerMembers();
    renderServerInfo();
    updateServerSidePanels();
    const firstChannel = (activeCommunityServer.channels || []).find((channel) => channel.type !== 'voice');
    if (firstChannel) {
        await openServerChannel(firstChannel.id);
    } else {
        document.getElementById('server-stage-empty')?.classList.remove('hidden');
        document.getElementById('server-stage-chat')?.classList.add('hidden');
        document.getElementById('server-voice-stage')?.classList.add('hidden');
    }
}

// ---- Channels -------------------------------------------------------------

function channelRowHtml(channel) {
    const voice = channel.type === 'voice';
    const people = voice ? (serverVoicePresence.get(Number(channel.id)) || []) : [];
    const peopleHtml = people.length ? `
        <div class="srv-voice-people">
            ${people.map((person) => `
                <div class="srv-voice-person" data-person-id="${Number(person.id)}"${Number(person.id) === Number(window.currentUser?.id) ? '' : ` data-voice-person="${Number(person.id)}" data-voice-name="${escapeServerText(person.displayName || person.username)}"`}>
                    <img src="${escapeServerText(serverMediaUrl(person.avatarUrl))}" alt="">
                    <span>${escapeServerText(person.displayName || person.username)}</span>
                    ${person.isStreaming ? '<em class="srv-live">CANLI</em>' : ''}
                    ${person.isVideoOn ? '<i title="Kamera açık">📹</i>' : ''}
                    ${person.serverMuted ? '<i class="srv-server-muted" title="Bir yetkili tarafından susturuldu">🔇</i>' : person.isMuted ? '<i title="Mikrofon kapalı">🔇</i>' : ''}
                </div>
            `).join('')}
        </div>` : '';
    const muted = channelMuted(channel);
    const state = `${Number(activeServerChannelId) === Number(channel.id) ? ' is-active' : ''}${channel.unread && !muted ? ' is-unread' : ''}${muted ? ' is-muted' : ''}`;
    return `
        <button class="srv-channel-row${state}" type="button" data-channel-id="${channel.id}">
            <span class="srv-channel-icon">${voice ? VOICE_ICON : '#'}</span>
            <span class="srv-channel-name">${escapeServerText(channel.name)}</span>
            ${channel.isPrivate ? `<span class="srv-channel-lock" title="Özel kanal">${LOCK_ICON}</span>` : ''}
            ${voice && channel.userLimit ? `<span class="srv-channel-limit${people.length >= channel.userLimit ? ' is-full' : ''}">${people.length}/${channel.userLimit}</span>` : ''}
            ${unreadBadgeHtml(channel.mentions)}
        </button>${peopleHtml}
    `;
}

// ---- Permissions ----------------------------------------------------------

function can(perm) {
    const server = activeCommunityServer;
    if (!server) return false;
    if (server.role === 'owner') return true;
    const perms = server.permissions || {};
    return !!(perms.administrator || perms[perm]);
}

function canOpenServerSettings() {
    return ['manageServer', 'manageRoles', 'manageEmojis', 'viewAuditLog', 'kickMembers', 'banMembers', 'moderateMembers'].some(can);
}

function applyServerPermissions() {
    const owner = activeCommunityServer?.role === 'owner';
    document.querySelectorAll('#server-menu [data-perm], #server-attachment-menu [data-perm]').forEach((item) => {
        const key = item.dataset.perm;
        item.classList.toggle('hidden', !(key === 'settings' ? canOpenServerSettings() : can(key)));
    });
    document.querySelectorAll('[data-owner-only]').forEach((item) => item.classList.toggle('hidden', !owner));
    document.querySelectorAll('[data-member-only]').forEach((item) => item.classList.toggle('hidden', owner));
}

// ---- Channels and categories ---------------------------------------------

const COLLAPSED_KEY = 'aethrowire.serverCollapsedCategories';
const collapsedCategories = new Set((() => {
    try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]'); } catch (_error) { return []; }
})());
const CHEVRON_ICON = '<svg class="srv-category-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="m6 9 6 6 6-6"/></svg>';

function categoryBlockHtml(key, title, channels, { type = 'text', categoryId = null, empty = '' } = {}) {
    const collapsedKey = `${activeCommunityServer?.id}:${key}`;
    const collapsed = collapsedCategories.has(collapsedKey);
    // A collapsed category still shows the open channel and voice rooms with people in them.
    const visible = collapsed
        ? channels.filter((channel) => Number(channel.id) === Number(activeServerChannelId)
            || (channel.unread && !channelMuted(channel)) || channel.mentions
            || (serverVoicePresence.get(Number(channel.id)) || []).length)
        : channels;
    const addButton = can('manageChannels')
        ? `<button class="srv-category-add" type="button" data-create-channel="${type}" data-category-id="${categoryId || ''}" title="Kanal oluştur" aria-label="Kanal oluştur">+</button>`
        : '';
    const rows = visible.map(channelRowHtml).join('');
    return `
        <div class="srv-category-block${collapsed ? ' is-collapsed' : ''}"${categoryId ? ` data-category-id="${categoryId}"` : ''}>
            <div class="srv-category"${categoryId ? ` data-category-id="${categoryId}"` : ''}>
                <button class="srv-category-toggle" type="button" data-toggle-category="${escapeServerText(collapsedKey)}" aria-expanded="${!collapsed}">
                    ${CHEVRON_ICON}<span>${escapeServerText(title)}</span>
                </button>
                ${addButton}
            </div>
            <div class="srv-channel-list">${rows || (collapsed || !empty ? '' : `<p class="srv-channel-empty">${escapeServerText(empty)}</p>`)}</div>
        </div>
    `;
}

let drawnServerChannels = '';

function renderServerChannels() {
    if (!activeCommunityServer) return;
    const box = document.getElementById('server-channel-scroll');
    if (!box) return;
    const channels = activeCommunityServer.channels || [];
    const categories = activeCommunityServer.categories || [];
    const categoryIds = new Set(categories.map((category) => Number(category.id)));
    const loose = channels.filter((channel) => !channel.categoryId || !categoryIds.has(Number(channel.categoryId)));
    const byType = (list) => [...list.filter((c) => c.type !== 'voice'), ...list.filter((c) => c.type === 'voice')];
    const html = [
        categoryBlockHtml('text', 'Metin kanalları', loose.filter((c) => c.type !== 'voice'), { type: 'text', empty: 'Metin kanalı yok' }),
        categoryBlockHtml('voice', 'Ses kanalları', loose.filter((c) => c.type === 'voice'), { type: 'voice', empty: 'Ses kanalı yok' }),
        ...categories.map((category) => categoryBlockHtml(
            `cat-${category.id}`,
            category.name,
            byType(channels.filter((c) => Number(c.categoryId) === Number(category.id))),
            { type: 'text', categoryId: category.id, empty: 'Bu kategoride kanal yok' }
        ))
    ].join('');
    // Rebuilding swallows a click that is under way, so only do it for a real change.
    if (html !== drawnServerChannels) {
        box.innerHTML = html;
        drawnServerChannels = html;
    }
    const speaking = voiceManager()?.speakingUsers;
    box.querySelectorAll('.srv-voice-person').forEach((row) => {
        row.classList.toggle('is-speaking', !!speaking?.has(row.dataset.personId));
    });
    window.voiceUserMenu?.mark();
}

function toggleCategory(key) {
    if (collapsedCategories.has(key)) collapsedCategories.delete(key);
    else collapsedCategories.add(key);
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsedCategories])); } catch (_error) { /* ignore */ }
    renderServerChannels();
}

// ---- Members ----------------------------------------------------------------

function serverRoleById(id) {
    return (activeCommunityServer?.roles || []).find((role) => Number(role.id) === Number(id)) || null;
}

function memberRoles(member) {
    return (member?.roleIds || []).map(serverRoleById).filter(Boolean).sort((a, b) => b.position - a.position);
}

function memberColor(member) {
    return memberRoles(member).find((role) => role.color)?.color || '';
}

function findServerMember(userId) {
    return (activeCommunityServer?.members || []).find((member) => Number(member.user?.id) === Number(userId)) || null;
}

function memberIsOnline(member) {
    // You are online while you use the app, unless you chose to appear offline.
    if (Number(member?.user?.id) === Number(window.currentUser?.id)) {
        const own = window.currentUser?.status || member.user.status;
        return own !== 'offline' && own !== 'invisible';
    }
    const status = member?.user?.status;
    // Older API builds send no isOnline flag: fall back to the stored status.
    const online = typeof member?.isOnline === 'boolean' ? member.isOnline : !!status && status !== 'offline';
    return online && status !== 'offline' && status !== 'invisible';
}

function memberRowHtml(member) {
    const online = memberIsOnline(member);
    const self = Number(member.user.id) === Number(window.currentUser?.id);
    const status = online ? ((self ? window.currentUser?.status : member.user.status) || 'online') : 'offline';
    const color = memberColor(member);
    const topRole = memberRoles(member)[0];
    const sub = member.role === 'owner' ? 'Sunucu sahibi' : (topRole ? topRole.name : `@${member.user.username || ''}`);
    return `
        <div class="server-member-row user-profile-trigger${online ? '' : ' is-offline'}" data-user-id="${member.user.id}" role="button" tabindex="0">
            <span class="srv-member-avatar">
                <img src="${escapeServerText(serverMediaUrl(member.user.avatarUrl))}" alt="">
                ${online ? `<i class="srv-status-dot is-${escapeServerText(status)}" aria-hidden="true"></i>` : ''}
            </span>
            <div>
                <strong${color && online ? ` style="color:${escapeServerText(color)}"` : ''}>${escapeServerText(member.user.displayName)}${botBadgeHtml(member.user)}${member.role === 'owner' ? '<svg class="srv-owner-crown" viewBox="0 0 24 24" fill="currentColor" aria-label="Sunucu sahibi"><path d="m3 7 4.5 4L12 4l4.5 7L21 7l-2 12H5z"/></svg>' : ''}${memberTimedOut(member) ? '<span class="srv-timeout-mark" title="Zaman aşımında">⏱</span>' : ''}</strong>
                <span ${online ? window.gameLineAttrs(member.user.id, sub) : ''}>${escapeServerText(online ? window.gameLineText(member.user.id, sub) : sub)}</span>
            </div>
        </div>
    `;
}

function renderServerMembers() {
    const list = document.getElementById('server-member-list');
    if (!list || !activeCommunityServer) return;
    const members = [...(activeCommunityServer.members || [])]
        .sort((a, b) => String(a.user.displayName).localeCompare(String(b.user.displayName), 'tr'));
    const header = document.getElementById('server-members-header');
    if (header) header.textContent = `Üyeler — ${members.length}`;
    const online = members.filter(memberIsOnline);
    const offline = members.filter((member) => !memberIsOnline(member));
    list.innerHTML = `
        <div class="srv-member-group">Çevrimiçi — ${online.length}</div>
        ${online.map(memberRowHtml).join('') || '<p class="srv-member-empty">Şu an kimse çevrimiçi değil</p>'}
        ${offline.length ? `<div class="srv-member-group">Çevrimdışı — ${offline.length}</div>${offline.map(memberRowHtml).join('')}` : ''}
    `;
}

function renderServerInfo() {
    const body = document.getElementById('server-info-body');
    if (!body || !activeCommunityServer) return;
    const server = activeCommunityServer;
    const channels = server.channels || [];
    const created = server.createdAt ? new Date(server.createdAt).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
    const owner = (server.members || []).find((member) => member.role === 'owner');
    body.innerHTML = `
        <div class="srv-info-card srv-info-hero">
            <span class="srv-big-icon">${serverIconHtml(server)}</span>
            <h4>${escapeServerText(server.name)}${verifiedServerHtml(server)}</h4>
            <p>${escapeServerText(owner ? `Sahibi: ${owner.user.displayName}` : '')}</p>
        </div>
        <div class="srv-info-stats">
            <div class="srv-info-stat"><strong>${(server.members || []).length}</strong><span>Üye</span></div>
            <div class="srv-info-stat"><strong>${channels.length}</strong><span>Kanal</span></div>
        </div>
        <div class="srv-info-card">
            <h5>Oluşturulma</h5>
            <p>${escapeServerText(created)}</p>
        </div>
        <div class="srv-info-card">
            <h5>Rolün</h5>
            <p>${server.role === 'owner' ? 'Sunucu sahibi — kanal oluşturabilir, üye davet edebilir ve mesaj sabitleyebilirsin.' : 'Üye'}</p>
        </div>
    `;
}

async function openServerChannel(channelId) {
    if (!activeCommunityServer) return;
    const channel = (activeCommunityServer.channels || []).find((item) => Number(item.id) === Number(channelId));
    if (!channel) return;
    openServerRequest += 1;
    activeServerChannelId = channel.id;
    serverTyping.clear();
    closeServerPopovers();
    renderServerChannels();
    document.getElementById('server-stage-empty')?.classList.add('hidden');

    if (channel.type === 'voice') {
        activeVoiceChannelId = channel.id;
        document.getElementById('server-stage-chat')?.classList.add('hidden');
        document.getElementById('server-voice-stage')?.classList.remove('hidden');
        document.getElementById('server-voice-title').textContent = channel.name;
        document.getElementById('server-voice-server').textContent = activeCommunityServer.name;
        updateServerSidePanels();
        renderVoiceStage();
        return;
    }
    activeVoiceChannelId = null;
    updateServerSidePanels();

    document.getElementById('server-voice-stage')?.classList.add('hidden');
    document.getElementById('server-stage-chat')?.classList.remove('hidden');
    document.getElementById('server-stage-title').textContent = channel.name;
    document.getElementById('server-stage-icon').textContent = '#';
    document.getElementById('server-stage-server').textContent = activeCommunityServer.name;
    const input = document.getElementById('server-message-input');
    updateServerComposer();

    seenServerMessageIds.clear();
    if (stagedAttachmentChannelId !== Number(channel.id)) serverAttachments?.clear();
    stagedAttachmentChannelId = Number(channel.id);
    lastRenderedServerMessage = null;
    serverMessageList = [];
    serverMessagesById.clear();
    serverNewAfterId = null;
    if (serverReplyTarget && Number(serverReplyTarget.channelId) !== Number(channel.id)) setServerReply(null);
    const box = document.getElementById('server-messages');
    box.innerHTML = `
        <div class="srv-welcome">
            <div class="server-stage-empty-icon" aria-hidden="true">#</div>
            <h2>#${escapeServerText(channel.name)} kanalına hoş geldin!</h2>
            <p>Bu, #${escapeServerText(channel.name)} kanalının başlangıcı.</p>
        </div>
    `;
    window.socketManager?.socket?.emit('server:join', { channelId: channel.id });
    const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${channel.id}/messages`);
    if (Number(activeServerChannelId) !== Number(channel.id)) return; // user switched meanwhile
    serverNewAfterId = channel.unread && Number.isFinite(data.lastReadId) ? data.lastReadId : null;
    // Messages that arrived over the socket while loading are kept in order.
    const loaded = new Map([...(data.data || []), ...serverMessageList].map((message) => [Number(message.id), message]));
    serverMessageList = [...loaded.values()].sort((a, b) => a.id - b.id);
    serverMessagesById.clear();
    serverMessageList.forEach((message) => {
        serverMessagesById.set(Number(message.id), message);
        seenServerMessageIds.add(message.id);
    });
    rerenderServerMessages();
    const divider = box.querySelector('.srv-new-divider');
    if (divider) divider.scrollIntoView({ block: 'center' });
    else box.scrollTop = box.scrollHeight;
    if (isViewingServerChannel(channel.id)) markServerChannelRead(channel.id);
    input?.focus();
}

// ---- Messages ---------------------------------------------------------------

// Escape first, then turn bare http(s) links into anchors (opened externally by chat.js)
// and :name: into the server's custom emoji.
// Links are split off first, so a mention or emoji pattern inside a URL stays untouched.
function formatServerContent(text, mentions = null) {
    const emojis = new Map((activeCommunityServer?.emojis || []).map((emoji) => [emoji.name, emoji]));
    const plain = (part) => highlightMentions(escapeServerText(part), mentions).replace(/:([a-z0-9_]{2,32}):/g, (match, name) => {
        const emoji = emojis.get(name);
        return emoji
            ? `<img class="srv-custom-emoji" src="${escapeServerText(serverMediaUrl(emoji.imageUrl))}" alt=":${name}:" title=":${name}:">`
            : match;
    });
    return window.MessageFormat.format(text, { plain, codeBlock: renderCodeBlock });
}

// The author as shown in this server (nickname and server avatar).
function serverAuthor(user) {
    return findServerMember(user?.id)?.user || user || null;
}

function formatFileBytes(bytes) {
    const size = Number(bytes) || 0;
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function serverAttachmentHtml(message) {
    const type = message.messageType || 'text';
    const url = message.fileUrl ? serverMediaUrl(message.fileUrl) : '';
    const safeUrl = escapeServerText(url);
    switch (type) {
        case 'image':
        case 'gif':
            return url ? `<button class="srv-msg-media" type="button" data-open-media="${safeUrl}"><img src="${safeUrl}" alt="${type === 'gif' ? 'GIF' : 'Resim'}" loading="lazy"></button>` : '';
        case 'video':
            return url ? `<div class="srv-msg-media"><video src="${safeUrl}" controls preload="metadata"></video></div>` : '';
        case 'sticker':
            return url
                ? `<img class="srv-msg-sticker" src="${safeUrl}" alt="Çıkartma">`
                : `<span class="srv-msg-sticker-emoji">${escapeServerText(message.content)}</span>`;
        case 'audio': {
            const voiceNote = /^voice-note-/i.test(message.fileName || '') || !message.fileName;
            return `
                <div class="message-audio srv-msg-audio">
                    <div class="message-audio-player vm-player" data-wave-seed="${escapeServerText(String(message.id))}">
                        <div class="vm-head">
                            <span class="vm-head-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 11v2"/></svg></span>
                            <div class="vm-head-text">
                                <strong class="message-audio-label">${escapeServerText(voiceNote ? 'Sesli mesaj' : message.fileName)}</strong>
                                <small>${message.fileSize ? escapeServerText(formatFileBytes(message.fileSize)) : 'Ses kaydı'}</small>
                            </div>
                        </div>
                        <div class="vm-body">
                            <button class="message-audio-toggle vm-play" type="button" data-audio-toggle aria-label="Ses kaydını oynat">
                                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 6.82v10.36c0 .79.87 1.26 1.54.84l8.2-5.18a1 1 0 0 0 0-1.68l-8.2-5.18A1 1 0 0 0 8 6.82Z"/></svg>
                            </button>
                            <div class="vm-wave" data-audio-wave role="slider" tabindex="0" aria-label="Ses kaydı konumu" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div>
                            <button class="vm-speed" type="button" data-audio-speed title="Oynatma hızı">1x</button>
                        </div>
                        <div class="vm-times"><span data-audio-current>00:00</span><span data-audio-duration>00:00</span></div>
                        <div class="vm-foot">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                            <input class="vm-volume" type="range" min="0" max="1" step="0.05" value="1" data-audio-volume aria-label="Ses düzeyi">
                        </div>
                        <input class="message-audio-progress" type="range" min="0" max="100" step="0.1" value="0" data-audio-progress hidden aria-hidden="true" tabindex="-1">
                        <audio class="message-audio-element" preload="metadata" src="${safeUrl}" data-audio-source></audio>
                    </div>
                </div>`;
        }
        case 'file':
            return url ? `
                <a class="srv-msg-file" href="${safeUrl}" data-url="${safeUrl}" target="_blank" rel="noopener noreferrer" download="${escapeServerText(message.fileName || 'dosya')}">
                    <span class="srv-msg-file-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg></span>
                    <span class="srv-msg-file-text"><strong>${escapeServerText(message.fileName || 'Dosya')}</strong><small>${escapeServerText(formatFileBytes(message.fileSize))}</small></span>
                    <span class="srv-msg-file-dl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg></span>
                </a>` : '';
        default:
            return '';
    }
}

const MSG_ICONS = {
    reply: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 14 4 9l5-5"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
    delete: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>'
};

function isOwnServerMessage(message) {
    return Number(message?.user?.id) === Number(window.currentUser?.id);
}

function serverMessageActionsHtml(message) {
    const own = isOwnServerMessage(message);
    const button = (action, title, icon, cls = '') => `<button type="button" class="${cls}" data-msg-action="${action}" title="${title}" aria-label="${title}">${icon}</button>`;
    return `
        <div class="srv-msg-actions">
            ${button('react', 'Tepki ekle', REACT_ICON)}
            ${button('reply', 'Yanıtla', MSG_ICONS.reply)}
            ${own && (message.messageType || 'text') === 'text' ? button('edit', 'Düzenle', MSG_ICONS.edit) : ''}
            ${can('manageMessages') ? button('pin', message.isPinned ? 'Sabitlemeyi kaldır' : 'Sabitle', PIN_ICON) : ''}
            ${own || can('manageMessages') ? button('delete', 'Sil', MSG_ICONS.delete, 'is-danger') : ''}
            ${button('more', 'Diğer', MSG_ICONS.more)}
        </div>`;
}

function serverReplyHtml(message) {
    const reply = message.replyTo;
    if (!reply) return '';
    if (reply.deleted || !reply.user) {
        return '<div class="srv-reply-ref is-deleted"><span class="srv-reply-spine"></span><em>Orijinal mesaj silindi</em></div>';
    }
    const preview = window.MessageFormat.toPlain(reply.content) || ({ image: 'Resim', gif: 'GIF', video: 'Video', audio: 'Sesli mesaj', file: 'Dosya', sticker: 'Çıkartma' }[reply.messageType] || '');
    return `
        <button type="button" class="srv-reply-ref" data-jump-reply="${reply.id}">
            <span class="srv-reply-spine"></span>
            <img src="${escapeServerText(serverMediaUrl(serverAuthor(reply.user).avatarUrl))}" alt="">
            <strong>${escapeServerText(serverAuthor(reply.user).displayName)}</strong>
            <span>${escapeServerText(preview)}</span>
        </button>`;
}

function serverMessageBodyHtml(message) {
    const text = message.content && message.messageType !== 'sticker'
        ? `<div class="srv-msg-text${isCustomEmojiOnly(message.content, new Set((activeCommunityServer?.emojis || []).map((emoji) => emoji.name))) ? ' is-emoji-only' : ''}">${formatServerContent(message.content, message.mentions)}${message.editedAt ? '<span class="srv-msg-edited" title="Düzenlendi">(düzenlendi)</span>' : ''}</div>`
        : '';
    return `${text}${serverAttachmentHtml(message)}${serverRolePickerHtml(message)}${linkPreviewSlotHtml(message)}${serverReactionsHtml(message)}`;
}

function serverMessageHtml(message, grouped) {
    const actions = serverMessageActionsHtml(message);
    if (grouped) {
        return `
            <span class="srv-msg-time-inline">${escapeServerText(formatServerTime(message.createdAt))}</span>
            <div class="srv-msg-main">${serverMessageBodyHtml(message)}</div>
            ${actions}
        `;
    }
    const member = findServerMember(message.user?.id);
    const author = serverAuthor(message.user);
    const color = memberColor(member);
    const userId = message.user?.id || '';
    return `
        ${serverReplyHtml(message)}
        <img class="user-profile-trigger" data-user-id="${userId}" src="${escapeServerText(serverMediaUrl(author?.avatarUrl))}" alt="">
        <div class="srv-msg-main">
            <header><strong class="user-profile-trigger" data-user-id="${userId}"${color ? ` style="color:${escapeServerText(color)}"` : ''}>${escapeServerText(author?.displayName || 'Kullanıcı')}${botBadgeHtml(author)}</strong><time>${escapeServerText(formatServerTime(message.createdAt, true))}</time></header>
            ${serverMessageBodyHtml(message)}
        </div>
        ${actions}
    `;
}

// Ordered messages of the open channel, so edits and deletions can regroup the list.
let serverMessageList = [];
const serverMessagesById = new Map();
let serverNewAfterId = null; // last message read before the channel was opened

function firstNewServerMessageId() {
    if (serverNewAfterId === null) return null;
    return serverMessageList.find((message) => message.id > serverNewAfterId && !isOwnServerMessage(message))?.id ?? null;
}

function serverMessageRow(message, previous) {
    const grouped = !!previous
        && !message.replyTo
        && previous.user?.id === message.user?.id
        && Math.abs(new Date(message.createdAt) - new Date(previous.createdAt)) < SERVER_GROUP_WINDOW_MS;
    const row = document.createElement('article');
    row.className = `server-message${grouped ? ' is-grouped' : ''}${message.isPinned ? ' is-pinned' : ''}${message.replyTo ? ' has-reply' : ''}${mentionsMe(message) ? ' is-mentioned' : ''}`;
    row.dataset.messageId = message.id;
    row.innerHTML = serverMessageHtml(message, grouped);
    row.querySelectorAll('.message-audio-player').forEach((player) => {
        if (typeof bindAudioPlayer === 'function') bindAudioPlayer(player);
    });
    observeLinkPreviews(row);
    return row;
}

function appendServerMessage(message) {
    if (!message || Number(message.channelId) !== Number(activeServerChannelId)) return;
    if (seenServerMessageIds.has(message.id)) return;
    seenServerMessageIds.add(message.id);
    const box = document.getElementById('server-messages');
    if (!box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.appendChild(serverMessageRow(message, lastRenderedServerMessage));
    serverMessageList.push(message);
    serverMessagesById.set(Number(message.id), message);
    lastRenderedServerMessage = message;
    if (nearBottom || isOwnServerMessage(message)) box.scrollTop = box.scrollHeight;
}

function rerenderServerMessages() {
    const box = document.getElementById('server-messages');
    if (!box) return;
    const scroll = box.scrollTop;
    box.querySelectorAll('.server-message, .srv-new-divider').forEach((row) => row.remove());
    let previous = null;
    const firstNewId = firstNewServerMessageId();
    serverMessageList.forEach((message) => {
        if (message.id === firstNewId) {
            box.insertAdjacentHTML('beforeend', '<div class="srv-new-divider" role="separator"><span>Yeni mesajlar</span></div>');
            previous = null;
        }
        box.appendChild(serverMessageRow(message, previous));
        previous = message;
    });
    lastRenderedServerMessage = previous;
    box.scrollTop = scroll;
}

function applyServerMessageUpdate(message) {
    if (!message || Number(message.channelId) !== Number(activeServerChannelId)) return;
    const index = serverMessageList.findIndex((item) => Number(item.id) === Number(message.id));
    if (index < 0) return;
    serverMessageList[index] = message;
    serverMessagesById.set(Number(message.id), message);
    // Replies quoting the edited message show the new text too.
    serverMessageList.forEach((item) => {
        if (item.replyTo && Number(item.replyTo.id) === Number(message.id)) {
            item.replyTo = { ...item.replyTo, content: String(message.content || '').slice(0, 140) };
        }
    });
    rerenderServerMessages();
}

function applyServerMessageDelete(data) {
    if (!data || Number(data.channelId) !== Number(activeServerChannelId)) return;
    const before = serverMessageList.length;
    serverMessageList = serverMessageList.filter((item) => Number(item.id) !== Number(data.id));
    serverMessagesById.delete(Number(data.id));
    serverMessageList.forEach((item) => {
        if (item.replyTo && Number(item.replyTo.id) === Number(data.id)) item.replyTo = { id: data.id, deleted: true };
    });
    if (before !== serverMessageList.length) rerenderServerMessages();
}

function applyPinnedState(message) {
    if (!message) return;
    const known = serverMessagesById.get(Number(message.id));
    if (known) {
        known.isPinned = !!message.isPinned;
        known.pinnedAt = message.pinnedAt || null;
        rerenderServerMessages();
    }
    const row = document.querySelector(`.server-message[data-message-id="${CSS.escape(String(message.id))}"]`);
    if (row) {
        row.classList.toggle('is-pinned', !!message.isPinned);
    }
    if (!document.getElementById('server-pins-popover')?.classList.contains('hidden')) loadServerPins();
}

function jumpToServerMessage(messageId) {
    const row = document.querySelector(`.server-message[data-message-id="${CSS.escape(String(messageId))}"]`);
    if (!row) return false;
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.remove('is-flash');
    void row.offsetWidth;
    row.classList.add('is-flash');
    return true;
}

function popoverItemHtml(message, query = '') {
    let content = escapeServerText(window.MessageFormat.toPlain(message.content));
    if (query) {
        const safe = escapeServerText(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        content = content.replace(new RegExp(`(${safe})`, 'gi'), '<mark>$1</mark>');
    }
    return `
        <button class="srv-popover-item" type="button" data-jump-message="${message.id}" data-jump-channel="${message.channelId}">
            <img src="${escapeServerText(serverMediaUrl(serverAuthor(message.user)?.avatarUrl))}" alt="">
            <div>
                <header><strong>${escapeServerText(serverAuthor(message.user)?.displayName || 'Kullanıcı')}</strong><span>${query ? `#${escapeServerText(message.channelName || '')} · ` : ''}${escapeServerText(formatServerTime(message.createdAt, true))}</span></header>
                <p>${content}</p>
            </div>
        </button>
    `;
}

async function loadServerPins() {
    const list = document.getElementById('server-pins-list');
    if (!list || !activeCommunityServer || !activeServerChannelId) return;
    list.innerHTML = '<p class="srv-popover-empty">Yükleniyor…</p>';
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${activeServerChannelId}/pins`);
        const pins = data.data || [];
        list.innerHTML = pins.length
            ? pins.map((message) => popoverItemHtml(message)).join('')
            : '<p class="srv-popover-empty">Bu kanalda henüz sabitlenmiş mesaj yok.</p>';
    } catch (error) {
        list.innerHTML = `<p class="srv-popover-empty">${escapeServerText(error.message)}</p>`;
    }
}

// ---- Server search (same panel as direct/group messages) -------------------

const SERVER_RECENT_SEARCH_KEY = 'aethrowire.recentServerSearches';
let serverSearchTimer = null;

function serverRecentSearches() {
    try {
        const list = JSON.parse(localStorage.getItem(SERVER_RECENT_SEARCH_KEY) || '[]');
        return Array.isArray(list) ? list.slice(0, 6) : [];
    } catch (_error) {
        return [];
    }
}

function saveServerRecentSearch(query) {
    const text = String(query || '').trim();
    if (text.length < 2) return;
    const list = [text, ...serverRecentSearches().filter((item) => item !== text)].slice(0, 6);
    try { localStorage.setItem(SERVER_RECENT_SEARCH_KEY, JSON.stringify(list)); } catch (_error) { /* ignore */ }
}

function renderServerSearchHome() {
    const recent = serverRecentSearches();
    const box = document.getElementById('server-search-recent');
    const list = document.getElementById('server-search-recent-list');
    if (!box || !list) return;
    box.classList.toggle('hidden', !recent.length);
    list.innerHTML = recent.map((item) => `
        <button class="msg-search-recent-item" type="button" data-server-recent="${escapeServerText(item)}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            <span>${escapeServerText(item)}</span>
        </button>`).join('');
}

function openServerSearch() {
    const panel = document.getElementById('server-search-panel');
    const input = document.getElementById('server-search-input');
    if (!panel || !activeCommunityServer) return;
    closeServerPopovers();
    panel.classList.remove('hidden');
    document.getElementById('server-search-btn')?.classList.add('is-active');
    if (!input.value.trim()) {
        document.getElementById('server-search-home')?.classList.remove('hidden');
        document.getElementById('server-search-results').innerHTML = '';
    }
    renderServerSearchHome();
    setTimeout(() => input?.focus(), 20);
}

function closeServerSearch() {
    document.getElementById('server-search-panel')?.classList.add('hidden');
    document.getElementById('server-search-btn')?.classList.remove('is-active');
}

// kimden:ali kanal:genel tarih:bugün var:dosya sabit:evet + free text
function parseServerSearch(raw) {
    const result = { text: [], params: new URLSearchParams() };
    const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const ymd = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    String(raw || '').trim().split(/\s+/).forEach((part) => {
        const match = part.match(/^(kimden|kanal|tarih|var|sabit):(.*)$/i);
        if (!match) {
            if (part) result.text.push(part);
            return;
        }
        const key = match[1].toLocaleLowerCase('tr');
        const value = match[2].toLocaleLowerCase('tr').replace(/^[@#]/, '');
        if (!value) return;
        if (key === 'kimden') result.params.set('from', value);
        if (key === 'kanal') {
            const channel = (activeCommunityServer?.channels || []).find((item) => item.type !== 'voice' && item.name.toLocaleLowerCase('tr') === value);
            result.params.set('channelId', channel ? channel.id : '0');
        }
        if (key === 'sabit') { if (value !== 'hayır') result.params.set('pinned', 'true'); }
        if (key === 'var') result.params.set('has', value.startsWith('bağ') || value.startsWith('bag') || value === 'link' ? 'link' : (value.startsWith('res') || value === 'görsel' ? 'image' : 'file'));
        if (key === 'tarih') {
            const today = startOfDay(new Date());
            if (value === 'bugün' || value === 'bugun') result.params.set('on', ymd(today));
            else if (value === 'dün' || value === 'dun') result.params.set('on', ymd(new Date(today.getTime() - 86400000)));
            else if (value === 'hafta') result.params.set('after', ymd(new Date(today.getTime() - 6 * 86400000)));
            else if (value === 'ay') result.params.set('after', ymd(new Date(today.getTime() - 30 * 86400000)));
            else {
                const m = value.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
                if (m) result.params.set('on', `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
            }
        }
    });
    const text = result.text.join(' ');
    if (text) result.params.set('q', text);
    return { text, params: result.params, hasFilters: [...result.params.keys()].some((key) => key !== 'q') };
}

function serverSearchResultHtml(message, query) {
    let content = escapeServerText(window.MessageFormat.toPlain(message.content) || message.fileName || ({ image: 'Resim', gif: 'GIF', video: 'Video', audio: 'Sesli mesaj', sticker: 'Çıkartma' }[message.messageType] || ''));
    if (query) {
        const safe = escapeServerText(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        content = content.replace(new RegExp(`(${safe})`, 'gi'), '<mark>$1</mark>');
    }
    return `
        <button class="message-search-result-item srv-search-result" type="button" data-jump-message="${message.id}" data-jump-channel="${message.channelId}">
            <img src="${escapeServerText(serverMediaUrl(serverAuthor(message.user)?.avatarUrl))}" alt="">
            <div class="result-info">
                <span class="result-sender">${escapeServerText(serverAuthor(message.user)?.displayName || 'Kullanıcı')} <em>#${escapeServerText(message.channelName || '')}</em></span>
                <div class="result-content">${content}</div>
                <span class="result-time">${escapeServerText(formatServerTime(message.createdAt, true))}</span>
            </div>
        </button>`;
}

async function runServerSearch(raw) {
    const results = document.getElementById('server-search-results');
    const home = document.getElementById('server-search-home');
    if (!results || !activeCommunityServer) return;
    const parsed = parseServerSearch(raw);
    if (parsed.text.length < 2 && !parsed.hasFilters) {
        results.innerHTML = '';
        home?.classList.remove('hidden');
        renderServerSearchHome();
        return;
    }
    home?.classList.add('hidden');
    results.innerHTML = '<div class="msg-search-status">Aranıyor…</div>';
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/search?${parsed.params.toString()}`);
        const found = data.data || [];
        results.innerHTML = found.length
            ? `<div class="msg-search-section-title">${found.length} sonuç</div>${found.map((message) => serverSearchResultHtml(message, parsed.text)).join('')}`
            : '<div class="msg-search-status">Sonuç bulunamadı</div>';
    } catch (error) {
        results.innerHTML = `<div class="msg-search-status">${escapeServerText(error.message)}</div>`;
    }
}

// ---- Sending -----------------------------------------------------------------

let serverReplyTarget = null;

function setServerReply(message) {
    serverReplyTarget = message || null;
    const bar = document.getElementById('server-reply-preview');
    if (!bar) return;
    bar.classList.toggle('hidden', !message);
    if (!message) return;
    document.getElementById('server-reply-sender').textContent = serverAuthor(message.user)?.displayName || 'Kullanıcı';
    const preview = window.MessageFormat.toPlain(message.content) || message.fileName || 'Ek';
    document.getElementById('server-reply-text').textContent = preview.length > 80 ? `${preview.slice(0, 80)}…` : preview;
    document.getElementById('server-message-input')?.focus();
}

async function sendServerPayload(payload) {
    if (!activeCommunityServer || !activeServerChannelId) return;
    const channelId = payload.channelId || activeServerChannelId;
    const body = { ...payload, channelId };
    if (serverReplyTarget && Number(serverReplyTarget.channelId) === Number(channelId)) body.replyToId = serverReplyTarget.id;
    setServerReply(null);
    const socket = window.socketManager?.socket;
    if (socket?.connected) {
        await new Promise((resolve, reject) => {
            socket.emit('server:message', body, (ack) => {
                if (ack?.success) {
                    appendServerMessage(ack.data);
                    noteServerSend(channelId);
                    resolve();
                } else {
                    if (ack?.retryAfter) noteServerSend(channelId, ack.retryAfter);
                    reject(new Error(ack?.message || 'Mesaj gönderilemedi'));
                }
            });
        });
        return;
    }
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${channelId}/messages`, {
            method: 'POST',
            body: JSON.stringify(body)
        });
        appendServerMessage(data.data);
        noteServerSend(channelId);
    } catch (error) {
        if (error.retryAfter) noteServerSend(channelId, error.retryAfter);
        throw error;
    }
}

async function sendServerMessage(content, extra = {}) {
    return sendServerPayload({ content, ...extra });
}

async function uploadServerFile(file, extra = {}) {
    if (!activeCommunityServer || !activeServerChannelId || !file) return;
    if (file.size > 50 * 1024 * 1024) {
        showServerToast('Dosya en fazla 50 MB olabilir');
        return;
    }
    const form = new FormData();
    form.append('file', file, file.name || 'dosya');
    window.showToast?.('Dosya yükleniyor…', 'info');
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/upload`, { method: 'POST', body: form });
        await sendServerPayload({ content: '', ...data.data, ...extra });
    } catch (error) {
        showServerToast(error.message);
    }
}

// ---- Server voice channels --------------------------------------------------
// Audio/video/screen are handled by VoiceChannelManager (voice.js); this only
// renders the Discord-style stage and the controls for server voice channels.

function voiceManager() {
    return window.voiceChannelManager || null;
}

function joinedVoiceChannelId() {
    const current = String(voiceManager()?.currentChannel || '');
    return current.startsWith('srv-') ? Number(current.slice(4)) : null;
}

function findServerChannel(channelId) {
    return (activeCommunityServer?.channels || []).find((channel) => Number(channel.id) === Number(channelId)) || null;
}

// Where we are talking; other servers can be open meanwhile.
let joinedVoiceInfo = null; // { channelId, channel, serverId, server }

// info: when the channel is not in the server that is open (moved by a moderator).
async function joinServerVoice(channelId, info = null) {
    const manager = voiceManager();
    if (!manager) {
        showServerToast('Ses sistemi yüklenemedi');
        return;
    }
    if (joinedVoiceChannelId() === Number(channelId)) return;
    if (window.callDock?.isBusy()) window.callDock.leave(); // one microphone, one conversation
    joinedVoiceInfo = info || {
        channelId: Number(channelId),
        channel: findServerChannel(channelId)?.name || '',
        serverId: Number(activeCommunityServer?.id),
        server: activeCommunityServer?.name || ''
    };
    await manager.joinChannel(null, `srv-${channelId}`);
    renderVoiceStage();
}

/** Back to the stage of the channel we are talking in, from anywhere in the app. */
async function openJoinedServerVoice() {
    if (!joinedVoiceInfo || !joinedVoiceChannelId()) return;
    const { serverId, channelId } = joinedVoiceInfo;
    if (!serverTabActive) switchTab('servers');
    if (Number(activeCommunityServer?.id) !== serverId) await openCommunityServer(serverId);
    await openServerChannel(channelId);
}

function leaveServerVoice() {
    const manager = voiceManager();
    if (manager && joinedVoiceChannelId()) manager.leaveChannel();
    renderVoiceStage();
}

// Screen shares in the order they started, and what the viewer chose to enlarge.
let voiceShareOrder = [];
let voiceFocusKey = null;       // 'screen-<id>' or 'camera-<id>' picked by a click
let voiceAutoFocus = true;      // put the newest share on stage by itself

function attachVideo(video, track) {
    if (!video) return;
    if (!track) {
        if (video.srcObject) video.srcObject = null;
        return;
    }
    if (video.srcObject?.getVideoTracks?.()[0] !== track) {
        video.srcObject = new MediaStream([track]);
        video.play().catch(() => {});
    }
}

function voiceTileFor(grid, key) {
    const id = `vc-tile-${key}`;
    let tile = document.getElementById(id);
    if (!tile) {
        tile = document.createElement('div');
        tile.id = id;
        tile.dataset.focusKey = key;
        tile.className = `vc-tile${key.startsWith('screen-') ? ' is-screen' : ''}`;
        tile.innerHTML = `
            <video autoplay playsinline muted></video>
            <div class="vc-tile-avatar"><img alt=""></div>
            <span class="vc-tile-live">YAYINDA</span>
            <div class="vc-tile-name"><span></span><i class="vc-tile-muted" title="Mikrofon kapalı">🔇</i></div>
        `;
        grid.appendChild(tile);
    }
    return tile;
}

// Click a tile with video to enlarge it, click the stage to go back to the grid.
document.getElementById('vc-stage')?.addEventListener('click', (event) => {
    if (event.target.closest('.vc-focus-actions')) return;
    const tile = event.target.closest('.vc-tile.has-video');
    if (tile) {
        voiceFocusKey = tile.dataset.focusKey;
        voiceAutoFocus = true;
    } else if (event.target.closest('.vc-focus')) {
        voiceFocusKey = null;
        voiceAutoFocus = false;
    } else {
        return;
    }
    renderVoiceStage();
});

function renderVoiceStage() {
    const stageRoot = document.getElementById('server-voice-stage');
    if (!stageRoot || stageRoot.classList.contains('hidden') || !activeVoiceChannelId) {
        renderVoiceBar();
        return;
    }
    const manager = voiceManager();
    const channel = findServerChannel(activeVoiceChannelId);
    const joinedId = joinedVoiceChannelId();
    const joinedHere = joinedId === Number(activeVoiceChannelId);
    const lobby = document.getElementById('vc-lobby');
    const stage = document.getElementById('vc-stage');
    const controls = document.getElementById('vc-controls');
    lobby?.classList.toggle('hidden', joinedHere);
    stage?.classList.toggle('hidden', !joinedHere);
    controls?.classList.toggle('hidden', !joinedHere);
    renderVoiceBar();

    if (!joinedHere) {
        const people = serverVoicePresence.get(Number(activeVoiceChannelId)) || [];
        document.getElementById('vc-lobby-title').textContent = channel?.name || 'Ses kanalı';
        document.getElementById('vc-lobby-text').textContent = people.length
            ? `${people.length}${channel?.userLimit ? `/${channel.userLimit}` : ''} kişi kanalda`
            : 'Şu an kanalda kimse yok. İlk katılan sen ol!';
        document.getElementById('vc-lobby-people').innerHTML = people.map((person) => `
            <img src="${escapeServerText(serverMediaUrl(person.avatarUrl))}" alt="" title="${escapeServerText(person.displayName)}">
        `).join('');
        const joinBtn = document.getElementById('vc-join-btn');
        if (joinBtn) joinBtn.textContent = joinedId ? 'Bu kanala geç' : 'Ses kanalına katıl';
        return;
    }

    const myId = manager.getCurrentUserId();
    const people = [...manager.participants.values()];
    if (!people.some((person) => Number(person.id) === Number(myId)) && window.currentUser) {
        people.unshift({
            id: myId,
            displayName: window.currentUser.displayName || window.currentUser.username,
            avatar: serverMediaUrl(window.currentUser.avatarUrl || window.currentUser.avatar_url)
        });
    }
    const grid = document.getElementById('vc-grid');
    const focusEl = document.getElementById('vc-focus');
    const keep = new Set();
    const isMe = (id) => Number(id) === Number(myId);
    const nameOf = (person) => person.displayName || person.username || 'Katılımcı';

    // New shares go to the end of the list and take the stage again.
    const sharers = people.filter((person) => (isMe(person.id) ? !!manager.screenStream : !!person.isStreaming)).map((person) => Number(person.id));
    voiceShareOrder = voiceShareOrder.filter((id) => sharers.includes(id));
    sharers.forEach((id) => {
        if (voiceShareOrder.includes(id)) return;
        voiceShareOrder.push(id);
        voiceAutoFocus = true;
        if (!isMe(id)) voiceFocusKey = null;
    });

    const items = people.flatMap((person) => [
        ...(sharers.includes(Number(person.id)) ? [{ key: `screen-${person.id}`, person, kind: 'screen' }] : []),
        { key: `camera-${person.id}`, person, kind: 'camera' }
    ]);
    items.forEach((item) => { item.track = manager.getVideoTrack(item.person.id, item.kind); });

    let focus = items.find((item) => item.key === voiceFocusKey && (item.track || item.kind === 'screen')) || null;
    if (!focus) {
        voiceFocusKey = null;
        // The newest share of someone else first, our own only when nobody else shares.
        const id = voiceAutoFocus ? [...voiceShareOrder].reverse().find((other) => !isMe(other)) ?? voiceShareOrder.at(-1) : null;
        focus = id == null ? null : items.find((item) => item.key === `screen-${id}`) || null;
    }

    items.forEach((item) => {
        if (item === focus && item.kind === 'screen') return; // shown on stage only
        const { person } = item;
        const mine = isMe(person.id);
        const screen = item.kind === 'screen';
        const tile = voiceTileFor(grid, item.key);
        keep.add(tile.id);
        if (grid.children[keep.size - 1] !== tile) grid.insertBefore(tile, grid.children[keep.size - 1] || null);
        attachVideo(tile.querySelector('video'), item.track);
        if (!mine) {
            tile.dataset.voicePerson = String(person.id); // voice-user-menu.js
            tile.dataset.voiceName = nameOf(person);
        }
        tile.classList.toggle('has-video', !!item.track);
        tile.classList.toggle('is-local', mine && !screen);
        tile.classList.toggle('is-presenting', screen || sharers.includes(Number(person.id)));
        tile.classList.toggle('is-speaking', !screen && manager.speakingUsers.has(String(person.id)));
        tile.classList.toggle('is-muted', !screen && (mine ? manager.isMuted || manager.serverMuted : !!person.isMuted));
        tile.classList.toggle('is-server-muted', !screen && (mine ? manager.serverMuted : !!person.serverMuted));
        const img = tile.querySelector('.vc-tile-avatar img');
        const avatar = person.avatar || serverMediaUrl(person.avatarUrl);
        if (img && img.getAttribute('src') !== avatar) img.src = avatar || serverMediaUrl('');
        tile.querySelector('.vc-tile-name span').textContent = screen
            ? (mine ? 'Senin ekranın' : `${nameOf(person)} · Ekran`)
            : (mine ? `${person.displayName || 'Sen'} (sen)` : nameOf(person));
    });
    [...grid.children].forEach((child) => {
        if (!keep.has(child.id)) child.remove();
    });

    stage.classList.toggle('has-focus', !!focus);
    focusEl?.classList.toggle('hidden', !focus);
    if (focusEl && focus && !isMe(focus.person.id)) {
        focusEl.dataset.voicePerson = String(focus.person.id);
        focusEl.dataset.voiceName = nameOf(focus.person);
    } else if (focusEl) {
        delete focusEl.dataset.voicePerson;
    }
    window.voiceUserMenu?.mark();
    attachVideo(focusEl?.querySelector('video'), focus?.track || null);
    const label = document.getElementById('vc-focus-label');
    if (label) {
        label.textContent = !focus ? ''
            : focus.kind === 'camera' ? nameOf(focus.person)
            : isMe(focus.person.id) ? 'Ekranını paylaşıyorsun' : `${nameOf(focus.person)} ekranını paylaşıyor`;
    }
    document.getElementById('vc-stop-share-btn')?.classList.toggle('hidden', !(focus?.kind === 'screen' && isMe(focus.person.id)));
    grid.dataset.count = String(keep.size);

    document.getElementById('vc-mic-btn')?.classList.toggle('is-off', !!(manager.isMuted || manager.serverMuted));
    document.getElementById('vc-deafen-btn')?.classList.toggle('is-off', !!manager.isDeafened);
    document.getElementById('vc-cam-btn')?.classList.toggle('is-on', !!manager.isVideoOn);
    document.getElementById('vc-screen-btn')?.classList.toggle('is-on', !!manager.isStreaming);
    const shareAudioBtn = document.getElementById('vc-share-audio-btn');
    if (shareAudioBtn) {
        const on = manager.shareAudio.on;
        shareAudioBtn.classList.toggle('hidden', !manager.screenStream);
        shareAudioBtn.classList.toggle('is-on', on);
        shareAudioBtn.title = on ? 'Yayın sesini kapat' : 'Yayın sesini aç';
        shareAudioBtn.setAttribute('aria-label', shareAudioBtn.title);
    }
    const noiseBtn = document.getElementById('vc-noise-btn');
    noiseBtn?.classList.toggle('is-on', manager.noiseSuppression);
    if (noiseBtn) noiseBtn.title = `Gürültü engelleme: ${manager.noiseSuppression ? 'açık' : 'kapalı'}`;
}

function renderVoiceBar() {
    const bar = document.getElementById('srv-voice-bar');
    if (!bar) return;
    const joinedId = joinedVoiceChannelId();
    bar.classList.toggle('hidden', !joinedId);
    const manager = voiceManager();
    document.getElementById('srv-voice-bar-mic')?.classList.toggle('is-off', !!(manager?.isMuted || manager?.serverMuted));
    document.getElementById('srv-voice-bar-deafen')?.classList.toggle('is-off', !!manager?.isDeafened);
    const label = document.getElementById('srv-voice-bar-channel');
    if (label) label.textContent = joinedVoiceInfo?.channel ? `${joinedVoiceInfo.channel} / ${joinedVoiceInfo.server}` : 'Ses kanalı';
}

let voiceRenderQueued = false;
window.addEventListener('aethro:voice-state', () => {
    if (voiceRenderQueued) return;
    voiceRenderQueued = true;
    requestAnimationFrame(() => {
        voiceRenderQueued = false;
        renderVoiceStage();
        if (activeCommunityServer) renderServerChannels();
    });
});

// ---- Create channel modal ---------------------------------------------------

function setCreateChannelType(type) {
    const voice = type === 'voice';
    const radio = document.querySelector(`input[name="channel-type"][value="${voice ? 'voice' : 'text'}"]`);
    if (radio) radio.checked = true;
    const prefix = document.getElementById('create-channel-prefix');
    if (prefix) prefix.innerHTML = voice ? VOICE_ICON : '#';
    const input = document.getElementById('create-channel-name');
    if (input) input.placeholder = voice ? 'Sohbet Odası' : 'yeni-kanal';
}

let createChannelCategoryId = null;
function openCreateChannelModal(type = 'text', categoryId = null) {
    if (!activeCommunityServer) return;
    createChannelCategoryId = categoryId ? Number(categoryId) : null;
    const modal = document.getElementById('create-channel-modal');
    const input = document.getElementById('create-channel-name');
    const error = document.getElementById('create-channel-error');
    if (!modal) return;
    setCreateChannelType(type);
    if (input) input.value = '';
    if (error) error.classList.add('hidden');
    const subtitle = document.getElementById('create-channel-subtitle');
    const category = (activeCommunityServer.categories || []).find((item) => Number(item.id) === createChannelCategoryId);
    if (subtitle) subtitle.textContent = category ? `${category.name} kategorisinde` : `${activeCommunityServer.name} içinde`;
    modal.classList.remove('hidden');
    setTimeout(() => input?.focus(), 30);
}

function closeCreateChannelModal() {
    document.getElementById('create-channel-modal')?.classList.add('hidden');
}

const SERVER_ICON_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const SERVER_ICON_MAX_BYTES = 8 * 1024 * 1024;
let pendingServerIcon = null;
let pendingServerIconUrl = null;

function setCreateServerError(message) {
    const box = document.getElementById('create-server-error');
    if (!box) return;
    box.textContent = message || '';
    box.classList.toggle('hidden', !message);
}

function setPendingServerIcon(file) {
    if (pendingServerIconUrl) URL.revokeObjectURL(pendingServerIconUrl);
    pendingServerIcon = file || null;
    pendingServerIconUrl = file ? URL.createObjectURL(file) : null;
    const preview = document.getElementById('create-server-icon-preview');
    const placeholder = document.getElementById('create-server-icon-placeholder');
    const picker = document.getElementById('create-server-icon-picker');
    const remove = document.getElementById('create-server-icon-remove');
    if (preview) {
        if (pendingServerIconUrl) preview.src = pendingServerIconUrl;
        else preview.removeAttribute('src');
        preview.classList.toggle('hidden', !pendingServerIconUrl);
    }
    placeholder?.classList.toggle('hidden', !!pendingServerIconUrl);
    picker?.classList.toggle('has-image', !!pendingServerIconUrl);
    remove?.classList.toggle('hidden', !pendingServerIconUrl);
}

function acceptServerIconFile(file) {
    if (!file) return;
    if (!SERVER_ICON_TYPES.includes(file.type)) {
        setCreateServerError('Sunucu resmi PNG, JPG, GIF veya WEBP olmalı.');
        return;
    }
    if (file.size > SERVER_ICON_MAX_BYTES) {
        setCreateServerError('Sunucu resmi en fazla 8 MB olabilir.');
        return;
    }
    setCreateServerError('');
    setPendingServerIcon(file);
}

function defaultServerName() {
    const user = window.currentUser || {};
    const name = user.displayName || user.display_name || user.username;
    return name ? `${name} sunucusu` : '';
}

function openCreateServerModal() {
    const modal = document.getElementById('create-server-modal');
    if (!modal) return;
    const input = document.getElementById('create-server-name');
    const fileInput = document.getElementById('create-server-icon');
    if (fileInput) fileInput.value = '';
    setPendingServerIcon(null);
    setCreateServerError('');
    if (input) input.value = defaultServerName();
    modal.classList.remove('hidden');
    setTimeout(() => {
        input?.focus();
        input?.select();
    }, 30);
}

function closeCreateServerModal() {
    document.getElementById('create-server-modal')?.classList.add('hidden');
    setPendingServerIcon(null);
}

document.getElementById('create-server-cancel')?.addEventListener('click', closeCreateServerModal);
document.querySelector('#create-server-modal .modal-backdrop')?.addEventListener('click', closeCreateServerModal);
document.querySelector('#create-server-modal .create-server-close')?.addEventListener('click', closeCreateServerModal);
document.getElementById('create-server-modal')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeCreateServerModal();
});
document.getElementById('create-server-icon')?.addEventListener('change', (event) => {
    acceptServerIconFile(event.target.files?.[0]);
    event.target.value = '';
});
document.getElementById('create-server-icon-remove')?.addEventListener('click', () => setPendingServerIcon(null));

const serverIconPicker = document.getElementById('create-server-icon-picker');
serverIconPicker?.addEventListener('dragover', (event) => {
    event.preventDefault();
    serverIconPicker.classList.add('is-dragging');
});
serverIconPicker?.addEventListener('dragleave', () => serverIconPicker.classList.remove('is-dragging'));
serverIconPicker?.addEventListener('drop', (event) => {
    event.preventDefault();
    serverIconPicker.classList.remove('is-dragging');
    acceptServerIconFile(event.dataTransfer?.files?.[0]);
});

document.getElementById('create-server-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('create-server-name');
    const submit = document.getElementById('create-server-submit');
    const name = input.value.replace(/\s+/g, ' ').trim();
    if (!name) {
        setCreateServerError('Sunucu adı gerekli.');
        input.focus();
        return;
    }
    setCreateServerError('');
    submit.disabled = true;
    submit.textContent = 'Oluşturuluyor…';
    try {
        let body;
        if (pendingServerIcon) {
            body = new FormData();
            body.append('name', name);
            body.append('icon', pendingServerIcon, pendingServerIcon.name || 'icon.png');
        } else {
            body = JSON.stringify({ name });
        }
        const data = await serverAuthFetch('/servers', { method: 'POST', body });
        closeCreateServerModal();
        await loadCommunityServers();
        if (!serverTabActive) switchTab('servers');
        await openCommunityServer(data.data.id);
    } catch (error) {
        setCreateServerError(error.message);
    } finally {
        submit.disabled = false;
        submit.textContent = 'Oluştur';
    }
});

// ---- Event wiring -------------------------------------------------------------

document.querySelectorAll('input[name="channel-type"]').forEach((radio) => {
    radio.addEventListener('change', () => setCreateChannelType(radio.value));
});
document.getElementById('create-channel-cancel')?.addEventListener('click', closeCreateChannelModal);
document.querySelector('#create-channel-modal .modal-backdrop')?.addEventListener('click', closeCreateChannelModal);
document.querySelector('#create-channel-modal .modal-close')?.addEventListener('click', closeCreateChannelModal);
document.getElementById('create-channel-modal')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeCreateChannelModal();
});
document.getElementById('create-channel-name')?.addEventListener('input', (event) => {
    const type = document.querySelector('input[name="channel-type"]:checked')?.value;
    if (type === 'text') {
        // Text channel names are slugs, like Discord: spaces become dashes as you type.
        const caret = event.target.selectionStart;
        event.target.value = event.target.value.toLocaleLowerCase('tr').replace(/\s/g, '-');
        event.target.setSelectionRange(caret, caret);
    }
});
document.getElementById('create-channel-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!activeCommunityServer) return;
    const input = document.getElementById('create-channel-name');
    const error = document.getElementById('create-channel-error');
    const submit = document.getElementById('create-channel-submit');
    const type = document.querySelector('input[name="channel-type"]:checked')?.value === 'voice' ? 'voice' : 'text';
    const name = input.value.trim().replace(/^-+|-+$/g, '');
    if (!name) {
        error.textContent = 'Kanal adı gerekli.';
        error.classList.remove('hidden');
        input.focus();
        return;
    }
    submit.disabled = true;
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels`, {
            method: 'POST',
            body: JSON.stringify({ name, type, categoryId: createChannelCategoryId })
        });
        closeCreateChannelModal();
        if (type === 'voice' && data.data?.type !== 'voice') {
            // An outdated API ignores the channel type and always creates a text channel.
            showServerToast('Sunucu (API) güncel değil: ses kanalı desteklenmediği için metin kanalı oluşturuldu. Sunucuyu güncelleyin.');
        }
        activeCommunityServer.channels.push(data.data);
        renderServerChannels();
        renderServerInfo();
        await openServerChannel(data.data.id);
    } catch (err) {
        error.textContent = err.message;
        error.classList.remove('hidden');
    } finally {
        submit.disabled = false;
    }
});

const serverChannelClick = async (event) => {
    const button = event.target.closest('[data-channel-id]');
    if (!button) return;
    try {
        await openServerChannel(button.dataset.channelId);
        const channel = findServerChannel(button.dataset.channelId);
        if (channel?.type === 'voice') await joinServerVoice(channel.id);
    } catch (error) {
        showServerToast(error.message);
    }
};

// Header actions
document.getElementById('server-members-btn')?.addEventListener('click', () => {
    if (serverInfoVisible) {
        serverInfoVisible = false;
        serverMembersVisible = true;
    } else {
        serverMembersVisible = !serverMembersVisible;
    }
    updateServerSidePanels();
});
const toggleServerInfo = () => {
    serverInfoVisible = !serverInfoVisible;
    renderServerInfo();
    updateServerSidePanels();
};
document.getElementById('server-info-btn')?.addEventListener('click', toggleServerInfo);
document.getElementById('server-name-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleServerMenu();
});
document.getElementById('server-info-close')?.addEventListener('click', () => {
    serverInfoVisible = false;
    updateServerSidePanels();
});
document.getElementById('server-pins-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const popover = document.getElementById('server-pins-popover');
    const opening = popover?.classList.contains('hidden');
    closeServerPopovers();
    if (opening) {
        popover.classList.remove('hidden');
        event.currentTarget.classList.add('is-active');
        loadServerPins();
    }
});
document.addEventListener('click', (event) => {
    if (event.target.closest('.srv-popover, #server-pins-btn')) return;
    closeServerPopovers();
});
document.querySelectorAll('#server-pins-list').forEach((list) => {
    list.addEventListener('click', async (event) => {
        const item = event.target.closest('[data-jump-message]');
        if (!item) return;
        closeServerPopovers();
        if (Number(item.dataset.jumpChannel) !== Number(activeServerChannelId)) {
            await openServerChannel(item.dataset.jumpChannel);
        }
        jumpToServerMessage(item.dataset.jumpMessage);
    });
});

// Composer: same behaviour as direct messages — Enter sends, Shift+Enter adds a line
const serverInput = document.getElementById('server-message-input');
const autosizeServerInput = () => {
    if (!serverInput) return;
    serverInput.style.height = 'auto';
    serverInput.style.height = `${Math.min(serverInput.scrollHeight, 200)}px`;
};
serverInput?.addEventListener('input', autosizeServerInput);
serverInput?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        document.getElementById('server-composer')?.requestSubmit();
    }
});
var stagedAttachmentChannelId = null;
const serverAttachments = window.createComposerAttachments
    ? window.createComposerAttachments('server-pending-attachments')
    : { add: (files) => { [...files].forEach((file) => uploadServerFile(file)); return 0; }, take: () => [], clear() {}, count: 0 };

function stageServerFiles(files) {
    if (!activeCommunityServer || !activeServerChannelId) return;
    const allowed = [...(files || [])].filter((file) => {
        if (file.size <= 50 * 1024 * 1024) return true;
        showServerToast(`${file.name || 'Dosya'} 50 MB sınırını aşıyor`);
        return false;
    });
    if (allowed.length) serverAttachments.add(allowed);
    serverInput?.focus();
}

document.getElementById('server-composer')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = serverInput.value.trim();
    if (serverAttachments.count) {
        const files = serverAttachments.take();
        // Text and files of one submit belong together (slow mode counts them once).
        const extra = { channelId: activeServerChannelId, batchId: crypto.randomUUID() };
        if (content) {
            serverInput.value = '';
            autosizeServerInput();
            try {
                await sendServerMessage(content, extra);
            } catch (error) {
                showServerToast(error.message);
                if (Number(activeServerChannelId) === Number(extra.channelId)) {
                    serverInput.value = content;
                    autosizeServerInput();
                    serverAttachments.add(files);
                }
                return;
            }
        }
        for (const file of files) await uploadServerFile(file, extra);
        return;
    }
    if (!content) return;
    serverInput.value = '';
    autosizeServerInput();
    const replyTarget = serverReplyTarget;
    try {
        await sendServerMessage(content);
    } catch (error) {
        serverInput.value = content;
        autosizeServerInput();
        if (replyTarget) setServerReply(replyTarget);
        showServerToast(error.message);
    }
});

// ---- Server dropdown (Discord style) --------------------------------------------
function closeServerMenu() {
    document.getElementById('server-menu')?.classList.add('hidden');
    const btn = document.getElementById('server-name-btn');
    btn?.classList.remove('is-open');
    btn?.setAttribute('aria-expanded', 'false');
}

function toggleServerMenu() {
    const menu = document.getElementById('server-menu');
    if (!menu || !activeCommunityServer) return;
    const opening = menu.classList.contains('hidden');
    closeChannelContextMenu();
    menu.classList.toggle('hidden', !opening);
    const btn = document.getElementById('server-name-btn');
    btn?.classList.toggle('is-open', opening);
    btn?.setAttribute('aria-expanded', String(opening));
}

async function copyServerText(text, label) {
    try {
        await window.copyText(String(text));
        window.showToast?.(`${label} kopyalandı`, 'success');
    } catch (_error) {
        showServerToast('Panoya kopyalanamadı');
    }
}

function openServerModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    modal.querySelectorAll('.form-error').forEach((el) => el.classList.add('hidden'));
    modal.classList.remove('hidden');
    setTimeout(() => modal.querySelector('input:not([type="hidden"]):not([type="file"])')?.focus(), 30);
}

function closeServerModal(id) {
    document.getElementById(id)?.classList.add('hidden');
}

function showModalError(id, message) {
    const box = document.getElementById(id);
    if (!box) return;
    box.textContent = message;
    box.classList.remove('hidden');
}

let pendingServerSettingsIcon = null;

async function handleServerMenuAction(action) {
    const server = activeCommunityServer;
    if (!server) return;
    closeServerMenu();
    switch (action) {
        case 'invite': {
            const input = document.getElementById('server-invite-username');
            if (input) input.value = '';
            const sub = document.getElementById('server-invite-subtitle');
            if (sub) sub.textContent = `${server.name} sunucusuna arkadaşlarını davet et.`;
            openServerModal('server-invite-modal');
            currentInviteCode = null; // the last one may be another server's
            loadServerInvite();
            invitedFriends.clear();
            renderInviteFriends();
            loadFriends().then(renderInviteFriends);
            break;
        }
        case 'settings':
            openServerSettings();
            break;
        case 'create-channel':
            openCreateChannelModal('text');
            break;
        case 'create-category':
            openCategoryModal();
            break;
        case 'notifications':
            openServerNotifications();
            break;
        case 'profile':
            openServerProfile();
            break;
        case 'info':
            serverInfoVisible = true;
            renderServerInfo();
            updateServerSidePanels();
            break;
        case 'copy-id':
            copyServerText(server.id, 'Sunucu kimliği');
            break;
        case 'leave':
            if (!(await window.appConfirm({ title: `${server.name} sunucusundan ayrıl`, message: 'Bu sunucudan ayrılmak istediğine emin misin? Tekrar katılmak için davet gerekir.', confirmLabel: 'Sunucudan ayrıl' }))) return;
            try {
                await serverAuthFetch(`/servers/${server.id}/leave`, { method: 'POST' });
                await afterServerRemoved(server.id);
            } catch (error) {
                showServerToast(error.message);
            }
            break;
        case 'delete':
            if (!(await window.appConfirm({ title: `${server.name} sunucusunu sil`, message: 'Sunucu tüm kanalları ve mesajlarıyla birlikte kalıcı olarak silinecek. Bu işlem geri alınamaz.', confirmLabel: 'Sunucuyu sil' }))) return;
            try {
                await serverAuthFetch(`/servers/${server.id}`, { method: 'DELETE' });
                await afterServerRemoved(server.id);
            } catch (error) {
                showServerToast(error.message);
            }
            break;
        default:
    }
}

async function afterServerRemoved(serverId) {
    if (joinedVoiceChannelId() && (activeCommunityServer?.channels || []).some((c) => Number(c.id) === joinedVoiceChannelId())) {
        leaveServerVoice();
    }
    communityServers = communityServers.filter((item) => Number(item.id) !== Number(serverId));
    activeCommunityServer = null;
    activeServerChannelId = null;
    activeVoiceChannelId = null;
    document.getElementById('server-home')?.classList.remove('hidden');
    document.getElementById('server-channels')?.classList.add('hidden');
    document.getElementById('server-stage-empty')?.classList.remove('hidden');
    document.getElementById('server-stage-chat')?.classList.add('hidden');
    document.getElementById('server-voice-stage')?.classList.add('hidden');
    serverInfoVisible = false;
    window.renderServerDock?.();
    updateServerSidePanels();
}

document.getElementById('server-menu')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-server-action]');
    if (item) handleServerMenuAction(item.dataset.serverAction);
});

// Invite a friend: the link goes to them as a direct message from this user.
const invitedFriends = new Set(); // since the dialog was opened

function inviteCandidates() {
    const query = String(document.getElementById('server-invite-username')?.value || '').replace(/^@/, '').trim().toLocaleLowerCase('tr');
    const members = new Set((activeCommunityServer?.members || []).map((member) => Number(member.user.id)));
    return (friendsCache || [])
        .filter((friend) => !query || [friend.username, friend.displayName].some((name) => String(name || '').toLocaleLowerCase('tr').includes(query)))
        .map((friend) => ({ ...friend, isMember: members.has(Number(friend.id)) }))
        .sort((a, b) => a.isMember - b.isMember);
}

function renderInviteFriends() {
    const list = document.getElementById('server-invite-friends');
    if (!list) return;
    const friends = inviteCandidates();
    list.innerHTML = friends.map((friend) => {
        const sent = invitedFriends.has(Number(friend.id));
        return `
            <div class="srv-invite-friend">
                <img src="${escapeServerText(serverMediaUrl(friend.avatarUrl))}" alt="">
                <span><strong>${escapeServerText(friend.displayName)}</strong><small>@${escapeServerText(friend.username)}</small></span>
                <button type="button" class="btn btn-sm btn-primary" data-invite-friend="${Number(friend.id)}"${sent || friend.isMember ? ' disabled' : ''}>${friend.isMember ? 'Zaten üye' : sent ? 'Gönderildi' : 'Davet et'}</button>
            </div>`;
    }).join('') || `<p class="srv-invite-hint">${friendsCache?.length
        ? 'Arkadaşların arasında böyle biri yok. Arkadaşın olmayanlara yukarıdaki bağlantıyı gönderebilirsin.'
        : 'Henüz arkadaşın yok. Davet etmek için yukarıdaki bağlantıyı paylaş.'}</p>`;
}

async function sendServerInvite(friendId, button) {
    const server = activeCommunityServer;
    if (!server) return;
    if (!currentInviteCode) {
        showModalError('server-invite-error', 'Davet bağlantısı henüz hazır değil.');
        return;
    }
    document.getElementById('server-invite-error')?.classList.add('hidden');
    button.disabled = true;
    try {
        const post = (path, body) => serverAuthFetch(path, { method: 'POST', body: JSON.stringify(body) });
        const conversation = await post('/chats', { userId: friendId });
        await post(`/chats/${conversation.data.id}/messages`, {
            content: `${server.name} sunucusuna davetlisin:\n${INVITE_BASE}${currentInviteCode}`
        });
        invitedFriends.add(friendId);
        window.showToast?.('Davet özel mesaj olarak gönderildi', 'success');
    } catch (error) {
        showModalError('server-invite-error', error.message);
    }
    renderInviteFriends();
}

document.getElementById('server-invite-friends')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-invite-friend]');
    if (button) sendServerInvite(Number(button.dataset.inviteFriend), button);
});
document.getElementById('server-invite-username')?.addEventListener('input', renderInviteFriends);
document.getElementById('server-invite-form')?.addEventListener('submit', (event) => event.preventDefault());
document.getElementById('server-invite-username')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    // Enter invites when only one person is left in the list.
    const buttons = document.querySelectorAll('#server-invite-friends [data-invite-friend]');
    if (buttons.length === 1 && !buttons[0].disabled) buttons[0].click();
});

// Server settings: name + icon
document.getElementById('server-settings-icon-input')?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!SERVER_ICON_TYPES.includes(file.type) || file.size > SERVER_ICON_MAX_BYTES) {
        showModalError('server-settings-error', 'Simge PNG, JPG, GIF veya WEBP olmalı ve 8 MB\'ı geçmemeli.');
        return;
    }
    pendingServerSettingsIcon = file;
    const preview = document.getElementById('server-settings-icon-preview');
    if (preview) preview.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="">`;
});
document.getElementById('server-settings-save')?.addEventListener('click', async () => {
    const server = activeCommunityServer;
    if (!server) return;
    const name = document.getElementById('server-settings-name')?.value.replace(/\s+/g, ' ').trim();
    if (!name) {
        showModalError('server-settings-error', 'Sunucu adı gerekli.');
        return;
    }
    const button = document.getElementById('server-settings-save');
    button.disabled = true;
    try {
        if (name !== server.name) {
            await serverAuthFetch(`/servers/${server.id}`, { method: 'PATCH', body: JSON.stringify({ name }) });
            server.name = name;
        }
        if (pendingServerSettingsIcon) {
            const form = new FormData();
            form.append('icon', pendingServerSettingsIcon, pendingServerSettingsIcon.name || 'icon.png');
            const data = await serverAuthFetch(`/servers/${server.id}/icon`, { method: 'POST', body: form });
            server.iconUrl = data.data?.iconUrl || server.iconUrl;
        }
        const listed = communityServers.find((item) => Number(item.id) === Number(server.id));
        if (listed) Object.assign(listed, { name: server.name, iconUrl: server.iconUrl });
        renderServerTitle();
        window.renderServerDock?.();
        renderServerInfo();
        document.getElementById('server-settings-nav-title').textContent = server.name;
        pendingServerSettingsIcon = null;
        window.showToast?.('Sunucu ayarları kaydedildi', 'success');
    } catch (error) {
        showModalError('server-settings-error', error.message);
    } finally {
        button.disabled = false;
    }
});

// ---- Channel right-click menu ---------------------------------------------------
let contextChannelId = null;

function closeChannelContextMenu() {
    document.getElementById('channel-context-menu')?.classList.add('hidden');
    contextChannelId = null;
}

function openChannelContextMenu(event, channel) {
    const menu = document.getElementById('channel-context-menu');
    if (!menu) return;
    closeServerMenu();
    contextChannelId = channel.id;
    delete menu.dataset.categoryId;
    const owner = can('manageChannels');
    const voice = channel.type === 'voice';
    const joined = voice && joinedVoiceChannelId() === Number(channel.id);
    const item = (action, icon, label, cls = '') => `<button class="srv-menu-item ${cls}" type="button" role="menuitem" data-channel-action="${action}">${window.menuIcon(icon)}<span>${label}</span></button>`;
    menu.innerHTML = [
        voice ? item(joined ? 'leave-voice' : 'join-voice', joined ? 'leave' : 'voice', joined ? 'Kanaldan ayrıl' : 'Kanala katıl') : item('open', 'hash', 'Kanalı aç'),
        !voice ? item('mark-read', 'read', 'Okundu olarak işaretle') : '',
        !voice ? item('notifications', 'bell', 'Bildirim ayarları') : '',
        owner ? '<div class="srv-menu-sep"></div>' : '',
        owner ? item('rename', 'edit', 'Kanalı düzenle') : '',
        owner ? item('create', 'add', 'Kanal oluştur') : '',
        owner ? item('create-category', 'folder', 'Kategori oluştur') : '',
        '<div class="srv-menu-sep"></div>',
        item('copy-id', 'id', 'Kanal kimliğini kopyala'),
        owner ? '<div class="srv-menu-sep"></div>' : '',
        owner ? item('delete', 'delete', 'Kanalı sil', 'is-danger') : ''
    ].join('');
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    const x = Math.min(event.clientX, window.innerWidth - rect.width - 8);
    const y = Math.min(event.clientY, window.innerHeight - rect.height - 8);
    menu.style.left = `${Math.max(8, x)}px`;
    menu.style.top = `${Math.max(8, y)}px`;
}

async function handleChannelAction(action) {
    const server = activeCommunityServer;
    const channel = findServerChannel(contextChannelId);
    closeChannelContextMenu();
    if (!server || !channel) return;
    switch (action) {
        case 'open':
            await openServerChannel(channel.id);
            break;
        case 'mark-read':
            await markServerChannelRead(channel.id);
            break;
        case 'notifications':
            openServerNotifications();
            break;
        case 'join-voice':
            await openServerChannel(channel.id);
            await joinServerVoice(channel.id);
            break;
        case 'leave-voice':
            leaveServerVoice();
            break;
        case 'create':
            openCreateChannelModal(channel.type === 'voice' ? 'voice' : 'text', channel.categoryId || null);
            break;
        case 'create-category':
            openCategoryModal();
            break;
        case 'copy-id':
            copyServerText(channel.id, 'Kanal kimliği');
            break;
        case 'rename': {
            const input = document.getElementById('channel-rename-input');
            if (input) {
                input.value = channel.name;
                input.dataset.channelId = channel.id;
            }
            const select = document.getElementById('channel-rename-category');
            if (select) {
                select.innerHTML = `<option value="">Kategori yok</option>${(server.categories || []).map((category) => `<option value="${category.id}">${escapeServerText(category.name)}</option>`).join('')}`;
                select.value = channel.categoryId ? String(channel.categoryId) : '';
            }
            const sub = document.getElementById('channel-rename-subtitle');
            if (sub) sub.textContent = channel.type === 'voice' ? 'Ad, kullanıcı limiti ve izinler.' : 'Ad, yavaş mod ve izinler.';
            fillChannelSettings(channel);
            openServerModal('channel-rename-modal');
            break;
        }
        case 'delete':
            if (!(await window.appConfirm({ title: 'Kanalı sil', message: `${channel.type === 'voice' ? '' : '#'}${channel.name} kanalı ve içindeki tüm mesajlar silinecek. Bu işlem geri alınamaz.`, confirmLabel: 'Kanalı sil' }))) return;
            try {
                await serverAuthFetch(`/servers/${server.id}/channels/${channel.id}`, { method: 'DELETE' });
                if (joinedVoiceChannelId() === Number(channel.id)) leaveServerVoice();
                server.channels = server.channels.filter((item) => Number(item.id) !== Number(channel.id));
                if (Number(activeServerChannelId) === Number(channel.id) || Number(activeVoiceChannelId) === Number(channel.id)) {
                    activeServerChannelId = null;
                    activeVoiceChannelId = null;
                    const next = server.channels.find((item) => item.type !== 'voice');
                    if (next) await openServerChannel(next.id);
                    else {
                        document.getElementById('server-stage-chat')?.classList.add('hidden');
                        document.getElementById('server-voice-stage')?.classList.add('hidden');
                        document.getElementById('server-stage-empty')?.classList.remove('hidden');
                    }
                }
                renderServerChannels();
                renderServerInfo();
                updateServerSidePanels();
            } catch (error) {
                showServerToast(error.message);
            }
            break;
        default:
    }
}

async function submitChannelRename() {
    const server = activeCommunityServer;
    const input = document.getElementById('channel-rename-input');
    const channel = findServerChannel(input?.dataset.channelId);
    const name = String(input?.value || '').trim();
    if (!server || !channel) return;
    if (!name) {
        showModalError('channel-rename-error', 'Kanal adı gerekli.');
        return;
    }
    try {
        const data = await serverAuthFetch(`/servers/${server.id}/channels/${channel.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ name, categoryId: document.getElementById('channel-rename-category')?.value || null, ...channelSettingsPayload(channel) })
        });
        const { unread, mentions } = channel;
        Object.assign(channel, data.data, { unread, mentions });
        updateServerComposer();
        renderServerChannels();
        if (Number(activeServerChannelId) === Number(channel.id)) {
            document.getElementById('server-stage-title').textContent = channel.name;
        }
        closeServerModal('channel-rename-modal');
    } catch (error) {
        showModalError('channel-rename-error', error.message);
    }
}
document.getElementById('channel-rename-save')?.addEventListener('click', submitChannelRename);
document.getElementById('channel-rename-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitChannelRename();
});

document.getElementById('channel-context-menu')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-channel-action]');
    if (!item) return;
    if (item) handleChannelAction(item.dataset.channelAction);
});
document.addEventListener('click', (event) => {
    if (!event.target.closest('#channel-context-menu')) closeChannelContextMenu();
    if (!event.target.closest('#server-menu, #server-name-btn')) closeServerMenu();
});
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    closeChannelContextMenu();
    closeServerMenu();
});
window.addEventListener('blur', closeChannelContextMenu);

document.getElementById('vc-join-btn')?.addEventListener('click', () => {
    if (activeVoiceChannelId) joinServerVoice(activeVoiceChannelId);
});
document.getElementById('vc-leave-btn')?.addEventListener('click', leaveServerVoice);
document.getElementById('srv-voice-bar-leave')?.addEventListener('click', leaveServerVoice);
document.getElementById('srv-voice-bar-return')?.addEventListener('click', () => openJoinedServerVoice().catch((error) => showServerToast(error.message)));
document.getElementById('srv-voice-bar-mic')?.addEventListener('click', () => voiceManager()?.toggleMute());
document.getElementById('srv-voice-bar-deafen')?.addEventListener('click', () => voiceManager()?.toggleDeafen());
document.getElementById('vc-stop-share-btn')?.addEventListener('click', () => voiceManager()?.stopScreenShare());
document.getElementById('vc-fullscreen-btn')?.addEventListener('click', () => {
    const focus = document.getElementById('vc-focus');
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else focus?.requestFullscreen?.().catch(() => {});
});
document.getElementById('vc-mic-btn')?.addEventListener('click', () => voiceManager()?.toggleMute());
document.getElementById('vc-deafen-btn')?.addEventListener('click', () => voiceManager()?.toggleDeafen());
document.getElementById('vc-cam-btn')?.addEventListener('click', () => voiceManager()?.toggleVideo());
document.getElementById('vc-screen-btn')?.addEventListener('click', () => voiceManager()?.toggleScreenShare());
document.getElementById('vc-share-audio-btn')?.addEventListener('click', () => voiceManager()?.toggleShareAudio());
document.getElementById('vc-grid')?.addEventListener('dblclick', (event) => {
    event.target.closest('.vc-tile')?.requestFullscreen?.().catch(() => {});
});
// Next to a big picture the tiles form one row: let a normal wheel scroll it.
document.getElementById('vc-grid')?.addEventListener('wheel', (event) => {
    const grid = event.currentTarget;
    if (grid.scrollWidth <= grid.clientWidth || grid.scrollHeight > grid.clientHeight + 8 || event.deltaX) return;
    grid.scrollLeft += event.deltaY;
    event.preventDefault();
}, { passive: false });
document.getElementById('vc-focus')?.addEventListener('dblclick', (event) => {
    event.currentTarget.requestFullscreen?.().catch(() => {});
});

// ---- Message actions: hover bar, right-click menu, edit, delete, report --------

let messageMenuTargetId = null;

function closeServerMessageMenu() {
    document.getElementById('server-message-menu')?.classList.add('hidden');
    messageMenuTargetId = null;
}

function openServerMessageMenu(event, message) {
    let menu = document.getElementById('server-message-menu');
    if (!menu) {
        menu = document.createElement('div');
        menu.id = 'server-message-menu';
        menu.className = 'srv-menu srv-context-menu hidden';
        menu.setAttribute('role', 'menu');
        document.body.appendChild(menu);
        menu.addEventListener('click', (clickEvent) => {
            const item = clickEvent.target.closest('[data-msg-action]');
            if (!item) return;
            const target = serverMessagesById.get(Number(messageMenuTargetId));
            closeServerMessageMenu();
            if (target) runServerMessageAction(item.dataset.msgAction, target);
        });
    }
    closeChannelContextMenu();
    messageMenuTargetId = message.id;
    const own = isOwnServerMessage(message);
    const item = (action, icon, label, cls = '') => `<button class="srv-menu-item ${cls}" type="button" role="menuitem" data-msg-action="${action}">${window.menuIcon(icon)}<span>${label}</span></button>`;
    menu.innerHTML = [
        item('react', 'reaction', 'Tepki ekle'),
        item('reply', 'reply', 'Yanıtla'),
        own && (message.messageType || 'text') === 'text' ? item('edit', 'edit', 'Mesajı düzenle') : '',
        can('manageMessages') ? item('pin', message.isPinned ? 'unpin' : 'pin', message.isPinned ? 'Sabitlemeyi kaldır' : 'Mesajı sabitle') : '',
        '<div class="srv-menu-sep"></div>',
        message.content ? item('copy-text', 'copy', 'Metni kopyala') : '',
        item('copy-id', 'id', 'Mesaj kimliğini kopyala'),
        !own ? '<div class="srv-menu-sep"></div>' : '',
        !own ? item('report', 'report', 'Mesajı bildir', 'is-danger') : '',
        own || can('manageMessages') ? item('delete', 'delete', 'Mesajı sil', 'is-danger') : ''
    ].join('');
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
}

function startServerMessageEdit(message) {
    const row = document.querySelector(`.server-message[data-message-id="${CSS.escape(String(message.id))}"]`);
    const main = row?.querySelector('.srv-msg-main');
    if (!main || row.classList.contains('is-editing')) return;
    row.classList.add('is-editing');
    const textNode = main.querySelector('.srv-msg-text');
    const editor = document.createElement('div');
    editor.className = 'srv-msg-editor';
    editor.innerHTML = `
        <textarea maxlength="2000" rows="1"></textarea>
        <small>Kaydetmek için <b>Enter</b> · iptal için <b>Esc</b></small>`;
    const area = editor.querySelector('textarea');
    area.value = window.MessageFormat.decode(message.content);
    if (textNode) textNode.replaceWith(editor);
    else main.appendChild(editor);
    const size = () => { area.style.height = 'auto'; area.style.height = `${Math.min(area.scrollHeight, 240)}px`; };
    size();
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    const cancel = () => rerenderServerMessages();
    area.addEventListener('input', size);
    area.addEventListener('keydown', async (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            cancel();
        }
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            const content = area.value.trim();
            if (!content) {
                cancel();
                runServerMessageAction('delete', message);
                return;
            }
            if (content === window.MessageFormat.decode(message.content)) {
                cancel();
                return;
            }
            try {
                const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${message.channelId}/messages/${message.id}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ content })
                });
                applyServerMessageUpdate(data.data);
            } catch (error) {
                showServerToast(error.message);
            }
        }
    });
}

let reportTargetMessage = null;

async function runServerMessageAction(action, message) {
    const server = activeCommunityServer;
    if (!server || !message) return;
    switch (action) {
        case 'react': {
            const row = document.querySelector(`.server-message[data-message-id="${Number(message.id)}"]`);
            // After this click has closed whatever was open.
            if (row) setTimeout(() => openReactionPicker(row.querySelector('.srv-msg-main') || row, message), 0);
            break;
        }
        case 'reply':
            setServerReply(message);
            break;
        case 'edit':
            startServerMessageEdit(message);
            break;
        case 'pin':
            try {
                const data = await serverAuthFetch(`/servers/${server.id}/channels/${message.channelId}/messages/${message.id}/pin`, {
                    method: 'POST',
                    body: JSON.stringify({ pinned: !message.isPinned })
                });
                applyPinnedState(data.data);
            } catch (error) {
                showServerToast(error.message);
            }
            break;
        case 'copy-text':
            copyServerText(window.MessageFormat.decode(message.content), 'Metin');
            break;
        case 'copy-id':
            copyServerText(message.id, 'Mesaj kimliği');
            break;
        case 'report': {
            reportTargetMessage = message;
            const quote = document.getElementById('server-report-quote');
            if (quote) quote.textContent = `${message.user?.displayName || 'Kullanıcı'}: ${window.MessageFormat.toPlain(message.content) || message.fileName || 'Ek'}`;
            const details = document.getElementById('server-report-details');
            if (details) details.value = '';
            openServerModal('server-report-modal');
            break;
        }
        case 'delete': {
            const own = isOwnServerMessage(message);
            const ok = await window.appConfirm({
                title: 'Mesajı sil',
                message: own ? 'Bu mesajı silmek istediğine emin misin? Bu işlem geri alınamaz.' : `${message.user?.displayName || 'Bu kullanıcının'} mesajı herkes için silinecek ve denetim kaydına yazılacak.`,
                confirmLabel: 'Sil'
            });
            if (!ok) return;
            try {
                const data = await serverAuthFetch(`/servers/${server.id}/channels/${message.channelId}/messages/${message.id}`, { method: 'DELETE' });
                applyServerMessageDelete(data.data);
            } catch (error) {
                showServerToast(error.message);
            }
            break;
        }
        default:
    }
}

document.getElementById('server-messages')?.addEventListener('click', async (event) => {
    const actionButton = event.target.closest('[data-msg-action]');
    if (actionButton) {
        const row = actionButton.closest('.server-message');
        const message = serverMessagesById.get(Number(row?.dataset.messageId));
        if (!message) return;
        event.stopPropagation();
        if (actionButton.dataset.msgAction === 'more') {
            const rect = actionButton.getBoundingClientRect();
            openServerMessageMenu({ clientX: rect.left - 180, clientY: rect.bottom + 4 }, message);
        } else {
            runServerMessageAction(actionButton.dataset.msgAction, message);
        }
        return;
    }
    const replyRef = event.target.closest('[data-jump-reply]');
    if (replyRef) {
        if (!jumpToServerMessage(replyRef.dataset.jumpReply)) showServerToast('Yanıtlanan mesaj bu görünümde değil');
        return;
    }
    const media = event.target.closest('[data-open-media]');
    if (media) {
        if (typeof window.openImageViewer === 'function') window.openImageViewer(media.dataset.openMedia);
        else if (typeof openImageViewer === 'function') openImageViewer(media.dataset.openMedia);
    }
});
document.getElementById('server-messages')?.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('.server-message');
    if (!row || event.target.closest('a, textarea, input')) return;
    const message = serverMessagesById.get(Number(row.dataset.messageId));
    if (!message) return;
    event.preventDefault();
    openServerMessageMenu(event, message);
});
document.addEventListener('click', (event) => {
    if (!event.target.closest('#server-message-menu')) closeServerMessageMenu();
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeServerMessageMenu();
});
document.getElementById('server-messages')?.addEventListener('scroll', closeServerMessageMenu);

document.getElementById('server-report-submit')?.addEventListener('click', async () => {
    const message = reportTargetMessage;
    if (!message || !activeCommunityServer) return;
    const reason = document.querySelector('input[name="server-report-reason"]:checked')?.value || 'Diğer';
    const details = document.getElementById('server-report-details')?.value || '';
    const button = document.getElementById('server-report-submit');
    button.disabled = true;
    try {
        await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${message.channelId}/messages/${message.id}/report`, {
            method: 'POST',
            body: JSON.stringify({ reason, details })
        });
        closeServerModal('server-report-modal');
        window.showToast?.('Bildirimin alındı. Teşekkürler!', 'success');
    } catch (error) {
        showModalError('server-report-error', error.message);
    } finally {
        button.disabled = false;
    }
});
document.getElementById('server-reply-cancel')?.addEventListener('click', () => setServerReply(null));

// ---- Composer: + menu, files, voice note, expressions -------------------------

const serverAttachMenu = document.getElementById('server-attachment-menu');
document.getElementById('server-attach-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    document.getElementById('server-expression-picker')?.classList.add('hidden');
    serverAttachMenu?.classList.toggle('hidden');
});
serverAttachMenu?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-server-attach]');
    if (!item) return;
    serverAttachMenu.classList.add('hidden');
    if (item.dataset.serverAttach === 'role-picker') {
        openRolePickerModal();
        return;
    }
    document.getElementById(item.dataset.serverAttach === 'media' ? 'server-media-input' : 'server-file-input')?.click();
});
['server-file-input', 'server-media-input'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', async (event) => {
        const files = [...(event.target.files || [])];
        event.target.value = '';
        stageServerFiles(files);
    });
});
document.addEventListener('click', (event) => {
    if (!event.target.closest('#server-attachment-menu, #server-attach-btn')) serverAttachMenu?.classList.add('hidden');
});
document.getElementById('server-messages')?.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types?.includes('Files')) event.preventDefault();
});
document.getElementById('server-messages')?.addEventListener('drop', async (event) => {
    const files = [...(event.dataTransfer?.files || [])];
    if (!files.length) return;
    event.preventDefault();
    stageServerFiles(files);
});
document.getElementById('server-message-input')?.addEventListener('paste', async (event) => {
    const files = window.clipboardFiles ? window.clipboardFiles(event.clipboardData) : [...(event.clipboardData?.files || [])];
    if (!files.length) return;
    event.preventDefault();
    stageServerFiles(files);
});

// Voice note: same bar as direct messages, its own recorder.
const serverVoiceNote = { recorder: null, stream: null, chunks: [], cancelled: false, startedAt: 0, pausedMs: 0, pausedAt: null, timer: null, analyser: null, context: null, levels: [] };

function serverVoiceNoteElapsed() {
    const note = serverVoiceNote;
    if (!note.startedAt) return 0;
    const pausedNow = note.pausedAt ? Date.now() - note.pausedAt : 0;
    return Math.max(0, Math.floor((Date.now() - note.startedAt - note.pausedMs - pausedNow) / 1000));
}

function renderServerVoiceNote() {
    const note = serverVoiceNote;
    const seconds = serverVoiceNoteElapsed();
    const time = document.getElementById('server-voice-note-time');
    if (time) time.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    const wave = document.getElementById('server-voice-note-wave');
    if (!wave) return;
    if (note.analyser && note.recorder?.state === 'recording') {
        const data = new Uint8Array(note.analyser.fftSize);
        note.analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let k = 0; k < data.length; k += 1) {
            const v = (data[k] - 128) / 128;
            sum += v * v;
        }
        note.levels.push(Math.min(1, Math.sqrt(sum / data.length) * 4.5));
        if (note.levels.length > 400) note.levels.shift();
    }
    const count = Math.max(8, Math.floor(wave.clientWidth / 7));
    const recent = note.levels.slice(-count);
    const padded = new Array(Math.max(0, count - recent.length)).fill(0).concat(recent);
    if (wave.childElementCount !== count) wave.innerHTML = '<span></span>'.repeat(count);
    for (let k = 0; k < count; k += 1) {
        wave.children[k].style.height = `${Math.max(12, Math.round(padded[k] * 100))}%`;
        wave.children[k].classList.toggle('is-quiet', padded[k] < 0.04);
    }
}

function setServerVoiceNoteUI(recording) {
    document.getElementById('server-voice-note-bar')?.classList.toggle('hidden', !recording);
    document.getElementById('server-voice-note-bar')?.classList.remove('is-paused');
    document.getElementById('server-composer')?.classList.toggle('hidden', recording);
    document.getElementById('server-voice-note-btn')?.classList.toggle('recording', recording);
}

async function toggleServerVoiceNote() {
    const note = serverVoiceNote;
    if (note.recorder) {
        finishServerVoiceNote(true);
        return;
    }
    if (!activeServerChannelId) return;
    try {
        note.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        note.recorder = new MediaRecorder(note.stream);
        note.chunks = [];
        note.cancelled = false;
        note.startedAt = Date.now();
        note.pausedMs = 0;
        note.pausedAt = null;
        note.levels = [];
        try {
            note.context = new (window.AudioContext || window.webkitAudioContext)();
            note.analyser = note.context.createAnalyser();
            note.analyser.fftSize = 512;
            note.context.createMediaStreamSource(note.stream).connect(note.analyser);
        } catch (_error) {
            note.analyser = null;
        }
        note.recorder.ondataavailable = (event) => {
            if (event.data?.size) note.chunks.push(event.data);
        };
        note.recorder.onstop = async () => {
            clearInterval(note.timer);
            note.stream?.getTracks().forEach((track) => track.stop());
            note.context?.close().catch(() => {});
            const chunks = note.chunks;
            const cancelled = note.cancelled;
            Object.assign(note, { recorder: null, stream: null, chunks: [], timer: null, analyser: null, context: null, startedAt: 0 });
            setServerVoiceNoteUI(false);
            if (cancelled || !chunks.length) return;
            const blob = new Blob(chunks, { type: 'audio/webm' });
            await uploadServerFile(new File([blob], `voice-note-${Date.now()}.webm`, { type: 'audio/webm' }));
        };
        note.recorder.start(250);
        note.timer = setInterval(renderServerVoiceNote, 120);
        setServerVoiceNoteUI(true);
        renderServerVoiceNote();
    } catch (error) {
        console.error('Server voice note error:', error);
        showServerToast('Mikrofon erişimi sağlanamadı');
        setServerVoiceNoteUI(false);
    }
}

function finishServerVoiceNote(send) {
    const recorder = serverVoiceNote.recorder;
    if (!recorder) return;
    serverVoiceNote.cancelled = !send;
    if (recorder.state === 'paused') recorder.resume();
    recorder.stop();
}

document.getElementById('server-voice-note-btn')?.addEventListener('click', toggleServerVoiceNote);
document.getElementById('server-voice-note-send')?.addEventListener('click', () => finishServerVoiceNote(true));
document.getElementById('server-voice-note-cancel')?.addEventListener('click', () => finishServerVoiceNote(false));
document.getElementById('server-voice-note-pause')?.addEventListener('click', () => {
    const note = serverVoiceNote;
    if (!note.recorder) return;
    if (note.recorder.state === 'recording') {
        note.recorder.pause();
        note.pausedAt = Date.now();
    } else if (note.recorder.state === 'paused') {
        note.recorder.resume();
        if (note.pausedAt) note.pausedMs += Date.now() - note.pausedAt;
        note.pausedAt = null;
    }
    document.getElementById('server-voice-note-bar')?.classList.toggle('is-paused', note.recorder.state === 'paused');
});

// Expression picker: GIF / Sticker / Emoji tabs like direct messages.
let serverEmojiPicker = null;
let serverStickerPicker = null;
let serverGifPicker = null;

function serverCustomEmojis() {
    return (activeCommunityServer?.emojis || []).map((emoji) => ({
        id: `srv-${emoji.id}`,
        name: emoji.name,
        shortcode: emoji.name,
        imageUrl: serverMediaUrl(emoji.imageUrl)
    }));
}

function insertIntoServerInput(value) {
    const input = document.getElementById('server-message-input');
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + value + input.value.slice(end);
    input.setSelectionRange(start + value.length, start + value.length);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
}

function setServerExpressionTab(tab) {
    document.querySelectorAll('[data-server-expression-tab]').forEach((button) => {
        button.classList.toggle('active', button.dataset.serverExpressionTab === tab);
    });
    document.querySelectorAll('[data-server-expression-panel]').forEach((panel) => {
        const active = panel.dataset.serverExpressionPanel === tab;
        panel.classList.toggle('active', active);
        panel.classList.toggle('hidden', !active);
    });
    const popover = document.getElementById('server-expression-picker');
    if (tab === 'emoji' && !serverEmojiPicker && window.EmojiPicker) {
        serverEmojiPicker = new window.EmojiPicker('server-emoji-picker', (emoji) => {
            const value = typeof emoji === 'string' ? emoji : (emoji?.unicode || `:${emoji?.shortcode || ''}:`);
            insertIntoServerInput(value);
            popover?.classList.add('hidden');
        }, { customEmojis: serverCustomEmojis() });
    }
    if (tab === 'emoji') serverEmojiPicker?.setCustomEmojis?.(serverCustomEmojis());
    if (tab === 'sticker' && !serverStickerPicker && window.StickerPicker) {
        serverStickerPicker = new window.StickerPicker('server-sticker-picker', (sticker) => {
            popover?.classList.add('hidden');
            sendServerPayload({
                content: sticker?.emoji || sticker?.name || '',
                messageType: 'sticker',
                fileUrl: sticker?.imageUrl || undefined
            }).catch((error) => showServerToast(error.message));
        });
    }
    if (tab === 'gif' && !serverGifPicker && window.GifPicker) {
        serverGifPicker = new window.GifPicker('server-gif-picker', (url) => {
            popover?.classList.add('hidden');
            sendServerPayload({ content: '', messageType: 'gif', fileUrl: url }).catch((error) => showServerToast(error.message));
        });
    }
    if (tab === 'emoji') serverEmojiPicker?.focusSearch?.();
}

function toggleServerEmojiPicker() {
    const popover = document.getElementById('server-expression-picker');
    if (!popover) return;
    serverAttachMenu?.classList.add('hidden');
    const opening = popover.classList.contains('hidden');
    popover.classList.toggle('hidden', !opening);
    if (opening) {
        const current = document.querySelector('[data-server-expression-tab].active')?.dataset.serverExpressionTab || 'emoji';
        setServerExpressionTab(current);
    }
}
document.getElementById('server-emoji-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    toggleServerEmojiPicker();
});
document.querySelectorAll('[data-server-expression-tab]').forEach((button) => {
    button.addEventListener('click', (event) => {
        event.stopPropagation();
        setServerExpressionTab(button.dataset.serverExpressionTab);
    });
});
document.getElementById('server-expression-close')?.addEventListener('click', () => {
    document.getElementById('server-expression-picker')?.classList.add('hidden');
});
document.addEventListener('click', (event) => {
    if (!event.target.closest('#server-expression-picker, #server-emoji-btn')) {
        document.getElementById('server-expression-picker')?.classList.add('hidden');
    }
});
document.getElementById('server-expression-picker')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') document.getElementById('server-expression-picker')?.classList.add('hidden');
});

// ---- Search panel wiring -----------------------------------------------------------

document.getElementById('server-search-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const panel = document.getElementById('server-search-panel');
    if (panel?.classList.contains('hidden')) openServerSearch();
    else closeServerSearch();
});
document.getElementById('server-search-close')?.addEventListener('click', closeServerSearch);
document.getElementById('server-search-input')?.addEventListener('input', (event) => {
    clearTimeout(serverSearchTimer);
    const query = event.target.value;
    serverSearchTimer = setTimeout(() => runServerSearch(query), 300);
});
document.getElementById('server-search-input')?.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        event.preventDefault();
        closeServerSearch();
    }
    if (event.key === 'Enter') {
        clearTimeout(serverSearchTimer);
        saveServerRecentSearch(event.target.value);
        runServerSearch(event.target.value);
    }
});
document.getElementById('server-search-panel')?.addEventListener('click', async (event) => {
    event.stopPropagation();
    const input = document.getElementById('server-search-input');
    const filter = event.target.closest('[data-server-search-filter]');
    if (filter && input) {
        const token = filter.dataset.serverSearchFilter;
        input.value = `${input.value.trim()} ${token}`.trim() + (token.endsWith(':') ? '' : ' ');
        input.focus();
        if (!token.endsWith(':')) runServerSearch(input.value);
        return;
    }
    const recent = event.target.closest('[data-server-recent]');
    if (recent && input) {
        input.value = recent.dataset.serverRecent;
        runServerSearch(input.value);
        return;
    }
    if (event.target.closest('#server-search-clear-recent')) {
        try { localStorage.removeItem(SERVER_RECENT_SEARCH_KEY); } catch (_error) { /* ignore */ }
        renderServerSearchHome();
        return;
    }
    const item = event.target.closest('[data-jump-message]');
    if (item) {
        saveServerRecentSearch(input?.value);
        closeServerSearch();
        if (Number(item.dataset.jumpChannel) !== Number(activeServerChannelId)) {
            await openServerChannel(item.dataset.jumpChannel);
        }
        if (!jumpToServerMessage(item.dataset.jumpMessage)) showServerToast('Mesaj son 100 mesajın dışında kaldı');
    }
});
document.addEventListener('click', (event) => {
    if (!event.target.closest('#server-search-panel, #server-search-btn')) closeServerSearch();
});
// Ctrl+K opens the server search while a server channel is open.
document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
    if (!serverTabActive || !activeCommunityServer || !activeServerChannelId) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openServerSearch();
}, true);

// ---- Invite link, join with invite ----------------------------------------------

const INVITE_BASE = 'https://aethrowire.com/invite/';
const INVITE_RE = /(?:aethrowire\.com\/invite\/|^)([A-Za-z0-9]{6,16})\/?$/;
let currentInviteCode = null;

async function loadServerInvite(fresh = false) {
    const server = activeCommunityServer;
    const input = document.getElementById('server-invite-link');
    if (!server || !input) return;
    input.value = 'Bağlantı oluşturuluyor…';
    try {
        const data = await serverAuthFetch(`/servers/${server.id}/invites`, {
            method: 'POST',
            body: JSON.stringify({ fresh })
        });
        currentInviteCode = data.data.code;
        input.value = `${INVITE_BASE}${currentInviteCode}`;
        const expiry = document.getElementById('server-invite-expiry');
        if (expiry) {
            expiry.textContent = data.data.expiresAt
                ? `Bu bağlantının süresi ${new Date(data.data.expiresAt).toLocaleString('tr-TR')} tarihinde dolar.`
                : 'Bu bağlantının süresi dolmaz.';
        }
    } catch (error) {
        currentInviteCode = null;
        input.value = '';
        showModalError('server-invite-error', error.message);
    }
}

document.getElementById('server-invite-copy')?.addEventListener('click', () => {
    if (!currentInviteCode) return;
    copyServerText(`${INVITE_BASE}${currentInviteCode}`, 'Davet bağlantısı');
    const button = document.getElementById('server-invite-copy');
    button.textContent = 'Kopyalandı';
    setTimeout(() => { button.textContent = 'Kopyala'; }, 1600);
});
document.getElementById('server-invite-regen')?.addEventListener('click', () => loadServerInvite(true));

function inviteCodeFrom(value) {
    const match = String(value || '').trim().match(INVITE_RE);
    return match ? match[1] : null;
}

let joinPreviewTimer = null;
async function previewServerInvite() {
    const code = inviteCodeFrom(document.getElementById('server-join-code')?.value);
    const box = document.getElementById('server-join-preview');
    if (!box) return;
    if (!code) {
        box.classList.add('hidden');
        return;
    }
    try {
        const data = await serverAuthFetch(`/servers/invites/${code}`);
        const server = data.data;
        box.innerHTML = `
            <span class="srv-big-icon">${serverIconHtml(server)}</span>
            <div><strong>${escapeServerText(server.name)}${verifiedServerHtml(server)}</strong><small>${server.memberCount} üye${server.isMember ? ' · Zaten üyesin' : ''}</small></div>`;
        box.classList.remove('hidden');
        document.getElementById('server-join-error')?.classList.add('hidden');
    } catch (error) {
        box.classList.add('hidden');
        showModalError('server-join-error', error.message);
    }
}

function openServerJoinModal(prefill = '') {
    const input = document.getElementById('server-join-code');
    if (input) input.value = prefill;
    document.getElementById('server-join-preview')?.classList.add('hidden');
    openServerModal('server-join-modal');
    if (prefill) previewServerInvite();
}

/** Joins (or, for a member, only opens) the server of an invite. */
async function joinServerByCode(code, wasMember = false) {
    const { data: server } = await serverAuthFetch(`/servers/invites/${code}/join`, { method: 'POST' });
    if (!communityServers.some((item) => Number(item.id) === Number(server.id))) {
        communityServers.push({ id: server.id, name: server.name, ownerId: server.ownerId, iconUrl: server.iconUrl });
    }
    switchTab('servers');
    await openCommunityServer(server.id);
    if (!wasMember) window.showToast?.(`${server.name} sunucusuna katıldın`, 'success');
}

async function submitServerJoin() {
    const code = inviteCodeFrom(document.getElementById('server-join-code')?.value);
    if (!code) {
        showModalError('server-join-error', 'Geçerli bir davet bağlantısı gir.');
        return;
    }
    const button = document.getElementById('server-join-submit');
    button.disabled = true;
    try {
        await joinServerByCode(code);
        closeServerModal('server-join-modal');
    } catch (error) {
        showModalError('server-join-error', error.message);
    } finally {
        button.disabled = false;
    }
}

document.getElementById('server-join-code')?.addEventListener('input', () => {
    clearTimeout(joinPreviewTimer);
    joinPreviewTimer = setTimeout(previewServerInvite, 350);
});
document.getElementById('server-join-submit')?.addEventListener('click', submitServerJoin);
document.getElementById('server-join-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitServerJoin();
});
document.getElementById('create-server-join')?.addEventListener('click', () => {
    closeCreateServerModal();
    openServerJoinModal();
});
// Invite links inside any message open the join dialog instead of the browser.
document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href], a[data-url]');
    if (!link) return;
    const code = inviteCodeFrom(link.dataset.url || link.getAttribute('href'));
    if (!code || !/aethrowire\.com\/invite\//.test(link.dataset.url || link.getAttribute('href') || '')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openServerJoinModal(`${INVITE_BASE}${code}`);
}, true);

// ---- Categories -------------------------------------------------------------------

let editingCategoryId = null;

function openCategoryModal(category = null) {
    editingCategoryId = category?.id || null;
    document.getElementById('server-category-title').textContent = category ? 'Kategoriyi düzenle' : 'Kategori oluştur';
    document.querySelector('#server-category-save span').textContent = category ? 'Kaydet' : 'Oluştur';
    const input = document.getElementById('server-category-name');
    if (input) input.value = category?.name || '';
    openServerModal('server-category-modal');
}

async function submitCategory() {
    const server = activeCommunityServer;
    const name = String(document.getElementById('server-category-name')?.value || '').trim();
    if (!server) return;
    if (!name) {
        showModalError('server-category-error', 'Kategori adı gerekli.');
        return;
    }
    try {
        if (editingCategoryId) {
            const data = await serverAuthFetch(`/servers/${server.id}/categories/${editingCategoryId}`, { method: 'PATCH', body: JSON.stringify({ name }) });
            const category = (server.categories || []).find((item) => Number(item.id) === Number(editingCategoryId));
            if (category) category.name = data.data.name;
        } else {
            const data = await serverAuthFetch(`/servers/${server.id}/categories`, { method: 'POST', body: JSON.stringify({ name }) });
            server.categories = [...(server.categories || []), data.data];
        }
        closeServerModal('server-category-modal');
        renderServerChannels();
    } catch (error) {
        showModalError('server-category-error', error.message);
    }
}
document.getElementById('server-category-save')?.addEventListener('click', submitCategory);
document.getElementById('server-category-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    submitCategory();
});

async function deleteCategory(category) {
    const server = activeCommunityServer;
    if (!server || !category) return;
    const ok = await window.appConfirm({
        title: 'Kategoriyi sil',
        message: `${category.name} kategorisi silinecek. İçindeki kanallar silinmez, kategorisiz kanallara taşınır.`,
        confirmLabel: 'Kategoriyi sil'
    });
    if (!ok) return;
    try {
        await serverAuthFetch(`/servers/${server.id}/categories/${category.id}`, { method: 'DELETE' });
        server.categories = (server.categories || []).filter((item) => Number(item.id) !== Number(category.id));
        (server.channels || []).forEach((channel) => {
            if (Number(channel.categoryId) === Number(category.id)) channel.categoryId = null;
        });
        renderServerChannels();
    } catch (error) {
        showServerToast(error.message);
    }
}

// Channel column: clicks, category toggles, "+" buttons, right-click menus.
const channelScroll = document.getElementById('server-channel-scroll');
channelScroll?.addEventListener('click', (event) => {
    const add = event.target.closest('[data-create-channel]');
    if (add) {
        event.stopPropagation();
        openCreateChannelModal(add.dataset.createChannel, add.dataset.categoryId || null);
        return;
    }
    const toggle = event.target.closest('[data-toggle-category]');
    if (toggle) {
        toggleCategory(toggle.dataset.toggleCategory);
        return;
    }
    serverChannelClick(event);
});
channelScroll?.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('[data-channel-id]');
    if (row) {
        event.preventDefault();
        const channel = findServerChannel(row.dataset.channelId);
        if (channel) openChannelContextMenu(event, channel);
        return;
    }
    if (!can('manageChannels')) return;
    event.preventDefault();
    const header = event.target.closest('.srv-category[data-category-id]');
    const category = header ? (activeCommunityServer?.categories || []).find((item) => Number(item.id) === Number(header.dataset.categoryId)) : null;
    openCategoryContextMenu(event, category);
});

function openCategoryContextMenu(event, category) {
    const menu = document.getElementById('channel-context-menu');
    if (!menu) return;
    closeServerMenu();
    contextChannelId = null;
    menu.dataset.categoryId = category?.id || '';
    const item = (action, icon, label, cls = '') => `<button class="srv-menu-item ${cls}" type="button" role="menuitem" data-category-action="${action}">${window.menuIcon(icon)}<span>${label}</span></button>`;
    menu.innerHTML = [
        item('create-text', 'hash', 'Metin kanalı oluştur'),
        item('create-voice', 'voice', 'Ses kanalı oluştur'),
        item('create-category', 'folder', 'Kategori oluştur'),
        category ? '<div class="srv-menu-sep"></div>' : '',
        category ? item('edit', 'edit', 'Kategoriyi düzenle') : '',
        category ? item('delete', 'delete', 'Kategoriyi sil', 'is-danger') : ''
    ].join('');
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
}

document.getElementById('channel-context-menu')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-category-action]');
    if (!item) return;
    const menu = document.getElementById('channel-context-menu');
    const category = (activeCommunityServer?.categories || []).find((entry) => Number(entry.id) === Number(menu.dataset.categoryId));
    closeChannelContextMenu();
    switch (item.dataset.categoryAction) {
        case 'create-text': openCreateChannelModal('text', category?.id || null); break;
        case 'create-voice': openCreateChannelModal('voice', category?.id || null); break;
        case 'create-category': openCategoryModal(); break;
        case 'edit': openCategoryModal(category); break;
        case 'delete': deleteCategory(category); break;
        default:
    }
});

// ---- Member list: live status + right-click menu ------------------------------------

function bindServerStatusUpdates() {
    const socket = window.socketManager?.socket;
    if (!socket) {
        setTimeout(bindServerStatusUpdates, 1000);
        return;
    }
    if (socket.__aethroServerStatusBound) return;
    socket.__aethroServerStatusBound = true;
    socket.on('status:changed', (data) => {
        const member = findServerMember(data?.userId);
        if (!member) return;
        member.user.status = data.status;
        member.isOnline = data.status !== 'offline' && data.status !== 'invisible';
        renderServerMembers();
    });
    socket.on('server:member-joined', (data) => {
        const server = activeCommunityServer;
        if (!server || Number(data?.serverId) !== Number(server.id) || !data.member?.user) return;
        const existing = findServerMember(data.member.user.id);
        if (existing) Object.assign(existing, data.member);
        else server.members = [...(server.members || []), data.member];
        renderServerMembers();
        renderSettingsMembers();
        renderServerInfo();
    });
    socket.on('server:member-left', (data) => {
        const server = activeCommunityServer;
        if (!server || Number(data?.serverId) !== Number(server.id)) return;
        server.members = (server.members || []).filter((member) => Number(member.user?.id) !== Number(data.userId));
        renderServerMembers();
        renderSettingsMembers();
        renderServerInfo();
    });
    socket.on('server:member-roles', (data) => {
        if (Number(data?.serverId) !== Number(activeCommunityServer?.id)) return;
        const member = findServerMember(data.userId);
        if (!member) return;
        member.roleIds = data.roleIds || [];
        renderServerMembers();
        refreshMiniProfileRoles(data.userId);
    });
    socket.on('server:removed', (data) => {
        if (!data?.serverId) return;
        if (Number(activeCommunityServer?.id) === Number(data.serverId)) {
            afterServerRemoved(data.serverId);
            showServerToast('Bu sunucudan çıkarıldın');
        } else {
            communityServers = communityServers.filter((item) => Number(item.id) !== Number(data.serverId));
            window.renderServerDock?.();
        }
    });
    socket.on('server:message-updated', applyServerMessageUpdate);
    socket.on('server:message-deleted', applyServerMessageDelete);
}
bindServerStatusUpdates();

let memberMenuUserId = null;
function openMemberContextMenu(event, member) {
    let menu = document.getElementById('server-member-menu');
    if (!menu) {
        menu = document.createElement('div');
        menu.id = 'server-member-menu';
        menu.className = 'srv-menu srv-context-menu hidden';
        document.body.appendChild(menu);
        menu.addEventListener('click', async (clickEvent) => {
            const roleToggle = clickEvent.target.closest('[data-member-role]');
            const target = findServerMember(memberMenuUserId);
            if (roleToggle && target) {
                clickEvent.stopPropagation();
                const roleId = Number(roleToggle.dataset.memberRole);
                const next = target.roleIds?.includes(roleId) ? target.roleIds.filter((id) => id !== roleId) : [...(target.roleIds || []), roleId];
                await setMemberRoles(target, next);
                openMemberContextMenu({ clientX: parseFloat(menu.style.left), clientY: parseFloat(menu.style.top) }, target);
                return;
            }
            const item = clickEvent.target.closest('[data-member-action]');
            if (!item || !target) return;
            menu.classList.add('hidden');
            runMemberAction(item.dataset.memberAction, target);
        });
        document.addEventListener('click', (clickEvent) => {
            if (!clickEvent.target.closest('#server-member-menu')) menu.classList.add('hidden');
        });
    }
    memberMenuUserId = member.user.id;
    const self = Number(member.user.id) === Number(window.currentUser?.id);
    const bot = !!member.user.isBot;
    const item = (action, icon, label, cls = '') => `<button class="srv-menu-item ${cls}" type="button" data-member-action="${action}">${window.menuIcon(icon)}<span>${label}</span></button>`;
    const roles = activeCommunityServer?.roles || [];
    menu.innerHTML = [
        item('profile', 'user', 'Profil'),
        !self && !bot ? item('message', 'message', 'Mesaj gönder') : '',
        item('copy-id', 'id', 'Kullanıcı kimliğini kopyala'),
        can('manageRoles') && roles.length && member.role !== 'owner' ? `<div class="srv-menu-sep"></div><div class="srv-menu-label">Roller</div>${roles.map((role) => `
            <button class="srv-menu-item srv-menu-check${member.roleIds?.includes(role.id) ? ' is-checked' : ''}" type="button" data-member-role="${role.id}">
                <span><i class="srv-role-dot" style="background:${escapeServerText(role.color || '#99aab5')}"></i>${escapeServerText(role.name)}</span>
                <b aria-hidden="true">✓</b>
            </button>`).join('')}` : '',
        !self && !bot && member.role !== 'owner' && ['kickMembers', 'banMembers', 'moderateMembers', 'muteMembers'].some(can) ? '<div class="srv-menu-sep"></div>' : '',
        can('muteMembers') && !self && !bot && member.role !== 'owner' ? (member.voiceMuted ? item('voice-unmute', 'mic', 'Seste susturmayı kaldır') : item('voice-mute', 'micOff', 'Seste herkes için sustur', 'is-danger')) : '',
        can('moderateMembers') && !self && !bot && member.role !== 'owner' ? (memberTimedOut(member) ? item('timeout-remove', 'clock', 'Zaman aşımını kaldır') : item('timeout', 'clock', 'Zaman aşımı uygula', 'is-danger')) : '',
        can('kickMembers') && !self && !bot && member.role !== 'owner' ? item('kick', 'kick', 'Sunucudan at', 'is-danger') : '',
        can('banMembers') && !self && !bot && member.role !== 'owner' ? item('ban', 'ban', 'Yasakla', 'is-danger') : ''
    ].join('');
    menu.classList.remove('hidden');
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 8))}px`;
}

async function setMemberRoles(member, roleIds) {
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/members/${member.user.id}/roles`, {
            method: 'PUT',
            body: JSON.stringify({ roleIds })
        });
        member.roleIds = data.data.roleIds;
        renderServerMembers();
        renderSettingsMembers();
        rerenderServerMessages();
    } catch (error) {
        showServerToast(error.message);
    }
}

async function kickServerMember(member) {
    const ok = await window.appConfirm({
        title: `${member.user.displayName} adlı üyeyi at`,
        message: 'Bu üye sunucudan çıkarılacak. Yeni bir davetle tekrar katılabilir.',
        confirmLabel: 'Sunucudan at'
    });
    if (!ok) return;
    try {
        await serverAuthFetch(`/servers/${activeCommunityServer.id}/members/${member.user.id}`, { method: 'DELETE' });
        activeCommunityServer.members = activeCommunityServer.members.filter((item) => item !== member);
        renderServerMembers();
        renderSettingsMembers();
        renderServerInfo();
    } catch (error) {
        showServerToast(error.message);
    }
}

function runMemberAction(action, member) {
    switch (action) {
        case 'profile':
            if (typeof showMiniProfile === 'function') {
                const row = document.querySelector(`.server-member-row[data-user-id="${CSS.escape(String(member.user.id))}"]`);
                showMiniProfile(member.user.id, row || document.body);
            }
            break;
        case 'message':
            if (typeof startChatWithUser === 'function') startChatWithUser(member.user.id);
            break;
        case 'copy-id':
            copyServerText(member.user.id, 'Kullanıcı kimliği');
            break;
        case 'voice-mute':
        case 'voice-unmute':
            moderateServerVoice(member.user.id, action.slice('voice-'.length));
            break;
        case 'timeout':
        case 'timeout-remove':
        case 'ban':
            runModerationAction(action, member);
            break;
        case 'kick':
            kickServerMember(member);
            break;
        default:
    }
}

document.getElementById('server-member-list')?.addEventListener('contextmenu', (event) => {
    const row = event.target.closest('.server-member-row[data-user-id]');
    const member = row && findServerMember(row.dataset.userId);
    if (!member) return;
    event.preventDefault();
    openMemberContextMenu(event, member);
});
document.getElementById('server-member-list')?.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    const row = event.target.closest('.server-member-row[data-user-id]');
    if (row) row.click();
});

// ---- Server settings: overview, roles, members, emojis, audit log ---------------------

const PERMISSION_LABELS = [
    ['administrator', 'Yönetici', 'Tüm yetkiler. Dikkatli ver.'],
    ['manageServer', 'Sunucuyu yönet', 'Sunucu adını ve simgesini değiştirebilir.'],
    ['manageChannels', 'Kanalları yönet', 'Kanal ve kategori oluşturur, düzenler, siler.'],
    ['manageRoles', 'Rolleri yönet', 'Rol oluşturur ve üyelere rol verir.'],
    ['manageMessages', 'Mesajları yönet', 'Başkalarının mesajlarını siler ve mesaj sabitler.'],
    ['kickMembers', 'Üyeleri at', 'Üyeleri sunucudan çıkarabilir.'],
    ['banMembers', 'Üyeleri yasakla', 'Üyeleri kalıcı olarak yasaklar ve yasakları kaldırır.'],
    ['moderateMembers', 'Zaman aşımı uygula', 'Üyeleri belirli bir süre susturur.'],
    ['muteMembers', 'Üyeleri seste sustur', 'Ses kanallarında birini herkes için susturur.'],
    ['moveMembers', 'Üyeleri taşı', 'Üyeleri başka ses kanalına taşır ve sesten çıkarır.'],
    ['mentionEveryone', '@everyone kullan', 'Kanaldaki herkese bildirim gönderebilir.'],
    ['manageEmojis', 'Emojileri yönet', 'Sunucu emojisi ekler ve siler.'],
    ['viewAuditLog', 'Denetim kaydını gör', 'Sunucuda yapılan yönetim işlemlerini görür.'],
    ['createInvite', 'Davet oluştur', 'Davet bağlantısı oluşturur ve üye ekler.']
];
const ROLE_COLORS = ['#99aab5', '#1abc9c', '#2ecc71', '#3498db', '#9b59b6', '#e91e63', '#f1c40f', '#e67e22', '#e74c3c', '#607d8b'];
const SETTINGS_TITLES = { general: 'Genel bakış', roles: 'Roller', members: 'Üyeler', bans: 'Yasaklar', emojis: 'Emojiler', bot: 'Bot', audit: 'Denetim kaydı' };
let editingRoleId = null;

function settingsTabAllowed(tab) {
    if (tab === 'general') return can('manageServer');
    if (tab === 'roles') return can('manageRoles');
    if (tab === 'members') return ['manageRoles', 'kickMembers', 'banMembers', 'moderateMembers'].some(can);
    if (tab === 'bans') return can('banMembers');
    if (tab === 'emojis') return can('manageEmojis');
    if (tab === 'bot') return can('manageServer');
    if (tab === 'audit') return can('viewAuditLog');
    return false;
}

function showSettingsTab(tab) {
    document.querySelectorAll('.srv-settings-tab').forEach((button) => {
        button.classList.toggle('hidden', !settingsTabAllowed(button.dataset.settingsTab));
        button.classList.toggle('is-active', button.dataset.settingsTab === tab);
    });
    document.querySelectorAll('[data-settings-panel]').forEach((panel) => {
        panel.classList.toggle('hidden', panel.dataset.settingsPanel !== tab);
    });
    document.getElementById('server-settings-heading').textContent = SETTINGS_TITLES[tab] || '';
    if (tab === 'roles') renderSettingsRoles();
    if (tab === 'members') renderSettingsMembers();
    if (tab === 'bans') loadServerBans();
    if (tab === 'emojis') renderSettingsEmojis();
    if (tab === 'bot') loadServerBot();
    if (tab === 'audit') loadAuditLog();
}

function openServerSettings(tab) {
    const server = activeCommunityServer;
    if (!server) return;
    pendingServerSettingsIcon = null;
    const name = document.getElementById('server-settings-name');
    if (name) name.value = server.name;
    const preview = document.getElementById('server-settings-icon-preview');
    if (preview) preview.innerHTML = serverIconHtml(server);
    document.getElementById('server-settings-nav-title').textContent = server.name;
    editingRoleId = null;
    const first = tab && settingsTabAllowed(tab) ? tab : ['general', 'roles', 'members', 'bans', 'emojis', 'bot', 'audit'].find(settingsTabAllowed);
    openServerModal('server-settings-modal');
    showSettingsTab(first || 'general');
}

document.querySelector('.srv-settings-nav')?.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-settings-tab]');
    if (tab) showSettingsTab(tab.dataset.settingsTab);
});

function renderSettingsRoles() {
    const list = document.getElementById('server-role-list');
    if (!list || !activeCommunityServer) return;
    const roles = [...(activeCommunityServer.roles || [])].sort((a, b) => b.position - a.position);
    const counts = new Map();
    (activeCommunityServer.members || []).forEach((member) => (member.roleIds || []).forEach((id) => counts.set(id, (counts.get(id) || 0) + 1)));
    list.innerHTML = roles.length ? roles.map((role) => `
        <button type="button" class="srv-role-item${Number(role.id) === Number(editingRoleId) ? ' is-active' : ''}" data-role-id="${role.id}">
            <i class="srv-role-dot" style="background:${escapeServerText(role.color || '#99aab5')}"></i>
            <span>${escapeServerText(role.name)}</span>
            <small>${counts.get(role.id) || 0}</small>
        </button>`).join('') : '<p class="srv-settings-empty">Henüz rol yok.</p>';
    renderRoleEditor();
}

function renderRoleEditor() {
    const box = document.getElementById('server-role-editor');
    const role = serverRoleById(editingRoleId);
    if (!box) return;
    if (!role) {
        box.innerHTML = '<p class="srv-settings-empty">Düzenlemek için bir rol seç veya yeni rol oluştur.</p>';
        return;
    }
    box.innerHTML = `
        <label class="sheet-label" for="server-role-name">Rol adı</label>
        <input class="sheet-input" id="server-role-name" maxlength="60" value="${escapeServerText(role.name)}">
        <span class="sheet-label">Rol rengi</span>
        <div class="srv-role-colors">
            ${ROLE_COLORS.map((color) => `<button type="button" class="srv-role-swatch${role.color === color ? ' is-active' : ''}" data-role-color="${color}" style="background:${color}" aria-label="${color}"></button>`).join('')}
            <label class="srv-role-swatch srv-role-custom" title="Özel renk"><input type="color" id="server-role-color" value="${escapeServerText(role.color || '#99aab5')}"></label>
        </div>
        <span class="sheet-label">İzinler</span>
        <div class="srv-perm-list">
            ${PERMISSION_LABELS.map(([key, label, hint]) => `
                <label class="srv-perm-row">
                    <span><strong>${label}</strong><small>${hint}</small></span>
                    <span class="sheet-toggle"><input type="checkbox" data-role-perm="${key}" ${role.permissions?.[key] ? 'checked' : ''}><i></i></span>
                </label>`).join('')}
        </div>
        <div class="form-error hidden" id="server-role-error" role="alert"></div>
        <div class="srv-settings-actions">
            <button type="button" class="btn btn-ghost btn-sm srv-danger-text" id="server-role-delete">Rolü sil</button>
            <button type="button" class="btn btn-primary btn-sm" id="server-role-save">Kaydet</button>
        </div>`;
}

document.getElementById('server-role-list')?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-role-id]');
    if (!item) return;
    editingRoleId = Number(item.dataset.roleId);
    renderSettingsRoles();
});
document.getElementById('server-role-create')?.addEventListener('click', async () => {
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/roles`, {
            method: 'POST',
            body: JSON.stringify({ name: 'yeni rol', color: '#99aab5', permissions: { createInvite: true } })
        });
        activeCommunityServer.roles = [...(activeCommunityServer.roles || []), data.data];
        editingRoleId = data.data.id;
        renderSettingsRoles();
        document.getElementById('server-role-name')?.select();
    } catch (error) {
        showServerToast(error.message);
    }
});
document.getElementById('server-role-editor')?.addEventListener('click', async (event) => {
    const swatch = event.target.closest('[data-role-color]');
    if (swatch) {
        document.querySelectorAll('.srv-role-swatch').forEach((item) => item.classList.toggle('is-active', item === swatch));
        document.getElementById('server-role-color').value = swatch.dataset.roleColor;
        return;
    }
    const role = serverRoleById(editingRoleId);
    if (!role) return;
    if (event.target.closest('#server-role-save')) {
        const permissions = {};
        document.querySelectorAll('[data-role-perm]').forEach((input) => { permissions[input.dataset.rolePerm] = input.checked; });
        try {
            const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/roles/${role.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    name: document.getElementById('server-role-name').value,
                    color: document.getElementById('server-role-color').value,
                    permissions
                })
            });
            Object.assign(role, data.data);
            renderSettingsRoles();
            renderServerMembers();
            rerenderServerMessages();
            window.showToast?.('Rol kaydedildi', 'success');
        } catch (error) {
            showModalError('server-role-error', error.message);
        }
    }
    if (event.target.closest('#server-role-delete')) {
        const ok = await window.appConfirm({ title: 'Rolü sil', message: `${role.name} rolü silinecek ve tüm üyelerden kaldırılacak.`, confirmLabel: 'Rolü sil' });
        if (!ok) return;
        try {
            await serverAuthFetch(`/servers/${activeCommunityServer.id}/roles/${role.id}`, { method: 'DELETE' });
            activeCommunityServer.roles = activeCommunityServer.roles.filter((item) => item !== role);
            (activeCommunityServer.members || []).forEach((member) => {
                member.roleIds = (member.roleIds || []).filter((id) => Number(id) !== Number(role.id));
            });
            editingRoleId = null;
            renderSettingsRoles();
            renderServerMembers();
        } catch (error) {
            showServerToast(error.message);
        }
    }
});

function renderSettingsMembers() {
    const box = document.getElementById('server-settings-members');
    if (!box || !activeCommunityServer || box.closest('.hidden')) return;
    const filter = String(document.getElementById('server-settings-member-filter')?.value || '').toLocaleLowerCase('tr');
    const members = (activeCommunityServer.members || [])
        .filter((member) => !filter || `${member.user.displayName} ${member.user.username}`.toLocaleLowerCase('tr').includes(filter));
    const roles = activeCommunityServer.roles || [];
    box.innerHTML = members.map((member) => {
        const self = Number(member.user.id) === Number(window.currentUser?.id);
        const owner = member.role === 'owner';
        return `
            <div class="srv-settings-member" data-user-id="${member.user.id}">
                <img src="${escapeServerText(serverMediaUrl(member.user.avatarUrl))}" alt="">
                <div class="srv-settings-member-name">
                    <strong>${escapeServerText(member.user.displayName)}${botBadgeHtml(member.user)}${owner ? ' <em>Sahip</em>' : ''}</strong>
                    <small>@${escapeServerText(member.user.username || '')}${member.joinedAt ? ` · ${new Date(member.joinedAt).toLocaleDateString('tr-TR')} tarihinde katıldı` : ''}</small>
                    <div class="srv-role-chips">
                        ${memberRoles(member).map((role) => `<span class="srv-role-chip"><i class="srv-role-dot" style="background:${escapeServerText(role.color || '#99aab5')}"></i>${escapeServerText(role.name)}</span>`).join('')}
                    </div>
                </div>
                <div class="srv-settings-member-actions">
                    ${can('manageRoles') && roles.length && !owner ? '<button type="button" class="btn btn-ghost btn-sm" data-settings-member="roles">Roller</button>' : ''}
                    ${can('kickMembers') && !owner && !self && !member.user.isBot ? '<button type="button" class="btn btn-ghost btn-sm srv-danger-text" data-settings-member="kick">At</button>' : ''}
                </div>
            </div>`;
    }).join('') || '<p class="srv-settings-empty">Üye bulunamadı.</p>';
}
document.getElementById('server-settings-member-filter')?.addEventListener('input', renderSettingsMembers);
document.getElementById('server-settings-members')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-settings-member]');
    const row = event.target.closest('[data-user-id]');
    const member = row && findServerMember(row.dataset.userId);
    if (!button || !member) return;
    event.stopPropagation();
    if (button.dataset.settingsMember === 'kick') kickServerMember(member);
    if (button.dataset.settingsMember === 'roles') {
        const rect = button.getBoundingClientRect();
        openMemberContextMenu({ clientX: rect.left - 120, clientY: rect.bottom + 4 }, member);
    }
});

function renderSettingsEmojis() {
    const grid = document.getElementById('server-emoji-list');
    if (!grid || !activeCommunityServer) return;
    const emojis = activeCommunityServer.emojis || [];
    const limit = activeCommunityServer.maxEmojis;
    document.getElementById('server-emoji-limit').textContent = limit ? ` · en çok ${limit} emoji` : '';
    grid.innerHTML = emojis.length ? emojis.map((emoji) => `
        <div class="srv-emoji-card">
            <img src="${escapeServerText(serverMediaUrl(emoji.imageUrl))}" alt="">
            <span>:${escapeServerText(emoji.name)}:</span>
            <button type="button" class="btn btn-icon btn-sm" data-delete-emoji="${emoji.id}" title="Sil" aria-label="Emojiyi sil">${MSG_ICONS.delete}</button>
        </div>`).join('') : '<p class="srv-settings-empty">Henüz özel emoji yok. Yüklediğin emojiler mesajlarda :ad: olarak kullanılabilir.</p>';
}
document.getElementById('server-emoji-file')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeCommunityServer) return;
    let name = file.name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
    if (name.length < 2) name = `emoji_${(activeCommunityServer.emojis || []).length + 1}`;
    const form = new FormData();
    form.append('emoji', file, file.name);
    form.append('name', name);
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/emojis`, { method: 'POST', body: form });
        activeCommunityServer.emojis = [...(activeCommunityServer.emojis || []), data.data];
        document.getElementById('server-emoji-error')?.classList.add('hidden');
        renderSettingsEmojis();
        serverEmojiPicker?.setCustomEmojis?.(serverCustomEmojis());
    } catch (error) {
        showModalError('server-emoji-error', error.message);
    }
});
document.getElementById('server-emoji-list')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-delete-emoji]');
    if (!button) return;
    try {
        await serverAuthFetch(`/servers/${activeCommunityServer.id}/emojis/${button.dataset.deleteEmoji}`, { method: 'DELETE' });
        activeCommunityServer.emojis = activeCommunityServer.emojis.filter((emoji) => Number(emoji.id) !== Number(button.dataset.deleteEmoji));
        renderSettingsEmojis();
        serverEmojiPicker?.setCustomEmojis?.(serverCustomEmojis());
    } catch (error) {
        showModalError('server-emoji-error', error.message);
    }
});

const AUDIT_TEXT = {
    server_update: (m) => `sunucu adını <b>${m.name}</b> olarak değiştirdi`,
    channel_create: (m) => `<b>${m.type === 'voice' ? '' : '#'}${m.name}</b> kanalını oluşturdu`,
    channel_update: (m) => `<b>${m.name}</b> kanalını düzenledi`,
    channel_delete: (m) => `<b>${m.name}</b> kanalını sildi`,
    category_create: (m) => `<b>${m.name}</b> kategorisini oluşturdu`,
    category_update: (m) => `<b>${m.name}</b> kategorisini düzenledi`,
    category_delete: (m) => `<b>${m.name}</b> kategorisini sildi`,
    role_create: (m) => `<b>${m.name}</b> rolünü oluşturdu`,
    role_update: (m) => `<b>${m.name}</b> rolünü güncelledi`,
    role_delete: (m) => `<b>${m.name}</b> rolünü sildi`,
    member_roles: (m, target) => `<b>${target}</b> üyesinin rollerini güncelledi${(m.roles || []).length ? `: ${m.roles.join(', ')}` : ''}`,
    member_kick: (m) => `<b>@${m.username || 'üye'}</b> üyesini sunucudan attı`,
    member_ban: (m) => `<b>@${m.username || 'üye'}</b> üyesini yasakladı${m.reason ? `: ${m.reason}` : ''}`,
    member_unban: (m) => `<b>@${m.username || 'üye'}</b> kullanıcısının yasağını kaldırdı`,
    member_timeout: (m) => `<b>@${m.username || 'üye'}</b> üyesine ${formatDuration(Number(m.minutes) * 60)} zaman aşımı uyguladı`,
    member_timeout_remove: (m) => `<b>@${m.username || 'üye'}</b> üyesinin zaman aşımını kaldırdı`,
    voice_mute: (m) => `<b>@${m.username || 'üye'}</b> üyesini seste susturdu`,
    voice_unmute: (m) => `<b>@${m.username || 'üye'}</b> üyesinin seste susturmasını kaldırdı`,
    voice_move: (m) => `<b>@${m.username || 'üye'}</b> üyesini <b>${m.channel || ''}</b> ses kanalına taşıdı`,
    voice_disconnect: (m) => `<b>@${m.username || 'üye'}</b> üyesini sesten çıkardı`,
    channel_permissions: (m) => `<b>${m.name}</b> kanalının izinlerini değiştirdi`,
    role_picker_create: (m) => `<b>#${m.channel || ''}</b> kanalına rol seçme mesajı ekledi`,
    member_add: (m) => `<b>@${m.username || 'üye'}</b> üyesini sunucuya ekledi`,
    member_join: () => 'davet bağlantısıyla sunucuya katıldı',
    message_delete: (m) => `<b>#${m.channel || ''}</b> kanalındaki bir mesajı sildi`,
    bot_add: () => 'botu sunucuya ekledi',
    bot_remove: () => 'botu sunucudan kaldırdı',
    bot_update: () => 'bot ayarlarını değiştirdi',
    bot_profile: (m) => `botun profilini değiştirdi: <b>${m.name || ''}</b>`,
    emoji_create: (m) => `<b>:${m.name}:</b> emojisini ekledi`,
    emoji_delete: (m) => `<b>:${m.name}:</b> emojisini sildi`,
    invite_create: (m) => `<b>${m.code}</b> davet bağlantısını oluşturdu`
};

async function loadAuditLog() {
    const list = document.getElementById('server-audit-list');
    if (!list || !activeCommunityServer) return;
    list.innerHTML = '<p class="srv-settings-empty">Yükleniyor…</p>';
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/audit-log`);
        const entries = data.data || [];
        list.innerHTML = entries.length ? entries.map((entry) => {
            const safe = Object.fromEntries(Object.entries(entry.metadata || {}).map(([key, value]) => [key, Array.isArray(value) ? value.map(escapeServerText) : escapeServerText(value)]));
            const target = escapeServerText(findServerMember(entry.targetId)?.user.displayName || 'üye');
            const text = (AUDIT_TEXT[entry.action] || (() => escapeServerText(entry.action)))(safe, target);
            return `
                <div class="srv-audit-row">
                    <img src="${escapeServerText(serverMediaUrl(entry.user?.avatarUrl))}" alt="">
                    <p><strong>${escapeServerText(entry.user?.displayName || 'Bilinmeyen')}</strong> ${text}</p>
                    <time>${escapeServerText(formatServerTime(entry.createdAt, true))}</time>
                </div>`;
        }).join('') : '<p class="srv-settings-empty">Henüz kayıt yok.</p>';
    } catch (error) {
        list.innerHTML = `<p class="srv-settings-empty">${escapeServerText(error.message)}</p>`;
    }
}

window.loadCommunityServers = loadCommunityServers;
window.openCreateServerModal = openCreateServerModal;
window.onServerTabChange = onServerTabChange;
window.openServerJoinModal = openServerJoinModal;
window.refreshServerMembers = renderServerMembers;
bindServerSocket();
