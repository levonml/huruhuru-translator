// Integration test: real server process with mock AI, real WebSockets.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import WebSocket from 'ws';

const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://localhost:${PORT}`;
let server;

before(async () => {
    server = spawn(process.execPath, ['index.js'], {
        env: {
            ...process.env, PORT: String(PORT), ACCESS_CODE: 'code1', API_KEY: '',
            STT_MODEL: 'mock', LIVE_MODEL: 'mock', TRANSLATE_PROVIDER: 'mock',
        },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    await new Promise((resolve) => server.stdout.on('data', (d) => String(d).includes('running') && resolve()));
});
after(() => server.kill());

const post = (path, body, headers = {}) =>
    fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

/** A WebSocket client that records events and can wait for one. */
async function client() {
    const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
    const events = [];
    const waiters = [];
    ws.on('message', (data, isBinary) => {
        if (isBinary) return;
        const e = JSON.parse(String(data));
        events.push(e);
        for (const w of [...waiters]) if (w.pred(e)) {
            waiters.splice(waiters.indexOf(w), 1);
            w.resolve(e);
        }
    });
    await new Promise((r) => ws.on('open', r));
    return {
        ws,
        events,
        send: (m) => ws.send(JSON.stringify(m)),
        wait: (pred, ms = 3000) => {
            const found = events.find(pred);
            if (found) return Promise.resolve(found);
            return new Promise((resolve, reject) => {
                waiters.push({ pred, resolve });
                setTimeout(() => reject(new Error('timeout waiting for event')), ms);
            });
        },
    };
}

test('creating a room needs the access code', async () => {
    assert.equal((await post('/api/rooms', { type: 'chat' })).status, 401);
    assert.equal((await post('/api/rooms', { type: 'nope' }, { 'x-access-code': 'code1' })).status, 400);
    const res = await post('/api/rooms', { type: 'chat' }, { 'x-access-code': 'code1' });
    const body = await res.json();
    assert.match(body.code, /^[A-Z2-9]{6}$/);
    assert.ok(body.hostKey);
});

test('chat room: guest joins without access code, messages are translated for each language', async () => {
    const { code, hostKey } = await (await post('/api/rooms', { type: 'chat' }, { 'x-access-code': 'code1' })).json();
    const host = await client();
    host.send({ type: 'join', code, hostKey, name: 'Ani', lang: 'hy' });
    const hj = await host.wait((e) => e.type === 'joined');
    assert.equal(hj.you.host, true);

    const guest = await client();
    guest.send({ type: 'join', code: code.toLowerCase(), name: 'Pista', lang: 'hu', hostKey: 'wrong' });
    const gj = await guest.wait((e) => e.type === 'joined');
    assert.equal(gj.you.host, false);
    await host.wait((e) => e.type === 'people' && e.people.length === 2);

    const third = await client();
    third.send({ type: 'join', code, name: 'Olga', lang: 'ru' });
    await third.wait((e) => e.type === 'joined');

    // Guest sends text with only their room token.
    const res = await post(`/api/rooms/${code}/turn`, { text: 'Szia mindenki' }, { 'x-room-token': gj.you.token });
    assert.equal(res.status, 202);
    const done = await host.wait((e) => e.type === 'msg' && e.msg.status === 'done');
    assert.equal(done.msg.lang, 'hu');
    assert.equal(done.msg.original, 'Szia mindenki');
    assert.equal(done.msg.translations.hy, '[hy] Szia mindenki');
    assert.equal(done.msg.translations.ru, '[ru] Szia mindenki');
    assert.equal(done.msg.translations.hu, undefined);
    assert.ok(host.events.some((e) => e.type === 'msg-delta' && e.lang === 'hy'));

    // Wrong token, unknown room.
    assert.equal((await post(`/api/rooms/${code}/turn`, { text: 'x' }, { 'x-room-token': 'nope' })).status, 403);
    assert.equal((await post(`/api/rooms/ZZZZZZ/turn`, { text: 'x' }, { 'x-room-token': gj.you.token })).status, 404);

    // A late joiner with a new language gets recent messages translated.
    const late = await client();
    late.send({ type: 'join', code, name: 'Sam', lang: 'en' });
    const filled = await late.wait((e) => e.type === 'msg' && e.msg.translations.en);
    assert.equal(filled.msg.translations.en, '[en] Szia mindenki');

    // Reconnect with the token keeps the same identity.
    guest.ws.close();
    const again = await client();
    again.send({ type: 'join', code, token: gj.you.token, lang: 'hu' });
    const rj = await again.wait((e) => e.type === 'joined');
    assert.equal(rj.you.id, gj.you.id);
    assert.equal(rj.messages.length, 1);

    // QR code for the join link.
    const qr = await fetch(`${BASE}/api/rooms/${code}/qr.svg`);
    assert.equal(qr.headers.get('content-type'), 'image/svg+xml; charset=utf-8');

    for (const c of [host, again, third, late]) c.ws.close();
});

test('unknown room and guests trying host actions are refused', async () => {
    const c = await client();
    c.send({ type: 'join', code: 'AAAAAA', lang: 'en' });
    assert.equal((await c.wait((e) => e.type === 'error')).code, 'room-not-found');

    const { code } = await (await post('/api/rooms', { type: 'live' }, { 'x-access-code': 'code1' })).json();
    c.send({ type: 'join', code, lang: 'en' });
    await c.wait((e) => e.type === 'joined');
    c.send({ type: 'live-start', lang: 'ru' });
    assert.equal((await c.wait((e) => e.type === 'error' && e.code === 'not-allowed')).code, 'not-allowed');
    c.ws.close();
});

test('live room: host audio becomes live text and translated sentences', async () => {
    const { code, hostKey } = await (await post('/api/rooms', { type: 'live' }, { 'x-access-code': 'code1' })).json();
    const host = await client();
    host.send({ type: 'join', code, hostKey, lang: 'en' });
    await host.wait((e) => e.type === 'joined');
    const guest = await client();
    guest.send({ type: 'join', code, lang: 'hu' });
    await guest.wait((e) => e.type === 'joined');

    host.send({ type: 'live-start', lang: 'ru' });
    await guest.wait((e) => e.type === 'live' && e.running && e.lang === 'ru');

    const frame = Buffer.alloc(9600); // 200 ms of silence; the mock turns every 5 frames into a word
    for (let i = 0; i < 30; i++) host.ws.send(frame);
    await guest.wait((e) => e.type === 'live-partial' && e.text.includes('word1'));
    const seg = await guest.wait((e) => e.type === 'msg' && e.msg.kind === 'live' && e.msg.status === 'done');
    assert.equal(seg.msg.lang, 'ru');
    assert.match(seg.msg.original, /word1 .* word6\./);
    assert.equal(seg.msg.translations.hu, `[hu] ${seg.msg.original}`);
    assert.equal(seg.msg.translations.en, `[en] ${seg.msg.original}`);

    assert.ok(!host.events.some((e) => e.type === 'live-draft')); // drafts are for the private translator only

    // Guests' audio is ignored; stopping flushes and reports.
    host.send({ type: 'live-stop' });
    const stopped = await guest.wait((e) => e.type === 'live' && !e.running);
    assert.equal(stopped.reason, 'stopped');

    // Chat turns are refused in a live room.
    const hj = host.events.find((e) => e.type === 'joined');
    assert.equal((await post(`/api/rooms/${code}/turn`, { text: 'hi' }, { 'x-room-token': hj.you.token })).status, 400);
    host.ws.close();
    guest.ws.close();
});

test('private translator: drafts while speaking, then the finished sentence; nobody else gets in', async () => {
    const { code, hostKey, type } = await (await post('/api/rooms', { type: 'solo' }, { 'x-access-code': 'code1' })).json();
    assert.equal(type, 'solo');
    const me = await client();
    me.send({ type: 'join', code, hostKey, lang: 'hy' });
    const joined = await me.wait((e) => e.type === 'joined');
    assert.equal(joined.room.type, 'solo');

    // A stranger who has the code can't join, and there is no QR code.
    const stranger = await client();
    stranger.send({ type: 'join', code, lang: 'en', hostKey: 'wrong' });
    assert.equal((await stranger.wait((e) => e.type === 'error')).code, 'room-not-found');
    assert.equal((await fetch(`${BASE}/api/rooms/${code}/qr.svg`)).status, 404);

    me.send({ type: 'live-start', lang: 'ru' });
    await me.wait((e) => e.type === 'live' && e.running);
    const frame = Buffer.alloc(9600);
    for (let i = 0; i < 20; i++) me.ws.send(frame); // four words: not a sentence yet
    const draft = await me.wait((e) => e.type === 'live-draft');
    assert.match(draft.text, /^\[hy\] word1 word2 word3/);
    assert.ok(!me.events.some((e) => e.type === 'msg'));

    for (let i = 0; i < 10; i++) me.ws.send(frame); // the sentence ends
    const seg = await me.wait((e) => e.type === 'msg' && e.msg.status === 'done');
    assert.equal(seg.msg.original, 'word1 word2 word3 word4 word5 word6.');
    assert.equal(seg.msg.translations.hy, `[hy] ${seg.msg.original}`);

    // Coming back after a lost connection works with the token.
    const again = await client();
    again.send({ type: 'join', code, token: joined.you.token, lang: 'hy' });
    assert.equal((await again.wait((e) => e.type === 'joined')).messages.length, 1);
    again.ws.close();

    // Leaving deletes everything at once.
    me.send({ type: 'leave' });
    await new Promise((r) => me.ws.on('close', r));
    stranger.events.length = 0;
    stranger.send({ type: 'join', code, token: joined.you.token, lang: 'hy' });
    assert.equal((await stranger.wait((e) => e.type === 'error')).code, 'room-not-found');
    stranger.ws.close();
});

test('private translator: no drafts when the speaker already talks my language', async () => {
    const { code, hostKey } = await (await post('/api/rooms', { type: 'solo' }, { 'x-access-code': 'code1' })).json();
    const me = await client();
    me.send({ type: 'join', code, hostKey, lang: 'ru' });
    await me.wait((e) => e.type === 'joined');
    me.send({ type: 'live-start', lang: 'ru' });
    for (let i = 0; i < 30; i++) me.ws.send(Buffer.alloc(9600));
    const seg = await me.wait((e) => e.type === 'msg' && e.msg.status === 'done');
    assert.deepEqual(seg.msg.translations, {});
    assert.ok(!me.events.some((e) => e.type === 'live-draft'));
    me.send({ type: 'leave' });
});
