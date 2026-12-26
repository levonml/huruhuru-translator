// AudioWorklet: microphone audio → 24 kHz PCM16 mono, posted in 200 ms chunks.
const OUT_RATE = 24000;
const CHUNK = 4800; // 200 ms

class Pcm24k extends AudioWorkletProcessor {
    constructor(options) {
        super();
        this.ratio = (options.processorOptions?.inputRate || sampleRate) / OUT_RATE;
        this.pos = 0; // fractional read position, relative to the current input block
        this.last = 0; // last sample of the previous block (for interpolation across blocks)
        this.out = new Int16Array(CHUNK);
        this.n = 0;
        this.sum = 0;
        this.running = true;
        this.port.onmessage = (e) => {
            if (e.data === 'stop') this.running = false;
        };
    }

    process(inputs) {
        const ch = inputs[0]?.[0];
        if (!ch || !ch.length) return this.running;
        const len = ch.length;
        let t = this.pos;
        // Linear interpolation resampling.
        while (t < len - 1) {
            const i = Math.floor(t);
            const f = t - i;
            const a = i < 0 ? this.last : ch[i];
            const b = ch[i + 1];
            let v = a + (b - a) * f;
            this.sum += v * v;
            v = Math.max(-1, Math.min(1, v));
            this.out[this.n++] = v < 0 ? v * 0x8000 : v * 0x7fff;
            if (this.n === CHUNK) {
                this.port.postMessage({ pcm: this.out.buffer, level: Math.sqrt(this.sum / CHUNK) }, [this.out.buffer]);
                this.out = new Int16Array(CHUNK);
                this.n = 0;
                this.sum = 0;
            }
            t += this.ratio;
        }
        this.pos = t - len;
        this.last = ch[len - 1];
        return this.running;
    }
}

registerProcessor('pcm24k', Pcm24k);
