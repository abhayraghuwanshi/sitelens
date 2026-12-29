import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { createFly, flyAuthHeader, flyCost, matchFlySites, publicApp } from '../server/fly.mjs';

const NOW = Date.parse('2026-11-27T12:00:00Z');

function fakeFly() {
  const calls = [];
  const json = (status, data) => ({ ok: status < 400, status, json: async () => data });
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null });
    if (!/good/.test(init.headers?.Authorization || '')) return json(401, { errors: [{ message: 'You must be authenticated to view this.' }] });
    if (u.startsWith('https://api.fly.io/prometheus/')) {
      const q = new URL(u).searchParams.get('query');
      if (u.includes('query_range')) return json(200, { status: 'success', data: { result: [{ values: [[NOW / 1000 - 86_400, '120'], [NOW / 1000, '80.4']] }] } });
      const v = q.includes('5..') ? '3' : q.includes('histogram_quantile') ? '0.2345' : '200.6';
      return json(200, { status: 'success', data: { result: [{ value: [NOW / 1000, v] }] } });
    }
    const { query } = JSON.parse(init.body);
    if (query.includes('viewer')) return json(200, { data: { viewer: { email: 'me@example.com' }, organizations: { nodes: [{ slug: 'personal', name: 'Personal' }] } } });
    if (query.includes('apps(first')) {
      return json(200, { data: { apps: { nodes: [
        { name: 'shop-web', hostname: 'shop-web.fly.dev', status: 'deployed', deployed: true, organization: { slug: 'personal', name: 'Personal' }, currentRelease: { version: 42, createdAt: '2026-11-26T10:00:00Z' }, certificates: { nodes: [{ hostname: 'www.shop.example' }] } },
        { name: 'api', hostname: 'api.fly.dev', status: 'suspended', deployed: false, organization: { slug: 'personal' }, currentRelease: null, certificates: { nodes: [] } },
      ] } } });
    }
    if (query.includes('releasesUnprocessed')) {
      return json(200, { data: { app: { releasesUnprocessed: { nodes: [
        { version: 42, status: 'complete', description: 'Deploy image', createdAt: '2026-11-26T10:00:00Z', user: { email: 'me@example.com' } },
        { version: 41, status: 'failed', createdAt: '2026-11-25T10:00:00Z' },
        { version: 40, status: 'complete', createdAt: '2025-01-01T10:00:00Z' },
      ] } } } });
    }
    if (query.includes('machines')) return json(200, { data: { app: { machines: { nodes: [{ id: 'm1', region: 'fra', state: 'started', updatedAt: '2026-11-27T00:00:00Z' }] } } } });
    return json(400, { errors: [{ message: 'unexpected query' }] });
  };
  return { calls, fetchImpl };
}

async function setup(env = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-fly-'));
  const store = createStore(dir);
  await store.saveSite({ id: 'shop', host: 'shop.example' });
  await store.saveSite({ id: 'blog', host: 'blog.example' });
  const fake = fakeFly();
  const fly = createFly({ store, env, fetchImpl: fake.fetchImpl, now: () => NOW });
  return { dir, store, fly, ...fake };
}

test('flyAuthHeader: macaroons as they are, the rest as Bearer', () => {
  assert.equal(flyAuthHeader('FlyV1 fm2_abc'), 'FlyV1 fm2_abc');
  assert.equal(flyAuthHeader('fm2_abc'), 'FlyV1 fm2_abc');
  assert.equal(flyAuthHeader('personal-token'), 'Bearer personal-token');
});

test('matchFlySites: by *.fly.dev name or a certificate hostname, www. ignored; a hand pick wins', () => {
  const apps = [publicApp({ name: 'shop-web', hostname: 'shop-web.fly.dev', certificates: { nodes: [{ hostname: 'www.shop.example' }] } }), publicApp({ name: 'blog', hostname: 'blog.fly.dev' })];
  const sites = [{ id: 'a', host: 'shop.example' }, { id: 'b', host: 'blog.fly.dev' }, { id: 'c', host: 'other.example' }];
  assert.deepEqual(matchFlySites(sites, apps), { a: { app: 'shop-web', apps: ['shop-web'], manual: false }, b: { app: 'blog', apps: ['blog'], manual: false }, c: { app: '', apps: [], manual: false } });
  assert.deepEqual(matchFlySites(sites, apps, { c: 'blog', a: '' }).c, { app: 'blog', apps: ['blog'], manual: true });
  assert.deepEqual(matchFlySites(sites, apps, { a: ['blog', 'shop-web'] }).a.apps, ['shop-web', 'blog'], 'several, the one that serves the address first');
  assert.deepEqual(matchFlySites(sites, apps, { a: '' }).a, { app: '', apps: [], manual: true }, 'an empty pick means “not on Fly”');
});

test('saving a token checks it first; a bad one is refused and not saved', async () => {
  const { dir, store, fly } = await setup();
  try {
    await assert.rejects(fly.saveToken('bad'), /Fly rejected the token/);
    assert.equal((await store.get()).sources?.flyToken, undefined);
    const r = await fly.saveToken('FlyV1 fm2_good');
    assert.equal(r.login, 'me@example.com');
    const st = await fly.status();
    assert.equal(st.tokenSource, 'settings');
    assert.deepEqual(st.orgs, [{ slug: 'personal', name: 'Personal' }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('finished releases of the matched app become deploy moments on that site', async () => {
  const { dir, fly } = await setup({ FLY_API_TOKEN: 'good' });
  try {
    const marks = await fly.annotations({ from: '2026-11-01', to: '2026-11-30' });
    assert.deepEqual(marks.map((m) => [m.id, m.date, m.scope, m.source]), [['fly-shop-web-v42', '2026-11-26', 'site:shop', 'fly']]);
    assert.match(marks[0].label, /^Deploy shop-web v42: Deploy image/);
    assert.deepEqual(await fly.annotations({ scopes: ['site:blog'] }), [], 'scoped to other sites, nothing');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('traffic reads Fly’s Prometheus for the app’s org', async () => {
  const { dir, fly, calls } = await setup({ FLY_API_TOKEN: 'good' });
  try {
    const t = await fly.traffic('shop-web', 'personal');
    assert.deepEqual(t, { requests: 201, errors: 3, p95ms: 235, days: [{ date: '2026-11-25', requests: 120 }, { date: '2026-11-26', requests: 80 }] });
    const promCalls = calls.filter((c) => c.url.includes('/prometheus/personal/api/v1/'));
    assert.equal(promCalls.length, 4);
    assert.ok(promCalls.every((c) => c.auth === 'Bearer good'));
    assert.ok(promCalls.some((c) => new URL(c.url).searchParams.get('query').includes('app="shop-web"')));
    await assert.rejects(fly.traffic('bad name"}', 'personal'), /isn’t a Fly app name/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cost: list prices by size and region, and no total when one has no price', () => {
  const small = { region: 'sin', state: 'started', kind: 'shared', cpus: 1, memoryMb: 1024 };
  const c = flyCost([small, { ...small, state: 'stopped' }], [{ region: 'sin', sizeGb: 3 }]);
  assert.deepEqual([c.amount, c.stopped, c.parts.map((p) => [p.name, p.note, p.amount])], [8.94, 1, [['1 GB machine', 'Singapore', 8.49], ['3 GB disk', 'Singapore', 0.45]]]);
  assert.equal(flyCost([{ ...small, memoryMb: 256 }], []).amount, 2.78);
  assert.equal(flyCost([{ region: 'sin', state: 'started', kind: 'performance', cpus: 1, memoryMb: 2048 }], []).amount, 41.88);
  assert.deepEqual([flyCost([small, small], []).parts[0].name], ['2 × 1 GB machine']);
  const odd = flyCost([small, { ...small, region: 'xyz' }], []);
  assert.deepEqual([odd.amount, odd.unpriced], [null, ['xyz']]);
});

test('usage: a reading a day, kept after Fly forgets it, and the fuller reading stands', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-fly-'));
  const store = createStore(dir);
  await store.update((s) => { s.sources = { flyToken: 'good' }; s.fly = { appMap: { x: 'y' }, usage: { a: { '2026-10-01': { memory: 5 }, '2026-11-26': { requests: 900 } } } }; });
  const asked = [];
  const fetchImpl = async (u) => {
    const q = new URL(u).searchParams;
    asked.push(q);
    const v = q.get('query').includes('mem_available') ? '300.4' : q.get('query').includes('edge_http') ? '120' : null;
    const at = NOW / 1000 - (NOW / 1000 % 86_400);
    return { ok: true, status: 200, json: async () => ({ status: 'success', data: { result: v === null ? [] : q.has('step') ? [{ values: [[at, v]] }] : [{ value: [NOW / 1000, v] }] } }) };
  };
  const days = await createFly({ store, env: {}, fetchImpl, now: () => NOW }).usage('a', 'personal');
  assert.deepEqual([...days], [['2026-10-01', { memory: 5 }], ['2026-11-26', { requests: 900, memory: 300 }], ['2026-11-27', { requests: 120, memory: 300 }]]);
  const saved = (await store.get()).fly;
  assert.deepEqual([saved.usage.a, saved.appMap], [Object.fromEntries(days), { x: 'y' }]);
  assert.ok(asked.filter((q) => q.has('step')).every((q) => Number(q.get('end')) % 86_400 === 0));
  await rm(dir, { recursive: true, force: true });
});

test('a token that can’t read metrics is explained, not called rejected', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-fly-'));
  const fake = fakeFly();
  const fly = createFly({
    store: createStore(dir), env: { FLY_API_TOKEN: 'good' }, now: () => NOW,
    fetchImpl: async (url, init) => (String(url).includes('/prometheus/') ? new Response('', { status: 403 }) : fake.fetchImpl(url, init)),
  });
  await assert.rejects(fly.traffic('shop-web', 'personal'), (err) => /can’t read metrics/.test(err.message) && /readonly personal/.test(err.hint));
});

test('how full an app is: its fullest disk and machine, and nothing made up without any', async () => {
  const { dir, store } = await setup();
  try {
    const many = (metric, ...values) => values.map((v, i) => ({ metric: { instance: `m${i}`, ...metric }, value: [NOW / 1000, String(v)] }));
    let empty = false;
    const asked = [];
    const fly = createFly({ store, env: { FLY_API_TOKEN: 'FlyV1 fm2_good' }, now: () => NOW, fetchImpl: async (u) => {
      const q = new URL(u).searchParams.get('query');
      asked.push(q);
      const result = empty ? [] : /blocks_free/.test(q) ? many({ mount: '/data' }, 10, 90) : /filesystem_blocks/.test(q) ? many({ mount: '/data' }, 100, 100) : /min_over_time/.test(q) ? many({}, 50) : many({}, 200);
      return new Response(JSON.stringify({ status: 'success', data: { result } }));
    } });
    // Two disks, one nearly empty: the average would hide the full one.
    assert.deepEqual(await fly.room('shop-web', 'personal'), { disk: { value: 90, of: 100, among: 2 }, memory: { value: 50, of: 200, among: 1 } });
    assert.ok(asked.some((q) => /min_over_time\(.*\[30m:5m\]/.test(q)), 'a short jump in memory isn’t news');
    empty = true;
    assert.deepEqual(await fly.room('shop-web', 'personal'), { disk: null, memory: null });
    await assert.rejects(fly.room('bad"name', 'personal'), /isn’t a Fly app name/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
