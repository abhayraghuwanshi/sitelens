import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedLine } from '../shared/sitelens/feed-line.js';
import { sample, smooth } from '../shared/sitelens/graph.js';

test('a feed graph runs from the first day to the last, with a usual day across it', () => {
  const g = feedLine([0, 5, 10], { usual: 5 });
  assert.match(g.path, /^M0 100C.* 50 50C.* 100 0$/);
  assert.deepEqual([g.heights, g.last, g.usual, g.high, g.sayUsual], [[0, 50, 100], 100, 50, 10, true]);
});

test('an unusually low day keeps the usual line in the picture, and quiet days don’t break it', () => {
  assert.deepEqual([feedLine([20, 24, 0], { usual: 30 }).high, feedLine([20, 24, 0], { usual: 30 }).last], [30, 0]);
  assert.match(feedLine([0, 0], {}).path, /^M0 100C.* 100 100$/);
  assert.equal(feedLine([4, 92], { usual: 4 }).sayUsual, false); // its number would sit on the 0
  assert.equal(feedLine([52, 91], { usual: 90, floor: 40, top: 100 }).last, 85);
});

test('smooth lines never show a value higher or lower than the real ones', () => {
  const days = [[0, 0], [1, 4], [2, 0], [3, 92], [4, 0], [5, 60], [6, 61]];
  assert.ok(sample(days, 400).every(([, y]) => y >= -1e-9 && y <= 92 + 1e-9));
  assert.match(smooth('0,1 2,3 4,1'), /^M0 1C.*4 1$/);
});
