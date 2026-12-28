import { test } from 'node:test';
import assert from 'node:assert/strict';
import { swiped } from '../web/phone-app/swipe.js';

test('a sideways swipe moves one tab; left is next, right is back', () => {
  assert.equal(swiped({ dx: -120, dy: 10, ms: 250 }), 1);
  assert.equal(swiped({ dx: 120, dy: -10, ms: 250 }), -1);
});

test('taps, scrolling and slow drags are not swipes', () => {
  assert.equal(swiped({ dx: -12, dy: 2, ms: 80 }), 0);
  assert.equal(swiped({ dx: -90, dy: 140, ms: 250 }), 0);
  assert.equal(swiped({ dx: -120, dy: 0, ms: 1500 }), 0);
});

test('on the graph, dragging reads values and only a quick flick changes the tab', () => {
  assert.equal(swiped({ dx: -120, dy: 0, ms: 500, graph: true }), 0);
  assert.equal(swiped({ dx: -120, dy: 0, ms: 150, graph: true }), 1);
});
