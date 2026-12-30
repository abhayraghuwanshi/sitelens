// Signing in to Supabase, picking a project and reading it, against a made-up Supabase that
// checks what it's sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientDocument, createConnect, supabaseAccessToken } from '../server/connect.mjs';
import { createCustomMetrics } from '../server/custom-metrics.mjs';
import { createDatabases } from '../server/databases.mjs';
import { createPhoneConnect } from '../server/phone-connect.mjs';
import { createStore } from '../server/store.mjs';
import { createSupabase } from '../server/supabase.mjs';

const ENV = { SUPABASE_CLIENT_ID: 'cid', SUPABASE_CLIENT_SECRET: 'csec' };
const REF = 'abcdefghijklmnopqrst';
const ASLEEP = 'zzzzzzzzzzzzzzzzzzzz';
const BACK = 'https://x.test/auth/supabase/callback';
const MB = 1024 * 1024;
const json = (status, body) => new Response(JSON.stringify(body), { status });

function fakeSupabase() {
  const state = { org: 'acme', access: 'at1', refresh: 'rt1', challenge: '', refreshes: 0, sql: [], revoked: [], out: false };
  const projects = [
    { ref: REF, name: 'App', organization_slug: 'acme', status: 'ACTIVE_HEALTHY' },
    { ref: ASLEEP, name: 'Old', organization_slug: 'acme', status: 'INACTIVE' },
    { ref: 'yyyyyyyyyyyyyyyyyyyy', name: 'Gone', organization_slug: 'acme', status: 'REMOVED' },
  ];
  const tokens = () => json(201, { access_token: state.access, refresh_token: state.refresh, expires_in: 3600, token_type: 'Bearer' });
  const fetchImpl = async (url, init = {}) => {
    const { origin, pathname } = new URL(String(url));
    assert.equal(origin, 'https://api.supabase.com');
    if (pathname === '/v1/oauth/token') {
      const b = new URLSearchParams(String(init.body));
      assert.deepEqual([b.get('client_id'), b.get('client_secret')], ['cid', 'csec']);
      if (b.get('grant_type') === 'authorization_code') {
        assert.equal(b.get('redirect_uri'), BACK);
        assert.equal(createHash('sha256').update(b.get('code_verifier')).digest('base64url'), state.challenge);
        return tokens();
      }
      if (state.out || b.get('refresh_token') !== state.refresh) return json(400, { message: 'invalid refresh token' });
      state.refreshes += 1;
      state.access = `at${state.refreshes + 1}`;
      state.refresh = `rt${state.refreshes + 1}`;
      return tokens();
    }
    if (pathname === '/v1/oauth/revoke') { state.revoked.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }
    if (state.out || init.headers.Authorization !== `Bearer ${state.access}`) return json(401, { message: 'Unauthorized' });
    if (pathname === '/v1/organizations') return json(200, [{ id: state.org, slug: state.org, name: 'Acme' }]);
    if (pathname === '/v1/projects') return json(200, projects);
    if (pathname === `/v1/projects/${REF}`) return json(200, projects[0]);
    if (pathname === `/v1/projects/${ASLEEP}`) return json(200, projects[1]);
    if (pathname === '/v1/organizations/acme') return json(200, { plan: 'free' });
    if (pathname === `/v1/projects/${REF}/database/query/read-only`) {
      const { query, parameters } = JSON.parse(init.body);
      state.sql.push({ query });
      // As the real one does.
      if (parameters) return json(400, { message: 'Failed to run sql query: ERROR:  42601: cannot insert multiple commands into a prepared statement' });
      if (/from signups/.test(query)) return json(400, { message: 'Failed to run sql query: ERROR:  42P01: relation "signups" does not exist' });
      if (/from public\.signups/.test(query)) return json(201, [{ day: '2026-11-27', value: 4 }]);
      if (/information_schema/.test(query)) return json(201, [{ table: 'public.signups', column: 'created_at', type: 'timestamptz' }]);
      if (/pg_database_size/.test(query)) return json(201, [{ size: 120 * MB }]);
      return json(201, [{ users: 9, active: 3, files: 0, signups: [] }]);
    }
    return json(403, { message: 'Forbidden' });
  };
  return { fetchImpl, state };
}

async function setup(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-supabase-'));
  try {
    const store = createStore(dir);
    await store.saveSite({ id: 'shop', label: 'Shop', host: 'shop.example' });
    const { fetchImpl, state } = fakeSupabase();
    let at = Date.parse('2026-11-28T12:00:00Z');
    const base = { store, env: ENV, fetchImpl, now: () => at };
    const connect = createConnect({ ...base, baseUrl: 'https://x.test' });
    const metrics = createCustomMetrics(base);
    const databases = createDatabases({ ...base, metrics });
    const supabase = createSupabase({ ...base, metrics, connect });
    const signIn = async () => {
      const start = new URL(await connect.startUrl('supabase'));
      state.challenge = start.searchParams.get('code_challenge');
      await connect.finish('supabase', new URLSearchParams({ code: 'c', state: start.searchParams.get('state') }));
      return start;
    };
    await fn({ ...base, connect, metrics, databases, supabase, state, signIn, pass: (ms) => { at += ms; } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
const app = { platform: 'supabase', kind: 'supabase', name: 'App', config: { ref: REF, org: 'acme', orgName: 'Acme' }, siteIds: ['shop'] };

test('the button waits for the app’s id and secret, and isn’t part of the public client document', () => {
  assert.equal(createConnect({ store: null, env: { SUPABASE_CLIENT_ID: 'cid' }, baseUrl: 'https://x.test' }).available('supabase'), false);
  assert.doesNotMatch(JSON.stringify(clientDocument('https://x.test')), /supabase/);
});

test('sign in: a proof goes along, the organization is kept, and its projects are listed', () => setup(async ({ store, supabase, signIn }) => {
  assert.deepEqual(await supabase.list(), { available: true, orgs: [] });
  const start = await signIn();
  assert.equal(start.origin + start.pathname, 'https://api.supabase.com/v1/oauth/authorize');
  assert.equal(start.searchParams.get('client_id'), 'cid');
  assert.equal(start.searchParams.get('redirect_uri'), BACK);
  assert.equal(start.searchParams.get('code_challenge_method'), 'S256');
  assert.doesNotMatch(String(start), /csec/);
  assert.deepEqual(Object.keys((await store.get()).sources.supabaseOAuth), ['acme']);
  const list = await supabase.list();
  assert.deepEqual(list.orgs, [{ id: 'acme', name: 'Acme', error: '', projects: [{ ref: REF, name: 'App', paused: false, added: '' }, { ref: ASLEEP, name: 'Old', paused: true, added: '' }] }]);
  assert.doesNotMatch(JSON.stringify(list), /at1|rt1/);
}));

test('two organizations are two sign-ins', () => setup(async ({ store, state, signIn }) => {
  await signIn();
  state.org = 'beta';
  await signIn();
  assert.deepEqual(Object.keys((await store.get()).sources.supabaseOAuth), ['acme', 'beta']);
}));

test('a token about to run out is refreshed once for everyone who asks', () => setup(async (s) => {
  await s.signIn();
  s.pass(3_600_000);
  const ask = () => supabaseAccessToken({ org: 'acme', ...s });
  assert.deepEqual(await Promise.all([ask(), ask(), ask()]), ['at2', 'at2', 'at2']);
  assert.equal(s.state.refreshes, 1);
  const kept = (await s.store.get()).sources.supabaseOAuth.acme;
  assert.deepEqual([kept.refreshToken, kept.name], ['rt2', 'Acme']);
  await assert.rejects(supabaseAccessToken({ org: '__proto__', ...s }), /connecting again/);
}));

test('a picked project is read without a password: size, plan, tables and your own numbers', () => setup(async ({ metrics, databases, signIn, state, supabase, store }) => {
  await signIn();
  assert.deepEqual((await metrics.testDataSource(app)).tables.map((t) => t.name), ['public.signups']);
  const { id } = await metrics.saveDataSource(app);
  const [ds] = await metrics.dataSources();
  assert.deepEqual([ds.kind, ds.secret, ds.config], ['supabase', undefined, app.config]);
  const [shown] = (await metrics.status()).dataSources;
  assert.deepEqual([shown.platform, shown.where, shown.secret], ['supabase', 'Acme', 'none']);
  assert.equal((await supabase.list()).orgs[0].projects[0].added, id);

  const read = await databases.read(ds);
  assert.equal(read.state, 'ok');
  assert.deepEqual([read.values.size, read.values.users, read.plan], [120 * MB, 9, 'Free']);
  assert.equal(read.notes.at(-1), 'Supabase didn’t share data sent out, requests and invoices with Kauzl.'); // active users it counted itself

  const { rows } = await metrics.preview({ siteId: 'shop', label: 'Sign-ups', source: { dataSource: id }, sql: 'select day, value from public.signups where day >= {{start}} and day < {{end}}', summary: 'sum' }, '28d');
  assert.equal(rows, 1);
  assert.match(state.sql.at(-1).query, /where day >= '2026-\d\d-\d\d' and day < '2026-11-29'$/);
  assert.equal((await metrics.status()).kinds.supabase.placeholders, 'postgres');
  await assert.rejects(metrics.preview({ siteId: 'shop', label: 'Sign-ups', source: { dataSource: id }, sql: 'select day, value from signups where day >= {{start}}', summary: 'sum' }, '28d'),
    (err) => /does not exist/.test(err.message) && /public\.orders/.test(err.hint));

  // Editing the name keeps the project; a connection string takes its place.
  await metrics.saveDataSource({ id, platform: 'supabase', name: 'Main' });
  assert.deepEqual((await metrics.dataSources())[0].config, app.config);
  await metrics.saveDataSource({ id, platform: 'supabase', kind: 'postgres', name: 'Main', secret: 'postgresql://me:pw@db.example.com/app' });
  assert.equal((await metrics.dataSources())[0].kind, 'postgres');
  assert.ok((await store.get()).sources.supabaseOAuth.acme);
}));

test('only a project from the list can be saved', () => setup(async ({ metrics }) => {
  for (const config of [{}, { ref: 'nope', org: 'acme' }, { ref: `${REF}/../x`, org: 'acme' }, { ref: REF, org: '../x' }]) await assert.rejects(metrics.saveDataSource({ ...app, config }), /Pick a project/);
}));

test('paused, and signed out at Supabase, are each said for what they are', () => setup(async ({ metrics, databases, signIn, state, supabase, pass }) => {
  await signIn();
  const old = { ...app, name: 'Old', config: { ...app.config, ref: ASLEEP } };
  await assert.rejects(metrics.testDataSource(old), /paused this project/);
  await metrics.saveDataSource(old);
  await metrics.saveDataSource(app);
  const [asleep, awake] = await metrics.dataSources();
  assert.equal((await databases.read(asleep)).state, 'paused');
  state.out = true;
  assert.deepEqual([(await databases.read(awake)).state, (await databases.read(awake)).message], ['locked', 'Supabase needs connecting again.']);
  assert.match((await supabase.list()).orgs[0].error, /connecting again/);
  pass(3_600_000);
  assert.match((await supabase.list()).orgs[0].error, /connecting again/);
}));

test('disconnecting waits until no database needs it, then tells Supabase', () => setup(async ({ store, metrics, signIn, state, supabase }) => {
  await signIn();
  const { id } = await metrics.saveDataSource(app);
  await assert.rejects(supabase.off('acme'), /“App” is read with this sign-in/);
  await metrics.removeDataSource(id);
  assert.deepEqual((await supabase.off('acme')).orgs, []);
  assert.deepEqual(state.revoked, [{ client_id: 'cid', client_secret: 'csec', refresh_token: 'rt1' }]);
  assert.deepEqual((await store.get()).sources.supabaseOAuth, {});
}));

test('the phone adds a picked project, and offers the sign-in only when there is one', () => setup(async ({ store, connect, metrics, signIn }) => {
  await signIn();
  const phone = createPhoneConnect({ store, connect, metrics, posts: {}, services: {} });
  const taps = (await phone.list()).platforms.filter((p) => p.tap).map((p) => p.key);
  assert.deepEqual(taps, ['supabase']);
  assert.equal((await phone.addDatabase({ ...app, sites: ['shop'] })).tables, 1);
  const [db] = (await phone.list()).databases;
  assert.deepEqual([db.name, db.kind, db.where, db.sites], ['App', 'Supabase', 'Acme', ['shop']]);
}));
