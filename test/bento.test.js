import test from 'node:test';
import assert from 'node:assert/strict';
import { layout } from '../web/src/components/bento-layout.js';

const tiles = (n) => Array.from({ length: n }, (_, i) => ({ key: i, main: {}, facts: Array(i % 4).fill({}), ...(i === 1 ? { status: { text: 'Paused' } } : {}) }));

// What the browser does with `grid-auto-flow: dense`: each tile takes the first place it fits.
function gaps(list, columns) {
  const taken = new Set();
  for (const { wide } of list) {
    const span = wide.includes('all') ? columns : wide.includes(columns) ? 2 : 1;
    for (let at = 0; ; at++) {
      const cells = Array.from({ length: span }, (_, i) => at + i);
      if ((at % columns) + span > columns || cells.some((c) => taken.has(c))) continue;
      cells.forEach((c) => taken.add(c));
      break;
    }
  }
  return Math.ceil((Math.max(...taken) + 1) / columns) * columns - taken.size;
}

test('any number of tiles fills its rows, in three columns and in two', () => {
  for (let n = 1; n <= 14; n++) {
    const list = layout(tiles(n));
    assert.equal(list.length, n);
    assert.deepEqual([gaps(list, 3), gaps(list, 2)], [0, 0], `${n} tiles`);
  }
});

test('what needs a look comes first, and the fullest tile is the wide one', () => {
  const list = layout(tiles(5));
  assert.equal(list[0].tile.key, 1);
  assert.deepEqual(list.filter((x) => x.wide.includes(3)).map((x) => x.tile.key), [3]);
});
