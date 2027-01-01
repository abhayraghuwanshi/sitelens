// UTM links: every utm_campaign you shared, with its visits day by day for the last 12 months.
//
//   GET /api/link?site=&name=   → one link's numbers (also as /api/phone/link)
//
// Home tells about a link only when there is news: the first day it brought someone, and a
// day far busier than usual. A line per link per day would bury everything else.

import { hostFilter } from '../shared/sitelens/reports.js';
import { campaignKey, cleanPair } from '../shared/traffic-source.js';
import { createCache } from './cache.mjs';
import { isTagged } from './campaigns.mjs';
import { runReport } from './ga-limit.mjs';
import { sourceFamily } from './journey.mjs';
import { placeOf } from './phone.mjs';
import { ValidationError } from './store.mjs';
import { localDay } from './day.mjs';

export const LINKS_BACK = 365;
const HALF_HOUR = 30 * 60_000;
const DAY = 86_400_000;
const USUAL = 28; // days a busy day is compared with
const KNOWN = 7; // days before a link has a "usual"
const BUSY = 10; // visits; fewer is luck
const TIMES = 3; // times the usual
const OVER = 2; // times its best day lately: a newsletter's every Monday isn't news
const BARS = 14;
const MONTH = 28;

const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const between = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const most = (map) => [...map].sort((a, b) => b[1] - a[1]);

// GA4 rows per day → one entry per link: { name, days: date → visits, from: date → source → visits }.
// Launch_Post and launch-post are one link.
export function linksOf(rows) {
  const by = new Map();
  for (const r of rows) {
    const visits = Number(r.sessions) || 0;
    if (!visits || !isTagged(r.sessionCampaignName)) continue;
    const key = campaignKey(r.sessionCampaignName);
    if (!by.has(key)) by.set(key, { key, name: String(r.sessionCampaignName).trim(), days: new Map(), from: new Map() });
    const at = by.get(key);
    const date = iso(r.date);
    const source = sourceFamily(cleanPair(r.sessionSource, r.sessionMedium).source);
    at.days.set(date, (at.days.get(date) || 0) + visits);
    if (!at.from.has(date)) at.from.set(date, new Map());
    at.from.get(date).set(source, (at.from.get(date).get(source) || 0) + visits);
  }
  return [...by.values()];
}

// → [{ date, name, value, from, first } or { …, usual, days }] between two dates. `usual` is
// null while a link is too new to have one: then the day is its busiest yet.
export function linkNews(rows, { from, to }) {
  const news = [];
  for (const link of linksOf(rows)) {
    const dates = [...link.days.keys()].sort();
    const start = dates[0];
    for (const date of dates) {
      const value = link.days.get(date);
      const age = between(start, date);
      const top = most(link.from.get(date))[0][0];
      let entry = null;
      if (!age) entry = { first: true };
      else {
        const span = Math.min(USUAL, age);
        const before = Array.from({ length: span }, (_, i) => link.days.get(addDays(date, -i - 1)) || 0);
        const usual = before.reduce((a, b) => a + b, 0) / span;
        if (value >= BUSY && value >= usual * TIMES && value >= Math.max(...before) * OVER) {
          entry = { usual: age >= KNOWN ? usual : null, days: Array.from({ length: BARS }, (_, i) => link.days.get(addDays(date, i - BARS + 1)) || 0) };
        }
      }
      if (entry && date >= from && date <= to) news.push({ date, name: link.name, value, from: top, ...entry });
    }
  }
  return news;
}

// One link, for when it's opened.
export function linkDetail(rows, name, to) {
  const link = linksOf(rows).find((l) => l.key === campaignKey(name));
  if (!link) return null;
  const dates = [...link.days.keys()].sort();
  const [best] = most(link.days);
  const from = new Map();
  for (const day of link.from.values()) for (const [source, n] of day) from.set(source, (from.get(source) || 0) + n);
  const start = addDays(to, 1 - MONTH);
  return {
    name: link.name, total: dates.reduce((a, d) => a + link.days.get(d), 0), first: dates[0], last: dates.at(-1),
    best: { date: best[0], value: best[1] },
    from: most(from).map(([source, n]) => ({ name: source, place: placeOf(source), n })),
    start, days: Array.from({ length: MONTH }, (_, i) => link.days.get(addDays(start, i)) || 0),
  };
}

export function createLinks({ store, auth, report = runReport, cache = createCache(), today = () => localDay() }) {
  // The last 12 months, one row per day, link and source.
  function rows(site, to = today()) {
    const from = addDays(to, -LINKS_BACK);
    return cache.wrap(`links:${site.id}:${site.propertyId}:${site.host}:${Boolean(site.includeSubdomains)}:${from}:${to}`, HALF_HOUR, false, async () => (await report({
      token: await auth.token(),
      propertyId: site.propertyId,
      body: {
        dateRanges: [{ startDate: from, endDate: to }],
        dimensions: ['date', 'sessionCampaignName', 'sessionSource', 'sessionMedium'].map((name) => ({ name })),
        metrics: [{ name: 'sessions' }],
        dimensionFilter: { andGroup: { expressions: [
          hostFilter(site.host, { includeSubdomains: site.includeSubdomains }),
          // "(organic)", "(direct)"… are Google's own labels, not links of yours.
          { notExpression: { filter: { fieldName: 'sessionCampaignName', stringFilter: { matchType: 'BEGINS_WITH', value: '(' } } } },
        ].filter(Boolean) } },
        limit: 100000,
      },
    })).rows);
  }
  async function news(site, from, to) {
    return site.propertyId ? linkNews(await rows(site, to), { from, to }) : [];
  }
  async function one({ site: id, name }) {
    const site = (await store.sites()).find((s) => s.id === id);
    if (!site?.propertyId) throw new ValidationError('Unknown site.');
    const to = today();
    const link = linkDetail(await rows(site, to), String(name || ''), to);
    if (!link) throw new ValidationError('No visits came through this link in the last 12 months.');
    return { site: site.id, label: site.label, ...link };
  }
  return { rows, news, one };
}

export const linkRoutes = ({ links }) => [
  ['GET', /^\/api\/(?:phone\/)?link$/, async ({ query }) => links.one({ site: query.get('site'), name: query.get('name') })],
];
