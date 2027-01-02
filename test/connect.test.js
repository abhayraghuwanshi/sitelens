import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clientDocument, createConnect, githubAccessToken, plausibleAccessToken, posthogAccessToken } from '../server/connect.mjs';
import { createBing } from '../server/bing.mjs';
import { createVercel } from '../server/vercel.mjs';
import { createNetlify } from '../server/netlify.mjs';
import { createCloudflareAnalytics } from '../server/cloudflare-analytics.mjs';
import { createPlausible } from '../server/plausible.mjs';
import { createAiSearch } from '../server/ai-search.mjs';
import { createStore } from '../server/store.mjs';

const ENV = { GITHUB_APP_CLIENT_ID: 'Iv1.x', GITHUB_APP_CLIENT_SECRET: 'gsec', GITHUB_APP_SLUG: 'sitelens-studio', BING_CLIENT_ID: 'bid', BING_CLIENT_SECRET: 'bsec', VERCEL_CLIENT_ID: 'oac_x', VERCEL_CLIENT_SECRET: 'vsec', VERCEL_INTEGRATION_SLUG: 'sitelens' };

async function withStore(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-connect-'));
  try {
    await fn(createStore(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('connect buttons stay hidden until the server has client credentials', async () => {
  const connect = createConnect({ store: null, env: {}, baseUrl: 'https://x.test' });
  assert.equal(connect.available('bing'), false);
  await assert.rejects(connect.startUrl('vercel'), /isn’t set up/);
});

test('a sign-in under way survives a restart, and its link works once and not for long', async () => withStore(async (store) => {
  let clock = 1_000_000;
  const server = () => createConnect({ store: createStore(store.dir), env: ENV, baseUrl: 'https://x.test', fetchImpl: async () => Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 3599 }), now: () => clock });
  const start = async () => new URLSearchParams({ code: 'c', state: new URL(await server().startUrl('bing')).searchParams.get('state') });
  const back = await start();
  await assert.rejects(server().finish('vercel', await start()), /was not started here/, 'started for another service');
  await server().finish('bing', back);
  assert.equal((await createStore(store.dir).get()).sources.bingOAuth.accessToken, 'at');
  await assert.rejects(server().finish('bing', back), /was not started here/, 'used');
  const late = await start();
  clock += 16 * 60_000;
  await assert.rejects(server().finish('bing', late), /expired/);
  for (let i = 0; i < 25; i++) await start();
  assert.equal(Object.keys((await createStore(store.dir).get()).startedSignIns).length, 20);
}));

test('a service that sends the browser back twice connects once, and neither says it failed', async () => withStore(async (store) => {
  let asked = 0;
  let ok = true;
  const connect = createConnect({ store, env: ENV, baseUrl: 'https://x.test', fetchImpl: async () => { asked++; return ok ? Response.json({ access_token: 'at', refresh_token: 'rt' }) : Response.json({ error: 'no' }, { status: 400 }); } });
  const start = async () => new URL(await connect.startUrl('bing')).searchParams.get('state');
  const state = await start();
  const back = (code) => connect.finish('bing', new URLSearchParams({ code, state }));
  await Promise.all([back('c1'), back('c2')]);
  await back('c1');
  assert.equal(asked, 1);
  await assert.rejects(connect.finish('vercel', new URLSearchParams({ code: 'c', state })), /not started here/, 'only for the same service');
  ok = false;
  const bad = new URLSearchParams({ code: 'c', state: await start() });
  await assert.rejects(connect.finish('bing', bad), /didn’t finish/);
  await assert.rejects(connect.finish('bing', bad), /didn’t finish/, 'one that failed still says why');
}));

test('Connect Bing: code for tokens, then API calls carry a Bearer token and refresh it', async () => withStore(async (store) => {
  const calls = [];
  let clock = 1_000_000;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init });
    if (u === 'https://www.bing.com/webmasters/oauth/token') {
      const body = new URLSearchParams(String(init.body));
      if (body.get('grant_type') === 'authorization_code') {
        assert.equal(body.get('redirect_uri'), 'https://x.test/auth/bing/callback');
        return Response.json({ access_token: 'at1', refresh_token: 'rt1', expires_in: 3599 });
      }
      assert.equal(body.get('refresh_token'), 'rt1');
      return Response.json({ access_token: 'at2', expires_in: 3599 });
    }
    if (u.startsWith('https://www.bing.com/webmaster/api.svc/json/GetUserSites')) return Response.json({ d: [{ Url: 'https://example.com/', IsVerified: true }] });
    throw new Error(`unexpected ${u}`);
  };
  const connect = createConnect({ store, env: ENV, baseUrl: 'https://x.test', fetchImpl, now: () => clock });
  const start = new URL(await connect.startUrl('bing'));
  assert.equal(start.searchParams.get('scope'), 'webmaster.read');
  await assert.rejects(connect.finish('bing', new URLSearchParams({ code: 'c', state: 'forged' })), /expired or was not started here/);
  await connect.finish('bing', new URLSearchParams({ code: 'c', state: start.searchParams.get('state') }));

  const bing = createBing({ dbPath: join(store.dir, 'bing.db'), store, env: ENV, fetchImpl, now: () => clock });
  const status = await bing.status();
  assert.equal(status.source, 'oauth');
  assert.equal(status.sites[0].url, 'https://example.com/');
  const api = calls.find((c) => c.url.includes('GetUserSites'));
  assert.equal(api.init.headers.Authorization, 'Bearer at1');
  assert.ok(!api.url.includes('apikey'));

  // An hour later the access token is refreshed before use.
  clock += 3_600_000;
  bing.reset();
  await bing.status();
  assert.equal(calls.filter((c) => c.url.includes('GetUserSites')).at(-1).init.headers.Authorization, 'Bearer at2');

  // Removing disconnects.
  await bing.saveKey('');
  assert.equal((await bing.status()).source, '');
}));

test('Connect Vercel: its tokens last an hour, so a new one is asked for when it’s needed', async () => withStore(async (store) => {
  let clock = Date.parse('2026-12-30T12:00:00Z');
  let installed = true;
  const asked = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://api.vercel.com/v2/oauth/access_token') {
      const body = Object.fromEntries(new URLSearchParams(String(init.body)));
      asked.push(body.grant_type || 'code');
      assert.deepEqual([body.client_id, body.client_secret], ['oac_x', 'vsec']);
      if (!body.grant_type) {
        assert.equal(body.redirect_uri, 'https://x.test/auth/vercel/callback');
        return Response.json({ token_type: 'Bearer', access_token: 'first', expires_in: 3600, team_id: 'team_abcdef123', installation_id: 'icfg_1' });
      }
      assert.deepEqual([body.grant_type, body.installation_id], ['client_credentials', 'icfg_1']);
      if (!installed) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({ token_type: 'Bearer', access_token: `hour${asked.length}`, expires_in: 3600, installation_id: 'icfg_1' });
    }
    if (u.startsWith('https://api.vercel.com/v10/projects')) {
      assert.equal(new URL(u).searchParams.get('teamId'), 'team_abcdef123');
      return Response.json({ projects: [{ id: 'prj_abcdef1', name: init.headers.Authorization }] });
    }
    throw new Error(`unexpected ${u}`);
  };
  await store.update((s) => { s.sources = { vercelToken: 'pasted' }; });
  const connect = createConnect({ store, env: ENV, baseUrl: 'https://x.test', fetchImpl, now: () => clock });
  const start = new URL(await connect.startUrl('vercel'));
  assert.equal(start.pathname, '/integrations/sitelens/new');
  await connect.finish('vercel', new URLSearchParams({ code: 'c', state: start.searchParams.get('state'), teamId: 'team_abcdef123' }));
  assert.equal((await store.get()).sources.vercelToken, undefined);

  const vercel = createVercel({ store, env: ENV, fetchImpl, now: () => clock });
  const status = await vercel.status();
  assert.deepEqual([status.tokenSource, status.teamId, asked], ['oauth', 'team_abcdef123', ['code']], 'looking at the settings asks for nothing');
  const reads = async () => (await vercel.projects({ fresh: true }))[0].name;
  assert.deepEqual(await Promise.all([reads(), reads()]), ['Bearer hour2', 'Bearer hour2'], 'one token for everyone who asks at once');
  clock += 50 * 60_000;
  assert.equal(await reads(), 'Bearer hour2');
  clock += 10 * 60_000;
  assert.equal(await reads(), 'Bearer hour3');

  // Taken away on Vercel's side: it says to connect again.
  installed = false;
  clock += 3_600_000;
  await assert.rejects(reads(), (err) => err.kind === 'needs-vercel' && /connecting again/.test(err.message));
  assert.match((await vercel.status()).lastError, /connecting again/);

  // Only a team changed: still signed in. Removed: gone.
  await vercel.saveToken('', 'team_other123');
  assert.equal((await vercel.status()).tokenSource, 'oauth');
  await vercel.saveToken('');
  assert.deepEqual([(await vercel.status()).tokenSource, (await store.get()).sources.vercelOAuth], ['', undefined]);
}));

test('the Integrations overview counts a connected Bing as connected', async () => {
  const { createApp } = await import('../server/index.mjs');
  await withStore(async (store) => {
    await store.update((s) => {
      s.sources = { bingOAuth: { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 } };
    });
    const app = createApp({ store, env: {}, fetchImpl: async () => { throw new Error('offline'); } });
    const res = await (await import('../server/index.mjs')).selfFetch(app.handle, 'http://127.0.0.1:4318/api/integrations');
    assert.equal((await res.json()).bing.source, 'oauth');
  });
});

test('Connect GitHub: signs in, sends a first-timer on to install, and refreshes the 8-hour token', async () => withStore(async (store) => {
  let clock = 1_000_000;
  let installs = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://github.com/login/oauth/access_token') {
      assert.equal(init.headers.Accept, 'application/json');
      const body = new URLSearchParams(String(init.body));
      if (body.get('grant_type') === 'refresh_token') {
        assert.equal(body.get('refresh_token'), 'ghr_1');
        return Response.json({ access_token: 'ghu_2', expires_in: 28800 });
      }
      assert.equal(body.get('redirect_uri'), 'https://x.test/auth/github/callback');
      return Response.json({ access_token: 'ghu_1', expires_in: 28800, refresh_token: 'ghr_1', refresh_token_expires_in: 15897600 });
    }
    if (u === 'https://api.github.com/user/installations') return Response.json({ total_count: installs });
    throw new Error(`unexpected ${u}`);
  };
  const connect = createConnect({ store, env: ENV, baseUrl: 'https://x.test', fetchImpl, now: () => clock });
  const start = new URL(await connect.startUrl('github'));
  assert.equal(start.origin + start.pathname, 'https://github.com/login/oauth/authorize');

  // No installation yet: on to GitHub's install page, whose return is accepted.
  const first = await connect.finish('github', new URLSearchParams({ code: 'c1', state: start.searchParams.get('state') }));
  const install = new URL(first.next);
  assert.equal(install.pathname, '/apps/sitelens-studio/installations/new');
  installs = 1;
  assert.deepEqual(await connect.finish('github', new URLSearchParams({ code: 'c2', state: install.searchParams.get('state'), installation_id: '9', setup_action: 'install' })), {});

  const opts = { store, env: ENV, fetchImpl, now: () => clock };
  assert.equal(await githubAccessToken(opts), 'ghu_1');
  clock += 8 * 3_600_000;
  assert.equal(await githubAccessToken(opts), 'ghu_2');
  assert.equal((await store.get()).sources.githubOAuth.refreshToken, 'ghr_1');
}));

test('a GitHub token without expiry (expiry turned off on the app) is used as is', async () => withStore(async (store) => {
  await store.update((s) => {
    s.sources = { githubOAuth: { accessToken: 'ghu_forever', refreshToken: '', expiresAt: 0 } };
  });
  assert.equal(await githubAccessToken({ store, env: ENV, fetchImpl: async () => { throw new Error('no network'); } }), 'ghu_forever');
}));

test('Connect PostHog needs nothing set up: the document says who asks, and the token picks the project', async () => withStore(async (store) => {
  let clock = 1_000_000;
  let refreshes = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://oauth.posthog.com/oauth/token/') {
      const body = new URLSearchParams(String(init.body));
      assert.equal(body.get('client_id'), 'https://x.test/oauth/client.json');
      if (body.get('grant_type') === 'refresh_token') { refreshes += 1; assert.equal(body.get('refresh_token'), 'r1'); return Response.json({ access_token: 'pha_2', refresh_token: 'r2', expires_in: 3600 }); }
      assert.ok(body.get('code_verifier').length >= 43);
      return Response.json({ access_token: 'pha_1', refresh_token: 'r1', expires_in: 3600 });
    }
    if (u === 'https://us.posthog.com/oauth/introspect/') return Response.json({ active: false });
    if (u === 'https://eu.posthog.com/oauth/introspect/') return Response.json({ active: true, scoped_teams: [77] });
    throw new Error(`unexpected ${u}`);
  };
  const connect = createConnect({ store, env: {}, baseUrl: 'https://x.test', fetchImpl, now: () => clock });
  assert.equal(connect.available('posthog'), true);
  const doc = clientDocument('https://x.test');
  const start = new URL(await connect.startUrl('posthog')).searchParams;
  assert.equal(start.get('client_id'), doc.client_id);
  assert.ok(doc.redirect_uris.includes(start.get('redirect_uri')));
  assert.equal(start.get('code_challenge_method'), 'S256');
  await connect.finish('posthog', new URLSearchParams({ code: 'c', state: start.get('state') }));
  const saved = await store.get();
  assert.deepEqual([saved.posthog.projectId, saved.posthog.baseUrl], ['77', 'https://eu.posthog.com']);

  const token = () => posthogAccessToken({ store, fetchImpl, now: () => clock });
  assert.equal(await token(), 'pha_1');
  clock += 3_600_000;
  assert.deepEqual(await Promise.all([token(), token()]), ['pha_2', 'pha_2']);
  assert.equal(refreshes, 1, 'asked at once, it is refreshed once');
}));

// plausible.io as its sign-in sees it: a token endpoint, and an assistant address with two tools.
function fakePlausibleSignIn({ sites = [{ domain: 'tabs.example', timezone: 'Etc/UTC' }], answer = () => ({ results: [] }) } = {}) {
  const seen = { tokens: [], tools: [], refuse: false };
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://plausible.io/login/oauth/token') {
      const body = Object.fromEntries(new URLSearchParams(String(init.body)));
      seen.tokens.push(body);
      if (seen.refuse) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const n = seen.tokens.length;
      return Response.json({ access_token: `at${n}`, refresh_token: `rt${n}`, token_type: 'Bearer', expires_in: 3600 });
    }
    assert.equal(u, 'https://plausible.io/mcp', 'a sign-in never goes to the key’s address');
    const { method, params } = JSON.parse(init.body);
    // Plausible turns a call away when these don't say the same thing.
    assert.equal(init.headers['Mcp-Method'], method);
    assert.equal(init.headers['Mcp-Name'], params.name);
    assert.equal(init.headers['MCP-Protocol-Version'], params._meta['io.modelcontextprotocol/protocolVersion']);
    seen.tools.push({ auth: init.headers.Authorization, name: params.name, args: params.arguments });
    if (seen.refuse) return Response.json({ error: 'invalid_token' }, { status: 401 });
    const said = params.name === 'list_sites' ? { sites } : answer(params.arguments);
    if (said.error) return Response.json({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text: said.error }] } });
    return Response.json({ jsonrpc: '2.0', id: 1, result: { isError: false, content: [{ type: 'text', text: JSON.stringify(said) }] } });
  };
  return { seen, fetchImpl };
}
const BACK = { code: 'c', iss: 'https://plausible.io' };

test('Connect Plausible needs nothing set up, and a pasted key and server make way for it', async () => withStore(async (store) => {
  await store.update((s) => { s.sources = { plausibleKey: 'old' }; s.plausible = { baseUrl: 'https://stats.example.com', siteMap: { a: 'x.example' } }; });
  const { seen, fetchImpl } = fakePlausibleSignIn();
  const connect = createConnect({ store, env: {}, baseUrl: 'https://x.test', fetchImpl });
  assert.equal(connect.available('plausible'), true);
  const doc = clientDocument('https://x.test');
  const link = new URL(await connect.startUrl('plausible'));
  const start = link.searchParams;
  assert.equal(link.origin + link.pathname, 'https://plausible.io/login/oauth/authorize');
  assert.equal(start.get('client_id'), doc.client_id);
  assert.ok(doc.redirect_uris.includes(start.get('redirect_uri')));
  assert.deepEqual([start.get('scope'), start.get('resource'), start.get('code_challenge_method')], ['sites:read:* stats:read:*', 'https://plausible.io/mcp', 'S256']);
  await connect.finish('plausible', new URLSearchParams({ ...BACK, state: start.get('state') }));
  const [asked] = seen.tokens;
  assert.deepEqual([asked.grant_type, asked.client_id, asked.redirect_uri, asked.resource], ['authorization_code', doc.client_id, 'https://x.test/auth/plausible/callback', 'https://plausible.io/mcp']);
  assert.ok(asked.code_verifier.length >= 43);
  const saved = await store.get();
  assert.equal(saved.sources.plausibleKey, undefined);
  assert.deepEqual(saved.plausible, { siteMap: { a: 'x.example' } });
}));

test('an answer that doesn’t say it’s from Plausible is refused before its code is used', async () => withStore(async (store) => {
  const { seen, fetchImpl } = fakePlausibleSignIn();
  const connect = createConnect({ store, env: {}, baseUrl: 'https://x.test', fetchImpl });
  for (const iss of [undefined, 'https://evil.example']) {
    const state = new URL(await connect.startUrl('plausible')).searchParams.get('state');
    await assert.rejects(connect.finish('plausible', new URLSearchParams({ code: 'c', state, ...(iss ? { iss } : {}) })), /didn’t come from Plausible/);
  }
  assert.equal(seen.tokens.length, 0);
}));

async function signedIn(store, options, clock = { at: Date.parse('2026-10-30T12:00:00Z') }) {
  const fake = fakePlausibleSignIn(options);
  const now = () => clock.at;
  const connect = createConnect({ store, env: {}, baseUrl: 'https://x.test', fetchImpl: fake.fetchImpl, now });
  await connect.finish('plausible', new URLSearchParams({ ...BACK, state: new URL(await connect.startUrl('plausible')).searchParams.get('state') }));
  return { ...fake, clock, now, plausible: createPlausible({ store, env: { PLAUSIBLE_API_KEY: 'from-env' }, fetchImpl: fake.fetchImpl, now }) };
}

test('signed in to Plausible, sites and numbers come from where its token works', async () => withStore(async (store) => {
  const { seen, plausible } = await signedIn(store, { answer: (q) => ({ results: q.dimensions?.[0] === 'time:day' ? [{ dimensions: ['2026-10-30'], metrics: [4, 5, 4, 25] }] : q.dimensions ? [] : [{ dimensions: [], metrics: [4, 5, 4, 25] }] }) });
  assert.equal((await plausible.status()).keySource, 'oauth');
  assert.deepEqual(await plausible.sites(), [{ domain: 'tabs.example', timezone: 'Etc/UTC' }]);
  const a = await plausible.analytics('tabs.example', '7d');
  assert.deepEqual([a.totals.visitors, a.totals.pageviews, a.series.visitors.at(-1)], [4, 5, 4]);
  const daily = seen.tools.find((t) => t.args.dimensions?.[0] === 'time:day');
  assert.deepEqual([daily.name, daily.args.site_id, daily.auth], ['query_stats', 'tabs.example', 'Bearer at1']);
}));

test('Plausible’s token is refreshed once for everyone who asks, and never brings back a sign-in taken out meanwhile', async () => withStore(async (store) => {
  const { seen, plausible, clock, now, fetchImpl } = await signedIn(store);
  clock.at += 3_600_000;
  const token = () => plausibleAccessToken({ store, fetchImpl, now });
  assert.deepEqual(await Promise.all([token(), token()]), ['at2', 'at2']);
  assert.deepEqual(seen.tokens.slice(1), [{ grant_type: 'refresh_token', refresh_token: 'rt1', client_id: 'https://x.test/oauth/client.json' }]);
  assert.equal((await store.get()).sources.plausibleOAuth.refreshToken, 'rt2');

  clock.at += 3_600_000;
  const late = plausibleAccessToken({ store, now, fetchImpl: async (...args) => { await plausible.save({ key: '' }); return fetchImpl(...args); } });
  assert.equal(await late, 'at3');
  assert.equal((await store.get()).sources.plausibleOAuth, undefined);
  assert.equal((await plausible.status()).keySource, 'env', 'the server’s own key is back in use');
}));

test('a Plausible sign-in that stopped working says so, and a refused question says why', async () => withStore(async (store) => {
  const { seen, plausible, clock } = await signedIn(store, { answer: () => ({ error: 'Your team reached its hourly request limit (300 per hour).' }) });
  await assert.rejects(plausible.analytics('tabs.example', '7d'), (err) => err.status === 429 && /hourly request limit/.test(err.message));
  seen.refuse = true;
  await assert.rejects(plausible.sites({ fresh: true }), (err) => err.kind === 'plausible-auth' && /connecting again/.test(err.message));
  assert.match((await plausible.status()).lastError, /connecting again/);
  clock.at += 3_600_000;
  await assert.rejects(plausible.sites({ fresh: true }), (err) => err.kind === 'needs-plausible' && err.status === 409);
}));

test('Connect Netlify shows once it is registered, and its token works like a pasted one', async () => withStore(async (store) => {
  assert.equal(createConnect({ store, env: {}, baseUrl: 'https://x.test' }).available('netlify'), false);
  const env = { NETLIFY_CLIENT_ID: 'nid', NETLIFY_CLIENT_SECRET: 'nsec' };
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://api.netlify.com/oauth/token') return Response.json({ access_token: 'nt' });
    if (u.startsWith('https://api.netlify.com/api/v1/user')) { assert.equal(init.headers.Authorization, 'Bearer nt'); return Response.json({ email: 'me@example.com' }); }
    return Response.json([]);
  };
  const connect = createConnect({ store, env, baseUrl: 'https://x.test', fetchImpl });
  const start = new URL(await connect.startUrl('netlify')).searchParams;
  await connect.finish('netlify', new URLSearchParams({ code: 'c', state: start.get('state') }));
  assert.equal((await store.get()).sources.netlifyToken, 'nt');
  assert.equal((await createNetlify({ store, env, fetchImpl }).status()).tokenSource, 'oauth');
}));

test('Connect Cloudflare asks to read analytics and the list of sites, and its short token is refreshed', async () => withStore(async (store) => {
  assert.equal(createConnect({ store, env: {}, baseUrl: 'https://x.test' }).available('cloudflare'), false);
  const env = { CLOUDFLARE_CLIENT_ID: 'cid', CLOUDFLARE_CLIENT_SECRET: 'csec' };
  const asked = [];
  let at = Date.parse('2026-11-01T10:00:00Z');
  const now = () => at;
  const fetchImpl = async (url, init = {}) => {
    if (String(url) === 'https://dash.cloudflare.com/oauth2/token') {
      asked.push(Object.fromEntries(new URLSearchParams(init.body)));
      return Response.json({ access_token: `at${asked.length}`, refresh_token: `rt${asked.length}`, expires_in: 3600 });
    }
    return Response.json({ result: String(url).includes('/rum/') ? [{ site_tag: 'a'.repeat(32), host: init.headers.Authorization }] : [{ id: 'acc' }] });
  };
  await store.update((s) => { s.sources = { cloudflareAnalyticsToken: 'pasted' }; });
  const connect = createConnect({ store, env, baseUrl: 'https://x.test', fetchImpl, now });
  const start = new URL(await connect.startUrl('cloudflare'));
  assert.equal(start.origin + start.pathname, 'https://dash.cloudflare.com/oauth2/auth');
  assert.equal(start.searchParams.get('scope'), 'account-analytics.read account-settings.read offline_access');
  await connect.finish('cloudflare', new URLSearchParams({ code: 'c', state: start.searchParams.get('state') }));
  assert.equal((await store.get()).sources.cloudflareAnalyticsToken, undefined);
  const cf = createCloudflareAnalytics({ store, env, fetchImpl, now });
  assert.equal((await cf.status()).tokenSource, 'oauth');
  assert.equal((await cf.sites())[0].name, 'Bearer at1');
  at += 2 * 3600_000;
  assert.equal((await cf.sites({ fresh: true }))[0].name, 'Bearer at2');
  assert.deepEqual([asked[1].grant_type, asked[1].refresh_token, asked[1].client_id, asked[1].client_secret], ['refresh_token', 'rt1', 'cid', 'csec']);
  await cf.save({ token: '' });
  assert.equal((await store.get()).sources.cloudflareOAuth, undefined);
}));

test('Connect OpenRouter needs nothing set up, and makes a key a pasted one can replace', async () => withStore(async (store) => {
  const asked = [];
  let answer = { key: 'or-made' };
  const fetchImpl = async (url, init = {}) => {
    asked.push({ url: String(url), body: init.body && JSON.parse(init.body) });
    return answer.key ? Response.json(answer) : Response.json(answer, { status: 403 });
  };
  const connect = createConnect({ store, env: {}, baseUrl: 'https://x.test', fetchImpl });
  assert.equal(connect.available('openrouter'), true);
  const start = async () => new URL(await connect.startUrl('openrouter'));
  const back = (url, more = {}) => new URLSearchParams({ code: 'c', state: url.searchParams.get('state'), ...more });
  const out = await start();
  assert.deepEqual([out.origin + out.pathname, out.searchParams.get('callback_url'), out.searchParams.get('key_label')], ['https://openrouter.ai/auth', 'https://x.test/auth/openrouter/callback', 'Kauzl']);
  await assert.rejects(connect.finish('openrouter', new URLSearchParams({ code: 'c' })), /not started here/);
  await connect.finish('openrouter', back(out));
  assert.equal(asked[0].url, 'https://openrouter.ai/api/v1/auth/keys');
  assert.equal(createHash('sha256').update(asked[0].body.code_verifier).digest('base64url'), out.searchParams.get('code_challenge'));
  assert.equal((await store.get()).sources.openrouterKey, 'or-made');

  const ai = createAiSearch({ dbPath: join(store.dir, 'ai.db'), store, env: {}, fetchImpl: async () => Response.json({ data: [] }), log: { error() {} } });
  assert.equal((await ai.status()).openrouter, 'oauth');
  await ai.saveSettings({ weekly: true });
  assert.equal((await ai.status()).openrouter, 'oauth', 'another setting leaves it');
  assert.equal((await ai.saveSettings({ openrouterKey: 'pasted' })).openrouter, 'settings');

  answer = { error: { message: 'Invalid code' } };
  await assert.rejects(connect.finish('openrouter', back(await start())), /didn’t finish connecting \(Invalid code\)/);
  assert.equal((await store.get()).sources.openrouterKey, 'pasted');
  assert.equal((await ai.saveSettings({ openrouterKey: '' })).openrouter, '');
}));
