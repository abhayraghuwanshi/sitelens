// Trends on the phone: one number, day by day, so any day can be picked on its line.
//
//   GET /api/phone/trend?site=&metric=&days=28|90   each day with what's usual for its weekday, and what you did
//   GET /api/phone/why?site=&date=                  which sources moved a day's visits away from usual
//
// Both read what the Calendar has already stored, so picking days never waits for Google.

import { addDays, weekdayBaseline } from './calendar.mjs';
import { cleanTitle, dayLabel, isSame, placeOf, reasons, tidyEvents, UNIT, withHint } from './phone.mjs';
import { ValidationError } from './store.mjs';

export const TREND_DAYS = [28, 90];
const BEFORE = 28; // four of each weekday, for "usually"
const SPARE = 7; // search reports late, and its days then end earlier
const KNOWN = 14; // days a number needs behind it before "usually" means anything
const MOST = 80;
const SAY = { ...UNIT, search: ['Google click', 'Google clicks'] };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// date → what's usual for its weekday, or null while the number is too new to say.
// A number starts on its first day above zero: the empty days before it aren't "usual".
export function usualOf(days) {
  const map = new Map(days.map((d) => [d.date, d.v || 0]));
  const start = days.find((d) => d.v > 0)?.date;
  return (date) => (!start || date < addDays(start, KNOWN) ? null : weekdayBaseline(map, date, { start }));
}

// How a number did on the day something went out and the day after, against usual.
export function effectOf({ days, posted, last, money = false }) {
  const map = new Map(days.map((d) => [d.date, d.v || 0]));
  const usual = usualOf(days);
  return ({ date, kind }) => {
    const next = addDays(date, 1);
    if (next > last) return 'Too early';
    // A post in the same two days would take the credit, so nothing else claims it.
    if (kind !== 'post' && (posted.has(date) || posted.has(next))) return '';
    const [a, b] = [usual(date), usual(next)];
    if (a === null || b === null) return '';
    const gap = (map.get(date) || 0) + (map.get(next) || 0) - a - b;
    return isSame(gap, a + b, money) ? 'Same' : `${gap > 0 ? '+' : '−'}${Math.round(Math.abs(gap)).toLocaleString('en-US')}`;
  };
}

export function createPhoneTrend({ phone, calendar, now = () => new Date() }) {
  const today = () => now().toLocaleDateString('en-CA');

  async function trend({ site = 'all', metric = 'visits', days: want = '28' } = {}) {
    const span = Number(want);
    if (!TREND_DAYS.includes(span)) throw new ValidationError('days must be 28 or 90.');
    const t = today();
    const first = addDays(t, -(span + BEFORE + SPARE));
    const got = await phone.daily(site, metric, first, t);
    const { days, currency = '', since = '', signIn = false, blocked = null, summary = 'sum' } = got;
    const money = metric === 'spent' || metric === 'earned';
    const base = { site, metric, money, currency, summary, unit: SAY[metric] || ['', ''], since: since ? dayLabel(since) : '', signIn, errors: got.errors.map((e) => e.site), ...(blocked ? { blocked } : {}) };
    // Today isn't over, so the line ends on the last whole day that has been reported.
    const last = days.findLast((d) => d.v !== null && d.date < t)?.date;
    if (!last) return { ...base, days: [], did: [], soFar: null };
    const from = addDays(last, -(span - 1));
    const events = tidyEvents((await calendar.events({ site, from, to: t })).events).sort((a, b) => b.date.localeCompare(a.date));
    const usual = usualOf(days.filter((d) => d.date <= last));
    const effect = effectOf({ days, last, money, posted: new Set(events.filter((e) => e.kind === 'post').map((e) => e.date)) });
    const round = (v) => (v === null ? null : Math.round(v * 100) / 100);
    return {
      ...base,
      days: days.filter((d) => d.date >= from && d.date <= last).map((d) => ({ date: d.date, v: round(d.v), usual: round(usual(d.date)) })),
      did: events.slice(0, MOST).map((e) => ({ id: e.id, title: cleanTitle(e.label), kind: e.kind, place: placeOf(e.label), date: e.date, url: e.url || '', effect: effect(e) })),
      soFar: metric === 'visits' ? days.find((d) => d.date === t)?.v ?? null : null,
    };
  }

  // Each source against its own usual. They always add up to the day's whole gap.
  async function why({ site = 'all', date = '' } = {}) {
    if (!DATE.test(date) || date > today()) throw new ValidationError('Pass date as YYYY-MM-DD.');
    const from = addDays(date, -BEFORE);
    const [{ days }, sources, { events }] = await Promise.all([
      phone.daily(site, 'visits', from, date),
      calendar.breakdown({ site, by: 'source', from, to: date, daily: true, limit: 60 }),
      calendar.events({ site, from: addDays(date, -1), to: date }),
    ]);
    const usual = usualOf(days)(date);
    if (usual === null) return { site, date, rows: [] };
    const gap = (days.at(-1).v || 0) - Math.round(usual);
    const start = days.find((d) => d.v > 0).date;
    const rows = sources.rows.map((r) => {
      const known = new Map(sources.dates.map((d, i) => [d, r.days[i] || 0]));
      const by = r.days.at(-1) - (weekdayBaseline(known, date, { start }) || 0);
      return { ...withHint(r.key, by > 0 ? events : []), by };
    });
    return { site, date, rows: reasons(rows, gap) };
  }

  return { trend, why };
}

export function phoneTrendRoutes({ trends }) {
  const ask = (query, ...keys) => Object.fromEntries(keys.map((k) => [k, query.get(k)]).filter(([, v]) => v));
  return [
    ['GET', /^\/api\/phone\/trend$/, async ({ query }) => trends.trend(ask(query, 'site', 'metric', 'days'))],
    ['GET', /^\/api\/phone\/why$/, async ({ query }) => trends.why(ask(query, 'site', 'date'))],
  ];
}
