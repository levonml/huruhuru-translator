import { getOpenAI } from './openai.js';
import { LANGS, MODELS } from './config.js';

/** Returns MP3 bytes for the text. Each call gets its own buffer: nothing is shared. */
export async function synthesize(text, lang) {
    const params = { model: MODELS.tts, voice: MODELS.voice, input: text, response_format: 'mp3' };
    if (MODELS.tts.startsWith('gpt-')) {
        params.instructions =
            `Speak naturally and warmly, like a friend in a casual conversation, ` +
            `with native ${LANGS[lang].promptName} pronunciation.`;
    }
    const resp = await getOpenAI().audio.speech.create(params);
    return Buffer.from(await resp.arrayBuffer());
}
