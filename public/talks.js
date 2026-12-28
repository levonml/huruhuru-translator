// Saved talks of the private translator. They live only on this device (localStorage).
import { t, store, flag, native, h, toast } from './common.js';

const INDEX = 'hh.talks'; // [{id, startedAt, from, to, count, title}], newest first
const MAX_TALKS = 10;
const keyOf = (id) => `hh.talk.${id}`;

export const newTalk = (id, to) => ({ id, startedAt: Date.now(), to, items: [] });
export const listTalks = () => store.get(INDEX, []);
export const loadTalk = (id) => store.get(keyOf(id), null);

export function deleteTalk(id) {
    store.remove(keyOf(id));
    store.set(INDEX, listTalks().filter((x) => x.id !== id));
}

/**
 * Save a talk: {id, startedAt, to, items: [{id, ts, lang, original, translation}]}.
 * Makes room by dropping the oldest talks. Returns false if the device has no space left.
 */
export function saveTalk(talk) {
    const others = listTalks().filter((x) => x.id !== talk.id);
    for (const old of others.splice(MAX_TALKS - 1)) store.remove(keyOf(old.id));
    while (!store.set(keyOf(talk.id), talk)) {
        const oldest = others.pop();
        if (!oldest) return false;
        store.remove(keyOf(oldest.id));
    }
    const first = talk.items[0];
    const entry = {
        id: talk.id, startedAt: talk.startedAt, from: first?.lang, to: talk.to,
        count: talk.items.length, title: (first?.translation || first?.original || '').slice(0, 80),
    };
    return store.set(INDEX, [entry, ...others]);
}

const pad = (n) => String(n).padStart(2, '0');
const time = (ts) => `${pad(new Date(ts).getHours())}:${pad(new Date(ts).getMinutes())}`;
const day = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** The talk as plain text: translation first, original underneath. */
export function talkText(talk) {
    const from = [...new Set(talk.items.map((i) => i.lang))].filter((l) => l !== talk.to).map(native).join(', ');
    const head = `HuRuHuRu · ${day(talk.startedAt)} ${time(talk.startedAt)}${from ? ` · ${from} → ${native(talk.to)}` : ''}`;
    const lines = talk.items.map((i) => `[${time(i.ts)}] ${[i.translation, i.original].filter(Boolean).join('\n        ')}`);
    return [head, ...lines].join('\n\n') + '\n';
}

function download(talk) {
    const url = URL.createObjectURL(new Blob([talkText(talk)], { type: 'text/plain;charset=utf-8' }));
    const a = h('a', { href: url, download: `talk-${day(talk.startedAt)}-${time(talk.startedAt).replace(':', '')}.txt` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function copy(talk, lang) {
    try {
        await navigator.clipboard.writeText(talkText(talk));
        toast(t(lang, 'textCopied'));
    } catch {
        toast(t(lang, 'error'));
    }
}

/** Show a talk with copy and download buttons. `onDelete` adds a delete button. */
export function openTalk(talk, lang, { onDelete } = {}) {
    const close = () => overlay.remove();
    const overlay = h('div', { class: 'overlay', onclick: (e) => e.target === overlay && close() },
        h('div', { class: 'card talk', role: 'dialog', 'aria-label': t(lang, 'modeSolo') },
            h('button', { class: 'icon-btn close', type: 'button', 'aria-label': '✕', onclick: close }, '✕'),
            h('div', { class: 'field-label' }, `${day(talk.startedAt)} ${time(talk.startedAt)}`),
            h('div', { class: 'talk-text' }, ...talk.items.map((i) =>
                h('p', {},
                    h('span', { lang: i.translation ? talk.to : i.lang }, i.translation || i.original),
                    i.translation ? h('small', { lang: i.lang }, `${flag(i.lang)} ${i.original}`) : null))),
            h('div', { class: 'invite-actions' },
                h('button', { class: 'primary', type: 'button', onclick: () => download(talk) }, `⬇ ${t(lang, 'download')}`),
                h('button', { class: 'secondary', type: 'button', onclick: () => copy(talk, lang) }, t(lang, 'copyText')),
                onDelete
                    ? h('button', {
                        class: 'secondary danger', type: 'button',
                        onclick: () => {
                            if (!confirm(t(lang, 'deleteTalkConfirm'))) return;
                            deleteTalk(talk.id);
                            close();
                            onDelete();
                        },
                    }, t(lang, 'delete'))
                    : null)));
    document.body.append(overlay);
}

/** Fill `root` with the list of saved talks (nothing if there are none). */
export function renderTalkList(root, lang) {
    const talks = listTalks();
    root.classList.toggle('hidden', !talks.length);
    root.replaceChildren(
        h('div', { class: 'field-label' }, t(lang, 'savedTalks')),
        ...talks.map((x) => h('button', {
            class: 'talk-row', type: 'button',
            onclick: () => {
                const talk = loadTalk(x.id);
                if (talk) openTalk(talk, lang, { onDelete: () => renderTalkList(root, lang) });
            },
        }, h('b', {}, x.title), h('small', {}, `${day(x.startedAt)} ${time(x.startedAt)} · ${flag(x.from)} → ${flag(x.to)}`))));
}
