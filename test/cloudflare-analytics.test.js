import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { cloudflareRoutes, createCloudflareAnalytics, matchSites } from '../server/cloudflare-analytics.mjs';
import { createAlerts, lastDays } from '../server/alerts.mjs';

const NOW = Date.parse('2026-10-30T12:00:00Z');
const TABS = 'a'.repeat(32);
const NOTES = 'b'.repeat(32);

// Two accounts, one of which says no to the list of sites. Rows come back by day and, when asked, by one more thing.
function fakeCloudflare() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ path: u.pathname, page: u.searchParams.get('page'), body });
    if (init.headers?.Authorization !== 'Bearer good') return Response.json({ success: false, errors: [{ message: 'Invalid API Token' }] }, { status: 401 });
    if (u.pathname.endsWith('/accounts')) return Response.json({ result: [{ id: 'acc1' }, { id: 'acc2' }], result_info: { total_pages: 1 } });
    if (u.pathname.endsWith('/accounts/acc2/rum/site_info/list')) return Response.json({ errors: [{ message: 'No access' }] }, { status: 403 });
    if (u.pathname.endsWith('/accounts/acc1/rum/site_info/list')) {
      const page = Number(u.searchParams.get('page'));
      return Response.json({ result: page === 1 ? [{ site_tag: TABS, ruleset: { zone_name: 'tabs.example' } }] : [{ site_tag: NOTES, rules: [{ host: 'www.notes.example' }] }], result_info: { total_pages: 2 } });
    }
    const { query, variables } = body;
    const from = variables.filter.AND[0].date_geq;
    if (/refererHost/.test(query)) {
      return Response.json({ data: { viewer: { accounts: [{ rows: [
        { count: 20, sum: { visits: 20 }, dimensions: { date: '2026-10-30', refererHost: '' } },
        { count: 10, sum: { visits: 0 }, dimensions: { date: '2026-10-30', refererHost: 'tabs.example' } },
      ] }] } }, errors: null });
    }
    if (/countryName/.test(query)) return Response.json({ data: { viewer: { accounts: [{ rows: [{ count: 10, sum: { visits: 10 }, dimensions: { date: '2026-10-30', countryName: 'DE' } }] }] } } });
    if (/userAgentBrowser/.test(query)) {
      return Response.json({ data: { viewer: { accounts: [{ rows: ['Chrome', 'ChromeDerivative', 'ChromeMobile'].map((b) => ({ count: 10, sum: { visits: 10 }, dimensions: { date: '2026-10-30', userAgentBrowser: b } })) }] } } });
    }
    return Response.json({ data: { viewer: { accounts: [{ rows: [{ count: 30, sum: { visits: 20 }, dimensions: { date: from } }] }] } } });
  };
  return { calls, fetchImpl };
}

async function withCloudflare(fn, { token = 'good', cacheDb = null } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'cf-'));
  try {
    const store = createStore(dir);
    await store.update((s) => {
      s.showDemo = false;
      s.sites = [{ id: 'tabs', label: 'Tabs', host: 'www.tabs.example' }, { id: 'other', label: 'Other', host: 'other.example' }];
      if (token) s.sources = { cloudflareAnalyticsToken: token };
    });
    const fake = fakeCloudflare();
    await fn({ store, cf: createCloudflareAnalytics({ store, env: {}, cacheDb, fetchImpl: fake.fetchImpl, now: () => NOW }), ...fake });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const asked = (calls) => calls.filter((c) => c.path.endsWith('/graphql')).map((c) => c.body.variables.filter.AND[0]);

test('sites are matched by domain, and a hand-picked one wins, even "not there"', () => {
  const there = [{ id: TABS, name: 'tabs.example' }, { id: NOTES, name: 'www.notes.example' }];
  const sites = [{ id: 'a', host: 'www.tabs.example' }, { id: 'b', host: 'notes.example' }, { id: 'c', host: 'tabs.example' }, { id: 'demo', demo: true, host: 'tabs.example' }];
  assert.deepEqual(matchSites(sites, there, { b: '', c: NOTES }), { a: { siteId: TABS, manual: false }, b: { siteId: '', manual: true }, c: { siteId: NOTES, manual: true } });
});

test('a token is tried before it’s kept, and every page of every account that answers is listed', async () => withCloudflare(async ({ store, cf }) => {
  await assert.rejects(cf.sites(), (err) => err.kind === 'needs-cloudflare');
  assert.equal((await cf.status()).lastError, '', 'not being connected isn’t something that went wrong');
  await assert.rejects(cf.save({ token: 'bad' }), /Invalid API Token/);
  assert.equal((await store.get()).sources?.cloudflareAnalyticsToken, undefined);
  assert.deepEqual(await cf.save({ token: ' good ' }), { ok: true, sites: 2 });
  assert.equal((await cf.status()).tokenSource, 'settings');
  assert.deepEqual((await cf.sites()).map((s) => s.name), ['tabs.example', 'www.notes.example']);
  await cf.save({ token: '' });
  assert.equal((await cf.status()).tokenSource, '');
}, { token: '' }));

test('the old token kept for a D1 database stays when Cloudflare is disconnected', async () => withCloudflare(async ({ store, cf }) => {
  await store.update((s) => { s.sources.cloudflareToken = 'd1'; });
  await cf.save({ token: '' });
  assert.deepEqual((await store.get()).sources, { cloudflareToken: 'd1' });
}));

test('days are visits without people, asked for 90 at a time and no further back than Cloudflare keeps', async () => withCloudflare(async ({ cf, calls }) => {
  assert.deepEqual(await cf.days(TABS, '2026-10-29', '2026-10-30'), [{ date: '2026-10-29', sessions: 20, users: null, views: 30 }]);
  calls.length = 0;
  await cf.days(TABS, '2025-01-01', '2026-10-30');
  assert.deepEqual(asked(calls), [
    { date_geq: '2026-04-30', date_leq: '2026-07-28' }, { date_geq: '2026-07-29', date_leq: '2026-10-26' }, { date_geq: '2026-10-27', date_leq: '2026-10-30' },
  ]);
  assert.equal(calls.at(-1).body.variables.account, 'acc1');
  calls.length = 0;
  assert.deepEqual(await cf.days(TABS, '2025-01-01', '2025-02-01'), []);
  assert.equal(asked(calls).length, 0);
  await assert.rejects(cf.days('c'.repeat(32), '2026-10-29', '2026-10-30'), /any more/);
}));

test('lists read like Google Analytics’: direct visits, country names, one name for each browser', async () => withCloudflare(async ({ cf }) => {
  const rows = (dim) => cf.by(TABS, dim, '2026-10-30', '2026-10-30');
  assert.deepEqual(await rows('source'), [{ date: '2026-10-30', key: '(direct)', value: 20 }]);
  assert.deepEqual((await rows('country')).map((r) => r.key), ['Germany']);
  assert.deepEqual(await rows('browser'), [{ date: '2026-10-30', key: 'Chrome', value: 30 }]);
}));

test('the list of sites leaves the account out, and a site can be picked, dropped or left to its address', async () => withCloudflare(async ({ store, cf }) => {
  const [, , list, match] = cloudflareRoutes({ cloudflareAnalytics: cf, store }).map(([, , run]) => run);
  const tabs = async () => (await list({ query: new URLSearchParams() })).matches[0];
  const got = await list({ query: new URLSearchParams() });
  assert.deepEqual(got.sites, [{ id: TABS, name: 'tabs.example' }, { id: NOTES, name: 'www.notes.example' }]);
  assert.deepEqual([(await tabs()).siteId, (await tabs()).manual], [TABS, false]);
  await match({ body: { siteId: 'tabs', site: NOTES } });
  assert.equal((await tabs()).siteId, NOTES);
  await match({ body: { siteId: 'tabs', site: '' } });
  assert.deepEqual([(await tabs()).siteId, (await tabs()).manual], ['', true]);
  await match({ body: { siteId: 'tabs' } });
  assert.equal((await tabs()).siteId, TABS);
  await assert.rejects(match({ body: { siteId: 'tabs', site: 'nope' } }), /site tag/);
}));

test('alerts use Cloudflare’s visits when nothing else counts the site, and say nothing about people', async () => {
  const site = { id: 'p1', label: 'CF Shop', host: 'shop.test' };
  const dates = lastDays(NOW, 29);
  const visits = dates.map((_, i) => (i === dates.length - 1 ? 400 : 100 + (i % 3)));
  const cloudflare = { analyticsForSite: async () => ({ series: { visits, pageviews: visits } }) };
  const dir = await mkdtemp(join(tmpdir(), 'cf-alert-'));
  try {
    const store = createStore(dir);
    await store.update((s) => { s.sites = [site]; s.alertSettings = { desktop: false }; });
    const engines = { async portfolio() { throw new Error('GA4 must not be used without a property'); }, async search() { return { trend: [] }; } };
    const alerts = createAlerts({ store, engines, cloudflare, extensions: { list: async () => [] }, github: null, now: () => NOW, notify: { desktop: async () => ({ ok: true }), webhook: async () => ({ ok: true }) } });
    const run = await alerts.run({ daily: true, digest: true });
    assert.deepEqual(run.errors, []);
    assert.deepEqual([run.digest.sites[0].source, run.digest.sites[0].sessions, run.digest.sites[0].users], ['cloudflare', 400, null]);
    cloudflare.analyticsForSite = async () => { throw Object.assign(new Error('Cloudflare didn’t allow that.'), { kind: 'cloudflare-auth' }); };
    assert.match(JSON.stringify((await alerts.run({ daily: true, digest: true })).errors), /didn’t allow/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
