const SERVER_API_URL = window.location.protocol === 'file:'
    ? 'https://api.aethrowire.com/api'
    : `${window.location.origin}/api`;

let communityServers = [];
let activeCommunityServer = null;
let activeServerChannelId = null;
const seenServerMessageIds = new Set();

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
    if (/^https?:/i.test(url) || url.startsWith('data:')) return url;
    const base = SERVER_API_URL.replace(/\/api\/?$/, '');
    return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`;
}

async function serverAuthFetch(path, options = {}) {
    const token = await window.electronAPI?.store?.get('token');
    const headers = { ...(options.headers || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (options.body) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${SERVER_API_URL}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) {
        throw new Error(data.message || 'İstek başarısız');
    }
    return data;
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
}

async function loadCommunityServers() {
    bindServerSocket();
    try {
        const data = await serverAuthFetch('/servers');
        communityServers = data.data || [];
        renderCommunityServers();
    } catch (error) {
        console.error('Sunucular yüklenemedi:', error);
    }
}

function renderCommunityServers() {
    const list = document.getElementById('server-list');
    if (!list) return;
    if (!communityServers.length) {
        list.innerHTML = '<p class="server-empty">Henüz bir sunucun yok.</p>';
        return;
    }
    list.innerHTML = communityServers.map((server) => `
        <button class="server-row ${activeCommunityServer?.id === server.id ? 'is-active' : ''}" type="button" data-server-id="${server.id}">
            <span class="server-mark">${escapeServerText(server.name.slice(0, 1).toUpperCase())}</span>
            <span>${escapeServerText(server.name)}</span>
        </button>
    `).join('');
}

function showServerHome() {
    activeCommunityServer = null;
    activeServerChannelId = null;
    document.getElementById('server-home')?.classList.remove('hidden');
    document.getElementById('server-channels')?.classList.add('hidden');
    document.getElementById('server-stage-empty')?.classList.remove('hidden');
    document.getElementById('server-stage-chat')?.classList.add('hidden');
    document.getElementById('server-member-list').innerHTML = '';
    renderCommunityServers();
}

async function openCommunityServer(serverId) {
    const data = await serverAuthFetch(`/servers/${serverId}`);
    activeCommunityServer = data.data;
    document.getElementById('server-home')?.classList.add('hidden');
    document.getElementById('server-channels')?.classList.remove('hidden');
    document.getElementById('server-channel-title').textContent = activeCommunityServer.name;
    const owner = activeCommunityServer.role === 'owner';
    document.getElementById('server-member-form')?.classList.toggle('hidden', !owner);
    document.getElementById('create-channel-btn')?.classList.toggle('hidden', !owner);
    renderServerChannels();
    renderServerMembers();
    const firstChannel = activeCommunityServer.channels?.[0];
    if (firstChannel) await openServerChannel(firstChannel.id);
}

function renderServerChannels() {
    const list = document.getElementById('server-channel-list');
    if (!list || !activeCommunityServer) return;
    const channels = activeCommunityServer.channels || [];
    list.innerHTML = channels.map((channel) => `
        <button class="server-channel-row ${Number(activeServerChannelId) === Number(channel.id) ? 'is-active' : ''}" type="button" data-channel-id="${channel.id}">
            <span>#</span> ${escapeServerText(channel.name)}
        </button>
    `).join('') || '<p class="server-empty">Henüz kanal yok.</p>';
}

function renderServerMembers() {
    const list = document.getElementById('server-member-list');
    if (!list || !activeCommunityServer) return;
    list.innerHTML = (activeCommunityServer.members || []).map((member) => `
        <div class="server-member-row">
            <img src="${escapeServerText(serverMediaUrl(member.user.avatarUrl))}" alt="">
            <div>
                <strong>${escapeServerText(member.user.displayName)}</strong>
                <span>${escapeServerText(member.role === 'owner' ? 'Sahip' : member.user.status || 'üye')}</span>
            </div>
        </div>
    `).join('');
}

async function openServerChannel(channelId) {
    if (!activeCommunityServer) return;
    activeServerChannelId = channelId;
    seenServerMessageIds.clear();
    const channel = activeCommunityServer.channels.find((item) => Number(item.id) === Number(channelId));
    document.getElementById('server-stage-title').textContent = channel?.name || 'kanal';
    document.getElementById('server-stage-empty')?.classList.add('hidden');
    document.getElementById('server-stage-chat')?.classList.remove('hidden');
    document.getElementById('server-messages').innerHTML = '';
    renderServerChannels();
    window.socketManager?.socket?.emit('server:join', { channelId });
    const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${channelId}/messages`);
    (data.data || []).forEach(appendServerMessage);
}

function appendServerMessage(message) {
    if (!message || Number(message.channelId) !== Number(activeServerChannelId)) return;
    if (seenServerMessageIds.has(message.id)) return;
    seenServerMessageIds.add(message.id);
    const box = document.getElementById('server-messages');
    if (!box) return;
    const time = message.createdAt ? new Date(message.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
    const row = document.createElement('article');
    row.className = 'server-message';
    row.innerHTML = `
        <img src="${escapeServerText(serverMediaUrl(message.user?.avatarUrl))}" alt="">
        <div>
            <header><strong>${escapeServerText(message.user?.displayName || 'Kullanıcı')}</strong><time>${escapeServerText(time)}</time></header>
            <p>${escapeServerText(message.content)}</p>
        </div>
    `;
    box.appendChild(row);
    box.scrollTop = box.scrollHeight;
}

async function sendServerMessage(content) {
    if (!activeCommunityServer || !activeServerChannelId) return;
    const socket = window.socketManager?.socket;
    if (socket?.connected) {
        socket.emit('server:message', { channelId: activeServerChannelId, content }, (ack) => {
            if (ack?.success) appendServerMessage(ack.data);
            else if (ack?.message) window.alert(ack.message);
        });
        return;
    }
    const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels/${activeServerChannelId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content })
    });
    appendServerMessage(data.data);
}

document.getElementById('rail-servers')?.addEventListener('click', () => switchTab('servers'));
document.getElementById('create-server-btn')?.addEventListener('click', () => {
    document.getElementById('create-server-form')?.classList.toggle('hidden');
    document.getElementById('create-server-name')?.focus();
});
document.getElementById('create-server-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('create-server-name');
    try {
        const data = await serverAuthFetch('/servers', {
            method: 'POST',
            body: JSON.stringify({ name: input.value })
        });
        input.value = '';
        event.currentTarget.classList.add('hidden');
        await loadCommunityServers();
        await openCommunityServer(data.data.id);
    } catch (error) {
        window.alert(error.message);
    }
});
document.getElementById('server-list')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-server-id]');
    if (!button) return;
    try {
        await openCommunityServer(button.dataset.serverId);
    } catch (error) {
        window.alert(error.message);
    }
});
document.getElementById('server-back-btn')?.addEventListener('click', showServerHome);
document.getElementById('create-channel-btn')?.addEventListener('click', () => {
    document.getElementById('create-channel-form')?.classList.toggle('hidden');
    document.getElementById('create-channel-name')?.focus();
});
document.getElementById('create-channel-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!activeCommunityServer) return;
    const input = document.getElementById('create-channel-name');
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/channels`, {
            method: 'POST',
            body: JSON.stringify({ name: input.value })
        });
        input.value = '';
        event.currentTarget.classList.add('hidden');
        activeCommunityServer.channels.push(data.data);
        renderServerChannels();
        await openServerChannel(data.data.id);
    } catch (error) {
        window.alert(error.message);
    }
});
document.getElementById('server-channel-list')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-channel-id]');
    if (!button) return;
    try {
        await openServerChannel(button.dataset.channelId);
    } catch (error) {
        window.alert(error.message);
    }
});
document.getElementById('server-composer')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const input = document.getElementById('server-message-input');
    const content = input.value.trim();
    if (!content) return;
    input.value = '';
    try {
        await sendServerMessage(content);
    } catch (error) {
        input.value = content;
        window.alert(error.message);
    }
});
document.getElementById('server-member-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!activeCommunityServer) return;
    const input = document.getElementById('server-member-username');
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/members`, {
            method: 'POST',
            body: JSON.stringify({ username: input.value.trim() })
        });
        input.value = '';
        activeCommunityServer.members.push(data.data);
        renderServerMembers();
    } catch (error) {
        window.alert(error.message);
    }
});

window.loadCommunityServers = loadCommunityServers;
bindServerSocket();
