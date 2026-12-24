// Sound and picture settings of server voice: the same choices the call page has.
// Everything applies at once and is remembered.
(function () {
'use strict';

const button = document.getElementById('vc-settings-btn');
if (!button) return;
const store = window.electronAPI.store;
const { STREAM, CAMERA, STREAM_FPS, CAMERA_FPS } = window.VideoOptions;
let menu = null;

const manager = () => window.voiceChannelManager;
const options = (values, text) => values.map((value) => `<option value="${value}">${text(value)}</option>`).join('');
const resolution = (height) => (Number(height) === 2160 ? '4K' : `${height}p`);

function build() {
    menu = document.createElement('div');
    menu.className = 'voice-menu hidden';
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('aria-label', 'Ses ve görüntü ayarları');
    menu.innerHTML = `
        <section>
            <h5>Ses</h5>
            <label>Mikrofon<select data-setting="mic"></select></label>
            <label>Hoparlör<select data-setting="speaker"></select></label>
            <label>Çıkış sesi<input type="range" min="0" max="100" data-setting="volume"></label>
            <label class="voice-menu-check"><span>Gürültü engelleme</span><input type="checkbox" data-setting="noise"></label>
            <label>Gürültü engelleme türü<select data-setting="noiseMode">
                <option value="standard">Standart</option><option value="strong">Güçlü</option>
            </select></label>
            <label class="voice-menu-check"><span>Eko iptali</span><input type="checkbox" data-setting="echo"></label>
        </section>
        <section>
            <h5>Görüntü</h5>
            <label>Kamera<select data-setting="camera"></select></label>
            <div class="voice-menu-pair">
                <label>Kamera kalitesi<select data-setting="cameraHeight">${options(Object.keys(CAMERA), resolution)}</select></label>
                <label>FPS<select data-setting="cameraFps">${options(CAMERA_FPS, String)}</select></label>
            </div>
            <div class="voice-menu-pair">
                <label>Yayın kalitesi<select data-setting="streamHeight">${options(Object.keys(STREAM), resolution)}</select></label>
                <label>FPS<select data-setting="streamFps">${options(STREAM_FPS, String)}</select></label>
            </div>
            <small>Yüksek yayın kalitesi daha fazla internet hızı ister.</small>
        </section>`;
    document.body.appendChild(menu);
    menu.addEventListener('change', (event) => apply(event.target).catch((error) => {
        console.warn('Voice setting failed:', error);
        window.showToast?.('Bu aygıt açılamadı. Başka bir uygulama kullanıyor olabilir.', 'error');
        fill();
    }));
    control('volume').addEventListener('input', (event) => manager()?.setOutputVolume(event.target.value / 100));
}

const control = (name) => menu.querySelector(`[data-setting="${name}"]`);

/** Keeps an open settings page in step. */
function tellSettings(key, value) {
    document.getElementById('settings-frame')?.contentWindow?.postMessage({ type: 'aethro-voice-setting', key, value }, '*');
}

async function apply(input) {
    const voice = manager();
    const { setting } = input.dataset;
    if (!voice || !setting || setting === 'volume') return;
    if (setting === 'mic') await voice.setInputDevice(input.value);
    else if (setting === 'speaker') await voice.setOutputDevice(input.value);
    else if (setting === 'camera') await voice.setCameraDevice(input.value);
    else if (setting === 'noise') {
        control('noiseMode').disabled = !input.checked;
        tellSettings('voiceNoiseSuppression', input.checked);
        await voice.setNoiseSuppression(input.checked);
    } else if (setting === 'noiseMode') {
        await store.set('voiceNoiseMode', input.value);
        tellSettings('voiceNoiseMode', input.value);
        await voice.setNoiseMode(input.value);
    } else if (setting === 'echo') {
        tellSettings('voiceEchoCancellation', input.checked);
        await voice.setEchoCancellation(input.checked);
    } else {
        const size = (table, name) => table[control(name).value];
        const [streamWidth, streamHeight] = size(STREAM, 'streamHeight');
        const [cameraWidth, cameraHeight] = size(CAMERA, 'cameraHeight');
        await voice.setVideoQuality({
            stream: { width: streamWidth, height: streamHeight, frameRate: Number(control('streamFps').value) },
            camera: { width: cameraWidth, height: cameraHeight, frameRate: Number(control('cameraFps').value) }
        });
    }
}

async function fill() {
    const voice = manager();
    const [devices, preferences] = await Promise.all([
        navigator.mediaDevices.enumerateDevices().catch(() => []),
        window.CallAudio.loadAudioPreferences()
    ]);
    const chosen = { mic: preferences.microphone.deviceId, speaker: preferences.speakerId, camera: voice?.cameraId || '' };
    for (const [name, kind] of [['mic', 'audioinput'], ['speaker', 'audiooutput'], ['camera', 'videoinput']]) {
        const select = control(name);
        select.replaceChildren(new Option('Varsayılan', ''));
        devices.filter((device) => device.kind === kind && device.deviceId && device.deviceId !== 'default')
            .forEach((device, index) => select.add(new Option(device.label || `Aygıt ${index + 1}`, device.deviceId)));
        select.value = chosen[name];
        if (select.selectedIndex < 0) select.value = ''; // that device is gone
    }
    const { stream, camera } = window.VideoOptions.load();
    control('volume').value = Math.round((voice?.outputVolume ?? 1) * 100);
    control('noise').checked = preferences.microphone.noiseSuppression;
    control('noiseMode').value = preferences.microphone.noiseMode;
    control('noiseMode').disabled = !preferences.microphone.noiseSuppression;
    control('echo').checked = preferences.microphone.echoCancellation;
    control('cameraHeight').value = camera.height;
    control('cameraFps').value = camera.frameRate;
    control('streamHeight').value = stream.height;
    control('streamFps').value = stream.frameRate;
}

function close() {
    menu?.classList.add('hidden');
    button.setAttribute('aria-expanded', 'false');
}

async function open() {
    if (!menu) build();
    await fill();
    if (!button.getClientRects().length) return; // left the channel meanwhile
    menu.classList.remove('hidden');
    button.setAttribute('aria-expanded', 'true');
    const anchor = button.getBoundingClientRect();
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8))}px`;
    menu.style.top = `${Math.max(8, anchor.top - height - 10)}px`;
}

const isOpen = () => !!menu && !menu.classList.contains('hidden');
button.addEventListener('click', () => (isOpen() ? close() : open()));
document.addEventListener('pointerdown', (event) => {
    if (isOpen() && !menu.contains(event.target) && !button.contains(event.target)) close();
}, true);
document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !isOpen()) return;
    close();
    button.focus();
});
window.addEventListener('resize', close);
window.addEventListener('aethro:voice-state', () => {
    // The controls are hidden by another listener of this event.
    setTimeout(() => { if (isOpen() && !button.getClientRects().length) close(); });
});
})();
