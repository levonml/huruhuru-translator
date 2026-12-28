import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { APIError } from 'openai';
import path from 'path';
import { fileURLToPath } from 'url';

import { LANGS, LIMITS, MODELS } from './lib/config.js';
import QRCode from 'qrcode';
import { parseTurn, parseTts, parseRoomTurn } from './lib/validate.js';
import { transcribe } from './lib/stt.js';
import { translateStream } from './lib/translate.js';
import { synthesize } from './lib/tts.js';
import { accessGuard, rateLimit } from './lib/guard.js';
import { RoomStore, RoomError, runTurn } from './lib/rooms.js';
import { attachRooms } from './lib/ws-server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Browsers label recordings differently (Safari: audio/mp4, some Chrome builds: video/webm).
const AUDIO_TYPES = /^(audio\/|video\/(webm|mp4|ogg))/;

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: LIMITS.audioBytes, files: 1 },
    fileFilter: (_req, file, cb) => {
        if (!AUDIO_TYPES.test(file.mimetype)) return cb(Object.assign(new Error('Only audio files are accepted'), { status: 400 }));
        cb(null, true);
    },
});

const rooms = new RoomStore();
const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
app.disable('x-powered-by');

app.use(express.static(path.join(__dirname, 'public')));

// Public: what the page needs before the access code is known.
app.get('/api/config', (_req, res) => {
    res.json({ langs: LANGS, authRequired: Boolean(process.env.ACCESS_CODE) });
});

const api = express.Router();
// Rate limit first, so wrong access codes can't be tried quickly.
api.use(rateLimit({ max: Number(process.env.RATE_LIMIT_PER_MIN) || 40 }), accessGuard());
api.use(express.json({ limit: '64kb' }));

api.get('/session', (_req, res) => res.json({ ok: true }));

/**
 * One conversation turn: audio or text in, NDJSON events out:
 *   {type:'transcript-delta', delta}  partial speech recognition
 *   {type:'transcript', text}         final source text
 *   {type:'translation-delta', delta} partial translation
 *   {type:'done', translation, ms}    finished
 *   {type:'empty'}                    nothing was heard
 *   {type:'error', error}             something failed after streaming started
 */
api.post('/turn', upload.single('audio'), async (req, res) => {
    const turn = parseTurn(req.body, Boolean(req.file));
    const t0 = Date.now();
    const ms = {};

    const abort = new AbortController();
    res.on('close', () => { if (!res.writableEnded) abort.abort(); });

    res.status(200).set({
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    const send = (event) => res.write(JSON.stringify(event) + '\n');

    try {
        let text = turn.text;
        if (req.file) {
            // Recent lines in the same language help recognise names and words.
            const prompt = turn.context.filter((c) => c.lang === turn.from).slice(-2).map((c) => c.text).join(' ');
            text = await transcribe(
                { buffer: req.file.buffer, filename: req.file.originalname || 'recording.webm', mimetype: req.file.mimetype, lang: turn.from, prompt },
                (delta) => send({ type: 'transcript-delta', delta }),
                abort.signal,
            );
            ms.stt = Date.now() - t0;
            if (!text) {
                send({ type: 'empty' });
                return res.end();
            }
            send({ type: 'transcript', text });
        }

        let translation = '';
        for await (const delta of translateStream({ ...turn, text, signal: abort.signal })) {
            if (!translation) ms.firstToken = Date.now() - t0;
            translation += delta;
            send({ type: 'translation-delta', delta });
        }
        ms.total = Date.now() - t0;
        translation = translation.trim();
        send({ type: 'done', translation, ms });
        console.log(`[turn] ${turn.from}→${turn.to} ${req.file ? 'voice' : 'text'} stt=${ms.stt ?? '-'}ms first=${ms.firstToken}ms total=${ms.total}ms`);
    } catch (err) {
        if (abort.signal.aborted) return;
        console.error('[turn]', err.message);
        send({ type: 'error', error: publicError(err) });
    }
    res.end();
});

api.post('/tts', async (req, res) => {
    const { text, lang } = parseTts(req.body);
    const mp3 = await synthesize(text, lang);
    res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' }).send(mp3);
});

// Create a room (needs the access code, like everything that can start spending).
api.post('/rooms', (req, res) => {
    try {
        const room = rooms.create(req.body?.type);
        res.json({ code: room.code, hostKey: room.hostKey, type: room.type });
    } catch (err) {
        if (!(err instanceof RoomError)) throw err;
        res.status(err.code === 'too-many-rooms' ? 503 : 400).json({ error: err.message, code: err.code });
    }
});

// Inside a room, the room token is the pass: guests who joined by QR code need no access code.
const roomApi = express.Router({ mergeParams: true });
roomApi.use(rateLimit({ max: Number(process.env.RATE_LIMIT_PER_MIN) || 40 }));

roomApi.get('/qr.svg', async (req, res) => {
    const room = rooms.get(req.params.code);
    if (!room || room.type === 'solo') return res.status(404).end(); // private rooms have no invitation
    const proto = req.secure || req.get('x-forwarded-proto') === 'https' ? 'https' : req.protocol;
    const svg = await QRCode.toString(`${proto}://${req.get('host')}/?join=${room.code}`, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=3600' }).send(svg);
});

roomApi.use(express.json({ limit: '64kb' }), (req, res, next) => {
    const room = rooms.get(req.params.code);
    if (!room) return res.status(404).json({ error: 'Room not found', code: 'room-not-found' });
    const person = room.findByToken(req.get('x-room-token'));
    if (!person) return res.status(403).json({ error: 'Not a member of this room', code: 'not-joined' });
    req.room = room;
    req.person = person;
    next();
});

roomApi.post('/turn', upload.single('audio'), (req, res) => {
    const { text } = parseRoomTurn(req.body, Boolean(req.file));
    if (req.room.type !== 'chat') return res.status(400).json({ error: 'This room is for live captions' });
    // Results go to everyone (including the sender) over the WebSocket.
    runTurn(req.room, req.person, req.file ? { buffer: req.file.buffer, mimetype: req.file.mimetype, filename: req.file.originalname || 'recording.webm' } : { text });
    res.status(202).json({ ok: true });
});

roomApi.post('/tts', async (req, res) => {
    const { text, lang } = parseTts(req.body);
    const mp3 = await synthesize(text, lang);
    res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' }).send(mp3);
});

app.use('/api/rooms/:code', roomApi);
app.use('/api', api);

// Errors before streaming starts (validation, upload limits, auth, TTS failures).
app.use((err, _req, res, _next) => {
    // Errors from OpenAI are ours to handle, not the client's: never pass on their status (e.g. 401) or text.
    const upstream = err instanceof APIError;
    const status = upstream ? 502 : err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : err instanceof multer.MulterError ? 400 : 500);
    if (status >= 500) console.error(upstream ? `[openai] ${err.message}` : err);
    if (res.headersSent) return res.end();
    res.status(status).json({ error: status >= 500 ? publicError(err) : err.message });
});

function publicError(err) {
    if (err.status === 401 || /api key/i.test(err.message)) return 'Server is not configured with a valid OpenAI key';
    if (err.status === 429) return 'Translation service is busy, try again in a moment';
    return 'Something went wrong, please try again';
}

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => {
    console.log(`\n  HuRuHuRu running → http://localhost:${PORT}`);
    console.log(`  models: stt=${MODELS.stt} chat=${MODELS.chat} tts=${MODELS.tts}`);
    if (!process.env.ACCESS_CODE) console.log('  ACCESS_CODE is not set: anyone who can reach this server can use your OpenAI key');
    console.log('');
});
attachRooms(server, rooms);
