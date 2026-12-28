import { WebSocketServer } from 'ws';
import { ROOM_LIMITS, isLang } from './config.js';
import { RoomError, publicMessage, runLiveSegment, translateDraft, backfill } from './rooms.js';
import { LiveTranscriber } from './live.js';
import { LiveDrafter } from './drafter.js';
import { createLimiter, clientIp } from './guard.js';

const MAX_AUDIO_FRAME = 64 * 1024; // ~1.3 s of 24 kHz PCM16; clients send 200 ms frames
const HISTORY = 100;

/**
 * Room protocol over one WebSocket per device (JSON text messages, plus binary audio for live mode).
 *
 * client → server: join {code, token?, hostKey?, name, lang, gender} · profile {name?, lang?, gender?}
 *                  live-start {lang} · live-stop · leave · ping · <binary PCM16 24 kHz audio>
 * server → client: joined {you, room, people, messages, live} · people {people} · msg {msg}
 *                  msg-delta {id, field, lang?, delta} · live {running, lang, reason?} · live-partial {text}
 *                  live-draft {text} (private translator: the unfinished sentence, translated)
 *                  error {code} · pong
 */
export function attachRooms(server, store) {
    const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_AUDIO_FRAME });
    const joinLimit = createLimiter({ windowMs: 60_000, max: 30 });

    server.on('upgrade', (req, socket, head) => {
        if (new URL(req.url, 'http://x').pathname !== '/ws') return socket.destroy();
        wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws, clientIp(req)));
    });

    // Detect dead connections (phones that went to sleep) and keep proxies from timing out.
    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (ws.alive === false) ws.terminate();
            else {
                ws.alive = false;
                ws.ping();
            }
        }
    }, 25_000);
    heartbeat.unref();
    setInterval(() => store.sweep(), 5 * 60_000).unref();

    function onConnection(ws, ip) {
        ws.alive = true;
        ws.on('pong', () => (ws.alive = true));
        let room = null;
        let person = null;
        const reply = (event) => ws.readyState === 1 && ws.send(JSON.stringify(event));

        ws.on('message', (data, isBinary) => {
            if (isBinary) {
                if (person?.host && room?.live) room.live.transcriber.append(Buffer.from(data));
                return;
            }
            let m;
            try {
                m = JSON.parse(String(data));
            } catch {
                return reply({ type: 'error', code: 'bad-message' });
            }
            try {
                handle(m);
            } catch (err) {
                reply({ type: 'error', code: err instanceof RoomError ? err.code : 'server-error' });
                if (!(err instanceof RoomError)) console.error('[ws]', err);
            }
        });

        ws.on('close', () => {
            if (!room || !person) return;
            person.sockets.delete(ws);
            room.broadcastPeople();
            // Host gone: stop paying for live transcription unless they come back quickly.
            if (person.host && room.live && person.sockets.size === 0) {
                const r = room, p = person;
                setTimeout(() => p.sockets.size === 0 && stopLive(r, 'host-left'), 15_000);
            }
        });

        function handle(m) {
            if (m.type === 'ping') return reply({ type: 'pong' });
            if (m.type === 'join') return join(m);
            if (!room || !person) throw new RoomError('not-joined');
            room.touch();

            switch (m.type) {
                case 'profile': {
                    const before = room.langs();
                    room.updatePerson(person, m);
                    room.broadcastPeople();
                    if (!before.has(person.lang)) backfill(room, person.lang);
                    return;
                }
                case 'live-start':
                    if (!person.host || room.type === 'chat') throw new RoomError('not-allowed');
                    if (!isLang(m.lang)) throw new RoomError('bad-language');
                    return startLive(room, person, m.lang);
                case 'live-stop':
                    if (!person.host) throw new RoomError('not-allowed');
                    return stopLive(room, 'stopped');
                case 'leave':
                    room.removePerson(person);
                    person.sockets.delete(ws);
                    if (person.host && room.live) stopLive(room, 'host-left');
                    room.broadcastPeople();
                    if (room.type === 'solo') store.remove(room); // private: nothing stays on the server
                    room = person = null;
                    return ws.close();
                default:
                    throw new RoomError('unknown-type');
            }
        }

        function join(m) {
            if (joinLimit(ip)) throw new RoomError('too-many-requests');
            const r = store.get(m.code);
            if (!r) throw new RoomError('room-not-found');
            let p = r.findByToken(m.token);
            const isHost = typeof m.hostKey === 'string' && m.hostKey === r.hostKey;
            // Nobody else gets into a private room, or learns that it exists.
            if (r.type === 'solo' && !p && !isHost) throw new RoomError('room-not-found');
            const before = r.langs();
            if (p) r.updatePerson(p, m); // coming back after a reload or lost connection
            else p = r.addPerson(m, isHost);
            if (person && person !== p) person.sockets.delete(ws);
            room = r;
            person = p;
            p.sockets.add(ws);
            reply({
                type: 'joined',
                you: { id: p.id, token: p.token, host: p.host },
                room: { code: r.code, type: r.type },
                people: r.publicPeople(),
                messages: r.messages.slice(-HISTORY).map(publicMessage),
                live: r.liveState(),
            });
            r.broadcastPeople();
            if (!before.has(p.lang)) backfill(r, p.lang);
        }
    }

    return wss;
}

function startLive(room, host, lang) {
    if (room.live) {
        if (room.live.lang !== lang) {
            room.live.transcriber.setLang(lang); // flushes the sentence in the old language first
            room.live.lang = lang;
        }
        return room.broadcast({ type: 'live', ...room.liveState() });
    }
    const live = { lang, partial: '', startedAt: Date.now() };
    if (room.type === 'solo') {
        live.drafter = new LiveDrafter({
            translate: (p) => translateDraft(room, host, { ...p, from: live.lang, to: host.lang }),
            onDraft: (text) => room.broadcast({ type: 'live-draft', text }),
            onError: (err) => console.error('[live draft]', err.message),
        });
        live.drafter.start();
    }
    live.transcriber = new LiveTranscriber({
        lang,
        onPartial: (text) => {
            live.partial = text;
            room.broadcast({ type: 'live-partial', text });
            if (live.lang !== host.lang) live.drafter?.update(text);
        },
        onSegment: (text) => runLiveSegment(room, host, text, live.lang, live.drafter?.reset()),
        onError: (err) => {
            console.error('[live]', err.message);
            stopLive(room, 'error');
        },
    });
    live.timer = setTimeout(() => stopLive(room, 'time-limit'), ROOM_LIMITS.liveMaxMs);
    room.live = live;
    room.broadcast({ type: 'live', ...room.liveState() });
    live.transcriber.start().catch((err) => {
        console.error('[live start]', err.message);
        stopLive(room, 'error');
    });
}

function stopLive(room, reason) {
    const live = room.live;
    if (!live) return;
    clearTimeout(live.timer);
    live.transcriber.stop(); // flushes the last sentence while room.live is still set
    live.drafter?.stop();
    room.live = null;
    room.broadcast({ type: 'live', ...room.liveState(), reason });
}
