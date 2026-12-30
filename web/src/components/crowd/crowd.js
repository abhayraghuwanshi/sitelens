// Where everybody stands. The same picture for the same numbers, every time: nothing here is random.
// One figure is one counted person, so exactly `n` are drawn, nobody through anybody else, none cut off.
import { LONG, POSES, SHORT, THINGS, person, thing } from './figures.js';

export const LAYERS = ['shadow', 'legs', 'coat', 'fresh', 'thing', 'shade', 'hair', 'head', 'dark'];
const ROWS_UP_TO = 12; // more than this is a crowd
const MOST = 240; // past this nobody can count them, so nothing is drawn rather than fewer
const ONE = { size: 32, height: 118 }; // somebody alone, no larger or taller than this
// Room for somebody in a row, in sizes. Their shadow falls behind the next one's feet.
const ROOM = { '': 1.75, up: 1.95, both: 2.25, star: 2.2 };
const LEAN = 1 / 3; // how far every second row steps in, in places

// Even numbers from a seed (mulberry32).
function dice(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const whole = (n) => (Number.isFinite(+n) ? Math.floor(+n) : 0);

// What the server sent, made safe. null when there is nothing honest to draw.
function read(art) {
  const n = whole(art?.n ?? 1);
  if (n < 1 || n > MOST) return null;
  if (art?.kind === 'people') return { n, fresh: Math.min(n, Math.max(0, whole(art.fresh))), pose: POSES.includes(art.pose) ? art.pose : '' };
  if (art?.kind === 'thing' && THINGS.includes(art.thing)) return { n, fresh: 0, thing: art.thing, fill: +art.fill || 0, dark: !!art.dark, plain: !!art.plain };
  return null;
}

// How many will be drawn; 0 when it is nothing we can draw.
export const drawn = (art) => read(art)?.n || 0;

// How far a figure of size 1 reaches from its feet: [left, up, right, down].
function reach(draw, sways) {
  const boxes = sways.map((sway) => draw({ x: 0, y: 0, s: 1, sway }).box);
  return [0, 1, 2, 3].map((i) => Math.max(...boxes.map((b) => (i < 2 ? -b[i] : b[i]))));
}

// Two people are apart when one is far enough beside the other, or in another row.
const apart = (a, b, wide, tall) => Math.abs(b.x - a.x) >= wide || Math.abs(b.y - a.y) >= tall;

// Rows as even as can be, the longer ones first: 10 in 3 rows is 4, 3, 3.
const split = (n, rows) => Array.from({ length: rows }, (_, i) => Math.floor(n / rows) + (i < n % rows ? 1 : 0));

// How many rows, how large, and how far apart in each.
function plan({ n, pose, thing: what }, width, [left, , right]) {
  const across = left + right;
  if (!what && n <= ROWS_UP_TO) {
    const rows = n > 8 ? 2 : 1;
    const steps = Math.ceil(n / rows) - 1 + (rows > 1 ? LEAN : 0);
    const room = Math.max(1.95, ROOM[pose] + .1);
    return { rows: split(n, rows), lean: LEAN, s: Math.min(27 - n * .7, width / (across + room * steps)), widest: 2.6 };
  }
  // On a narrow phone they are a little smaller, so the crowd doesn't grow twice as tall.
  const s = what ? Math.min(Math.max(14, 26 - n / 1.4), width / across) : Math.max(10, 20 - n / 6) * Math.min(1, Math.sqrt(width / 362));
  const room = what ? across + .35 : ROOM[pose] + .15;
  const most = Math.max(1, Math.floor((width / s - across) / room + .5));
  return { rows: split(n, Math.ceil(n / most)), lean: .5, s, widest: what ? room * 1.4 : 3, filled: !what };
}

// Everybody's own place first: rows that never touch, every second one stepping in.
// `filled`: a shorter row spreads out over the whole width; otherwise it keeps the first row's places.
function places({ rows, lean, s, widest, filled }, width, [left, up, right, down]) {
  const step = (up + down + .2) * s;
  return rows.flatMap((count, row) => {
    const steps = (filled ? count : rows[0]) - 1 + (rows.length > 1 ? lean : 0);
    const gap = Math.min(widest * s, (width - (left + right) * s) / Math.max(steps, .01));
    return Array.from({ length: count }, (_, i) => ({ x: left * s + (i + (row % 2) * lean) * gap, y: up * s + row * step }));
  });
}

// Then each takes a step or two away, but only to where nobody is and nothing is cut off.
function loosen(spots, s, wide, [left, up, right, down], width, height, roll) {
  const far = .3 * s;
  for (const me of spots) {
    for (let tries = 0; tries < 10; tries++) {
      const to = { x: me.x + (roll() - .5) * far, y: me.y + (roll() - .5) * far };
      const inside = to.x >= left * s && to.x <= width - right * s && to.y >= up * s && to.y <= height - down * s;
      if (!inside || spots.some((q) => q !== me && !apart(to, q, wide * s, (up + down + .06) * s))) continue;
      Object.assign(me, to);
      break;
    }
  }
}

function paint(figures, fresh) {
  const layers = Object.fromEntries(LAYERS.map((k) => [k, '']));
  figures.forEach(({ box, coat = '', ...rest }, i) => {
    layers[i < fresh ? 'fresh' : 'coat'] += coat;
    for (const [k, d] of Object.entries(rest)) layers[k] += d;
  });
  return layers;
}

// Each by themself, so they can come in one after another. Not for a crowd: that comes in as one.
const apiece = (figures, spots, fresh) => (figures.length > ROWS_UP_TO ? [] : figures.map((one, i) => ({ x: spots[i].x, y: spots[i].y, layers: paint([one], i < fresh ? 1 : 0) })));

// One alone is only as wide as it is drawn: the card decides where it goes.
function alone(draw, art, width) {
  const [left, up, right, down] = reach(draw, [0]);
  const s = Math.min(ONE.size, ONE.height / (up + down), width / (left + right));
  const spot = { x: left * s, y: up * s };
  const figures = [draw({ ...spot, s })];
  return { one: true, n: 1, width: Math.ceil((left + right) * s), height: Math.ceil((up + down) * s), layers: paint(figures, art.fresh), each: apiece(figures, [spot], art.fresh) };
}

// { one, n, width, height, layers: { shadow, legs, coat, fresh, … }, each }, or null for nothing.
// `each` is the same drawing one figure at a time, with where its feet are; empty for a crowd.
export function layout(given, width) {
  const art = read(given);
  if (!art || !(width > 0)) return null;
  const draw = (at) => (art.thing ? thing({ ...at, ...art }) : person({ ...at, pose: art.pose, cast: art.n > ROWS_UP_TO ? SHORT : LONG, small: art.n > ROWS_UP_TO }));
  if (art.n === 1) return alone(draw, art, width);
  const far = reach(draw, art.thing ? [0] : [-1, -.75, -.5, -.25, 0, .25, .5, .75, 1]);
  const how = plan(art, width, far);
  const { s } = how;
  const spots = places(how, width, far);
  const height = Math.ceil(spots.at(-1).y + far[3] * s);
  const roll = dice(art.n * 7 + POSES.indexOf(art.pose));
  if (!art.thing) loosen(spots, s, ROOM[art.pose], far, width, height, roll);
  const figures = spots.map((at) => draw({ ...at, s, sway: roll() * 2 - 1 }));
  return { one: false, n: figures.length, width, height, layers: paint(figures, art.fresh), each: apiece(figures, spots, art.fresh) };
}
