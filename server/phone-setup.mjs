// The phone app's Settings: find your app, add it, connect Google Analytics and GitHub. Quick to
// start with; every other service is in phone-connect.mjs, and BigQuery is set up on the web.
//
//   GET  /api/phone/setup            your apps, and how Google and GitHub are connected
//   GET  /api/phone/find?q=          apps by name or link, or a website (store-search.mjs)
//   GET  /api/phone/analytics        your Google Analytics properties; ?property= the websites in one
//   POST /api/phone/add              { app: { link } }, { site: { host, property } } or { repo }, with { name, to }:
//                                    `to` is the app it's a part of, by its key
//   POST /api/phone/analytics        { site, property, host }: connects a site that's already here
//   GET  /api/phone/repos            your GitHub repos, and which apps each is a part of
//   POST /api/phone/repos            { key, repo, on }: a repo is part of an app, or not
//   POST /api/phone/repos/look       asks GitHub again
//   POST /api/phone/remove           { key }

import { baseDomain } from '../shared/sitelens/site.js';
import { listAccountSummaries, listDataStreams, runReport } from '../shared/sitelens/ga4.js';
import { listSearchSites } from '../shared/sitelens/gsc.js';
import { STORES } from './cws.mjs';
import { slugify } from './products.mjs';
import { hostIn } from './store-search.mjs';
import { ValidationError } from './store.mjs';

const bare = (host) => String(host || '').toLowerCase().replace(/^www\./, '');
const storeOf = (e) => (STORES[e.store] || STORES.chrome).label;
const nameOf = (e) => e.label || e.title || e.id;

// Pure: what's saved → one row for each app, as Home names them. A site and the store listings
// linked to it are one app; a listing nobody linked is one by itself.
export function appsOf({ sites, products, extensions }) {
  const listing = new Map(extensions.map((e) => [e.id, e]));
  const stores = (ids) => ids.map((id) => listing.get(id)).filter(Boolean).map((e) => ({ id: e.id, name: nameOf(e), store: storeOf(e), icon: e.icon || '' }));
  const used = new Set(products.flatMap((p) => p.extensionIds || []));
  const real = new Set(sites.filter((s) => !s.demo).map((s) => s.id));
  return [
    ...sites.filter((s) => !s.demo).map((s) => {
      const p = products.find((x) => x.siteId === s.id);
      return { key: `site:${s.id}`, name: p?.label || s.label || s.host, site: s.id, host: s.host, property: s.propertyId || '', search: Boolean(s.searchSite), stores: stores(p?.extensionIds || []), repos: p?.repos || [] };
    }),
    ...products.filter((p) => !real.has(p.siteId)).map((p) => ({ key: `product:${p.id}`, name: p.label, site: '', host: p.domains?.[0]?.name || '', property: '', search: false, stores: stores(p.extensionIds || []), repos: p.repos || [] })),
    ...extensions.filter((e) => !used.has(e.id)).map((e) => ({ key: `store:${e.id}`, name: nameOf(e), site: '', host: '', property: '', search: false, stores: stores([e.id]), repos: [] })),
  ];
}

// The websites a property counts, busiest first. Google Analytics names a site by the address its
// visits came to, which can differ from the one typed when it was set up (www or not).
export function websitesIn(rows, streams = []) {
  const seen = rows.map((r) => ({ host: hostIn(r.hostName), visits: Number(r.sessions) || 0 })).filter((r) => r.host);
  if (seen.length) return seen;
  // Nothing counted yet: the addresses it was set up with.
  return [...new Set(streams.map((s) => hostIn(s.defaultUri)).filter(Boolean))].map((host) => ({ host, visits: 0 }));
}

// The Search Console property for a site: the whole domain's, else the one for this address.
export function searchFor(host, list) {
  const urls = list.map((x) => x.siteUrl);
  return urls.find((u) => u === `sc-domain:${bare(host)}`) || urls.find((u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') === bare(host)) || '';
}

const letters = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// The repos a search means: the one a link names, else those with the words in their name.
export const repoIn = (text) => /(?:^|\/\/|www\.)github\.com\/([\w.-]+\/[\w.-]+)/i.exec(String(text || '').trim())?.[1].replace(/\.git$/, '') || '';
export function reposFor(q, repos) {
  const named = repoIn(q);
  if (named) return repos.filter((r) => r.name.toLowerCase() === named.toLowerCase());
  const word = letters(q);
  return word.length < 3 ? [] : repos.filter((r) => letters(r.name.split('/')[1]).includes(word)).slice(0, 4);
}

const NO_GITHUB = { source: async () => '', available: () => false, choose: () => '', status: () => ({}), repos: () => [], sync: async () => {} };
const tidy = ({ name, to }) => ({ name: String(name || ''), to: String(to || '') });

export function createPhoneSetup({ store, auth, products, extensions, find, cache, saved = () => {}, removed = () => {}, listed = () => {}, github = NO_GITHUB, google = { listAccountSummaries, listDataStreams, runReport, listSearchSites } }) {
  const read = async () => ({ sites: await store.sites(), products: await products.list(), extensions: await extensions.list() });

  async function setup() {
    const [all, g, hub, saved_] = await Promise.all([read(), auth.status(), github.source(), store.get()]);
    const { login = '', again = false } = github.status();
    return {
      apps: appsOf(all),
      downloads: Boolean(saved_.sources?.appStoreKey), // Apple's reports are connected
      google: { connected: Boolean(g.connected && !g.expired && !g.broken), again: Boolean(g.expired || g.broken), mode: g.mode || '', email: g.email || '', signIn: Boolean(g.oauthAvailable) },
      github: { connected: Boolean(hub && !again), again: Boolean(hub && again), login, signIn: github.available() },
    };
  }

  // Each app found, and whether it's already here.
  async function search(q, country) {
    const link = repoIn(q);
    const [got, { sites, extensions: have, products: list }, hub] = await Promise.all([link ? { apps: [], missed: [], host: '' } : find(q, { country }), read(), github.source()]);
    const ids = new Set(have.map((e) => e.id));
    return {
      apps: got.apps.map((a) => ({ ...a, store: STORES[a.store].label, have: ids.has(a.id) })),
      missed: got.missed,
      repos: hub ? reposFor(q, github.repos()).map((r) => ({ ...r, have: list.some((p) => p.repos?.includes(r.name)) })) : [],
      link, // a GitHub link that isn't one of your repos finds nothing
      site: got.host ? { host: got.host, have: sites.some((s) => !s.demo && bare(s.host) === bare(got.host)) } : null,
    };
  }

  async function analytics(property, fresh = false) {
    const token = await auth.token();
    const who = (await auth.status()).email || '';
    if (!property) {
      const sites = await store.sites();
      const list = await cache.wrap(`phone:properties:${who}`, 5 * 60_000, fresh, () => google.listAccountSummaries({ token }));
      return { properties: list.map((p) => ({ id: p.id, name: p.name, account: p.account, used: sites.filter((s) => s.propertyId === p.id).map((s) => s.label || s.host) })) };
    }
    if (!/^\d+$/.test(property)) throw new ValidationError('GA4 property IDs are numeric.');
    return cache.wrap(`phone:websites:${who}:${property}`, 5 * 60_000, false, async () => {
      const report = await google.runReport({ token, propertyId: property, body: { dateRanges: [{ startDate: '28daysAgo', endDate: 'today' }], dimensions: [{ name: 'hostName' }], metrics: [{ name: 'sessions' }], orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 20 } });
      const rows = report.rows || [];
      const websites = websitesIn(rows);
      return { websites: websites.length ? websites : websitesIn([], await google.listDataStreams({ token, propertyId: property })) };
    });
  }

  // Search Console comes along by itself when the same Google account has it.
  async function searchSite(host) {
    try { return searchFor(host, await google.listSearchSites({ token: await auth.token() })); } catch { return ''; }
  }

  // Saves what was added as an app of its own, or as part of the one it belongs to.
  async function put(to, label, part) {
    const { sites, products: list, extensions: have } = await read();
    const [kind, id] = [to.slice(0, to.indexOf(':')), to.slice(to.indexOf(':') + 1)];
    const p = kind === 'site' ? list.find((x) => x.siteId === id) : kind === 'product' ? list.find((x) => x.id === id) : null;
    if (p) return products.save({ ...p, previousId: p.id, ...part, extensionIds: [...new Set([...(p.extensionIds || []), ...(part.extensionIds || [])])], repos: [...new Set([...(p.repos || []), ...(part.repos || [])])] });
    const site = kind === 'site' && sites.find((s) => s.id === id);
    if (site) return products.save({ label: site.label || site.host, siteId: site.id, ...part });
    const listing = kind === 'store' && have.find((e) => e.id === id);
    if (listing) return products.save({ label: nameOf(listing), id: slugify(nameOf(listing)) || id, ...part, extensionIds: [...new Set([id, ...(part.extensionIds || [])])] });
    if (to) throw new ValidationError('That app was removed.');
    return products.save({ label, id: slugify(label) || part.siteId || part.extensionIds?.[0] || slugify(part.repos[0]), ...part });
  }

  async function addSite({ host: typed, property = '' }, { name = '', to = '' }) {
    const host = hostIn(typed);
    if (!host) throw new ValidationError('Type a website like example.com.');
    const { sites } = await read();
    if (sites.some((s) => !s.demo && bare(s.host) === bare(host))) throw new ValidationError(`${host} is already here.`);
    if (to.startsWith('site:')) throw new ValidationError('That app has a website already.');
    const label = String(name).trim().slice(0, 80) || bare(host);
    const site = await store.saveSite({ host, label, propertyId: property, searchSite: property ? await searchSite(host) : '' });
    try { await put(to, label, { siteId: site.id, domains: [{ name: baseDomain(host) }] }); } catch (err) { await store.removeSite(site.id); throw err; }
    saved(site.id);
    return { key: `site:${site.id}` };
  }

  async function addApp({ link }, { name = '', to = '' }) {
    const added = await extensions.add(link);
    listed(added.id);
    const mine = async () => appsOf(await read()).find((a) => !a.key.startsWith('store:') && a.stores.some((s) => s.id === added.id));
    const label = String(name || added.title || '').trim().slice(0, 80) || added.id;
    if (to || !await mine()) await put(to, label, { extensionIds: [added.id] });
    return { key: (await mine())?.key || '' };
  }

  const myRepo = async (name) => {
    if (!await github.source() || !github.repos().some((r) => r.name === name)) throw new ValidationError('Kauzl can’t see that repo yet. Choose it on GitHub first.');
    return name;
  };
  // A project with no website or store page is an app too.
  async function addRepo(repo, { name = '', to = '' }) {
    await myRepo(repo);
    const label = String(name).trim().slice(0, 80) || repo.split('/')[1];
    return keyOf(await put(to, label, { repos: [repo] }));
  }
  const keyOf = (p) => { if (p.siteId) saved(p.siteId); return { key: p.siteId ? `site:${p.siteId}` : `product:${p.id}` }; };

  async function repos() {
    const [source, list] = await Promise.all([github.source(), products.list()]);
    const { running = false, lastError = '' } = github.status();
    if (!source) return { syncing: false, error: '', choose: '', repos: [] };
    const all = github.repos();
    return { syncing: running, error: all.length ? '' : lastError, choose: source === 'oauth' ? github.choose() : '', repos: all.map((r) => ({ ...r, used: list.filter((p) => p.repos?.includes(r.name)).map((p) => p.label) })) };
  }

  async function setRepo({ key = '', repo = '', on } = {}) {
    if (!appsOf(await read()).some((a) => a.key === key)) throw new ValidationError('That app was removed.');
    if (on) return keyOf(await put(String(key), '', { repos: [await myRepo(repo)] }));
    const p = (await products.list()).find((x) => key === `site:${x.siteId}` || key === `product:${x.id}`);
    if (!p?.repos?.includes(repo)) return { key };
    const rest = p.repos.filter((r) => r !== repo);
    if (!p.siteId && !rest.length && !p.extensionIds?.length && !p.domains?.length) throw new ValidationError('This repo is all the app has. Remove the app instead.');
    return keyOf(await products.save({ ...p, previousId: p.id, repos: rest }));
  }

  async function connect({ site: id, property, host: typed }) {
    const site = (await store.sites()).find((s) => s.id === id && !s.demo);
    if (!site) throw new ValidationError('That app was removed.');
    if (!/^\d+$/.test(String(property || ''))) throw new ValidationError('Pick a Google Analytics property.');
    const host = hostIn(typed);
    // Only between www and not: any other address is another website.
    const as = host && bare(host) === bare(site.host) ? host : site.host;
    await store.saveSite({ ...site, host: as, propertyId: property, searchSite: site.searchSite || await searchSite(as) });
    saved(id);
    return { key: `site:${id}` };
  }

  // The app, and what Kauzl kept about it. A listing another app uses too stays.
  async function remove(key) {
    const all = await read();
    const app = appsOf(all).find((a) => a.key === key);
    if (!app) throw new ValidationError('That app was removed.');
    const mine = all.products.filter((p) => (app.site ? p.siteId === app.site : key === `product:${p.id}`));
    const kept = new Set(all.products.filter((p) => !mine.includes(p)).flatMap((p) => p.extensionIds || []));
    for (const p of mine) await products.remove(p.id);
    for (const s of app.stores) if (!kept.has(s.id)) await extensions.remove(s.id);
    if (app.site) { await store.removeSite(app.site); removed(app.site); }
    return { ok: true };
  }

  // Not waited for: a long list takes GitHub a minute, and the page asks again while it runs.
  const look = async () => { if (await github.source()) github.sync().catch(() => {}); return repos(); };

  return { setup, search, analytics, connect, remove, repos, setRepo, look, add: (body = {}) => (body.site ? addSite(body.site, tidy(body)) : body.repo ? addRepo(String(body.repo), tidy(body)) : addApp({ link: String(body.app?.link || '') }, tidy(body))) };
}

export function phoneSetupRoutes({ phoneSetup }) {
  return [
    ['GET', /^\/api\/phone\/setup$/, async () => phoneSetup.setup()],
    ['GET', /^\/api\/phone\/find$/, async ({ query }) => phoneSetup.search(query.get('q') || '', (query.get('country') || 'us').toLowerCase())],
    ['GET', /^\/api\/phone\/analytics$/, async ({ query }) => phoneSetup.analytics(query.get('property') || '', query.has('fresh'))],
    ['POST', /^\/api\/phone\/add$/, async ({ body }) => phoneSetup.add(body || {})],
    ['POST', /^\/api\/phone\/analytics$/, async ({ body }) => phoneSetup.connect(body || {})],
    ['GET', /^\/api\/phone\/repos$/, async () => phoneSetup.repos()],
    ['POST', /^\/api\/phone\/repos$/, async ({ body }) => phoneSetup.setRepo(body || {})],
    ['POST', /^\/api\/phone\/repos\/look$/, async () => phoneSetup.look()],
    ['POST', /^\/api\/phone\/remove$/, async ({ body }) => phoneSetup.remove(String(body?.key || ''))],
  ];
}
