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

// The last 28 days in a box of w by h. A day nobody reported is a gap, not a drop to 0.
export function lineOf(days, w, h) {
  const known = days.filter((v) => v !== null);
  if (known.length < 2) return null;
  const top = Math.max(1, ...known);
  const at = (v, i) => [(i * w) / (days.length - 1), h - (v / top) * h];
  const runs = [[]];
  days.forEach((v, i) => { if (v === null) runs.push([]); else runs.at(-1).push(at(v, i)); });
  const last = days.findLastIndex((v) => v !== null);
  return { path: runs.filter((r) => r.length).map(curve).join(''), dot: at(days[last], last) };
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
