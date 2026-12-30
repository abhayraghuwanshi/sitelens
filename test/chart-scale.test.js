import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitted, niceMax } from '../web/src/charts/scale.js';

test('a total that creeps up gets even steps around it', () => {
  assert.deepEqual(fitted([91, 98, 104, 111]), { min: 90, max: 120, ticks: [90, 100, 110, 120] });
  assert.deepEqual(fitted([33, 36, 41]).ticks, [30, 35, 40, 45]);
  const flat = fitted([64, 64, 64]);
  assert.ok(flat.min <= 64 && flat.max >= 64 && flat.ticks.every(Number.isInteger));
});

test('numbers near zero keep a scale from zero', () => {
  assert.equal(fitted([0, 4, 9]), null);
  assert.equal(fitted([3, 40]), null);
  assert.equal(fitted([]), null);
  assert.equal(niceMax(21), 25);
});
