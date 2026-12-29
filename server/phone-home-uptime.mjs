// Is each site up just now, and was it down earlier today? Read from the checks vitals.mjs keeps, one
// every 5 minutes; nothing is asked of the sites here.
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { incidents } from './vitals.mjs';
import { localDay } from './phone-home-words.mjs';

const FRESH = 15 * 60_000; // an older check says nothing about now
const BACK = 48 * 3_600_000;
const SURE = 2; // one missed check can be a blip

// rows: [{ at, ok, status }], oldest first → { state: 'up' | 'down' | 'unsure' | 'unknown', for, misses, back }.
// `for`: how long it has been down, null when that's for more than a day and nobody knows since when.
export function uptimeOf(rows, now) {
  const last = rows.at(-1);
  if (!last || now - last.at > FRESH) return { state: 'unknown' };
  const spells = incidents(rows);
  if (!last.ok) {
    const [open] = spells;
    if (open.checks < SURE) return { state: 'unsure' };
    const long = now - open.start;
    return { state: 'down', misses: open.checks, for: open.start === rows[0].at && long > 24 * 3_600_000 ? null : long };
  }
  const back = spells.find((x) => x.resolvedAt && x.checks >= SURE && localDay(x.resolvedAt) === localDay(now));
  return { state: 'up', back: back ? { misses: back.checks, for: back.end - back.start } : null };
}

// Nothing answers at once: more likely this computer is offline than every site is down.
const offline = (lists) => lists.length > 1 && lists.every((rows) => rows.length && !rows.at(-1).ok && !rows.at(-1).status);

// → async (sites) => Map(site id → uptimeOf). A site without checks isn't in it.
export function createUptime({ dbPath, now = Date.now }) {
  return async (sites) => {
    const path = dbPath();
    if (!path || !existsSync(path)) return new Map();
    const db = new DatabaseSync(path, { readOnly: true, timeout: 3000 });
    try {
      const read = db.prepare('SELECT at, ok, status FROM checks WHERE host = ? AND at >= ? ORDER BY at');
      const got = sites.filter((s) => s.host && !s.demo).map((s) => [s.id, read.all(s.host.toLowerCase(), now() - BACK).map((r) => ({ ...r, ok: Boolean(r.ok) }))]);
      if (offline(got.map(([, rows]) => rows))) return new Map();
      return new Map(got.filter(([, rows]) => rows.length).map(([id, rows]) => [id, uptimeOf(rows, now())]));
    } finally {
      db.close();
    }
  };
}
