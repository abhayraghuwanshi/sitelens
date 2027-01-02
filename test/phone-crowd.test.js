import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POSES, THINGS, person, thing } from '../web/src/components/crowd/figures.js';
import { LAYERS, layout } from '../web/src/components/crowd/crowd.js';

const WIDTHS = [260, 320, 362, 400];
const people = (n, more = {}) => ({ kind: 'people', n, fresh: 0, pose: '', each: 1, ...more });
const one = (name, more = {}) => ({ kind: 'thing', thing: name, n: 1, fill: 0.5, dark: false, ...more });
const BODY = { large: 8, small: 6 }; // paths in one person's shadow; a bun or long hair is one more
const subpaths = (d) => d.match(/M[^M]*/g) || [];
const count = (d) => subpaths(d).length;

// A closed path as points close together, so shapes can be compared.
function outline(d) {
  const points = [];
  let at = [0, 0];
  for (const [, letter, rest] of d.matchAll(/([MLQAZ])([^MLQAZ]*)/g)) {
    const v = rest.trim().split(/[ ,]+/).filter(Boolean).map(Number);
    const from = at;
    const along = (steps, spot) => { for (let i = 1; i <= steps; i++) points.push(spot(i / steps)); at = points.at(-1); };
    if (letter === 'M') { at = v; points.push(v); }
    if (letter === 'L') for (let i = 0; i < v.length; i += 2) { const a = at; along(6, (t) => [a[0] + (v[i] - a[0]) * t, a[1] + (v[i + 1] - a[1]) * t]); }
    if (letter === 'Q') for (let i = 0; i < v.length; i += 4) { const a = at; along(5, (t) => [0, 1].map((k) => (1 - t) ** 2 * a[k] + 2 * t * (1 - t) * v[i + k] + t * t * v[i + 2 + k])); }
    if (letter === 'A') {
      // Always half an oval: it starts and ends at the two ends of its first axis.
      const [, rv, , , way, x, y] = v;
      const mid = [(from[0] + x) / 2, (from[1] + y) / 2];
      const a = [from[0] - mid[0], from[1] - mid[1]];
      const long = Math.hypot(...a) || 1;
      const b = [(-a[1] / long) * rv, (a[0] / long) * rv].map((q) => (way ? q : -q));
      along(10, (t) => [0, 1].map((k) => mid[k] + a[k] * Math.cos(Math.PI * t) + b[k] * Math.sin(Math.PI * t)));
    }
  }
  return points;
}
const inside = ([x, y], shape) => {
  let odd = false;
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const [a, b] = [shape[i], shape[j]];
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
  }
  return odd;
};

// Each figure of a picture again, as its outlines: legs, coat (and star), head. Shadows lie on the
// ground, so one may fall behind the next person's feet.
function figures(art, width) {
  const { layers, n } = layout(art, width);
  const parts = [layers.legs, layers.fresh + layers.coat, layers.head].map(subpaths);
  return Array.from({ length: n }, (_, i) => parts.flatMap((all) => all.slice((i * all.length) / n, ((i + 1) * all.length) / n)).map(outline));
}

// Only figures whose boxes meet need a closer look.
const boxOf = (shapes) => { const p = shapes.flat(); const [x, y] = [p.map((q) => q[0]), p.map((q) => q[1])]; return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
const meet = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

function good(d, name) {
  assert.ok(!/NaN|undefined|Infinity/.test(d), `${name} has a broken number`);
  for (const p of subpaths(d)) assert.ok(p.endsWith('Z'), `${name} has an open path`);
}

test('exactly as many people as counted, and exactly the new ones in yellow', () => {
  for (const n of [1, 2, 3, 4, 5, 7, 8, 9, 11, 12, 13, 28, 47, 60]) {
    for (const fresh of [0, 1, Math.floor(n / 2), n]) {
      for (const width of WIDTHS) {
        const { layers } = layout(people(n, { fresh }), width);
        const least = n * BODY[n > 12 ? 'small' : 'large'];
        assert.ok(count(layers.shadow) >= least && count(layers.shadow) <= least + n);
        assert.equal(count(layers.head), n > 12 ? n : n * 3, 'a face, and two hands when they are large enough to see');
        assert.deepEqual([count(layers.fresh), count(layers.coat)], [Math.min(fresh, n) * 3, (n - Math.min(fresh, n)) * 3]);
      }
    }
  }
});

test('the same numbers always give the same picture', () => {
  for (const art of [people(8, { fresh: 6 }), people(60), one('coin', { n: 14 })]) assert.deepEqual(layout(art, 362), layout({ ...art }, 362));
  const shadows = (fresh) => layout(people(8, { fresh }), 362).layers.shadow;
  assert.equal(shadows(0), shadows(6), 'a new coat moves nobody');
});

test('one at a time, they are the same drawing, and a crowd comes in as one', () => {
  for (const art of [people(1, { fresh: 1 }), people(6, { fresh: 2, pose: 'star' }), people(12), one('house')]) {
    const { layers, each, n } = layout(art, 362);
    assert.equal(each.length, n);
    for (const k of LAYERS) assert.equal(each.map((e) => e.layers[k]).join(''), layers[k]);
  }
  assert.deepEqual(layout(people(13), 362).each, []);
});

test('nobody is cut off, at any width', () => {
  const arts = [...POSES.flatMap((pose) => [1, 2, 4, 5, 8, 12, 13, 28, 60].map((n) => people(n, { pose }))), ...THINGS.flatMap((t) => [one(t), one(t, { n: 9 })])];
  for (const art of arts) {
    for (const width of WIDTHS) {
      const drawn = layout(art, width);
      assert.ok(drawn.width <= width);
      for (const [x, y] of LAYERS.flatMap((k) => subpaths(drawn.layers[k]).flatMap(outline))) {
        assert.ok(x >= -0.2 && x <= drawn.width + 0.2 && y >= -0.2 && y <= drawn.height + 0.2, `${JSON.stringify(art)} at ${width}: ${x}, ${y} outside ${drawn.width} by ${drawn.height}`);
      }
    }
  }
});

test('nobody stands through anybody else', () => {
  for (const pose of POSES) {
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 17, 28, 41, 60]) {
      for (const width of WIDTHS) {
        const all = figures(people(n, { pose, fresh: 3 }), width);
        const boxes = all.map(boxOf);
        all.forEach((a, i) => all.forEach((b, j) => {
          if (i === j || !meet(boxes[i], boxes[j])) return;
          const hit = a.some((shape) => shape.some((point) => b.some((other) => inside(point, other))));
          assert.ok(!hit, `${n} ${pose || 'plain'} at ${width}: ${i} and ${j} touch`);
        }));
      }
    }
  }
});

test('every pose and every thing is closed paths with real numbers', () => {
  for (const pose of POSES) for (const sway of [-1, 0, 1]) for (const [k, d] of Object.entries(person({ x: 40, y: 90, s: 24, pose, sway }))) if (k !== 'box') { assert.ok(d); good(d, `${pose} ${k}`); }
  for (const name of THINGS) {
    for (const more of [{}, { dark: true }, { fill: 0 }, { fill: 1 }, { fill: 7 }, { fill: NaN }]) {
      const { box, ...layers } = thing({ thing: name, x: 40, y: 90, s: 24, ...more });
      assert.ok((layers.thing || layers.head) && box.every(Number.isFinite), name);
      for (const [k, d] of Object.entries(layers)) good(d, `${name} ${k}`);
    }
  }
});

test('one alone is as wide as it is drawn; more than one fills the width', () => {
  for (const art of [people(1), people(1, { pose: 'up' }), one('house')]) {
    const drawn = layout(art, 362);
    assert.equal(drawn.one, true);
    assert.ok(drawn.width < 160 && drawn.height <= 125, `${drawn.width}`);
    assert.deepEqual(layout(art, 400), drawn);
  }
  assert.equal(layout(people(2), 362).one, false);
  assert.equal(layout(people(2), 362).width, 362);
});

test('what can’t be drawn honestly is not drawn', () => {
  for (const art of [null, undefined, {}, { kind: 'robot', n: 3 }, people(0), people(-4), people(NaN), people('many'), people(5000), people(Infinity), one('spaceship'), one('constructor')]) assert.equal(layout(art, 362), null);
  for (const width of [0, -10, NaN, undefined]) assert.equal(layout(people(3), width), null);
  const odd = layout(people('8', { fresh: 99, pose: 'dance' }), 362);
  assert.deepEqual([count(odd.layers.head), count(odd.layers.fresh), odd.layers.coat], [24, 24, '']);
  assert.equal(count(layout(people(3, { fresh: -2 }), 362).layers.head), 9);
  assert.equal(count(layout(people(240), 260).layers.head), 240);
});
