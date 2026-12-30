// The drawings on Home: people as you would see them from a balcony, and a few things, each with a long
// shadow on the ground. By day and by night they are the same; only the light changes (crowd.css). One path a
// layer. Pure: numbers in, path strings out, plus the box everything fits in: [left, top, right, bottom].
//
// Things are written in (u, v), in units of the figure's size: u is how far up from the ground, v how
// far to the right. People have their own three directions, below.

const UP = -Math.PI / 2;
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
// Small bodies made of balls, in a world of their own: x to the right, y away from you, z up. Two
// cameras look at them: yours, from a balcony, and the sun, which sees exactly what lies in shadow.
const TILT = (40 * Math.PI) / 180;
const EYE = [[1, 0, 0], [0, Math.sin(TILT), Math.cos(TILT)]];
const flat = ([x, y, z]) => [x, -(y * EYE[1][1] + z * EYE[1][2])];
const cross = ([a, b, c], [d, e, g]) => [b * g - c * e, c * d - a * g, a * e - b * d];
const unit = (v) => { const l = Math.hypot(...v); return v.map((n) => n / l); };
// Where the light of a low sun goes, for each step down: right, and away from you.
const lightFrom = ([a, b]) => {
  const e = unit(cross([a, b, -1], [0, 0, 1]));
  return { ring: [e, unit(cross([a, b, -1], e))], see: ([x, y, z]) => flat([x + z * a, y + z * b, 0]) };
};
const YOURS = { ring: EYE, see: flat };
export const LONG = lightFrom([.8, 1]);
export const SHORT = lightFrom([.5, .62]);

// The outline round a few points, the shortest way.
function around(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && (out.at(-1)[0] - out.at(-2)[0]) * (q[1] - out.at(-2)[1]) - (out.at(-1)[1] - out.at(-2)[1]) * (q[0] - out.at(-2)[0]) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
const ring = (n) => Array.from({ length: n }, (_, i) => [Math.cos((i * 2 * Math.PI) / n) * (1 + 1 / n / 3), Math.sin((i * 2 * Math.PI) / n) * (1 + 1 / n / 3)]);
const ROUND = ring(14);
const ROUGH = ring(7); // enough for somebody in a big crowd
// A ball is [x, y, z, r]. Several are one thing, stretched tight over them.
const tight = (balls, { ring: [e, g], see }, corners) => around(balls.flatMap(([x, y, z, r]) => corners.map(([c, d]) => see([0, 1, 2].map((k) => [x, y, z][k] + r * (c * e[k] + d * g[k]))))));
const STAR = Array.from({ length: 10 }, (_, i) => {
  const turn = (i * Math.PI) / 5;
  const r = i % 2 ? .2 : .48;
  return [Math.sin(turn) * r, Math.cos(turn) * r];
});
export const POSES = ['', 'up', 'both', 'star'];

// `sway`, -1 to 1, makes each a little different: how tall, which way they face, how they stand, their
// hair. `small`: one of a big crowd, with less detail.
export function person({ x, y, s: size, sway = 0, pose = '', cast = LONG, small = false }) {
  const s = size * (1 + sway * .05);
  const box = nowhere();
  const facing = sway * .75;
  const [c, d] = [Math.cos(facing), Math.sin(facing)];
  const turn = ([a, b, z, r]) => [a * c - b * d, a * d + b * c, z, r];
  const line = (points) => {
    const p = points.map(([u, v]) => [x + u * s, y + v * s]);
    for (const [u, v] of p) { box[0] = Math.min(box[0], u); box[1] = Math.min(box[1], v); box[2] = Math.max(box[2], u); box[3] = Math.max(box[3], v); }
    if (small || points.length < 11) return `M${p.map((q) => q.map(f)).join('L')}Z`;
    const mid = (a, b) => `${f((a[0] + b[0]) / 2)},${f((a[1] + b[1]) / 2)}`;
    return `M${mid(p.at(-1), p[0])}${p.map((q, i) => `Q${q.map(f)} ${mid(q, p[(i + 1) % p.length])}`).join('')}Z`;
  };
  const corners = small ? ROUGH : ROUND;
  const draw = (view, ...parts) => parts.map((balls) => line(tight(balls, view, corners))).join('');

  const step = .1 + Math.abs(sway) * .16;
  const leg = (side) => {
    const [a, b] = [side * .2, side * step];
    const shin = [turn([side * .17, 0, 1.5, .2]), turn([a, b, .16, .14])];
    return small ? [shin] : [shin, [turn([a, b, .1, .12]), turn([a * 1.15, b - .24, .08, .1])]];
  };
  const arm = (side, raised) => {
    const swing = -side * step * 1.3;
    const [from, to, hand] = raised ? [[side * .4, 0, 2.52, .17], [side * .86, -.12, 3.72, .13], [side * .9, -.13, 3.86, .12]] : [[side * .4, 0, 2.52, .17], [side * .58, swing - .06, 1.62, .13], [side * .59, swing - .09, 1.48, .12]];
    return { sleeve: [turn(from), turn(to)], hand: [turn(hand)] };
  };
  const arms = [arm(1, pose !== ''), arm(-1, pose === 'both')];
  const chest = [-1, 1].flatMap((n) => [turn([n * .28, 0, 2.56, .19]), turn([n * .22, 0, 1.55, .21])]);
  const head = turn([0, -.02, 3.24, .35]);
  const face = [turn([0, -.16, 3.2, .25]), turn([0, -.2, 3.08, .19])]; // the rest of the head is hair
  const hair = [[head]];
  if (sway > .3) hair.push([turn([0, .1, 3.2, .34]), turn([0, .2, 2.72, .22])]); // long
  if (sway < -.6) hair.push([turn([0, .2, 3.62, .15])]); // up
  const body = (view) => ({
    legs: draw(view, ...leg(1), ...leg(-1)),
    coat: draw(view, chest, ...arms.map((a) => a.sleeve)) + (pose === 'star' ? line(STAR.map(([u, v]) => view.see([.95 * c + u, .95 * d - .1, 4.42 + v]))) : ''),
    hair: draw(view, ...hair),
  });

  // The side away from the sun: what is left of a shape once a smaller one, nearer the light, is taken out.
  const away = (balls) => draw(YOURS, balls) + line(tight(balls.map(([a, b, z, w]) => [a - w * .3, b, z + w * .12, w * .7]), YOURS, corners).reverse());
  const shade = small ? '' : away(chest) + draw(YOURS, arms[0].sleeve, ...leg(1).map((balls) => balls.map(([a, b, z, w]) => [a, b, Math.min(z, 1.2), w * .98])));
  return { box, shadow: Object.values(body(cast)).join(''), ...body(YOURS), head: draw(YOURS, face, ...(small ? [] : arms.map((a) => a.hand))), shade };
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
  coin(p, { dark, plain, s }) {
    const sign = [[.42, .55, -.32, .32], [.065, .42, -.32, -.18], [-.065, .065, -.32, .32], [-.42, -.065, .18, .32], [-.55, -.42, -.32, .32], [.55, .76, -.07, .07], [-.76, -.55, -.07, .07]];
    const coin = p.oval(1, 0, 1, 1) + (s < 12 || plain ? '' : sign.map(([a, b, l, r]) => p.hole(rect(1 + a, 1 + b, l, r))).join(''));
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

// `fill` is how full a jar is, 0 to 1. `dark`: no light in the house, a database that is off, a coin that is extra. `plain`: a coin that isn't a dollar.
export function thing({ thing: name, x, y, s, fill = 0, dark = false, plain = false }) {
  const box = nowhere();
  const draw = (options) => DRAW[name](pen({ x, y, s }, box, options), { s, dark, plain, fill: Math.min(1, Math.max(0, fill || 0)) });
  // Light falls through its windows, and an extra coin has the same shadow as any other.
  const { thing: shape, head } = draw({ cast: [.8, -.64] });
  return { box, shadow: shape || head, ...draw() };
}
