// Which day it is for whoever is reading. The hosted server runs on UTC, so each request says its
// browser's time zone (X-Studio-Zone, web/src/api.js) and days are counted there. Without one
// (background syncs, agents, an older app) it's the server's own.
import { AsyncLocalStorage } from 'node:async_hooks';

const reader = new AsyncLocalStorage();
const formats = new Map(); // zone → its formatter, or null for a name nobody knows; making one is slow
const MOST = 600; // there are about 420 zones

function formatOf(zone) {
  if (!/^[A-Za-z][\w+/-]{0,63}$/.test(zone || '')) return null;
  if (!formats.has(zone)) {
    if (formats.size >= MOST) return null;
    let format = null;
    try { format = new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { /* not a zone */ }
    formats.set(zone, format);
  }
  return formats.get(zone);
}

// Also holds for what `fn` starts and leaves running.
export const inZone = (zone, fn) => reader.run(formatOf(zone), fn);

function partsOf(at) {
  const d = new Date(at);
  const format = reader.getStore();
  if (!format) return { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
  return Object.fromEntries(format.formatToParts(d).map((p) => [p.type, Number(p.value)]));
}
const two = (n) => String(n).padStart(2, '0');

// 2027-01-01, of a time or of now.
export function localDay(at = Date.now()) {
  const p = partsOf(at);
  return `${p.year}-${two(p.month)}-${two(p.day)}`;
}
// Hours since midnight, 13.5 at half past one.
export function localHour(at = Date.now()) {
  const p = partsOf(at);
  return p.hour + p.minute / 60;
}

// Hours into `today` where a site's visits are counted: Google counts a property's day in its own
// time zone. 0 when that day hasn't begun there yet, 24 once it's over. Without a zone, the reader's.
export function clockIn(zone, today, at = Date.now()) {
  const read = () => { const day = localDay(at); return day < today ? 0 : day > today ? 24 : localHour(at); };
  return zone && formatOf(zone) ? inZone(zone, read) : read();
}
