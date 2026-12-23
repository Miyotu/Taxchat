// Sound that goes with a screen share, next to the microphone and on its own line, so the
// sharer can switch it off and every viewer can turn it down.
// Desktop app (Windows): recorded by main-voice.js. Browser: comes with getDisplayMedia.
(function () {
'use strict';

const WORKLET_URL = new URL('share-audio-worklet.js?v=20261223.1', document.currentScript.src).href;
const WANTED_KEY = 'aethrowire.shareAudio';
const desktop = window.electronAPI?.shareAudio && window.platform === 'win32' ? window.electronAPI.shareAudio : null;

class ShareAudio {
    /** onChange: the track to send is another one now. onProblem(text) */
    constructor({ onChange, onProblem }) {
        this.onChange = onChange;
        this.onProblem = onProblem;
        this.track = null; // what is sent, null while off
        this.sourceId = null;
        this.browserTrack = null;
        this.recording = null; // { id, context, node }
        this.generation = 0;
    }

    get on() {
        return !!this.track;
    }

    /** With a new share. source: { sourceId } on the desktop, { track } in the browser. */
    async start({ sourceId = null, track = null }, wanted = true) {
        this.stop();
        this.sourceId = sourceId;
        this.browserTrack = track;
        if (wanted && (sourceId || track)) await this.turnOn();
    }

    async toggle() {
        if (this.on) {
            this.turnOff();
            ShareAudio.wanted = false;
            await this.onChange?.();
            return;
        }
        if (!this.browserTrack && !(desktop && this.sourceId)) {
            this.onProblem?.(!ShareAudio.inBrowser
                ? 'Yayın sesi yalnızca Windows uygulamasında paylaşılabiliyor.'
                : 'Bu yayın sessiz başlatıldı. Ses için yayını yeniden başlat ve tarayıcının penceresinde ses paylaşımını aç.');
            return;
        }
        ShareAudio.wanted = true;
        await this.turnOn();
        await this.onChange?.();
    }

    async turnOn() {
        const generation = ++this.generation;
        if (this.browserTrack) {
            if (this.browserTrack.readyState !== 'live') return;
            this.browserTrack.enabled = true;
            this.browserTrack.contentHint = 'music';
            this.track = this.browserTrack;
            return;
        }
        if (!desktop) return;
        let recording = null;
        try {
            recording = await this.record(this.sourceId);
        } catch (error) {
            console.warn('🔈 Share audio failed:', error);
        }
        if (generation !== this.generation) {
            recording?.close(); // stopped, or switched off again
            return;
        }
        if (!recording) {
            this.onProblem?.('Yayın sesi alınamadı, görüntü sessiz paylaşılıyor.');
            return;
        }
        this.recording = recording;
        this.track = recording.track;
    }

    async record(sourceId) {
        const context = new AudioContext({ sampleRate: 48000 });
        let id = null;
        const close = () => {
            if (id !== null) desktop.stop(id);
            desktop.listen(null);
            context.close().catch(() => {});
        };
        try {
            await context.audioWorklet.addModule(WORKLET_URL);
            const node = new AudioWorkletNode(context, 'share-player', { numberOfInputs: 0, outputChannelCount: [2] });
            const destination = new MediaStreamAudioDestinationNode(context, { channelCount: 2 });
            node.connect(destination);
            let rest = new Uint8Array(0);
            desktop.listen((from, data) => {
                if (id !== null && from !== id) return;
                if (!data) { // the recorder ended by itself
                    if (this.recording?.track !== track) return;
                    this.turnOff();
                    this.onProblem?.('Yayın sesi kesildi.');
                    this.onChange?.();
                    return;
                }
                // A chunk may end in the middle of a frame.
                const bytes = new Uint8Array(rest.length + data.length);
                bytes.set(rest);
                bytes.set(data, rest.length);
                const whole = bytes.length - (bytes.length % 4);
                rest = bytes.slice(whole);
                if (!whole) return;
                const samples = new Int16Array(bytes.buffer.slice(0, whole));
                node.port.postMessage(samples, [samples.buffer]);
            });
            const track = destination.stream.getAudioTracks()[0];
            track.contentHint = 'music';
            context.resume().catch(() => {});
            id = await desktop.start(sourceId);
            if (id === null) {
                close();
                return null;
            }
            return { track, close };
        } catch (error) {
            close();
            throw error;
        }
    }

    turnOff() {
        this.generation += 1;
        this.track = null;
        if (this.browserTrack) this.browserTrack.enabled = false;
        this.recording?.close();
        this.recording = null;
    }

    stop() {
        this.turnOff();
        this.browserTrack?.stop();
        this.browserTrack = null;
        this.sourceId = null;
    }
}

/** The desktop app can record sound for a source picked in our own window. */
ShareAudio.desktop = !!desktop;

/** No picker of our own: the browser asks what to share. */
ShareAudio.inBrowser = !window.electronAPI?.shareAudio;

/** What was chosen last time, on by default. */
Object.defineProperty(ShareAudio, 'wanted', {
    get() {
        try { return localStorage.getItem(WANTED_KEY) !== '0'; } catch (_) { return true; }
    },
    set(value) {
        try { localStorage.setItem(WANTED_KEY, value ? '1' : '0'); } catch (_) {}
    }
});

/** The browser's own picker. Null when the user closed it. */
ShareAudio.captureInBrowser = async (quality = {}) => {
    if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new DOMException('Screen sharing is not available', 'NotSupportedError');
    }
    // The sound of the whole computer has the call in it, unless the browser can leave
    // this page out. Otherwise only the sound of a tab is offered.
    const withoutUs = !!navigator.mediaDevices.getSupportedConstraints().restrictOwnAudio;
    try {
        return await navigator.mediaDevices.getDisplayMedia({
            video: {
                ...(quality.width ? { width: { ideal: quality.width }, height: { ideal: quality.height } } : {}),
                frameRate: { ideal: quality.frameRate || 30 }
            },
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
                ...(withoutUs ? { restrictOwnAudio: true } : {})
            },
            systemAudio: withoutUs ? 'include' : 'exclude',
            selfBrowserSurface: 'exclude',
            surfaceSwitching: 'include'
        });
    } catch (error) {
        if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') return null;
        throw error;
    }
};

window.ShareAudio = ShareAudio;
})();
