import { test } from 'node:test';
import assert from 'node:assert/strict';
import { direction, landing } from '../web/phone-app/swipe.js';

test('the first few pixels decide: sideways, scrolling, or too early', () => {
  assert.equal(direction(3, 2), '');
  assert.equal(direction(-9, 4), 'x');
  assert.equal(direction(5, 12), 'y');
});

test('a short flick or a long slow drag changes the tab; left is next, right is back', () => {
  assert.equal(landing({ dx: -30, v: -0.6, width: 390 }), 1);
  assert.equal(landing({ dx: 30, v: 0.6, width: 390 }), -1);
  assert.equal(landing({ dx: -130, v: 0, width: 390 }), 1);
});

test('a small nudge falls back, and so does one pulled back at the end', () => {
  assert.equal(landing({ dx: -60, v: -0.05, width: 390 }), 0);
  assert.equal(landing({ dx: -200, v: 0.5, width: 390 }), 0);
  assert.equal(landing({ dx: -8, v: -0.9, width: 390 }), 0);
});
