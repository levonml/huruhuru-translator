// "Room", "Live captions" and "Private translator" modes, connected over a WebSocket.
// A private translator is a room for one: same connection, but drafts while speaking and no invitations.
import {
    t, store, flag, native, $, h, toast, show, api, jsonBody, AuthError,
    createSpeaker, unlockAudio, applyI18n, langButtons, genderButtons, setUiLang, uiLang,
} from './common.js';
import { createMic } from './mic.js';
import { extFor, releaseStream } from './recorder.js';
import { startPcmStream } from './live-audio.js';
import { newTalk, loadTalk, saveTalk, openTalk, renderTalkList } from './talks.js';

const COLORS = ['#4facfe', '#ffb86b', '#7bffd4', '#f093fb', '#ffe66d', '#a29bfe', '#ff8a80', '#80d8ff'];

const R = {
    code: null, type: null, me: null, people: [], msgs: [], byId: new Map(), pendingIds: new Set(),
    live: { running: false, lang: null, partial: '', draft: '' }, speakerLang: null,
    talk: null, saveFailed: false, // private translator: the text saved on this device
    ws: null, joined: false, leaving: false, retries: 0, pcm: null, justCreated: false,
    autoRead: store.get('hh.autoRead', false),
};
const shown = new Set();
let profile = store.get('hh.profile', { name: '', lang: uiLang(), gender: '' });
let goBack = () => {};
let profileAction = null;

const roomKey = (code) => `hh.room.${code}`;
const L = () => profile.lang; // rooms are shown in the reader's own language
const send = (m) => R.ws?.readyState === 1 && R.ws.send(JSON.stringify(m));
const colorFor = (id = '') => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];

const speaker = createSpeaker((text, lang) =>
    fetch(`/api/rooms/${R.code}/tts`, jsonBody({ text, lang }, { 'x-room-token': R.me?.token || '' })),
);

export const hasRoomSession = (code) => Boolean(store.get(roomKey(code), null)?.token);

// ── Entry points ─────────────────────────────────────────────────────────────
const CREATE = {
    chat: { title: 'modeRoom', submit: 'createRoom' },
    live: { title: 'modeLive', submit: 'startLive' },
    solo: { title: 'modeSolo', submit: 'continue', solo: true },
};

/** Create a room (chat, live captions or private translator), after asking the host's language. */
export function startCreate(type, onBack) {
    goBack = onBack;
    showProfile({
        ...CREATE[type],
        async onSubmit() {
            try {
                const res = await api('/api/rooms', jsonBody({ type }));
                const j = await res.json();
                if (!res.ok) throw new Error(j.error);
                const talkId = type === 'solo' ? `${j.code}-${Date.now()}` : undefined;
                store.set(roomKey(j.code), { hostKey: j.hostKey, talkId });
                R.justCreated = type !== 'solo';
                enterRoom(j.code);
            } catch (err) {
                if (!(err instanceof AuthError)) toast(err.message || t(L(), 'error'));
            }
        },
    });
}

/** Opened a join link or typed a code. */
export function startJoin(code, onBack) {
    goBack = onBack;
    showProfile({ title: 'joinRoom', sub: code, submit: 'join', onSubmit: () => enterRoom(code) });
}

/** Reload while in a room: go straight back in. */
export function resumeRoom(code, onBack) {
    goBack = onBack;
    enterRoom(code);
}

// ── Profile screen (my language, name, gender) ───────────────────────────────
function showProfile(action) {
    profileAction = action;
    $('#profileName').value = profile.name;
    renderProfile();
    show('profile');
}

function renderProfile() {
    const root = $('#profile');
    const lang = profile.lang;
    applyI18n(root, lang);
    $('#profileTitle').textContent = t(lang, profileAction.title);
    $('#profileSub').textContent = profileAction.sub ?? '';
    $('#profileSub').classList.toggle('hidden', !profileAction.sub);
    $('#profileLangs').replaceChildren(...langButtons(profile.lang, (code) => {
        profile.lang = code;
        setUiLang(code);
        renderProfile();
    }));
    $('#profileGender').replaceChildren(...genderButtons(lang, profile.gender, (g) => {
        profile.gender = g;
        renderProfile();
    }));
    $('#profileSubmit').textContent = t(lang, profileAction.submit);
    for (const el of root.querySelectorAll('[data-people-only]')) el.classList.toggle('hidden', Boolean(profileAction.solo));
    if (profileAction.solo) renderTalkList($('#savedTalks'), lang);
    else $('#savedTalks').classList.add('hidden');
}

$('#profileForm').addEventListener('submit', (e) => {
    e.preventDefault();
    profile.name = $('#profileName').value.trim().slice(0, 30);
    store.set('hh.profile', profile);
    unlockAudio();
    profileAction?.onSubmit();
});
$('#profileBack').addEventListener('click', () => {
    history.replaceState(null, '', '/');
    goBack();
});

// ── Connection ───────────────────────────────────────────────────────────────
function enterRoom(code) {
    const { talkId } = store.get(roomKey(code), {});
    Object.assign(R, {
        talk: talkId ? loadTalk(talkId) ?? newTalk(talkId, profile.lang) : null, saveFailed: false,
        code, type: null, me: null, people: [], msgs: [], byId: new Map(), pendingIds: new Set(),
        live: { running: false, lang: null, partial: '', draft: '' }, joined: false, leaving: false, retries: 0,
    });
    history.replaceState(null, '', `?room=${code}`);
    buildRoom();
    show('room');
    connect();
}

function connect() {
    const saved = store.get(roomKey(R.code), {});
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.binaryType = 'arraybuffer';
    R.ws = ws;
    ws.onopen = () =>
        ws.send(JSON.stringify({
            type: 'join', code: R.code, token: saved.token, hostKey: saved.hostKey,
            name: profile.name, lang: profile.lang, gender: profile.gender,
        }));
    // Nothing that arrives after leaving counts any more.
    ws.onmessage = (e) => R.ws === ws && !R.leaving && onEvent(JSON.parse(e.data));
    ws.onclose = () => {
        if (R.ws !== ws || R.leaving) return;
        R.joined = false;
        renderStatus();
        const delay = Math.min(10_000, 500 * 2 ** R.retries++);
        setTimeout(() => R.ws === ws && !R.leaving && connect(), delay);
    };
}

function onEvent(e) {
    switch (e.type) {
        case 'joined': {
            R.joined = true;
            R.retries = 0;
            R.me = e.you;
            R.type = e.room.type;
            store.set(roomKey(R.code), { ...store.get(roomKey(R.code), {}), token: e.you.token });
            R.people = e.people;
            R.msgs = e.messages.map((m) => ({ ...m, live: {} }));
            if (R.talk) restoreTalk();
            R.byId = new Map(R.msgs.map((m) => [m.id, m]));
            R.live = { ...e.live, draft: '' };
            R.speakerLang ??= e.live.lang || store.get('hh.liveLang', null) || defaultSpeakerLang();
            buildRoom();
            // Host was streaming when the connection dropped: carry on.
            if (R.pcm && R.me.host && !R.live.running) send({ type: 'live-start', lang: R.speakerLang });
            // The page was reloaded, so this microphone is off: don't claim to be listening.
            if (R.talk && !R.pcm && R.live.running) send({ type: 'live-stop' });
            if (R.justCreated) {
                R.justCreated = false;
                showInvite();
            }
            return;
        }
        case 'people':
            R.people = e.people;
            renderHead();
            renderStatus();
            return;
        case 'msg':
            return upsert(e.msg);
        case 'msg-delta': {
            const m = R.byId.get(e.id);
            if (!m) return;
            if (e.field === 'original') m.original += e.delta;
            else m.live[e.lang] = (m.live[e.lang] || '') + e.delta;
            return updateBubble(m);
        }
        case 'live':
            R.live.running = e.running;
            R.live.lang = e.lang;
            if (e.running) R.speakerLang = e.lang;
            else {
                R.live.partial = R.live.draft = '';
                if (R.me?.host) stopCapture();
                if (e.reason === 'time-limit') toast(t(L(), R.talk ? 'soloTimeLimit' : 'liveTimeLimit'));
                else if (e.reason && e.reason !== 'stopped') toast(t(L(), R.talk ? 'soloStopped' : 'liveStopped'));
            }
            renderFoot();
            renderPartial();
            renderStatus();
            return;
        case 'live-partial':
            R.live.partial = e.text;
            return renderPartial();
        case 'live-draft':
            R.live.draft = e.text;
            return renderPartial();
        case 'error':
            return onError(e.code);
    }
}

function onError(code) {
    if (code === 'room-not-found' || code === 'room-closed' || code === 'room-full') {
        toast(t(L(), R.talk ? 'soloEnded' : code === 'room-full' ? 'roomFull' : 'roomGone'));
        store.remove(roomKey(R.code));
        exitRoom();
    } else if (code === 'too-many-requests') toast(t(L(), 'error'));
    else console.warn('room error', code);
}

function defaultSpeakerLang() {
    return ['ru', 'en', 'hy', 'hu'].find((l) => l !== profile.lang);
}

function exitRoom() {
    if (R.talk) keepUnfinished();
    R.leaving = true;
    R.ws?.close();
    stopCapture();
    mic.cancel();
    speaker.stop();
    releaseStream();
    history.replaceState(null, '', '/');
    goBack();
}

function leave() {
    // The private translator keeps its text, so it only asks while it is listening.
    if (R.talk ? R.pcm && !confirm(t(L(), 'soloLeave')) : !confirm(t(L(), 'leaveConfirm'))) return;
    send({ type: 'leave' });
    store.remove(roomKey(R.code));
    exitRoom();
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && R.code && !R.leaving) mic.cancel();
});

// ── Private translator: text saved on this device ───────────────────────────
/** After joining: show what is already saved, plus anything the server finished meanwhile. */
function restoreTalk() {
    const fromServer = new Set(R.msgs.map((m) => m.id));
    for (const m of R.msgs) remember(m);
    const saved = R.talk.items.filter((i) => !fromServer.has(i.id)).map((i) => ({
        id: i.id, by: R.me.id, name: '', kind: 'live', lang: i.lang, original: i.original,
        translations: i.translation ? { [R.talk.to]: i.translation } : {}, status: 'done', ts: i.ts, live: {},
    }));
    R.msgs = [...saved, ...R.msgs].sort((a, b) => a.ts - b.ts);
    if (R.talk.items.length) storeTalk();
}

function remember(m) {
    const v = view(m);
    const item = { id: m.id, ts: m.ts, lang: m.lang, original: m.original, translation: v.same ? '' : v.big };
    const at = R.talk.items.findIndex((i) => i.id === m.id);
    if (at < 0) R.talk.items.push(item);
    else if (item.translation || v.same) R.talk.items[at] = item;
}

function storeTalk() {
    const ok = saveTalk(R.talk);
    if (!ok && !R.saveFailed) toast(t(L(), 'storageFull'));
    R.saveFailed = !ok;
}

/** Leaving mid-sentence: keep the last words too. */
function keepUnfinished() {
    for (const m of R.msgs) if (m.status !== 'done') remember(m);
    if (R.live.partial) {
        const same = R.live.lang === L();
        R.talk.items.push({
            id: `last-${Date.now()}`, ts: Date.now(), lang: R.live.lang,
            original: R.live.partial, translation: same ? '' : R.live.draft,
        });
    }
    if (R.talk.items.length) storeTalk();
}

// ── Messages ─────────────────────────────────────────────────────────────────
function upsert(msg) {
    let m = R.byId.get(msg.id);
    if (m) Object.assign(m, msg, { live: {} });
    else {
        m = { ...msg, live: {} };
        if (R.talk) {
            // The sentence that was being drafted is now this message.
            m.draft = R.live.draft;
            R.live.draft = R.live.partial = '';
        }
        R.msgs.push(m);
        R.byId.set(m.id, m);
    }
    const mine = m.kind === 'chat' && m.by === R.me?.id;
    if (m.status === 'empty') {
        R.msgs = R.msgs.filter((x) => x !== m);
        R.byId.delete(m.id);
        $(`#room [data-id="${CSS.escape(m.id)}"]`)?.remove();
        if (mine) toast(t(L(), 'nothingHeard'));
        return;
    }
    if (m.status !== 'done') R.pendingIds.add(m.id);
    else if (R.pendingIds.delete(m.id) && !mine && R.autoRead) {
        // Only new messages are read aloud, not history or catch-up translations.
        const v = view(m);
        if (v.big) speaker.enqueue(v.big, v.bigLang, undefined, { maxWaiting: R.talk ? 3 : 0 });
    }
    if (R.talk) {
        remember(m);
        storeTalk();
    }
    if ($(`#room [data-id="${CSS.escape(m.id)}"]`)) updateBubble(m);
    else appendBubble(m);
    if (R.talk) renderPartial();
}

/** What I see of a message: my language big. */
function view(m) {
    const my = L();
    const mine = m.kind === 'chat' && m.by === R.me?.id;
    const same = m.lang === my;
    let translated = m.translations?.[my] ?? m.live[my] ?? '';
    // Keep the draft on screen until the final translation has caught up with it.
    if (m.draft && m.translations?.[my] == null && translated.length < m.draft.length) translated = m.draft;
    const big = mine || same ? m.original : translated;
    return { mine, same, big, bigLang: mine || same ? m.lang : my };
}

function bubble(m) {
    const my = L();
    const v = view(m);
    const pending = m.status === 'transcribing' || m.status === 'translating';
    const isNew = !shown.has(m.id) && !m.draft; // a draft was already on screen
    shown.add(m.id);
    const el = h('div', {
        class: `bubble${v.mine ? ' mine' : ''}${m.kind === 'live' ? ' caption' : ''}${pending && v.big ? ' pending' : ''}${isNew ? ' enter' : ''}`,
        'data-id': m.id,
        style: `--speaker: ${colorFor(m.by)}`,
    });
    if (!v.mine && m.kind === 'chat') el.append(h('div', { class: 'who' }, `${flag(m.lang)} ${m.name || native(m.lang)}`));

    if (v.big) el.append(h('div', { class: 'main', lang: v.bigLang }, v.big));
    else if (m.status !== 'error') el.append(h('div', { class: 'status' }, t(my, m.status === 'transcribing' ? 'listening' : 'translating')));

    if (v.mine) {
        for (const [lang, text] of Object.entries({ ...m.live, ...m.translations })) {
            if (text) el.append(h('div', { class: 'sub', lang }, `${flag(lang)} ${text}`));
        }
    } else if (!v.same && m.original) {
        el.append(h('div', { class: 'sub', lang: m.lang }, `${flag(m.lang)} ${m.original}`));
    }

    if (m.status === 'error') el.append(h('div', { class: 'status error' }, t(my, 'error')));
    if (m.status === 'done' && v.big && !v.mine) {
        el.append(h('div', { class: 'actions' },
            h('button', {
                type: 'button', title: t(my, 'play'), 'aria-label': t(my, 'play'),
                onclick: () => speaker.play(v.big, v.bigLang, () => toast(t(my, 'error'))),
            }, '🔊')));
    }
    return el;
}

function list() {
    return $('#room .messages');
}

function nearEnd(el) {
    return el.scrollHeight - el.scrollTop - el.clientHeight < 80;
}

function renderMessages() {
    const el = list();
    if (!el) return;
    el.replaceChildren(...R.msgs.map(bubble));
    el.scrollTop = el.scrollHeight;
}

function appendBubble(m) {
    const el = list();
    if (!el) return;
    const atEnd = nearEnd(el);
    el.insertBefore(bubble(m), el.querySelector('.draft'));
    if (atEnd || (m.kind === 'chat' && m.by === R.me?.id)) el.scrollTop = el.scrollHeight;
}

function updateBubble(m) {
    const el = list();
    const old = el?.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
    if (!old) return;
    const atEnd = nearEnd(el);
    old.replaceWith(bubble(m));
    if (atEnd) el.scrollTop = el.scrollHeight;
}

// ── Layout ───────────────────────────────────────────────────────────────────
function buildRoom() {
    const root = $('#room');
    root.className = `room-${R.type || 'loading'}`;
    root.setAttribute('lang', L());
    root.replaceChildren(
        h('header', { class: 'room-head' }),
        h('div', { class: 'room-status hidden' }),
        h('div', { class: 'messages', 'aria-live': 'polite' }),
        h('div', { class: 'live-partial hidden' }),
        h('footer', { class: 'room-foot' }),
    );
    renderHead();
    renderMessages();
    renderPartial();
    renderFoot();
    renderStatus();
}

function renderHead() {
    const head = $('#room .room-head');
    if (!head) return;
    const my = L();
    if (R.talk) {
        head.replaceChildren(
            h('button', { class: 'icon-btn', type: 'button', title: t(my, 'back'), 'aria-label': t(my, 'back'), onclick: leave }, '←'),
            h('div', { class: 'room-title grow' }, h('b', {}, t(my, 'modeSolo'))),
            h('button', { class: 'invite-btn', type: 'button', onclick: exportTalk }, `⬇ ${t(my, 'saveText')}`),
        );
        return;
    }
    const title = R.type === 'live' ? t(my, 'modeLive') : t(my, 'modeRoom');
    head.replaceChildren(
        h('button', { class: 'icon-btn', type: 'button', title: t(my, 'leave'), 'aria-label': t(my, 'leave'), onclick: leave }, '←'),
        h('div', { class: 'room-title' }, h('b', {}, title), h('span', { class: 'code' }, R.code)),
        h('div', { class: 'people-chips', title: t(my, 'people') },
            ...R.people.map((p) => h('span', {
                class: `chip${p.online ? '' : ' offline'}${p.id === R.me?.id ? ' me' : ''}`,
                title: `${p.name || native(p.lang)}${p.id === R.me?.id ? ` (${t(my, 'you')})` : ''}`,
                style: `--speaker: ${colorFor(p.id)}`,
            }, flag(p.lang)))),
        h('button', { class: 'invite-btn', type: 'button', onclick: showInvite }, `▦ ${t(my, 'invite')}`),
    );
}

function renderStatus() {
    const el = $('#room .room-status');
    if (!el) return;
    const my = L();
    let text = '';
    if (!R.joined) text = R.me ? t(my, 'reconnecting') : '…';
    else if (R.type === 'chat' && R.people.length < 2) text = t(my, 'waitingOthers');
    else if (R.type !== 'chat' && !R.live.running) text = R.me?.host ? t(my, 'liveIdleHost') : t(my, 'liveWaiting');
    el.textContent = text;
    el.classList.toggle('hidden', !text);
}

function exportTalk() {
    if (R.talk.items.length) openTalk(R.talk, L());
    else toast(t(L(), 'nothingToSave'));
}

/** Private translator: the sentence being spoken, as the last bubble. It becomes a normal one when finished. */
function renderDraft() {
    const el = list();
    if (!el) return;
    const atEnd = nearEnd(el);
    let box = el.querySelector('.draft');
    if (!R.live.running) return box?.remove();
    if (!box) {
        box = h('div', { class: 'bubble caption draft', 'aria-live': 'off' });
        el.append(box);
    }
    const { lang, partial, draft } = R.live;
    const same = lang === L();
    const big = same ? partial : draft;
    box.replaceChildren(
        big ? h('div', { class: 'main', lang: L() }, big) : '',
        !same && partial ? h('div', { class: 'sub', lang }, `${flag(lang)} ${partial}`) : '',
        !big && !partial ? h('div', { class: 'status' }, h('span', { class: 'dot' }), t(L(), 'listening')) : '',
    );
    if (atEnd) el.scrollTop = el.scrollHeight;
}

function renderPartial() {
    if (R.talk) return renderDraft();
    const el = $('#room .live-partial');
    if (!el) return;
    const show = R.type === 'live' && R.live.running;
    el.classList.toggle('hidden', !show);
    if (show) {
        el.replaceChildren(
            h('span', { class: 'dot' }),
            R.live.partial ? `${flag(R.live.lang)} ${R.live.partial}` : t(L(), 'listening'),
        );
    }
}

function autoReadButton() {
    const my = L();
    const btn = h('button', {
        class: 'icon-btn', type: 'button', title: t(my, 'readAloud'), 'aria-label': t(my, 'readAloud'),
        'aria-pressed': String(R.autoRead),
        onclick: () => {
            R.autoRead = !R.autoRead;
            store.set('hh.autoRead', R.autoRead);
            btn.setAttribute('aria-pressed', String(R.autoRead));
            btn.textContent = R.autoRead ? '🔊' : '🔇';
            unlockAudio();
            if (!R.autoRead) speaker.stop();
        },
    }, R.autoRead ? '🔊' : '🔇');
    return btn;
}

function renderFoot() {
    const foot = $('#room .room-foot');
    if (!foot) return;
    const my = L();
    if (!R.type) return foot.replaceChildren();

    if (R.type === 'chat') {
        const input = h('input', {
            class: 'text-input', type: 'text', lang: my, placeholder: t(my, 'typeHere'),
            autocomplete: 'off', enterkeyhint: 'send', maxlength: '2000',
        });
        const composer = h('form', {
            class: 'composer hidden',
            onsubmit: (e) => {
                e.preventDefault();
                const text = input.value.trim();
                if (!text) return;
                input.value = '';
                sendTurn({ text });
            },
        }, input, h('button', { class: 'send', type: 'submit' }, '➤'));
        const kbd = h('button', {
            class: 'icon-btn', type: 'button', title: t(my, 'keyboard'), 'aria-label': t(my, 'keyboard'),
            onclick: () => {
                composer.classList.toggle('hidden');
                if (!composer.classList.contains('hidden')) input.focus();
            },
        }, '⌨');
        const micBtn = h('button', { class: 'mic', type: 'button', 'aria-label': t(my, 'hold') }, '🎙');
        mic.bind(micBtn, 'me');
        foot.replaceChildren(h('div', { class: 'person-controls', style: `--accent: ${colorFor(R.me?.id)}` },
            composer,
            h('div', { class: 'control-row' },
                h('div', { class: 'spacer' }, kbd, autoReadButton()),
                micBtn,
                h('span', { class: 'hint' }, t(my, 'hold')))));
        return;
    }

    // Live captions
    if (!R.me?.host) {
        foot.replaceChildren(h('div', { class: 'live-guest' }, autoReadButton(), h('span', { class: 'hint-text' }, t(my, 'readAloud'))));
        return;
    }
    const capturing = Boolean(R.pcm);
    const el = list();
    const atEnd = el && nearEnd(el);
    foot.replaceChildren(h('div', { class: 'live-controls' },
        h('div', { class: 'field-label' }, t(my, 'speakerLang')),
        h('div', { class: 'choices speaker-langs' },
            ...['hy', 'ru', 'hu', 'en'].map((code) =>
                h('button', {
                    class: 'choice small', type: 'button', 'aria-pressed': String(R.speakerLang === code),
                    onclick: () => pickSpeakerLang(code),
                }, `${flag(code)} ${native(code)}`))),
        h('div', { class: 'live-row' },
            autoReadButton(),
            h('button', {
                class: `live-btn${capturing ? ' on' : ''}`, type: 'button',
                onclick: () => (capturing ? stopLive() : startLive()),
            }, capturing ? `⏹ ${t(my, 'stop')}` : `● ${t(my, 'start')}`)),
        // While listening, the private translator leaves this space to the text.
        R.talk && capturing ? null : h('div', { class: 'hint-text' }, t(my, R.talk ? 'soloHint' : 'liveHint')),
    ));
    if (atEnd) el.scrollTop = el.scrollHeight; // the footer changed height
}

// ── Chat turns ───────────────────────────────────────────────────────────────
async function sendTurn(input) {
    if (!R.me) return;
    const headers = { 'x-room-token': R.me.token };
    try {
        let res;
        if (input.blob) {
            const fd = new FormData();
            fd.append('audio', input.blob, `recording.${extFor(input.blob.type)}`);
            res = await fetch(`/api/rooms/${R.code}/turn`, { method: 'POST', headers, body: fd });
        } else {
            res = await fetch(`/api/rooms/${R.code}/turn`, jsonBody({ text: input.text }, headers));
        }
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    } catch {
        toast(t(L(), 'error'));
    }
}

const mic = createMic({
    onState(_owner, state) {
        const btn = $('#room .mic');
        if (!btn) return;
        btn.classList.toggle('recording', state !== 'idle');
        btn.textContent = state !== 'idle' ? '⏹' : '🎙';
        const hint = $('#room .hint');
        if (hint) hint.textContent = t(L(), state === 'handsfree' ? 'tapToStop' : 'hold');
    },
    onLevel: (_o, v) => $('#room .mic')?.style.setProperty('--level', v.toFixed(2)),
    onRecorded: (_o, blob) => sendTurn({ blob }),
    onNothing: () => toast(t(L(), 'nothingHeard')),
    onDenied: () => toast(t(L(), 'micDenied')),
});

// ── Live captions (host) and private translator ─────────────────────────────
async function startLive() {
    unlockAudio();
    try {
        R.pcm = await startPcmStream({
            onChunk: (buf) => R.joined && R.ws?.readyState === 1 && R.ws.send(buf),
            onLevel: (v) => $('#room .live-btn')?.style.setProperty('--level', v.toFixed(2)),
            distant: Boolean(R.talk),
        });
    } catch {
        return toast(t(L(), 'micDenied'));
    }
    store.set('hh.liveLang', R.speakerLang);
    send({ type: 'live-start', lang: R.speakerLang });
    renderFoot();
}

function stopLive() {
    send({ type: 'live-stop' });
    stopCapture();
}

function stopCapture() {
    if (!R.pcm) return;
    R.pcm.stop();
    R.pcm = null;
    renderFoot();
}

function pickSpeakerLang(code) {
    R.speakerLang = code;
    store.set('hh.liveLang', code);
    if (R.live.running) send({ type: 'live-start', lang: code }); // switches language without stopping
    renderFoot();
}

// ── Invite (QR code + link) ──────────────────────────────────────────────────
function showInvite() {
    const my = L();
    const url = `${location.origin}/?join=${R.code}`;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            toast(t(my, 'copied'));
        } catch {
            prompt(t(my, 'copyLink'), url);
        }
    };
    const overlay = h('div', { class: 'overlay', onclick: (e) => e.target === overlay && overlay.remove() },
        h('div', { class: 'card invite' },
            h('button', { class: 'icon-btn close', type: 'button', 'aria-label': '✕', onclick: () => overlay.remove() }, '✕'),
            h('div', { class: 'title' }, t(my, 'invite')),
            h('img', { class: 'qr', src: `/api/rooms/${R.code}/qr.svg`, alt: url, width: '240', height: '240' }),
            h('div', { class: 'subtitle' }, t(my, 'scanToJoin')),
            h('div', { class: 'room-code' }, R.code),
            h('div', { class: 'invite-link' }, url),
            h('div', { class: 'invite-actions' },
                navigator.share
                    ? h('button', { class: 'primary', type: 'button', onclick: () => navigator.share({ url, title: 'HuRuHuRu' }).catch(() => {}) }, t(my, 'share'))
                    : null,
                h('button', { class: 'secondary', type: 'button', onclick: copy }, t(my, 'copyLink')))));
    document.body.append(overlay);
}
