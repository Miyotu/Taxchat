// Plays the 48 kHz stereo PCM that the desktop app records for a screen share.
const START_FRAMES = 2880; // 60 ms in hand against hiccups
const LIMIT_FRAMES = 14400; // 300 ms: more than that would lag behind the picture

class SharePlayer extends AudioWorkletProcessor {
    constructor() {
        super();
        this.chunks = []; // Int16Array, interleaved
        this.offset = 0;
        this.frames = 0;
        this.playing = false;
        this.closed = false;
        this.port.onmessage = ({ data }) => {
            if (data === 'close') {
                this.closed = true;
                return;
            }
            this.chunks.push(data);
            this.frames += data.length >> 1;
            while (this.frames > LIMIT_FRAMES && this.chunks.length > 1) {
                this.frames -= (this.chunks.shift().length - this.offset) >> 1;
                this.offset = 0;
            }
        };
    }

    process(_, [output]) {
        if (this.closed) return false;
        const [left, right] = output;
        if (!this.playing && this.frames >= START_FRAMES) this.playing = true;
        if (!this.playing) return true;
        for (let i = 0; i < left.length; i += 1) {
            const chunk = this.chunks[0];
            if (!chunk) {
                this.playing = false;
                break;
            }
            left[i] = chunk[this.offset] / 32768;
            right[i] = chunk[this.offset + 1] / 32768;
            this.offset += 2;
            this.frames -= 1;
            if (this.offset >= chunk.length) {
                this.chunks.shift();
                this.offset = 0;
            }
        }
        return true;
    }
}

registerProcessor('share-player', SharePlayer);
