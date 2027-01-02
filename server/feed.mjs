// Home's feed: what happened across every product, newest day first. One entry per
// product, day and kind, so ten deploys in a day read as one line:
//   result   what people did that you count: goals, installs, downloads, new stars
//   link     a UTM link's first visits, or a day far busier than usual (links.mjs)
//   change   visits, search or a goal far from usual (from the alerts)
//   ship     deploys, releases, extension versions
//   pull     pull requests raised
//   talk     your posts, and mentions of you
//   note     your notes, ads you started, other alerts
//   claude   a post Claude wrote (claude-post.mjs): each is its own, first on the day it was written
// Beside it: each product with its main result and its store listings, and the open-source repos you show on Home, with whose each is.
// A repo that is neither a product's nor shown on Home stays out of the feed.
//
// Each entry has the source it came from (web, app, github, hosting or social: shared/sitelens/news.js),
// and the sources are tied together by day: a change says what went out around it (`around`),
// a post or release says what followed it (`after`). With `of`, it's one product's own feed.
// `news`: who gave a star, and your posts with something new under them (feed-people.mjs, `people`).
// `soFar`: today's visits and results, while the day is still going (feed-today.mjs).
// `money`: what came in, what you spent on ads and what it costs to run, in one post (feed-money.mjs).
// `apps`: what the stores and GitHub say about an app you just added, when nothing has happened yet.
import { moneyText } from '../shared/sitelens/money.js';
import { isSocial } from '../shared/traffic-source.js';
import { alertHandles, changeHandles, eventHandles, goalHandles, linkHandles } from './handles.mjs';
import { githubIssues, githubPulls, githubRepoSeries, githubStatus } from './github.mjs';
import { adFlows, moneyPosts, moneyWeek, ownFlows, saleFlows } from './feed-money.mjs';
import { numberPosts } from './feed-numbers.mjs';
import { sampleMoney } from './money-sample.mjs';
import { samplePeople, sampleSignUps } from './people-sample.mjs';
import { withPeople } from './feed-people.mjs';
import { todaySoFar } from './feed-today.mjs';
import { claudePosts } from './claude-post.mjs';
import { showsOnHome } from './home-repos.mjs';
import { weekStars } from './phone-home-activity.mjs';
import { feedApps } from './phone-home-store.mjs';
import { ValidationError } from './store.mjs';
import { localDay } from './day.mjs';

const DAY = 86_400_000;
export const FEED_DAYS = 56; // this 28 days and the 28 before, which the products are compared with
const HALF = 28;
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const sum = (list) => list.reduce((a, b) => a + b, 0);
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const shortRepo = (name) => name.split('/').pop();

const ORDER = ['claude', 'change', 'result', 'link', 'issue', 'ship', 'pull', 'talk', 'said', 'note'];
const EVENT_KIND = { deploy: 'ship', release: 'ship', extension: 'ship', post: 'talk', mention: 'talk', note: 'said', custom: 'said' };
const CHANGE_RULES = new Set(['traffic', 'search', 'installs', 'goals']);
const WORK = new Set(['deploys', 'pulls']);
const METRIC = { sessions: 'Visits', users: 'Visitors', 'search clicks': 'Search clicks', 'listing installs': 'Extension installs' };

// Which of the sources a goal, an event or an alert belongs to.
const goalSource = (source) => (source === 'installs' ? 'app' : ['downloads', 'stars', 'pulls'].includes(source) ? 'github' : source === 'deploys' ? 'hosting' : 'web');
const EVENT_SOURCE = { deploy: 'hosting', release: 'github', extension: 'app', post: 'social', mention: 'social', ad: 'web' };
const ALERT_SOURCE = { site: 'web', repo: 'github', extension: 'app', ext: 'app', host: 'hosting', database: 'hosting' };
const wentLive = (e) => e.type === 'deploy' && !/^Failed /.test(e.text);
const CAUSES = ['post', 'release', 'extension', 'ad', 'mention', 'deploy']; // what can go out before a change

const BARS = 14; // days drawn beside a change
const STILL = 0.3; // how far from usual a day has to stay once its count is final

// "Shop: sessions dropped -100%" → { what: 'Visits', value: 11, usual: 24, days: […] }, or
// null when it no longer holds. An alert can fire before Google has counted the day (0 visits,
// later 11), so what's recorded now (`series`: date → value) wins over what it said then.
export function readChange(alert, series = null) {
  const lead = `${alert.subject?.label || ''}: `;
  const rest = alert.title.startsWith(lead) ? alert.title.slice(lead.length) : alert.title.replace(/^[^:]+: /, '');
  const raw = rest.replace(/\s+(?:spiked|dropped|jumped|up|down)\s+[+−-]?[\d.,]+%$/, '');
  const up = alert.direction === 'up';
  const value = series ? series.get(alert.date) ?? 0 : alert.value;
  if (series && (up ? value < alert.baseline * (1 + STILL) : value > alert.baseline * (1 - STILL))) return null;
  return {
    what: METRIC[raw] || raw, up, value, usual: alert.baseline,
    ...(series ? { days: Array.from({ length: BARS }, (_, i) => series.get(addDays(alert.date, i - BARS + 1)) ?? 0) } : {}),
  };
}

// A result's day against the two weeks before it: { days, usual }. Without a week to compare with, neither.
export function resultDays(series, date) {
  const first = series && [...series.keys()].sort()[0];
  const days = Array.from({ length: BARS }, (_, i) => addDays(date, i - BARS + 1));
  const before = days.slice(0, -1).filter((d) => d >= first);
  if (!series || before.length < BARS / 2) return {};
  return { days: days.map((d) => series.get(d) || 0), usual: Math.round((sum(before.map((d) => series.get(d) || 0)) / before.length) * 10) / 10 };
}

// The sample site has no alerts, so its busiest and quietest days are read from its visits.
const sampleChanges = (days, product, last) => days.filter((d) => d.date <= last && d.baseline >= 10 && Math.abs(d.sessions / d.baseline - 1) >= 0.5)
  .map((d) => ({ id: '', date: d.date, rule: 'traffic', direction: d.sessions > d.baseline ? 'up' : 'down', value: d.sessions, baseline: d.baseline, title: `${product.label}: sessions`, subject: { type: 'site', id: product.site, label: product.label }, read: true }));

// → items, newest day first. Pure.
//   events, alerts: calendar.events; results: [{ date, product, label, value }]
//   numbers: the ones you added yourself (feed-numbers.mjs), and money (feed-money.mjs); bills: what a database's service charged
//   links: linkNews entries, each with its product
//   viaOf(product key, goal) → who counts it; storesOf(an alert's subject) → the stores it's in (handles.mjs)
//   seriesOf(product key, 'Visits') → Map(date → value) as recorded now, or null
//   written: Claude's posts (claude-post.mjs), ready as they are
//   ownerOf({ type, id }) → { key, label, … } the product something belongs to, or null
export function buildFeed({ written = [], events = [], alerts = [], pulls = [], issues = [], results = [], numbers = [], bills = [], links = [], seriesOf = () => null, sourceOf = () => 'web', viaOf = () => [], storesOf = () => [], trackOf = () => null, ownerOf }) {
  const groups = new Map();
  const put = (date, kind, product, entry) => {
    if (!product) return; // a repo you don't follow here
    // Money that came in is a post of its own, not one of the day's other numbers.
    const key = `${date}:${kind}:${product.key}${kind === 'result' && entry.currency ? ':money' : ''}`;
    if (!groups.has(key)) groups.set(key, { id: key, date, kind, product, entries: [] });
    groups.get(key).entries.push(entry);
  };
  for (const r of results) if (r.value > 0) put(r.date, 'result', r.product, { label: r.label, value: r.value, ...resultDays(seriesOf(r.product.key, r.label), r.date), source: r.source || 'web', via: viaOf(r.product.key, r.label) });
  for (const { date, product, entry } of numbers) put(date, 'result', product, entry);
  for (const b of bills) put(b.day, 'note', b.product, { type: 'bill', text: `${b.name} billed you ${moneyText(b.amount, b.currency)}`, amount: b.amount, of: b.currency, source: 'hosting', via: b.via });
  for (const { date, product, ...link } of [...links].sort((a, b) => b.value - a.value)) put(date, 'link', product, { ...link, source: 'web', ...(linkHandles(link.from).some(isSocial) ? { also: 'social' } : {}), via: linkHandles(link.from) });
  for (const e of events) {
    if (e.kind === 'claude') continue; // in `written`, in full
    const [type, ...rest] = String(e.scope || '').split(':');
    put(e.date, EVENT_KIND[e.kind] || 'note', ownerOf({ type, id: rest.join(':') }), { type: e.kind, text: e.label, ...(e.at ? { at: e.at } : {}), ...(e.kind === 'post' || e.kind === 'extension' ? { event: e.id } : {}), ...(e.first ? { first: true } : {}), ...(e.version ? { version: e.version, notes: e.notes || '' } : {}), ...(e.place ? { place: e.place } : {}), url: e.url || '', source: EVENT_SOURCE[e.kind] || '', via: eventHandles(e) });
  }
  for (const p of pulls) put(p.date, 'pull', ownerOf({ type: 'repo', id: p.repo }), { text: p.title, repo: p.repo, number: p.number, by: p.author, state: p.state, source: 'github', via: ['github'] });
  for (const x of issues) put(x.date, 'issue', ownerOf({ type: 'repo', id: x.repo }), { text: x.title, repo: x.repo, number: x.number, by: x.author, state: x.state, comments: x.comments ?? null, source: 'github', via: ['github'] });
  for (const a of alerts) {
    if (a.rule === 'mentions' || a.rule === 'stars') continue; // already here as a mention, or as new stars
    const product = ownerOf(a.siteId ? { type: 'site', id: a.siteId } : a.subject || {});
    if (!product) continue;
    if (CHANGE_RULES.has(a.rule) && Number.isFinite(a.value) && Number.isFinite(a.baseline)) {
      const change = readChange(a, seriesOf(product.key, readChange(a).what));
      if (change) put(a.date, 'change', product, { ...change, source: a.rule === 'installs' ? 'app' : a.rule === 'goals' ? sourceOf(product.key, change.what) : 'web', via: a.rule === 'installs' ? alertHandles(a, storesOf(a.subject)) : a.rule === 'goals' ? viaOf(product.key, change.what) : changeHandles(change.what), alert: a.id, unread: !a.read });
    } else {
      const lead = `${a.subject?.label}: `;
      put(a.date, 'note', product, { type: 'alert', text: a.subject?.label && a.title.startsWith(lead) ? a.title.slice(lead.length) : a.title, detail: a.detail, source: ALERT_SOURCE[a.subject?.type] || '', via: alertHandles(a, storesOf(a.subject)), alert: a.id, unread: !a.read });
    }
  }
  for (const g of groups.values()) {
    if (g.kind !== 'change') continue;
    // Visits and visitors falling together is one piece of news.
    if (g.entries.some((e) => e.what === 'Visits')) g.entries = g.entries.filter((e) => e.what !== 'Visitors');
    g.entries.sort((a, b) => (b.what === 'Visits') - (a.what === 'Visits'));
  }
  // Each product's newest deploy that went live says how many came that day (feed-people.mjs draws them); earlier ones only that they did.
  const latest = new Map();
  for (const g of groups.values()) {
    if (g.kind !== 'ship' || !g.entries.some(wentLive) || !followed(trackOf(g.product.key), g.date)) continue;
    if (!(latest.get(g.product.key)?.date > g.date)) latest.set(g.product.key, g);
  }
  // The sources meet: what went out around a change, and what followed a post or a release.
  const wentOut = (date, product, before) => {
    const out = ['ship', 'talk', 'note'].flatMap((kind) => groups.get(`${date}:${kind}:${product.key}`)?.entries || []).filter((e) => !e.alert);
    return CAUSES.map((type) => ({ type, n: out.filter((e) => e.type === type).length, ...(before ? { before } : {}) })).filter((x) => x.n);
  };
  for (const g of groups.values()) {
    if (g.kind === 'change' || (g.kind === 'link' && g.entries.some((e) => !e.first))) {
      const around = [...wentOut(g.date, g.product), ...wentOut(addDays(g.date, -1), g.product, true)];
      if (around.length) g.around = around;
    } else if (g.kind === 'talk' || (g.kind === 'ship' && (g.entries.some((e) => e.type !== 'deploy') || latest.get(g.product.key) === g))) {
      const onlyDeploys = g.entries.every((e) => e.type === 'deploy');
      const after = followed(trackOf(g.product.key), g.date, onlyDeploys ? 1 : 2);
      if (after) g.after = after;
    }
  }
  return [...written, ...groups.values()].sort((a, b) => b.date.localeCompare(a.date) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || (b.at || 0) - (a.at || 0) || a.product.label.localeCompare(b.product.label));
}

// What a product's number did on a day and the next (`n` days), against what those days usually bring.
//   track: { label, last (the last whole day), at(date) → { value, usual } or null }
export function followed(track, date, n = 2) {
  if (!track || date > track.last) return null;
  const days = [date, addDays(date, 1)].slice(0, n).filter((d) => d <= track.last).map(track.at);
  if (!days.length || days.some((d) => !d || d.usual === null)) return null;
  return { label: track.label, value: sum(days.map((d) => d.value)), usual: Math.round(sum(days.map((d) => d.usual)) * 10) / 10, days: days.length };
}

// A product with no visits is followed by its installs: usual is the two weeks before.
function installTrack({ goals = [], rows = [] }, last) {
  const goal = goals.find((g) => g.source === 'installs' && !g.sparse);
  if (!goal) return null;
  const on = new Map(rows.filter((r) => r.key === goal.key).map((r) => [r.date, r.value]));
  const known = [...on.keys()].sort();
  return {
    label: goal.key.replace(/^(?!App Store)[A-Z]/, (c) => c.toLowerCase()), last,
    at: (date) => {
      const before = Array.from({ length: BARS }, (_, i) => addDays(date, -1 - i)).filter((d) => d >= known[0]);
      return before.length < BARS / 2 ? null : { value: on.get(date) || 0, usual: sum(before.map((d) => on.get(d) || 0)) / before.length };
    },
  };
}

// A product's main result: the first of its goals that could be read, over the last
// 28 days and the 28 before. Never a sum of different goals, and never your own
// deploys or pull requests: those are work, not a result.
export function mainResult({ goals = [], rows = [] }, split) {
  const goal = goals.find((g) => g.role !== 'step' && !WORK.has(g.source));
  if (!goal) return null;
  const own = rows.filter((r) => r.key === goal.key);
  const before = own.filter((r) => r.date < split);
  return {
    label: goal.key,
    value: sum(own.filter((r) => r.date >= split).map((r) => r.value)),
    // Snapshots that don't reach back the whole time can't be compared.
    previous: goal.sparse && before.length < HALF ? null : sum(before.map((r) => r.value)),
  };
}

// A product that is one app, one extension or one repo opens that thing's own page.
function onlyThing({ extensionIds = [], repos = [] }) {
  if (extensionIds.length + repos.length !== 1) return '';
  return repos.length ? `#/github?repo=${encodeURIComponent(repos[0])}` : `#/extensions?item=${extensionIds[0]}`;
}

const EVERY = { key: 'all', label: 'All products', site: '', host: '' };
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function createFeed({ store, products, extensions, calendar, outcomes, links = null, posts = null, numbers = async () => [], sales = async () => [], loose = async () => [], costs = async () => [], warnings = async () => [], githubDbPath = () => null, today = () => localDay() }) {
  // `of`: one product's own feed, 'site:<id>' or 'product:<id>'. Without it, every product's. `people`: with
  // the people behind the numbers, which the phone's Home finds for itself.
  async function get({ of = '', people = false } = {}) {
    const to = today();
    // Whole days for the products, the same ones as the visits beside them; the feed has today too.
    const last = addDays(to, -1);
    const from = addDays(last, -(FEED_DAYS - 1));
    const split = addDays(last, -(HALF - 1));
    const [allSites, list, tracked] = await Promise.all([store.sites(), products.list(), extensions.list()]);
    const [ofType, ofId] = of ? [of.slice(0, of.indexOf(':')), of.slice(of.indexOf(':') + 1)] : ['', ''];
    const sites = allSites.filter((s) => (of ? ofType === 'site' && s.id === ofId : !s.demo));
    const mine = of ? list.find((p) => (ofType === 'site' ? p.siteId === ofId : ofType === 'product' && p.id === ofId)) : null;
    if (of && !sites.length && !(ofType === 'product' && mine)) throw new ValidationError('That product was removed or never existed.');
    const errors = [];
    const failed = (name) => (err) => { errors.push(`${name}: ${err.message}`); return null; };
    const claimed = await outcomes.claims(sites);

    const bySite = new Map(allSites.map((s) => {
      const p = list.find((x) => x.siteId === s.id);
      return [s.id, { key: `site:${s.id}`, label: p?.label || s.label, site: s.id, host: s.host, demo: Boolean(s.demo) }];
    }));
    const siteless = list.filter((p) => !bySite.has(p.siteId) && (!of || p === mine)).map((p) => ({ product: p, card: { key: `product:${p.id}`, label: p.label, site: '', host: '', href: onlyThing(p) } }));
    const path = githubDbPath();
    const dates = Array.from({ length: HALF }, (_, i) => addDays(split, i));
    const repos = path ? await Promise.resolve().then(() => githubRepoSeries(path, null, { start: split, end: last, dates })).catch(failed('GitHub')) || [] : [];
    const { homeRepos, annotations: notes = [] } = await store.get();
    const login = path ? githubStatus(path).login : '';
    const openSource = of ? [] : repos.filter((r) => showsOnHome(r, homeRepos, login));
    const shown = new Set(openSource.map((r) => r.name));

    const card = of && (sites.length ? bySite.get(ofId) : siteless[0].card);
    const ownerOf = ({ type, id }) => {
      // One product's feed has everything of its own, also what another product counts too.
      if (of) {
        const own = type === 'site' ? sites[0]?.id === id : type === 'repo' ? mine?.repos?.includes(id) || (sites.length && claimed.get(`stars:${id}`) === ofId)
          : (type === 'ext' || type === 'extension') && mine?.extensionIds?.includes(id);
        return own ? card : null;
      }
      if (type === 'site' && bySite.has(id)) return bySite.get(id);
      const source = type === 'ext' || type === 'extension' ? 'installs' : 'pulls';
      const field = source === 'installs' ? 'extensionIds' : 'repos';
      const site = claimed.get(`${source}:${id}`) || (source === 'pulls' && claimed.get(`stars:${id}`));
      if (site) return bySite.get(site);
      const own = siteless.find((x) => x.product[field]?.includes(id));
      if (own) return own.card;
      if (type === 'repo') return shown.has(id) ? { key: `repo:${id}`, label: shortRepo(id), site: '', host: '' } : null;
      const ext = tracked.find((x) => x.id === id);
      return ext ? { key: `ext:${id}`, label: ext.title || ext.label || id, site: '', host: '' } : EVERY;
    };

    // Whose post it is; on one product's own feed only its own count.
    const cardOf = (p) => { const found = bySite.get(p.site) || siteless.find((x) => x.product.id === p.product)?.card || null; return !of || found?.key === card.key ? found : undefined; };

    const [happened, pulls, issues, shared, perSite, perProduct, perRepo, counted, added, sold, bills, unplaced] = await Promise.all([
      calendar.events({ from, to, site: sites.length && of ? ofId : 'all' }).catch(failed('Events')),
      path ? Promise.resolve().then(() => githubPulls(path, from, to)).catch(failed('GitHub')) : [],
      path ? Promise.resolve().then(() => githubIssues(path, from, to)).catch(failed('GitHub')) : [],
      Promise.all(sites.map(async (s) => (await links?.news(s, from, to).catch(failed(s.label)) || []).map((l) => ({ ...l, product: bySite.get(s.id) })))),
      // Each product's own full numbers; for the feed, what two of them share is told once.
      Promise.all(sites.map(async (s) => {
        const none = { goals: [], rows: [] };
        const own = await outcomes.goalDays(s, from, to).catch(failed(s.label)) || none;
        const once = of ? own : await outcomes.goalDays(s, from, to, { among: sites }).catch(() => none);
        return { card: bySite.get(s.id), own, once };
      })),
      Promise.all(siteless.map(async ({ product, card }) => {
        const own = await outcomes.productDays(product, from, to).catch(failed(product.label)) || { goals: [], rows: [] };
        return { card, own, once: own };
      })),
      // A shown repo that no product has counts for itself.
      Promise.all(openSource.map(({ name }) => ({ name, card: ownerOf({ type: 'repo', id: name }) })).filter((r) => r.card.key === `repo:${r.name}`).map(async ({ name, card }) => {
        const own = await outcomes.productDays({ id: `repo-${name}`, label: card.label, repos: [name], extensionIds: [] }, from, to).catch(failed(name)) || { goals: [], rows: [] };
        return { card, once: own };
      })),
      Promise.all(sites.map(async (s) => [`site:${s.id}`, await calendar.metrics?.({ site: s.id, from, to }).catch(() => null) || { days: [] }])),
      numbers(sites.map((s) => s.id)).catch(failed('Your numbers')),
      Promise.all(tracked.filter((x) => String(x.id).startsWith('ios-')).map((x) => ({ x, product: ownerOf({ type: 'ext', id: x.id }) })).filter(({ product }) => product)
        .map(async ({ x, product }) => saleFlows(x, product, await sales(x.id, from, last)))).then((x) => x.flat()).catch(failed('App Store')),
      costs(sites).catch(failed('Costs')),
      of ? [] : loose().catch(failed('Payments')), // payments no website has
    ]);
    const sample = of && sites[0]?.demo ? sampleMoney(card, { from, last }) : { flows: [], costs: [] };
    const paid = [...bills || [], ...sample.costs];
    const visits = new Map(counted.map(([key, got]) => [key, got.days || []]));
    const flows = [...sold || [], ...unplaced || [], ...sample.flows, ...ownFlows(added || [], (id) => bySite.get(id)), ...sites.flatMap((s) => adFlows(bySite.get(s.id), counted.find(([key]) => key === `site:${s.id}`)[1], last))];
    const all = [...perSite, ...perProduct];
    const results = [...all, ...perRepo].flatMap(({ card, once }) => {
      // Deploys and pull requests have their own entries.
      const keys = new Map(once.goals.filter((g) => g.role !== 'step' && !WORK.has(g.source)).map((g) => [g.key, goalSource(g.source)]));
      return once.rows.filter((r) => keys.has(r.key)).map((r) => ({ ...r, label: r.key, source: keys.get(r.key), product: card }));
    });
    // What changed as it's counted now: visits and clicks from the stored history, goals from their rows.
    const series = new Map(all.flatMap(({ card, own }) => [...new Set(own.goals.map((g) => g.key))]
      .map((key) => [`${card.key}:${key}`, new Map(own.rows.filter((r) => r.key === key).map((r) => [r.date, r.value]))])));
    for (const [key, days] of visits) {
      for (const [field, what] of [['sessions', 'Visits'], ['users', 'Visitors'], ['clicks', 'Search clicks']]) {
        const known = days.filter((d) => d[field] !== null && d[field] !== undefined);
        if (known.length) series.set(`${key}:${what}`, new Map(known.map((d) => [d.date, d[field]])));
      }
    }
    const goalFrom = new Map(all.flatMap(({ card, own }) => own.goals.map((g) => [`${card.key}:${g.key}`, goalSource(g.source)])));
    // Who counts each goal, for its @name.
    const storeOf = new Map(tracked.map((x) => [x.id, x.store || 'chrome']));
    const storesIn = (key) => (list.find((p) => key === `product:${p.id}` || key === `site:${p.siteId}`)?.extensionIds || []).map((id) => storeOf.get(id));
    const via = new Map([...all, ...perRepo].flatMap(({ card, own, once }) => (own || once).goals.map((g) => [`${card.key}:${g.key}`, goalHandles({ source: g.source, label: g.key }, storesIn(card.key))])));
    // What a post or a release is followed by: visits, or installs for a product without any.
    const tracks = new Map(all.map(({ card, own }) => {
      const days = new Map((visits.get(card.key) || []).filter((d) => Number.isFinite(d.sessions)).map((d) => [d.date, d]));
      return [card.key, days.size ? { label: 'visits', last, at: (date) => { const d = days.get(date); return d ? { value: d.sessions, usual: d.baseline ?? null } : null; } } : installTrack(own, last)];
    }));
    // "2 new open issues" says less than the issues themselves, once those can be read.
    const read = new Set(repos.filter((r) => r.issuesRead === 'yes').map((r) => r.name));
    // What is nearly full right now stays on top instead of on the day it was first seen.
    const open = (await warnings().catch(failed('Warnings')) || []).map((w) => ({ w, product: ownerOf(w.siteId ? { type: 'site', id: w.siteId } : w.subject) })).filter((x) => x.product);
    const openKeys = new Set(open.map((x) => x.w.key));
    const alerts = (happened?.alerts || []).filter((a) => !openKeys.has(a.key) && (a.rule !== 'issues' || !read.has(a.subject?.id)));
    if (of && sites[0]?.demo) alerts.push(...sampleChanges(visits.get(card.key) || [], card, last));
    const goals = new Set(all.flatMap(({ card, own }) => own.goals.map((g) => `${card.key}:${g.key.toLowerCase()}`)));
    const mineToo = numberPosts([...added || [], ...(of && sites[0]?.demo ? [sampleSignUps(ofId, { from, last })] : [])], { productOf: (id) => bySite.get(id), from, to, taken: (p, label) => goals.has(`${p.key}:${label.toLowerCase()}`) });
    // One about everything is on every product's own feed too.
    const written = claudePosts(notes, { from, to, productOf: ({ scope = '' }) => {
      const [type, ...id] = scope.split(':');
      const product = scope ? ownerOf({ type, id: id.join(':') }) : card || EVERY;
      return of || !product?.demo ? product : null; // the sample site's stay on its own
    } });
    const items = buildFeed({ written, numbers: [...mineToo, ...moneyPosts(flows, { from, to })], bills: paid.filter((b) => b.kind === 'invoice' && b.day >= from).map((b) => ({ ...b, product: bySite.get(b.siteId) })), seriesOf: (key, what) => series.get(`${key}:${what}`) || null, sourceOf: (key, what) => goalFrom.get(`${key}:${what}`) || 'web', viaOf: (key, what) => via.get(`${key}:${what}`) || [], storesOf: (s) => [storeOf.get(s?.id)].filter(Boolean), trackOf: (key) => tracks.get(key) || null, events: happened?.events, alerts, pulls: pulls || [], issues: issues || [], results, links: shared.flat(), ownerOf });
    const { items: told, news } = people ? withPeople(items, { ...(card?.demo ? samplePeople(card, { from, to }) : await whoCame({ path, to, ownerOf, cardOf }).catch(failed('Who came')) || {}), own: Boolean(of), today: to }) : { items, news: [] };
    // What anybody can see about an app, so one you just added isn't an empty feed.
    const listed = new Map(tracked.map((x) => [x.id, x]));
    const apps = all.map(({ card }) => {
      const parts = list.filter((p) => card.key === `product:${p.id}` || card.key === `site:${p.siteId}`);
      return { product: card, listings: [...new Set(parts.flatMap((p) => p.extensionIds || []))].map((id) => listed.get(id)).filter(Boolean), repos: repos.filter((r) => parts.some((p) => p.repos?.includes(r.name))) };
    });
    return {
      today: to,
      items: told,
      news,
      soFar: todaySoFar({ sites: sites.map((s) => ({ product: bySite.get(s.id), days: visits.get(`site:${s.id}`) || [] })), items: told, today: to, own: Boolean(of) }),
      money: moneyWeek({ flows, costs: paid }, { today: to, own: Boolean(of) }),
      apps: feedApps(apps, { items, today: to, own: Boolean(of), starred: news.some((x) => x.source === 'github') }),
      warnings: open.map(({ w, product }) => ({ id: w.id || w.key, product, app: w.subject.label, source: ALERT_SOURCE[w.subject.type], title: sentence(w.title.replace(`${w.subject.label}: `, '')), detail: w.detail, figure: w.figure, full: w.full, link: w.link, url: w.url, via: alertHandles(w) })),
      ...(of ? { product: { ...card, ...(await about({ card, mine, own: all[0].own, days: visits.get(card.key) || [], repos, items, last, split, stores: storesIn(card.key) })) } } : {}),
      products: all.map(({ card, own }, i) => ({ ...card, stores: apps[i].listings.map(inStore), result: mainResult({ goals: own.goals, rows: own.rows.filter((r) => r.date <= last) }, split) })),
      github: repos.length > 0,
      openSource: openSource
        .sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name))
        .map((r) => ({ name: r.name, short: shortRepo(r.name), owner: ownerOf({ type: 'repo', id: r.name }).key, description: r.description, stars: r.stars, starsGained: r.starsGained, downloads: r.downloads, pullsOpen: r.pullsOpen, issuesOpen: r.issuesOpen })),
      errors: [...new Set(errors)],
    };
  }
  // This week's stars on what is yours, and your posts something happened to since yesterday.
  async function whoCame({ path, to, ownerOf, cardOf }) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(to, i - 6));
    const mine = (rows) => rows.map((x) => ({ ...x, name: ownerOf({ type: 'repo', id: x.repo })?.label })).filter((x) => x.name);
    const git = path ? weekStars(path, githubRepoSeries(path, null, { start: week[0], end: to, dates: week }), week) : { stars: [], starred: [] };
    const talked = await posts?.news(new Date(`${addDays(to, -1)}T00:00:00`).getTime()) || [];
    return { git: { stars: mine(git.stars), starred: mine(git.starred) }, posts: talked.map((p) => ({ ...p, via: eventHandles({ kind: 'post', label: p.title, url: p.url }), of: cardOf(p) })).filter((p) => p.of !== undefined) };
  }
  // One product's sources over the last 28 days, and its visits day by day. A source that
  // isn't connected is null. `via`: who counts it (handles.mjs), as on the posts.
  function about({ card, mine, own, days, repos, items, last, split, stores }) {
    const recent = items.filter((x) => x.date >= split);
    const count = (kinds, test = () => true) => sum(recent.filter((x) => kinds.includes(x.kind)).map((x) => x.entries.filter(test).length));
    const known = days.filter((d) => Number.isFinite(d.sessions) && d.date <= last);
    const before = known.filter((d) => d.date < split);
    const app = own.goals.find((g) => g.source === 'installs');
    const kept = app && mainResult({ goals: [app], rows: own.rows.filter((r) => r.date <= last) }, split);
    const mineRepos = repos.filter((r) => mine?.repos?.includes(r.name));
    const releases = count(['ship'], (e) => e.source === 'github');
    // The host's own count where a goal has it, as beside it in the widgets; else the ones in the feed that worked.
    const goal = own.goals.find((g) => g.source === 'deploys');
    const deploys = goal ? sum(own.rows.filter((r) => r.key === goal.key && r.date >= split && r.date <= last).map((r) => r.value)) : count(['ship'], wentLive);
    const viaOf = (kinds, source) => [...new Set(items.filter((x) => kinds.includes(x.kind)).flatMap((x) => x.entries.filter((e) => !source || e.source === source).flatMap((e) => e.via || [])))];
    const inStores = goalHandles({ source: 'installs', label: app?.key || '' }, stores);
    return {
      sources: {
        web: known.length ? { via: ['googleanalytics'], label: 'visits', value: sum(known.filter((d) => d.date >= split).map((d) => d.sessions)), previous: before.length < HALF ? null : sum(before.map((d) => d.sessions)) } : null,
        app: kept ? { ...kept, via: inStores } : mine?.extensionIds?.length ? { via: inStores, label: 'No numbers yet', value: null, previous: null } : null,
        github: mineRepos.length ? { via: ['github'], label: 'stars', value: sum(mineRepos.map((r) => r.stars)), previous: null, gained: sum(mineRepos.map((r) => r.starsGained || 0)) }
          : releases ? { via: ['github'], label: releases === 1 ? 'release' : 'releases', value: releases, previous: null } : null,
        hosting: deploys ? { via: viaOf(['ship'], 'hosting'), label: deploys === 1 ? 'deploy' : 'deploys', value: deploys, previous: null } : null,
        social: { via: viaOf(['talk']), label: 'posts and mentions', value: count(['talk']), previous: null },
      },
      days: Object.fromEntries(days.filter((d) => Number.isFinite(d.sessions)).map((d) => [d.date, d.sessions])),
      site: card.site,
    };
  }
  return { get };
}

// A store listing, as a part of its product: how many use it and what they gave it.
function inStore(x) {
  const last = x.history?.at(-1) || {};
  return { id: x.id, name: x.title || x.label || x.id, via: goalHandles({ source: 'installs' }, [x.store || 'chrome']), users: last.users ?? null, usersPlus: Boolean(last.usersPlus), rating: last.rating ?? null, ratings: last.ratings ?? null };
}

export function feedRoutes({ feed }) {
  return [['GET', /^\/api\/feed$/, async ({ query }) => feed.get({ of: query.get('of') || '', people: true })]];
}
