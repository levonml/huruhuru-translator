// Probe: which events do realtime transcription sessions emit, and how fast?
// Usage: node scripts/probe-live.js   (uses API_KEY from .env; costs a few cents)
import 'dotenv/config';
import OpenAI from 'openai';
import { OpenAIRealtimeWS } from 'openai/realtime/ws';

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY || process.env.API_KEY });

const SAMPLES = {
    ru: 'Привет! Сегодня мы пойдём в старый город. Там есть очень красивый собор, и потом мы пообедаем.',
    hy: 'Բարև։ Այսօր մենք կգնանք հին քաղաք։ Այնտեղ շատ գեղեցիկ եկեղեցի կա, իսկ հետո կճաշենք։',
};

async function speech(text) {
    const r = await client.audio.speech.create({ model: 'gpt-4o-mini-tts', voice: 'alloy', input: text, response_format: 'pcm' });
    return Buffer.from(await r.arrayBuffer()); // 24 kHz PCM16 mono
}

async function probe(label, lang, pcm, sessionAudioInput) {
    const ws = new OpenAIRealtimeWS({ intent: 'transcription' }, client);
    const t0 = Date.now();
    const log = [];
    const at = () => ((Date.now() - t0) / 1000).toFixed(2);
    ws.on('event', (e) => {
        if (e.type === 'error') log.push(`${at()} ERROR ${JSON.stringify(e.error)}`);
        else if (e.delta !== undefined) log.push(`${at()} ${e.type} ${JSON.stringify(e.delta)}`);
        else if (e.transcript !== undefined) log.push(`${at()} ${e.type} ${JSON.stringify(e.transcript)}`);
        else log.push(`${at()} ${e.type}`);
    });
    ws.on('error', (err) => log.push(`${at()} SDK-ERROR ${err.message}`));
    await new Promise((res, rej) => { ws.socket.once('open', res); ws.socket.once('error', rej); });
    ws.send({ type: 'session.update', session: { type: 'transcription', audio: { input: sessionAudioInput(lang) } } });

    const CHUNK = 9600; // 200 ms
    const silence = Buffer.alloc(CHUNK);
    const frames = [];
    for (let i = 0; i < pcm.length; i += CHUNK) frames.push(pcm.subarray(i, i + CHUNK));
    for (let i = 0; i < 20; i++) frames.push(silence); // 4 s of silence after speech
    log.push(`${at()} -- start streaming ${(pcm.length / 48000).toFixed(1)}s of speech`);
    for (const f of frames) {
        ws.send({ type: 'input_audio_buffer.append', audio: f.toString('base64') });
        await new Promise((r) => setTimeout(r, 200));
    }
    log.push(`${at()} -- done streaming`);
    await new Promise((r) => setTimeout(r, 3000));
    ws.close();
    console.log(`\n===== ${label} [${lang}]\n` + log.join('\n'));
}

const live = (lang) => ({
    format: { type: 'audio/pcm', rate: 24000 },
    transcription: { model: 'gpt-live-transcribe', languages: [lang] },
    turn_detection: null,
});
const vad = (lang) => ({
    format: { type: 'audio/pcm', rate: 24000 },
    transcription: { model: 'gpt-transcribe', languages: [lang] },
    turn_detection: { type: 'server_vad', silence_duration_ms: 600 },
});

for (const lang of ['ru', 'hy']) {
    const pcm = await speech(SAMPLES[lang]);
    await probe('gpt-live-transcribe, no VAD', lang, pcm, live);
    await probe('gpt-transcribe + server_vad', lang, pcm, vad);
}
