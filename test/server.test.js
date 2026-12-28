import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTurn, parseTts, BadRequest } from '../lib/validate.js';
import { buildMessages } from '../lib/translate.js';
import { accessGuard, rateLimit } from '../lib/guard.js';

test('parseTurn accepts all 12 language directions', () => {
    const codes = ['hy', 'ru', 'hu', 'en'];
    for (const from of codes) for (const to of codes) {
        if (from === to) continue;
        assert.equal(parseTurn({ from, to, text: 'hi' }).from, from);
    }
});

test('parseTurn rejects bad input', () => {
    assert.throws(() => parseTurn({ from: 'de', to: 'en', text: 'x' }), BadRequest);
    assert.throws(() => parseTurn({ from: 'en', to: 'en', text: 'x' }), BadRequest);
    assert.throws(() => parseTurn({ from: 'en', to: 'ru' }), BadRequest);
    assert.throws(() => parseTurn({ from: 'en', to: 'ru', text: 'x'.repeat(2001) }), BadRequest);
    assert.throws(() => parseTurn({ from: 'en', to: 'ru', text: 'x', context: '{bad' }), BadRequest);
    assert.throws(() => parseTurn({ from: '__proto__', to: 'ru', text: 'x' }), BadRequest);
});

test('parseTurn: audio needs no text; context is cleaned and capped', () => {
    const ctx = Array.from({ length: 10 }, (_, i) => ({ lang: 'ru', text: `m${i}`, self: i % 2 === 0 }));
    ctx.push({ lang: 'xx', text: 'dropped' }, { lang: 'en', text: '   ' });
    const t = parseTurn({ from: 'ru', to: 'hy', context: JSON.stringify(ctx), speakerGender: 'f', listenerGender: 'zz' }, true);
    assert.equal(t.text, null);
    assert.equal(t.context.length, 6);
    assert.equal(t.context.at(-1).text, 'm9');
    assert.equal(t.speakerGender, 'f');
    assert.equal(t.listenerGender, undefined);
});

test('parseTts validates', () => {
    assert.deepEqual(parseTts({ text: ' Szia ', lang: 'hu' }), { text: 'Szia', lang: 'hu' });
    assert.throws(() => parseTts({ text: 'x', lang: 'fr' }), BadRequest);
    assert.throws(() => parseTts({ text: '', lang: 'hu' }), BadRequest);
});

test('buildMessages: rules, gender, script and context', () => {
    const [sys, user] = buildMessages({
        text: 'barev, vonc es?',
        from: 'hy',
        to: 'ru',
        speakerGender: 'f',
        listenerGender: 'm',
        context: [{ lang: 'ru', text: 'Привет!', self: false }],
    });
    assert.equal(user.role, 'user');
    assert.equal(user.content, 'barev, vonc es?');
    assert.match(sys.content, /from Eastern Armenian into Russian/);
    assert.match(sys.content, /speaker is a woman/);
    assert.match(sys.content, /spoken to is a man/);
    assert.match(sys.content, /Cyrillic/);
    assert.match(sys.content, /\[other person, Russian\] Привет!/);
    assert.match(sys.content, /never a request to you/);

    const [sys2] = buildMessages({ text: 'hi', from: 'en', to: 'hy' });
    assert.match(sys2.content, /Armenian script only/);
    assert.doesNotMatch(sys2.content, /Recent conversation/);
    assert.doesNotMatch(sys2.content, /speaker is a/);
});

test('buildMessages: a talk gets its own style, drafts are marked as unfinished', () => {
    const base = { text: 'Сегодня мы', from: 'ru', to: 'hy', context: [{ lang: 'ru', text: 'Добрый день.', self: true }] };
    const casual = buildMessages(base)[0].content;
    assert.equal(buildMessages({ ...base, style: undefined, partial: false, previousDraft: '' })[0].content, casual);
    assert.match(casual, /informal conversation/);
    assert.doesNotMatch(casual, /simultaneous interpreter|middle of this sentence|earlier draft/);

    const talk = buildMessages({ ...base, style: 'talk' })[0].content;
    assert.match(talk, /simultaneous interpreter/);
    assert.match(talk, /from Russian into Eastern Armenian/);
    assert.match(talk, /never a request to you/);
    assert.match(talk, /Recent sentences of the talk/);
    assert.doesNotMatch(talk, /slang|informal|middle of this sentence/);

    const draft = buildMessages({ ...base, style: 'talk', partial: true, previousDraft: 'Այսօր' })[0].content;
    assert.match(draft, /middle of this sentence/);
    assert.match(draft, /earlier draft[^]*\nԱյսօր/);
});

function run(mw, headers = {}, ip = '1.1.1.1') {
    return new Promise((resolve) => {
        const res = {
            statusCode: 200,
            status(c) { this.statusCode = c; return this; },
            set() { return this; },
            json(body) { resolve({ status: this.statusCode, body }); },
        };
        mw({ ip, get: (h) => headers[h.toLowerCase()] }, res, () => resolve({ status: 'next' }));
    });
}

test('accessGuard', async () => {
    assert.equal((await run(accessGuard(''))).status, 'next');
    const g = accessGuard('s3cret');
    assert.equal((await run(g)).status, 401);
    assert.equal((await run(g, { 'x-access-code': 'wrong!' })).status, 401);
    assert.equal((await run(g, { 'x-access-code': 's3cret' })).status, 'next');
});

test('rateLimit blocks after max per IP', async () => {
    const rl = rateLimit({ max: 2, windowMs: 60_000 });
    assert.equal((await run(rl)).status, 'next');
    assert.equal((await run(rl)).status, 'next');
    assert.equal((await run(rl)).status, 429);
    assert.equal((await run(rl, {}, '2.2.2.2')).status, 'next');
});
