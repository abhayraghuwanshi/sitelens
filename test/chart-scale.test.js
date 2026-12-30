import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitted, niceMax } from '../web/src/charts/scale.js';
import { bridged, curve } from '../shared/sitelens/graph.js';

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

test('days without a number are crossed by the same smooth line, drawn apart', () => {
  const [p, day] = [[[0, 9], [30, 7], [40, 4], [50, 5]], [0, 3, 4, 5]];
  const { known, gaps } = bridged(p, (i) => day[i + 1] - day[i] === 1);
  const steps = (d) => d.split(/(?=[MC])/).filter((x) => x[0] === 'C');
  assert.equal(steps(gaps).length, 1);
  assert.deepEqual([...steps(gaps), ...steps(known)], steps(curve(p)));
  assert.deepEqual(bridged([[5, 5]], () => true), { known: '', gaps: '' });
});
