import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { createCustomMetrics } from '../server/custom-metrics.mjs';
import { createDatabases, parseInfo, readDatabase, supabaseRef } from '../server/databases.mjs';
import { createAlerts, tagSites } from '../server/alerts.mjs';

const NOW = Date.parse('2026-11-28T12:00:00Z');
const MB = 1024 * 1024;
const REF = 'abcdefghijklmnopqrst';
const json = (status, body) => new Response(JSON.stringify(body), { status });

async function setup(fetchImpl) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-db-'));
  const store = createStore(dir);
  await store.saveSite({ id: 'shop', label: 'Shop', host: 'shop.example' });
  await store.saveSite({ id: 'blog', label: 'Blog', host: 'blog.example' });
  let t = NOW;
  const metrics = createCustomMetrics({ store, env: {}, fetchImpl, now: () => t });
  const databases = createDatabases({ store, metrics, env: {}, fetchImpl, now: () => t });
  return { dir, store, metrics, databases, pass: (ms) => { t += ms; }, done: () => rm(dir, { recursive: true, force: true }) };
}

// Upstash: the database's own address, and the account API.
function fakeUpstash({ info = 'total_data_size:1048576\r\ndb0:keys=12,expires=3\r\n', monthly = 420_000 } = {}) {
  const state = { info, monthly, spent: false, down: false };
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, body: init.body, auth: init.headers?.Authorization });
    if (state.down) throw new Error('fetch failed');
    if (u === 'https://fit-owl-1.upstash.io') {
      if (init.headers.Authorization !== 'Bearer good') return json(401, { error: 'WRONGPASS invalid password' });
      if (state.spent) return json(400, { error: 'ERR max requests limit exceeded. Limit: 500000' });
      if (state.info === null) return JSON.parse(init.body)[0] === 'INFO' ? json(400, { error: 'NOPERM this user has no permissions' }) : json(200, { result: 7 });
      return json(200, { result: state.info });
    }
    if (u.endsWith('/v2/redis/databases')) return json(200, [{ database_id: 'other', endpoint: 'x.upstash.io' }, { database_id: 'd1', endpoint: 'fit-owl-1.upstash.io', type: 'free', state: 'active', db_disk_threshold: 250 * MB }]);
    if (u.endsWith('/v2/redis/stats/d1')) return json(200, { current_storage: 200 * MB, total_monthly_requests: state.monthly, total_monthly_bandwidth: 5 * MB, daily_net_commands: 900, total_monthly_billing: 0 });
    return json(404, {});
  };
  return { fetchImpl, calls, state };
}
const upstash = { platform: 'upstash', name: 'Layouts', config: { url: 'https://fit-owl-1.upstash.io' }, secret: 'good', siteIds: ['shop', 'gone'] };

test('supabaseRef finds the project in a pooler or direct address', () => {
  assert.equal(supabaseRef(`postgresql://postgres.${REF}:pw@aws-0-x.pooler.supabase.com:5432/postgres`), REF);
  assert.equal(supabaseRef(`postgresql://postgres:pw@db.${REF}.supabase.co:5432/postgres`), REF);
  assert.equal(supabaseRef('postgresql://me:pw@db.example.com/app'), '');
  assert.deepEqual(parseInfo('# Memory\r\nused_memory:12\r\n\r\ndb0:keys=1,expires=0'), { used_memory: '12', db0: 'keys=1,expires=0' });
});

test('Upstash: its own address says size and keys, the account key adds commands and limits', async () => {
  const fake = fakeUpstash();
  const s = await setup(fake.fetchImpl);
  try {
    const ds = await s.metrics.saveDataSource(upstash);
    assert.deepEqual(ds.siteIds, ['shop']); // a site that isn't there is dropped
    const { databases: [plain] } = await s.databases.all('7d');
    assert.deepEqual(plain.numbers.map((n) => [n.key, n.value, n.of]), [['size', MB, null], ['keys', 12, null]]);
    assert.equal(plain.state.key, 'ok');
    await s.metrics.saveDataSource({ ...upstash, id: ds.id, secret: '', account: { config: { email: 'me@example.com' }, secret: 'key' } });
    const { databases: [full] } = await s.databases.all('7d');
    assert.deepEqual(full.numbers.map((n) => [n.key, n.value, n.of]), [['size', 200 * MB, 250 * MB], ['commands', 420_000, 500_000], ['egress', 5 * MB, 10240 * MB], ['keys', 12, null]]);
    assert.equal(full.plan, 'Free');
    assert.equal(full.numbers[1].days.at(-1), 900);
    assert.equal(fake.calls.find((c) => c.url.includes('/v2/')).auth, `Basic ${Buffer.from('me@example.com:key').toString('base64')}`);
    // Neither key ever reaches the browser.
    const sent = JSON.stringify([await s.metrics.status(), await s.databases.all('7d')]);
    assert.ok(!sent.includes('"good"') && !sent.includes('"key"}') && !/"secret":"(good|key)"/.test(sent));
    // Taking the account key out again.
    await s.metrics.saveDataSource({ ...upstash, id: ds.id, account: { remove: true } });
    assert.equal((await s.store.get()).dataSources[0].account, undefined);
  } finally {
    await s.done();
  }
});

test('Upstash: a token that may not run INFO still counts keys; a spent month and a bad token are told apart', async () => {
  const fake = fakeUpstash({ info: null });
  const ds = { id: 'a', kind: 'upstash', platform: 'upstash', name: 'x', config: upstash.config, secret: 'good' };
  const quiet = await readDatabase(ds, { fetchImpl: fake.fetchImpl }, NOW);
  assert.deepEqual([quiet.state, quiet.values.keys, quiet.notes.length], ['ok', 7, 1]);
  fake.state.spent = true;
  const spent = await readDatabase(ds, { fetchImpl: fake.fetchImpl }, NOW);
  assert.deepEqual([spent.state, /used up/.test(spent.message)], ['spent', true]);
  assert.equal((await readDatabase({ ...ds, secret: 'bad' }, { fetchImpl: fake.fetchImpl }, NOW)).state, 'locked');
  fake.state.down = true;
  assert.equal((await readDatabase(ds, { fetchImpl: fake.fetchImpl }, NOW)).state, 'down');
});

test('an Upstash database can be tested but not picked for a metric', async () => {
  const s = await setup(fakeUpstash().fetchImpl);
  try {
    assert.deepEqual(await s.metrics.testDataSource(upstash), { ok: true, tables: null, keys: 12 });
    await assert.rejects(s.metrics.testDataSource({ ...upstash, secret: 'bad' }), /rejected the token/);
    await assert.rejects(s.metrics.saveDataSource({ ...upstash, config: { url: 'https://evil.example' } }), /doesn’t look right/);
    await assert.rejects(s.metrics.saveDataSource({ ...upstash, account: { config: { email: 'me@example.com' } } }), /account key/);
    const ds = await s.metrics.saveDataSource(upstash);
    await assert.rejects(s.metrics.save({ siteId: 'shop', label: 'x', summary: 'sum', source: { dataSource: ds.id }, sql: 'SELECT 1 AS day, 2 AS value -- {{start}} {{end}}' }), /Pick a database/);
  } finally {
    await s.done();
  }
});

test('Supabase: a paused project is said so without knocking on the database', async () => {
  const asked = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    asked.push(u);
    if (u.endsWith(`/v1/projects/${REF}`)) return json(200, { ref: REF, organization_slug: 'acme', status: 'INACTIVE' });
    if (u.endsWith('/v1/organizations/acme')) return json(200, { plan: 'free' });
    if (u.includes('/meters/egress')) return json(200, { data: { attributes: { granularity: 'day', summary: { quantity: 3 * MB }, buckets: [{ start_at: '2026-11-27T00:00:00+00:00', quantity: 2 * MB }, { start_at: '2026-11-28T00:00:00+00:00', quantity: MB }] } } });
    if (u.includes('usage.api-counts')) return json(200, { result: [{ timestamp: '2026-11-28T01:00:00', total_auth_requests: 2, total_rest_requests: 3, total_realtime_requests: 0, total_storage_requests: 0 }, { timestamp: '2026-11-28T05:00:00', total_rest_requests: 5 }] });
    if (u.includes('/billing/invoices')) return json(200, { data: [] });
    return json(403, { message: 'no' });
  };
  const ds = { id: 'a', kind: 'postgres', platform: 'supabase', name: 'App', config: {}, secret: `postgresql://postgres.${REF}:pw@127.0.0.1:1/postgres`, account: { config: {}, secret: 'sbp_x' } };
  const r = await readDatabase(ds, { fetchImpl }, NOW);
  assert.equal(r.state, 'paused');
  assert.deepEqual([r.values.egress, r.values.requests, r.limits.egress, r.plan], [3 * MB, 10, 5 * 1024 * MB, 'Free']);
  assert.deepEqual(r.days, { egress: { '2026-11-27': 2 * MB, '2026-11-28': MB }, requests: { '2026-11-28': 10 } });
  assert.deepEqual(r.notes.slice(-1), ['Supabase didn’t share active users with this token.']);
  assert.match(r.notes[0], /whole organization/);
  assert.ok(asked.find((u) => u.includes('/meters/egress')).includes(`project_refs=${REF}`));
});

test('a SQLite file: its size against the limit you set, one reading a day, and only its own site', async () => {
  const s = await setup(async () => json(404, {}));
  try {
    const path = join(s.dir, 'app.db');
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE a (x TEXT); CREATE TABLE b (x TEXT)');
    db.close();
    await s.metrics.saveDataSource({ platform: 'sqlite', name: 'App', config: { path }, siteIds: ['blog'], limitMb: 1 });
    const got = await s.databases.all('7d', 'blog');
    const size = got.databases[0].numbers[0];
    assert.deepEqual([size.key, size.of, size.value > 0, got.databases[0].numbers[1].value], ['size', MB, true, 2]);
    assert.equal(size.days.filter((v) => v !== null).length, 1);
    s.pass(86_400_000);
    assert.equal((await s.databases.all('7d', 'blog')).databases[0].numbers[0].days.filter((v) => v !== null).length, 2);
    assert.equal((await s.databases.all('7d', 'shop')).databases.length, 0);
    const saved = await s.store.get();
    assert.deepEqual([s.databases.known({ id: 'blog' }, saved), s.databases.known({ id: 'shop' }, saved)], [true, false]);
    // Removing it takes its readings along.
    await s.metrics.removeDataSource(saved.dataSources[0].id);
    assert.deepEqual((await s.store.get()).databases, {});
  } finally {
    await s.done();
  }
});

test('alerts: nearly full once a month, reached once more, and trouble once it isn’t a blip', async () => {
  const fake = fakeUpstash();
  const s = await setup(fake.fetchImpl);
  try {
    let t = NOW;
    const alerts = createAlerts({ store: s.store, engines: {}, extensions: { list: async () => [] }, auth: {}, databases: s.databases, now: () => t, notify: { desktop: async () => ({}), webhook: async () => ({}) } });
    const hour = async () => { t += 3_600_000; s.pass(3_600_000); return (await alerts.run()).fired.map((a) => a.title); };
    await s.metrics.saveDataSource({ ...upstash, account: { config: { email: 'me@example.com' }, secret: 'key' } });
    assert.deepEqual(await hour(), ['Layouts: storage 80% used', 'Layouts: commands 84% used']);
    assert.deepEqual(await hour(), []);
    fake.state.monthly = 500_000;
    assert.deepEqual(await hour(), ['Layouts: commands limit reached']);
    fake.state.spent = true;
    assert.deepEqual(await hour(), ['Layouts has used up its commands']);
    fake.state.spent = false;
    await hour();
    fake.state.down = true;
    assert.deepEqual(await hour(), []);
    assert.deepEqual(await hour(), ['Layouts isn’t answering']);
    assert.deepEqual(await hour(), []);
    assert.ok(tagSites((await s.store.get()).alerts, []).every((a) => a.site === 'shop'));
    await alerts.saveSettings({ rules: { databases: { enabled: false } } });
    fake.state.down = false;
    fake.state.monthly = 1;
    assert.deepEqual(await hour(), []);
  } finally {
    await s.done();
  }
});
