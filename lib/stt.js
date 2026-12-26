import { toFile } from 'openai';
import { getOpenAI } from './openai.js';
import { MODELS } from './config.js';

// Legacy models take a single `language`; gpt-transcribe takes `languages`.
function languageParams(model, lang) {
    return model.startsWith('gpt-transcribe') ? { languages: [lang] } : { language: lang };
}

/**
 * Transcribe an uploaded recording, streaming text as it is recognised.
 * @param {{buffer: Buffer, filename: string, mimetype: string, lang: string, prompt?: string}} input
 * @param {(delta: string) => void} onDelta called for each partial piece of text
 * @param {AbortSignal} [signal] cancels the request
 * @returns {Promise<string>} the full transcript
 */
export async function transcribe({ buffer, filename, mimetype, lang, prompt }, onDelta, signal) {
    if (MODELS.stt === 'mock') {
        const text = `(${lang}) mock speech ${Math.round(buffer.length / 1000)}kB`;
        onDelta?.(text);
        return text;
    }
    const openai = getOpenAI();
    const file = await toFile(buffer, filename, { type: mimetype });
    const params = {
        file,
        model: MODELS.stt,
        ...languageParams(MODELS.stt, lang),
        ...(prompt ? { prompt } : {}),
    };

    if (MODELS.stt === 'whisper-1') {
        const resp = await openai.audio.transcriptions.create(params, { signal });
        return resp.text.trim();
    }

    const stream = await openai.audio.transcriptions.create({ ...params, stream: true }, { signal });
    let text = '';
    for await (const event of stream) {
        if (event.type === 'transcript.text.delta') {
            text += event.delta;
            onDelta?.(event.delta);
        } else if (event.type === 'transcript.text.done') {
            text = event.text;
        }
    }
    return text.trim();
}
