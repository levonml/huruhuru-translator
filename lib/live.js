import { OpenAIRealtimeWS } from 'openai/realtime/ws';
import { getOpenAI } from './openai.js';
import { MODELS } from './config.js';
import { Segmenter } from './segmenter.js';

/**
 * Continuous speech → live transcript (word by word) → sentences.
 * Audio in: 24 kHz PCM16 mono little-endian buffers, ideally 200 ms each.
 */
export class LiveTranscriber {
    /**
     * @param {object} o
     * @param {string} o.lang speaker language
     * @param {(text: string) => void} o.onPartial current unfinished sentence
     * @param {(text: string) => void} o.onSegment finished sentence, ready to translate
     * @param {(err: Error) => void} o.onError
     */
    constructor({ lang, onPartial, onSegment, onError }) {
        this.lang = lang;
        this.onError = onError;
        this.segmenter = new Segmenter({ onPartial, onSegment });
        this.timer = null;
        this.ws = null;
        this.closed = false;
        this.queue = []; // audio that arrives before the connection is ready
    }

    async start() {
        this.timer = setInterval(() => this.segmenter.tick(), 150);
        if (MODELS.live === 'mock') return; // test double: see append()

        const ws = new OpenAIRealtimeWS({ intent: 'transcription' }, getOpenAI());
        this.ws = ws;
        ws.on('error', (err) => this.fail(err));
        ws.on('event', (e) => {
            if (e.type === 'conversation.item.input_audio_transcription.delta' && e.delta) this.segmenter.push(e.delta);
            else if (e.type === 'error') this.fail(new Error(e.error?.message || 'Realtime error'));
        });
        ws.socket.on('close', () => {
            if (!this.closed) this.fail(new Error('Live transcription connection closed'));
        });
        await new Promise((resolve, reject) => {
            ws.socket.once('open', resolve);
            ws.socket.once('error', reject);
        });
        this.configure();
        for (const pcm of this.queue.splice(0)) this.append(pcm);
    }

    configure() {
        this.ws?.send({
            type: 'session.update',
            session: {
                type: 'transcription',
                audio: {
                    input: {
                        format: { type: 'audio/pcm', rate: 24000 },
                        transcription: { model: MODELS.live, languages: [this.lang] },
                        turn_detection: null,
                    },
                },
            },
        });
    }

    /** @param {Buffer} pcm */
    append(pcm) {
        if (this.closed) return;
        if (MODELS.live === 'mock') return this.mockAppend(pcm);
        if (this.ws?.socket.readyState === 1) this.ws.send({ type: 'input_audio_buffer.append', audio: pcm.toString('base64') });
        else if (this.queue.length < 50) this.queue.push(pcm); // up to ~10 s
    }

    /** Change the speaker language without dropping the session. */
    setLang(lang) {
        this.segmenter.flush();
        this.lang = lang;
        this.configure();
    }

    stop() {
        if (this.closed) return;
        this.closed = true;
        clearInterval(this.timer);
        this.segmenter.flush();
        try {
            this.ws?.close();
        } catch { /* already closed */ }
    }

    fail(err) {
        if (this.closed) return;
        this.stop();
        this.onError?.(err);
    }

    // Mock: every 5 chunks (~1 s) of audio produce one word; every 6 words end a sentence.
    mockAppend() {
        this.mockChunks = (this.mockChunks || 0) + 1;
        if (this.mockChunks % 5) return;
        const n = this.mockChunks / 5;
        this.segmenter.push(` word${n}${n % 6 === 0 ? '.' : ''}`);
    }
}
