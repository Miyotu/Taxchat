// The sound of a new message. Used by the main page and by the settings, where choosing
// a sound plays it.
(function () {
'use strict';

const FILES = {
    default: 'notification-1.mp3',
    sound2: 'notification-2.mp3',
    sound3: 'notification-3.mp3'
};
// [frequency, start, length, volume]
const TONES = {
    soft: [[320, 0, 0.12, 0.15]],
    sharp: [[880, 0, 0.08, 0.2]],
    ping: [[660, 0, 0.08, 0.18], [880, 0.12, 0.08, 0.18]],
    fallback: [[440, 0, 0.12, 0.18]]
};
const FILE_VOLUME = 0.6;
let context = null;
let player = null;

function playTones(notes) {
    context = context || new AudioContext();
    context.resume().catch(() => {});
    notes.forEach(([frequency, start, length, volume]) => {
        const tone = context.createOscillator();
        const gain = context.createGain();
        tone.frequency.value = frequency;
        gain.gain.value = volume;
        tone.connect(gain).connect(context.destination);
        tone.start(context.currentTime + start);
        tone.stop(context.currentTime + start + length);
    });
}

function play(type) {
    try {
        if (TONES[type]) {
            playTones(TONES[type]);
            return;
        }
        // Several messages at once: start over instead of piling up.
        player?.pause();
        const audio = player = new Audio(`../../assets/sounds/${FILES[type] || FILES.default}`);
        audio.volume = FILE_VOLUME;
        audio.play().catch((error) => {
            if (error?.name === 'AbortError') return; // replaced by the next one
            console.warn('Notification sound failed:', error);
            if (error?.name !== 'NotAllowedError') playTones(TONES.fallback);
        });
    } catch (error) {
        console.warn('Notification sound error:', error);
    }
}

window.playNotificationSound = play;
})();
