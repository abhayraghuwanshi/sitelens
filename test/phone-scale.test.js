import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scaleOf } from '../web/phone-app/scale.js';

test('the graph scale starts at 0 and covers the highest value in round steps', () => {
  assert.deepEqual(scaleOf(290), [0, 100, 200, 300]);
  assert.deepEqual(scaleOf(102), [0, 50, 100, 150]);
  assert.deepEqual(scaleOf(1000), [0, 250, 500, 750, 1000]);
});

test('counts never get half steps, money may', () => {
  assert.deepEqual(scaleOf(1), [0, 1]);
  assert.deepEqual(scaleOf(3), [0, 1, 2, 3]);
  assert.deepEqual(scaleOf(0), [0, 1]);
  assert.deepEqual(scaleOf(1.8, { money: true }), [0, 0.5, 1, 1.5, 2]);
});

test('any value fits, with one to four steps', () => {
  for (let v = 1; v < 2_000_000; v = Math.ceil(v * 1.07)) {
    const s = scaleOf(v);
    assert.ok(s.at(-1) >= v && s.length >= 2 && s.length <= 5 && s.every(Number.isInteger), `${v}: ${s}`);
  }
});
