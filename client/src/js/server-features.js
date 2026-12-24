// Community servers: unread state, notifications, mentions, reactions, role
// pickers, link previews, channel permissions, server profile and moderation.
// Loaded after servers.js and uses its state and helpers.

const REACT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 14.5a5 5 0 0 0 8 0M9 9.5h.01M15 9.5h.01"/></svg>';
const LOCK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];

function ownServerMember() {
    return findServerMember(window.currentUser?.id);
}

function serverJson(method, path, body) {
    return serverAuthFetch(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

// ---- Unread -----------------------------------------------------------------

function channelMuted(channel) {
    const settings = activeCommunityServer?.notifications;
    return !!settings && (settings.muted || settings.channels?.[channel.id] === 'none');
}

function unreadBadgeHtml(count) {
    return count > 0 ? `<span class="srv-mention-badge" aria-label="${count} bahsetme">${count > 99 ? '99+' : count}</span>` : '';
}

function syncActiveServerTotals() {
    const summary = communityServers.find((server) => Number(server.id) === Number(activeCommunityServer?.id));
    if (!summary) return;
    const channels = activeCommunityServer.channels || [];
    summary.notifications = activeCommunityServer.notifications;
    summary.unread = channels.filter((channel) => activeCommunityServer.notifications?.channels?.[channel.id] !== 'none').reduce((sum, channel) => sum + (channel.unread || 0), 0);
    summary.mentions = channels.reduce((sum, channel) => sum + (channel.mentions || 0), 0);
}

function refreshUnreadUi() {
    window.updateUnreadBadge?.();
    syncActiveServerTotals();
    window.renderServerDock?.();
    renderServerChannels();
}

function isViewingServerChannel(channelId) {
    return serverTabActive && !activeVoiceChannelId && document.hasFocus() && Number(activeServerChannelId) === Number(channelId);
}

async function markServerChannelRead(channelId) {
    const server = activeCommunityServer;
    const channel = findServerChannel(channelId);
    if (!server || !channel || channel.type === 'voice') return;
    channel.unread = 0;
    channel.mentions = 0;
    refreshUnreadUi();
    try {
        await serverJson('POST', `/servers/${server.id}/channels/${channel.id}/read`);
    } catch (error) {
        console.warn('Kanal okundu işaretlenemedi:', error.message);
    }
}

let markReadTimer = null;
function scheduleMarkRead() {
    clearTimeout(markReadTimer);
    markReadTimer = setTimeout(() => {
        if (isViewingServerChannel(activeServerChannelId)) markServerChannelRead(activeServerChannelId);
    }, 400);
}

window.addEventListener('focus', () => {
    if (findServerChannel(activeServerChannelId)?.unread) scheduleMarkRead();
});

// ---- Notifications ------------------------------------------------------------

async function openServerLocation({ serverId, channelId }) {
    try {
        if (typeof switchTab === 'function') switchTab('servers');
        if (Number(activeCommunityServer?.id) !== Number(serverId)) await openCommunityServer(serverId);
        if (Number(activeServerChannelId) !== Number(channelId)) await openServerChannel(channelId);
    } catch (error) {
        showServerToast(error.message);
    }
}

const ACTIVITY_LABELS = { image: '📷 Fotoğraf', video: '🎥 Video', audio: '🎵 Sesli mesaj', file: '📎 Dosya', sticker: '🎭 Çıkartma', gif: '🎬 GIF', role_picker: 'Rol seçme mesajı' };

function notifyServerActivity(data) {
    if (!data.notify || window.currentUser?.status === 'busy' || typeof getNotificationPrefs !== 'function') return;
    const prefs = getNotificationPrefs();
    if (prefs.globalMute || isDndActive(prefs) || (data.mentioned && !prefs.notifyMentions)) return;
    const title = `${data.authorName} (#${data.channelName}, ${data.serverName})`;
    const body = prefs.messagePreview ? (window.MessageFormat.toPlain(data.preview) || ACTIVITY_LABELS[data.messageType] || 'Yeni mesaj') : 'Yeni mesaj';
    if (prefs.inAppNotifications) {
        showInAppNotification(title, body, data.authorAvatar, null);
        document.querySelector('.in-app-notification')?.addEventListener('click', () => openServerLocation(data));
    }
    if (prefs.desktopNotifications) {
        window.electronAPI?.notify?.({ title, body, silent: true, data: { serverId: data.serverId, channelId: data.channelId } });
    }
    if (prefs.sounds) playNotificationSound(prefs.notificationSoundType);
}

window.electronAPI?.on?.('notification-clicked', (data) => {
    if (data?.serverId && data?.channelId) openServerLocation(data);
});

function handleServerActivity(data) {
    if (!data?.serverId) return;
    if (isViewingServerChannel(data.channelId)) {
        scheduleMarkRead();
        return;
    }
    if (Number(activeCommunityServer?.id) === Number(data.serverId)) {
        const channel = findServerChannel(data.channelId);
        if (channel) {
            channel.unread = (channel.unread || 0) + 1;
            if (data.mentioned) channel.mentions = (channel.mentions || 0) + 1;
        }
    } else {
        const summary = communityServers.find((server) => Number(server.id) === Number(data.serverId));
        if (summary) {
            if (summary.notifications?.channels?.[data.channelId] !== 'none') summary.unread = (summary.unread || 0) + 1;
            if (data.mentioned) summary.mentions = (summary.mentions || 0) + 1;
        }
    }
    refreshUnreadUi();
    notifyServerActivity(data);
}

// ---- Keeping the open server current -------------------------------------------

let serverRefreshTimer = null;
function scheduleServerRefresh() {
    clearTimeout(serverRefreshTimer);
    serverRefreshTimer = setTimeout(refreshActiveServer, 250);
}

// Reloads channels, roles and permissions without leaving the open channel.
async function refreshActiveServer() {
    const serverId = activeCommunityServer?.id;
    if (!serverId) return;
    let data;
    try {
        data = (await serverAuthFetch(`/servers/${serverId}`)).data;
    } catch (error) {
        console.warn('Sunucu yenilenemedi:', error.message);
        return;
    }
    if (Number(activeCommunityServer?.id) !== Number(serverId)) return;
    activeCommunityServer = data;
    renderServerTitle();
    applyServerPermissions();
    refreshUnreadUi();
    renderServerMembers();
    renderServerInfo();
    const open = findServerChannel(activeServerChannelId);
    if (activeServerChannelId && !open) {
        const next = (data.channels || []).find((channel) => channel.type !== 'voice');
        activeServerChannelId = null;
        activeVoiceChannelId = null;
        if (next) {
            await openServerChannel(next.id).catch((error) => showServerToast(error.message));
        } else {
            document.getElementById('server-stage-chat')?.classList.add('hidden');
            document.getElementById('server-voice-stage')?.classList.add('hidden');
            document.getElementById('server-stage-empty')?.classList.remove('hidden');
            updateServerSidePanels();
            renderServerChannels();
        }
        return;
    }
    if (open && open.type !== 'voice') {
        rerenderServerMessages();
        updateServerComposer();
    }
    renderVoiceStage();
}

function bindServerFeatureEvents() {
    const socket = window.socketManager?.socket;
    if (!socket) {
        setTimeout(bindServerFeatureEvents, 1000);
        return;
    }
    if (socket.__aethroFeaturesBound) return;
    socket.__aethroFeaturesBound = true;
    const isActive = (data) => Number(data?.serverId) === Number(activeCommunityServer?.id);
    socket.on('server:activity', handleServerActivity);
    socket.on('server:read', (data) => {
        if (!isActive(data)) {
            loadCommunityServers();
            return;
        }
        const channel = findServerChannel(data.channelId);
        if (!channel || !(channel.unread || channel.mentions)) return;
        channel.unread = 0;
        channel.mentions = 0;
        refreshUnreadUi();
    });
    socket.on('server:notifications', (data) => {
        const summary = communityServers.find((server) => Number(server.id) === Number(data?.serverId));
        if (summary) summary.notifications = data.notifications;
        if (isActive(data)) activeCommunityServer.notifications = data.notifications;
        refreshUnreadUi();
    });
    socket.on('server:updated', (data) => { if (isActive(data)) scheduleServerRefresh(); });
    socket.on('server:member-roles', (data) => {
        if (!isActive(data)) return;
        if (Number(data.userId) === Number(window.currentUser?.id)) scheduleServerRefresh();
        else rerenderServerMessages();
    });
    socket.on('server:member-updated', (data) => { if (isActive(data)) applyMemberUpdate(data.member); });
    socket.on('server:message-reactions', applyServerReactions);
    socket.on('voice:removed', (data) => {
        if (String(voiceManager()?.currentChannel || '') === String(data?.channelId)) leaveServerVoice();
        showServerToast(data?.message || 'Ses kanalından çıkarıldın');
    });
    socket.on('voice:moved', (data) => {
        if (joinedVoiceChannelId() !== Number(data?.fromChannelId)) return;
        const wasWatching = Number(activeVoiceChannelId) === Number(data.fromChannelId);
        const server = communityServers.find((item) => Number(item.id) === Number(data.serverId));
        joinServerVoice(data.channelId, {
            channelId: Number(data.channelId),
            channel: data.channelName,
            serverId: Number(data.serverId),
            server: server?.name || ''
        }).then(() => {
            if (wasWatching && Number(activeCommunityServer?.id) === Number(data.serverId)) openServerChannel(data.channelId);
        });
        showServerToast(`Bir yetkili seni ${data.channelName} kanalına taşıdı`);
    });
    socket.on('server:typing', (data) => {
        if (Number(data?.channelId) === Number(activeServerChannelId)) serverTyping.add(data.userId);
    });
    socket.on('server:message', (message) => {
        if (Number(message?.channelId) === Number(activeServerChannelId)) serverTyping.remove(message.user?.id);
    });
    // A reconnect gets a new server-side socket, which is in no channel room yet.
    socket.on('connect', () => {
        if (activeServerChannelId && !activeVoiceChannelId) socket.emit('server:join', { channelId: activeServerChannelId });
        loadCommunityServers();
        scheduleServerRefresh();
    });
    loadCommunityServers();
}
bindServerFeatureEvents();

// ---- "… yazıyor" ------------------------------------------------------------------

const TYPING_REPEAT_MS = 3000;
const TYPING_SHOWN_MS = 6500; // longer than the repeat, so the line does not flicker

const serverTyping = {
    people: new Map(), // userId -> timer
    sentAt: 0,

    add(userId) {
        const id = Number(userId);
        if (!id || id === Number(window.currentUser?.id)) return;
        clearTimeout(this.people.get(id));
        this.people.set(id, setTimeout(() => this.remove(id), TYPING_SHOWN_MS));
        this.render();
    },

    remove(userId) {
        const id = Number(userId);
        if (!this.people.has(id)) return;
        clearTimeout(this.people.get(id));
        this.people.delete(id);
        this.render();
    },

    clear() {
        this.people.forEach((timer) => clearTimeout(timer));
        this.people.clear();
        this.sentAt = 0;
        this.render();
    },

    render() {
        const line = document.getElementById('server-typing');
        if (!line) return;
        const names = [...this.people.keys()].map((id) => findServerMember(id)?.user?.displayName || 'Biri');
        line.classList.toggle('hidden', !names.length);
        line.querySelector('.typing-name').textContent = names.length > 3 ? 'Birkaç kişi yazıyor'
            : names.length ? `${names.join(', ').replace(/, ([^,]*)$/, ' ve $1')} yazıyor` : '';
    },

    async tell(input) {
        if (!input.value.trim() || !activeServerChannelId || Date.now() - this.sentAt < TYPING_REPEAT_MS) return;
        this.sentAt = Date.now();
        const channelId = activeServerChannelId;
        const socket = window.socketManager;
        if (await socket?.mayShowTyping()) socket.socket?.emit('server:typing', { channelId });
    }
};
document.getElementById('server-message-input')?.addEventListener('input', (event) => serverTyping.tell(event.target));

// ---- Voice moderation ----------------------------------------------------------------

/** action: mute, unmute, move (with a channel) or disconnect. */
async function moderateServerVoice(userId, action, channelId = null) {
    try {
        await serverJson('PUT', `/servers/${activeCommunityServer.id}/members/${userId}/voice`, { action, channelId });
        const done = { mute: 'Üye herkes için susturuldu', unmute: 'Susturma kaldırıldı', move: 'Üye taşındı', disconnect: 'Üye sesten çıkarıldı' };
        window.showToast?.(done[action], 'success');
    } catch (error) {
        showServerToast(error.message);
    }
}

/** What the open server lets us do with somebody who is in one of its voice channels. */
function serverVoiceModeration(userId) {
    const member = findServerMember(userId);
    if (!member || member.role === 'owner' || Number(userId) === Number(window.currentUser?.id)) return null;
    const channel = (activeCommunityServer.channels || []).find((item) => (serverVoicePresence.get(Number(item.id)) || [])
        .some((person) => Number(person.id) === Number(userId)));
    if (!channel) return null;
    const mute = can('muteMembers');
    const move = can('moveMembers');
    if (!mute && !move) return null;
    return {
        mute,
        muted: !!member.voiceMuted,
        disconnect: move,
        channels: move ? activeCommunityServer.channels.filter((item) => item.type === 'voice' && item.id !== channel.id && item.canConnect !== false) : [],
        run: (action, channelId) => moderateServerVoice(userId, action, channelId)
    };
}
window.serverVoiceModeration = serverVoiceModeration;

function applyMemberUpdate(member) {
    if (!member?.user) return;
    const existing = findServerMember(member.user.id);
    if (existing) Object.assign(existing, member);
    renderServerMembers();
    renderSettingsMembers();
    rerenderServerMessages();
    if (Number(member.user.id) === Number(window.currentUser?.id)) updateServerComposer();
}

// ---- Composer: read-only channels, timeouts and slow mode ------------------------

let composerTimer = null;
const slowmodeUntil = new Map(); // channelId -> timestamp

function formatDuration(seconds) {
    if (seconds < 60) return `${seconds} sn`;
    if (seconds < 3600) return `${Math.ceil(seconds / 60)} dk`;
    if (seconds < 86400) return `${Math.ceil(seconds / 3600)} sa`;
    return `${Math.ceil(seconds / 86400)} gün`;
}

function updateServerComposer() {
    clearTimeout(composerTimer);
    const channel = findServerChannel(activeServerChannelId);
    const form = document.getElementById('server-composer');
    const input = document.getElementById('server-message-input');
    const note = document.getElementById('server-composer-note');
    if (!channel || channel.type === 'voice' || !form || !input || !note) return;
    const timeout = new Date(ownServerMember()?.timeoutUntil || 0).getTime() - Date.now();
    const exempt = can('manageMessages') || can('manageChannels');
    const wait = exempt ? 0 : Math.ceil(((slowmodeUntil.get(Number(channel.id)) || 0) - Date.now()) / 1000);
    const locked = channel.canSend === false || timeout > 0;
    form.classList.toggle('is-locked', locked);
    form.querySelectorAll('button, textarea').forEach((element) => { element.disabled = locked; });
    input.placeholder = timeout > 0
        ? `Zaman aşımındasın, ${formatDuration(Math.ceil(timeout / 1000))} sonra yazabilirsin`
        : (channel.canSend === false ? (activeCommunityServer.frozenText || 'Bu kanala yazma yetkin yok') : `#${channel.name} kanalına mesaj gönder`);
    const slow = !locked && channel.slowmodeSeconds > 0;
    note.classList.toggle('hidden', !slow);
    note.textContent = wait > 0
        ? `Yavaş mod: ${formatDuration(wait)} sonra yazabilirsin`
        : `Yavaş mod açık: ${formatDuration(channel.slowmodeSeconds || 0)} arayla${exempt ? ' (seni etkilemez)' : ''}`;
    note.classList.toggle('is-waiting', wait > 0);
    if (timeout > 0 || wait > 0) composerTimer = setTimeout(updateServerComposer, wait > 0 || timeout < 60000 ? 1000 : 30000);
}

function noteServerSend(channelId, retryAfter) {
    const channel = findServerChannel(channelId);
    const seconds = retryAfter || channel?.slowmodeSeconds || 0;
    if (!seconds) return;
    slowmodeUntil.set(Number(channelId), Date.now() + seconds * 1000);
    updateServerComposer();
}

// ---- Mentions ---------------------------------------------------------------------

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Highlights @username, @role and @everyone inside already escaped text.
function highlightMentions(html, mentions) {
    if (!mentions || !html.includes('@')) return html;
    const targets = [];
    (mentions.users || []).forEach((id) => {
        const user = findServerMember(id)?.user;
        if (user?.username) targets.push({ text: user.username, html: `<span class="srv-mention user-profile-trigger" data-user-id="${Number(id)}">@${escapeServerText(user.displayName)}</span>` });
    });
    (mentions.roles || []).forEach((id) => {
        const role = serverRoleById(id);
        if (role) targets.push({ text: role.name, html: `<span class="srv-mention" style="--mention:${escapeServerText(role.color || '#99aab5')}">@${escapeServerText(role.name)}</span>` });
    });
    if (mentions.everyone) targets.push({ text: 'everyone', html: '<span class="srv-mention">@everyone</span>' });
    if (!targets.length) return html;
    targets.sort((a, b) => b.text.length - a.text.length);
    const byName = new Map(targets.map((target) => [escapeServerText(target.text).toLocaleLowerCase('tr'), target.html]));
    const pattern = new RegExp(`@(${[...byName.keys()].map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
    return html.replace(pattern, (match, name) => byName.get(name.toLocaleLowerCase('tr')) || match);
}

function mentionsMe(message) {
    const mentions = message?.mentions;
    const me = ownServerMember();
    if (!mentions || !me || isOwnServerMessage(message)) return false;
    return !!mentions.everyone
        || (mentions.users || []).includes(Number(me.user.id))
        || (mentions.roles || []).some((id) => (me.roleIds || []).includes(id));
}

const mentionBox = { items: [], index: 0, start: -1 };

function closeMentionBox() {
    mentionBox.items = [];
    document.getElementById('server-mention-box')?.classList.add('hidden');
}

function updateMentionBox() {
    const input = document.getElementById('server-message-input');
    const box = document.getElementById('server-mention-box');
    if (!input || !box || !activeCommunityServer) return;
    const before = input.value.slice(0, input.selectionStart);
    const match = before.match(/(?:^|\s)@([\p{L}\p{N}_.-]*)$/u);
    if (!match) {
        closeMentionBox();
        return;
    }
    const query = match[1].toLocaleLowerCase('tr');
    const hit = (...names) => names.some((name) => String(name || '').toLocaleLowerCase('tr').includes(query));
    const items = [
        ...(activeCommunityServer.members || []).filter((member) => hit(member.user.username, member.user.displayName)).slice(0, 8)
            .map((member) => ({ value: member.user.username, label: member.user.displayName, hint: `@${member.user.username}`, avatar: member.user.avatarUrl || '' })),
        ...(activeCommunityServer.roles || []).filter((role) => hit(role.name)).slice(0, 5)
            .map((role) => ({ value: role.name, label: `@${role.name}`, hint: 'Rol', color: role.color || '#99aab5' })),
        ...(can('mentionEveryone') && hit('everyone') ? [{ value: 'everyone', label: '@everyone', hint: 'Kanalı gören herkes', color: '#99aab5' }] : [])
    ];
    if (!items.length) {
        closeMentionBox();
        return;
    }
    mentionBox.items = items;
    mentionBox.index = 0;
    mentionBox.start = before.length - match[1].length;
    renderMentionBox();
    box.classList.remove('hidden');
}

function renderMentionBox() {
    const box = document.getElementById('server-mention-box');
    box.innerHTML = mentionBox.items.map((item, index) => `
        <button type="button" class="srv-mention-item${index === mentionBox.index ? ' is-active' : ''}" data-mention-index="${index}">
            ${item.color ? `<i class="srv-role-dot" style="background:${escapeServerText(item.color)}"></i>` : `<img src="${escapeServerText(serverMediaUrl(item.avatar))}" alt="">`}
            <strong>${escapeServerText(item.label)}</strong><small>${escapeServerText(item.hint)}</small>
        </button>`).join('');
    box.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
}

function pickMention(index) {
    const item = mentionBox.items[index];
    const input = document.getElementById('server-message-input');
    if (!item || !input) return;
    const end = input.selectionStart;
    input.setRangeText(`${item.value} `, mentionBox.start, end, 'end');
    closeMentionBox();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
}

document.getElementById('server-message-input')?.addEventListener('input', updateMentionBox);
document.getElementById('server-message-input')?.addEventListener('blur', () => setTimeout(closeMentionBox, 150));
document.getElementById('server-mention-box')?.addEventListener('mousedown', (event) => {
    const item = event.target.closest('[data-mention-index]');
    if (!item) return;
    event.preventDefault();
    pickMention(Number(item.dataset.mentionIndex));
});
// On the form in the capture phase: it has to run before Enter sends the message.
document.getElementById('server-composer')?.addEventListener('keydown', (event) => {
    if (!mentionBox.items.length || event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        mentionBox.index = (mentionBox.index + step + mentionBox.items.length) % mentionBox.items.length;
        renderMentionBox();
    } else if (event.key === 'Enter' || event.key === 'Tab') {
        pickMention(mentionBox.index);
    } else if (event.key === 'Escape') {
        closeMentionBox();
    } else {
        return;
    }
    event.preventDefault();
    event.stopPropagation();
}, true);

// ---- Reactions ----------------------------------------------------------------------

function reactionEmojiHtml(emoji) {
    const name = String(emoji).match(/^:([a-z0-9_]+):$/)?.[1];
    const custom = name && (activeCommunityServer?.emojis || []).find((item) => item.name === name);
    return custom ? `<img src="${escapeServerText(serverMediaUrl(custom.imageUrl))}" alt="${escapeServerText(emoji)}">` : escapeServerText(emoji);
}

function serverReactionsHtml(message) {
    const reactions = message.reactions || [];
    if (!reactions.length) return '<div class="srv-reactions" hidden></div>';
    const me = Number(window.currentUser?.id);
    return `<div class="srv-reactions">${reactions.map((reaction) => {
        const names = reaction.userIds.slice(0, 10).map((id) => findServerMember(id)?.user.displayName || 'Eski üye');
        const more = reaction.count - names.length;
        return `<button type="button" class="srv-reaction${reaction.userIds.includes(me) ? ' is-mine' : ''}" data-react="${escapeServerText(reaction.emoji)}" title="${escapeServerText(names.join(', ') + (more > 0 ? ` ve ${more} kişi daha` : ''))}">
            <span>${reactionEmojiHtml(reaction.emoji)}</span><b>${reaction.count}</b>
        </button>`;
    }).join('')}<button type="button" class="srv-reaction srv-reaction-add" data-msg-action="react" title="Tepki ekle" aria-label="Tepki ekle">${REACT_ICON}</button></div>`;
}

function applyServerReactions(data) {
    const message = serverMessagesById.get(Number(data?.messageId));
    if (!message) return;
    message.reactions = data.reactions || [];
    const box = document.getElementById('server-messages');
    const current = box?.querySelector(`.server-message[data-message-id="${Number(data.messageId)}"] .srv-reactions`);
    if (!current) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    current.outerHTML = serverReactionsHtml(message);
    if (nearBottom) box.scrollTop = box.scrollHeight;
}

async function toggleServerReaction(message, emoji) {
    try {
        const data = await serverJson('POST', `/servers/${activeCommunityServer.id}/channels/${message.channelId}/messages/${message.id}/reactions`, { emoji });
        applyServerReactions(data.data);
    } catch (error) {
        showServerToast(error.message);
    }
}

let reactionTargetId = null;
let reactionPicker = null;

function closeReactionPicker() {
    document.getElementById('server-reaction-picker')?.classList.add('hidden');
    reactionTargetId = null;
}

function chooseReaction(emoji) {
    const message = serverMessagesById.get(Number(reactionTargetId));
    closeReactionPicker();
    if (message && emoji) toggleServerReaction(message, emoji);
}

function openReactionPicker(anchor, message) {
    let box = document.getElementById('server-reaction-picker');
    if (!box) {
        box = document.createElement('div');
        box.id = 'server-reaction-picker';
        box.className = 'srv-reaction-picker hidden';
        box.innerHTML = `<div class="srv-reaction-quick">${QUICK_REACTIONS.map((emoji) => `<button type="button" data-quick-react="${emoji}">${emoji}</button>`).join('')}</div><div id="server-reaction-emojis"></div>`;
        document.body.appendChild(box);
        box.addEventListener('click', (event) => {
            event.stopPropagation();
            const quick = event.target.closest('[data-quick-react]');
            if (quick) chooseReaction(quick.dataset.quickReact);
        });
        if (window.EmojiPicker) {
            reactionPicker = new window.EmojiPicker('server-reaction-emojis', (emoji) => {
                chooseReaction(typeof emoji === 'string' ? emoji : (emoji?.unicode || `:${emoji?.shortcode || ''}:`));
            }, { customEmojis: serverCustomEmojis() });
        }
    }
    reactionPicker?.setCustomEmojis?.(serverCustomEmojis());
    reactionTargetId = message.id;
    box.classList.remove('hidden');
    const rect = anchor.getBoundingClientRect();
    const size = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(rect.right - size.width, window.innerWidth - size.width - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - size.height - 8))}px`;
}

document.addEventListener('click', closeReactionPicker);
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeReactionPicker(); });
document.getElementById('server-messages')?.addEventListener('scroll', closeReactionPicker);

// ---- Link previews ------------------------------------------------------------------

const linkPreviewCache = new Map();

function linkPreviewSlotHtml(message) {
    if ((message.messageType || 'text') !== 'text') return '';
    const url = window.MessageFormat.previewUrl(message.content);
    return url ? `<div class="srv-link-slot" data-preview-url="${escapeServerText(url)}"></div>` : '';
}

function loadLinkPreview(url) {
    if (!linkPreviewCache.has(url)) {
        const request = serverAuthFetch(`/servers/link-preview?url=${encodeURIComponent(url)}`).then((data) => data.data || null);
        request.catch(() => linkPreviewCache.delete(url));
        linkPreviewCache.set(url, request);
        if (linkPreviewCache.size > 200) linkPreviewCache.delete(linkPreviewCache.keys().next().value);
    }
    return linkPreviewCache.get(url).catch(() => null);
}

// An invite shows the server and a button to join it.
async function fillInviteCard(slot, code) {
    let server = null;
    try {
        server = (await serverAuthFetch(`/servers/invites/${code}`)).data;
    } catch (_error) { /* expired or deleted */ }
    if (!slot.isConnected) return;
    const box = slot.closest('#server-messages, #chat-messages');
    const nearBottom = box && box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    slot.innerHTML = server ? `
        <div class="srv-invite-card">
            <span class="srv-big-icon">${serverIconHtml(server)}</span>
            <span class="srv-invite-card-text"><strong>${escapeServerText(server.name)}${verifiedServerHtml(server)}</strong><small>Sunucu daveti · ${Number(server.memberCount)} üye</small></span>
            <button type="button" class="btn btn-sm btn-primary" data-join-invite="${escapeServerText(code)}"${server.isMember ? ' data-is-member' : ''}>${server.isMember ? 'Sunucuyu aç' : 'Katıl'}</button>
        </div>` : '<div class="srv-invite-card"><span class="srv-invite-card-text"><strong>Davet geçerli değil</strong><small>Süresi dolmuş veya sunucu silinmiş olabilir.</small></span></div>';
    if (nearBottom) box.scrollTop = box.scrollHeight;
}

document.addEventListener('click', async (event) => {
    const button = event.target.closest?.('[data-join-invite]');
    if (!button) return;
    button.disabled = true;
    try {
        await joinServerByCode(button.dataset.joinInvite, 'isMember' in button.dataset);
        button.dataset.isMember = '';
        button.textContent = 'Sunucuyu aç';
    } catch (error) {
        showServerToast(error.message);
    } finally {
        button.disabled = false;
    }
});

async function fillLinkPreview(slot) {
    const invite = slot.dataset.previewUrl.startsWith(INVITE_BASE) && inviteCodeFrom(slot.dataset.previewUrl);
    if (invite) {
        await fillInviteCard(slot, invite);
        return;
    }
    const preview = await loadLinkPreview(slot.dataset.previewUrl);
    if (!preview || !slot.isConnected) return;
    const box = slot.closest('#server-messages, #chat-messages');
    const nearBottom = box && box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    const url = escapeServerText(slot.dataset.previewUrl);
    const image = /^data:image\/(png|jpeg|gif|webp);base64,/.test(preview.image || '') ? preview.image : '';
    slot.innerHTML = `
        <a class="srv-link-card external-link" href="${url}" data-url="${url}" target="_blank" rel="noopener noreferrer">
            <span class="srv-link-text">
                <small>${escapeServerText(preview.siteName)}</small>
                <strong>${escapeServerText(preview.title)}</strong>
                ${preview.description ? `<span>${escapeServerText(preview.description)}</span>` : ''}
            </span>
            ${image ? `<img src="${image}" alt="">` : ''}
        </a>`;
    if (nearBottom) box.scrollTop = box.scrollHeight;
}

// Only links that scroll into view are looked up.
const linkPreviewObserver = new IntersectionObserver((entries) => {
    entries.filter((entry) => entry.isIntersecting).forEach((entry) => {
        linkPreviewObserver.unobserve(entry.target);
        fillLinkPreview(entry.target);
    });
}, { rootMargin: '200px' });

function observeLinkPreviews(row) {
    row.querySelectorAll('[data-preview-url]').forEach((slot) => linkPreviewObserver.observe(slot));
}

// Direct and group messages are added in many places; all of them end up in this list.
const directMessages = document.getElementById('chat-messages');
if (directMessages) {
    new MutationObserver((changes) => changes.forEach((change) => change.addedNodes.forEach((node) => {
        if (node.nodeType !== 1) return;
        if (node.matches('[data-preview-url]')) linkPreviewObserver.observe(node);
        else observeLinkPreviews(node);
    }))).observe(directMessages, { childList: true, subtree: true });
}

// ---- Role picker messages --------------------------------------------------------------

function serverRolePickerHtml(message) {
    if (message.messageType !== 'role_picker') return '';
    const mine = ownServerMember()?.roleIds || [];
    const options = (message.roleOptions || []).map((option) => ({ ...option, role: serverRoleById(option.roleId) })).filter((option) => option.role);
    return `<div class="srv-role-picker">${options.map(({ role, emoji, label }) => `
        <button type="button" class="srv-role-option${mine.includes(role.id) ? ' is-mine' : ''}" data-pick-role="${role.id}" style="--role:${escapeServerText(role.color || '#99aab5')}" aria-pressed="${mine.includes(role.id)}">
            ${emoji ? `<span>${escapeServerText(emoji)}</span>` : '<i class="srv-role-dot"></i>'}${escapeServerText(label || role.name)}<b aria-hidden="true">✓</b>
        </button>`).join('') || '<em>Bu mesajdaki roller silinmiş.</em>'}</div>`;
}

async function pickServerRole(message, button) {
    button.disabled = true;
    try {
        const data = await serverJson('POST', `/servers/${activeCommunityServer.id}/channels/${message.channelId}/messages/${message.id}/role`, { roleId: Number(button.dataset.pickRole) });
        const me = ownServerMember();
        if (me) me.roleIds = data.data.roleIds;
        renderServerMembers();
        rerenderServerMessages();
        window.showToast?.(data.data.added ? `${data.data.roleName} rolünü aldın` : `${data.data.roleName} rolünü bıraktın`, 'success');
    } catch (error) {
        button.disabled = false;
        showServerToast(error.message);
    }
}

document.getElementById('server-messages')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-react], [data-pick-role]');
    const message = button && serverMessagesById.get(Number(button.closest('.server-message')?.dataset.messageId));
    if (!message) return;
    if (button.dataset.react) toggleServerReaction(message, button.dataset.react);
    else pickServerRole(message, button);
});

function selfAssignableRoles() {
    return (activeCommunityServer?.roles || []).filter((role) => Object.entries(role.permissions || {}).every(([key, value]) => !value || key === 'createInvite'));
}

function openRolePickerModal() {
    const roles = selfAssignableRoles();
    document.getElementById('role-picker-title').value = '';
    document.getElementById('role-picker-options').innerHTML = roles.map((role) => `
        <div class="srv-picker-row" data-role-id="${role.id}">
            <label><input type="checkbox"><i class="srv-role-dot" style="background:${escapeServerText(role.color || '#99aab5')}"></i><span>${escapeServerText(role.name)}</span></label>
            <input class="sheet-input" data-picker-emoji maxlength="16" placeholder="🎮" aria-label="Emoji">
            <input class="sheet-input" data-picker-label maxlength="60" placeholder="Düğme yazısı (isteğe bağlı)" aria-label="Düğme yazısı">
        </div>`).join('') || '<p class="srv-settings-empty">Herkese açılabilecek bir rol yok. Yönetim yetkisi içermeyen bir rol oluştur.</p>';
    openServerModal('role-picker-modal');
}

document.getElementById('role-picker-save')?.addEventListener('click', async () => {
    const options = [...document.querySelectorAll('#role-picker-options [data-role-id]')]
        .filter((row) => row.querySelector('input[type="checkbox"]').checked)
        .map((row) => ({ roleId: Number(row.dataset.roleId), emoji: row.querySelector('[data-picker-emoji]').value.trim(), label: row.querySelector('[data-picker-label]').value.trim() }));
    if (!options.length) {
        showModalError('role-picker-error', 'En az bir rol seç.');
        return;
    }
    try {
        const data = await serverJson('POST', `/servers/${activeCommunityServer.id}/channels/${activeServerChannelId}/role-picker`, { title: document.getElementById('role-picker-title').value, options });
        appendServerMessage(data.data);
        closeServerModal('role-picker-modal');
    } catch (error) {
        showModalError('role-picker-error', error.message);
    }
});

// ---- Channel settings: slow mode, user limit, permissions --------------------------------

const CHANNEL_PERMISSION_LABELS = { viewChannel: 'Kanalı gör', sendMessages: 'Mesaj gönder', connect: 'Bağlan' };
let channelOverwrites = [];

function fillChannelSettings(channel) {
    const voice = channel.type === 'voice';
    document.getElementById('channel-slowmode-field')?.classList.toggle('hidden', voice);
    document.getElementById('channel-limit-field')?.classList.toggle('hidden', !voice);
    const slow = document.getElementById('channel-slowmode');
    const seconds = String(channel.slowmodeSeconds || 0);
    if (slow) {
        slow.querySelector('[data-custom]')?.remove();
        if (![...slow.options].some((option) => option.value === seconds)) {
            slow.insertAdjacentHTML('beforeend', `<option value="${Number(seconds)}" data-custom>${formatDuration(Number(seconds))}</option>`);
        }
        slow.value = seconds;
    }
    const limit = document.getElementById('channel-user-limit');
    if (limit) limit.value = channel.userLimit || 0;
    channelOverwrites = JSON.parse(JSON.stringify(channel.permissionOverwrites || []));
    renderChannelPermissions(channel);
}

function overwriteState(roleId, key) {
    const entry = channelOverwrites.find((item) => String(item.roleId) === String(roleId));
    if (entry?.allow?.includes(key)) return 'allow';
    return entry?.deny?.includes(key) ? 'deny' : 'inherit';
}

function setOverwriteState(roleId, key, state) {
    let entry = channelOverwrites.find((item) => String(item.roleId) === String(roleId));
    if (!entry) {
        entry = { roleId: roleId === 'everyone' ? 'everyone' : Number(roleId), allow: [], deny: [] };
        channelOverwrites.push(entry);
    }
    entry.allow = (entry.allow || []).filter((item) => item !== key);
    entry.deny = (entry.deny || []).filter((item) => item !== key);
    if (state !== 'inherit') entry[state].push(key);
}

function renderChannelPermissions(channel) {
    const box = document.getElementById('channel-permissions');
    if (!box) return;
    const keys = channel.type === 'voice' ? ['viewChannel', 'connect'] : ['viewChannel', 'sendMessages'];
    const rows = [{ id: 'everyone', name: '@everyone', color: '#99aab5' }, ...(activeCommunityServer?.roles || [])];
    const states = [['deny', '✕', 'Engelle'], ['inherit', '/', 'Varsayılan'], ['allow', '✓', 'İzin ver']];
    box.style.setProperty('--perm-columns', keys.length);
    box.innerHTML = `
        <div class="srv-chperm-row srv-chperm-head"><span></span>${keys.map((key) => `<span>${CHANNEL_PERMISSION_LABELS[key]}</span>`).join('')}</div>
        ${rows.map((role) => `
            <div class="srv-chperm-row">
                <span><i class="srv-role-dot" style="background:${escapeServerText(role.color || '#99aab5')}"></i>${escapeServerText(role.name)}</span>
                ${keys.map((key) => `<span class="srv-tristate">${states.map(([state, icon, label]) => `<button type="button" class="is-${state}${overwriteState(role.id, key) === state ? ' is-active' : ''}" data-perm-role="${role.id}" data-perm-key="${key}" data-perm-state="${state}" title="${label}" aria-label="${escapeServerText(role.name)}: ${CHANNEL_PERMISSION_LABELS[key]}, ${label}">${icon}</button>`).join('')}</span>`).join('')}
            </div>`).join('')}`;
}

document.getElementById('channel-permissions')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-perm-state]');
    const channel = findServerChannel(document.getElementById('channel-rename-input')?.dataset.channelId);
    if (!button || !channel) return;
    setOverwriteState(button.dataset.permRole, button.dataset.permKey, button.dataset.permState);
    renderChannelPermissions(channel);
});

function channelSettingsPayload(channel) {
    const normal = (list) => JSON.stringify((list || []).filter((entry) => entry.allow?.length || entry.deny?.length)
        .map((entry) => [String(entry.roleId), [...(entry.allow || [])].sort(), [...(entry.deny || [])].sort()]).sort());
    return {
        ...(channel.type === 'voice'
            ? { userLimit: Number(document.getElementById('channel-user-limit')?.value) || 0 }
            : { slowmodeSeconds: Number(document.getElementById('channel-slowmode')?.value) || 0 }),
        ...(normal(channelOverwrites) !== normal(channel.permissionOverwrites) ? { permissionOverwrites: channelOverwrites } : {})
    };
}

// ---- Notification settings ------------------------------------------------------------------

function openServerNotifications() {
    const server = activeCommunityServer;
    if (!server) return;
    const settings = server.notifications || { level: 'mentions', muted: false, channels: {} };
    document.querySelectorAll('[name="server-notify-level"]').forEach((input) => { input.checked = input.value === settings.level; });
    document.getElementById('server-notify-muted').checked = !!settings.muted;
    document.getElementById('server-notify-channels').innerHTML = (server.channels || []).filter((channel) => channel.type !== 'voice').map((channel) => `
        <label class="srv-notify-row"><span># ${escapeServerText(channel.name)}</span>
            <select class="sheet-input" data-notify-channel="${channel.id}">
                ${[['', 'Sunucu ayarı'], ['all', 'Tüm mesajlar'], ['mentions', 'Yalnızca bahsetmeler'], ['none', 'Hiçbiri']].map(([value, label]) => `<option value="${value}"${(settings.channels?.[channel.id] || '') === value ? ' selected' : ''}>${label}</option>`).join('')}
            </select>
        </label>`).join('');
    openServerModal('server-notify-modal');
}

document.getElementById('server-notify-save')?.addEventListener('click', async () => {
    const server = activeCommunityServer;
    if (!server) return;
    const channels = {};
    document.querySelectorAll('[data-notify-channel]').forEach((select) => { channels[select.dataset.notifyChannel] = select.value || null; });
    try {
        const data = await serverJson('PUT', `/servers/${server.id}/notifications`, {
            level: document.querySelector('[name="server-notify-level"]:checked')?.value || 'mentions',
            muted: document.getElementById('server-notify-muted').checked,
            channels
        });
        if (Number(activeCommunityServer?.id) === Number(server.id)) activeCommunityServer.notifications = data.data;
        refreshUnreadUi();
        closeServerModal('server-notify-modal');
        window.showToast?.('Bildirim ayarları kaydedildi', 'success');
    } catch (error) {
        showModalError('server-notify-error', error.message);
    }
});

// ---- Server profile ----------------------------------------------------------------------------

const serverProfileDraft = { file: null, remove: false, url: '' };

function renderServerProfilePreview() {
    const me = ownServerMember();
    if (serverProfileDraft.url) URL.revokeObjectURL(serverProfileDraft.url);
    serverProfileDraft.url = serverProfileDraft.file ? URL.createObjectURL(serverProfileDraft.file) : '';
    const account = window.currentUser?.avatarUrl || window.currentUser?.avatar_url || '';
    const saved = serverProfileDraft.remove ? '' : me?.serverAvatarUrl;
    document.getElementById('server-profile-avatar').src = serverProfileDraft.url || serverMediaUrl(saved || account);
    document.getElementById('server-profile-remove').classList.toggle('hidden', !serverProfileDraft.file && !saved);
}

function openServerProfile() {
    const me = ownServerMember();
    if (!me) return;
    serverProfileDraft.file = null;
    serverProfileDraft.remove = false;
    const input = document.getElementById('server-profile-nickname');
    input.value = me.nickname || '';
    input.placeholder = me.globalName || me.user.displayName;
    renderServerProfilePreview();
    openServerModal('server-profile-modal');
}

document.getElementById('server-profile-file')?.addEventListener('change', (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    serverProfileDraft.file = file;
    serverProfileDraft.remove = false;
    renderServerProfilePreview();
});
document.getElementById('server-profile-remove')?.addEventListener('click', () => {
    serverProfileDraft.file = null;
    serverProfileDraft.remove = true;
    renderServerProfilePreview();
});
document.getElementById('server-profile-save')?.addEventListener('click', async () => {
    const form = new FormData();
    form.append('nickname', document.getElementById('server-profile-nickname').value.trim());
    if (serverProfileDraft.file) form.append('serverAvatar', serverProfileDraft.file, serverProfileDraft.file.name);
    else if (serverProfileDraft.remove) form.append('removeAvatar', 'true');
    try {
        const data = await serverAuthFetch(`/servers/${activeCommunityServer.id}/profile`, { method: 'PATCH', body: form });
        applyMemberUpdate(data.data);
        closeServerModal('server-profile-modal');
        window.showToast?.('Sunucu profilin kaydedildi', 'success');
    } catch (error) {
        showModalError('server-profile-error', error.message);
    }
});

// ---- Moderation: timeout and bans -----------------------------------------------------------------

const TIMEOUT_OPTIONS = [[1, '60 saniye'], [5, '5 dakika'], [10, '10 dakika'], [60, '1 saat'], [1440, '1 gün'], [10080, '1 hafta']];
let moderationUserId = null;
let moderationMode = 'timeout';

function memberTimedOut(member) {
    return !!member?.timeoutUntil && new Date(member.timeoutUntil) > new Date();
}

function openModerationModal(mode, member) {
    moderationMode = mode;
    moderationUserId = member.user.id;
    const ban = mode === 'ban';
    document.getElementById('server-mod-title').textContent = ban ? 'Üyeyi yasakla' : 'Zaman aşımı uygula';
    document.getElementById('server-mod-subtitle').textContent = ban
        ? `${member.user.displayName} sunucudan çıkarılır ve davetle geri dönemez.`
        : `${member.user.displayName} bu sürede yazamaz, tepki veremez ve ses kanalına giremez.`;
    document.getElementById('server-mod-durations').classList.toggle('hidden', ban);
    document.getElementById('server-mod-reason-field').classList.toggle('hidden', !ban);
    document.getElementById('server-mod-reason').value = '';
    document.getElementById('server-mod-durations').innerHTML = TIMEOUT_OPTIONS.map(([minutes, label], index) => `<label class="srv-duration"><input type="radio" name="server-timeout" value="${minutes}"${index === 2 ? ' checked' : ''}><span>${label}</span></label>`).join('');
    document.querySelector('#server-mod-save span').textContent = ban ? 'Yasakla' : 'Uygula';
    openServerModal('server-mod-modal');
}

async function setMemberTimeout(userId, minutes) {
    const data = await serverJson('PUT', `/servers/${activeCommunityServer.id}/members/${userId}/timeout`, { minutes });
    applyMemberUpdate(data.data);
}

document.getElementById('server-mod-save')?.addEventListener('click', async () => {
    const server = activeCommunityServer;
    if (!server || !moderationUserId) return;
    try {
        if (moderationMode === 'ban') {
            await serverJson('POST', `/servers/${server.id}/bans`, { userId: moderationUserId, reason: document.getElementById('server-mod-reason').value });
            server.members = server.members.filter((member) => Number(member.user.id) !== Number(moderationUserId));
            renderServerMembers();
            renderSettingsMembers();
            renderServerInfo();
        } else {
            await setMemberTimeout(moderationUserId, Number(document.querySelector('[name="server-timeout"]:checked')?.value) || 10);
        }
        closeServerModal('server-mod-modal');
        window.showToast?.(moderationMode === 'ban' ? 'Üye yasaklandı' : 'Zaman aşımı uygulandı', 'success');
    } catch (error) {
        showModalError('server-mod-error', error.message);
    }
});

async function runModerationAction(action, member) {
    if (action === 'timeout' || action === 'ban') {
        openModerationModal(action, member);
        return;
    }
    try {
        await setMemberTimeout(member.user.id, 0);
        window.showToast?.('Zaman aşımı kaldırıldı', 'success');
    } catch (error) {
        showServerToast(error.message);
    }
}

async function loadServerBans() {
    const list = document.getElementById('server-ban-list');
    if (!list || !activeCommunityServer) return;
    list.innerHTML = '<p class="srv-settings-empty">Yükleniyor…</p>';
    try {
        const bans = (await serverAuthFetch(`/servers/${activeCommunityServer.id}/bans`)).data || [];
        list.innerHTML = bans.map((ban) => `
            <div class="srv-settings-member">
                <img src="${escapeServerText(serverMediaUrl(ban.user.avatarUrl))}" alt="">
                <div class="srv-settings-member-name">
                    <strong>${escapeServerText(ban.user.displayName)}</strong>
                    <small>@${escapeServerText(ban.user.username)} · ${escapeServerText(ban.reason || 'Sebep belirtilmedi')}</small>
                </div>
                <div class="srv-settings-member-actions"><button type="button" class="btn btn-ghost btn-sm" data-unban="${ban.user.id}">Yasağı kaldır</button></div>
            </div>`).join('') || '<p class="srv-settings-empty">Yasaklı kullanıcı yok.</p>';
    } catch (error) {
        list.innerHTML = `<p class="srv-settings-empty">${escapeServerText(error.message)}</p>`;
    }
}

document.getElementById('server-ban-list')?.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-unban]');
    if (!button) return;
    try {
        await serverJson('DELETE', `/servers/${activeCommunityServer.id}/bans/${button.dataset.unban}`);
        loadServerBans();
    } catch (error) {
        showServerToast(error.message);
    }
});
