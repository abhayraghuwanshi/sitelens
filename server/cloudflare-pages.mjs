// Cloudflare Pages: projects and their production deploys, failed ones too, on the matched site's Trends.
//
// An API token of its own, apart from the one for Web Analytics (cloudflare-analytics.mjs): that one
// may not be allowed to read Pages. The same token can do both. It needs two read permissions,
// Cloudflare Pages (projects and deploys) and Account Settings (the list of accounts).
//  - GET /accounts, then /accounts/{id}/pages/projects (10 a page at most)
//  - GET /accounts/{id}/pages/projects/{name}/deployments?env=production (25 a page at most)
//
// A site matches the project with its address, its own domain or *.pages.dev (www ignored), unless one
// was picked by hand (cloudflarePages.siteMap). A project's id here is "account/name".

import { EngineError } from './engines.mjs';
import { createCache } from './cache.mjs';
import { PAGES_PROJECT as PROJECT, idList, linksOf, placed } from './host-links.mjs';

const API = 'https://api.cloudflare.com/client/v4';
const DAY = 86_400_000;
export const KEPT = 100; // deploys read for a project
const MOST_ACCOUNTS = 20;
const MOST_PAGES = 20;
const HINT = 'In Cloudflare, open My Profile → API Tokens and make one with Cloudflare Pages: Read and Account Settings: Read.';

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const bareHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:?#].*$/, '').replace(/^www\./, '');

// Only what's worth showing: a project's answer also has its environment variables, which never leave here.
export const publicProject = (p, account) => ({
  id: `${account}/${p.name}`, name: p.name || '',
  domains: (p.domains || []).filter((d) => d && d !== p.subdomain), subdomain: p.subdomain || '',
});
// A deploy went live when its last stage, "deploy", did. One that was skipped or cancelled never ran.
export function publicDeploy(d) {
  const { name, status } = d.latest_stage || {};
  const meta = d.deployment_trigger?.metadata || {};
  return {
    id: d.id || '', created: Date.parse(d.created_on || '') || 0,
    state: d.is_skipped ? 'skipped' : status === 'failure' ? 'failed' : name === 'deploy' && status === 'success' ? 'ready' : status || '',
    commit: String(meta.commit_message || '').split('\n')[0].slice(0, 120), ref: meta.branch || '', sha: String(meta.commit_hash || '').slice(0, 7),
  };
}
// Its own domains first: that's the address people visit.
export const pagesHosts = (p) => [...p.domains, p.subdomain].filter(Boolean);
export const deployUrl = (project, id) => `https://dash.cloudflare.com/${project.replace('/', '/pages/view/')}/${encodeURIComponent(id)}`;

export function createCloudflarePages({ store, cacheDb = null, fetchImpl = fetch, now = () => Date.now() }) {
  // Kept on disk and served stale while Cloudflare is asked again, like Netlify's.
  const cache = createCache({ db: cacheDb, name: 'cloudflare-pages', staleFor: cacheDb ? DAY : 0, now });
  let lastError = '';

  async function config() {
    const s = await store.get();
    const token = s.sources?.cloudflarePagesToken || '';
    return { token, tokenSource: token ? 'settings' : '', siteMap: s.cloudflarePages?.siteMap || {} };
  }
  async function token() {
    const cfg = await config();
    if (!cfg.token) throw new EngineError('Cloudflare Pages isn’t connected yet.', { status: 409, kind: 'needs-cloudflare-pages', hint: 'Connect it in Account → Connections → Cloudflare Pages.' });
    return cfg.token;
  }

  async function call(path, bearer, query = {}) {
    let res;
    try {
      res = await fetchImpl(`${API}${path}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${bearer}` }, signal: AbortSignal.timeout(25_000) });
    } catch (err) {
      throw new EngineError(`Couldn’t reach Cloudflare: ${err.message}`, { status: 502, kind: 'cloudflare-pages' });
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.success !== false) return data;
    const said = (data.errors || []).map((e) => e.message).filter(Boolean).join(' ');
    if (res.status === 401 || res.status === 403) throw new EngineError(`Cloudflare didn’t allow that${said ? `: ${said}` : '.'}`, { status: 502, kind: 'cloudflare-pages-auth', hint: HINT });
    throw new EngineError(`Cloudflare: ${said || `returned ${res.status}.`}`, { status: res.status === 429 ? 429 : 502, kind: 'cloudflare-pages' });
  }
  async function pages(path, bearer, size, { query = {}, most = Infinity } = {}) {
    const out = [];
    for (let page = 1; page <= MOST_PAGES && out.length < most; page += 1) {
      const data = await call(path, bearer, { ...query, page, per_page: size });
      out.push(...(data.result || []));
      if ((data.result || []).length < size || page >= (data.result_info?.total_pages || Infinity)) break;
    }
    return out;
  }

  async function projectsWith(bearer) {
    const accounts = (await pages('/accounts', bearer, 50)).slice(0, MOST_ACCOUNTS);
    if (!accounts.length) throw new EngineError('Cloudflare showed no account to read.', { status: 502, kind: 'cloudflare-pages-auth', hint: HINT });
    const lists = await Promise.allSettled(accounts.map(async (a) => (await pages(`/accounts/${encodeURIComponent(a.id)}/pages/projects`, bearer, 10)).map((p) => publicProject(p, a.id))));
    // One account that says no mustn't hide the others.
    if (lists.every((l) => l.status === 'rejected')) throw lists[0].reason;
    return lists.flatMap((l) => l.value || []).filter((p) => PROJECT.test(p.id));
  }

  async function projects({ fresh = false } = {}) {
    const bearer = await token();
    return cache.wrap(`projects:${bearer.slice(-6)}`, 10 * 60_000, fresh, async () => {
      try {
        const found = await projectsWith(bearer);
        lastError = '';
        return found;
      } catch (err) {
        lastError = err.message;
        throw err;
      }
    });
  }

  async function deploys(id, { fresh = false } = {}) {
    if (!PROJECT.test(id)) throw new EngineError('That isn’t a Cloudflare Pages project.', { kind: 'validation' });
    const bearer = await token();
    const [account, name] = id.split('/');
    return cache.wrap(`deploys:${id}`, 10 * 60_000, fresh, async () => (await pages(`/accounts/${account}/pages/projects/${name}/deployments`, bearer, 25, { query: { env: 'production' }, most: KEPT })).map(publicDeploy));
  }

  const status = async () => ({ tokenSource: (await config()).tokenSource, login: '', lastError });

  // Checked by listing the projects, before it's kept. '' disconnects.
  async function saveToken(given) {
    const value = String(given ?? '').trim();
    const found = value ? await projectsWith(value) : [];
    await store.update((s) => {
      s.sources = { ...(s.sources || {}) };
      if (value) s.sources.cloudflarePagesToken = value;
      else delete s.sources.cloudflarePagesToken;
    });
    cache.clear();
    lastError = '';
    return { ok: true, projects: found.length };
  }

  async function matches(sites, opts = {}) {
    const cfg = await config();
    return cfg.token ? matchPages(sites, await projects(opts), cfg.siteMap) : {};
  }

  // One project or several; none means "not on Cloudflare Pages".
  async function setMatch(siteId, ids) {
    const id = String(siteId ?? '');
    if (!/^[\w-]{1,80}$/.test(id)) throw new EngineError('Unknown site.', { kind: 'validation' });
    const picked = idList(ids);
    if (picked.some((x) => !PROJECT.test(x))) throw new EngineError('That isn’t a Cloudflare Pages project.', { kind: 'validation' });
    await store.update((s) => { s.cloudflarePages = { ...(s.cloudflarePages || {}), siteMap: { ...(s.cloudflarePages?.siteMap || {}), [id]: picked } }; });
    return { ok: true };
  }

  // Production deploys as marks on the matched site's Trends (annotations.registerSource).
  async function annotations({ from = '', to = '', scopes = null } = {}) {
    if (!(await config()).token) return [];
    const matched = await matches(await store.sites()).catch(() => ({}));
    const wanted = scopes?.length ? new Set(scopes) : null;
    const since = from ? Date.parse(`${from}T00:00:00Z`) : now() - 365 * DAY;
    const until = to ? Date.parse(`${to}T23:59:59Z`) : now();
    const rows = await Promise.all(Object.entries(matched)
      .filter(([siteId]) => !wanted || wanted.has(`site:${siteId}`))
      .flatMap(([siteId, m]) => m.projects.map((id) => [siteId, id]))
      .map(async ([siteId, id]) => (await deploys(id).catch(() => []))
        .filter((d) => (d.state === 'ready' || d.state === 'failed') && d.created >= since && d.created <= until)
        .map((d) => ({
          id: `cloudflarepages-${d.id}`, date: isoDay(d.created), at: d.created, kind: 'deploy', source: 'cloudflarepages', scope: `site:${siteId}`,
          label: `${d.state === 'failed' ? 'Failed deploy' : 'Deploy'} on ${id.split('/')[1]}${d.commit ? `: ${d.commit}` : ''}`.slice(0, 140), url: deployUrl(id, d.id),
        }))));
    return rows.flat();
  }

  return { status, saveToken, projects, deploys, matches, setMatch, annotations };
}

export function matchPages(sites, projects, siteMap = {}) {
  return Object.fromEntries(sites.filter((s) => !s.demo).map((site) => {
    const host = bareHost(site.host);
    const { ids, manual } = linksOf(site, projects, siteMap, { idOf: (p) => p.id, serves: (p) => Boolean(host) && pagesHosts(p).some((d) => bareHost(d) === host) });
    return [site.id, { project: ids[0] || '', projects: ids, manual }];
  }));
}

export function cloudflarePagesRoutes({ pages, store }) {
  return [
    ['GET', /^\/api\/cloudflare-pages\/status$/, async () => pages.status()],
    ['POST', /^\/api\/cloudflare-pages\/token$/, async ({ body }) => pages.saveToken(body?.token)],
    ['GET', /^\/api\/cloudflare-pages\/projects$/, async ({ query }) => {
      const list = await pages.projects({ fresh: query.has('fresh') });
      const sites = (await store.sites()).filter((s) => !s.demo);
      const matched = await pages.matches(sites);
      return {
        projects: list.map((p) => ({ id: p.id, name: p.name, host: pagesHosts(p)[0] || '' })),
        yours: placed(list, sites, Object.fromEntries(sites.map((s) => [s.id, matched[s.id]?.projects || []])), pagesHosts),
        sites: sites.map((s) => ({ id: s.id, label: s.label || s.host, host: s.host || '', ...matched[s.id] })),
      };
    }],
    ['POST', /^\/api\/cloudflare-pages\/match$/, async ({ body }) => pages.setMatch(body?.site, body?.project)],
  ];
}
