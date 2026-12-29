// Numbers from your own databases (custom-metrics.mjs) that count newcomers, for the phone's Home:
// "New installs" becomes a result of its day, like the feed's own goals. Only a name that says new
// people and a number that adds up per day will do: "Daily active installs" and "Uninstalls" don't.
import { addDays } from './calendar.mjs';
import { resultDays } from './feed.mjs';

const DAYS = 28; // as far back as Home tells
const BEFORE = 14; // what a day's usual is taken from
const NEWCOMERS = /^((daily )?new (installs?|users?|people|members?|subscribers?|accounts?|sign[\s-]?ups?|registrations?)|sign[\s-]?ups?|registrations?)$/i;

export const countsNewcomers = (m) => (m.summary || 'sum') === 'sum' && NEWCOMERS.test(String(m.label).trim());

// One number's days → feed items, newest first. `product`: as the feed names it.
export function newcomerItems({ id, label, dates, values }, product) {
  const from = values.findIndex((v) => v > 0); // before its first day there was nothing to count with
  if (from < 0) return [];
  const series = new Map(dates.slice(from).map((d, i) => [d, values[from + i] || 0]));
  return dates.slice(-DAYS).filter((d) => series.get(d) > 0).reverse()
    .map((date) => ({ id: `${date}:number:${id}`, date, kind: 'result', product, entries: [{ label, value: series.get(date), ...resultDays(series, date), source: 'app', via: [], metric: `metric:${id}` }] }));
}

// → { items, errors }. A number already told as a goal of the same name isn't told twice.
export async function readNewcomers({ metrics, products, today, told = [] }) {
  const all = (await metrics?.list()) || [];
  const dates = Array.from({ length: DAYS + BEFORE }, (_, i) => addDays(today, i - DAYS - BEFORE + 1));
  const window = { key: 'home', days: dates.length, dates, start: dates[0], end: today, prevStart: dates[0] };
  const has = new Set(told.filter((x) => x.kind === 'result').flatMap((x) => x.entries.map((e) => `${x.product.key}:${e.label.toLowerCase()}`)));
  const errors = [];
  const found = await Promise.all(products.filter((p) => p.site && !p.demo).flatMap((p) => all
    .filter((m) => m.siteId === p.site && countsNewcomers(m) && !has.has(`${p.key}:${m.label.toLowerCase()}`))
    .map(async (m) => {
      try { return newcomerItems({ id: m.id, label: m.label, ...await metrics.run(m, '', { window }) }, p); } catch (err) { errors.push(`${p.label} ${m.label}: ${err.message}`); return []; }
    })));
  return { items: found.flat(), errors };
}
