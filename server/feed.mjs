// Home's feed: what happened across every product, newest day first. One entry per
// product, day and kind, so ten deploys in a day read as one line:
//   result   what people did that you count: goals, installs, downloads, new stars
//   link     a UTM link's first visits, or a day far busier than usual (links.mjs)
//   change   visits, search or a goal far from usual (from the alerts)
//   ship     deploys, releases, extension versions
//   pull     pull requests raised
//   talk     your posts, and mentions of you
//   note     your notes, ads you started, other alerts
// Beside it: each product with its main result, and the open-source repos you show on Home.
// A repo that is neither a product's nor shown on Home stays out of the feed.
import { githubIssues, githubPulls, githubRepoSeries, githubStatus } from './github.mjs';
import { showsOnHome } from './home-repos.mjs';

const DAY = 86_400_000;
export const FEED_DAYS = 56; // this 28 days and the 28 before, which the products are compared with
const HALF = 28;
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const sum = (list) => list.reduce((a, b) => a + b, 0);
const fmt = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const shortRepo = (name) => name.split('/').pop();

const ORDER = ['change', 'result', 'link', 'issue', 'ship', 'pull', 'talk', 'note'];
const EVENT_KIND = { deploy: 'ship', release: 'ship', extension: 'ship', post: 'talk', mention: 'talk' };
const CHANGE_RULES = new Set(['traffic', 'search', 'installs', 'goals']);
const WORK = new Set(['deploys', 'pulls']);
const METRIC = { sessions: 'Visits', users: 'Visitors', 'search clicks': 'Search clicks', 'listing installs': 'Extension installs' };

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

// → items, newest day first. Pure.
//   events, alerts: calendar.events; results: [{ date, product, label, value }]
//   links: linkNews entries, each with its product
//   seriesOf(product key, 'Visits') → Map(date → value) as recorded now, or null
//   ownerOf({ type, id }) → { key, label, … } the product something belongs to, or null
export function buildFeed({ events = [], alerts = [], pulls = [], issues = [], results = [], links = [], seriesOf = () => null, ownerOf }) {
  const groups = new Map();
  const put = (date, kind, product, entry) => {
    if (!product) return; // a repo you don't follow here
    const key = `${date}:${kind}:${product.key}`;
    if (!groups.has(key)) groups.set(key, { id: key, date, kind, product, entries: [] });
    groups.get(key).entries.push(entry);
  };
  for (const r of results) if (r.value > 0) put(r.date, 'result', r.product, { label: r.label, value: r.value });
  for (const { date, product, ...link } of [...links].sort((a, b) => b.value - a.value)) put(date, 'link', product, link);
  for (const e of events) {
    const [type, ...rest] = String(e.scope || '').split(':');
    put(e.date, EVENT_KIND[e.kind] || 'note', ownerOf({ type, id: rest.join(':') }), { type: e.kind, text: e.label, url: e.url || '' });
  }
  for (const p of pulls) put(p.date, 'pull', ownerOf({ type: 'repo', id: p.repo }), { text: p.title, repo: p.repo, number: p.number, by: p.author, state: p.state });
  for (const x of issues) put(x.date, 'issue', ownerOf({ type: 'repo', id: x.repo }), { text: x.title, repo: x.repo, number: x.number, by: x.author, state: x.state });
  for (const a of alerts) {
    if (a.rule === 'mentions' || a.rule === 'stars') continue; // already here as a mention, or as new stars
    const product = ownerOf(a.subject || {});
    if (!product) continue;
    if (CHANGE_RULES.has(a.rule) && Number.isFinite(a.value) && Number.isFinite(a.baseline)) {
      const change = readChange(a, seriesOf(product.key, readChange(a).what));
      if (change) put(a.date, 'change', product, { ...change, alert: a.id, unread: !a.read });
    } else {
      const lead = `${a.subject?.label}: `;
      put(a.date, 'note', product, { type: 'alert', text: a.subject?.label && a.title.startsWith(lead) ? a.title.slice(lead.length) : a.title, detail: a.detail, alert: a.id, unread: !a.read });
    }
  }
  for (const g of groups.values()) {
    if (g.kind !== 'change') continue;
    // Visits and visitors falling together is one piece of news.
    if (g.entries.some((e) => e.what === 'Visits')) g.entries = g.entries.filter((e) => e.what !== 'Visitors');
    g.entries.sort((a, b) => (b.what === 'Visits') - (a.what === 'Visits'));
  }
  return [...groups.values()].sort((a, b) => b.date.localeCompare(a.date) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.product.label.localeCompare(b.product.label));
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

export function createFeed({ store, products, extensions, calendar, outcomes, links = null, githubDbPath = () => null, today = () => new Date().toLocaleDateString('en-CA') }) {
  async function get() {
    const to = today();
    // Whole days for the products, the same ones as the visits beside them; the feed has today too.
    const last = addDays(to, -1);
    const from = addDays(last, -(FEED_DAYS - 1));
    const split = addDays(last, -(HALF - 1));
    const [allSites, list, tracked] = await Promise.all([store.sites(), products.list(), extensions.list()]);
    const sites = allSites.filter((s) => !s.demo);
    const errors = [];
    const failed = (name) => (err) => { errors.push(`${name}: ${err.message}`); return null; };
    const claimed = await outcomes.claims(sites);

    const bySite = new Map(allSites.map((s) => {
      const p = list.find((x) => x.siteId === s.id);
      return [s.id, { key: `site:${s.id}`, label: p?.label || s.label, site: s.id, host: s.host, demo: Boolean(s.demo) }];
    }));
    const siteless = list.filter((p) => !bySite.has(p.siteId)).map((p) => ({ product: p, card: { key: `product:${p.id}`, label: p.label, site: '', host: '', href: onlyThing(p) } }));
    const path = githubDbPath();
    const dates = Array.from({ length: HALF }, (_, i) => addDays(split, i));
    const repos = path ? await Promise.resolve().then(() => githubRepoSeries(path, null, { start: split, end: last, dates })).catch(failed('GitHub')) || [] : [];
    const { homeRepos } = await store.get();
    const login = path ? githubStatus(path).login : '';
    const openSource = repos.filter((r) => showsOnHome(r, homeRepos, login));
    const shown = new Set(openSource.map((r) => r.name));

    const ownerOf = ({ type, id }) => {
      if (type === 'site' && bySite.has(id)) return bySite.get(id);
      const source = type === 'ext' || type === 'extension' ? 'installs' : 'pulls';
      const field = source === 'installs' ? 'extensionIds' : 'repos';
      const site = claimed.get(`${source}:${id}`) || (source === 'pulls' && claimed.get(`stars:${id}`));
      if (site) return bySite.get(site);
      const own = siteless.find((x) => x.product[field]?.includes(id));
      if (own) return own.card;
      if (type === 'repo') return shown.has(id) ? { key: `repo:${id}`, label: shortRepo(id), site: '', host: '' } : null;
      const ext = tracked.find((x) => x.id === id);
      return ext ? { key: `ext:${id}`, label: ext.title || ext.label || id, site: '', host: '' } : { key: 'all', label: 'All products', site: '', host: '' };
    };

    const [happened, pulls, issues, shared, perSite, perProduct, perRepo] = await Promise.all([
      calendar.events({ from, to, site: 'all' }).catch(failed('Events')),
      path ? Promise.resolve().then(() => githubPulls(path, from, to)).catch(failed('GitHub')) : [],
      path ? Promise.resolve().then(() => githubIssues(path, from, to)).catch(failed('GitHub')) : [],
      Promise.all(sites.map(async (s) => (await links?.news(s, from, to).catch(failed(s.label)) || []).map((l) => ({ ...l, product: bySite.get(s.id) })))),
      // Each product's own full numbers; for the feed, what two of them share is told once.
      Promise.all(sites.map(async (s) => {
        const none = { goals: [], rows: [] };
        const own = await outcomes.goalDays(s, from, to).catch(failed(s.label)) || none;
        const once = await outcomes.goalDays(s, from, to, { among: sites }).catch(() => none);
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
    ]);
    const all = [...perSite, ...perProduct];
    const results = [...all, ...perRepo].flatMap(({ card, once }) => {
      // Deploys and pull requests have their own entries.
      const keys = new Set(once.goals.filter((g) => g.role !== 'step' && !WORK.has(g.source)).map((g) => g.key));
      return once.rows.filter((r) => keys.has(r.key)).map((r) => ({ ...r, label: r.key, product: card }));
    });
    // What changed as it's counted now: visits and clicks from the stored history, goals from their rows.
    const series = new Map(all.flatMap(({ card, own }) => [...new Set(own.goals.map((g) => g.key))]
      .map((key) => [`${card.key}:${key}`, new Map(own.rows.filter((r) => r.key === key).map((r) => [r.date, r.value]))])));
    const moved = new Set((happened?.alerts || []).filter((a) => ['traffic', 'search'].includes(a.rule)).map((a) => a.subject?.id));
    await Promise.all(sites.filter((s) => moved.has(s.id)).map(async (s) => {
      const got = await calendar.metrics({ site: s.id, from, to }).catch(() => null);
      for (const [field, what] of [['sessions', 'Visits'], ['users', 'Visitors'], ['clicks', 'Search clicks']]) {
        const known = (got?.days || []).filter((d) => d[field] !== null && d[field] !== undefined);
        if (known.length) series.set(`site:${s.id}:${what}`, new Map(known.map((d) => [d.date, d[field]])));
      }
    }));
    // "2 new open issues" says less than the issues themselves, once those can be read.
    const read = new Set(repos.filter((r) => r.issuesRead === 'yes').map((r) => r.name));
    const alerts = (happened?.alerts || []).filter((a) => a.rule !== 'issues' || !read.has(a.subject?.id));
    return {
      today: to,
      items: buildFeed({ seriesOf: (key, what) => series.get(`${key}:${what}`) || null, events: happened?.events, alerts, pulls: pulls || [], issues: issues || [], results, links: shared.flat(), ownerOf }),
      products: all.map(({ card, own }) => ({ ...card, result: mainResult({ goals: own.goals, rows: own.rows.filter((r) => r.date <= last) }, split) })),
      github: repos.length > 0,
      openSource: openSource
        .sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name))
        .map((r) => ({ name: r.name, short: shortRepo(r.name), description: r.description, stars: r.stars, starsGained: r.starsGained, downloads: r.downloads, pullsOpen: r.pullsOpen, issuesOpen: r.issuesOpen })),
      errors: [...new Set(errors)],
    };
  }
  return { get };
}

export function feedRoutes({ feed }) {
  return [['GET', /^\/api\/feed$/, async () => feed.get()]];
}
