import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { createVercel, chargedProject, matchSites, publicProject, publicDeployment, daily, vercelRoutes } from '../server/vercel.mjs';

const NOW = Date.parse('2026-10-30T12:00:00Z');
const TEAM = 'team_abcdefghij';

const PROJECTS = [
  {
    id: 'prj_tradify01', name: 'tradify', framework: 'vite', env: [{ key: 'SECRET', value: 'x' }],
    targets: { production: { alias: ['www.tradifycapital.in', 'tradify.vercel.app'], createdAt: NOW - 3600_000, readyState: 'READY' } },
    webAnalytics: { id: 'w', enabledAt: 1, hasData: true }, link: { type: 'github', org: 'me', repo: 'tradify' },
  },
  { id: 'prj_kazekit01', name: 'kazekit', targets: { production: { alias: ['kazekit.com'] } }, webAnalytics: { id: 'w' } },
];

// Fake Vercel API: records requests, answers from small fixtures, and enforces a
// Hobby-style 31-day window and the 62-day limit on questions by day, as the real one does.
function fakeVercel({ retention = 31 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: u.pathname, query: Object.fromEntries(u.searchParams), body, auth: init.headers?.Authorization });
    const json = (status, data) => ({ ok: status < 400, status, json: async () => data });
    if (init.headers?.Authorization !== 'Bearer good') return json(403, { error: { message: 'Not authorized' } });
    if (u.pathname === '/v2/user') return json(200, { user: { username: 'me', defaultTeamId: TEAM } });
    if (u.pathname === '/v10/projects') return json(200, { projects: PROJECTS, pagination: { next: null } });
    if (u.pathname === '/v6/deployments') {
      return json(200, {
        deployments: [
          { uid: 'dpl_one', url: 'a.vercel.app', created: Date.parse('2026-10-20T09:00:00Z'), readyState: 'READY', target: 'production', meta: { githubCommitMessage: 'Ship it\n\nbody', githubCommitSha: 'abcdef1234' }, inspectorUrl: 'https://vercel.com/x/1' },
          { uid: 'dpl_two', url: 'b.vercel.app', created: Date.parse('2026-10-21T09:00:00Z'), readyState: 'ERROR', target: 'production', meta: {} },
        ],
      });
    }
    if (u.pathname.startsWith('/v1/query/web-analytics/visits/')) {
      const q = Object.fromEntries(u.searchParams);
      const from = Date.parse(q.since);
      if (q.by === 'day' && Date.parse(q.until) - from > 62 * 86_400_000) return json(400, { error: { message: 'Can only query up to 62 days of data. Use a larger granularity or a smaller date range.' } });
      if (from < NOW - retention * 86_400_000) {
        return json(400, { error: { message: `Invalid request: the hobby plan only grants access to the latest ${retention} days of data.` } });
      }
      if (u.pathname.endsWith('/count')) return json(200, { data: { pageviews: 7, visitors: 4 } });
      if (q.by === 'requestPath') return json(200, { data: [{ requestPath: 'Others', pageviews: 9, visitors: 9 }, { requestPath: '/about', pageviews: 0, visitors: 0 }, { requestPath: '/', pageviews: 7, visitors: 4 }] });
      if (q.by === 'referrerHostname') return json(200, { data: [{ referrerHostname: 'news.ycombinator.com', pageviews: 2, visitors: 1 }, { referrerHostname: '', pageviews: 5, visitors: 3 }] });
      return json(200, { data: [
        { timestamp: '2026-08-20T00:00:00.000Z', pageviews: 6, visitors: 5 },
        { timestamp: '2026-10-28T00:00:00.000Z', pageviews: 3, visitors: 2 },
        { timestamp: '2026-10-30T00:00:00.000Z', pageviews: 4, visitors: 0 },
      ].filter((r) => r.timestamp >= q.since && r.timestamp <= q.until) });
    }
    return json(404, { error: { message: 'nope' } });
  };
  return { calls, fetchImpl };
}

async function setup(opts = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'vercel-'));
  const store = createStore(dir);
  await store.update((s) => {
    s.showDemo = false;
    s.sites = [{ id: 'tradify', label: 'Tradify', host: 'tradifycapital.in' }, { id: 'desk', label: 'Cooldesk', host: 'cool-desk.com' }];
  });
  const fake = fakeVercel(opts);
  const vercel = createVercel({ store, env: { VERCEL_TOKEN: 'good' }, fetchImpl: fake.fetchImpl, now: () => NOW });
  return { dir, store, vercel, ...fake };
}

test('publicProject keeps domains and drops env vars', () => {
  const p = publicProject(PROJECTS[0]);
  assert.deepEqual(p.domains, ['www.tradifycapital.in']);
  assert.deepEqual(p.vercelDomains, ['tradify.vercel.app']);
  assert.equal(p.repo, 'me/tradify');
  assert.deepEqual(p.webAnalytics, { enabled: true, hasData: true });
  assert.equal(publicProject(PROJECTS[1]).webAnalytics.enabled, false);
  assert.equal(JSON.stringify(p).includes('SECRET'), false);
});

test('publicDeployment takes the first commit line and a short sha', () => {
  const d = publicDeployment({ uid: 'dpl_1', readyState: 'READY', meta: { githubCommitMessage: 'Fix\n\nmore', githubCommitSha: '1234567890' } });
  assert.equal(d.commit, 'Fix');
  assert.equal(d.sha, '1234567');
  assert.equal(d.target, 'preview');
});

test('matchSites matches by domain ignoring www, and manual overrides win', () => {
  const projects = PROJECTS.map(publicProject);
  const sites = [{ id: 'a', host: 'tradifycapital.in' }, { id: 'b', host: 'www.kazekit.com' }, { id: 'c', host: 'kazekit.com' }, { id: 'demo', demo: true, host: 'kazekit.com' }];
  assert.deepEqual(matchSites(sites, projects, { c: '' }), {
    a: { projectId: 'prj_tradify01', projectIds: ['prj_tradify01'], manual: false },
    b: { projectId: 'prj_kazekit01', projectIds: ['prj_kazekit01'], manual: false },
    c: { projectId: '', projectIds: [], manual: true },
  });
  // Several from one account: the one that serves the address leads, and a deleted one is dropped.
  assert.deepEqual(matchSites(sites, projects, { c: ['prj_tradify01', 'prj_gone', 'prj_kazekit01'] }).c,
    { projectId: 'prj_kazekit01', projectIds: ['prj_kazekit01', 'prj_tradify01'], manual: true });
});

test('the account’s projects say which sites they’re in, and one in none can be added', async () => {
  const { dir, store, vercel } = await setup();
  try {
    const [, , handler] = vercelRoutes({ vercel, store }).find(([, re]) => re.test('/api/vercel/projects'));
    const { yours } = await handler({ query: new URLSearchParams() });
    assert.deepEqual(yours.map((p) => [p.name, p.host, p.sites.map((s) => s.id)]), [['tradify', 'www.tradifycapital.in', ['tradify']], ['kazekit', 'kazekit.com', []]]);
    // Its own address still counts when that site was told to use another project.
    await vercel.setMatch('tradify', 'prj_kazekit01');
    assert.deepEqual((await handler({ query: new URLSearchParams() })).yours.map((p) => p.sites.map((s) => s.id)), [['tradify'], ['tradify']]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('daily aligns buckets to dates and blanks days before the window', () => {
  const res = { data: [{ timestamp: '2026-10-02T00:00:00.000Z', n: 5 }] };
  assert.deepEqual(daily(res, 'n', ['2026-10-01', '2026-10-02', '2026-10-03'], '2026-10-02'), [null, 5, 0]);
});

test('analytics clamps to the plan window and uses the default team', async () => {
  const { dir, vercel, calls } = await setup();
  try {
    const wa = await vercel.analytics('prj_tradify01', '90d');
    assert.equal(wa.retentionDays, 31);
    assert.equal(wa.dataStart, '2026-09-30');
    assert.equal(wa.series.pageviews.length, 90);
    assert.equal(wa.series.pageviews[0], null);
    assert.deepEqual(wa.series.pageviews.slice(-3), [3, 0, 4]);
    assert.deepEqual(wa.totals, { pageviews: 7, visitors: 4 });
    assert.deepEqual(wa.pages, [{ path: '/', views: 7 }]);
    assert.deepEqual(wa.referrers.map((r) => r.host), ['', 'news.ycombinator.com']);
    const q = calls.filter((c) => c.path.startsWith('/v1/query/web-analytics/'));
    assert.deepEqual([q.at(-1).query.teamId, q.at(-1).query.projectId], [TEAM, 'prj_tradify01']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('analytics asks for a long range in pieces Vercel answers', async () => {
  const { dir, vercel, calls } = await setup({ retention: 400 });
  try {
    const wa = await vercel.analytics('prj_tradify01', '1y');
    assert.equal(wa.retentionDays, 0);
    assert.equal(wa.series.pageviews.length, wa.range.dates.length);
    assert.equal(wa.totals.pageviews, 13); // every day once, whichever piece it was in
    assert.equal(wa.series.pageviews[wa.range.dates.indexOf('2026-08-20')], 6);
    const byDay = calls.filter((c) => c.query.by === 'day').map((c) => [c.query.since.slice(0, 10), c.query.until.slice(0, 10)]);
    assert.deepEqual([byDay.length, byDay[0][0], byDay.at(-1)[1]], [6, wa.range.start, wa.range.end]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('annotations: ready production deploys of matched sites, scoped per site', async () => {
  const { dir, vercel } = await setup();
  try {
    const items = await vercel.annotations({ from: '2026-10-01', to: '2026-10-30' });
    assert.deepEqual(items, [{
      id: 'vercel-dpl_one', date: '2026-10-20', at: 1792486800000, label: 'Deploy: Ship it', kind: 'deploy', source: 'vercel', url: 'https://vercel.com/x/1', scope: 'site:tradify',
    }]);
    assert.deepEqual(await vercel.annotations({ scopes: ['site:desk'] }), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('no token: annotations are empty and requests explain how to connect', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vercel-'));
  try {
    const vercel = createVercel({ store: createStore(dir), env: {}, fetchImpl: () => assert.fail('no network without a token') });
    assert.deepEqual(await vercel.annotations({}), []);
    await assert.rejects(vercel.projects(), (err) => err.kind === 'needs-vercel' && err.status === 409);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('saveToken verifies before storing; a bad token is a clear error', async () => {
  const { dir, store, vercel } = await setup();
  try {
    await assert.rejects(vercel.saveToken('bad'), (err) => err.kind === 'vercel-auth');
    assert.equal((await store.get()).sources?.vercelToken, undefined);
    assert.equal((await vercel.saveToken('good', TEAM)).login, 'me');
    assert.equal((await store.get()).sources.vercelToken, 'good');
    assert.equal((await vercel.status()).tokenSource, 'settings');
    await assert.rejects(vercel.saveToken('', 'nope'), (err) => err.kind === 'validation');
    await vercel.setMatch('desk', 'prj_kazekit01');
    assert.equal((await vercel.matches(await store.sites())).desk.projectId, 'prj_kazekit01');
    // Two projects in the same account: both are linked, and each deploy says which one it was.
    await vercel.setMatch('desk', ['prj_kazekit01', 'prj_tradify01', 'prj_kazekit01']);
    assert.deepEqual((await vercel.matches(await store.sites())).desk.projectIds, ['prj_kazekit01', 'prj_tradify01']);
    assert.deepEqual((await vercel.annotations({ scopes: ['site:desk'], from: '2026-10-01' })).map((d) => d.label), ['Deploy kazekit: Ship it', 'Deploy tradify: Ship it']);
    assert.deepEqual((await vercel.annotations({ scopes: ['site:tradify'], from: '2026-10-01' })).map((d) => d.label), ['Deploy: Ship it']);
    await assert.rejects(vercel.setMatch('desk', ['prj_kazekit01', 'nope']), (err) => err.kind === 'validation');
    await vercel.setMatch('desk', []);
    assert.deepEqual((await vercel.matches(await store.sites())).desk.projectIds, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('charges: one project’s share of the team’s bill, by day and by service', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vercel-'));
  const line = (project, day, service, cost) => JSON.stringify({ BilledCost: cost, BillingCurrency: 'USD', ServiceName: service, ChargePeriodStart: `${day}T07:00:00.000Z`, Tags: { ProjectId: project } });
  const answers = [[line('prj_mine01', '2026-10-20', 'Builds', '0.5'), line('prj_mine01', '2026-10-20', 'Data', '1'), line('prj_mine01', '2026-10-21', 'Data', '2'), line('prj_other1', '2026-10-21', 'Data', '9'), 'not json', ''].join('\n'), ''];
  try {
    const store = createStore(dir);
    await store.update((s) => { s.sources = { vercelToken: 'good' }; s.vercel = { via: 'oauth' }; });
    const make = (text) => createVercel({ store, env: {}, now: () => Date.parse('2026-10-22T12:00:00Z'), fetchImpl: async () => ({ ok: true, status: 200, text: async () => text }) });
    const c = await make(answers[0]).charges('prj_mine01', '7d');
    assert.deepEqual([c.amount, [...c.days], c.parts, c.tagged, c.any], [3.5, [['2026-10-20', 1.5], ['2026-10-21', 2]], [{ name: 'Data', amount: 3 }, { name: 'Builds', amount: 0.5 }], true, true]);
    assert.equal((await make(answers[1]).charges('prj_mine01', '7d')).any, false);
    // A team with no charges on record gets a 404 in place of an empty list.
    const none = createVercel({ store, env: {}, now: () => Date.parse('2026-10-22T12:00:00Z'), fetchImpl: async () => new Response(JSON.stringify({ error: { message: 'Costs not found' } }), { status: 404 }) });
    assert.equal((await none.charges('prj_mine01', '7d')).any, false);
    assert.deepEqual([chargedProject('{"ProjectId":"p"}'), chargedProject([{ key: 'ProjectId', value: 'p' }]), chargedProject('[object Object]'), chargedProject(null)], ['p', 'p', '', '']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
