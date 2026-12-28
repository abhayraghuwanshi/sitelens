// The one graph: what came, with its numbers up the side, and your posts on it.
// It is always the same line. A new number, site or date bends it into a new shape.
// Slide a finger along it and the big number above follows.
import { useRef } from 'preact/hooks';
import { Badge, kindOf, HUE } from './looks.jsx';
import { useOnce, useSpring } from './motion.jsx';
import { scaleOf } from './scale.js';
import { short } from './words.js';

const W = 342, H = 222, TOP = 34, FLOOR = 188, EDGE = 6;
const CAME = 120; // points a moving line is drawn with
const f = (n) => +n.toFixed(1);

// Slopes that never let the line swing past its own points.
function slopes(p) {
  const g = p.slice(1).map((q, i) => (q[1] - p[i][1]) / Math.max(0.01, q[0] - p[i][0]));
  return p.map((_, i) => (i === 0 ? g[0] : i === p.length - 1 ? g[i - 1] : g[i - 1] * g[i] <= 0 ? 0 : (2 * g[i - 1] * g[i]) / (g[i - 1] + g[i])));
}
export function curve(p) {
  if (p.length < 2) return p.length ? `M${f(p[0][0])} ${f(p[0][1])}h0` : '';
  const t = slopes(p);
  return p.slice(1).reduce((d, q, i) => {
    const h = (q[0] - p[i][0]) / 3;
    return `${d}C${f(p[i][0] + h)} ${f(p[i][1] + t[i] * h)} ${f(q[0] - h)} ${f(q[1] - t[i + 1] * h)} ${f(q[0])} ${f(q[1])}`;
  }, `M${f(p[0][0])} ${f(p[0][1])}`);
}
// The same curve as `n` evenly spaced points, so any shape can become any other.
export function sample(p, n) {
  if (p.length < 2) return Array.from({ length: n }, () => p[0]);
  const t = slopes(p);
  let s = 0;
  return Array.from({ length: n }, (_, k) => {
    const x = p[0][0] + ((p.at(-1)[0] - p[0][0]) * k) / (n - 1);
    while (s < p.length - 2 && x > p[s + 1][0]) s += 1;
    const [x0, y0] = p[s];
    const [x1, y1] = p[s + 1];
    const h = x1 - x0 || 1;
    const u = Math.max(0, Math.min(1, (x - x0) / h));
    return [x, y0 * (1 + 2 * u) * (1 - u) ** 2 + t[s] * h * u * (1 - u) ** 2 + y1 * u * u * (3 - 2 * u) + t[s + 1] * h * u * u * (u - 1)];
  });
}
const pairs = (v) => Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2], v[i * 2 + 1]]);
const path = (p) => (p.length ? `M${p.map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}` : '');
// The part of a line left of `x`.
function until(p, x) {
  const i = p.findIndex((q) => q[0] > x);
  if (i < 0) return p;
  if (!i) return [];
  const [a, b] = [p[i - 1], p[i]];
  return [...p.slice(0, i), [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1)]];
}

let opened = false; // the line walks in once, when the app opens

export function Line({ line, color, money, currency, tip, onTip, label }) {
  const box = useRef(null);
  const hold = useRef(0);
  const from = useRef(null);
  const first = useRef(!opened);
  opened = true;
  const walk = useOnce(first.current, 1250);

  const all = line.points;
  const scale = scaleOf(Math.max(...all.map((p) => p.v)), { money });
  const marks = scale.map((v) => ({ v, text: short(v, { money, currency }) }));
  // The line starts right of the longest number.
  const left = 14 + Math.max(...marks.map((m) => m.text.length)) * 7.5;
  const x = (at) => left + (at / Math.max(0.01, line.max)) * (W - EDGE - left);
  const y = (v) => FLOOR - ((FLOOR - TOP) * v) / scale.at(-1);
  const xy = (p) => [x(p.at), y(p.v)];
  const done = all.map(xy);
  const touched = tip !== null && all[tip];
  const spot = touched ? xy(all[tip]) : done.at(-1);

  const [shape, settled] = useSpring(sample(done, CAME).flat());
  const [dot] = useSpring(spot, { speed: touched ? 34 : 11 });
  const ready = settled && walk === 1;
  const upTo = left + walk * (W - EDGE - left);
  const came = until(pairs(shape), walk === 1 ? W : upTo);
  const at = walk < 1 && upTo < done.at(-1)[0] ? came.at(-1) || done[0] : dot;

  const pins = (ready && line.pins ? line.pins : []).map((p) => {
    const [px, py] = [x(p.i), y(all[p.i].v)];
    return { ...p, px, py, left: Math.max(13, Math.min(W - 13, px)), top: Math.max(0, py - 42) };
  });

  const move = (e) => {
    const r = box.current.getBoundingClientRect();
    const to = (((e.clientX - r.left) / r.width) * W - left) / (W - EDGE - left) * line.max;
    let best = 0;
    all.forEach((p, i) => { if (Math.abs(p.at - to) < Math.abs(all[best].at - to)) best = i; });
    if (best !== tip) onTip(best);
  };
  const stop = () => { clearTimeout(hold.current); delete box.current.dataset.reading; onTip(null); };
  // A finger that rests on the graph reads it; one that moves at once swipes to the next number.
  const down = (e) => {
    if (e.pointerType !== 'touch') { box.current.dataset.reading = '1'; move(e); return; }
    from.current = [e.clientX, e.clientY];
    hold.current = setTimeout(() => { if (!box.current) return; box.current.dataset.reading = '1'; move(e); }, 170);
  };
  const drag = (e) => {
    if (e.pointerType !== 'touch' || box.current.dataset.reading) move(e);
    else if (from.current && Math.hypot(e.clientX - from.current[0], e.clientY - from.current[1]) > 6) clearTimeout(hold.current);
  };

  return (
    <div ref={box} class="line" role="img" aria-label={label} onPointerDown={down} onPointerMove={drag} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}>
      <svg viewBox={`0 0 ${W} ${H}`} fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        {marks.map((m) => <path key={m.v} class="rule" d={`M${f(left - EDGE)} ${f(y(m.v))}H${W}`} />)}
        <path class="hair" style={{ opacity: touched ? 1 : 0 }} d={`M${f(dot[0])} ${TOP - 4}V${FLOOR}`} stroke="#a3a8b3" stroke-width="1.500" />
        <path d={ready ? curve(done) : path(came)} stroke={color} stroke-width="3" />
        {pins.map((p) => <circle key={p.i} class="pin-dot" cx={f(p.px)} cy={f(p.py)} r="5" fill={HUE[kindOf(p)] || HUE.other} />)}
        <circle cx={f(at[0])} cy={f(at[1])} r="6" fill={color} />
      </svg>
      {pins.map((p) => <span key={p.i} class={`pin${tip === p.i ? ' pin-on' : ''}`} style={{ left: `${(p.left / W) * 100}%`, top: `${(p.top / H) * 100}%` }}><Badge small kind={kindOf(p)} /></span>)}
      <div key={marks.map((m) => m.text).join()} class="marks">{marks.map((m) => <span key={m.v} style={{ top: `${(y(m.v) / H) * 100}%` }}>{m.text}</span>)}</div>
      <div key={line.ticks.map((t) => t.at + t.text).join()} class="ticks">
        {line.ticks.map((t) => (
          <span key={t.at} class="tick" data-end={t.at === line.max ? 'right' : undefined} style={{ left: `${(x(t.at) / W) * 100}%` }}>{t.text}</span>
        ))}
      </div>
    </div>
  );
}

// Live: the last half hour, minute by minute, smoothed so one visit isn't a spike.
export function liveLine(points) {
  const smooth = points.map((_, i) => { const near = points.slice(Math.max(0, i - 2), i + 3); return near.reduce((a, b) => a + b, 0) / near.length; });
  return {
    max: 29, pins: [],
    points: smooth.map((v, i) => ({ at: i, v, say: i === 29 ? 'Right now' : `${29 - i} min ago` })),
    ticks: [0, 10, 20, 29].map((at) => ({ at, text: at === 29 ? 'Now' : `${29 - at} min` })),
  };
}
