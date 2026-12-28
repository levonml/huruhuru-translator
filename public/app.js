// Entry point: pick a mode (one phone / room / live captions / private translator), access code, join links.
import {
    cfg, $, h, show, applyI18n, uiLang, setUiLang, checkAccessCode, hasAccessCode, getAccessCode, setAuthHandler, t,
} from './common.js';
import { enterPhone } from './phone.js';
import { startCreate, startJoin, resumeRoom, hasRoomSession } from './room.js';

// ── Access code ──────────────────────────────────────────────────────────────
let gateNext = null;

function showGate(next) {
    gateNext = next;
    applyI18n($('#gate'), uiLang());
    $('#gateError').textContent = '';
    show('gate');
    $('#gateCode').focus();
}

/** Run `next` once the access code (if the server wants one) is known to be valid. */
async function ensureAccess(next) {
    if (!cfg.authRequired) return next();
    if (hasAccessCode() && (await checkAccessCode(getAccessCode())) === 200) return next();
    showGate(next);
}

setAuthHandler(() => showGate(showModes));

$('#gateForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const status = await checkAccessCode($('#gateCode').value.trim());
    if (status === 200) {
        $('#gateCode').value = '';
        (gateNext || showModes)();
    } else {
        $('#gateError').textContent = t(uiLang(), status === 401 ? 'wrongCode' : 'cannotReach');
    }
});
$('#gateBack').addEventListener('click', () => showModes());

// ── Mode screen ──────────────────────────────────────────────────────────────
function showModes() {
    const lang = uiLang();
    const root = $('#modes');
    applyI18n(root, lang);
    root.setAttribute('lang', lang);
    $('#uiLangs').replaceChildren(
        ...Object.entries(cfg.langs).map(([code, l]) =>
            h('button', {
                class: 'ui-lang', type: 'button', 'aria-pressed': String(code === lang), title: l.native, 'aria-label': l.native,
                onclick: () => {
                    setUiLang(code);
                    showModes();
                },
            }, l.flag)),
    );
    show('modes');
}

const MODES = {
    phone: () => enterPhone(showModes),
    room: () => startCreate('chat', showModes),
    live: () => startCreate('live', showModes),
    solo: () => startCreate('solo', showModes),
};

$('#modes').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (btn) ensureAccess(MODES[btn.dataset.mode]);
});

$('#joinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('#joinCode').value.replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (code.length === 6) startJoin(code, showModes);
});

// ── Start ────────────────────────────────────────────────────────────────────
async function boot() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    const config = await fetch('/api/config').then((r) => r.json()).catch(() => null);
    if (!config) {
        document.body.append(h('p', { class: 'empty', style: 'padding-top:40vh' }, t(uiLang(), 'cannotReach')));
        return;
    }
    Object.assign(cfg, config);

    // Room links work without the access code: the room code is the invitation.
    const params = new URLSearchParams(location.search);
    const room = (params.get('room') || '').toUpperCase();
    const join = (params.get('join') || '').toUpperCase();
    if (room && hasRoomSession(room)) return resumeRoom(room, showModes);
    if (join || room) return startJoin(join || room, showModes);
    showModes();
}

boot();
