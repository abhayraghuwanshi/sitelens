// The drawings on Home: people seen from above, and a few things, each with a long winter shadow.
// A person is one path a layer; the shadow says what they do. Pure: numbers in, path strings out,
// plus the box everything fits in: [left, top, right, bottom].
//
// Shapes are written in (u, v), in units of the figure's size: u runs along the shadow
// (or the way a body faces), v across it.

// Low in the south-west, a quarter to three in December.
export const SUN = (303.8 * Math.PI) / 180;
// How long a shadow is, in sizes. A big crowd gets shorter ones, so it stays easy to count.
export const LONG = 3.565;
export const SHORT = 2.6;

const f = (n) => +n.toFixed(1);
const flip = (shape) => shape.map(([u, v]) => [u, -v]);

// Turns (u, v) into the page's points and remembers how far it has been.
function pen({ x = 0, y = 0, s = 1 }, box, turn = SUN, long = 1) {
  const c = Math.cos(turn);
  const d = Math.sin(turn);
  const at = ([u, v]) => {
    const p = [x + (c * u * long - d * v) * s, y + (d * u * long + c * v) * s];
    box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]);
    box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]);
    return p.map(f);
  };
  const oval = (u, v, ru, rv, way = 1) => {
    rect(u - ru, u + ru, v - rv, v + rv).forEach(at);
    const arc = `A${f(ru * s)} ${f(rv * s)} ${f((turn * 180) / Math.PI)} 1 ${way} `;
    return `M${at([u - ru, v])}${arc}${at([u + ru, v])}${arc}${at([u - ru, v])}Z`;
  };
  const shape = (points) => `M${points.map(at).join('L')}Z`;
  const soft = (points) => {
    const p = points.map(at);
    const mid = (a, b) => [f((a[0] + b[0]) / 2), f((a[1] + b[1]) / 2)];
    return `M${mid(p.at(-1), p[0])}${p.map((q, i) => `Q${q} ${mid(q, p[(i + 1) % p.length])}`).join('')}Z`;
  };
  // Drawn one way round it fills, the other way round it lets the light through.
  const fill = (points) => shape(area(points) > 0 ? points : [...points].reverse());
  const hole = (points) => shape(area(points) > 0 ? [...points].reverse() : points);
  return { oval, shape, soft, fill, hole };
}
const area = (p) => p.reduce((sum, [u, v], i) => { const [a, b] = p[(i + 1) % p.length]; return sum + u * b - a * v; }, 0);
const rect = (from, to, left, right) => [[from, left], [to, left], [to, right], [from, right]];
const bend = (a, b, c, d) => Array.from({ length: 11 }, (_, i) => {
  const t = i / 10;
  const m = 1 - t;
  return [0, 1].map((k) => m * m * m * a[k] + 3 * m * m * t * b[k] + 3 * m * t * t * c[k] + t * t * t * d[k]);
});
const nowhere = () => [Infinity, Infinity, -Infinity, -Infinity];

// ---------- people ----------
const LEGS = [[0, -.3], [-.015, -.12], [.44, -.04], [.44, .04], [.07, .13], [.06, .33], [.42, .25]];
const HEAD = [[.835, .12], [.87, .12], [.9, .2], [.95, .21], [.995, .12], [.995, -.12], [.95, -.21], [.9, -.2], [.87, -.12], [.835, -.12]];
const RIGHT = [[.47, .27], [.44, .42], [.46, .52], [.52, .52], [.72, .45], [.8, .36]];
const LEFT = [[.8, -.36], [.72, -.45], [.5, -.56], [.44, -.54], [.44, -.44], [.5, -.27]];
const RAISED = [[.44, .25], [.62, .3], [.71, .42], [.76, .72], [1.05, .95], [1.13, .92], [1.09, .78], [.87, .55], [.84, .4], [.8, .32]];
const HIP = [[.42, -.24]];
const SMALL = [[0, -.3], [0, -.1], [.42, 0], [.07, .14], [.06, .36], [.44, .28], [.78, .44], [.86, .13], [.92, .2], [1, .1], [1, -.1], [.92, -.2], [.86, -.13], [.78, -.44], [.44, -.28]];
const starAt = (long) => Array.from({ length: 10 }, (_, i) => {
  const turn = (i * Math.PI) / 5;
  const r = i % 2 ? .24 : .56;
  return [1.19 + (Math.cos(turn) * r) / long, 1 + Math.sin(turn) * r];
});
export const POSES = ['', 'up', 'both', 'star'];

// `dir` is the way they face, in degrees. `small` is a plainer body, for a crowd.
export function person({ x, y, s, dir = 14, pose = '', long = LONG, small = false }) {
  const box = nowhere();
  const cast = pen({ x, y, s }, box, SUN, long);
  const { oval } = pen({ x, y, s }, box, (dir * Math.PI) / 180);
  if (small) {
    return {
      box,
      shadow: cast.shape(SMALL),
      shoes: oval(-.42, .15, .2, .12) + oval(.46, -.17, .18, .12),
      coat: oval(.2, .52, .24, .13) + oval(-.16, -.54, .24, .13) + oval(0, 0, .33, .61),
      head: oval(.2, 0, .25, .235),
    };
  }
  const left = pose === 'both' ? flip(RAISED).reverse() : LEFT;
  return {
    box,
    shadow: cast.soft([...LEGS, ...(pose ? RAISED : RIGHT), ...HEAD, ...left, ...HIP]) + (pose === 'star' ? cast.fill(starAt(long)) : ''),
    shoes: oval(.34, .13, .17, .085) + oval(-.2, -.13, .17, .085),
    coat: (pose === 'both' ? oval(.42, -.36, .36, .11) : oval(.16, -.47, .2, .1)) + (pose ? oval(.42, .36, .36, .11) : oval(-.13, .47, .2, .1)) + oval(0, 0, .27, .5),
    head: oval(.13, 0, .228, .215),
  };
}

// ---------- things: a thin foot, and a shadow that says what it is ----------
// Each returns the shadow, the foot (coat) and what is inside (head), or what is dark whatever the theme (shoes).
const foot = (p, half) => p.fill(rect(-.17, .03, -half, half));
const DRAW = {
  house(p, { dark }) {
    const holes = [rect(.62, 1.12, -.82, -.36), rect(.62, 1.12, .36, .82), rect(.02, .82, -.2, .2)];
    const wall = p.fill([[0, -1.1], [1.5, -1.1], [1.42, -1.4], [2.62, 0], [2.3, .38], [2.72, .38], [2.72, .72], [2, .72], [1.42, 1.4], [1.5, 1.1], [0, 1.1]]);
    return { shadow: wall + (dark ? '' : holes.map(p.hole).join('')), shoes: dark ? holes.map(p.fill).join('') : '', coat: foot(p, 1.1) };
  },
  jar(p, { fill }) {
    const side = [...bend([0, -.98], [0, -1.12], [.06, -1.16], [.2, -1.16]), ...bend([1.42, -1.16], [1.86, -1.16], [1.74, -.78], [2.08, -.78]), [2.2, -.78]];
    return { shadow: p.fill([...side, ...flip(side).reverse()]) + p.fill(rect(2.27, 2.62, -.94, .94)), head: fill ? p.fill(rect(.03, .1 + 1.42 * fill, -1.02, 1.02)) : '', coat: foot(p, 1.14) };
  },
  // A database: three discs on top of each other, hollow when it is off.
  drum(p, { dark }) {
    const bow = (u, l, m) => bend([u, -l], [u + m, -l * .8], [u + m, l * .8], [u, l]);
    const disc = (from, to, l) => [...bow(from, l, -.32), ...bow(to, l, -.32).reverse()];
    const lid = (l, m) => [...bow(2.31, l, -m), ...bow(2.31, l, m).reverse()];
    const discs = [.3, .97, 1.64].map((u) => p.fill(disc(u, u + .55, 1)) + (dark ? p.hole(disc(u + .12, u + .43, .86)) : ''));
    return { shadow: discs.join('') + p.fill(lid(1, .32)) + (dark ? p.hole(lid(.8, .2)) : ''), coat: foot(p, 1) };
  },
  coin(p, { dark, s }) {
    const sign = [[.42, .55, -.32, .32], [.065, .42, -.32, -.18], [-.065, .065, -.32, .32], [-.42, -.065, .18, .32], [-.55, -.42, -.32, .32], [.55, .76, -.07, .07], [-.76, -.55, -.07, .07]];
    const coin = p.oval(1, 0, 1, 1) + (s < 20 ? '' : sign.map(([a, b, l, r]) => p.hole(rect(1 + a, 1 + b, l, r))).join(''));
    return { [dark ? 'head' : 'shadow']: coin, coat: p.fill(rect(-.12, .12, -.5, .5)) };
  },
  parcel(p) {
    const loop = [...bend([1.78, 0], [2.3, -.02], [3, .35], [2.86, .86]), ...bend([2.86, .86], [2.72, 1.32], [2.05, 1.1], [1.78, .1])];
    const eye = [...bend([2.02, .3], [2.35, .28], [2.72, .5], [2.62, .78]), ...bend([2.62, .78], [2.5, .98], [2.2, .8], [2.02, .3])];
    const bow = p.fill(loop) + p.hole(eye) + p.fill(flip(loop)) + p.hole(flip(eye)) + p.fill(rect(1.78, 2.02, -.18, .18));
    return { shadow: p.fill(rect(0, 1.25, -1.05, 1.05)) + p.hole(rect(.02, 1.23, -.13, .13)) + p.fill(rect(1.33, 1.78, -1.22, 1.22)) + bow, coat: foot(p, 1.05) };
  },
  // A browser window broken in two: the right half has slipped up.
  window(p) {
    const crack = [[0, .42], [.5, -.12], [.82, .3], [1.3, -.34], [1.62, .1], [2.05, -.3]];
    const slip = .2;
    const right = [[0, .58], ...crack.slice(1).map(([u, v]) => [u + slip, v + .16]), [2.05 + slip, 1.75], [0, 1.75]];
    const bar = [[[2.14, -1.75], [2.14, -.34], [2.7, -.62], [2.7, -1.75]], [[2.14 + slip, -.18], [2.7 + slip, -.46], [2.7 + slip, 1.75], [2.14 + slip, 1.75]]];
    const dots = [-1.45, -1.12, -.79].map((v) => p.oval(2.42, v, .11, .11, 0)).join('');
    return { shadow: p.fill([[0, -1.75], ...crack, [2.05, -1.75]]) + p.fill(right) + bar.map(p.fill).join('') + dots, coat: foot(p, 1.75) };
  },
  plug(p) {
    const half = [[0, .12], [1.2, .12], [1.2, .4], [1.6, .85], [2.6, .85], [2.6, .56], [3.5, .56], [3.5, .28], [2.6, .28]];
    const wire = [...bend([.06, 0], [-.55, 0], [-.75, .25], [-.75, .75]), ...bend([-.75, .8], [-.75, 1.3], [-1.15, 1.35], [-1.15, 1.8])];
    const edge = (side) => wire.map(([u, v], i) => {
      const a = wire[Math.max(0, i - 1)];
      const b = wire[Math.min(wire.length - 1, i + 1)];
      const h = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [u - (side * .12 * (b[1] - a[1])) / h, v + (side * .12 * (b[0] - a[0])) / h];
    });
    return { shadow: p.fill([...half, ...flip(half).reverse()]), coat: p.fill([...edge(1), ...edge(-1).reverse()]) };
  },
};
export const THINGS = Object.keys(DRAW);

// `fill` is how full a jar is, 0 to 1. `dark`: no light in the house, a database that is off, a coin that is extra.
export function thing({ thing: name, x, y, s, fill = 0, dark = false }) {
  const box = nowhere();
  return { box, ...DRAW[name](pen({ x, y, s }, box), { s, dark, fill: Math.min(1, Math.max(0, fill || 0)) }) };
}
