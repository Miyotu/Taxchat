// Group calls that are going on: a strip above the chat and a mark in the group list, so
// people who missed the ringing can still join.
(function () {
'use strict';

const strip = document.getElementById('group-call-strip');
if (!strip) return;
const calls = new Map(); // conversationId -> { callId, callType, startedAt, participants }

const CALL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>';

const find = (conversationId) => calls.get(Number(conversationId)) || null;
const isInside = (call) => call.participants.some((person) => Number(person.id) === Number(currentUser?.id));

function badge(conversationId) {
    const call = find(conversationId);
    return call ? `<span class="chat-item-call" title="Aramada ${call.participants.length} kişi var">${CALL_ICON}${call.participants.length}</span>` : '';
}

function render() {
    const call = currentConversation?.type === 'group' ? find(currentConversation.id) : null;
    strip.classList.toggle('hidden', !call);
    if (!call) return;
    const names = call.participants.map((person) => person.displayName || person.username || 'Katılımcı');
    const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` ve ${names.length - 3} kişi daha` : '');
    strip.querySelector('.group-call-title').textContent = call.callType === 'video' ? 'Görüntülü grup araması sürüyor' : 'Grup araması sürüyor';
    strip.querySelector('.group-call-people').textContent = shown;
    strip.querySelector('.group-call-faces').replaceChildren(...call.participants.slice(0, 4).map((person) => {
        const image = new Image();
        image.src = getAvatarUrl(person.avatarUrl) || DEFAULT_AVATAR;
        image.alt = '';
        image.onerror = () => {
            image.onerror = null;
            image.src = DEFAULT_AVATAR;
        };
        return image;
    }));
    // In it on this device: back to it. In it on another one: joining moves it here.
    strip.querySelector('button').textContent = isInside(call) && window.callDock.isBusy() ? 'Aramaya dön' : 'Katıl';
}

function update(data) {
    const id = Number(data?.conversationId);
    if (!id) return;
    if (data.callId && data.participants?.length) calls.set(id, data);
    else calls.delete(id);
    document.querySelectorAll(`#group-list .chat-item[data-conversation-id="${id}"] .chat-item-header`).forEach((header) => {
        header.querySelector('.chat-item-call')?.remove();
        header.querySelector('.chat-item-name')?.insertAdjacentHTML('afterend', badge(id));
    });
    render();
}

async function join(conversationId) {
    const call = find(conversationId);
    if (!call) return;
    if (window.callDock.isBusy()) {
        window.callDock.show();
        if (!isInside(call)) showToast('Zaten bir aramadasın', 'warning');
        return;
    }
    const conversation = conversations.find((item) => Number(item.id) === Number(conversationId));
    await window.electronAPI.store.set('incomingCall', {
        join: true,
        callId: call.callId,
        callType: 'voice', // the camera stays off until it is wanted
        conversationId: Number(conversationId),
        isGroupCall: true,
        groupName: conversation?.name || 'Grup araması',
        groupAvatarUrl: conversation?.avatarUrl || null
    });
    window.callDock.open();
}

strip.querySelector('button').addEventListener('click', () => {
    if (currentConversation) join(currentConversation.id);
});

window.socketManager.on('group-call-state', update);
window.socketManager.on('group-calls', (list) => {
    const known = new Set([...calls.keys(), ...(list || []).map((item) => Number(item.conversationId))]);
    known.forEach((id) => update((list || []).find((item) => Number(item.conversationId) === id) || { conversationId: id }));
});
window.socketManager.on('connection-status', (status) => {
    if (status?.connected) window.socketManager.requestGroupCalls();
});
window.addEventListener('aethro:conversation', render);
window.socketManager.requestGroupCalls();

window.groupCalls = { badge, find, join, render };
})();
