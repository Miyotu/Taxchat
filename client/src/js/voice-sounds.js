// Short sounds of a conversation: somebody comes or goes, microphone on or off, a share.
(function () {
'use strict';

// [frequency, start, length] in Hz and seconds
const SOUNDS = {
    join: [[523, 0, 0.12], [784, 0.1, 0.2]],
    leave: [[659, 0, 0.12], [440, 0.1, 0.2]],
    mute: [[494, 0, 0.07], [370, 0.07, 0.1]],
    unmute: [[370, 0, 0.07], [494, 0.07, 0.1]],
    deafen: [[494, 0, 0.07], [370, 0.07, 0.07], [277, 0.14, 0.12]],
    undeafen: [[277, 0, 0.07], [370, 0.07, 0.07], [494, 0.14, 0.12]],
    share: [[587, 0, 0.09], [740, 0.09, 0.09], [880, 0.18, 0.18]]
};
const VOLUME = 0.09;
let context = null;

async function play(name) {
    const notes = SOUNDS[name];
    const store = window.electronAPI?.store;
    try {
        if (!notes || (await store?.get('voiceSounds')) === false) return;
        const speaker = (await store?.get('voiceOutputDeviceId')) || '';
        if (!context || context.state === 'closed') context = new AudioContext();
        if (context.setSinkId && context.sinkId !== speaker) await context.setSinkId(speaker).catch(() => {});
        if (context.state !== 'running') await context.resume();
        const now = context.currentTime + 0.02;
        notes.forEach(([frequency, start, length]) => {
            const tone = context.createOscillator();
            const gain = context.createGain();
            tone.type = 'sine';
            tone.frequency.value = frequency;
            gain.gain.setValueAtTime(0, now + start);
            gain.gain.linearRampToValueAtTime(VOLUME, now + start + 0.012);
            gain.gain.exponentialRampToValueAtTime(0.0005, now + start + length);
            tone.connect(gain).connect(context.destination);
            tone.start(now + start);
            tone.stop(now + start + length + 0.02);
        });
    } catch (error) {
        console.warn('Voice sound failed:', error);
    }
}

window.VoiceSounds = { play };
})();
