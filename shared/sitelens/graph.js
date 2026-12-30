// Drawing helpers for the graphs. Every line in Kauzl is drawn with curve(): smooth, and never past its own points.

// The numbers up the side of the graph: from 0, in round steps, to just above the highest value.
// At most four steps, so they stay easy to read. Things you count never get half steps.
export function scaleOf(highest, { money = false } = {}) {
  const hi = highest > 0 ? highest : 1;
  const ten = 10 ** Math.floor(Math.log10(hi / 4));
  let step = [1, 2, 2.5, 5, 10, 20].map((n) => n * ten).find((n) => n * 4 >= hi * 0.9999 && (money || Number.isInteger(n))) || 1;
  if (!money) step = Math.max(1, step);
  const n = Math.max(1, Math.ceil(hi / step - 0.0001));
  return Array.from({ length: n + 1 }, (_, i) => +(i * step).toFixed(4));
}

const f = (n) => +n.toFixed(1);

// Slopes that never let the line swing past its own points.
function slopes(p) {
  const g = p.slice(1).map((q, i) => (q[1] - p[i][1]) / Math.max(0.01, q[0] - p[i][0]));
  return p.map((_, i) => (i === 0 ? g[0] : i === p.length - 1 ? g[i - 1] : g[i - 1] * g[i] <= 0 ? 0 : (2 * g[i - 1] * g[i]) / (g[i - 1] + g[i])));
}
export function curve(p) {
  if (p.length < 2) return p.length ? `M${f(p[0][0])} ${f(p[0][1])}h0` : '';
  return `M${f(p[0][0])} ${f(p[0][1])}${steps(p).join('')}`;
}
// Each point to the next.
function steps(p) {
  const t = slopes(p);
  return p.slice(1).map((q, i) => {
    const h = (q[0] - p[i][0]) / 3;
    return `C${f(p[i][0] + h)} ${f(p[i][1] + t[i] * h)} ${f(q[0] - h)} ${f(q[1] - t[i + 1] * h)} ${f(q[0])} ${f(q[1])}`;
  });
}
// One curve in two parts: where the days are known, and across the ones in between that aren't.
// p: only the known points; `near(i)`: whether point i + 1 is the very next day.
export function bridged(p, near) {
  const parts = { known: '', gaps: '' };
  if (p.length > 1) steps(p).forEach((step, i) => { parts[near(i) ? 'known' : 'gaps'] += `M${f(p[i][0])} ${f(p[i][1])}${step}`; });
  return parts;
}
// The same from a polyline's points, "x,y x,y".
export const smooth = (points) => curve(points.trim().split(/\s+/).filter(Boolean).map((p) => p.split(',').map(Number)));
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
