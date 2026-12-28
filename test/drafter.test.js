import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveDrafter } from '../lib/drafter.js';

/** A drafter with a hand-moved clock and translations that finish when the test says so. */
function setup() {
    let t = 0;
    const calls = [];
    const drafts = [];
    const errors = [];
    const d = new LiveDrafter({
        now: () => t,
        translate: (p) => new Promise((resolve, reject) => calls.push({ ...p, resolve, reject })),
        onDraft: (x) => drafts.push(x),
        onError: (e) => errors.push(e.message),
    });
    const at = (ms) => {
        t = ms;
        d.tick();
    };
    const settle = () => new Promise((r) => setImmediate(r));
    return { d, calls, drafts, errors, at, settle };
}

test('a draft starts after three complete words; the last word may still be growing', () => {
    const { d, calls } = setup();
    d.update('Today');
    d.update('Today we');
    d.update('Today we wi');
    assert.equal(calls.length, 0);
    d.update('Today we will lo');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].text, 'Today we will');
    assert.equal(calls[0].previousDraft, '');
});

test('fewer words are translated after a short wait, including the last one', () => {
    const { d, calls, at } = setup();
    d.update('Good morning');
    at(500);
    assert.equal(calls.length, 0);
    at(799);
    assert.equal(calls.length, 0);
    at(800);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].text, 'Good morning');
    at(5000);
    assert.equal(calls.length, 1); // nothing new to translate
});

test('one request at a time, and the newest text wins', async () => {
    const { d, calls, drafts, at, settle } = setup();
    d.update('one two three four');
    at(1000);
    d.update('one two three four five six seven');
    d.update('one two three four five six seven eight nine ten.');
    assert.equal(calls.length, 1);
    calls[0].resolve('eins zwei drei');
    await settle();
    assert.deepEqual(drafts, ['eins zwei drei']);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].text, 'one two three four five six seven eight nine ten.');
    assert.equal(calls[1].previousDraft, 'eins zwei drei');
});

test('requests keep a minimum distance', async () => {
    const { d, calls, at, settle } = setup();
    d.update('one two three.');
    calls[0].resolve('x');
    await settle();
    at(100);
    d.update('one two three. four five six.');
    assert.equal(calls.length, 1);
    at(599);
    assert.equal(calls.length, 1);
    at(600);
    assert.equal(calls.length, 2);
});

test('reset returns the last draft, aborts the request and ignores its late result', async () => {
    const { d, calls, drafts, at, settle } = setup();
    d.update('one two three.');
    calls[0].resolve('first');
    await settle();
    at(1000);
    d.update('one two three. four five six.');
    assert.equal(calls.length, 2);
    assert.equal(d.reset(), 'first');
    assert.equal(calls[1].signal.aborted, true);
    calls[1].resolve('too late');
    await settle();
    assert.deepEqual(drafts, ['first']);

    // The next sentence starts fresh.
    at(2000);
    d.update('seven eight nine.');
    assert.equal(calls.length, 3);
    assert.equal(calls[2].previousDraft, '');
});

test('a failed draft is reported and the next one still runs', async () => {
    const { d, calls, drafts, errors, at, settle } = setup();
    d.update('one two three.');
    calls[0].reject(new Error('busy'));
    await settle();
    assert.deepEqual(errors, ['busy']);
    at(1000);
    assert.equal(calls.length, 1); // the same text is not tried again
    d.update('one two three. four five six.');
    calls[1].resolve('ok');
    await settle();
    assert.deepEqual(drafts, ['ok']);
});

test('an aborted request is not reported as an error', async () => {
    const { d, calls, errors, settle } = setup();
    d.update('one two three.');
    d.stop();
    calls[0].reject(new Error('aborted'));
    await settle();
    assert.deepEqual(errors, []);
});
