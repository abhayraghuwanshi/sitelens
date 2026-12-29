// The phone app's Home: the same feed as the web's Home (feed.mjs), said in short lines.
//   GET /api/phone/news?site=   → { days: [{ date, name, on, rows }], products, repos, warnings, facts, errors }
//   GET /api/phone/news?of=product:<id>   the same for a product without a website
import { cleanTitle } from './phone.mjs';
import { FEED_DAYS } from './feed.mjs';
import { tidyDeploy } from '../shared/sitelens/deploy.js';
import { aroundText, afterText, brandOf, figuresOf, fromText, lookOf, postText, toneOf, whatText } from '../shared/sitelens/news.js';

const HALF = FEED_DAYS / 2;
const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const some = (n, one) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
const lower = (s) => (/^(?!App Store)[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const two = (list) => list.slice(0, 2).join(', ') + (list.length > 2 ? ` and ${list.length - 2} more` : '');
const NUMBER = { Visits: 'visits', Visitors: 'visits', 'Search clicks': 'search' };

// One feed entry as a row: { icon, title, more, state, url, metric, link }. `metric` is the number it
// opens, `link` the UTM link, `sources` where it came from, which are its filters (web, app, github, hosting, social), `from` who ("@github"), `figures` its numbers and `picture` what the site looked like (their own cards), `what` kind of news it is (its tag, coloured by `tone`), and `tie` what
// happened around it. The icons are the web's too (shared/sitelens/news.js).
export function newsRow({ id, date = '', kind, product, entries, around, after, picture = '' }) {
  const [first] = entries;
  const row = { id, date, key: product.key, figures: figuresOf(kind, entries), picture, repos: [...new Set(entries.map((e) => e.repo).filter(Boolean))], product: product.label, site: product.site || '', host: (product.site && product.host) || '', demo: Boolean(product.demo), kind, news: postText(kind, entries), what: whatText(kind, entries), tone: toneOf(kind, entries), sources: [...new Set(entries.flatMap((e) => [e.source, e.also]).filter(Boolean))], from: fromText(entries), logo: brandOf(entries), icon: lookOf(kind, entries), tie: aroundText(around) || afterText(after), title: '', more: '', state: '', url: '', metric: '' };
  if (kind === 'result') return { ...row, title: entries.map((e) => `${num(e.value)} ${lower(e.label)}`).join(', '), metric: `goal:${first.label}` };
  if (kind === 'link') {
    const from = first.from && !/^\(|^(direct|unknown)$/i.test(first.from) ? `from ${first.from}` : '';
    const usual = first.usual === null ? 'its busiest day yet' : first.usual < 1 ? 'usually less than 1 a day' : `usually ${num(Math.round(first.usual))} a day`;
    if (first.first) return { ...row, link: first.name, title: first.value === 1 ? `First visit from ${first.name}` : `${first.name} brought its first ${num(first.value)} visits`, more: from };
    return { ...row, link: first.name, title: `${first.name} brought ${num(first.value)} visits`, more: usual };
  }
  if (kind === 'change') {
    const usual = num(first.usual >= 10 ? Math.round(first.usual) : first.usual);
    return { ...row, title: `${first.what} ${first.up ? 'rose' : 'fell'} to ${num(first.value)}`, more: `usually ${usual} a day`, metric: NUMBER[first.what] || `goal:${first.what}` };
  }
  if (kind === 'ship') {
    const told = entries.map((e) => (e.type === 'deploy' ? tidyDeploy(e.text) : { version: '', text: cleanTitle(e.text) }));
    const deploys = entries.every((e) => e.type === 'deploy');
    if (entries.length === 1) return { ...row, title: told[0].text || told[0].version, more: '' };
    const said = told.map((x) => x.text).filter(Boolean);
    return { ...row, title: `${num(entries.length)} ${deploys ? 'updates went live' : 'releases'}`, more: said.length ? two(said) : told.map((x) => x.version).filter(Boolean).slice(0, 1).join('') };
  }
  if (kind === 'issue' || kind === 'pull') {
    const what = kind === 'issue' ? 'issue' : 'pull request';
    const list = kind === 'issue' ? 'issues' : 'pulls';
    if (entries.length > 1) return { ...row, title: `${some(entries.length, what)} raised`, more: two(entries.map((e) => e.text || `#${e.number}`)), url: `https://github.com/${first.repo}/${list}` };
    return { ...row, title: first.text || `#${first.number}`, more: `#${first.number}${first.by ? ` by ${first.by}` : ''}`, state: first.state || '', url: `https://github.com/${first.repo}/${kind === 'issue' ? 'issues' : 'pull'}/${first.number}` };
  }
  if (kind === 'talk') {
    return { ...row, title: cleanTitle(first.text).replace(/^(Hacker News|Reddit|Product Hunt): /, ''), more: entries.length > 1 ? `and ${entries.length - 1} more` : '', url: /^https?:\/\//.test(first.url) ? first.url : '' };
  }
  return { ...row, title: first.text, more: entries.length > 1 ? `and ${entries.length - 1} more` : first.detail || '' };
}

// Each link is its own row, because each opens its own numbers; past a few, one row for the rest.
const LINKS = 3;
function rowsOf(item) {
  if (item.kind !== 'link') {
    // Installs and sign-ups on one day are two rows here, so each has its own icon and filter.
    const from = [...new Set(item.entries.map((e) => e.source))];
    return from.length < 2 ? [newsRow(item)] : from.map((source, i) => newsRow({ ...item, id: `${item.id}:${source}`, entries: item.entries.filter((e) => e.source === source), ...(i ? { around: undefined, after: undefined } : {}) }));
  }
  const rows = item.entries.slice(0, LINKS).map((e) => newsRow({ ...item, id: `${item.id}:${e.name}`, entries: [e] }));
  const left = item.entries.length - LINKS;
  return left > 0 ? [...rows, { ...newsRow(item), link: '', links: true, sources: newsRow({ ...item, entries: item.entries.slice(LINKS) }).sources, what: 'UTM links', from: fromText(item.entries.slice(LINKS)), logo: brandOf(item.entries.slice(LINKS)), title: `${some(left, 'more link')} with news`, more: '' }] : rows;
}

function dayName(date, today) {
  const back = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const as = (o) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  const on = as({ day: 'numeric', month: 'short' });
  const name = back <= 0 ? 'Today' : back === 1 ? 'Yesterday' : as({ weekday: 'long' });
  return { name, on, when: back > 6 ? on : name }; // `when`: in a post's own line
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

// One product's numbers for the top of its feed, its main result first. `metric` is the number each
// one opens, and `source` the posts it belongs to.
export function factsOf(product, main) {
  const { web, app, github, hosting, social } = product?.sources || {};
  const has = main && main.value !== null;
  const facts = [
    has && { n: main.value, label: main.label, was: main.was, metric: main.metric, source: '' },
    web && { n: web.value, label: web.label, was: web.previous, metric: 'visits', source: 'web' },
    app && app.value !== null && { n: app.value, label: lower(app.label), was: app.previous, metric: `goal:${app.label}`, source: 'app' },
    github && { n: github.value, label: github.label, was: null, metric: '', source: 'github' },
    hosting && { n: hosting.value, label: hosting.label, was: null, metric: '', source: 'hosting' },
    social?.value > 0 && { n: social.value, label: social.label, was: null, metric: '', source: 'social' },
  ].filter(Boolean);
  return facts.filter((f, i) => facts.findIndex((x) => x.label === f.label) === i);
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

  async function news({ site = 'all', of = site === 'all' ? '' : `site:${site}` } = {}) {
    const [got, sites] = await Promise.all([feed.get(of ? { of } : {}), store.sites()]);
    const last = addDays(got.today, -1);
    const sample = !sites.some((s) => !s.demo);
    const own = got.products.filter((p) => site === 'all' || p.site === site);
    const products = await Promise.all([...own, ...(sample ? sites.map((s) => ({ key: `site:${s.id}`, label: s.label, site: s.id, host: '' })) : [])].map(async (p) => {
      const main = p.result ? { label: lower(p.result.label), value: p.result.value, was: p.result.previous } : p.site ? await visits(p.site, last) : null;
      return { key: p.key, name: p.label, site: p.site || '', host: p.host || '', metric: p.result ? `goal:${p.result.label}` : main?.label === 'search clicks' ? 'search' : 'visits', ...(main || { label: '', value: null, was: null }) };
    }));
    return {
      site, days: newsDays(got, site), products,
      warnings: (got.warnings || []).map(({ id, product, app, source, title, detail, share, full, url, via }) => ({ id, key: product.key, product: product.label, site: product.site || '', host: product.host || '', demo: Boolean(product.demo), from: fromText([{ via }]), logo: brandOf([{ via }]), app, source, title, detail, share, full, url })),
      facts: of ? factsOf(got.product, products[0]) : [],
      repos: !of ? got.openSource.map((r) => ({ name: r.short, full: r.name, url: `https://github.com/${r.name}`, about: r.description || '', stars: r.stars, gained: r.starsGained, downloads: r.downloads || 0, issues: r.issuesOpen, pulls: r.pullsOpen, more: [r.issuesOpen > 0 && some(r.issuesOpen, 'open issue'), r.pullsOpen > 0 && some(r.pullsOpen, 'open pull request')].filter(Boolean).join(', ') || r.description || '' })) : [],
      errors: got.errors,
    };
  }
  return { news };
}

export const phoneNewsRoutes = ({ phoneNews }) => [
  ['GET', /^\/api\/phone\/news$/, async ({ query }) => phoneNews.news({ site: query.get('site') || 'all', of: query.get('of') || undefined })],
];
