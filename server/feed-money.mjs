// Money in the feed: one post for the last 7 days (what came in, what you spent on ads, what it costs to
// run), and a post of its own for a day that brought far more than usual, or for a bill.
//
// A flow is money that came in or went out, day by day:
//   { id, dir: 'in' | 'out', name, told (its name in a post of its own), sub, product, currency, days: Map(date → amount), through, source, via, link, open }
// `through` is the last day its source has told. A cost is what keeps things running, which isn't told per day:
//   { id, name, sub, amount, currency, kind: 'estimate' | 'month' | 'charged' | 'invoice', day, via, link }
// Currencies are never added together.
import { moneyText } from '../shared/sitelens/money.js';
import { addDays } from './calendar.mjs';
import { resultDays } from './feed.mjs';
import { dayName, listed, openNumber } from './phone-home-words.mjs';

const WEEK = 7;
const STOOD_OUT = 3; // times a usual day
const LATE = 3; // days a source may be behind before the week no longer waits for it
const sum = (list) => list.reduce((a, b) => a + b, 0);
const cents = (v) => Math.round(v * 100) / 100;
const over = (flow, end, n = WEEK) => cents(sum(Array.from({ length: n }, (_, i) => flow.days.get(addDays(end, -i)) || 0)));

// The week's amounts, per currency, the flows' own order: [[currency, now, before]]
function totals(flows, end) {
  const by = new Map();
  for (const f of flows) {
    const [now, before] = by.get(f.currency) || [0, 0];
    by.set(f.currency, [cents(now + over(f, end)), cents(before + over(f, addDays(end, -WEEK)))]);
  }
  return [...by].map(([currency, [now, before]]) => [currency, now, before]);
}
const said = (list) => listed(list.map(([currency, v]) => moneyText(v, currency)));

function against(list) {
  if (list.length !== 1) return '';
  const [currency, now, before] = list[0];
  if (!before) return now ? 'Nothing came in the week before.' : '';
  const gap = cents(now - before);
  return !gap ? 'The same as the week before.' : `${moneyText(Math.abs(gap), currency)} ${gap > 0 ? 'more' : 'less'} than the week before.`;
}

const COST = {
  estimate: (c) => [`about ${moneyText(c.amount, c.currency)}`, 'a month'],
  month: (c) => [moneyText(c.amount, c.currency), 'this month'],
  charged: (c) => [moneyText(c.amount, c.currency), 'in the last 28 days'],
  invoice: (c, today) => [moneyText(c.amount, c.currency), `billed ${dayName(c.day, today)}`],
};

// The money post, or null when there's no money to tell of. `date`: with nothing moving, what it costs
// to run is told once a week, on its Monday, instead of on top of every day.
export function moneyWeek({ flows = [], costs = [] }, { today, own = false }) {
  const last = addDays(today, -1);
  const reports = flows.filter((f) => f.dir === 'in').map((f) => f.through || last).filter((d) => d >= addDays(last, -LATE));
  const end = [...reports, last].sort()[0];
  const moved = flows.filter((f) => over(f, end) || over(f, addDays(end, -WEEK)));
  const ins = moved.filter((f) => f.dir === 'in').sort((a, b) => a.currency.localeCompare(b.currency) || over(b, end) - over(a, end));
  const outs = moved.filter((f) => f.dir === 'out' && over(f, end));
  const paid = costs.filter((c) => c.amount > 0);
  if (!ins.length && !outs.length && !paid.length) return null;

  const made = totals(ins, end);
  const got = made.filter(([, now]) => now);
  const spent = totals(outs, end);
  const monthly = [...new Set(paid.map((c) => c.currency))].map((currency) => [currency, sum(paid.filter((c) => c.currency === currency).map((c) => c.amount))]);
  const title = got.length ? (got.every(([, now]) => now > 0) ? `You made ${said(got)}` : 'You gave back more than you made')
    : ins.length ? 'No money came in' : outs.length ? `You spent ${said(spent)} on ads` : `Running ${own ? 'it' : 'your products'} costs about ${said(monthly)} a month`;
  // The days up to the last one everything has reported, when they can be added up.
  const start = addDays(end, 1 - 2 * WEEK);
  const days = made.length === 1 ? Array.from({ length: 2 * WEEK }, (_, i) => cents(sum(ins.map((f) => f.days.get(addDays(start, i)) || 0)))) : [];
  const row = (f) => ({ id: f.id, title: f.name, sub: own && f.sub === f.product.label ? '' : f.sub, value: moneyText(over(f, end), f.currency), link: f.link, open: f.open || null });
  const quiet = !ins.length && !outs.length;
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  return {
    id: 'money', about: 'money', date: quiet ? monday : today, ...(quiet ? { weekly: true } : {}),
    when: quiet ? dayName(monday, today) : end === last ? 'last 7 days' : `7 days to ${dayName(end, today).replace(/^\w/, (x) => x.toLowerCase())}`,
    title, text: ins.length ? against(made) : '',
    ...(days.some(Boolean) ? { figure: { days: days.map((v) => Math.max(0, v)), currency: made[0][0], last: end } } : {}),
    under: [
      ...ins.map(row), ...outs.map(row),
      ...paid.map((c) => { const [value, when] = COST[c.kind](c, today); return { id: c.id, title: c.name, sub: [when, c.sub].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase()), value, link: c.link, open: null }; }),
    ],
    via: [...new Set([...ins, ...outs, ...paid].flatMap((x) => x.via))],
  };
}

// The days that brought far more than usual. A sale after two quiet weeks is one of them; an ordinary day is
// only in the week's post. Pure. → like numberPosts (feed-numbers.mjs)
export function moneyPosts(flows, { from, to }) {
  return flows.filter((f) => f.dir === 'in' && f.product).flatMap((f) => [...f.days].filter(([date, v]) => date >= from && date <= to && date <= (f.through || to) && v > 0)
    .map(([date, value]) => ({ date, value, ...resultDays(f.days, date) })).filter((d) => d.usual !== undefined && d.value >= d.usual * STOOD_OUT)
    .map(({ date, ...found }) => ({ date, product: f.product, entry: { label: f.told || f.name, currency: f.currency, source: f.source, via: f.via, metric: f.metric || '', ...found } })));
}

// Every bill once: databases of one organization share theirs.
export function oneBill(costs) {
  const seen = new Set();
  return costs.filter((c) => {
    const key = c.kind === 'invoice' ? `${c.name}:${c.day}:${c.amount}` : c.id;
    return !seen.has(key) && seen.add(key);
  });
}

/* --- where it comes from --- */

const adName = { in: 'Ads on your site', out: 'You spent on ads' };

// What a site's ads brought and cost, from calendar.metrics. Without Google's word on it, in dollars, as Traffic has it.
export function adFlows(card, { days = [], currency = '' }, last) {
  return [['in', 'earned'], ['out', 'spent']].map(([dir, field]) => ({
    id: `${field}:${card.key}`, dir, name: adName[dir], sub: card.label, product: card, currency: currency || 'USD', source: 'web', via: ['googleanalytics'], metric: field,
    days: new Map(days.map((d) => [d.date, d[field] || 0])), through: last, link: `#/site/${encodeURIComponent(card.site)}/traffic`, open: openNumber(card.site, field),
  })).filter((f) => [...f.days.values()].some(Boolean));
}

// The numbers of your own that are money which came in (timeline-jobs.mjs). A total isn't: it only stands.
export const ownFlows = (numbers, productOf) => numbers.filter((n) => n.currency && n.counts && productOf(n.siteId)).map((n) => ({
  id: `job:${n.id}`, dir: 'in', name: n.label, sub: productOf(n.siteId).label, product: productOf(n.siteId), currency: n.currency, source: n.source, via: n.via, metric: `job:${n.id}`,
  days: new Map(Object.entries(n.points || {})), through: n.whole, link: `#/site/${encodeURIComponent(n.siteId)}/jobs?job=${encodeURIComponent(`job:${n.id}`)}`, open: openNumber(n.siteId, `job:${n.id}`),
}));

// `sales`: appStore.sales() of one app, one per currency.
export const saleFlows = (app, product, sales) => sales.map((s) => ({
  id: `sales:${app.id}:${s.currency}`, dir: 'in', name: 'App Store', told: 'App Store sales', sub: `${app.title || app.label || product.label}, after Apple’s share`, product, currency: s.currency, source: 'app', via: ['appstore'],
  days: s.days, through: s.through, link: `#/extensions?item=${encodeURIComponent(app.id)}`,
}));

const FRESH = 30 * 60_000;
const PATIENCE = 1200; // the feed doesn't wait longer for a host's prices; they're there the next time

// What hosts and databases cost, for the sites asked for. A host's price is asked for beside the feed.
export function createCosts({ hosting, databases, now = Date.now }) {
  const held = new Map(); // the sites → { at, value, asking }
  function hosts(sites) {
    const key = sites.map((s) => s.id).join();
    const hit = held.get(key) || { at: 0, value: [] };
    held.set(key, hit);
    if (now() - hit.at >= FRESH) {
      hit.asking ||= hosting.costs(sites).then((value) => Object.assign(hit, { at: now(), value })).catch(() => { hit.at = now(); }).finally(() => { hit.asking = null; });
      if (!hit.value.length) return Promise.race([hit.asking, new Promise((done) => { setTimeout(done, PATIENCE).unref?.(); })]).then(() => hit.value);
    }
    return Promise.resolve(hit.value);
  }
  return async (sites) => {
    const real = sites.filter((s) => !s.demo);
    if (!real.length) return [];
    const [run, kept] = await Promise.all([hosts(real), databases.costs(real.map((s) => s.id))]);
    const page = (siteId, view) => `#/site/${encodeURIComponent(siteId)}/${view}`;
    return oneBill([
      ...run.map((h) => ({ id: `${h.key}:${h.id}`, name: h.name, sub: h.project, amount: cents(h.cost.amount), currency: h.cost.currency, kind: h.cost.kind, via: [h.key], link: page(h.siteId, 'hosting'), siteId: h.siteId })),
      ...kept.map((d) => ({ id: d.id, name: d.platform, sub: d.cost.kind === 'invoice' ? '' : d.name, amount: d.cost.amount, currency: d.cost.currency, kind: d.cost.kind, day: d.cost.day, via: [d.key], link: page(d.siteId, 'databases'), siteId: d.siteId })),
    ]);
  };
}
