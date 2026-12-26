import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Segmenter } from '../lib/segmenter.js';

function setup(opts = {}) {
    let t = 0;
    const out = { segments: [], partial: '' };
    const s = new Segmenter({
        now: () => t,
        onPartial: (p) => (out.partial = p),
        onSegment: (x) => out.segments.push(x),
        ...opts,
    });
    const at = (ms) => (t = ms);
    return { s, out, at };
}

test('splits when the next sentence starts (Russian, real delta shapes)', () => {
    const { s, out } = setup();
    for (const d of [' Пр', 'ивет', '.', ' Сегодня', ' мы', ' пой', 'дем']) s.push(d);
    assert.deepEqual(out.segments, ['Привет.']);
    assert.equal(out.partial, 'Сегодня мы пойдем');
});

test('Armenian full stop ends a sentence after a short grace period', () => {
    const { s, out, at } = setup();
    at(1000);
    for (const d of [' Բ', 'ար', 'և', '։']) s.push(d);
    at(1100);
    s.tick();
    assert.deepEqual(out.segments, []);
    at(1350);
    s.tick();
    assert.deepEqual(out.segments, ['Բարև։']);
    assert.equal(out.partial, '');
});

test('a pause flushes unfinished text', () => {
    const { s, out, at } = setup();
    at(0);
    s.push(' okay so');
    at(1000);
    s.tick();
    assert.deepEqual(out.segments, []);
    at(1300);
    s.tick();
    assert.deepEqual(out.segments, ['okay so']);
});

test('numbers with decimals are not cut', () => {
    const { s, out } = setup();
    for (const d of [' It costs 3', '.', '5 euros']) s.push(d);
    assert.deepEqual(out.segments, []);
    assert.equal(out.partial, 'It costs 3.5 euros');
});

test('long run-on sentence is cut at a comma, very long one at a space', () => {
    const { s, out, at } = setup({ softMax: 20, hardMax: 60 });
    at(0);
    s.push(' this is a long clause that goes on,');
    at(400);
    s.tick();
    assert.equal(out.segments.length, 1);
    s.push(' ' + 'word '.repeat(20));
    assert.equal(out.segments.length, 2);
    assert.ok(out.segments[1].length <= 60);
});

test('flush emits the rest and empties the partial', () => {
    const { s, out } = setup();
    s.push(' last words');
    s.flush();
    assert.deepEqual(out.segments, ['last words']);
    assert.equal(out.partial, '');
    s.flush();
    assert.equal(out.segments.length, 1);
});
