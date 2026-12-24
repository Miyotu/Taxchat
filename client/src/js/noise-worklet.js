// Noise suppression on the audio thread: RNNoise removes keyboard, fan and room noise
// and keeps speech, also when the microphone is quiet (it is not a volume gate).
// Loaded by Microphone in peer-mesh.js.
import createRNNoise from './vendor/rnnoise/rnnoise-sync.js';

const FRAME = 480; // RNNoise works on 10 ms at 48 kHz
const BLOCK = 128; // what the browser hands us at a time
const RING = FRAME * 4;
// Most samples that can still wait for a full frame; that much output is kept in reserve.
const RESERVE = FRAME - 32;
const FRAMES_PER_REPORT = 6;

const rnnoise = createRNNoise();

class NoiseSuppressor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        this.enabled = !!options.processorOptions?.enabled;
        this.direct = false; // already cleaned by DeepFilterNet: only measure, add no delay
        this.state = rnnoise._rnnoise_create();
        this.buffer = rnnoise._malloc(FRAME * 4);
        this.frame = new Float32Array(FRAME);
        this.filled = 0;
        this.ring = new Float32Array(RING);
        this.writeAt = RESERVE;
        this.readAt = 0;
        this.frames = 0;
        this.peak = 0;
        this.closed = false;
        this.port.onmessage = ({ data }) => {
            if ('enabled' in data) this.enabled = !!data.enabled;
            if ('direct' in data) this.direct = !!data.direct;
            if (data.close) this.close();
        };
    }

    close() {
        if (this.closed) return;
        this.closed = true;
        rnnoise._rnnoise_destroy(this.state);
        rnnoise._free(this.buffer);
    }

    finishFrame() {
        const { frame } = this;
        if (this.enabled) {
            // The heap may move when it grows, so it is looked up every time.
            const heap = rnnoise.HEAPF32;
            const at = this.buffer >> 2;
            for (let i = 0; i < FRAME; i += 1) heap[at + i] = frame[i] * 32768;
            rnnoise._rnnoise_process_frame(this.state, this.buffer, this.buffer);
            const cleaned = rnnoise.HEAPF32;
            for (let i = 0; i < FRAME; i += 1) frame[i] = cleaned[at + i] / 32768;
        }
        let sum = 0;
        for (let i = 0; i < FRAME; i += 1) {
            sum += frame[i] * frame[i];
            this.ring[this.writeAt] = frame[i];
            this.writeAt = (this.writeAt + 1) % RING;
        }
        this.filled = 0;
        this.peak = Math.max(this.peak, Math.sqrt(sum / FRAME));
        this.frames += 1;
        if (this.frames < FRAMES_PER_REPORT) return;
        // Doubles as a sign of life for the watchdog in peer-mesh.js.
        this.port.postMessage({ level: this.peak });
        this.frames = 0;
        this.peak = 0;
    }

    process(inputs, outputs) {
        if (this.closed) return false;
        const input = inputs[0]?.[0];
        const output = outputs[0][0];
        const length = output?.length || BLOCK;
        for (let i = 0; i < length; i += 1) {
            this.frame[this.filled] = (input && input[i]) || 0;
            this.filled += 1;
            if (this.filled === FRAME) this.finishFrame();
        }
        for (let i = 0; i < length; i += 1) {
            if (output) output[i] = this.direct ? (input?.[i] || 0) : this.ring[this.readAt];
            this.readAt = (this.readAt + 1) % RING;
        }
        return true;
    }
}

registerProcessor('noise-suppressor', NoiseSuppressor);
