/* eslint-disable */
// RNNoise AudioWorklet (uses a lightweight fallback filter if wasm is unavailable)
class RNNoiseProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super();
        this.enabled = true;
        this.ready = false;
        this.frameSize = 480;
        this.sampleBuffer = new Float32Array(this.frameSize);
        this.sampleCount = 0;
        this.outputBuffer = new Float32Array(this.frameSize * 4);
        this.outputRead = 0;
        this.outputWrite = 0;
        this.outputAvailable = 0;
        this.wasm = null;
        this.exports = null;
        this.statePtr = 0;
        this.framePtr = 0;
        this.hpPrevInput = 0;
        this.hpPrevOutput = 0;
        this.lpPrevOutput = 0;
        this.envelope = 0;
        this.gateGain = 1;
        this.hpAlpha = this.computeHighPassAlpha(120);
        this.lpAlpha = this.computeLowPassAlpha(5500);
        this.gateAttack = 0.35;
        this.gateRelease = 0.015;
        this.gateCloseThreshold = 0.008;
        this.gateOpenThreshold = 0.02;
        this.gateFloor = 0.12;
        this.makeupGain = 1.15;

        this.port.onmessage = (event) => {
            const data = event.data || {};
            if (data.type === 'enable') {
                this.enabled = !!data.enabled;
            }
        };

        const wasmUrl = options?.processorOptions?.wasmUrl || '';
        if (wasmUrl) {
            this.loadWasm(wasmUrl);
        }
    }

    computeHighPassAlpha(cutoffHz) {
        const dt = 1 / sampleRate;
        const rc = 1 / (2 * Math.PI * cutoffHz);
        return rc / (rc + dt);
    }

    computeLowPassAlpha(cutoffHz) {
        const dt = 1 / sampleRate;
        const rc = 1 / (2 * Math.PI * cutoffHz);
        return dt / (rc + dt);
    }

    processFallbackSample(sample) {
        const hp = this.hpAlpha * (this.hpPrevOutput + sample - this.hpPrevInput);
        this.hpPrevInput = sample;
        this.hpPrevOutput = hp;

        const lp = this.lpPrevOutput + this.lpAlpha * (hp - this.lpPrevOutput);
        this.lpPrevOutput = lp;

        const magnitude = Math.abs(lp);
        if (magnitude > this.envelope) {
            this.envelope += (magnitude - this.envelope) * this.gateAttack;
        } else {
            this.envelope += (magnitude - this.envelope) * this.gateRelease;
        }

        let targetGain = 1;
        if (this.envelope <= this.gateCloseThreshold) {
            targetGain = this.gateFloor;
        } else if (this.envelope < this.gateOpenThreshold) {
            const ratio = (this.envelope - this.gateCloseThreshold) /
                (this.gateOpenThreshold - this.gateCloseThreshold);
            targetGain = this.gateFloor + ((1 - this.gateFloor) * ratio);
        }

        this.gateGain += (targetGain - this.gateGain) * 0.12;

        let output = lp * this.gateGain * this.makeupGain;

        if (output > 1) output = 1;
        if (output < -1) output = -1;

        return output;
    }

    processFallbackBuffer(inCh, outCh) {
        for (let i = 0; i < inCh.length; i++) {
            outCh[i] = this.processFallbackSample(inCh[i]);
        }
    }

    async loadWasm(wasmUrl) {
        try {
            const res = await fetch(wasmUrl);
            if (!res.ok) return;
            const bytes = await res.arrayBuffer();
            const result = await WebAssembly.instantiate(bytes, {});
            this.wasm = result.instance;
            this.exports = this.wasm.exports;

            if (!this.exports || !this.exports.memory || !this.exports.rnnoise_process_frame) {
                return;
            }

            if (this.exports.rnnoise_create) {
                this.statePtr = this.exports.rnnoise_create();
            }

            if (this.exports.malloc) {
                this.framePtr = this.exports.malloc(this.frameSize * 4);
            }

            if (this.statePtr && this.framePtr) {
                this.ready = true;
            }
        } catch (err) {
            // Ignore wasm errors and run in passthrough mode
        }
    }

    process(inputs, outputs) {
        const input = inputs[0];
        const output = outputs[0];
        if (!input || input.length === 0 || !output || output.length === 0) {
            return true;
        }

        const inCh = input[0];
        const outCh = output[0];
        if (!inCh || !outCh) {
            return true;
        }

        if (!this.enabled) {
            outCh.set(inCh);
            return true;
        }

        if (!this.ready) {
            this.processFallbackBuffer(inCh, outCh);
            return true;
        }

        const heap = new Float32Array(this.exports.memory.buffer);
        let idx = 0;
        while (idx < inCh.length) {
            const remaining = this.frameSize - this.sampleCount;
            const copyCount = Math.min(remaining, inCh.length - idx);

            this.sampleBuffer.set(inCh.subarray(idx, idx + copyCount), this.sampleCount);
            this.sampleCount += copyCount;
            idx += copyCount;

            if (this.sampleCount === this.frameSize) {
                const ptr = this.framePtr / 4;
                heap.set(this.sampleBuffer, ptr);
                this.exports.rnnoise_process_frame(this.statePtr, this.framePtr, this.framePtr);
                const processed = heap.subarray(ptr, ptr + this.frameSize);
                for (let i = 0; i < processed.length; i++) {
                    this.outputBuffer[this.outputWrite] = processed[i];
                    this.outputWrite = (this.outputWrite + 1) % this.outputBuffer.length;
                    if (this.outputAvailable < this.outputBuffer.length) {
                        this.outputAvailable++;
                    } else {
                        this.outputRead = (this.outputRead + 1) % this.outputBuffer.length;
                    }
                }
                this.sampleCount = 0;
            }
        }

        if (this.outputAvailable >= outCh.length) {
            for (let i = 0; i < outCh.length; i++) {
                outCh[i] = this.outputBuffer[this.outputRead];
                this.outputRead = (this.outputRead + 1) % this.outputBuffer.length;
                this.outputAvailable--;
            }
        } else {
            outCh.set(inCh);
        }
        return true;
    }
}

registerProcessor('rnnoise-processor', RNNoiseProcessor);
