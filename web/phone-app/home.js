// What Home decides, without a screen (test/phone-home-screen.test.js).
import { curve } from '../../shared/sitelens/graph.js';
import { say } from './words.js';

// Everything, or one product: `site:<id>`, `product:<id>` or `repo:<full name>`.
export const homePath = (of = '') => {
  const q = of.startsWith('site:') ? { site: of.slice(5) } : of ? { of } : null;
  return `/phone/home${q ? `?${new URLSearchParams(q)}` : ''}`;
};

// Where a tap goes, or null when it goes nowhere: then nothing looks as if you could tap it.
// `here`: the product Home is about now. Only web addresses open.
export function goes(open, here = '') {
  if (!open) return null;
  if (open.number) return { number: { site: open.number.site, metric: open.number.metric } };
  if (open.link) return { link: open.link };
  if (open.limit) return { limit: open.limit };
  if (open.url) return /^https?:\/\//i.test(open.url) ? { url: open.url } : null;
  return open.of && open.of !== here ? { of: open.of } : null;
}

/* --- Later: gone from Home until tomorrow, on this phone only --- */

const KEY = 'kauzl-phone-later';
export const tidy = (off, today) => Object.fromEntries(Object.entries(off || {}).filter(([, day]) => day === today));
// Private windows may refuse storage; then it lasts until the app closes.
export function readLater(today) {
  try { return tidy(JSON.parse(localStorage.getItem(KEY)), today); } catch { return {}; }
}
export function keepLater(off) {
  try { localStorage.setItem(KEY, JSON.stringify(off)); } catch { /* fine without it */ }
  return off;
}
export function sortCards(cards, off, today) {
  const later = (c) => Boolean(c.later) && off[c.id] === today;
  return { shown: cards.filter((c) => !later(c)), put: cards.filter(later) };
}

/* --- the small line --- */

// `span` days in a box of w by h, scrolled `back` days from the newest (fractions too, under a finger).
// A day nobody reported is a gap, not a drop to 0. `at`: the day at the line's end. `more`: older ones wait.
const NEAR = 4; // days just out of sight still count for the height, less the further away, so it never jumps
export function lineOf(days, w, h, { span = days.length, back = 0 } = {}) {
  const end = days.length - 1 - back;
  const start = end - span + 1;
  // Between two days the dot rides along the line, at its end.
  const from = Math.floor(end);
  const [a, b] = [days[from] ?? null, days[from + 1] ?? null];
  const between = a !== null && b !== null ? a + (b - a) * (end - from) : null;
  const top = Math.max(1, between || 0, ...days.map((v, i) => (v || 0) * Math.max(0, 1 - Math.max(0, start - i, i - end) / NEAR)));
  const x = (i) => w - ((end - i) * w) / (span - 1);
  const y = (v) => h - (v / top) * h;
  const runs = [[]];
  let known = 0;
  let at = -1;
  days.forEach((v, i) => {
    if (i <= start - 2 || i >= end + 2) return;
    if (v === null) { runs.push([]); return; }
    runs.at(-1).push([x(i), y(v)]);
    if (i >= start) known += 1;
    if (i <= Math.round(end)) at = i;
  });
  if (known < 2 || at < 0) return null;
  const dot = between === null ? [x(at), y(days[at])] : [w, y(between)];
  return { path: runs.filter((r) => r.length).map(curve).join(''), dot, at, more: start > 0.01 };
}
export const readLine = (days, name) => `${name}: ${days.map((v) => (v === null ? 'not known' : say(v))).join(', ')}`;

/* --- what Ask is told --- */

const ROOM = 300; // the server passes on this much (server/claude-analyst.mjs)
const line = (...parts) => parts.filter(Boolean).join(', ');
function factsIn(c) {
  if (c.type === 'post') return [`${line(c.product, c.when)}: ${c.title}.`];
  if (c.type === 'list') return c.rows.map((r) => `${line(r.title, r.value, r.sub)}.`);
  return c.items.map((x) => `${x.title}: ${x.value} ${x.text}`);
}
// The day on screen, as many whole facts as fit, so an answer is about what you just read.
export function aboutDay({ date, top }, cards, name = '') {
  const facts = [...(top ? [`${say(top.value)} ${top.label} ${top.text}`] : []), ...cards.flatMap(factsIn)];
  let about = `Home on ${date}, ${name || 'all products'}.`;
  for (const fact of facts) {
    if (about.length + fact.length + 1 > ROOM) break;
    about += ` ${fact}`;
  }
  return about;
}
export const askAbout = (card) => ({ kind: 'other', name: card.product, site: card.site, about: card.ask.about, ideas: [card.ask.label, 'What should I do next?'] });
