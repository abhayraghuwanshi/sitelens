// Where everybody stands. The same picture for the same numbers, every time: nothing here is random.
// One figure is one counted person, so exactly `n` are drawn, nobody through anybody else, none cut off.
import { LONG, POSES, SHORT, SUN, THINGS, person, thing } from './figures.js';

export const LAYERS = ['shadow', 'shoes', 'coat', 'fresh', 'head', 'freshHead'];
const ROWS_UP_TO = 12; // more than this is a crowd
const MOST = 240; // past this nobody can count them, so nothing is drawn rather than fewer
const ONE = { size: 34, height: 124 }; // somebody alone, no larger or taller than this
const LOOSE = 3.3; // room for each in a row, in sizes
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
  if (art?.kind === 'thing' && THINGS.includes(art.thing)) return { n, fresh: 0, thing: art.thing, fill: +art.fill || 0, dark: !!art.dark };
  return null;
}

// How many will be drawn; 0 when it is nothing we can draw.
export const drawn = (art) => read(art)?.n || 0;

// How far a figure of size 1 reaches from its feet: [left, up, right, down].
function reach(draw, dirs) {
  const boxes = dirs.map((dir) => draw({ x: 0, y: 0, s: 1, dir }).box);
  return [0, 1, 2, 3].map((i) => Math.max(...boxes.map((b) => (i < 2 ? -b[i] : b[i]))));
}

// How wide the strip is that somebody and their shadow take, in sizes, and how far the shadow goes.
const STRIP = { '': [1.36, 1], up: [1.65, 1.13], both: [1.95, 1.13], star: [2.25, 1.36] };
// All shadows lie the same way, so two people are apart when their strips are: side by side, or end to end.
const [SX, SY] = [Math.cos(SUN), Math.sin(SUN)];
const apart = (a, b, wide, long) => Math.abs((b.y - a.y) * SX - (b.x - a.x) * SY) >= wide || Math.abs((b.x - a.x) * SX + (b.y - a.y) * SY) >= long;

// Rows as even as can be, the longer ones first: 10 in 3 rows is 4, 3, 3.
const split = (n, rows) => Array.from({ length: rows }, (_, i) => Math.floor(n / rows) + (i < n % rows ? 1 : 0));

// How many rows, how large, and how far apart in each.
function plan({ n, pose, thing: what }, width, [left, , right]) {
  const across = left + right;
  if (!what && n <= ROWS_UP_TO) {
    const rows = n > 10 ? 3 : n > 4 ? 2 : 1;
    const steps = Math.ceil(n / rows) - 1 + (rows > 1 ? LEAN : 0);
    return { rows: split(n, rows), lean: LEAN, s: Math.min(rows > 2 ? 23 : 28 - rows, width / (across + LOOSE * steps)), widest: 4.2 };
  }
  // On a narrow phone they are a little smaller, so the crowd doesn't grow twice as tall.
  const s = what ? Math.min(Math.max(14, 26 - n / 1.4), width / across) : Math.max(10, (20.5 - n / 8) * Math.min(1, Math.sqrt(width / 362)));
  const room = what ? across + .35 : pose ? 2.9 : 2.6;
  const most = Math.max(1, Math.floor((width / s - across) / room + .5));
  return { rows: split(n, Math.ceil(n / most)), lean: .5, s, widest: what ? room * 1.4 : 6, filled: !what };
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
function loosen(spots, { pose, crowd, long }, s, [left, up, right, down], width, height, roll) {
  const [strip, tip] = STRIP[pose];
  const far = (crowd ? 1.1 : .3) * s;
  for (const me of spots) {
    for (let tries = 0; tries < 10; tries++) {
      const to = { x: me.x + (roll() - .5) * far, y: me.y + (roll() - .5) * far };
      const inside = to.x >= left * s && to.x <= width - right * s && to.y >= up * s && to.y <= height - down * s;
      if (!inside || spots.some((q) => q !== me && !apart(to, q, strip * s, (.75 + tip * long) * s))) continue;
      Object.assign(me, to);
      break;
    }
  }
}

function paint(figures, fresh) {
  const layers = Object.fromEntries(LAYERS.map((k) => [k, '']));
  figures.forEach((figure, i) => {
    layers.shadow += figure.shadow || '';
    layers.shoes += figure.shoes || '';
    layers[i < fresh ? 'fresh' : 'coat'] += figure.coat;
    layers[i < fresh ? 'freshHead' : 'head'] += figure.head || '';
  });
  return layers;
}

// One alone is only as wide as it is drawn: the card decides where it goes.
function alone(draw, art, width) {
  const dir = art.pose === 'up' ? 26 : 16;
  const [left, up, right, down] = reach(draw, [dir]);
  const s = Math.min(ONE.size, ONE.height / (up + down), width / (left + right));
  return { one: true, n: 1, width: Math.ceil((left + right) * s), height: Math.ceil((up + down) * s), layers: paint([draw({ x: left * s, y: up * s, s, dir })], art.fresh) };
}

// { one, n, width, height, layers: { shadow, shoes, coat, fresh, head, freshHead } }, or null for nothing.
export function layout(given, width) {
  const art = read(given);
  if (!art || !(width > 0)) return null;
  const crowd = art.n > ROWS_UP_TO;
  const long = crowd ? SHORT : LONG;
  const draw = (at) => (art.thing ? thing({ ...at, ...art }) : person({ ...at, pose: art.pose, long, small: crowd && !art.pose }));
  if (art.n === 1) return alone(draw, art, width);
  const far = reach(draw, art.thing ? [0] : [-6, 14, 34]);
  const how = plan(art, width, far);
  const { s } = how;
  const spots = places(how, width, far);
  const height = Math.ceil(spots.at(-1).y + far[3] * s);
  const roll = dice(art.n * 7 + POSES.indexOf(art.pose));
  if (!art.thing) loosen(spots, { ...art, crowd, long }, s, far, width, height, roll);
  const figures = spots.map((at) => draw({ ...at, s, dir: 14 + (roll() - .5) * 40 }));
  return { one: false, n: figures.length, width, height, layers: paint(figures, art.fresh) };
}
