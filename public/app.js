import { startRecording, releaseStream, primeAudio, extFor, isSupported } from './recorder.js';

// ── Interface text, shown in each person's own language ──────────────────────
const STR = {
    en: {
        hold: 'Hold to talk', tapToStop: 'Tap to stop', listening: 'Listening…', translating: 'Translating…',
        typeHere: 'Type here…', nothingHeard: "Didn't catch that, try again", error: 'Something went wrong',
        retry: 'Retry', interrupted: 'Interrupted', micDenied: 'Microphone is blocked. Allow it in the browser settings.',
        empty: 'Hold 🎙 and speak, or tap ⌨ to type', play: 'Play aloud', edit: 'Edit', check: 'Check meaning',
        readAloud: 'Read aloud automatically', keyboard: 'Type',
    },
    ru: {
        hold: 'Удерживай и говори', tapToStop: 'Нажми, чтобы закончить', listening: 'Слушаю…', translating: 'Перевожу…',
        typeHere: 'Пиши здесь…', nothingHeard: 'Ничего не слышно, попробуй ещё раз', error: 'Что-то пошло не так',
        retry: 'Повторить', interrupted: 'Прервано', micDenied: 'Микрофон заблокирован. Разреши его в настройках браузера.',
        empty: 'Удерживай 🎙 и говори или нажми ⌨, чтобы писать', play: 'Озвучить', edit: 'Исправить', check: 'Проверить смысл',
        readAloud: 'Читать вслух автоматически', keyboard: 'Написать',
    },
    hu: {
        hold: 'Tartsd és beszélj', tapToStop: 'Koppints a befejezéshez', listening: 'Hallgatom…', translating: 'Fordítom…',
        typeHere: 'Írj ide…', nothingHeard: 'Nem hallottam semmit, próbáld újra', error: 'Valami hiba történt',
        retry: 'Újra', interrupted: 'Megszakadt', micDenied: 'A mikrofon le van tiltva. Engedélyezd a böngésző beállításaiban.',
        empty: 'Tartsd lenyomva a 🎙 gombot és beszélj, vagy koppints a ⌨ gombra az íráshoz', play: 'Felolvasás', edit: 'Javítás',
        check: 'Jelentés ellenőrzése', readAloud: 'Automatikus felolvasás', keyboard: 'Írás',
    },
    hy: {
        hold: 'Պահիր ու խոսիր', tapToStop: 'Սեղմիր՝ ավարտելու համար', listening: 'Լսում եմ…', translating: 'Թարգմանում եմ…',
        typeHere: 'Գրիր այստեղ…', nothingHeard: 'Ոչինչ չլսվեց, փորձիր նորից', error: 'Ինչ-որ բան սխալ գնաց',
        retry: 'Կրկնել', interrupted: 'Ընդհատվեց', micDenied: 'Միկրոֆոնը արգելափակված է։ Թույլատրիր այն դիտարկիչի կարգավորումներում։',
        empty: 'Պահիր 🎙 կոճակը և խոսիր, կամ սեղմիր ⌨՝ գրելու համար', play: 'Լսել', edit: 'Ուղղել', check: 'Ստուգել իմաստը',
        readAloud: 'Ավտոմատ ընթերցում', keyboard: 'Գրել',
    },
};
const t = (lang, key) => STR[lang]?.[key] ?? STR.en[key];

const HOLD_MS = 350; // shorter press = tap → hands-free mode
const MIN_RECORDING_MS = 400;
const MAX_SAVED = 60;
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

// ── State ────────────────────────────────────────────────────────────────────
const store = {
    get(key, fallback) {
        try {
            return JSON.parse(localStorage.getItem(key)) ?? fallback;
        } catch {
            return fallback;
        }
    },
    set(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch { /* storage full or disabled: the app still works */ }
    },
};

let LANGS = {};
const savedSettings = store.get('hh.settings', null);
const settings = savedSettings ?? {
    a: { lang: 'hy', gender: '', autoRead: false },
    b: { lang: 'hu', gender: '', autoRead: false },
    layout: 'face',
};
let accessCode = store.get('hh.code', '');
let messages = store.get('hh.messages', []).map((m) =>
    m.status === 'done' || m.status === 'error' ? m : { ...m, status: 'error', error: 'interrupted' },
);

const blobs = new Map(); // message id → recording, kept in memory for "retry"
const ttsUrls = new Map(); // message id → object URL of the spoken translation
const editing = { a: null, b: null }; // message id being edited per person
const shown = new Set(); // bubbles already on screen, so the entry animation plays only once
let rec = null; // the recording in progress
let wakeLock = null;

const $ = (sel, root = document) => root.querySelector(sel);
const other = (p) => (p === 'a' ? 'b' : 'a');
const player = $('#player');

function saveSettings() {
    store.set('hh.settings', settings);
}
function saveMessages() {
    const keep = messages.filter((m) => m.status === 'done' || m.status === 'error').slice(-MAX_SAVED);
    store.set('hh.messages', keep);
}

/** Tiny element builder. Children may be strings (set as text, never HTML). */
function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
        else if (k === 'class') el.className = v;
        else el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children.flat().filter((c) => c != null && c !== false));
    return el;
}

let toastTimer = 0;
function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

// ── Server calls ─────────────────────────────────────────────────────────────
class AuthError extends Error {}

async function api(path, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    if (accessCode) headers['x-access-code'] = accessCode;
    const res = await fetch(path, { ...opts, headers });
    if (res.status === 401) {
        showGate();
        throw new AuthError('Access code required');
    }
    return res;
}

const jsonBody = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** POST /api/turn and feed each NDJSON event to onEvent as it arrives. */
async function streamTurn(req, onEvent) {
    const res = await api('/api/turn', req);
    if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line) onEvent(JSON.parse(line));
        }
    }
    if (buf.trim()) onEvent(JSON.parse(buf));
}

// ── Conversation turns ───────────────────────────────────────────────────────
function contextFor(speaker, exclude) {
    return messages
        .filter((m) => m.status === 'done' && m !== exclude && m.original)
        .slice(-6)
        .map((m) => ({ lang: m.from, text: m.original, self: m.speaker === speaker }));
}

/**
 * Send one turn (voice or text) and stream the result into a message.
 * @param {'a'|'b'} speaker
 * @param {{blob?: Blob, text?: string}} input
 * @param {object} [existing] message to redo (edit / retry)
 */
async function sendTurn(speaker, input, existing) {
    const listener = other(speaker);
    const from = settings[speaker].lang;
    const to = settings[listener].lang;
    const context = contextFor(speaker, existing);

    let msg = existing;
    if (!msg) {
        msg = { id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, speaker, ts: Date.now() };
        messages.push(msg);
    }
    Object.assign(msg, {
        from, to,
        original: input.text ?? '',
        translation: '',
        check: null,
        error: null,
        status: input.blob ? 'transcribing' : 'translating',
    });
    if (input.blob) blobs.set(msg.id, input.blob);
    ttsUrls.delete(msg.id);
    existing ? updateMessage(msg) : renderMessages();

    const fields = {
        from, to,
        context: JSON.stringify(context),
        speakerGender: settings[speaker].gender,
        listenerGender: settings[listener].gender,
    };
    let req;
    if (input.blob) {
        const fd = new FormData();
        fd.append('audio', input.blob, `recording.${extFor(input.blob.type)}`);
        for (const [k, v] of Object.entries(fields)) if (v) fd.append(k, v);
        req = { method: 'POST', body: fd };
    } else {
        req = jsonBody({ ...fields, context, text: input.text });
    }

    try {
        await streamTurn(req, (ev) => {
            if (ev.type === 'transcript-delta') msg.original += ev.delta;
            else if (ev.type === 'transcript') {
                msg.original = ev.text;
                msg.status = 'translating';
            } else if (ev.type === 'translation-delta') {
                msg.translation += ev.delta;
                msg.status = 'translating';
            } else if (ev.type === 'done') {
                msg.translation = ev.translation;
                msg.status = 'done';
            } else if (ev.type === 'empty') msg.status = 'empty';
            else if (ev.type === 'error') {
                msg.status = 'error';
                msg.error = ev.error;
            }
            updateMessage(msg);
        });
        if (msg.status !== 'done' && msg.status !== 'empty' && msg.status !== 'error') {
            msg.status = 'error';
        }
    } catch (err) {
        msg.status = 'error';
        msg.error = err instanceof AuthError ? null : err.message;
    }

    if (msg.status === 'empty') {
        messages = messages.filter((m) => m !== msg);
        blobs.delete(msg.id);
        renderMessages();
        toast(t(from, 'nothingHeard'));
        return;
    }
    if (msg.status === 'done') {
        blobs.delete(msg.id);
        if (settings[listener].autoRead) speak(msg);
    }
    saveMessages();
    updateMessage(msg);
}

/** "What did it say?": translate the translation back into the speaker's language. */
async function checkMeaning(msg) {
    msg.check = '…';
    updateMessage(msg);
    let out = '';
    try {
        await streamTurn(jsonBody({ text: msg.translation, from: msg.to, to: msg.from }), (ev) => {
            if (ev.type === 'translation-delta') {
                out += ev.delta;
                msg.check = out;
                updateMessage(msg);
            } else if (ev.type === 'done') msg.check = ev.translation;
            else if (ev.type === 'error') throw new Error(ev.error);
        });
    } catch (err) {
        msg.check = null;
        if (!(err instanceof AuthError)) toast(t(msg.from, 'error'));
    }
    saveMessages();
    updateMessage(msg);
}

async function speak(msg) {
    try {
        let url = ttsUrls.get(msg.id);
        if (!url) {
            const res = await api('/api/tts', jsonBody({ text: msg.translation, lang: msg.to }));
            if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'TTS failed');
            url = URL.createObjectURL(await res.blob());
            ttsUrls.set(msg.id, url);
        }
        player.src = url;
        await player.play();
    } catch (err) {
        if (!(err instanceof AuthError)) toast(t(msg.to, 'error'));
    }
}

// iOS only allows audio that was started from a tap; this "unlocks" the player once.
let audioUnlocked = false;
function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    player.src = SILENT_WAV;
    player.play().catch(() => {});
}

// ── Recording ────────────────────────────────────────────────────────────────
function micEl(p) {
    return $(`.person-controls[data-person="${p}"] .mic`);
}

function setMicState(p, state) {
    for (const person of ['a', 'b']) {
        const btn = micEl(person);
        if (!btn) continue;
        const isThis = person === p;
        btn.classList.toggle('recording', isThis && state !== 'idle');
        btn.disabled = !isThis && state !== 'idle';
        btn.textContent = isThis && state !== 'idle' ? '⏹' : '🎙';
        const hint = $(`.person-controls[data-person="${person}"] .hint`);
        if (hint) hint.textContent = t(settings[person].lang, isThis && state === 'handsfree' ? 'tapToStop' : 'hold');
    }
}

async function onMicDown(p, e) {
    e.preventDefault();
    unlockAudio();
    primeAudio();
    if (rec) {
        if (rec.person === p && rec.handsFree) finishRecording();
        return;
    }
    if (!isSupported()) return toast(t(settings[p].lang, 'micDenied'));

    const r = { person: p, pressT: performance.now(), handsFree: false, starting: true, released: false, handle: null };
    rec = r;
    setMicState(p, 'recording');
    try {
        r.handle = await startRecording({
            onLevel: (v) => micEl(p)?.style.setProperty('--level', v.toFixed(2)),
            onAutoStop: (reason) => (reason === 'nospeech' ? cancelRecording(true) : finishRecording()),
        });
    } catch {
        rec = null;
        setMicState(p, 'idle');
        return toast(t(settings[p].lang, 'micDenied'));
    }
    r.starting = false;
    if (rec !== r) return r.handle.cancel(); // cancelled while the mic was starting
    // Released while the mic was starting (e.g. the permission prompt): continue hands-free.
    if (r.released) goHandsFree(r);
}

function onMicUp(p) {
    const r = rec;
    if (!r || r.person !== p || r.handsFree || r.released) return;
    r.released = true;
    if (r.starting) return;
    if (performance.now() - r.pressT < HOLD_MS) goHandsFree(r);
    else finishRecording();
}

function goHandsFree(r) {
    r.handsFree = true;
    r.handle.setHandsFree(true);
    setMicState(r.person, 'handsfree');
}

async function finishRecording() {
    const r = rec;
    if (!r?.handle) return;
    rec = null;
    setMicState(r.person, 'idle');
    const tooShort = r.handle.durationMs < MIN_RECORDING_MS;
    const silent = r.handsFree && !r.handle.heardSpeech;
    const blob = await r.handle.stop();
    if (!blob || tooShort || silent || blob.size < 1000) {
        if (!tooShort || r.handsFree) toast(t(settings[r.person].lang, 'nothingHeard'));
        return;
    }
    sendTurn(r.person, { blob });
}

async function cancelRecording(showHint = false) {
    const r = rec;
    if (!r) return;
    rec = null;
    setMicState(r.person, 'idle');
    await r.handle?.cancel();
    if (showHint) toast(t(settings[r.person].lang, 'nothingHeard'));
}

// ── Rendering ────────────────────────────────────────────────────────────────
function flag(code) {
    return LANGS[code]?.flag ?? '';
}

/**
 * One message as seen by `viewer`: 'a' or 'b' (each sees their own language big),
 * or 'both' (side-by-side layout: translation big, original small).
 */
function bubble(m, viewer) {
    const mine = viewer === 'both' ? m.speaker === 'a' : m.speaker === viewer;
    const uiLang = viewer === 'both' || mine ? m.from : m.to;
    const pending = m.status === 'transcribing' || m.status === 'translating';
    const speakerView = viewer === 'both' || mine;

    const translationBig = viewer === 'both' || !mine;
    const bigText = translationBig ? m.translation : m.original;
    const smallText = translationBig ? m.original : m.translation;
    const bigPlaceholder = translationBig
        ? (m.status === 'transcribing' && !m.original ? t(uiLang, 'listening') : t(uiLang, 'translating'))
        : t(uiLang, 'listening');
    const smallFlag = translationBig ? flag(m.from) : flag(m.to);

    const key = `${viewer}:${m.id}`;
    const isNew = !shown.has(key);
    shown.add(key);
    const el = h('div', {
        class: `bubble${mine ? ' mine' : ''}${pending && bigText ? ' pending' : ''}${isNew ? ' enter' : ''}`,
        'data-id': m.id,
        'data-speaker': m.speaker,
    });

    if (viewer === 'both') el.append(h('div', { class: 'who' }, `${flag(m.from)} → ${flag(m.to)}`));

    if (bigText) el.append(h('div', { class: 'main', lang: translationBig ? m.to : m.from }, bigText));
    else if (m.status !== 'error') el.append(h('div', { class: 'status' }, bigPlaceholder));

    if (smallText) el.append(h('div', { class: 'sub', lang: translationBig ? m.from : m.to }, `${smallFlag} ${smallText}`));

    if (m.status === 'error') {
        const reason = m.error === 'interrupted' ? t(uiLang, 'interrupted') : m.error || t(uiLang, 'error');
        el.append(h('div', { class: 'status error' }, reason));
        if (speakerView && (blobs.has(m.id) || m.original)) {
            el.append(h('div', { class: 'actions' },
                h('button', {
                    type: 'button',
                    onclick: () => sendTurn(m.speaker, blobs.has(m.id) ? { blob: blobs.get(m.id) } : { text: m.original }, m),
                }, `⟳ ${t(uiLang, 'retry')}`)));
        }
    }

    if (m.check && speakerView) el.append(h('div', { class: 'check', lang: m.from }, `↩ ${m.check}`));

    if (m.status === 'done') {
        const actions = h('div', { class: 'actions' },
            h('button', { type: 'button', title: t(uiLang, 'play'), 'aria-label': t(uiLang, 'play'), onclick: () => speak(m) }, '🔊'));
        if (speakerView) {
            actions.append(h('button', { type: 'button', title: t(uiLang, 'edit'), 'aria-label': t(uiLang, 'edit'), onclick: () => startEdit(m) }, '✎'));
            if (!m.check) {
                actions.append(h('button', { type: 'button', title: t(uiLang, 'check'), 'aria-label': t(uiLang, 'check'), onclick: () => checkMeaning(m) }, '↩'));
            }
        }
        el.append(actions);
    }
    return el;
}

function lists() {
    return [...document.querySelectorAll('.messages')];
}

function scrollToEnd(list) {
    list.scrollTop = list.scrollHeight;
}

function renderMessages() {
    for (const list of lists()) {
        const viewer = list.dataset.viewer;
        const emptyLang = viewer === 'both' ? settings.a.lang : settings[viewer].lang;
        list.replaceChildren(
            ...(messages.length ? messages.map((m) => bubble(m, viewer)) : [h('div', { class: 'empty' }, t(emptyLang, 'empty'))]),
        );
        scrollToEnd(list);
    }
}

function updateMessage(m) {
    for (const list of lists()) {
        const old = list.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
        if (!old) continue;
        const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
        old.replaceWith(bubble(m, list.dataset.viewer));
        if (atEnd) scrollToEnd(list);
    }
}

function startEdit(m) {
    const p = m.speaker;
    editing[p] = m.id;
    openComposer(p, m.original);
}

function openComposer(p, text = '') {
    const form = $(`.person-controls[data-person="${p}"] .composer`);
    form.classList.remove('hidden');
    const input = $('input', form);
    if (text) input.value = text;
    input.focus();
}

function personControls(p) {
    const s = settings[p];
    const input = h('input', {
        class: 'text-input', type: 'text', lang: s.lang, placeholder: t(s.lang, 'typeHere'),
        autocomplete: 'off', enterkeyhint: 'send', maxlength: '2000',
    });
    const composer = h('form', {
        class: 'composer hidden',
        onsubmit: (e) => {
            e.preventDefault();
            const text = input.value.trim();
            if (!text) return;
            input.value = '';
            const msg = editing[p] ? messages.find((m) => m.id === editing[p]) : null;
            editing[p] = null;
            sendTurn(p, { text }, msg ?? undefined);
        },
    }, input, h('button', { class: 'send', type: 'submit' }, '➤'));

    const kbd = h('button', {
        class: 'icon-btn', type: 'button', title: t(s.lang, 'keyboard'), 'aria-label': t(s.lang, 'keyboard'),
        onclick: () => {
            if (composer.classList.contains('hidden')) openComposer(p);
            else {
                composer.classList.add('hidden');
                editing[p] = null;
            }
        },
    }, '⌨');

    const auto = h('button', {
        class: 'icon-btn', type: 'button', title: t(s.lang, 'readAloud'), 'aria-label': t(s.lang, 'readAloud'),
        'aria-pressed': String(s.autoRead),
        onclick: () => {
            s.autoRead = !s.autoRead;
            auto.setAttribute('aria-pressed', String(s.autoRead));
            auto.textContent = s.autoRead ? '🔊' : '🔇';
            saveSettings();
            unlockAudio();
        },
    }, s.autoRead ? '🔊' : '🔇');

    const mic = h('button', { class: 'mic', type: 'button', 'aria-label': t(s.lang, 'hold') }, '🎙');
    mic.addEventListener('pointerdown', (e) => {
        mic.setPointerCapture?.(e.pointerId);
        onMicDown(p, e);
    });
    mic.addEventListener('pointerup', () => onMicUp(p));
    mic.addEventListener('pointercancel', () => onMicUp(p));
    mic.addEventListener('contextmenu', (e) => e.preventDefault());
    mic.addEventListener('keydown', (e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) onMicDown(p, e);
    });
    mic.addEventListener('keyup', (e) => {
        if (e.key === ' ' || e.key === 'Enter') onMicUp(p);
    });

    return h('div', { class: 'person-controls', 'data-person': p },
        composer,
        h('div', { class: 'control-row' },
            h('div', { class: 'spacer' }, kbd, auto),
            mic,
            h('span', { class: 'hint' }, t(s.lang, 'hold')),
            h('span', { class: 'label' }, `${flag(s.lang)} ${LANGS[s.lang]?.native ?? ''}`),
        ),
    );
}

function midbar() {
    const { a, b } = settings;
    return h('div', { class: 'midbar' },
        h('button', { class: 'icon-btn', type: 'button', title: 'Settings', 'aria-label': 'Settings', onclick: showSetup }, '⚙'),
        h('div', { class: 'langs' }, `${flag(a.lang)} ${LANGS[a.lang]?.native} ⇄ ${flag(b.lang)} ${LANGS[b.lang]?.native}`),
        h('button', {
            class: 'icon-btn', type: 'button', title: 'Switch layout', 'aria-label': 'Switch layout',
            onclick: () => {
                settings.layout = settings.layout === 'face' ? 'side' : 'face';
                saveSettings();
                buildConvo();
            },
        }, settings.layout === 'face' ? '⇆' : '⇅'),
        h('button', {
            class: 'icon-btn', type: 'button', title: 'Clear conversation', 'aria-label': 'Clear conversation',
            onclick: () => {
                if (!messages.length || !confirm('Clear the conversation?')) return;
                messages = [];
                blobs.clear();
                ttsUrls.clear();
                saveMessages();
                renderMessages();
            },
        }, '🗑'),
    );
}

function buildConvo() {
    if (rec) cancelRecording();
    const convo = $('#convo');
    convo.className = `layout-${settings.layout}`;
    const list = (viewer) => h('div', { class: 'messages', 'data-viewer': viewer, 'aria-live': 'polite' });

    if (settings.layout === 'face') {
        convo.replaceChildren(
            h('section', { class: 'pane', 'data-person': 'b', lang: settings.b.lang }, list('b'), personControls('b')),
            midbar(),
            h('section', { class: 'pane', 'data-person': 'a', lang: settings.a.lang }, list('a'), personControls('a')),
        );
    } else {
        convo.replaceChildren(
            midbar(),
            h('section', { class: 'pane' }, list('both')),
            h('div', { class: 'controls-row' }, personControls('b'), personControls('a')),
        );
    }
    renderMessages();
}

// ── Screens ──────────────────────────────────────────────────────────────────
function show(id) {
    for (const s of ['gate', 'setup', 'convo']) $(`#${s}`).classList.toggle('hidden', s !== id);
    if (id === 'convo') keepAwake();
}

function showGate() {
    if (rec) cancelRecording();
    show('gate');
    $('#gateCode').focus();
}

function showSetup() {
    if (rec) cancelRecording();
    renderSetup();
    show('setup');
}

function renderSetup() {
    for (const p of ['a', 'b']) {
        const box = $(`.person-setup[data-person="${p}"]`);
        const langBox = $('[data-role="lang"]', box);
        langBox.replaceChildren(
            ...Object.entries(LANGS).map(([code, l]) =>
                h('button', {
                    class: 'choice', type: 'button', 'aria-pressed': String(settings[p].lang === code),
                    onclick: () => {
                        const o = other(p);
                        if (settings[o].lang === code) settings[o].lang = settings[p].lang; // swap instead of a same-language pair
                        settings[p].lang = code;
                        renderSetup();
                    },
                }, h('span', { class: 'flag' }, l.flag), `${l.native}`, l.native !== l.name ? h('span', { class: 'hint-text', style: 'margin:0 0 0 auto' }, l.name) : null),
            ),
        );
        const genderBox = $('[data-role="gender"]', box);
        genderBox.replaceChildren(
            ...[['', '—'], ['m', '♂ Man'], ['f', '♀ Woman']].map(([g, label]) =>
                h('button', {
                    class: 'choice small', type: 'button', 'aria-pressed': String(settings[p].gender === g),
                    onclick: () => {
                        settings[p].gender = g;
                        renderSetup();
                    },
                }, label),
            ),
        );
    }
    for (const btn of document.querySelectorAll('#layoutChoices [data-layout]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.layout === settings.layout));
    }
}

$('#layoutChoices').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-layout]');
    if (!btn) return;
    settings.layout = btn.dataset.layout;
    renderSetup();
});

$('#startBtn').addEventListener('click', () => {
    saveSettings();
    buildConvo();
    show('convo');
});

$('#gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('#gateCode').value.trim();
    accessCode = code;
    const res = await fetch('/api/session', { headers: { 'x-access-code': code } }).catch(() => null);
    if (res?.ok) {
        store.set('hh.code', code);
        $('#gateError').textContent = '';
        enterApp();
    } else {
        $('#gateError').textContent = res?.status === 401 ? 'Wrong code' : 'Cannot reach the server';
    }
});

async function keepAwake() {
    try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
            wakeLock = await navigator.wakeLock.request('screen');
            wakeLock.addEventListener('release', () => (wakeLock = null));
        }
    } catch { /* not supported or refused: fine */ }
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        if (!$('#convo').classList.contains('hidden')) keepAwake();
    } else {
        if (rec) cancelRecording();
        releaseStream(); // don't keep the mic open in the background
    }
});

function enterApp() {
    if (savedSettings || $('#convo').childElementCount) {
        buildConvo();
        show('convo');
    } else {
        showSetup();
    }
}

async function boot() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    const cfg = await fetch('/api/config').then((r) => r.json()).catch(() => null);
    if (!cfg) {
        document.body.append(h('p', { class: 'empty', style: 'padding-top:40vh' }, 'Cannot reach the server.'));
        return;
    }
    LANGS = cfg.langs;
    if (cfg.authRequired) {
        const ok = accessCode && (await fetch('/api/session', { headers: { 'x-access-code': accessCode } }).then((r) => r.ok).catch(() => false));
        if (!ok) return showGate();
    }
    enterApp();
}

boot();
