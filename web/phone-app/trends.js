// What Trends says and where it draws, without a screen (test/phone-trends.test.js).
import { say } from './words.js';

const at = (date) => new Date(`${date}T12:00:00`);
const as = (date, o) => at(date).toLocaleDateString('en-GB', o);
export const iso = (d) => d.toLocaleDateString('en-CA');
export const shift = (date, n) => { const d = at(date); d.setDate(d.getDate() + n); return iso(d); };
export const weekday = (date) => as(date, { weekday: 'long' });
export const dayMonth = (date) => as(date, { day: 'numeric', month: 'long' });
export const shortDay = (date) => as(date, { day: 'numeric', month: 'short' });
export const isYesterday = (date, now = new Date()) => date === shift(iso(now), -1);
export const dayName = (date, now) => (date === iso(now || new Date()) ? 'Today' : isYesterday(date, now) ? 'Yesterday' : `${weekday(date)} ${dayMonth(date)}`);

export const RANGES = [['7d', '7 days', 7], ['28d', '28 days', 28], ['90d', '3 months', 90]];
export const spanOf = (range) => (RANGES.find(([id]) => id === range) || RANGES[1])[2];

// "26 went live": a goal's name reads on from its number. "GA signup" keeps its capitals.
const lower = (s = '') => (/^(?!App Store|Stripe|Dodo Payments|Polar|Paddle)[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
export const unitOf = (data, name, v) => data.unit[v === 1 ? 0 : 1] || lower(name);

// A running total (people using it, stars) against where it stood on the first day on the line.
export function grown(now, days, how) {
  const first = days.find((d) => d.v !== null);
  if (!first || now.v === null) return 'nothing reported';
  if (first.date === now.date) return 'counted from this day on';
  const by = now.v - first.v;
  return `${by ? `${say(Math.abs(by), how)} ${by > 0 ? 'more' : 'fewer'} than` : 'the same as'} on ${shortDay(first.date)}`;
}
// How a day compares, in one phrase. Nothing is good or bad here: that's for you to say.
export function compared({ v, usual }, last, how) {
  if (v === null) return 'nothing reported';
  if (usual === null) return 'too early to compare';
  return `usually ${say(how.money ? usual : Math.round(usual), how)}${last ? ` on ${weekday(last)}s` : ''}`;
}
// The same gap the two numbers on screen have, when it's enough to look into.
export const moved = (d) => Boolean(d) && d.v !== null && d.usual !== null && Math.abs(d.v - Math.round(d.usual)) >= 3;

// Days as one number: added up, or as the number itself is meant (an average, or the latest).
export function total(days, summary = 'sum') {
  const known = days.filter((d) => d.v !== null).map((d) => d.v);
  if (!known.length) return null;
  if (summary === 'latest') return known.at(-1);
  const all = known.reduce((a, b) => a + b, 0);
  return summary === 'average' ? Math.round((all / known.length) * 10) / 10 : all;
}

/* --- which numbers Trends shows --- */

// `asked`: the number a card or a link opened this page with. It's there even when it's turned off.
export const shownIn = (menu, asked = '') => (menu?.choices ? menu.choices.filter((n) => n.on || n.id === asked) : menu?.numbers || []);

// A menu with one number turned on or off.
export function turned(menu, id, on) {
  if (!menu?.choices) return menu;
  const choices = menu.choices.map((n) => (n.id === id ? { ...n, on } : n));
  return { ...menu, choices, numbers: choices.filter((n) => n.on) };
}

// The switches on a site's sheet. Its goals are in the list above them already (`listed`, by name), unless one is off.
export function switchesOf(menu, listed = []) {
  const on = (menu?.choices || []).filter((n) => n.on).length;
  return (menu?.choices || []).filter((n) => !n.on || !n.id.startsWith('goal:') || !listed.includes(n.name)).map((n) => ({ id: n.id, name: n.name, on: n.on, last: n.on && on === 1 }));
}

// Whole weeks back from the last day, newest first.
export function weeksOf(days, summary) {
  const out = [];
  for (let end = days.length; end - 7 >= 0; end -= 7) {
    const week = days.slice(end - 7, end);
    const [a, b] = [week[0].date, week[6].date];
    out.push({ id: a, name: `${a.slice(5, 7) === b.slice(5, 7) ? Number(a.slice(8)) : dayMonth(a)} to ${dayMonth(b)}`, v: total(week, summary) });
  }
  return out;
}

/* --- the graph --- */

const STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10];
// Three quiet lines: the floor, the middle and the top. A running total (stars) starts near its
// lowest day, or its line would be flat.
export function scaleOf(values, { money = false, summary = 'sum' } = {}) {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const lo = summary === 'latest' && low > (high - low) * 2 ? Math.floor((low - 1) / 2) * 2 : 0;
  const need = Math.max(money ? 0.01 : 4, high - lo) / 2;
  const ten = 10 ** Math.floor(Math.log10(need));
  const step = STEPS.map((n) => +(n * ten).toFixed(4)).find((n) => n >= need && (money || Number.isInteger(n))) || Math.ceil(need);
  return [lo, lo + step, lo + step * 2];
}

// Four days along the bottom, evenly spread.
export const datesAlong = (n) => [...new Set([0, 1, 2, 3].map((i) => Math.round((i * (n - 1)) / 3)))];

// Where the name of something you did goes: the free place nearest its ring, never on the line.
// Null when the line leaves no room; the name is in the list below too.
export function beside(points, i, width, { right, bottom, r = 9 }) {
  const [x, y] = points[i];
  const free = (left, top) => points.every((p, j) => {
    if (!j) return true;
    const q = points[j - 1];
    for (let k = 0; k <= 8; k += 1) {
      const [px, py] = [q[0] + ((p[0] - q[0]) * k) / 8, q[1] + ((p[1] - q[1]) * k) / 8];
      if (px > left - 4 && px < left + width + 4 && py > top - 3 && py < top + 16) return false;
    }
    return true;
  });
  let best = null;
  for (const up of [0, 1]) for (const far of [0, 4, 9, 16, 26, 38, 54, 72]) for (const share of [0.5, 0.75, 0.25, 1, 0]) {
    const left = x - width * share;
    const top = up ? y - r - far - 14 : y + r + far;
    const cost = far * 2 + up * 3 + Math.abs(share - 0.5) * 4;
    if (left < -2 || left + width > right || top < -8 || top > bottom || (best && cost >= best.cost) || !free(left, top)) continue;
    best = { x: left + width / 2, y: top + 11.5, cost };
  }
  return best;
}

/* --- one row, opened --- */

const COME = {
  Direct: 'No link I can see. They typed the address, used a bookmark, or tapped a link inside an app.',
  ChatGPT: 'They tapped a link that ChatGPT showed them.', Google: 'They searched, and one of your pages came up.',
  Instagram: 'They tapped a link on Instagram.', GitHub: 'They came from a page on GitHub.', Reddit: 'They tapped a link on Reddit.',
};
const ABOUT = { country: 'Google works this out from their internet address.', page: 'The page they opened first.' };
export const howCame = (by, name) => (by === 'source' ? COME[name] || '' : ABOUT[by] || '');
export const sourceName = (name) => (name === 'Direct' ? 'No known source' : name);

// What can be said about something you did, from the days around it.
export function afterIt(effect) {
  if (effect === 'Too early') return 'Too early to say. I need the day after it to finish first.';
  if (effect === 'Same') return 'About the same as usual, that day and the next.';
  if (!effect) return 'I can’t compare these two days with usual.';
  return `${effect[0] === '+' ? 'More' : 'Fewer'} than usual, that day and the next. Other things happened too, so I can’t say this did it.`;
}

/* --- icons for the numbers, in the bar --- */

const ICONS = {
  visits: 'M12 11.5a3.75 3.75 0 1 0 0-7.500a3.750 3.750 0 0 0 0 7.500M4.800 20c.6-3.700 3.500-5.700 7.200-5.700s6.600 2 7.200 5.700',
  search: 'M10.800 4.300a6.500 6.500 0 1 0 0 13a6.500 6.500 0 0 0 0-13M15.600 15.600L20 20',
  live: 'M12 11.900v.2M8.600 15.400a4.800 4.800 0 0 1 0-6.800M15.400 8.600a4.800 4.800 0 0 1 0 6.800M5.700 18.300a8.900 8.900 0 0 1 0-12.600M18.300 5.700a8.900 8.900 0 0 1 0 12.600',
  download: 'M12 4v11M7.200 10.600L12 15.400l4.800-4.800M4.500 19.500h15',
  install: 'M8 4h8a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4M12 8.500v7M8.500 12h7',
  use: 'M4 5h16v11H4zM9 20h6M12 16v4',
  star: 'M12 4l2.450 4.960 5.470.8-3.960 3.860.940 5.450L12 16.500l-4.900 2.570.940-5.450L4.080 9.760l5.470-.8z',
  stream: 'M4 7h11v10H4zM15 10.800l5-3v8.400l-5-3',
  person: 'M10 11.500a3.500 3.500 0 1 0 0-7a3.500 3.500 0 0 0 0 7M3.500 20c.5-3.500 3.100-5.300 6.500-5.300 1.400 0 2.700.3 3.700.9M18 14v6M15 17h6',
  money: 'M12 3.500v17M16.500 7.500c-.8-1.500-2.400-2.200-4.500-2.200-2.600 0-4.500 1.200-4.500 3.200 0 4.500 9.500 2.200 9.500 7 0 2.100-2 3.300-5 3.300-2.500 0-4.300-.9-5-2.600',
  goal: 'M12 3.500a8.500 8.500 0 1 0 0 17 8.500 8.500 0 1 0 0-17M12 8a4 4 0 1 0 0 8 4 4 0 1 0 0-8M12 11.900v.2',
};
const NAMED = [[/download/i, 'download'], [/install/i, 'install'], [/\bstar(s|red)?\b|rating/i, 'star'], [/sign.?up|account|member|lead/i, 'person'], [/live|stream/i, 'stream'], [/in use|active/i, 'use'], [/purchase|sale|order|paid|payment|revenue|income/i, 'money']];
export function iconOf({ id, name }) {
  if (ICONS[id]) return ICONS[id];
  if (id === 'earned' || id === 'spent') return ICONS.money;
  return ICONS[NAMED.find(([re]) => re.test(name))?.[1] || 'goal'];
}
// Every number's button is as wide as the others, with room for nine letters under its icon.
const ROOM = 9;
const COMMON = /(?:^| )(downloads|installs|sign-?ups|stars|ratings)$/i;
const upper = (text) => text.replace(/^./, (c) => c.toUpperCase());
// The whole words that fit, without a small one left at the end. A first word that's too long is cut.
function fit(text) {
  let out = '';
  for (const word of text.split(/[\s_]+/).filter(Boolean)) {
    if (`${out} ${word}`.trim().length > ROOM) break;
    out = `${out} ${word}`.trim();
  }
  if (out !== text) out = out.replace(/( (a|an|the|to|of|in|on|for|from|by|with|and|or|&))+$/i, '');
  out = out.replace(/[,;:]+$/, '');
  return upper(out || text.slice(0, ROOM - 1).replace(/[aeiou]+$/i, ''));
}
export function tabName(name) {
  const short = name.trim().replace(/^(New|Extension|App Store|Desktop|Ad(?= income$| spend$)) (?=\w)/i, '');
  return fit(short.length > ROOM ? COMMON.exec(short)?.[1] || short : short);
}
// The names for one bar, by id. Two that would read the same keep the words that tell them apart.
export function tabNames(numbers) {
  const names = {};
  const taken = new Set();
  const give = (n, options) => {
    const name = options.find((o) => o && !taken.has(o.toLowerCase()));
    taken.add(name.toLowerCase());
    names[n.id] = name;
  };
  const shortOf = new Map(numbers.map((n) => [n, tabName(n.name)]));
  const like = (n) => numbers.filter((m) => shortOf.get(m).toLowerCase() === shortOf.get(n).toLowerCase());
  const same = numbers.filter((n) => like(n).length > 1);
  for (const n of numbers) if (!same.includes(n)) give(n, [shortOf.get(n)]);
  // One that is called just that keeps it.
  const whole = (n) => n.name.trim().length <= ROOM;
  for (const n of [...same.filter(whole), ...same.filter((n) => !whole(n))]) {
    const words = n.name.trim().split(/[\s_]+/);
    const others = like(n).filter((m) => m !== n).map((m) => m.name.toLowerCase().split(/[\s_]+/));
    const own = words.filter((w) => !others.some((o) => o.includes(w.toLowerCase())));
    const short = shortOf.get(n);
    give(n, [whole(n) && upper(n.name.trim()), own.length && fit(own.join(' ')), ...own.map(fit), short, ...numbers.map((_, i) => `${short.slice(0, ROOM - 2).trim()} ${i + 2}`)]);
  }
  return names;
}
