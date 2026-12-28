import crypto from 'crypto';
import { ROOM_LIMITS, isLang, isGender } from './config.js';
import { transcribe } from './stt.js';
import { translateStream, translateText } from './translate.js';

// No 0/O, 1/I/L: easy to read aloud or type from another screen.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// chat: everyone talks · live: captions for a group · solo: a private translator for one person
export const ROOM_TYPES = ['chat', 'live', 'solo'];

export function newCode(length = 6) {
    const bytes = crypto.randomBytes(length);
    return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
export const newToken = () => crypto.randomBytes(18).toString('base64url');
const newId = () => crypto.randomBytes(6).toString('base64url');

export class RoomError extends Error {
    constructor(code, message = code) {
        super(message);
        this.code = code;
    }
}

function cleanName(name) {
    return typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 30) : '';
}

export class Room {
    constructor(code, type) {
        this.code = code;
        this.type = type;
        this.hostKey = newToken();
        this.createdAt = Date.now();
        this.lastActive = Date.now();
        /** @type {Map<string, {id, token, name, lang, gender, host, sockets: Set}>} */
        this.people = new Map();
        this.messages = [];
        this.live = null; // { lang, transcriber, drafter?, partial, startedAt, timer }
    }

    touch() {
        this.lastActive = Date.now();
    }

    addPerson({ name, lang, gender }, host = false) {
        if (!isLang(lang)) throw new RoomError('bad-language');
        if (this.people.size >= ROOM_LIMITS.people) throw new RoomError('room-full');
        const person = {
            id: newId(),
            token: newToken(),
            name: cleanName(name),
            lang,
            gender: isGender(gender) ? gender : '',
            host,
            sockets: new Set(),
        };
        this.people.set(person.id, person);
        this.touch();
        return person;
    }

    updatePerson(person, { name, lang, gender }) {
        if (name !== undefined) person.name = cleanName(name);
        if (lang !== undefined && isLang(lang)) person.lang = lang;
        if (gender !== undefined) person.gender = isGender(gender) ? gender : '';
    }

    findByToken(token) {
        if (typeof token !== 'string') return null;
        for (const p of this.people.values()) if (p.token === token) return p;
        return null;
    }

    removePerson(person) {
        this.people.delete(person.id);
        this.touch();
    }

    publicPeople() {
        return [...this.people.values()].map((p) => ({
            id: p.id, name: p.name, lang: p.lang, host: p.host, online: p.sockets.size > 0,
        }));
    }

    /** Languages someone in the room reads. */
    langs() {
        return new Set([...this.people.values()].map((p) => p.lang));
    }

    send(person, event) {
        const data = JSON.stringify(event);
        for (const ws of person.sockets) if (ws.readyState === 1) ws.send(data);
    }

    broadcast(event) {
        const data = JSON.stringify(event);
        for (const p of this.people.values()) for (const ws of p.sockets) if (ws.readyState === 1) ws.send(data);
    }

    broadcastPeople() {
        this.broadcast({ type: 'people', people: this.publicPeople() });
    }

    liveState() {
        return { running: Boolean(this.live), lang: this.live?.lang ?? null, partial: this.live?.partial ?? '' };
    }

    addMessage(msg) {
        this.messages.push(msg);
        if (this.messages.length > ROOM_LIMITS.messages) this.messages.splice(0, this.messages.length - ROOM_LIMITS.messages);
        this.touch();
    }

    removeMessage(msg) {
        this.messages = this.messages.filter((m) => m !== msg);
    }

    context(speakerId, exclude) {
        return this.messages
            .filter((m) => m.status === 'done' && m !== exclude && m.original)
            .slice(-6)
            .map((m) => ({ lang: m.lang, text: m.original, self: m.by === speakerId }));
    }
}

export class RoomStore {
    constructor() {
        /** @type {Map<string, Room>} */
        this.rooms = new Map();
    }

    create(type) {
        if (!ROOM_TYPES.includes(type)) throw new RoomError('bad-room-type');
        this.sweep();
        if (this.rooms.size >= ROOM_LIMITS.rooms) throw new RoomError('too-many-rooms', 'The server is busy, try again later');
        let code;
        do code = newCode();
        while (this.rooms.has(code));
        const room = new Room(code, type);
        this.rooms.set(code, room);
        return room;
    }

    get(code) {
        return typeof code === 'string' ? this.rooms.get(code.toUpperCase()) ?? null : null;
    }

    /** End a room now and forget everything said in it. */
    remove(room) {
        this.close(room);
        this.rooms.delete(room.code);
    }

    /** Remove idle and very old rooms. */
    sweep(now = Date.now()) {
        for (const room of this.rooms.values()) {
            const idleMs = room.type === 'solo' ? ROOM_LIMITS.soloIdleMs : ROOM_LIMITS.idleMs;
            const online = [...room.people.values()].some((p) => p.sockets.size > 0);
            if ((!online && now - room.lastActive > idleMs) || now - room.createdAt > ROOM_LIMITS.maxAgeMs) this.remove(room);
        }
    }

    close(room) {
        room.live?.transcriber.stop();
        room.live?.drafter?.stop();
        room.broadcast({ type: 'error', code: 'room-closed' });
        for (const p of room.people.values()) for (const ws of p.sockets) ws.close();
    }
}

// ── Messages ─────────────────────────────────────────────────────────────────

export function publicMessage(m) {
    const { id, by, name, lang, original, translations, status, ts, kind } = m;
    return { id, by, name, lang, original, translations, status, ts, kind };
}

function newMessage(room, person, kind, original, status, lang = person.lang) {
    const msg = {
        id: newId(), by: person.id, name: person.name, lang,
        original, translations: {}, status, ts: Date.now(), kind,
    };
    room.addMessage(msg);
    room.broadcast({ type: 'msg', msg: publicMessage(msg) });
    return msg;
}

const styleOf = (room) => (room.type === 'solo' ? 'talk' : undefined);

/** Translate one message into one language, streaming deltas to the room. */
async function translateInto(room, msg, to, speaker, previousDraft) {
    const others = [...room.people.values()].filter((p) => p.id !== msg.by);
    let out = '';
    for await (const delta of translateStream({
        text: msg.original,
        from: msg.lang,
        to,
        context: room.context(msg.by, msg),
        speakerGender: speaker?.gender || undefined,
        listenerGender: others.length === 1 ? others[0].gender || undefined : undefined,
        style: styleOf(room),
        previousDraft,
    })) {
        out += delta;
        room.broadcast({ type: 'msg-delta', id: msg.id, field: 'translation', lang: to, delta });
    }
    msg.translations[to] = out.trim();
}

async function translateForEveryone(room, msg, speaker, draft) {
    const targets = [...room.langs()].filter((l) => l !== msg.lang);
    await Promise.all(targets.map((to) => translateInto(room, msg, to, speaker, draft)));
}

/**
 * A chat turn from one participant: voice (buffer) or text.
 * Everything is reported to the room over WebSocket; the promise resolves when done.
 */
export async function runTurn(room, person, { buffer, mimetype, filename, text }) {
    const msg = newMessage(room, person, 'chat', text ?? '', buffer ? 'transcribing' : 'translating');
    try {
        if (buffer) {
            const prompt = room.context(person.id).filter((c) => c.lang === person.lang).slice(-2).map((c) => c.text).join(' ');
            msg.original = await transcribe({ buffer, mimetype, filename, lang: person.lang, prompt }, (delta) =>
                room.broadcast({ type: 'msg-delta', id: msg.id, field: 'original', delta }),
            );
            if (!msg.original) {
                msg.status = 'empty';
                room.removeMessage(msg);
                room.broadcast({ type: 'msg', msg: publicMessage(msg) });
                return msg;
            }
            msg.status = 'translating';
            room.broadcast({ type: 'msg', msg: publicMessage(msg) });
        }
        await translateForEveryone(room, msg, person);
        msg.status = 'done';
    } catch (err) {
        console.error('[room turn]', err.message);
        msg.status = 'error';
    }
    room.broadcast({ type: 'msg', msg: publicMessage(msg) });
    return msg;
}

/** A quick translation of a sentence that is still being spoken (private translator). */
export function translateDraft(room, host, { text, from, to, previousDraft, signal }) {
    return translateText({ text, from, to, previousDraft, signal, context: room.context(host.id), style: styleOf(room), partial: true });
}

/**
 * A finished live sentence from the host's microphone, spoken in `lang`.
 * `draft` is the translation already shown while it was being spoken, if any.
 */
export async function runLiveSegment(room, host, text, lang, draft) {
    const msg = newMessage(room, host, 'live', text, 'translating', lang);
    try {
        await translateForEveryone(room, msg, null, draft);
        msg.status = 'done';
    } catch (err) {
        console.error('[live segment]', err.message);
        msg.status = 'error';
    }
    room.broadcast({ type: 'msg', msg: publicMessage(msg) });
}

/** Someone joined with a language nobody had: translate recent messages for them. */
export async function backfill(room, lang) {
    const todo = room.messages.filter((m) => m.status === 'done' && m.lang !== lang && !m.translations[lang]).slice(-ROOM_LIMITS.backfill);
    for (const msg of todo) {
        try {
            await translateInto(room, msg, lang, room.people.get(msg.by));
            room.broadcast({ type: 'msg', msg: publicMessage(msg) });
        } catch (err) {
            console.error('[backfill]', err.message);
            return;
        }
    }
}
