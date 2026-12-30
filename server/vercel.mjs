// Vercel: projects, deployments and Web Analytics for the sites hosted there.
//
// Sources (all with a Vercel access token: Connect Vercel or one pasted in Settings, else VERCEL_TOKEN in .env):
//  - REST: /v2/user, /v10/projects (production aliases = domains), /v6/deployments.
//  - Web Analytics: GET /v1/query/web-analytics/visits/aggregate (by day, requestPath
//    or referrerHostname) and …/visits/count, for production. By day it answers at
//    most 62 days at a time. Hobby plans can only query the latest 31 days; a
//    request past that is clamped and retried once.
//  - Charges: GET /v1/billing/charges, one JSON line per charge (FOCUS format),
//    with the project in Tags.
//
// Vercel's visitor_id is a hash with a daily salt, so "visitors" over a range is
// closer to a sum of daily visitors than to GA4's users. The GA4 comparison
// therefore lines up page views, which both count the same way.

import { EngineError } from './engines.mjs';
import { createCache } from './cache.mjs';
import { historyRange } from './github.mjs';
import { runReport } from './ga-limit.mjs';
import { hostFilter } from '../shared/sitelens/reports.js';
import { idList, linksOf, placed } from './host-links.mjs';
import { vercelAccessToken } from './connect.mjs';

const API = 'https://api.vercel.com';
const DAY = 86_400_000;
const ASK_DAYS = 62;
const REST = 'Others'; // what Vercel calls everything past the ones asked for
const PROJECT_ID = /^prj_[A-Za-z0-9]{6,64}$/;

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const plusDays = (day, n) => isoDay(Date.parse(`${day}T00:00:00Z`) + n * DAY);
const bareHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/^www\./, '');

export function createVercel({ store, env = process.env, cacheDb = null, fetchImpl = fetch, now = () => Date.now() }) {
  // Kept on disk and shown stale while Vercel is asked again, so deploy marks don't hold up a page.
  const cache = createCache({ db: cacheDb, name: 'vercel', staleFor: cacheDb ? DAY : 0, now });
  let lastError = '';
  let who = null;

  // `saved`: only what's stored is wanted, so a sign-in isn't refreshed for it.
  async function config({ saved = false } = {}) {
    const s = await store.get();
    const signedIn = Boolean(s.sources?.vercelOAuth) && !s.sources.vercelToken;
    const signedInToken = () => vercelAccessToken({ store, env, fetchImpl, now }).catch((err) => { lastError = err.message; throw err; });
    return {
      token: signedIn ? (saved ? '' : await signedInToken()) : s.sources?.vercelToken || env.VERCEL_TOKEN || '',
      tokenSource: signedIn || (s.sources?.vercelToken && s.vercel?.via === 'oauth') ? 'oauth' : s.sources?.vercelToken ? 'settings' : env.VERCEL_TOKEN ? 'env' : '',
      teamId: s.vercel?.teamId || env.VERCEL_TEAM_ID || '',
      // A token from "Connect Vercel" already belongs to one account or team.
      oauth: signedIn || (s.vercel?.via === 'oauth' && Boolean(s.sources?.vercelToken)),
      projectMap: s.vercel?.projectMap || {},
    };
  }

  async function call(path, { token, teamId, method = 'GET', body, query = {}, lines = false } = {}) {
    const url = new URL(path, API);
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    if (teamId) url.searchParams.set('teamId', teamId);
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      throw new EngineError(`Couldn’t reach Vercel: ${err.message}`, { status: 502, kind: 'vercel' });
    }
    if (res.ok && lines) return parseLines(await res.text());
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;
    const message = data.error?.message || data.message || `Vercel returned ${res.status}.`;
    if (res.status === 401 || res.status === 403) {
      throw new EngineError(`Vercel rejected the token: ${message}`, {
        status: 502,
        kind: 'vercel-auth',
        hint: 'Connect it again in Settings → Integrations → Vercel, or paste a new token from vercel.com/account/settings/tokens.',
      });
    }
    const err = new EngineError(message, { status: res.status === 429 ? 429 : 502, kind: 'vercel' });
    err.retentionDays = Number(/latest (\d+) days/.exec(message)?.[1]) || 0;
    throw err;
  }

  // Token + team for a request. No team saved → the token user's default team
  // (new Hobby accounts keep their projects there, not on the personal account).
  async function context() {
    const cfg = await config();
    if (!cfg.token) {
      throw new EngineError('No Vercel token yet.', {
        status: 409,
        kind: 'needs-vercel',
        hint: 'Create a token at vercel.com/account/settings/tokens, then add it in Settings → Vercel, or set VERCEL_TOKEN in .env and restart Kauzl.',
      });
    }
    if (!cfg.teamId && !cfg.oauth) {
      const user = await cache.wrap(`user:${cfg.token.slice(-6)}`, 60 * 60_000, false, () => verify(cfg.token));
      cfg.teamId = user.defaultTeamId || '';
    }
    return cfg;
  }

  async function verify(token) {
    const { user } = await call('/v2/user', { token });
    who = { login: user?.username || '', defaultTeamId: user?.defaultTeamId || '' };
    return who;
  }

  async function status() {
    const cfg = await config({ saved: true });
    return { tokenSource: cfg.tokenSource, login: who?.login || '', teamId: cfg.teamId || who?.defaultTeamId || '', lastError };
  }

  async function saveToken(token, teamId) {
    const value = String(token ?? '').trim();
    const team = String(teamId ?? '').trim();
    if (team && !/^team_[A-Za-z0-9]{6,64}$/.test(team)) throw new EngineError('A team ID looks like team_… (Vercel → team Settings → General).', { kind: 'validation' });
    if (value) await verify(value);
    await store.update((s) => {
      s.sources = { ...(s.sources || {}) };
      if (value) s.sources.vercelToken = value;
      else if (!team) delete s.sources.vercelToken;
      if (value || !team) delete s.sources.vercelOAuth;
      s.vercel = { ...(s.vercel || {}), teamId: team };
      if (!s.sources.vercelOAuth) delete s.vercel.via;
    });
    cache.clear();
    lastError = '';
    return { ok: true, ...(value ? who : {}) };
  }

  async function projects({ fresh = false } = {}) {
    const ctx = await context();
    return cache.wrap(`projects:${ctx.teamId}`, 10 * 60_000, fresh, async () => {
      const out = [];
      let until;
      for (let page = 0; page < 10; page++) {
        const data = await call('/v10/projects', { ...ctx, query: { limit: 100, until } });
        out.push(...(data.projects || []).map(publicProject));
        until = data.pagination?.next;
        if (!until) break;
      }
      lastError = '';
      return out;
    }).catch((err) => {
      lastError = err.message;
      throw err;
    });
  }

  // siteId → { projectId, projectIds, manual }. Saved picks win (none = "not on Vercel"), else the first
  // project whose production domains include the site's host. projectId is the one that serves the site.
  async function matches(sites, { fresh = false } = {}) {
    const [list, cfg] = await Promise.all([projects({ fresh }), config({ saved: true })]);
    return matchSites(sites, list, cfg.projectMap);
  }

  // The GitHub repo the site's Vercel project deploys from, or '' (no token, no match, not linked).
  async function repoFor(site) {
    if (site.demo || !(await config({ saved: true })).tokenSource) return '';
    try {
      const id = (await matches([site]))[site.id]?.projectId;
      return (id && (await projects()).find((p) => p.id === id)?.repo) || '';
    } catch {
      return '';
    }
  }

  // One project ID or several; none means "not on Vercel", and null goes back to matching by domain.
  async function setMatch(siteId, projects) {
    const id = String(siteId || '');
    if (!/^[\w-]{1,80}$/.test(id)) throw new EngineError('Unknown site.', { kind: 'validation' });
    const ids = idList(projects);
    if (ids.some((x) => !PROJECT_ID.test(x))) throw new EngineError('That isn’t a Vercel project ID.', { kind: 'validation' });
    await store.update((s) => {
      const map = { ...(s.vercel?.projectMap || {}) };
      if (projects === null || projects === undefined) delete map[id];
      else map[id] = ids;
      s.vercel = { ...(s.vercel || {}), projectMap: map };
    });
    return { ok: true };
  }

  async function deployments(projectId, { limit = 20, target = '', since = 0, until = 0, fresh = false } = {}) {
    if (!PROJECT_ID.test(projectId)) throw new EngineError('That isn’t a Vercel project ID.', { kind: 'validation' });
    const ctx = await context();
    const key = `deploys:${projectId}:${limit}:${target}:${since}:${until}`;
    return cache.wrap(key, 5 * 60_000, fresh, async () => {
      const data = await call('/v6/deployments', {
        ...ctx,
        query: { projectId, limit: Math.min(100, Math.max(1, limit)), target, since: since || undefined, until: until || undefined },
      });
      return (data.deployments || []).map(publicDeployment);
    });
  }

  // What Vercel charged for one project in a period: { amount, currency, days: Map(date → amount),
  // parts: [{ name, amount }], tagged }. `tagged` is false when charges don't name their project.
  async function charges(projectId, rangeKey = '28d', { fresh = false } = {}) {
    if (!PROJECT_ID.test(projectId)) throw new EngineError('That isn’t a Vercel project ID.', { kind: 'validation' });
    const ctx = await context();
    const range = historyRange(rangeKey, now());
    const all = await cache.wrap(`charges:${ctx.teamId}:${range.key}:${range.end}`, 60 * 60_000, fresh, async () =>
      (await call('/v1/billing/charges', { ...ctx, lines: true, query: { from: `${range.start}T00:00:00.000Z`, to: new Date(now()).toISOString() } })
        // How Vercel says a team has no charges on record.
        .catch((err) => { if (/costs not found/i.test(err.message)) return []; throw err; }))
        .map((c) => ({ project: chargedProject(c.Tags), date: String(c.ChargePeriodStart || '').slice(0, 10), service: String(c.ServiceName || 'Other'), amount: Number(c.BilledCost) || 0, currency: c.BillingCurrency || 'USD' })));
    const own = all.filter((c) => c.project === projectId);
    const sumBy = (key) => own.reduce((m, c) => m.set(c[key], (m.get(c[key]) || 0) + c.amount), new Map());
    return {
      amount: own.reduce((a, c) => a + c.amount, 0),
      currency: own[0]?.currency || all[0]?.currency || 'USD',
      days: sumBy('date'),
      parts: [...sumBy('service')].map(([name, amount]) => ({ name, amount })).filter((p) => p.amount > 0).sort((a, b) => b.amount - a.amount),
      tagged: !all.length || all.some((c) => c.project),
      any: all.length > 0,
    };
  }

  const visits = (ctx, what, projectId, from, to, query = {}) => call(`/v1/query/web-analytics/visits/${what}`, {
    ...ctx, query: { projectId, since: `${from}T00:00:00.000Z`, until: `${to}T23:59:59.999Z`, ...query } });

  // By day, in as many questions as the range needs.
  async function visitsByDay(ctx, projectId, from, to) {
    const asks = [];
    for (let start = from; start <= to; start = plusDays(start, ASK_DAYS)) {
      const end = plusDays(start, ASK_DAYS - 1);
      asks.push(visits(ctx, 'aggregate', projectId, start, end < to ? end : to, { by: 'day', limit: 100 }));
    }
    return { data: (await Promise.all(asks)).flatMap((r) => r.data || []) };
  }

  // Web Analytics for one project over a history range (7d/28d/90d/1y, UTC days).
  async function analytics(projectId, rangeKey = '28d', { fresh = false } = {}) {
    if (!PROJECT_ID.test(projectId)) throw new EngineError('That isn’t a Vercel project ID.', { kind: 'validation' });
    const ctx = await context();
    const range = historyRange(rangeKey, now());
    return cache.wrap(`wa:${projectId}:${range.key}:${range.end}`, 10 * 60_000, fresh, async () => {
      let start = range.start;
      let retentionDays = 0;
      const run = (from) => {
        const top = (by) => visits(ctx, 'aggregate', projectId, from, range.end, { by, limit: 10 })
          .then((r) => (r.data || []).filter((x) => x[by] !== REST && x.pageviews > 0).sort((x, y) => y.pageviews - x.pageviews));
        return Promise.all([visitsByDay(ctx, projectId, from, range.end), visits(ctx, 'count', projectId, from, range.end), top('requestPath'), top('referrerHostname')]);
      };
      let results;
      try {
        results = await run(start);
      } catch (err) {
        if (!err.retentionDays) throw err;
        // Plan limit ("latest 31 days"): ask again for what the plan allows.
        retentionDays = err.retentionDays;
        start = isoDay(Math.max(Date.parse(`${range.start}T00:00:00Z`), now() - (retentionDays - 1) * DAY));
        results = await run(start);
      }
      const [days, all, paths, referrers] = results;
      const pageviews = daily(days, 'pageviews', range.dates, start);
      return {
        range,
        dataStart: start,
        retentionDays,
        series: { pageviews, visitors: daily(days, 'visitors', range.dates, start) },
        totals: {
          pageviews: pageviews.reduce((a, v) => a + (v || 0), 0),
          visitors: Number(all.data?.visitors) || 0,
        },
        pages: paths.map((r) => ({ path: r.requestPath || '/', views: r.pageviews })),
        referrers: referrers.map((r) => ({ host: r.referrerHostname || '', views: r.pageviews })),
      };
    });
  }

  // GA4 page views for the same UTC days, filtered to the site's host. GA4 days
  // follow the property's time zone, so single days can shift by a few hours.
  async function compare({ site, projectId, rangeKey, gaToken }) {
    const wa = await analytics(projectId, rangeKey);
    const report = await runReport({
      token: gaToken,
      propertyId: site.propertyId,
      body: {
        dateRanges: [{ startDate: wa.dataStart, endDate: wa.range.end }],
        dimensions: [{ name: 'date' }],
        metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }],
        dimensionFilter: hostFilter(site.host, { includeSubdomains: site.includeSubdomains }),
        limit: 400,
      },
    });
    const byDay = new Map(report.rows.map((r) => [`${r.date.slice(0, 4)}-${r.date.slice(4, 6)}-${r.date.slice(6, 8)}`, Number(r.screenPageViews) || 0]));
    const ga = wa.range.dates.map((d) => (d < wa.dataStart ? null : byDay.get(d) || 0));
    const gaViews = ga.reduce((a, v) => a + (v || 0), 0);
    return {
      range: wa.range,
      dataStart: wa.dataStart,
      vercel: wa.series.pageviews,
      ga,
      totals: { vercel: wa.totals.pageviews, ga: gaViews },
      // Share of Vercel's page views GA4 also saw; < 1 is mostly ad/tracker blocking.
      capture: wa.totals.pageviews ? gaViews / wa.totals.pageviews : null,
    };
  }

  // Production deployments as chart annotations, scoped to the matched site.
  // Registered by the integrator with annotations.registerSource('vercel', …).
  async function annotations({ from = '', to = '', scopes = null } = {}) {
    if (!(await config({ saved: true })).tokenSource) return [];
    const sites = await store.sites();
    const matched = await matches(sites);
    const nameOf = new Map((await projects()).map((p) => [p.id, p.name]));
    const wanted = scopes?.length ? new Set(scopes) : null;
    const since = from ? Date.parse(`${from}T00:00:00Z`) : now() - 365 * DAY;
    const until = to ? Date.parse(`${to}T23:59:59Z`) : now();
    const lists = await Promise.all(Object.entries(matched)
      .filter(([siteId]) => !wanted || wanted.has(`site:${siteId}`))
      // A site with several projects says which one each deploy was.
      .flatMap(([siteId, m]) => m.projectIds.map((id) => [siteId, id, m.projectIds.length > 1 ? ` ${nameOf.get(id)}` : '']))
      .map(async ([siteId, projectId, name]) => (await deployments(projectId, { limit: 100, target: 'production', since, until }))
        .filter((d) => d.state === 'READY')
        .map((d) => ({
          id: `vercel-${d.id}`,
          date: isoDay(d.created),
          at: d.created,
          label: d.commit ? `Deploy${name}: ${d.commit}` : `Deploy${name} ${d.id.slice(-6)}`,
          kind: 'deploy',
          source: 'vercel',
          url: d.inspectUrl || `https://${d.url}`,
          scope: `site:${siteId}`,
        }))));
    return lists.flat();
  }

  const reset = () => {
    cache.clear();
    lastError = '';
    who = null;
  };

  return { status, verify, saveToken, reset, projects, matches, repoFor, setMatch, deployments, charges, analytics, compare, annotations };
}

// Project fields Studio shows. The API also returns env vars — never pass those on.
export function publicProject(p) {
  const aliases = p.targets?.production?.alias || p.alias?.map((a) => a.domain) || [];
  const latest = p.targets?.production || p.latestDeployments?.find((d) => d.target === 'production') || null;
  return {
    id: p.id,
    name: p.name,
    framework: p.framework || '',
    domains: aliases.filter((d) => !d.endsWith('.vercel.app')),
    vercelDomains: aliases.filter((d) => d.endsWith('.vercel.app')).slice(0, 1),
    webAnalytics: { enabled: Boolean(p.webAnalytics?.enabledAt), hasData: Boolean(p.webAnalytics?.hasData) },
    speedInsights: { enabled: Boolean(p.speedInsights?.enabledAt), hasData: Boolean(p.speedInsights?.hasData) },
    repo: p.link?.repo ? `${p.link.org || p.link.repoOwner || ''}/${p.link.repo}`.replace(/^\//, '') : '',
    lastProduction: latest ? { created: latest.createdAt || latest.created || 0, state: latest.readyState || '' } : null,
  };
}

export function publicDeployment(d) {
  const meta = d.meta || {};
  return {
    id: d.uid || d.id,
    url: d.url || '',
    inspectUrl: d.inspectorUrl || '',
    created: d.created || d.createdAt || 0,
    state: d.readyState || d.state || '',
    target: d.target || 'preview',
    source: d.source || '',
    commit: String(meta.githubCommitMessage || meta.gitlabCommitMessage || meta.bitbucketCommitMessage || '').split('\n')[0].slice(0, 120),
    ref: meta.githubCommitRef || meta.gitlabCommitRef || meta.bitbucketCommitRef || '',
    sha: String(meta.githubCommitSha || meta.gitlabCommitSha || meta.bitbucketCommitSha || '').slice(0, 7),
  };
}

export const vercelHosts = (p) => [...p.domains, ...p.vercelDomains];

export function matchSites(sites, projects, projectMap = {}) {
  const out = {};
  for (const site of sites) {
    if (site.demo) continue;
    const host = bareHost(site.host);
    const { ids, manual } = linksOf(site, projects, projectMap, {
      idOf: (p) => p.id, serves: (p) => Boolean(host) && vercelHosts(p).some((d) => bareHost(d) === host),
    });
    out[site.id] = { projectId: ids[0] || '', projectIds: ids, manual };
  }
  return out;
}

// Daily buckets → values aligned to `dates`; days before the queryable window are null.
export function daily(response, column, dates, start) {
  const byDay = new Map((response.data || []).map((r) => [String(r.timestamp).slice(0, 10), Number(r[column]) || 0]));
  return dates.map((d) => (d < start ? null : byDay.get(d) || 0));
}

export function vercelRoutes({ vercel, store, siteOr404, auth }) {
  const fresh = (query) => query.has('fresh');
  return [
    ['GET', /^\/api\/vercel\/status$/, async () => vercel.status()],
    ['POST', /^\/api\/vercel\/token$/, async ({ body }) => vercel.saveToken(body.token, body.teamId)],
    ['GET', /^\/api\/vercel\/projects$/, async ({ query }) => {
      const sites = (await store.sites()).filter((s) => !s.demo);
      const [projects, matched] = await Promise.all([vercel.projects({ fresh: fresh(query) }), vercel.matches(sites)]);
      return {
        ...(await vercel.status()),
        projects,
        yours: placed(projects, sites, Object.fromEntries(sites.map((s) => [s.id, matched[s.id].projectIds])), vercelHosts),
        sites: sites.map((s) => ({ id: s.id, label: s.label, host: s.host, propertyId: s.propertyId || '', ...matched[s.id] })),
      };
    }],
    ['POST', /^\/api\/vercel\/match$/, async ({ body }) => vercel.setMatch(body.siteId, body.projectIds ?? body.projectId)],
    ['GET', /^\/api\/vercel\/projects\/(prj_[A-Za-z0-9]+)\/deployments$/, async ({ match, query }) =>
      ({ deployments: await vercel.deployments(match[1], { limit: Number(query.get('limit')) || 20, target: query.get('target') || '', fresh: fresh(query) }) })],
    ['GET', /^\/api\/vercel\/projects\/(prj_[A-Za-z0-9]+)\/analytics$/, async ({ match, query }) =>
      vercel.analytics(match[1], query.get('range') || '28d', { fresh: fresh(query) })],
    ['GET', /^\/api\/vercel\/sites\/([\w-]+)\/compare$/, async ({ match, query }) => {
      const site = await siteOr404(match[1]);
      if (!site.propertyId) throw new EngineError('Link a GA4 property to this site to compare it with Vercel.', { kind: 'needs-property' });
      const projectId = query.get('project') || (await vercel.matches([site]))[site.id]?.projectId;
      if (!projectId) throw new EngineError('This site isn’t matched to a Vercel project.', { kind: 'validation' });
      return vercel.compare({ site, projectId, rangeKey: query.get('range') || '28d', gaToken: await auth.token() });
    }],
  ];
}

function parseLines(text) {
  return String(text).split('\n').filter((l) => l.trim()).flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
}

// Tags is documented as an object; it's also read as JSON text or a list of { key, value }.
export function chargedProject(tags) {
  let t = tags;
  if (typeof t === 'string') {
    try {
      t = JSON.parse(t);
    } catch {
      return '';
    }
  }
  if (Array.isArray(t)) t = Object.fromEntries(t.map((x) => [x?.key ?? x?.Key, x?.value ?? x?.Value]));
  return String(t?.ProjectId || t?.projectId || '');
}
