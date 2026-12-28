// The phone app's data: one number at a time, with what changed and what is
// likely next, in plain words. It reads the Calendar's stored history, Live and
// the timeline's events, so it adds no new sources of its own.
//
//   GET /api/phone            sites, and the numbers this view can show
//   GET /api/phone/sites      just the sites, at once (the iPhone's share screen)
//   GET /api/phone/number     one number: value, a sentence, a line, the reasons
//   GET /api/phone/lens       the same number by page, country… (phone-lens.mjs)
//   POST /api/phone/ask       a question for Claude; GET ?id= brings the answer
//   GET /api/phone/live       who is here now
//   GET /api/phone/timeline   what you put out, and what happened after

import { addDays, weekdayBaseline, weekdayName } from './calendar.mjs';
import { ValidationError } from './store.mjs';
import { causeFor } from './story.mjs';

export const PHONE_RANGES = { today: 1, '7d': 7, '28d': 28, '90d': 90, '1y': 365 };
const BEFORE = { '7d': 'the 7 days before', '28d': 'the 28 days before', '90d': 'the 90 days before', '1y': 'the year before' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// How a usual day fills up by the hour, for numbers that only come per day.
const DAY_SHAPE = [2, 1, 1, 1, 1, 2, 3, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 5, 5, 5, 5, 4, 2];
const LOOKBACK = 28;

const sum = (list) => list.reduce((a, b) => a + (b || 0), 0);
const dayLabel = (iso) => `${Number(iso.slice(8))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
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

// Daily values into weeks (counted back from the last day) or calendar months.
export function bucket(days, by) {
  if (by === 'week') {
    const out = [];
    for (let end = days.length; end - 7 >= 0; end -= 7) out.unshift({ from: days[end - 7].date, to: days[end - 1].date, v: sum(days.slice(end - 7, end).map((d) => d.v)) });
    return out;
  }
  const out = [];
  for (const d of days) {
    const key = d.date.slice(0, 7);
    if (out.at(-1)?.key !== key) out.push({ key, from: d.date, to: d.date, v: 0 });
    out.at(-1).v += d.v || 0;
    out.at(-1).to = d.date;
  }
  return out;
}

// Up to `keep` things you put out, on the points of the line they fall on. Posts come first.
const RANK = { post: 0, release: 1, extension: 1, ad: 2, mention: 3, note: 4, custom: 4, deploy: 5 };
export function pins(events, spot, keep = 5) {
  const taken = new Set();
  // Deploys are frequent and small: they live in the timeline, not on the line.
  return events.filter((e) => e.kind !== 'deploy').map((e) => ({ i: spot(e.date), kind: e.kind, place: placeOf(e.label), title: cleanTitle(e.label), date: e.date }))
    .filter((p) => p.i >= 0).sort((a, b) => (RANK[a.kind] ?? 6) - (RANK[b.kind] ?? 6) || b.i - a.i)
    .filter((p) => !taken.has(p.i) && taken.add(p.i)).slice(0, keep).sort((a, b) => a.i - b.i);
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

// In "All sites", a goal's key starts with its site's name. The phone adds the same goal up across sites.
export function goalName(key, sites) {
  const site = sites.length > 1 && sites.find((s) => key.startsWith(`${s.label} `));
  return site ? key.slice(site.label.length + 1) : key;
}

/* ---------- The phone's views ---------- */

export function createPhone({ calendar, history = null, engines, store, now = () => new Date() }) {
  const today = () => now().toLocaleDateString('en-CA');
  const clock = () => now().getHours() + now().getMinutes() / 60;

  async function sitesFor(site) {
    const all = await store.sites();
    if (site === 'all') return all.some((s) => !s.demo) ? all.filter((s) => !s.demo) : all;
    const one = all.find((s) => s.id === site);
    if (!one) throw new ValidationError('Unknown site.');
    return [one];
  }

  const named = (list) => list.map((s) => ({ id: s.id, name: s.label || s.host }));

  // The last whole day Google has sent for every site in view, and when it last answered.
  // Days after that are unknown, not zero.
  async function heard(site) {
    const ids = new Set((await sitesFor(site)).filter((s) => !s.demo).map((s) => s.id));
    const rows = (history?.status?.().sites || []).filter((r) => ids.has(r.site));
    const day = (at) => new Date(at).toLocaleDateString('en-CA');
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
    const [all, metrics, goals] = await Promise.all([
      sitesFor('all'),
      calendar.metrics({ site, from: addDays(to, -(LOOKBACK - 1)), to }),
      calendar.breakdown({ site, by: 'goal', from: addDays(to, -(LOOKBACK - 1)), to, limit: 30 }).catch(() => ({ rows: [] })),
    ]);
    await sitesFor(site);
    const list = await sitesFor(site);
    const numbers = [];
    if (list.some((s) => s.demo || s.propertyId)) numbers.push({ id: 'live', name: 'Live' });
    if (metrics.totals.sessions !== null) numbers.push({ id: 'visits', name: 'Visits' });
    if (metrics.totals.clicks !== null) numbers.push({ id: 'search', name: 'Search' });
    // Goals are the results, not the steps on the way. One site shows all of them, even at zero, so
    // a goal you just set is there; across all sites, only those something has counted lately.
    const seen = new Set();
    for (const g of goals.rows) {
      const key = goalName(g.key, list);
      const counted = Boolean(g.value || g.previous);
      if (g.role === 'step' || seen.has(key) || (!counted && list.length > 1)) continue;
      seen.add(key);
      numbers.push({ id: `goal:${key}`, name: goalName(g.label || g.key, list), ...(counted ? {} : { quiet: true }) });
    }
    // A goal you set that can't be read still has its place, and says what to do about it.
    if (list.length === 1) for (const b of goals.blocked || []) if (!seen.has(b.key)) numbers.push({ id: `goal:${b.key}`, name: b.key, quiet: true });
    if (metrics.days.some((d) => d.earned !== null)) numbers.push({ id: 'earned', name: 'Ad income' });
    if (metrics.days.some((d) => d.spent !== null)) numbers.push({ id: 'spent', name: 'Ad spend' });
    return { sites: named(all), site, numbers };
  }

  // No numbers looked up, so nothing here waits for Google.
  const sites = async () => ({ sites: named(await sitesFor('all')) });

  // One number per day: [{ date, v }], oldest first. v is null where nothing has been reported yet.
  async function daily(site, metric, from, to) {
    if (metric.startsWith('goal:')) {
      const list = await sitesFor(site);
      const res = await calendar.breakdown({ site, by: 'goal', from, to, daily: true, limit: 100 });
      const rows = res.rows.filter((r) => goalName(r.key, list) === metric.slice(5));
      const stuck = !rows.length && (res.blocked || []).find((b) => goalName(b.key, list) === metric.slice(5));
      if (stuck) return { days: [], errors: res.errors || [], blocked: { why: stuck.why } };
      if (!rows.length) throw new ValidationError('That number isn’t set up for this site.');
      const unknown = (i) => rows.some((r) => r.late) && rows.every((r) => r.days[i] === null);
      return { days: res.dates.map((date, i) => ({ date, v: unknown(i) ? null : sum(rows.map((r) => r.days[i])) })), errors: res.errors || [] };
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
    const read = async (d) => {
      const rows = await Promise.all(list.map((s) => history.hours(s, d).catch(() => null)));
      return Array.from({ length: 24 }, (_, h) => sum(rows.map((r) => r?.[h])));
    };
    const [day, one, two] = await Promise.all([read(date), read(addDays(date, -7)), read(addDays(date, -14))]);
    return { day, usual: one.map((v, h) => v + two[h]) };
  }

  const UNIT = { visits: ['visit', 'visits'], search: ['click from search', 'clicks from search'], spent: ['spent on ads', 'spent on ads'], earned: ['from ads', 'from ads'] };

  async function number({ site = 'all', metric = 'visits', range = 'today' } = {}) {
    const span = PHONE_RANGES[range];
    if (!span) throw new ValidationError('Unknown range.');
    const t = today();
    const isToday = range === 'today';
    const to = isToday ? t : addDays(t, -1);
    // Today needs the weeks before it for "usual"; a range needs the same span before it.
    // A few spare days: search reports late, and its range then ends on its last day.
    const planned = addDays(to, -(isToday ? 6 : span - 1));
    const first = addDays(planned, -Math.min(isToday ? LOOKBACK : Math.max(LOOKBACK, span) + 7, 499 - span));
    const { days, currency = '', errors, since = '', signIn = false, blocked = null } = await daily(site, metric, first, to);
    const map = new Map(days.map((d) => [d.date, d.v || 0]));
    // The days the number covers, for the tabs under it.
    const covers = (a, b) => ({ from: a, to: b, back: isToday ? 7 : span });
    const base = { site, metric, range, currency, money: metric === 'spent' || metric === 'earned', unit: UNIT[metric] || ['', ''], errors: errors.map((e) => e.site), since: since ? dayLabel(since) : '', signIn };
    const next = (d) => weekdayBaseline(map, d, { start: first });
    const last = days.findLast((d) => d.v !== null)?.date;
    const from = isToday || !last ? planned : addDays(last, -(span - 1));
    // One day rarely has a post in it, so its Posts tab looks back four weeks.
    const postsFrom = isToday ? addDays(t, -(LOOKBACK - 1)) : from;
    const every = (await calendar.events({ site, from: postsFrom < from ? postsFrom : addDays(from, -1), to: t })).events;
    const events = tidyEvents(every.filter((e) => e.date >= addDays(from, -1)));
    base.posts = every.filter((e) => e.kind !== 'deploy' && e.date >= postsFrom).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30).map(asPost);
    if (!last) return { ...base, ...(blocked ? { blocked } : {}), days: covers(planned, to), value: null, sentence: { text: '', tone: 'plain' }, line: null, changes: [], around: [] };

    if (isToday && last === t && metric === 'visits') {
      const hours = await hoursFor(site, t).catch(() => null);
      const share = dayShare(hours?.usual, clock());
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
        ...base, days: covers(t, t), value, sentence: sentence({ gap, usual, range }),
        line: {
          max: now, points: points.map((p, i) => ({ ...p, say: i === points.length - 1 ? 'So far today' : p.at ? `By ${hourLabel(p.at)}` : 'At midnight' })),
          // The day so far, up to now. An hour too close to "Now" would run into it.
          ticks: [...[0, 6, 12, 18].filter((at) => at < now * 0.82).map((at) => ({ at, text: hourLabel(at) })), { at: now, text: 'Now' }], pins: [],
        },
        changes: usual === null ? [] : await todayReasons(site, t, value, share, gap, events),
        around: events.filter((e) => e.date >= addDays(t, -1)).map(asPost).reverse(),
      };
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
      ...base, days: covers(isToday ? last : start, last), value, sentence: said,
      line: lineOf({ shown, range, events, today: t }),
      changes: metric === 'visits' ? await rangeReasons(site, 'source', isToday ? last : start, last, gap, events, isToday ? 7 : 0)
        : metric === 'search' ? await rangeReasons(site, 'query', isToday ? last : start, last, gap, events, isToday ? 7 : 0) : [],
      around: events.filter((e) => e.date >= start).map(asPost).reverse().slice(0, 8),
    };
  }

  function lineOf({ shown, range, events, today: t }) {
    if (range === '90d' || range === '1y') {
      const by = range === '90d' ? 'week' : 'month';
      const groups = bucket(shown, by);
      // A month cut short at either end would look like a drop.
      const whole = by === 'month' ? groups.filter((g, i) => (i > 0 || g.from.endsWith('-01')) && (i < groups.length - 1 || addDays(g.to, 1).endsWith('-01'))) : groups;
      const list = whole.length > 2 ? whole : groups;
      return {
        max: list.length - 1,
        points: list.map((g, i) => ({ at: i, v: g.v, say: by === 'week' ? `Week of ${dayLabel(g.from)}` : `In ${MONTHS[Number(g.from.slice(5, 7)) - 1]}` })),
        ticks: list.map((g, i) => ({ at: i, text: by === 'month' ? MONTHS[Number(g.from.slice(5, 7)) - 1][0] : i && list[i - 1].from.slice(5, 7) !== g.from.slice(5, 7) ? MONTHS[Number(g.from.slice(5, 7)) - 1] : '' })).filter((x) => x.text),
        pins: pins(events, (d) => list.findIndex((g) => d >= g.from && d <= g.to)),
      };
    }
    const n = shown.length;
    const name = (d) => (d === t ? 'today' : n > 7 ? `on ${dayLabel(d)}` : `on ${weekdayName(d)}`);
    return {
      max: n - 1,
      points: shown.map((d, i) => ({ at: i, v: d.v || 0, say: `${name(d.date)[0].toUpperCase()}${name(d.date).slice(1)}` })),
      ticks: shown.map(({ date: d }, at) => ({ at, text: n > 7 ? (at % 7 ? '' : dayLabel(d)) : weekdayName(d).slice(0, 3) })).filter((x) => x.text),
      pins: pins(events, (d) => shown.findIndex((x) => x.date === d)),
    };
  }

  // A source that moved next to a post of yours there says so. It's a hint, not proof.
  const withHint = (name, events) => {
    const cause = causeFor({ kind: 'source', key: name }, events.filter((e) => e.kind === 'post'));
    return { name, place: placeOf(name), ...(cause ? { hint: cleanTitle(cause.label) } : {}) };
  };

  async function todayReasons(site, t, value, share, gap, events) {
    const res = await calendar.breakdown({ site, by: 'source', from: addDays(t, -LOOKBACK), to: t, daily: true, limit: 60 }).catch(() => null);
    if (!res || !sum(res.rows.map((r) => r.days.at(-1)))) return [];
    const near = events.filter((e) => e.date >= addDays(t, -1));
    // The two reports can be minutes apart: sources never count past the day's own number.
    const scale = Math.min(1, value / sum(res.rows.map((r) => r.days.at(-1))));
    return reasons(res.rows.map((r) => {
      const byDate = new Map(res.dates.map((d, i) => [d, r.days[i] || 0]));
      const by = r.days.at(-1) * scale - (weekdayBaseline(byDate, t, { start: res.dates[0] }) || 0) * share;
      return { ...withHint(r.key, by > 0 ? near : []), by };
    }), gap);
  }

  async function rangeReasons(site, by, from, to, gap, events, back = 0) {
    const res = await calendar.breakdown({ site, by, from, to, limit: 100, back }).catch(() => null);
    if (!res) return [];
    const rows = res.rows.map((r) => ({ ...(by === 'query' ? { name: r.key, place: 'search', query: true } : withHint(r.key, r.value > r.previous ? events : [])), by: r.value - r.previous }));
    // One search day is compared with a usual one, its queries with last week: they needn't add up.
    return back ? reasons(rows, sum(rows.map((r) => Math.round(r.by))), { keep: 5 }).filter((r) => r.place !== 'rest') : reasons(rows, gap);
  }

  const asPost = (e) => ({ title: cleanTitle(e.label), kind: e.kind, place: placeOf(e.label), date: e.date, when: whenOf(e.date), url: e.url || '' });
  function whenOf(d) {
    const t = today();
    if (d === t) return 'Today';
    if (d === addDays(t, -1)) return 'Yesterday';
    return d > addDays(t, -7) ? weekdayName(d) : dayLabel(d);
  }

  /* --- who is here now --- */

  async function live({ site = 'all' } = {}) {
    const list = (await sitesFor(site)).filter((s) => s.demo || s.propertyId).slice(0, 6);
    const got = (await Promise.all(list.map((s) => engines.liveDetail(s).then((d) => ({ s, d })).catch(() => null)))).filter(Boolean);
    if (!got.length) return { value: null, points: [], facts: [], feed: [], errors: list.map((s) => s.label) };
    const top = (key) => {
      const by = new Map();
      for (const { d } of got) for (const r of d[key] || []) by.set(r.name, (by.get(r.name) || 0) + r.users);
      return [...by].sort((a, b) => b[1] - a[1])[0];
    };
    const country = top('countries');
    const device = top('devices');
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
      facts: [country && { n: country[1], text: country[0] }, device && { n: device[1], text: { desktop: 'On a computer', mobile: 'On a phone', tablet: 'On a tablet' }[device[0]] || device[0] }].filter(Boolean),
      feed,
      errors: list.filter((s) => !got.some((g) => g.s.id === s.id)).map((s) => s.label),
    };
  }

  /* --- what you put out, and what happened after --- */

  async function timeline({ site = 'all', metric = 'visits' } = {}) {
    const t = today();
    const from = addDays(t, -(LOOKBACK - 1));
    const back = addDays(t, -89);
    const [{ days, currency = '', since = '', signIn = false }, got] = await Promise.all([daily(site, metric, addDays(back, -LOOKBACK), t), calendar.events({ site, from: back, to: t })]);
    const map = new Map(days.map((d) => [d.date, d.v || 0]));
    const reported = days.findLast((d) => d.v !== null)?.date || '';
    const list = tidyEvents([...got.events].sort((a, b) => a.date.localeCompare(b.date))).reverse();
    // The day it went out and the day after, against the same weekdays before.
    const posted = new Set(got.events.filter((e) => e.kind === 'post').map((e) => e.date));
    const effect = ({ date, kind }) => {
      const next = addDays(date, 1);
      // A post in the same two days would take the credit, so nothing else claims it.
      if (kind !== 'post' && (posted.has(date) || posted.has(next))) return { text: '', tone: 'plain' };
      if (next >= t || next > reported) return { text: 'Too early', tone: 'plain' };
      const usual = (weekdayBaseline(map, date, { start: days[0].date }) || 0) + (weekdayBaseline(map, next, { start: days[0].date }) || 0);
      const gap = (map.get(date) || 0) + (map.get(next) || 0) - usual;
      if (isSame(gap, usual, metric === 'spent' || metric === 'earned')) return { text: 'Same', tone: 'plain' };
      return { text: `${gap > 0 ? '+' : '−'}${Math.round(Math.abs(gap)).toLocaleString('en-US')}`, tone: metric === 'spent' ? 'plain' : gap > 0 ? 'good' : 'bad' };
    };
    const shown = days.filter((d) => d.date >= from);
    return {
      site, metric, currency, money: metric === 'spent' || metric === 'earned', unit: UNIT[metric] || ['', ''],
      since: since ? dayLabel(since) : '', signIn,
      value: shown.some((d) => d.v !== null) ? Math.round(sum(shown.map((d) => d.v)) * 100) / 100 : null,
      days: shown.map((d) => ({ date: d.date, v: d.v || 0, say: dayLabel(d.date), dots: [...new Set(list.filter((e) => e.date === d.date && e.kind !== 'deploy').map((e) => (e.kind === 'post' ? placeOf(e.label) : e.kind)))].slice(0, 2) })),
      items: list.slice(0, 80).map((e) => ({ ...asPost(e), id: e.id, month: MONTHS[Number(e.date.slice(5, 7)) - 1], effect: effect(e) })),
    };
  }

  return { menu, sites, number, live, timeline };
}

export function phoneRoutes({ phone, lens, analyst }) {
  const ask = (query, ...keys) => Object.fromEntries(keys.map((k) => [k, query.get(k)]).filter(([, v]) => v));
  return [
    ['GET', /^\/api\/phone$/, async ({ query }) => phone.menu(ask(query, 'site'))],
    ['GET', /^\/api\/phone\/sites$/, async () => phone.sites()],
    ['GET', /^\/api\/phone\/number$/, async ({ query }) => phone.number(ask(query, 'site', 'metric', 'range'))],
    ['GET', /^\/api\/phone\/lens$/, async ({ query }) => lens.lens(ask(query, 'site', 'metric', 'by', 'from', 'to', 'back'))],
    ['GET', /^\/api\/phone\/ask$/, async ({ query }) => analyst.answer(query.get('id') || '')],
    ['POST', /^\/api\/phone\/ask$/, async ({ body }) => analyst.ask(body || {})],
    ['GET', /^\/api\/phone\/live$/, async ({ query }) => phone.live(ask(query, 'site'))],
    ['GET', /^\/api\/phone\/timeline$/, async ({ query }) => phone.timeline(ask(query, 'site', 'metric'))],
  ];
}
