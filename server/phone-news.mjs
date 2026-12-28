// The phone app's Home: the same feed as the web's Home (feed.mjs), said in short lines.
//   GET /api/phone/news?site=   → { days: [{ date, name, on, rows }], products, repos, errors }
import { cleanTitle, placeOf } from './phone.mjs';
import { FEED_DAYS } from './feed.mjs';
import { tidyDeploy } from '../shared/sitelens/deploy.js';

const HALF = FEED_DAYS / 2;
const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const some = (n, one) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
const lower = (s) => (/^(?!App Store)[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const two = (list) => list.slice(0, 2).join(', ') + (list.length > 2 ? ` and ${list.length - 2} more` : '');
const GROUP = { result: 'results', link: 'results', change: 'alerts', ship: 'shipped', issue: 'github', pull: 'github', talk: 'talk', note: 'other' };
const NUMBER = { Visits: 'visits', Visitors: 'visits', 'Search clicks': 'search' };

// One feed entry as a row: { icon, title, more, state, url, metric, link }. `metric` is the number it
// opens, `link` the UTM link.
export function newsRow({ id, kind, product, entries }) {
  const [first] = entries;
  const row = { id, key: product.key, repos: [...new Set(entries.map((e) => e.repo).filter(Boolean))], product: product.label, site: product.site || '', group: entries.some((e) => e.alert) ? 'alerts' : GROUP[kind], icon: kind, title: '', more: '', state: '', url: '', metric: '' };
  if (kind === 'result') return { ...row, icon: 'win', title: entries.map((e) => `${num(e.value)} ${lower(e.label)}`).join(', '), metric: `goal:${first.label}` };
  if (kind === 'link') {
    const from = first.from && !/^\(|^(direct|unknown)$/i.test(first.from) ? `from ${first.from}` : '';
    const usual = first.usual === null ? 'its busiest day yet' : first.usual < 1 ? 'usually less than 1 a day' : `usually ${num(Math.round(first.usual))} a day`;
    if (first.first) return { ...row, link: first.name, title: first.value === 1 ? `First visit from ${first.name}` : `${first.name} brought its first ${num(first.value)} visits`, more: from };
    return { ...row, link: first.name, title: `${first.name} brought ${num(first.value)} visits`, more: usual };
  }
  if (kind === 'change') {
    const usual = num(first.usual >= 10 ? Math.round(first.usual) : first.usual);
    return { ...row, icon: first.up ? 'up' : 'down', title: `${first.what} ${first.up ? 'rose' : 'fell'} to ${num(first.value)}`, more: `usually ${usual} a day`, metric: NUMBER[first.what] || `goal:${first.what}` };
  }
  if (kind === 'ship') {
    const told = entries.map((e) => (e.type === 'deploy' ? tidyDeploy(e.text) : { version: '', text: cleanTitle(e.text) }));
    const deploys = entries.every((e) => e.type === 'deploy');
    const icon = deploys ? 'deploy' : 'release';
    if (entries.length === 1) return { ...row, icon, title: told[0].text || told[0].version, more: deploys ? 'went live' : 'released' };
    const said = told.map((x) => x.text).filter(Boolean);
    return { ...row, icon, title: `${num(entries.length)} ${deploys ? 'updates went live' : 'releases'}`, more: said.length ? two(said) : told.map((x) => x.version).filter(Boolean).slice(0, 1).join('') };
  }
  if (kind === 'issue' || kind === 'pull') {
    const what = kind === 'issue' ? 'issue' : 'pull request';
    const list = kind === 'issue' ? 'issues' : 'pulls';
    if (entries.length > 1) return { ...row, title: `${some(entries.length, what)} raised`, more: two(entries.map((e) => e.text || `#${e.number}`)), url: `https://github.com/${first.repo}/${list}` };
    return { ...row, title: first.text || `#${first.number}`, more: `${what}${first.by ? ` by ${first.by}` : ''}`, state: first.state || '', url: `https://github.com/${first.repo}/${kind === 'issue' ? 'issues' : 'pull'}/${first.number}` };
  }
  if (kind === 'talk') {
    const posted = entries.some((e) => e.type === 'post');
    return { ...row, icon: placeOf(first.text), title: cleanTitle(first.text), more: entries.length > 1 ? `and ${entries.length - 1} more` : posted ? 'you posted' : 'mentioned you', url: /^https?:\/\//.test(first.url) ? first.url : '' };
  }
  return { ...row, icon: first.alert ? 'alert' : first.type === 'ad' ? 'ad' : 'note', title: first.text, more: entries.length > 1 ? `and ${entries.length - 1} more` : first.detail || '' };
}

// Each link is its own row, because each opens its own numbers; past a few, one row for the rest.
const LINKS = 3;
function rowsOf(item) {
  if (item.kind !== 'link') return [newsRow(item)];
  const rows = item.entries.slice(0, LINKS).map((e) => newsRow({ ...item, id: `${item.id}:${e.name}`, entries: [e] }));
  const left = item.entries.length - LINKS;
  return left > 0 ? [...rows, { ...newsRow(item), link: '', links: true, title: `${some(left, 'more link')} with news`, more: '' }] : rows;
}

function dayName(date, today) {
  const back = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const as = (o) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  return { name: back <= 0 ? 'Today' : back === 1 ? 'Yesterday' : as({ weekday: 'long' }), on: as({ day: 'numeric', month: 'short' }) };
}

export function newsDays({ items, today }, site = 'all') {
  const days = [];
  for (const item of items) {
    if (site !== 'all' && item.product.site !== site) continue;
    if (days.at(-1)?.date !== item.date) days.push({ date: item.date, ...dayName(item.date, today), rows: [] });
    days.at(-1).rows.push(...rowsOf(item));
  }
  return days;
}

export function createPhoneNews({ feed, calendar, store }) {
  // Visits for a product with no result of its own: 28 whole days, and the 28 before.
  async function visits(site, last) {
    const got = await calendar.metrics({ site, from: addDays(last, -(FEED_DAYS - 1)), to: last }).catch(() => null);
    for (const [field, label] of [['sessions', 'visits'], ['clicks', 'search clicks']]) {
      const known = (got?.days || []).filter((d) => d[field] !== null && d[field] !== undefined);
      if (!known.length) continue;
      const split = addDays(last, -(HALF - 1));
      const add = (list) => list.reduce((a, d) => a + d[field], 0);
      const before = known.filter((d) => d.date < split);
      return { label, value: add(known.filter((d) => d.date >= split)), was: before.length < HALF ? null : add(before) };
    }
    return null;
  }

  async function news({ site = 'all' } = {}) {
    const [got, sites] = await Promise.all([feed.get(), store.sites()]);
    const last = addDays(got.today, -1);
    const sample = !sites.some((s) => !s.demo);
    const own = got.products.filter((p) => site === 'all' || p.site === site);
    const products = await Promise.all([...own, ...(sample ? sites.map((s) => ({ key: `site:${s.id}`, label: s.label, site: s.id, host: '' })) : [])].map(async (p) => {
      const main = p.result ? { label: lower(p.result.label), value: p.result.value, was: p.result.previous } : p.site ? await visits(p.site, last) : null;
      return { key: p.key, name: p.label, site: p.site || '', host: p.host || '', metric: p.result ? `goal:${p.result.label}` : main?.label === 'search clicks' ? 'search' : 'visits', ...(main || { label: '', value: null, was: null }) };
    }));
    return {
      site, days: newsDays(got, site), products,
      repos: site === 'all' ? got.openSource.map((r) => ({ name: r.short, full: r.name, url: `https://github.com/${r.name}`, about: r.description || '', stars: r.stars, gained: r.starsGained, downloads: r.downloads || 0, issues: r.issuesOpen, pulls: r.pullsOpen, more: [r.issuesOpen > 0 && some(r.issuesOpen, 'open issue'), r.pullsOpen > 0 && some(r.pullsOpen, 'open pull request')].filter(Boolean).join(', ') || r.description || '' })) : [],
      errors: got.errors,
    };
  }
  return { news };
}

export const phoneNewsRoutes = ({ phoneNews }) => [
  ['GET', /^\/api\/phone\/news$/, async ({ query }) => phoneNews.news({ site: query.get('site') || 'all' })],
];
