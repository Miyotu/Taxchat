// Camera and share quality, remembered on this device. Used by calls (call.js) and
// server voice (voice.js), so a choice made in one counts in the other.
(function () {
'use strict';

const STORE_KEY = 'aethrowire.callQuality';
const STREAM = { 720: [1280, 720], 1080: [1920, 1080], 1440: [2560, 1440], 2160: [3840, 2160] };
const CAMERA = { 360: [640, 360], 480: [854, 480], 720: [1280, 720], 1080: [1920, 1080] };
const STREAM_FPS = [15, 30, 60];
const CAMERA_FPS = [15, 24, 30, 60];

const settings = ([width, height], frameRate) => ({ width, height, frameRate });

function load() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (_) { /* corrupt: defaults */ }
    return {
        stream: settings(STREAM[saved.streamHeight] || STREAM[1080], STREAM_FPS.includes(saved.streamFps) ? saved.streamFps : 30),
        camera: settings(CAMERA[saved.cameraHeight] || CAMERA[720], CAMERA_FPS.includes(saved.cameraFps) ? saved.cameraFps : 30)
    };
}

function save({ stream, camera }) {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify({
            streamHeight: stream.height, streamFps: stream.frameRate, cameraHeight: camera.height, cameraFps: camera.frameRate
        }));
    } catch (_) {
        // Storage unavailable: the choice lasts for this conversation only.
    }
}

function bitrate({ width, height, frameRate }, isScreen, peers) {
    const pixels = width * height;
    let base;
    if (isScreen) {
        base = pixels >= 3840 * 2160 ? 20000000 : pixels >= 2560 * 1440 ? 10000000 : pixels >= 1920 * 1080 ? 6000000 : 3000000;
    } else {
        base = pixels >= 1920 * 1080 ? 3500000 : pixels >= 1280 * 720 ? 1800000 : pixels >= 854 * 480 ? 900000 : 500000;
    }
    const fpsFactor = frameRate >= 60 ? 1.5 : frameRate <= 15 ? 0.6 : 1;
    // In a mesh every peer gets its own copy; share the uplink between them.
    return Math.round((base * fpsFactor) / Math.sqrt(Math.max(1, peers)));
}

/** Sets what is sent to everybody in a PeerMesh. */
async function applyToSenders(mesh, { stream, camera }, peers) {
    const apply = async (sender, quality, isScreen) => {
        try {
            const parameters = sender.getParameters();
            if (!parameters.encodings?.length) return; // not negotiated yet; runs again when connected
            parameters.encodings[0].maxBitrate = bitrate(quality, isScreen, peers);
            parameters.encodings[0].maxFramerate = quality.frameRate;
            parameters.degradationPreference = isScreen ? 'maintain-resolution' : 'balanced';
            await sender.setParameters(parameters);
        } catch (error) {
            console.warn('Video sender quality update failed:', error);
        }
    };
    await Promise.all([
        ...(mesh?.senders('camera') || []).map((sender) => apply(sender, camera, false)),
        ...(mesh?.senders('screen') || []).map((sender) => apply(sender, stream, true))
    ]);
}

async function limitTrack(track, { width, height, frameRate }, strict) {
    const size = (value) => (strict ? { ideal: value, max: value } : { ideal: value });
    try {
        await track?.applyConstraints?.({ width: size(width), height: size(height), frameRate: { ideal: frameRate, max: frameRate } });
    } catch (error) {
        console.warn('Video quality update failed:', error);
    }
}

// Monitors differ in size, orientation and scaling, so strict limits can make Chromium
// refuse one monitor ("could not start video source") while another works. Try looser
// and looser; the quality is applied to the running track afterwards anyway.
async function captureDesktop(sourceId, quality) {
    const attempts = [
        { maxWidth: quality.width, maxHeight: quality.height, maxFrameRate: quality.frameRate },
        { maxFrameRate: quality.frameRate },
        {}
    ];
    let lastError = null;
    for (const limits of attempts) {
        try {
            return await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: sourceId, ...limits } }
            });
        } catch (error) {
            lastError = error;
            console.warn('Desktop capture attempt failed:', sourceId, limits, error?.name, error?.message);
        }
    }
    throw lastError || new Error('Ekran yakalanamadı');
}

/** For the share pickers: a note when Windows did not hand out every monitor (main.js), else null. */
async function missingScreensNote() {
    const state = await window.electronAPI?.getScreenCaptureState?.().catch(() => null);
    if (!state?.missing) return null;
    const note = document.createElement('div');
    note.className = 'missing-screens-note';
    const text = document.createElement('span');
    text.textContent = state.restartHelps
        ? `${state.missing} ekranın listede yok. Uygulama yeniden başlayınca hepsi görünecek.`
        : `Windows ${state.missing} ekranını uygulamaya vermiyor. Windows ayarlarında Ekran > Grafik bölümünden AethroWire için "Güç tasarrufu" seçip yeniden dene.`;
    note.append(text);
    if (state.restartHelps) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Yeniden başlat';
        button.title = 'Görüşmeden çıkarsın';
        button.addEventListener('click', () => window.electronAPI.restartApp());
        note.append(button);
    }
    return note;
}

window.VideoOptions = { STREAM, CAMERA, STREAM_FPS, CAMERA_FPS, load, save, bitrate, applyToSenders, limitTrack, captureDesktop, missingScreensNote };
})();
