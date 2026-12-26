// "One phone" mode: two people share one device (face to face, or side by side).
import {
    t, store, flag, native, $, h, toast, show, api, jsonBody, readNdjson, AuthError,
    createSpeaker, unlockAudio, applyI18n, langButtons, genderButtons, setUiLang, uiLang,
} from './common.js';
import { createMic } from './mic.js';
import { extFor, releaseStream } from './recorder.js';

const MAX_SAVED = 60;

const savedSettings = store.get('hh.settings', null);
const firstLang = uiLang();
const settings = savedSettings ?? {
    a: { lang: firstLang, gender: '', autoRead: false },
    b: { lang: firstLang === 'hu' ? 'hy' : 'hu', gender: '', autoRead: false },
    layout: 'face',
};
let started = Boolean(savedSettings);
let messages = store.get('hh.messages', []).map((m) =>
    m.status === 'done' || m.status === 'error' ? m : { ...m, status: 'error', error: 'interrupted' },
);

const blobs = new Map(); // message id → recording, kept in memory for "retry"
const editing = { a: null, b: null }; // message id being edited per person
const shown = new Set(); // bubbles already on screen, so the entry animation plays only once
const other = (p) => (p === 'a' ? 'b' : 'a');
let goBack = () => {};
let active = false;

const speaker = createSpeaker((text, lang) => api('/api/tts', jsonBody({ text, lang })));

function saveSettings() {
    store.set('hh.settings', settings);
}
function saveMessages() {
    const keep = messages.filter((m) => m.status === 'done' || m.status === 'error').slice(-MAX_SAVED);
    store.set('hh.messages', keep);
}

// ── Entry / exit ─────────────────────────────────────────────────────────────
/** @param {() => void} onBack called when the user wants to change mode */
export function enterPhone(onBack) {
    goBack = onBack;
    active = true;
    if (started) {
        buildConvo();
        show('convo');
    } else {
        showSetup();
    }
}

function leave() {
    mic.cancel();
    speaker.stop();
    releaseStream();
    active = false;
    goBack();
}

document.addEventListener('visibilitychange', () => {
    if (!active || document.visibilityState === 'visible') return;
    mic.cancel();
    releaseStream(); // don't keep the mic open in the background
});

// ── Conversation turns ───────────────────────────────────────────────────────
function contextFor(speakerId, exclude) {
    return messages
        .filter((m) => m.status === 'done' && m !== exclude && m.original)
        .slice(-6)
        .map((m) => ({ lang: m.from, text: m.original, self: m.speaker === speakerId }));
}

async function streamTurn(req, onEvent) {
    const res = await api('/api/turn', req);
    if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `HTTP ${res.status}`);
    }
    await readNdjson(res, onEvent);
}

/**
 * Send one turn (voice or text) and stream the result into a message.
 * @param {'a'|'b'} who
 * @param {{blob?: Blob, text?: string}} input
 * @param {object} [existing] message to redo (edit / retry)
 */
async function sendTurn(who, input, existing) {
    const listener = other(who);
    const from = settings[who].lang;
    const to = settings[listener].lang;
    const context = contextFor(who, existing);

    let msg = existing;
    if (!msg) {
        msg = { id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, speaker: who, ts: Date.now() };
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
    existing ? updateMessage(msg) : renderMessages();

    const fields = {
        from, to,
        context: JSON.stringify(context),
        speakerGender: settings[who].gender,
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
        if (msg.status !== 'done' && msg.status !== 'empty' && msg.status !== 'error') msg.status = 'error';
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

function speak(msg) {
    speaker.play(msg.translation, msg.to, () => toast(t(msg.to, 'error')));
}

// ── Microphone ───────────────────────────────────────────────────────────────
function micEl(p) {
    return $(`#convo .person-controls[data-person="${p}"] .mic`);
}

const mic = createMic({
    onState(p, state) {
        for (const person of ['a', 'b']) {
            const btn = micEl(person);
            if (!btn) continue;
            const isThis = person === p;
            btn.classList.toggle('recording', isThis && state !== 'idle');
            btn.disabled = !isThis && state !== 'idle';
            btn.textContent = isThis && state !== 'idle' ? '⏹' : '🎙';
            const hint = $(`#convo .person-controls[data-person="${person}"] .hint`);
            if (hint) hint.textContent = t(settings[person].lang, isThis && state === 'handsfree' ? 'tapToStop' : 'hold');
        }
    },
    onLevel: (p, v) => micEl(p)?.style.setProperty('--level', v.toFixed(2)),
    onRecorded: (p, blob) => sendTurn(p, { blob }),
    onNothing: (p) => toast(t(settings[p].lang, 'nothingHeard')),
    onDenied: (p) => toast(t(settings[p].lang, 'micDenied')),
});

// ── Rendering ────────────────────────────────────────────────────────────────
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
    return [...document.querySelectorAll('#convo .messages')];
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
    editing[m.speaker] = m.id;
    openComposer(m.speaker, m.original);
}

function openComposer(p, text = '') {
    const form = $(`#convo .person-controls[data-person="${p}"] .composer`);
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

    const micBtn = h('button', { class: 'mic', type: 'button', 'aria-label': t(s.lang, 'hold') }, '🎙');
    mic.bind(micBtn, p);

    return h('div', { class: 'person-controls', 'data-person': p },
        composer,
        h('div', { class: 'control-row' },
            h('div', { class: 'spacer' }, kbd, auto),
            micBtn,
            h('span', { class: 'hint' }, t(s.lang, 'hold')),
            h('span', { class: 'label' }, `${flag(s.lang)} ${native(s.lang)}`),
        ),
    );
}

function midbar() {
    const { a, b } = settings;
    const L = a.lang; // the phone owner's language for the shared buttons
    return h('div', { class: 'midbar' },
        h('button', { class: 'icon-btn', type: 'button', title: t(L, 'changeMode'), 'aria-label': t(L, 'changeMode'), onclick: leave }, '⌂'),
        h('button', { class: 'icon-btn', type: 'button', title: t(L, 'settings'), 'aria-label': t(L, 'settings'), onclick: showSetup }, '⚙'),
        h('div', { class: 'langs' }, `${flag(a.lang)} ${native(a.lang)} ⇄ ${flag(b.lang)} ${native(b.lang)}`),
        h('button', {
            class: 'icon-btn', type: 'button', title: t(L, 'switchLayout'), 'aria-label': t(L, 'switchLayout'),
            onclick: () => {
                settings.layout = settings.layout === 'face' ? 'side' : 'face';
                saveSettings();
                buildConvo();
            },
        }, settings.layout === 'face' ? '⇆' : '⇅'),
        h('button', {
            class: 'icon-btn', type: 'button', title: t(L, 'clear'), 'aria-label': t(L, 'clear'),
            onclick: () => {
                if (!messages.length || !confirm(t(L, 'clearConfirm'))) return;
                messages = [];
                blobs.clear();
                saveMessages();
                renderMessages();
            },
        }, '🗑'),
    );
}

function buildConvo() {
    mic.cancel();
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

// ── Setup screen ─────────────────────────────────────────────────────────────
function showSetup() {
    mic.cancel();
    renderSetup();
    show('setup');
}

function renderSetup() {
    const root = $('#setup');
    applyI18n(root, settings.a.lang);
    for (const p of ['a', 'b']) {
        const box = $(`.person-setup[data-person="${p}"]`, root);
        $('[data-role="lang"]', box).replaceChildren(
            ...langButtons(settings[p].lang, (code) => {
                const o = other(p);
                if (settings[o].lang === code) settings[o].lang = settings[p].lang; // swap instead of a same-language pair
                settings[p].lang = code;
                if (p === 'a') setUiLang(code);
                renderSetup();
            }),
        );
        $('[data-role="gender"]', box).replaceChildren(
            ...genderButtons(settings.a.lang, settings[p].gender, (g) => {
                settings[p].gender = g;
                renderSetup();
            }),
        );
    }
    for (const btn of root.querySelectorAll('[data-layout]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.layout === settings.layout));
    }
}

$('#setup [data-role="layouts"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-layout]');
    if (!btn) return;
    settings.layout = btn.dataset.layout;
    renderSetup();
});

$('#startBtn').addEventListener('click', () => {
    started = true;
    saveSettings();
    buildConvo();
    show('convo');
});

$('#setupBack').addEventListener('click', leave);
