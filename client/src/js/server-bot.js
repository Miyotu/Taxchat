// Server settings > Bot: the official bot's switch, profile and features.
// The API sends the list of features and their fields (botFeatures.js), so a
// new feature shows up here without a change to this file.
// Loaded after servers.js and server-features.js and uses their helpers.

let serverBot = null;
let editingBotFeature = null;
let serverBotBusy = false;

const botSwitch = (attrs, checked, disabled = false) => `<span class="sheet-toggle"><input type="checkbox" role="switch" ${attrs} ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}><i></i></span>`;
const botTextChannels = () => (activeCommunityServer?.channels || []).filter((channel) => channel.type !== 'voice');

async function loadServerBot() {
    const serverId = activeCommunityServer?.id;
    if (!serverId) return;
    document.getElementById('server-bot-head').innerHTML = '<p class="srv-settings-empty">Yükleniyor…</p>';
    document.getElementById('server-bot-form').innerHTML = '';
    try {
        const data = await serverAuthFetch(`/servers/${serverId}/bot`);
        if (Number(activeCommunityServer?.id) !== Number(serverId)) return;
        serverBot = data.data;
        renderServerBot();
    } catch (error) {
        document.getElementById('server-bot-head').innerHTML = `<p class="srv-settings-empty">${escapeServerText(error.message)}</p>`;
    }
}

function renderServerBot() {
    renderServerBotHead();
    renderServerBotFeatures();
}

function renderServerBotHead() {
    const bot = serverBot;
    document.getElementById('server-bot-head').innerHTML = `
        <div class="srv-bot-card">
            <img class="srv-bot-avatar" src="${escapeServerText(serverMediaUrl(bot.avatarUrl))}" alt="">
            <div class="srv-bot-card-text">
                <strong>${escapeServerText(bot.name)}${botBadgeHtml({ isBot: true })}</strong>
                <p>${bot.enabled ? 'Bot açık ve üye listesinde görünüyor.' : 'AethroWire\'ın resmî botu. Sunucunu korur, üyeleri karşılar ve komutlara cevap verir. Açınca üye listesine eklenir.'}</p>
            </div>
            <label class="srv-bot-switch">${botSwitch('id="server-bot-toggle" aria-label="Botu aç veya kapat"', bot.enabled)}</label>
        </div>
        ${bot.enabled ? `
        <div class="srv-bot-section">
            <h4>Botun adı ve resmi <span class="srv-bot-premium">Premium</span></h4>
            <p>${bot.premium
        ? 'Yalnızca bu sunucuda geçerli olur. Abonelik bitince bot varsayılan adına ve resmine döner.'
        : `Değiştirmek için sunucu sahibinin premium aboneliği gerekir. Şimdilik bot ${escapeServerText(bot.defaultName)} adıyla görünür.`}</p>
            <div class="srv-bot-profile">
                <div>
                    <label class="sheet-label" for="server-bot-name">Bot adı</label>
                    <input class="sheet-input" id="server-bot-name" maxlength="32" value="${escapeServerText(bot.name)}" ${bot.premium ? '' : 'disabled'}>
                </div>
                ${bot.premium ? `
                    <label class="btn btn-ghost btn-sm" for="server-bot-avatar">Resim seç</label>
                    <input type="file" id="server-bot-avatar" accept="image/png,image/jpeg,image/gif,image/webp" hidden>
                    ${bot.customAvatarUrl ? '<button type="button" class="btn btn-ghost btn-sm" id="server-bot-avatar-reset">Ejderhaya dön</button>' : ''}
                    <button type="button" class="btn btn-primary btn-sm" id="server-bot-name-save">Adı kaydet</button>` : ''}
            </div>
        </div>` : ''}
        <div class="form-error hidden" id="server-bot-head-error" role="alert"></div>`;
}

function botFeatureRowHtml(feature) {
    const config = serverBot.settings[feature.key];
    const locked = feature.ownerOnly && !serverBot.isOwner;
    const missing = config.enabled && feature.needs && !config[feature.needs];
    return `
        <div class="srv-bot-feature">
            <div class="srv-bot-feature-text">
                <strong>${escapeServerText(feature.title)}</strong>
                <small>${escapeServerText(feature.description)}${locked ? ' Yalnızca sunucu sahibi değiştirebilir.' : ''}</small>
                ${missing ? `<small class="srv-bot-warning">${escapeServerText(feature.needsText)}. Özelleştir'den seç.</small>` : ''}
            </div>
            ${config.enabled && !locked ? `<button type="button" class="btn btn-ghost btn-sm" data-bot-customize="${feature.key}">Özelleştir</button>` : ''}
            <label class="srv-bot-switch">${botSwitch(`data-bot-feature="${feature.key}" aria-label="${escapeServerText(feature.title)}"`, config.enabled, locked)}</label>
        </div>`;
}

function renderServerBotFeatures() {
    const box = document.getElementById('server-bot-form');
    if (!serverBot?.enabled) {
        box.innerHTML = '';
        return;
    }
    const groups = [...new Set(serverBot.features.map((feature) => feature.group))];
    box.innerHTML = `${groups.map((group) => `
        <h4 class="srv-bot-group">${escapeServerText(group)}</h4>
        <div class="srv-bot-features">${serverBot.features.filter((feature) => feature.group === group).map(botFeatureRowHtml).join('')}</div>`).join('')}
        <div class="form-error hidden" id="server-bot-error" role="alert"></div>`;
}

// ---- "Özelleştir" window -----------------------------------------------------

function botPicksHtml(field, value, items, empty) {
    if (!items.length) return `<p class="srv-settings-empty">${empty}</p>`;
    return `<div class="srv-bot-picks">${items.map(([id, label, color]) => `
        <label class="srv-bot-pick"><input type="checkbox" value="${escapeServerText(id)}" ${value.map(String).includes(String(id)) ? 'checked' : ''}>${color ? `<i class="srv-role-dot" style="background:${escapeServerText(color)}"></i>` : ''}<span>${escapeServerText(label)}</span></label>`).join('')}</div>`;
}

function botSelectHtml(id, value, options) {
    return `<select class="sheet-input" id="${id}">${options.map(([key, label]) => `<option value="${escapeServerText(key ?? '')}" ${String(key ?? '') === String(value ?? '') ? 'selected' : ''}>${escapeServerText(label)}</option>`).join('')}</select>`;
}

function botCommandRowHtml(command = {}) {
    return `
        <div class="srv-bot-command">
            <input class="sheet-input" data-bot-command-name maxlength="24" placeholder="kurallar" aria-label="Komut adı" value="${escapeServerText(command.name)}">
            <textarea class="sheet-input" data-bot-command-reply maxlength="1000" rows="1" placeholder="Botun cevabı" aria-label="Botun cevabı">${escapeServerText(command.reply)}</textarea>
            <button type="button" class="btn btn-icon btn-sm" data-bot-command-delete title="Komutu sil" aria-label="Komutu sil">${MSG_ICONS.delete}</button>
        </div>`;
}

function botFieldHtml(field, value) {
    const id = `bot-field-${field.key}`;
    const roles = [...(activeCommunityServer?.roles || [])].sort((a, b) => b.position - a.position);
    const hint = field.hint ? `<small class="srv-bot-hint">${escapeServerText(field.hint)}</small>` : '';
    let label = escapeServerText(field.label);
    let control;
    switch (field.type) {
        case 'toggle':
            return `<label class="srv-perm-row"><span><strong>${label}</strong>${field.hint ? `<small>${escapeServerText(field.hint)}</small>` : ''}</span>${botSwitch(`id="${id}"`, value)}</label>`;
        case 'number': control = `<input class="sheet-input srv-bot-number" type="number" id="${id}" min="${field.min}" max="${field.max}" step="1" value="${escapeServerText(String(value))}">`; break;
        case 'select': control = botSelectHtml(id, value, field.options); break;
        case 'checks': control = botPicksHtml(field, value, field.options, ''); break;
        case 'roles': control = botPicksHtml(field, value, roles.map((role) => [role.id, role.name, role.color || '#99aab5']), 'Sunucuda henüz rol yok.'); break;
        case 'channels': control = botPicksHtml(field, value, botTextChannels().map((channel) => [channel.id, `#${channel.name}`]), 'Yazı kanalı yok.'); break;
        case 'channel': control = botSelectHtml(id, value, [[null, 'Kanal seç'], ...botTextChannels().map((channel) => [channel.id, `#${channel.name}`])]); break;
        case 'role': control = botSelectHtml(id, value, [[null, 'Rol seç'], ...roles.filter((role) => Object.entries(role.permissions || {}).every(([key, on]) => !on || key === 'createInvite')).map((role) => [role.id, role.name])]); break;
        case 'words': control = `<textarea class="sheet-input" id="${id}" rows="2">${escapeServerText(value.join(', '))}</textarea>`; break;
        case 'text': control = `<textarea class="sheet-input" id="${id}" rows="2" maxlength="${field.max}">${escapeServerText(value)}</textarea>`; break;
        case 'prefix': control = `<input class="sheet-input srv-bot-number" id="${id}" maxlength="${field.max}" value="${escapeServerText(value)}">`; break;
        case 'commands':
            label += ` (${serverBot.premium ? `en fazla ${serverBot.commandLimit}` : `ücretsiz ${serverBot.freeCommandLimit}, premium ile ${serverBot.premiumCommandLimit}`})`;
            control = `<div id="${id}">${value.map(botCommandRowHtml).join('')}</div><button type="button" class="btn btn-ghost btn-sm" id="server-bot-command-add">+ Komut ekle</button>`;
            break;
        default: return '';
    }
    return `<label class="sheet-label" for="${id}">${label}</label>${control}${hint}`;
}

// undefined for a field type this version does not know: it is then left alone.
function botFieldValue(field) {
    const wrap = document.querySelector(`[data-bot-field="${field.key}"]`);
    const input = document.getElementById(`bot-field-${field.key}`);
    const checked = () => [...wrap.querySelectorAll('.srv-bot-pick input:checked')].map((item) => item.value);
    switch (field.type) {
        case 'toggle': return input.checked;
        case 'number': return input.value === '' ? null : Number(input.value);
        case 'select': return field.options.find(([key]) => String(key) === input.value)?.[0];
        case 'checks': return checked();
        case 'roles':
        case 'channels': return checked().map(Number);
        case 'channel':
        case 'role': return Number(input.value) || null;
        case 'words': return input.value.split(/[,\n]/).map((word) => word.trim()).filter(Boolean);
        case 'text':
        case 'prefix': return input.value;
        case 'commands': return [...input.querySelectorAll('.srv-bot-command')].map((row) => ({
            name: row.querySelector('[data-bot-command-name]').value,
            reply: row.querySelector('[data-bot-command-reply]').value
        }));
        default: return undefined;
    }
}

function syncBotFields() {
    editingBotFeature.fields.filter((field) => field.showIf).forEach((field) => {
        const other = editingBotFeature.fields.find((item) => item.key === field.showIf.key);
        document.querySelector(`[data-bot-field="${field.key}"]`).classList.toggle('hidden', !field.showIf.values.includes(botFieldValue(other)));
    });
    const add = document.getElementById('server-bot-command-add');
    if (add) add.disabled = document.querySelectorAll('.srv-bot-command').length >= serverBot.commandLimit;
}

function openBotFeature(key) {
    editingBotFeature = serverBot.features.find((feature) => feature.key === key);
    if (!editingBotFeature) return;
    const config = serverBot.settings[key];
    document.getElementById('server-bot-modal-title').textContent = editingBotFeature.title;
    document.getElementById('server-bot-modal-text').textContent = editingBotFeature.description;
    document.getElementById('server-bot-modal-fields').innerHTML = editingBotFeature.fields.map((field) => `<div class="srv-bot-field" data-bot-field="${field.key}">${botFieldHtml(field, config[field.key])}</div>`).join('');
    syncBotFields();
    document.getElementById('server-bot-modal-fields').scrollTop = 0;
    openServerModal('server-bot-modal');
}

// ---- Saving --------------------------------------------------------------------

async function updateServerBot(errorId, request) {
    if (serverBotBusy) return false;
    const serverId = activeCommunityServer?.id;
    serverBotBusy = true;
    try {
        const data = await request(serverId);
        if (Number(activeCommunityServer?.id) !== Number(serverId)) return false;
        serverBot = data.data;
        renderServerBot();
        return true;
    } catch (error) {
        renderServerBot();
        showModalError(errorId, error.message);
        return false;
    } finally {
        serverBotBusy = false;
    }
}

const putServerBot = (errorId, body) => updateServerBot(errorId, (id) => serverJson('PUT', `/servers/${id}/bot`, body));

async function saveBotProfile(fields) {
    const form = new FormData();
    Object.entries(fields).forEach(([key, value]) => form.append(key, value));
    if (await updateServerBot('server-bot-head-error', (id) => serverAuthFetch(`/servers/${id}/bot/profile`, { method: 'PATCH', body: form }))) {
        window.showToast?.('Bot profili kaydedildi', 'success');
    }
}

async function toggleServerBot(input) {
    const enabled = input.checked;
    if (!enabled && !(await window.appConfirm({ title: 'Botu kapat', message: 'Bot sunucudan çıkar ve korumalar durur. Ayarların saklanır, istediğinde yeniden açabilirsin.', confirmLabel: 'Botu kapat' }))) {
        input.checked = true;
        return;
    }
    if (await putServerBot('server-bot-head-error', { enabled })) {
        window.showToast?.(enabled ? 'Bot açıldı' : 'Bot kapatıldı', 'success');
        await refreshActiveServer();
    }
}

async function toggleBotFeature(input) {
    const key = input.dataset.botFeature;
    const enabled = input.checked;
    if (!(await putServerBot('server-bot-error', { settings: { [key]: { enabled } } }))) return;
    const feature = serverBot.features.find((item) => item.key === key);
    // Without a channel or role it would do nothing, so ask right away.
    if (enabled && feature?.needs && !serverBot.settings[key][feature.needs]) openBotFeature(key);
}

document.getElementById('server-bot-head')?.addEventListener('click', async (event) => {
    if (event.target.closest('#server-bot-name-save')) await saveBotProfile({ name: document.getElementById('server-bot-name').value.trim() });
    if (event.target.closest('#server-bot-avatar-reset')) await saveBotProfile({ removeAvatar: 'true' });
});
document.getElementById('server-bot-head')?.addEventListener('change', (event) => {
    if (event.target.id === 'server-bot-toggle') toggleServerBot(event.target);
    const file = event.target.id === 'server-bot-avatar' && event.target.files?.[0];
    if (file) saveBotProfile({ serverAvatar: file });
});
document.getElementById('server-bot-form')?.addEventListener('change', (event) => {
    if (event.target.dataset.botFeature) toggleBotFeature(event.target);
});
document.getElementById('server-bot-form')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-bot-customize]');
    if (button) openBotFeature(button.dataset.botCustomize);
});

document.getElementById('server-bot-modal-fields')?.addEventListener('change', syncBotFields);
document.getElementById('server-bot-modal-fields')?.addEventListener('click', (event) => {
    if (event.target.closest('#server-bot-command-add')) {
        const list = document.getElementById('bot-field-list');
        list.insertAdjacentHTML('beforeend', botCommandRowHtml());
        list.lastElementChild.querySelector('input').focus();
        syncBotFields();
    }
    const remove = event.target.closest('[data-bot-command-delete]');
    if (remove) {
        remove.closest('.srv-bot-command').remove();
        syncBotFields();
    }
});
document.getElementById('server-bot-modal-save')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const { key, fields } = editingBotFeature;
    // Hidden fields keep their saved value, so a bad number in them cannot block saving.
    const visible = fields.filter((field) => !document.querySelector(`[data-bot-field="${field.key}"]`).classList.contains('hidden'));
    button.disabled = true;
    const saved = await putServerBot('server-bot-modal-error', { settings: { [key]: Object.fromEntries(visible.map((field) => [field.key, botFieldValue(field)])) } });
    button.disabled = false;
    if (!saved) return;
    closeServerModal('server-bot-modal');
    window.showToast?.('Ayarlar kaydedildi', 'success');
});
