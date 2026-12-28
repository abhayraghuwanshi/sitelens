import { test } from 'node:test';
import assert from 'node:assert/strict';
import { curve, scaleOf } from '../shared/sitelens/graph.js';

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

test('the smooth line passes through every point and never rises above the highest', () => {
  const pts = [[0, 100], [10, 20], [20, 90], [30, 90], [40, 60]];
  const d = curve(pts);
  assert.ok(!/NaN/.test(d));
  const nums = d.match(/-?[\d.]+/g).map(Number);
  const ys = nums.filter((_, i) => i % 2);
  assert.ok(Math.min(...ys) >= 20 && Math.max(...ys) <= 100);
  for (const [x, y] of pts) assert.ok(nums.some((n, i) => i % 2 === 0 && n === x && nums[i + 1] === y), `${x},${y}`);
});
