// The drawings on Home: people standing in front of you, and a few things, each with a long shadow
// on the ground. By day and by night they are the same; only the light changes (crowd.css). One path a
// layer. Pure: numbers in, path strings out, plus the box everything fits in: [left, top, right, bottom].
//
// Shapes are written in (u, v), in units of the figure's size: u is how far up from the ground,
// v how far to the right.

const UP = -Math.PI / 2;
// Where the shadow of something one size high falls: the sun is low, in front and to the left.
// A big crowd gets shorter ones, so it stays easy to count.
export const LONG = [.66, -.36];
export const SHORT = [.4, -.22];

const f = (n) => +n.toFixed(1);
const flip = (shape) => shape.map(([u, v]) => [u, -v]);

// Turns (u, v) into the page's points and remembers how far it has been. `turn` is the way u goes, or
// for a shadow `cast` says how far it falls to the right and back.
function pen({ x = 0, y = 0, s = 1 }, box, { turn = UP, cast = null } = {}) {
  const [c, d] = cast || [Math.cos(turn), Math.sin(turn)];
  const [e, g] = cast ? [1, 0] : [-d, c];
  const at = ([u, v]) => {
    const p = [x + (c * u + e * v) * s, y + (d * u + g * v) * s];
    box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]);
    box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]);
    return p.map(f);
  };
  const oval = (u, v, ru, rv, way = 1) => {
    // Slanted, an oval is no longer one that SVG can draw by itself.
    if (cast) return soft(Array.from({ length: 12 }, (_, i) => [u + Math.cos((i * Math.PI) / 6) * ru * 1.035, v + Math.sin((i * Math.PI) / 6) * rv * 1.035]), !way);
    rect(u - ru, u + ru, v - rv, v + rv).forEach(at);
    const arc = `A${f(ru * s)} ${f(rv * s)} ${f((turn * 180) / Math.PI)} 1 ${way} `;
    return `M${at([u - ru, v])}${arc}${at([u + ru, v])}${arc}${at([u - ru, v])}Z`;
  };
  const shape = (points) => `M${points.map(at).join('L')}Z`;
  const soft = (points, isHole = false) => {
    const p = (area(points) > 0 !== isHole ? points : [...points].reverse()).map(at);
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
const BODY = [[2.86, 0], [2.8, .3], [2.68, .46], [2.2, .4], [1.8, .35], [1.36, .42], [1.32, 0]];
const COAT = [...BODY, ...flip(BODY.slice(1, -1)).reverse()];
const LEG = [[1.55, .03], [1.55, .38], [.08, .34], [.08, .12]];
const SHOULDER = [2.52, .43];
const STAR = Array.from({ length: 10 }, (_, i) => {
  const turn = (i * Math.PI) / 5;
  const r = i % 2 ? .22 : .52;
  return [4.22 + Math.cos(turn) * r, .98 + Math.sin(turn) * r];
});
export const POSES = ['', 'up', 'both', 'star'];

// `sway`, -1 to 1, makes each a little different: how tall, how the arms hang, how the feet stand.
export function person({ x, y, s: size, sway = 0, pose = '', cast = LONG }) {
  const s = size * (1 + sway * .04);
  const box = nowhere();
  // The same body twice: lying down as a shadow, and standing.
  const body = (options) => {
    const { oval, soft, fill } = pen({ x, y, s }, box, options);
    // From the shoulder to the hand; `side` 1 is on the right.
    const arm = (side, raised) => {
      const [u, v] = raised ? [3.62, .92 + sway * .05] : [1.56, .59 + sway * .07 * side];
      const [a, b] = SHOULDER;
      const long = Math.hypot(u - a, v - b);
      const [du, dv] = [(u - a) / long, (v - b) / long];
      return soft([[-.1, 0], [0, .15], [long / 2, .16], [long, .13], [long + .12, 0], [long, -.13], [long / 2, -.16], [0, -.15]].map(([m, n]) => [a + du * m - dv * n, side * (b + dv * m + du * n)]));
    };
    const leg = LEG.map(([u, v]) => [u, u < 1 ? v + .03 + sway * .04 : v]);
    const foot = .3 + sway * .04;
    return {
      legs: fill(leg) + fill(flip(leg)) + oval(.09, foot, .1, .19) + oval(.09, -foot, .1, .19),
      coat: soft(COAT) + arm(1, pose !== '') + arm(-1, pose === 'both') + (pose === 'star' ? fill(STAR) : ''),
      head: oval(3.2, sway * .03, .37, .33),
    };
  };
  return { box, shadow: Object.values(body({ cast })).join(''), ...body() };
}

// ---------- things ----------
// Each returns what it is (thing), what is inside (head), and what is dark whatever the theme (dark).
// All stand on a thin foot.
const foot = (p, half) => p.fill(rect(-.17, .03, -half, half));
const DRAW = {
  house(p, { dark }) {
    const holes = [rect(.62, 1.12, -.82, -.36), rect(.62, 1.12, .36, .82), rect(.02, .82, -.2, .2)];
    const wall = p.fill([[0, -1.1], [1.5, -1.1], [1.42, -1.4], [2.62, 0], [2.3, .38], [2.72, .38], [2.72, .72], [2, .72], [1.42, 1.4], [1.5, 1.1], [0, 1.1]]);
    return { thing: wall + (dark ? '' : holes.map(p.hole).join('')) + foot(p, 1.1), dark: dark ? holes.map(p.fill).join('') : '' };
  },
  jar(p, { fill }) {
    const side = [...bend([0, -.98], [0, -1.12], [.06, -1.16], [.2, -1.16]), ...bend([1.42, -1.16], [1.86, -1.16], [1.74, -.78], [2.08, -.78]), [2.2, -.78]];
    return { thing: p.fill([...side, ...flip(side).reverse()]) + p.fill(rect(2.27, 2.62, -.94, .94)) + foot(p, 1.14), head: fill ? p.fill(rect(.03, .1 + 1.42 * fill, -1.02, 1.02)) : '' };
  },
  // A database: three discs on top of each other, hollow when it is off.
  drum(p, { dark }) {
    const bow = (u, l, m) => bend([u, -l], [u + m, -l * .8], [u + m, l * .8], [u, l]);
    const disc = (from, to, l) => [...bow(from, l, -.32), ...bow(to, l, -.32).reverse()];
    const lid = (l, m) => [...bow(2.31, l, -m), ...bow(2.31, l, m).reverse()];
    const discs = [.3, .97, 1.64].map((u) => p.fill(disc(u, u + .55, 1)) + (dark ? p.hole(disc(u + .12, u + .43, .86)) : ''));
    return { thing: discs.join('') + p.fill(lid(1, .32)) + (dark ? p.hole(lid(.8, .2)) : '') + foot(p, 1) };
  },
  coin(p, { dark, s }) {
    const sign = [[.42, .55, -.32, .32], [.065, .42, -.32, -.18], [-.065, .065, -.32, .32], [-.42, -.065, .18, .32], [-.55, -.42, -.32, .32], [.55, .76, -.07, .07], [-.76, -.55, -.07, .07]];
    const coin = p.oval(1, 0, 1, 1) + (s < 20 ? '' : sign.map(([a, b, l, r]) => p.hole(rect(1 + a, 1 + b, l, r))).join(''));
    return { [dark ? 'head' : 'thing']: coin };
  },
  parcel(p) {
    const loop = [...bend([1.78, 0], [2.3, -.02], [3, .35], [2.86, .86]), ...bend([2.86, .86], [2.72, 1.32], [2.05, 1.1], [1.78, .1])];
    const eye = [...bend([2.02, .3], [2.35, .28], [2.72, .5], [2.62, .78]), ...bend([2.62, .78], [2.5, .98], [2.2, .8], [2.02, .3])];
    const bow = p.fill(loop) + p.hole(eye) + p.fill(flip(loop)) + p.hole(flip(eye)) + p.fill(rect(1.78, 2.02, -.18, .18));
    return { thing: p.fill(rect(0, 1.25, -1.05, 1.05)) + p.hole(rect(.02, 1.23, -.13, .13)) + p.fill(rect(1.33, 1.78, -1.22, 1.22)) + bow + foot(p, 1.05) };
  },
  // A browser window broken in two: the right half has slipped up.
  window(p) {
    const crack = [[0, .42], [.5, -.12], [.82, .3], [1.3, -.34], [1.62, .1], [2.05, -.3]];
    const slip = .2;
    const right = [[0, .58], ...crack.slice(1).map(([u, v]) => [u + slip, v + .16]), [2.05 + slip, 1.75], [0, 1.75]];
    const bar = [[[2.14, -1.75], [2.14, -.34], [2.7, -.62], [2.7, -1.75]], [[2.14 + slip, -.18], [2.7 + slip, -.46], [2.7 + slip, 1.75], [2.14 + slip, 1.75]]];
    const dots = [-1.45, -1.12, -.79].map((v) => p.oval(2.42, v, .11, .11, 0)).join('');
    return { thing: p.fill([[0, -1.75], ...crack, [2.05, -1.75]]) + p.fill(right) + bar.map(p.fill).join('') + dots + foot(p, 1.75) };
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
    return { thing: p.fill([...half, ...flip(half).reverse()]) + p.fill([...edge(1), ...edge(-1).reverse()]) };
  },
};
export const THINGS = Object.keys(DRAW);

// `fill` is how full a jar is, 0 to 1. `dark`: no light in the house, a database that is off, a coin that is extra.
export function thing({ thing: name, x, y, s, fill = 0, dark = false }) {
  const box = nowhere();
  const draw = (options) => DRAW[name](pen({ x, y, s }, box, options), { s, dark, fill: Math.min(1, Math.max(0, fill || 0)) });
  // Light falls through its windows, and an extra coin has the same shadow as any other.
  const { thing: shape, head } = draw({ cast: LONG });
  return { box, shadow: shape || head, ...draw() };
}
