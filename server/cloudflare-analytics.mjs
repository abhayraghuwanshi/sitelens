// Cloudflare Web Analytics: visits and page views for the websites it counts.
//
// Signed in (connect.mjs), or with an API token from Settings, else CLOUDFLARE_API_TOKEN in .env.
// Either needs two read permissions: Account Analytics (the numbers) and Account Settings (the list).
//  - GET /accounts, then /accounts/{id}/rum/site_info/list: the websites, each with its site tag.
//  - POST /graphql, rumPageloadEventsAdaptiveGroups: `count` is page views, `sum.visits` is visits
//    (page views that came from another site, or from nowhere). It's sampled, so small numbers come
//    in tens, and it doesn't count people. It answers for 93 days at a time, 184 days back.
//
// A Kauzl site is matched by domain (www ignored); a hand-picked site tag wins.

import { EngineError } from './engines.mjs';
import { createCache } from './cache.mjs';
import { cloudflareAccessToken } from './connect.mjs';
import { historyRange } from './github.mjs';

const API = 'https://api.cloudflare.com/client/v4';
const DAY = 86_400_000;
const KEEPS_DAYS = 183;
const ASK_DAYS = 90;
const MOST_ROWS = 10_000;
const MOST_ACCOUNTS = 20;
const TAG = /^[a-f0-9]{32}$/;
const DIMS = { source: 'refererHost', page: 'requestPath', country: 'countryName', device: 'deviceType', browser: 'userAgentBrowser' };
const HINT = 'In Cloudflare, open My Profile → API Tokens and make one with Account Analytics: Read and Account Settings: Read.';

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const plusDays = (day, n) => isoDay(Date.parse(`${day}T00:00:00Z`) + n * DAY);
const bareHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/^www\./, '');
const countries = new Intl.DisplayNames(['en'], { type: 'region' });

// What Cloudflare calls a row → what Google Analytics would, so the two read the same.
function named(dim, value) {
  const v = String(value ?? '');
  if (dim === 'source') return v || '(direct)';
  if (!v) return '(not set)';
  if (dim === 'country') { try { return countries.of(v); } catch { return v; } }
  return dim === 'browser' ? v.replace(/Derivative|Mobile/g, '') || v : v;
}

export function matchSites(sites, available = [], siteMap = {}) {
  return Object.fromEntries(sites.filter((s) => !s.demo).map((site) => {
    if (Object.hasOwn(siteMap, site.id)) return [site.id, { siteId: String(siteMap[site.id] || ''), manual: true }];
    const host = bareHost(site.host);
    const hit = host && available.find((a) => bareHost(a.name) === host);
    return [site.id, { siteId: hit ? hit.id : '', manual: false }];
  }));
}

export function createCloudflareAnalytics({ store, env = process.env, cacheDb = null, fetchImpl = fetch, now = () => Date.now() }) {
  const cache = createCache({ db: cacheDb, name: 'cloudflare-analytics', staleFor: cacheDb ? DAY : 0, now });
  let lastError = '';

  async function config() {
    const s = await store.get();
    const pasted = s.sources?.cloudflareAnalyticsToken;
    return {
      pasted: pasted || env.CLOUDFLARE_API_TOKEN || '',
      tokenSource: pasted ? 'settings' : s.sources?.cloudflareOAuth ? 'oauth' : env.CLOUDFLARE_API_TOKEN ? 'env' : '',
      siteMap: s.cloudflare?.siteMap || {},
    };
  }

  async function token() {
    const cfg = await config();
    if (cfg.tokenSource === 'oauth') return cloudflareAccessToken({ store, env, fetchImpl, now });
    if (!cfg.pasted) throw new EngineError('Cloudflare isn’t connected yet.', { status: 409, kind: 'needs-cloudflare', hint: 'Connect it in Settings → Integrations → Cloudflare Web Analytics.' });
    return cfg.pasted;
  }

  async function call(path, bearer, body) {
    let res;
    try {
      res = await fetchImpl(`${API}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${bearer}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      throw new EngineError(`Couldn’t reach Cloudflare: ${err.message}`, { status: 502, kind: 'cloudflare' });
    }
    const data = await res.json().catch(() => ({}));
    const said = (data.errors || []).map((e) => e.message).filter(Boolean).join(' ');
    if (res.ok && !said) return data;
    // A question the sign-in may not ask comes back as 200 with an error of its own.
    if (res.status === 401 || res.status === 403 || (data.errors || []).some((e) => e.extensions?.code === 'authz')) {
      throw new EngineError(`Cloudflare didn’t allow that${said ? `: ${said}` : '.'}`, { status: 502, kind: 'cloudflare-auth', hint: HINT });
    }
    throw new EngineError(`Cloudflare: ${said || `returned ${res.status}.`}`, { status: res.status === 429 ? 429 : 502, kind: 'cloudflare' });
  }

  async function pages(path, bearer) {
    const out = [];
    for (let page = 1; page <= 10; page++) {
      const data = await call(`${path}${path.includes('?') ? '&' : '?'}page=${page}`, bearer);
      out.push(...(data.result || []));
      if (page >= (data.result_info?.total_pages || 1)) break;
    }
    return out;
  }

  // Every website the token may read, as { id: site tag, name: address, account }.
  async function sitesWith(bearer) {
    const accounts = (await pages('/accounts?per_page=50', bearer)).slice(0, MOST_ACCOUNTS);
    if (!accounts.length) throw new EngineError('Cloudflare showed no account to read.', { status: 502, kind: 'cloudflare-auth', hint: HINT });
    const lists = await Promise.allSettled(accounts.map(async (a) => (await pages(`/accounts/${encodeURIComponent(a.id)}/rum/site_info/list?per_page=50`, bearer)).map((s) => ({
      id: s.site_tag, name: s.host || s.ruleset?.zone_name || s.rules?.[0]?.host || s.site_tag, account: a.id,
    }))));
    // One account that says no mustn't hide the others.
    if (lists.every((l) => l.status === 'rejected')) throw lists[0].reason;
    return lists.flatMap((l) => l.value || []).filter((s) => TAG.test(s.id));
  }

  const noted = (work) => work.then((v) => { lastError = ''; return v; }, (err) => { if (err.kind !== 'needs-cloudflare') lastError = err.message; throw err; });

  // A sign-in's token changes every few hours, and the websites don't change with it.
  async function sites({ fresh = false } = {}) {
    const { tokenSource } = await config();
    return noted((async () => { const bearer = await token(); return cache.wrap(`sites:${tokenSource === 'oauth' ? 'signed-in' : bearer.slice(-6)}`, 10 * 60_000, fresh, () => sitesWith(bearer)); })());
  }

  async function status() {
    const cfg = await config();
    return { tokenSource: cfg.tokenSource, keySource: cfg.tokenSource, siteMap: cfg.siteMap, lastError };
  }

  // Checked by listing the websites, before it's kept. '' disconnects.
  async function save({ token: given } = {}) {
    const value = String(given ?? '').trim();
    const found = value ? await sitesWith(value) : [];
    await store.update((s) => {
      s.sources = { ...(s.sources || {}) };
      delete s.sources.cloudflareOAuth;
      delete s.sources.cloudflareAnalyticsToken;
      if (value) s.sources.cloudflareAnalyticsToken = value;
    });
    reset();
    return { ok: true, sites: found.length };
  }

  const matches = async (list, opts) => { const [available, cfg] = await Promise.all([sites(opts), config()]); return matchSites(list, available, cfg.siteMap); };

  // null: back to matching by address. '': not in Cloudflare.
  async function setMatch(siteId, tag) {
    if (!/^[\w-]{1,80}$/.test(String(siteId || ''))) throw new EngineError('Unknown site.', { kind: 'validation' });
    if (tag && !TAG.test(tag)) throw new EngineError('That isn’t a Cloudflare site tag.', { kind: 'validation' });
    await store.update((s) => {
      const siteMap = { ...(s.cloudflare?.siteMap || {}) };
      if (tag === null || tag === undefined) delete siteMap[siteId];
      else siteMap[siteId] = tag;
      s.cloudflare = { ...(s.cloudflare || {}), siteMap };
    });
    return { ok: true };
  }

  // Rows for one website over [from, to], by day and, with `dim`, by one more thing.
  async function read(tag, from, to, dim = '') {
    const site = (await sites()).find((s) => s.id === tag);
    if (!site) throw new EngineError('Cloudflare doesn’t list that website any more.', { status: 409, kind: 'cloudflare-unmatched', hint: 'Pick it again in Settings → Integrations → Cloudflare Web Analytics.' });
    const query = `query Visits($account: string, $filter: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject) {
      viewer { accounts(filter: { accountTag: $account }) {
        rows: rumPageloadEventsAdaptiveGroups(limit: ${MOST_ROWS}, orderBy: [sum_visits_DESC], filter: $filter) { count sum { visits } dimensions { date ${dim ? DIMS[dim] : ''} } }
      } }
    }`;
    const bearer = await token();
    const out = [];
    const oldest = isoDay(now() - KEEPS_DAYS * DAY);
    for (let start = from > oldest ? from : oldest; start <= to; start = plusDays(start, ASK_DAYS)) {
      const end = plusDays(start, ASK_DAYS - 1);
      const filter = { AND: [{ date_geq: start, date_leq: end < to ? end : to }, { siteTag: tag }, { bot: 0 }] };
      out.push(...((await noted(call('/graphql', bearer, { query, variables: { account: site.account, filter } }))).data?.viewer?.accounts?.[0]?.rows || []));
    }
    return out;
  }

  const days = async (tag, from, to) => (await read(tag, from, to)).map((r) => ({ date: r.dimensions.date, sessions: r.sum?.visits || 0, users: null, views: r.count || 0 }));

  async function by(tag, dim, from, to) {
    const sums = new Map(); // two of Cloudflare's names can be one of ours
    for (const r of await read(tag, from, to, dim)) {
      const row = { date: r.dimensions.date, key: named(dim, r.dimensions[DIMS[dim]]) };
      const id = `${row.date} ${row.key}`;
      sums.set(id, { ...row, value: (sums.get(id)?.value || 0) + (r.sum?.visits || 0) });
    }
    return [...sums.values()].filter((r) => r.value > 0);
  }

  // Visits per day for one Kauzl site, for the alerts.
  async function analyticsForSite(site, rangeKey = '28d', opts = {}) {
    const tag = (await matches([site], opts))[site.id]?.siteId;
    if (!tag) throw new EngineError('This site isn’t matched to one in Cloudflare Web Analytics.', { status: 409, kind: 'cloudflare-unmatched', hint: 'Pick it in Settings → Integrations → Cloudflare Web Analytics.' });
    const range = historyRange(rangeKey, now());
    const at = new Map((await days(tag, range.start, range.end)).map((d) => [d.date, d]));
    return { range, siteId: tag, series: { visits: range.dates.map((d) => at.get(d)?.sessions || 0), pageviews: range.dates.map((d) => at.get(d)?.views || 0) } };
  }

  function reset() {
    cache.clear();
    lastError = '';
  }

  return { status, save, reset, sites, matches, setMatch, days, by, analyticsForSite };
}

export function cloudflareRoutes({ cloudflareAnalytics: cf, store }) {
  return [
    ['GET', /^\/api\/cloudflare\/status$/, async () => cf.status()],
    ['POST', /^\/api\/cloudflare\/settings$/, async ({ body }) => cf.save({ token: body.token })],
    ['GET', /^\/api\/cloudflare\/sites$/, async ({ query }) => {
      const sites = (await store.sites()).filter((s) => !s.demo);
      const [list, status] = await Promise.all([cf.sites({ fresh: query.has('fresh') }), cf.status()]);
      const matched = matchSites(sites, list, status.siteMap);
      return { ...status, sites: list.map(({ id, name }) => ({ id, name })), matches: sites.map((s) => ({ id: s.id, label: s.label, host: s.host || '', ...matched[s.id] })) };
    }],
    ['POST', /^\/api\/cloudflare\/match$/, async ({ body }) => cf.setMatch(body.siteId, body.site ?? null)],
  ];
}
