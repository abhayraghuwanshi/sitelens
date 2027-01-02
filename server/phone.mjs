// The phone app's data: which numbers there are, who is here now, and one number
// in a sentence (also the web Home's widgets). It reads the Calendar's stored
// history and Live, so it adds no new sources of its own.
//
//   GET /api/phone            sites, and the numbers this view can show (`choices`: also the ones turned off)
//   GET /api/phone/shown      the ids of the numbers turned off (the web's Trends)
//   POST /api/phone/shown     { site, id, on }: a number is in Trends, or not
//   GET /api/phone/sites      just the sites, at once (the iPhone's share screen)
//   GET /api/phone/number     one number: value, a sentence and a line
//   GET /api/phone/trend      Trends: a number day by day, and /why (phone-trend.mjs)
//   GET /api/phone/lens       a number by page, country…, and /row (phone-lens.mjs)
//   POST /api/phone/ask       a question for Claude; GET ?id= brings the answer
//   GET /api/phone/live       who is here now

import { goalName } from '../shared/goal-name.js';
import { addDays, weekdayBaseline, weekdayName } from './calendar.mjs';
import { isRunning, RUNNING } from './phone-public.mjs';
import { ValidationError } from './store.mjs';
import { causeFor } from './story.mjs';
import { clockIn, localDay, localHour } from './day.mjs';

export const PHONE_RANGES = { today: 1, '7d': 7, '28d': 28, '90d': 90, '1y': 365 };
const BEFORE = { '7d': 'the 7 days before', '28d': 'the 28 days before', '90d': 'the 90 days before', '1y': 'the year before' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// How a usual day fills up by the hour, for numbers that only come per day.
const DAY_SHAPE = [2, 1, 1, 1, 1, 2, 3, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 5, 5, 5, 5, 4, 2];
const LOOKBACK = 28;
const OWN_SHAPE = 24; // visits over two days before they say how a site's own day goes

const sum = (list) => list.reduce((a, b) => a + (b || 0), 0);
export const dayLabel = (iso) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const amount = (v, currency) => new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: v < 100 && v % 1 ? 2 : 0 }).format(v);
const hourLabel = (h) => `${h % 12 || 12} ${h % 24 < 12 ? 'am' : 'pm'}`;

/* ---------- Pure helpers (unit-tested) ---------- */

// Small wobbles are not news: a gap has to beat the noise a count this size has.
export function isSame(gap, usual, money = false) {
  if (money) return Math.abs(gap) < Math.max(0.5, usual * 0.1);
  return Math.abs(gap) < Math.max(3, Math.sqrt(Math.max(0, usual)), usual * 0.05);
}

// What kind of place a source is, which picks its colour and icon.
export function placeOf(source) {
  const s = String(source).toLowerCase();
  if (/chatgpt|openai|claude|perplexity|gemini|copilot|\bai\b/.test(s)) return 'ai';
  if (/reddit|hacker news|ycombinator|product ?hunt|indie ?hackers|lobste|dev\.to|devto/.test(s)) return 'community';
  if (/linkedin|twitter|^x$|x\.com|t\.co|facebook|instagram|bluesky|mastodon|youtube|threads/.test(s)) return 'social';
  if (/google|bing|duckduckgo|yahoo|ecosia|brave|yandex|baidu/.test(s)) return 'search';
  if (/mail|newsletter|substack|beehiiv/.test(s)) return 'email';
  if (/direct|not set|unknown/.test(s)) return 'direct';
  return 'other';
}

// The share of a usual day that has passed, from hourly counts (or the usual shape).
export function dayShare(hours, clock) {
  const list = hours && sum(hours) ? hours : DAY_SHAPE;
  const h = Math.min(23, Math.floor(clock));
  return (sum(list.slice(0, h)) + list[h] * Math.min(1, clock - h)) / sum(list);
}

// The biggest changes, and one last row so they always add up to the whole gap.
export function reasons(rows, gap, { keep = 4, floor = 3 } = {}) {
  const moved = rows.map((r) => ({ ...r, by: Math.round(r.by) })).filter((r) => Math.abs(r.by) >= floor)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, keep);
  if (!moved.length) return [];
  const rest = Math.round(gap) - sum(moved.map((r) => r.by));
  return rest ? [...moved, { name: 'Everything else', place: 'rest', by: rest }] : moved;
}

// "Your Reddit post: Why I moved" → "Why I moved".
export const cleanTitle = (label) => String(label || '').replace(/^your [\w. -]+ post: /i, '').replace(/^deploy: /i, '').trim();

export function sentence({ gap, usual, range, day = '', money = false, currency = '', plain = false }) {
  const on = day ? `On ${day}, ` : '';
  if (usual === null || (!usual && gap)) return { text: day ? `On ${day}` : '', tone: 'plain' };
  const n = money && currency ? amount(Math.abs(gap), currency) : Math.round(Math.abs(gap)).toLocaleString('en-US');
  // Spending more is neither good nor bad by itself.
  const tone = plain ? 'plain' : gap > 0 ? 'good' : 'bad';
  const than = range === 'today' ? 'usual' : BEFORE[range];
  if (isSame(gap, usual, money)) return { text: day ? `On ${day}, about as usual` : `About the same as ${than}`, tone: 'plain' };
  return { text: `${on}${n} ${gap > 0 ? 'more' : money ? 'less' : 'fewer'} than ${than}`, tone };
}

// Daily values into weeks (counted back from the last day) or calendar months. `latest`: a running
// total, which ends a week where it stands instead of adding up.
export function bucket(days, by, latest = false) {
  if (by === 'week') {
    const out = [];
    for (let end = days.length; end - 7 >= 0; end -= 7) out.unshift({ from: days[end - 7].date, to: days[end - 1].date, v: latest ? days[end - 1].v || 0 : sum(days.slice(end - 7, end).map((d) => d.v)) });
    return out;
  }
  const out = [];
  for (const d of days) {
    const key = d.date.slice(0, 7);
    if (out.at(-1)?.key !== key) out.push({ key, from: d.date, to: d.date, v: 0 });
    if (!latest) out.at(-1).v += d.v || 0;
    else if (d.v !== null) out.at(-1).v = d.v;
    out.at(-1).to = d.date;
  }
  return out;
}

// Several deploys in one day are one line; everything else stands alone.
export function tidyEvents(events) {
  const out = [];
  const deploys = new Map();
  for (const e of events) {
    if (e.kind !== 'deploy') { out.push(e); continue; }
    const key = `${e.date}|${e.scope || ''}`;
    if (deploys.has(key)) deploys.get(key).more += 1;
    else { const d = { ...e, more: 0 }; deploys.set(key, d); out.push(d); }
  }
  return out.map((e) => (e.more ? { ...e, label: `${e.more + 1} updates went live` } : e));
}

export { goalName };

// A source that moved next to a post of yours there says so. It's a hint, not proof.
export function withHint(name, events) {
  const cause = causeFor({ kind: 'source', key: name }, events.filter((e) => e.kind === 'post'));
  return { name, place: placeOf(name), ...(cause ? { hint: cleanTitle(cause.label) } : {}) };
}

export const isMoney = (metric) => metric === 'spent' || metric === 'earned';
export const UNIT = { visits: ['visit', 'visits'], search: ['click from search', 'clicks from search'], spent: ['spent on ads', 'spent on ads'], earned: ['from ads', 'from ads'], ...RUNNING };

// Which numbers Trends shows: all but the ones you turned off (`off`, by id), so a new one is there by itself.
// When the rest are gone (a service was disconnected), the first one left shows anyway.
export function choicesOf(numbers, off = []) {
  const choices = numbers.map((n) => ({ ...n, on: !off.includes(n.id) }));
  const first = choices.find((n) => n.id !== 'live') || choices[0];
  if (first && !choices.some((n) => n.on)) first.on = true;
  return choices;
}
const MOST_OFF = 200; // ids kept for one site

/* ---------- The phone's views ---------- */

export function createPhone({ calendar, history = null, engines, store, customMetrics = null, numbers: added = null, open = null, now = () => new Date() }) {
  const today = () => localDay(now());
  const clock = () => localHour(now());

  // Products without a website, which have only what anybody can see (phone-public.mjs).
  async function alone() {
    if (!open) return [];
    const [all, { products = [], extensions = [] }] = await Promise.all([store.sites(), store.get()]);
    const [has, tracked] = [new Set(all.map((s) => s.id)), new Set(extensions.map((x) => x.id))];
    return products.filter((p) => !has.has(p.siteId) && (p.repos?.length || p.extensionIds?.some((id) => tracked.has(id)))).map((p) => ({ id: `product:${p.id}`, name: p.label, alone: true }));
  }

  async function sitesFor(site) {
    const all = await store.sites();
    if (/^product:/.test(site)) {
      if ((await alone()).some((p) => p.id === site)) return [];
      throw new ValidationError('Unknown site.');
    }
    if (site === 'all') return all.some((s) => !s.demo) || (await alone()).length ? all.filter((s) => !s.demo) : all;
    const one = all.find((s) => s.id === site);
    if (!one) throw new ValidationError('Unknown site.');
    return [one];
  }

  const named = async () => [...(await sitesFor('all')).map((s) => ({ id: s.id, name: s.label || s.host })), ...await alone()];

  // The last whole day Google has sent for every site in view, and when it last answered.
  // Days after that are unknown, not zero.
  async function heard(site) {
    const ids = new Set((await sitesFor(site)).filter((s) => !s.demo).map((s) => s.id));
    const rows = (history?.status?.().sites || []).filter((r) => ids.has(r.site));
    const day = (at) => localDay(at);
    const oldest = (key) => { const list = rows.map((r) => r[key]).filter(Boolean); return list.length ? day(Math.min(...list)) : ''; };
    const [visits, search] = [oldest('ga_at'), oldest('sc_at')];
    return {
      visits: visits ? (visits === today() ? visits : addDays(visits, -1)) : '',
      // Google's newest two search days are still filling up.
      search: search ? addDays(search, -2) : '',
      since: visits && visits < today() ? visits : '',
      signIn: rows.some((r) => /sign in/i.test(r.error || '')),
    };
  }

  // Which numbers this view has. A goal is anything the site's own goals count.
  async function menu({ site = 'all' } = {}) {
    const to = today();
    const [all, metrics, goals, anybody] = await Promise.all([
      named(),
      calendar.metrics({ site, from: addDays(to, -(LOOKBACK - 1)), to }),
      calendar.breakdown({ site, by: 'goal', from: addDays(to, -(LOOKBACK - 1)), to, limit: 30 }).catch(() => ({ rows: [] })),
      open ? open.numbers(site).catch(() => []) : [],
    ]);
    const list = await sitesFor(site);
    const numbers = [];
    if (list.some((s) => s.demo || s.propertyId)) numbers.push({ id: 'live', name: 'Live' });
    // Nobody counted yet, but there is something to show: Trends opens on that instead.
    if (metrics.totals.sessions !== null) numbers.push({ id: 'visits', name: 'Visits', ...(!metrics.totals.sessions && anybody.length ? { quiet: true } : {}) });
    if (metrics.totals.clicks !== null) numbers.push({ id: 'search', name: 'Search' });
    // Goals are the results, not the steps on the way. One site shows all of them, even at zero, so
    // a goal you just set is there; across all sites, only those something has counted lately.
    // All the stars there are say more than the new ones of a day.
    const seen = new Set(anybody.some((n) => n.id === 'stars') ? ['New stars'] : []);
    for (const g of goals.rows) {
      const key = goalName(g.key, list);
      const counted = Boolean(g.value || g.previous);
      if (g.role === 'step' || seen.has(key) || (!counted && list.length > 1)) continue;
      seen.add(key);
      numbers.push({ id: `goal:${key}`, name: goalName(g.label || g.key, list), ...(counted ? {} : { quiet: true }) });
    }
    // A goal you set that can't be read still has its place, and says what to do about it.
    if (list.length === 1) for (const b of goals.blocked || []) if (!seen.has(b.key)) numbers.push({ id: `goal:${b.key}`, name: b.key, quiet: true });
    numbers.push(...anybody, ...await owned(list));
    if (metrics.days.some((d) => d.earned !== null)) numbers.push({ id: 'earned', name: 'Ad income' });
    if (metrics.days.some((d) => d.spent !== null)) numbers.push({ id: 'spent', name: 'Ad spend' });
    const choices = choicesOf(numbers, (await store.get?.())?.trendsOff?.[ownerOf(site, all)]);
    return { sites: all, site, numbers: choices.filter((n) => n.on).map(({ on, ...n }) => n), choices };
  }

  // Each site has its own, and all of them together too. With only one, "all" is that one.
  const ownerOf = (site, all) => (site === 'all' && all.length === 1 ? all[0].id : site);

  // Only what's turned off, so nothing here waits for the numbers themselves.
  async function hidden({ site = 'all' } = {}) {
    await sitesFor(site);
    return { off: (await store.get?.())?.trendsOff?.[ownerOf(site, await named())] || [] };
  }

  // Turns a number on or off in Trends. Nothing else changes: it's still counted, and still on Home.
  async function setShown({ site, id, on } = {}) {
    if (typeof site !== 'string' || typeof id !== 'string' || !id || id.length > 300 || typeof on !== 'boolean') throw new ValidationError('Pick a number to turn on or off.');
    const { sites: all, choices } = await menu({ site });
    if (!on && !choices.some((n) => n.id === id)) throw new ValidationError('That number isn’t here any more.');
    const place = ownerOf(site, all);
    await store.update((s) => {
      const was = s.trendsOff?.[place] || [];
      if (!on && !choicesOf(choices, was).some((n) => n.on && n.id !== id)) throw new ValidationError('One number has to stay on.');
      const off = [...was.filter((x) => x !== id), ...(on ? [] : [id])].slice(-MOST_OFF);
      // What was kept for a product that's gone goes too.
      const here = new Set(['all', ...all.map((x) => x.id), place]);
      const kept = Object.entries(s.trendsOff || {}).filter(([k]) => here.has(k) && k !== place);
      s.trendsOff = Object.fromEntries([...kept, ...(off.length ? [[place, off]] : [])]);
    });
    return { ok: true };
  }

  // No numbers looked up, so nothing here waits for Google.
  const sites = async () => ({ sites: (await named()).filter((s) => !s.alone) });

  // Numbers read from the user's own databases, by name. Only listed here: nothing is asked of them yet.
  async function owned(list) {
    const ids = new Set(list.filter((s) => !s.demo).map((s) => s.id));
    const all = (await customMetrics?.list().catch(() => [])) || [];
    const own = await added?.([...ids]).catch(() => []) || [];
    return [...all.filter((m) => ids.has(m.siteId)).map((m) => ({ id: `metric:${m.id}`, name: m.label })), ...own.map((n) => ({ id: `job:${n.id}`, name: (list.length > 1 && n.name) || n.label }))];
  }

  // One number per day: [{ date, v }], oldest first. v is null where nothing has been reported yet.
  async function daily(site, metric, from, to) {
    if (open && isRunning(metric)) return open.daily(site, metric, from, to);
    if (metric.startsWith('job:')) {
      const own = (await added?.((await sitesFor(site)).map((s) => s.id)) || []).find((n) => `job:${n.id}` === metric);
      if (!own) throw new ValidationError('That number isn’t set up for this site.');
      const days = Array.from({ length: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 }, (_, i) => addDays(from, i));
      return { summary: own.counts ? 'sum' : 'latest', money: Boolean(own.currency), currency: own.currency || '', days: days.map((date) => ({ date, v: own.points[date] ?? null })), errors: [] };
    }
    if (/^(goal|metric):/.test(metric)) {
      const list = await sitesFor(site);
      const res = await calendar.breakdown({ site, by: 'goal', from, to, daily: true, limit: 100 });
      const mine = metric.startsWith('goal:') ? metric.slice(5) : metric;
      const rows = res.rows.filter((r) => goalName(r.key, list) === mine);
      const stuck = !rows.length && (res.blocked || []).find((b) => goalName(b.key, list) === mine);
      if (stuck) return { days: [], errors: res.errors || [], blocked: { why: stuck.why } };
      if (!rows.length) throw new ValidationError('That number isn’t set up for this site.');
      // An average or a latest value has no zero days either: a day without one is a gap.
      const summary = rows[0].summary || 'sum';
      const unknown = (i) => (summary !== 'sum' || rows.some((r) => r.late)) && rows.every((r) => r.days[i] === null);
      return { summary, days: res.dates.map((date, i) => ({ date, v: unknown(i) ? null : sum(rows.map((r) => r.days[i])) })), errors: res.errors || [] };
    }
    const field = { visits: 'sessions', search: 'clicks', spent: 'spent', earned: 'earned' }[metric];
    if (!field) throw new ValidationError('Unknown number.');
    const res = await calendar.metrics({ site, from, to });
    const known = await heard(site);
    const until = known[metric] || '';
    return { since: known.since, signIn: Boolean(known.since) && known.signIn, days: res.days.map((d) => ({ date: d.date, v: until && d.date > until ? null : d[field] })), currency: res.currency, errors: res.errors || [] };
  }

  // Hour by hour for visits: today, and the same weekday one and two weeks back.
  async function hoursFor(site, date) {
    if (!history?.hours) return null;
    const list = (await sitesFor(site)).filter((s) => !s.demo && s.propertyId);
    if (!list.length) return null;
    const read = (d) => Promise.all(list.map((s) => history.hours(s, d).catch(() => null)));
    const [day, one, two] = await Promise.all([read(date), read(addDays(date, -7)), read(addDays(date, -14))]);
    const usual = list.map((_, i) => Array.from({ length: 24 }, (_h, h) => (one[i]?.[h] || 0) + (two[i]?.[h] || 0)));
    const all = sum(usual.map(sum));
    return {
      day: Array.from({ length: 24 }, (_, h) => sum(day.map((r) => r?.[h]))),
      // How much of a usual day is over: each site by the clock its visits are counted on, the busier the more it weighs.
      share: sum(list.map((s, i) => dayShare(sum(usual[i]) < OWN_SHAPE ? null : usual[i], clockIn(history.timeZone?.(s), date, now())) * (all ? sum(usual[i]) / all : 1 / list.length))),
    };
  }

  async function number({ site = 'all', metric = 'visits', range = 'today' } = {}) {
    const span = PHONE_RANGES[range];
    if (!span) throw new ValidationError('Unknown range.');
    const t = today();
    const isToday = range === 'today';
    const to = isToday || isRunning(metric) ? t : addDays(t, -1);
    // Today needs the weeks before it for "usual"; a range needs the same span before it.
    // A few spare days: search reports late, and its range then ends on its last day.
    const planned = addDays(to, -(isToday ? 6 : span - 1));
    const first = addDays(planned, -Math.min(isToday ? LOOKBACK : Math.max(LOOKBACK, span) + 7, 499 - span));
    const { days, currency = '', errors, since = '', signIn = false, blocked = null, summary = 'sum', money = isMoney(metric) } = await daily(site, metric, first, to);
    const latest = summary === 'latest';
    const map = new Map(days.map((d) => [d.date, d.v || 0]));
    const base = { site, metric, range, currency, money, unit: UNIT[metric] || ['', ''], errors: errors.map((e) => e.site), since: since ? dayLabel(since) : '', signIn };
    const next = (d) => weekdayBaseline(map, d, { start: first });
    const last = days.findLast((d) => d.v !== null)?.date;
    const from = isToday || !last ? planned : addDays(last, -(span - 1));
    if (!last) return { ...base, ...(blocked ? { blocked } : {}), value: null, sentence: { text: '', tone: 'plain' }, line: null };

    if (isToday && last === t && metric === 'visits') {
      const hours = await hoursFor(site, t).catch(() => null);
      const share = hours?.share ?? dayShare(null, clock());
      const value = map.get(t);
      const whole = next(t);
      const usual = whole === null ? null : whole * share;
      const h = Math.floor(clock());
      const shape = hours && sum(hours.day) ? hours.day : null;
      const before = dayShare(null, clock());
      // Added up through the day, ending on the day's own number.
      const soFar = Array.from({ length: h + 1 }, (_, i) => (shape
        ? value * (sum(shape.slice(0, i)) / Math.max(1, sum(shape.slice(0, h + 1))))
        : value * (dayShare(null, i) / before)));
      const now = Math.max(clock(), 0.1);
      const points = [...soFar.map((v, i) => ({ at: i, v: Math.round(v) })), { at: now, v: value }];
      const gap = usual === null ? 0 : value - usual;
      return {
        ...base, value, sentence: sentence({ gap, usual, range }),
        line: {
          max: now, points: points.map((p, i) => ({ ...p, say: i === points.length - 1 ? 'So far today' : p.at ? `By ${hourLabel(p.at)}` : 'At midnight' })),
          // The day so far, up to now. An hour too close to "Now" would run into it.
          ticks: [...[0, 6, 12, 18].filter((at) => at < now * 0.82).map((at) => ({ at, text: hourLabel(at) })), { at: now, text: 'Now' }],
        },
      };
    }

    // A running total is where it stands, against where it stood.
    if (latest) {
      const seen = days.filter((d) => d.v !== null);
      const start = isToday ? addDays(last, -6) : from;
      const then = seen.findLast((d) => d.date <= addDays(last, isToday ? -1 : -span))?.v ?? null;
      const value = seen.at(-1).v;
      const gap = then === null ? 0 : Math.round((value - then) * 100) / 100;
      const text = then === null ? '' : `${gap ? `${Math.abs(gap).toLocaleString('en-US')} ${gap > 0 ? 'more' : 'fewer'} than` : 'The same as'} ${isToday ? 'the day before' : `${span} days before`}`;
      return { ...base, value, sentence: { text, tone: gap > 0 ? 'good' : gap ? 'bad' : 'plain' }, line: lineOf({ shown: seen.filter((d) => d.date >= start), range, today: t, latest }) };
    }

    // Seven days ending on the last day that has reported, for numbers that come per day.
    const start = isToday ? addDays(last, -6) : from;
    const shown = days.filter((d) => d.date >= start && d.date <= last);
    let value = isToday ? map.get(last) : sum(shown.map((d) => d.v));
    let usual;
    if (isToday) {
      usual = next(last);
      if (usual !== null && last === t) usual *= dayShare(null, clock());
    } else {
      const prevTo = addDays(from, -1);
      const prevFrom = addDays(from, -span);
      usual = prevFrom >= first ? sum(days.filter((d) => d.date >= prevFrom && d.date <= prevTo).map((d) => d.v)) : sum((await daily(site, metric, prevFrom, prevTo)).days.map((d) => d.v));
    }
    value = Math.round(value * 100) / 100;
    const gap = usual === null ? 0 : value - usual;
    const day = isToday && last !== t ? (last === addDays(t, -1) ? 'yesterday' : last > addDays(t, -7) ? weekdayName(last) : dayLabel(last)) : '';
    const said = sentence({ gap, usual, range, day: day === 'yesterday' ? '' : day, money: base.money, currency, plain: metric === 'spent' });
    if (day === 'yesterday') said.text = said.text ? `Yesterday, ${said.text[0].toLowerCase()}${said.text.slice(1)}` : 'Yesterday';
    return {
      ...base, value, sentence: said,
      line: lineOf({ shown, range, today: t }),
    };
  }

  function lineOf({ shown, range, today: t, latest = false }) {
    if (range === '90d' || range === '1y') {
      const by = range === '90d' ? 'week' : 'month';
      const groups = bucket(shown, by, latest);
      // A month cut short at either end would look like a drop.
      const whole = by === 'month' ? groups.filter((g, i) => (i > 0 || g.from.endsWith('-01')) && (i < groups.length - 1 || addDays(g.to, 1).endsWith('-01'))) : groups;
      const list = whole.length > 2 ? whole : groups;
      return {
        max: list.length - 1,
        points: list.map((g, i) => ({ at: i, v: g.v, say: by === 'week' ? `Week of ${dayLabel(g.from)}` : `In ${MONTHS[Number(g.from.slice(5, 7)) - 1]}` })),
        ticks: list.map((g, i) => ({ at: i, text: by === 'month' ? MONTHS[Number(g.from.slice(5, 7)) - 1][0] : i && list[i - 1].from.slice(5, 7) !== g.from.slice(5, 7) ? MONTHS[Number(g.from.slice(5, 7)) - 1] : '' })).filter((x) => x.text),
      };
    }
    const n = shown.length;
    const name = (d) => (d === t ? 'today' : n > 7 ? `on ${dayLabel(d)}` : `on ${weekdayName(d)}`);
    return {
      max: n - 1,
      points: shown.map((d, i) => ({ at: i, v: d.v || 0, say: `${name(d.date)[0].toUpperCase()}${name(d.date).slice(1)}` })),
      ticks: shown.map(({ date: d }, at) => ({ at, text: n > 7 ? (at % 7 ? '' : dayLabel(d)) : weekdayName(d).slice(0, 3) })).filter((x) => x.text),
    };
  }

  /* --- who is here now --- */

  async function live({ site = 'all' } = {}) {
    const list = (await sitesFor(site)).filter((s) => s.demo || s.propertyId).slice(0, 6);
    const got = (await Promise.all(list.map((s) => engines.liveDetail(s).then((d) => ({ s, d })).catch(() => null)))).filter(Boolean);
    if (!got.length) return { value: null, points: [], countries: [], devices: [], feed: [], errors: list.map((s) => s.label) };
    const top = (key) => {
      const by = new Map();
      for (const { d } of got) for (const r of d[key] || []) by.set(r.name, (by.get(r.name) || 0) + r.users);
      return [...by].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, n]) => ({ name, n }));
    };
    const many = got.length > 1;
    const EVENT = { sign_up: 'Signed up', purchase: 'Bought something', file_download: 'Downloaded', generate_lead: 'Got in touch' };
    const feed = got.flatMap(({ s, d }) => [
      ...(d.wins || []).map((w) => ({ ago: w.ago, title: EVENT[w.event] || w.event.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), detail: [many && s.label, w.count > 1 && `${w.count} people`].filter(Boolean).join(', '), kind: 'win' })),
      ...(d.feed || []).map((f) => ({ ago: f.ago, title: String(f.page || '').split(' · ')[0] || 'A page', detail: [many && s.label, f.country, { desktop: 'computer', mobile: 'phone' }[f.device] || f.device].filter(Boolean).join(', '), kind: 'visit', place: placeOf(f.source || '') })),
    ]).sort((a, b) => (a.kind === 'win' ? 0 : 1) - (b.kind === 'win' ? 0 : 1) || a.ago - b.ago).slice(0, 12);
    return {
      value: sum(got.map(({ d }) => d.now)),
      // Oldest minute first.
      points: Array.from({ length: 30 }, (_, i) => sum(got.map(({ d }) => d.perMinute?.[29 - i]))),
      countries: top('countries'), devices: top('devices').map((x) => ({ ...x, name: { desktop: 'Computer', mobile: 'Phone', tablet: 'Tablet' }[x.name] || x.name })),
      feed,
      errors: list.filter((s) => !got.some((g) => g.s.id === s.id)).map((s) => s.label),
    };
  }

  return { menu, hidden, setShown, sites, daily, number, live };
}

export function phoneRoutes({ phone, lens, analyst }) {
  const ask = (query, ...keys) => Object.fromEntries(keys.map((k) => [k, query.get(k)]).filter(([, v]) => v));
  return [
    ['GET', /^\/api\/phone$/, async ({ query }) => phone.menu(ask(query, 'site'))],
    ['GET', /^\/api\/phone\/shown$/, async ({ query }) => phone.hidden(ask(query, 'site'))],
    ['POST', /^\/api\/phone\/shown$/, async ({ body }) => phone.setShown(body || {})],
    ['GET', /^\/api\/phone\/sites$/, async () => phone.sites()],
    ['GET', /^\/api\/phone\/number$/, async ({ query }) => phone.number(ask(query, 'site', 'metric', 'range'))],
    ['GET', /^\/api\/phone\/lens$/, async ({ query }) => lens.lens(ask(query, 'site', 'metric', 'by', 'from', 'to', 'back'))],
    ['GET', /^\/api\/phone\/row$/, async ({ query }) => lens.row(ask(query, 'site', 'by', 'key', 'to', 'days'))],
    ['GET', /^\/api\/phone\/ask$/, async ({ query }) => analyst.answer(query.get('id') || '')],
    ['POST', /^\/api\/phone\/ask$/, async ({ body }) => analyst.ask(body || {})],
    ['GET', /^\/api\/phone\/live$/, async ({ query }) => phone.live(ask(query, 'site'))],
  ];
}
