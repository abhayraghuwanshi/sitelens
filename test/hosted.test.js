import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm, readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { appEnv, createGateway, userKey, parseEmails, parseMasterKey, browserUserFrom } from '../server/hosted.mjs';
import { createStore } from '../server/store.mjs';
import { isPrivateAddress } from '../server/net-guard.mjs';
import { selfFetch } from '../server/index.mjs';

const HOST = 'sitelens.test';
const ORIGIN = `https://${HOST}`;
const SECRET = 'SENTINEL-SECRET-7f3a';
let dir;
let server;
let base;
let gateway;
const masterKey = randomBytes(32);

// Google's token and userinfo endpoints, faked: the code is the email.
async function fakeFetch(url, init = {}) {
  const u = String(url);
  if (u === 'https://oauth2.googleapis.com/token') {
    const code = new URLSearchParams(String(init.body)).get('code');
    return Response.json({ access_token: `at:${code}`, refresh_token: `rt:${code}`, expires_in: 3599, scope: 'openid email https://www.googleapis.com/auth/analytics.readonly' });
  }
  if (u === 'https://openidconnect.googleapis.com/v1/userinfo') {
    const email = String(init.headers.Authorization).replace('Bearer at:', '');
    return Response.json({ email, email_verified: true });
  }
  // Anything else fails without echoing the URL (which may carry a token).
  throw new Error('offline');
}

function call(path, { method = 'GET', headers = {}, body, cookie } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(`${base}${path}`, {
      method,
      headers: { host: HOST, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

const write = (path, body, cookie) => call(path, { method: 'POST', body, cookie, headers: { origin: ORIGIN, 'x-studio': '1' } });

// Each sign-in from its own address, so the sign-in rate limit stays out of the way.
let signIns = 0;
async function signIn(email) {
  const headers = { 'fly-client-ip': `198.51.100.${++signIns}` };
  const start = await call('/login/google', { headers });
  const state = new URL(start.headers.location).searchParams.get('state');
  const done = await call(`/login/callback?code=${encodeURIComponent(email)}&state=${state}`, { headers });
  const cookie = String(done.headers['set-cookie'] || '').split(';')[0];
  return { done, cookie };
}

const gatewayEnv = { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret', ANTHROPIC_API_KEY: SECRET, GITHUB_TOKEN: SECRET, MASTER_KEY: SECRET, TOOLS_ORIGIN: 'https://tools.example/' };

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-hosted-'));
  gateway = createGateway({
    dataDir: dir,
    masterKey,
    host: HOST,
    oldHosts: ['old.example.com'],
    allowedEmails: parseEmails('alice@example.com, Bob@Example.com, bob2@example.com'),
    env: gatewayEnv,
    fetchImpl: (url, init) => (String(url).startsWith('https://tools.example') ? toolsFetch(url, init) : fakeFetch(url, init)),
    startJobs: false,
  });
  server = createServer((req, res) => gateway.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

test('a setting pasted with a line break still works, and only the listed ones reach a user’s app', () => {
  assert.deepEqual(appEnv({ NETLIFY_CLIENT_ID: '\nnid', NETLIFY_CLIENT_SECRET: ' nsec\n', VERCEL_CLIENT_ID: ' ', MASTER_KEY: 'k' }), { NETLIFY_CLIENT_ID: 'nid', NETLIFY_CLIENT_SECRET: 'nsec' });
});

test('master key must be 32 bytes', () => {
  assert.throws(() => parseMasterKey('short'));
  assert.equal(parseMasterKey(randomBytes(32).toString('base64')).length, 32);
});

test('a sealed store keeps tokens unreadable on disk and refuses the wrong key', async () => {
  const folder = join(dir, 'sealed');
  const key = userKey(masterKey, 'u1');
  const store = createStore(folder, { key });
  await store.update((s) => {
    s.auth = { mode: 'oauth', refreshToken: SECRET };
  });
  const raw = await readFile(join(folder, 'studio.json'), 'utf8');
  assert.ok(!raw.includes(SECRET));
  assert.equal(JSON.parse(raw).sealed, 1);
  assert.equal((await createStore(folder, { key }).get()).auth.refreshToken, SECRET);
  await assert.rejects(createStore(folder, { key: userKey(masterKey, 'u2') }).get());
  await assert.rejects(createStore(folder).get(), /sealed/);
  // A plain file dropped in place of a sealed one is refused.
  const planted = join(dir, 'planted');
  await mkdir(planted);
  await writeFile(join(planted, 'studio.json'), JSON.stringify({ auth: { mode: 'token', accessToken: 'x' } }));
  await assert.rejects(createStore(planted, { key }).get(), /not sealed/);
});

test('only the public host is answered, and health checks need no host', async () => {
  assert.equal((await call('/', { headers: { host: 'evil.test' } })).status, 421);
  assert.equal((await call('/healthz', { headers: { host: '10.0.0.1' } })).status, 200);
});

test('an old host sends people to the same page on the main host, and still answers agents', async () => {
  const page = await call('/login?next=x', { headers: { host: 'old.example.com' } });
  assert.equal(page.status, 308);
  assert.equal(page.headers.location, `https://${HOST}/login?next=x`);
  assert.equal((await call('/mcp', { method: 'POST', headers: { host: 'old.example.com' }, body: '{}' })).status, 401);
});

test('the privacy policy and terms are public, linked from the home page, and the policy has the Limited Use statement', async () => {
  const privacy = await call('/privacy');
  assert.equal(privacy.status, 200);
  assert.match(privacy.body, /Limited Use requirements/);
  for (const scope of ['analytics.readonly', 'webmasters.readonly', 'bigquery', 'logging.read']) assert.match(privacy.body, new RegExp(scope.replace('.', '\\.')));
  assert.doesNotMatch(privacy.body, /<script/);
  const terms = await call('/terms');
  assert.equal(terms.status, 200);
  assert.match(terms.body, /Terms of service/);
  const home = (await call('/home')).body;
  assert.match(home, /href="\/privacy"/);
  assert.match(home, /href="\/terms"/);
});

test('the guides are public, at one address each, and linked from the home page', async () => {
  const list = await call('/docs');
  assert.equal(list.status, 200);
  assert.match(list.body, /href="\/docs\/github"/);
  const guide = await call('/docs/github');
  assert.equal(guide.status, 200);
  assert.match(guide.body, /<link rel="canonical" href="https:\/\/kauzl\.com\/docs\/github">/);
  assert.match(guide.body, /href="\/start#\/account\?tab=integrations&i=github"/);
  assert.equal((await call('/docs/google')).headers.location, '/docs/google-analytics'); // a guide's key
  assert.equal((await call('/docs/')).headers.location, '/docs');
  const gone = await call('/docs/nope');
  assert.equal(gone.status, 404);
  assert.match(gone.body, /noindex/);
  assert.equal((await call('/docs/%2e%2e/admin')).headers.location, '/login');
  assert.match((await call('/home')).body, /href="\/docs"/);
});

test('without a session: / is the home page, other pages go to sign-in, the API says 401', async () => {
  const home = await call('/');
  assert.equal(home.status, 200);
  assert.match(home.body, /href="\/start">Open Kauzl/);
  assert.equal((await call('/home')).status, 200);
  assert.equal((await call('/settings')).headers.location, '/login');
  const api = await call('/api/state');
  assert.equal(api.status, 401);
  assert.equal(JSON.parse(api.body).kind, 'login');
  assert.equal((await call('/api/state', { cookie: '__Host-sitelens=forged' })).status, 401);
  const login = await call('/login');
  assert.equal(login.status, 200);
  assert.match(login.headers['content-security-policy'], /frame-ancestors 'none'/);
});

test('someone not invited gets no session', async () => {
  const { done, cookie } = await signIn('mallory@example.com');
  assert.match(decodeURIComponent(done.headers.location), /isn’t invited/);
  assert.equal(cookie, '');
});

test('a sign-in callback needs a state this server issued', async () => {
  const done = await call('/login/callback?code=alice@example.com&state=made-up');
  assert.match(done.headers.location, /^\/login\?error=/);
  assert.equal(done.headers['set-cookie'], undefined);
});

test('invited users sign in with a secure cookie', async () => {
  const { done, cookie } = await signIn('alice@example.com');
  assert.equal(done.headers.location, '/');
  assert.match(done.headers['set-cookie'][0], /HttpOnly; Secure; SameSite=Lax/);
  const me = await call('/api/me', { cookie });
  assert.equal(JSON.parse(me.body).email, 'alice@example.com');
  // Signing in only says who you are: Google data isn't connected by it.
  const state = JSON.parse((await call('/api/state', { cookie })).body);
  assert.equal(state.auth.connected, false);
  // Invite emails match whatever case Google returns.
  assert.equal((await signIn('bob@example.com')).done.headers.location, '/');
  // Signed in, / is the app and the home page's button goes straight in.
  assert.doesNotMatch((await call('/', { cookie })).body, /Did what you shipped/);
  const home = await call('/home', { cookie });
  assert.match(home.body, /href="\/">Open Kauzl/);
  assert.match(home.body, /href="\/phone">Open phone view/);
});

test('sign-in asks Google for openid email only; the Google card’s sign-in connects the data, extras only when asked', async () => {
  const headers = { 'fly-client-ip': '203.0.113.40' };
  const plain = new URL((await call('/login/google', { headers })).headers.location).searchParams;
  assert.equal(plain.get('scope'), 'openid email');
  assert.equal(plain.get('access_type'), null);

  const connect = new URL((await call('/login/google?connect=1', { headers })).headers.location).searchParams;
  assert.match(connect.get('scope'), /analytics\.readonly/);
  assert.doesNotMatch(connect.get('scope'), /bigquery|logging/);
  assert.equal(connect.get('access_type'), 'offline');
  const done = await call(`/login/callback?code=alice@example.com&state=${connect.get('state')}`, { headers });
  assert.equal(done.headers.location, '/#/account?i=google');
  const cookie = String(done.headers['set-cookie']).split(';')[0];
  const state = JSON.parse((await call('/api/state', { cookie })).body);
  assert.equal(state.auth.connected, true);
  assert.equal(state.auth.email, 'alice@example.com');

  // BigQuery is asked for only when added; unknown names are dropped.
  const more = new URL((await call('/login/google?connect=1&add=bigquery,evil', { headers })).headers.location).searchParams;
  assert.match(more.get('scope'), /auth\/bigquery/);
  assert.doesNotMatch(more.get('scope'), /logging|evil/);
});

test('connecting a service from the iPhone app’s browser signs in first, then goes on to it', async () => {
  const headers = { 'fly-client-ip': '203.0.113.41' };
  const state = async (then) => new URL((await call(`/login/google?then=${then}`, { headers })).headers.location).searchParams.get('state');
  const done = await call(`/login/callback?code=alice@example.com&state=${await state('github')}`, { headers });
  assert.equal(done.headers.location, '/auth/github');
  const cookie = String(done.headers['set-cookie']).split(';')[0];
  assert.equal((await call('/login/google?then=posthog', { cookie, headers })).headers.location, '/auth/posthog', 'signed in already');
  // Only services Kauzl connects to; anything else is a plain sign-in.
  const other = await call(`/login/callback?code=alice@example.com&state=${await state(encodeURIComponent('//evil.example'))}`, { headers });
  assert.doesNotMatch(other.headers.location, /evil/);
  const stranger = await call(`/login/callback?code=eve@example.com&state=${await state('github')}`, { headers });
  assert.doesNotMatch(String(stranger.headers.location), /auth\/github/);
});

test('the document PostHog reads about Kauzl is public', async () => {
  const doc = JSON.parse((await call('/oauth/client.json')).body);
  assert.equal(doc.client_id, `https://${HOST}/oauth/client.json`);
  const logo = await call(new URL(doc.logo_uri).pathname);
  assert.deepEqual([logo.status, logo.headers['content-type']], [200, 'image/png'], 'its logo opens without signing in');
  assert.ok(doc.redirect_uris.includes(`https://${HOST}/auth/posthog/callback`));
});

test('the second sign-in, for extension installs, comes back to the app and keeps who is signed in', async () => {
  const { cookie } = await signIn('alice@example.com');
  const start = new URL((await call('/auth/google?for=installs', { cookie })).headers.location).searchParams;
  assert.equal(start.get('scope'), 'openid email https://www.googleapis.com/auth/analytics.readonly');
  assert.match(start.get('redirect_uri'), /\/auth\/callback$/);
  // Without a session there's no app to connect it to.
  assert.notEqual((await call('/auth/google?for=installs')).headers.location?.startsWith('https://accounts.google.com'), true);
});

test('cross-site writes are refused', async () => {
  const { cookie } = await signIn('alice@example.com');
  const res = await call('/api/sites', { method: 'POST', cookie, body: { host: 'x.com' }, headers: { origin: 'https://evil.test', 'x-studio': '1' } });
  assert.equal(res.status, 403);
  const none = await call('/api/sites', { method: 'POST', cookie, body: { host: 'x.com' }, headers: { 'x-studio': '1' } });
  assert.equal(none.status, 403);
});

test('each user sees only their own sites and secrets', async () => {
  const alice = (await signIn('alice@example.com')).cookie;
  const bob = (await signIn('bob@example.com')).cookie;
  assert.equal((await write('/api/sites', { host: 'alice-only.com' }, alice)).status, 200);
  const aliceState = JSON.parse((await call('/api/state', { cookie: alice })).body);
  const bobState = JSON.parse((await call('/api/state', { cookie: bob })).body);
  assert.ok(aliceState.sites.some((s) => s.host === 'alice-only.com'));
  assert.ok(!bobState.sites.some((s) => s.host === 'alice-only.com'));
  assert.equal(aliceState.hosted, true);
  // The server's own GITHUB_TOKEN never fills in for a user.
  assert.equal(bobState.sources.github.tokenSource, '');
  // Two users, two folders, nothing readable in either.
  const users = await readdir(join(dir, 'users'));
  assert.equal(users.length, 2);
  const files = (await Promise.all(users.map((id) => readFile(join(dir, 'users', id, 'studio.json'), 'utf8').catch(() => null)))).filter(Boolean);
  assert.ok(files.length >= 1);
  for (const raw of files) assert.ok(!raw.includes('alice-only.com'));
});

// The iPhone app's sign-in, up to where the sheet hands back to the app.
async function appSheet(email, challenge) {
  const headers = { 'fly-client-ip': `198.51.100.${++signIns}` };
  const start = await call(`/login/google?app=${challenge}`, { headers });
  const state = new URL(start.headers.location).searchParams.get('state');
  const done = await call(`/login/callback?code=${encodeURIComponent(email)}&state=${state}`, { headers });
  return { done, back: new URL(done.headers.location) };
}
function appSwap(code, verifier, extra = { 'x-kauzl-app': '1' }) {
  return new Promise((resolve, reject) => {
    const req = request(`${base}/login/app`, { method: 'POST', headers: { host: HOST, 'content-type': 'application/x-www-form-urlencoded', 'fly-client-ip': `198.51.100.${++signIns}`, ...extra } }, (res) => { res.resume(); res.on('end', () => resolve(res)); });
    req.on('error', reject);
    req.end(new URLSearchParams({ code, verifier }).toString());
  });
}

test('the iPhone app signs in with a one-time code that only it can use', async () => {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const { done, back } = await appSheet('alice@example.com', challenge);
  assert.equal(back.protocol, 'kauzl:');
  assert.equal(done.headers['set-cookie'], undefined); // the sheet itself gets no session
  const code = back.searchParams.get('code');
  const ok = await appSwap(code, verifier);
  assert.equal(ok.headers.location, '/phone');
  const cookie = String(ok.headers['set-cookie']).split(';')[0];
  assert.equal(JSON.parse((await call('/api/me', { cookie })).body).email, 'alice@example.com');
  assert.equal((await call('/api/phone', { cookie })).status, 200);
  // Used once, it's gone.
  assert.match((await appSwap(code, verifier)).headers.location, /^\/login\?error=/);
  // Someone who only saw the code can't use it, and trying burns it.
  const second = (await appSheet('alice@example.com', challenge)).back.searchParams.get('code');
  const wrong = await appSwap(second, 'not-the-verifier');
  assert.equal(wrong.headers['set-cookie'], undefined);
  assert.equal((await appSwap(second, verifier)).headers['set-cookie'], undefined);
  // Another site's form can't sign someone in.
  const third = (await appSheet('alice@example.com', challenge)).back.searchParams.get('code');
  assert.equal((await appSwap(third, verifier, { origin: 'https://evil.test' })).statusCode, 403);
});

test('the iPhone app hears why a sign-in did not work', async () => {
  const challenge = 'a'.repeat(43);
  const { back } = await appSheet('stranger-app@example.com', challenge);
  assert.match(back.searchParams.get('error'), /isn’t invited yet/);
  assert.equal(back.searchParams.get('code'), null);
  assert.match((await call('/login/google?app=short', { headers: { 'fly-client-ip': '198.51.100.250' } })).headers.location, /^\/login\?error=/);
});

test('signing out ends the session for good', async () => {
  const { cookie } = await signIn('alice@example.com');
  const out = await call('/logout', { method: 'POST', cookie, headers: { origin: ORIGIN } });
  assert.equal(out.headers.location, '/login');
  assert.equal((await call('/api/state', { cookie })).status, 401);
});

test('taking someone off the invite list locks them out at once', async () => {
  const { cookie } = await signIn('bob@example.com');
  assert.equal((await call('/api/state', { cookie })).status, 200);
  gateway.db.prepare("UPDATE users SET email = 'gone@example.com' WHERE email = 'bob@example.com'").run();
  assert.equal((await call('/api/state', { cookie })).status, 401);
});

test('no GET route ever hands a stored secret back to the browser', async () => {
  const { cookie } = await signIn('alice@example.com');
  await call('/api/state', { cookie });
  const app = [...gateway.apps.values()][0];
  await app.store.update((s) => {
    s.auth = { mode: 'oauth', accessToken: SECRET, refreshToken: SECRET, email: 'alice@example.com', scopes: [], expiresAt: Date.now() + 3_600_000 };
    s.sources = Object.fromEntries(['anthropicKey', 'bingApiKey', 'githubToken', 'googleApiKey', 'openrouterKey', 'productHuntToken', 'redditClientSecret', 'vercelToken', 'cloudflareToken'].map((k) => [k, SECRET]));
    s.sources.bingOAuth = { accessToken: SECRET, refreshToken: SECRET, expiresAt: Date.now() + 3_600_000 };
  });
  // Every GET route in the server, with "demo" for each parameter.
  const sources = await Promise.all((await readdir('server')).filter((f) => f.endsWith('.mjs')).map((f) => readFile(join('server', f), 'utf8')));
  const paths = new Set();
  for (const text of sources) {
    for (const [, re] of text.matchAll(/\['GET', \/\^(\\\/api[^$]*)\$\//g)) {
      paths.add(re.replace(/\([^)]*\)\??/g, 'demo').replace(/\\\//g, '/').replace(/\\\./g, '.').replace(/[?\\]/g, ''));
    }
  }
  assert.ok(paths.size > 40, `found only ${paths.size} routes`);
  const leaks = [];
  for (const path of paths) {
    const res = await call(path, { cookie });
    if (res.body.includes(SECRET)) leaks.push(path);
  }
  assert.deepEqual(leaks, []);
});

test('sign-in attempts are limited per address', async () => {
  const headers = { 'fly-client-ip': '203.0.113.99' };
  for (let i = 0; i < 20; i++) await call('/login/google', { headers });
  const res = await call('/login/google', { headers });
  assert.match(decodeURIComponent(res.headers.location), /Too many sign-in attempts/);
});

test('outgoing fetches stay off private and internal addresses', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fdaa::3', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});

test('the analyst reaches its own app in-process, with writes still guarded', async () => {
  const app = [...gateway.apps.values()][0];
  const res = await selfFetch(app.handle, 'http://127.0.0.1:8080/api/state');
  assert.equal(res.status, 200);
  assert.equal((await res.json()).hosted, true);
  const write = await selfFetch(app.handle, 'http://127.0.0.1:8080/api/todos', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Studio': '1' }, body: JSON.stringify({}) });
  assert.notEqual(write.status, 403);
});

test('importing a server-side file is refused when hosted', async () => {
  const { cookie } = await signIn('alice@example.com');
  const res = await write('/api/github/import', { path: join(dir, 'gateway.db') }, cookie);
  assert.equal(res.status, 404, res.body);
  assert.match(JSON.parse(res.body).error, /desktop app/);
});

test('MCP over HTTP: a personal token picks the user, tools see only their data, and revoking ends it', async () => {
  const alice = (await signIn('alice@example.com')).cookie;
  const bob = (await signIn('bob2@example.com')).cookie;
  const made = JSON.parse((await write('/api/mcp/tokens', { label: 'laptop' }, alice)).body);
  assert.match(made.token, /^slk_/);
  assert.equal(made.url, `${ORIGIN}/mcp`);
  // Only a fingerprint is stored.
  assert.equal(gateway.db.prepare('SELECT COUNT(*) AS n FROM mcp_tokens WHERE hash = ?').get(made.token).n, 0);

  const rpc = (body, token = made.token, headers = {}) => call('/mcp', { method: 'POST', body, headers: { authorization: `Bearer ${token}`, ...headers } });
  const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.status, 200);
  assert.equal(JSON.parse(init.body).result.serverInfo.name, 'kauzl');
  assert.equal((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);

  const sites = JSON.parse((await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list_sites', arguments: {} } })).body);
  assert.match(sites.result.content.at(-1).text, /alice-only\.com/);

  // Bob can't see or revoke Alice's tokens.
  assert.equal(JSON.parse((await call('/api/mcp/tokens', { cookie: bob })).body).tokens.length, 0);
  await call(`/api/mcp/tokens/${made.id}`, { method: 'DELETE', cookie: bob, headers: { origin: ORIGIN, 'x-studio': '1' } });
  assert.equal((await rpc({ jsonrpc: '2.0', id: 3, method: 'ping' })).status, 200);

  // No token, a made-up one, or a browser on another site: refused.
  assert.equal((await rpc({ jsonrpc: '2.0', id: 4, method: 'ping' }, 'slk_madeupmadeupmadeupmadeup')).status, 401);
  assert.equal((await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 5, method: 'ping' } })).status, 401);
  assert.equal((await rpc({ jsonrpc: '2.0', id: 6, method: 'ping' }, made.token, { origin: 'https://evil.test' })).status, 403);

  await call(`/api/mcp/tokens/${made.id}`, { method: 'DELETE', cookie: alice, headers: { origin: ORIGIN, 'x-studio': '1' } });
  assert.equal((await rpc({ jsonrpc: '2.0', id: 7, method: 'ping' })).status, 401);
});

test('MCP tokens expire: 90 days by default, a chosen length, or never; an expired one is refused', async () => {
  const alice = (await signIn('alice@example.com')).cookie;
  const day = 86_400_000;
  const rpc = (token) => call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'ping' }, headers: { authorization: `Bearer ${token}` } });

  const plain = JSON.parse((await write('/api/mcp/tokens', { label: 'default' }, alice)).body);
  assert.ok(Math.abs(plain.expiresAt - (Date.now() + 90 * day)) < 60_000);
  const year = JSON.parse((await write('/api/mcp/tokens', { label: 'year', days: 365 }, alice)).body);
  assert.ok(Math.abs(year.expiresAt - (Date.now() + 365 * day)) < 60_000);
  const forever = JSON.parse((await write('/api/mcp/tokens', { label: 'forever', days: 0 }, alice)).body);
  assert.equal(forever.expiresAt, null);
  assert.equal((await write('/api/mcp/tokens', { label: 'odd', days: 7 }, alice)).status, 400);
  assert.equal((await rpc(plain.token)).status, 200);
  assert.equal((await rpc(forever.token)).status, 200);

  // Past its date: refused, and the list says so.
  gateway.db.prepare('UPDATE mcp_tokens SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, plain.id);
  assert.equal((await rpc(plain.token)).status, 401);
  const listed = JSON.parse((await call('/api/mcp/tokens', { cookie: alice })).body).tokens;
  assert.equal(listed.find((t) => t.id === plain.id).expired, true);
  assert.equal(listed.find((t) => t.id === forever.id).expired, false);
  for (const t of [plain, year, forever]) await call(`/api/mcp/tokens/${t.id}`, { method: 'DELETE', cookie: alice, headers: { origin: ORIGIN, 'x-studio': '1' } });
});

test('sharing a site: the person sees only that site, read-only, and loses it when removed', async () => {
  const alice = (await signIn('alice@example.com')).cookie;
  await write('/api/sites', { host: 'shared-a.com' }, alice);
  await write('/api/sites', { host: 'private-a.com' }, alice);
  const sites = JSON.parse((await call('/api/state', { cookie: alice })).body).sites;
  const shared = sites.find((s) => s.host === 'shared-a.com');
  const secret = sites.find((s) => s.host === 'private-a.com');

  // Not invited, and nothing shared yet: no way in.
  assert.equal((await signIn('carol@example.com')).cookie, '');

  // Only the owner of a site can share it, and the email is checked.
  const bob = (await signIn('bob@example.com')).cookie;
  assert.equal((await write('/api/shares', { site: shared.id, email: 'carol@example.com' }, bob)).status, 404);
  assert.equal((await write('/api/shares', { site: shared.id, email: 'nope' }, alice)).status, 400);
  const added = await write('/api/shares', { site: shared.id, email: 'Carol@Example.com' }, alice);
  assert.equal(added.status, 200);
  assert.deepEqual(JSON.parse(added.body).people.map((p) => p.email), ['carol@example.com']);

  // Carol signs in to view: Google is asked for her email only, nothing offline.
  const start = await call('/login/google?viewer=1', { headers: { 'fly-client-ip': '203.0.113.9' } });
  const params = new URL(start.headers.location).searchParams;
  assert.equal(params.get('scope'), 'openid email');
  assert.equal(params.get('access_type'), null);
  const done = await call(`/login/callback?code=carol@example.com&state=${params.get('state')}`, { headers: { 'fly-client-ip': '203.0.113.9' } });
  const carol = String(done.headers['set-cookie']).split(';')[0];
  assert.equal(done.headers.location, '/');

  // She sees the shared site, marked, and nothing else of Alice's (nor the sample).
  const state = JSON.parse((await call('/api/state', { cookie: carol })).body);
  assert.deepEqual(state.sites.map((s) => s.host), ['shared-a.com']);
  assert.equal(state.sites[0].shared.by, 'alice@example.com');
  assert.equal(state.viewer, true);
  // Reads of the shared site reach Alice's app; the other site doesn't exist for her.
  assert.equal((await call(`/api/sites/${shared.id}/config`, { cookie: carol })).status, 200);
  assert.equal((await call(`/api/sites/${secret.id}/config`, { cookie: carol })).status, 404);
  // No changes, no SQL, no connecting accounts, no sites or shares of her own.
  assert.equal((await call(`/api/sites/${shared.id}`, { method: 'DELETE', cookie: carol, headers: { origin: ORIGIN, 'x-studio': '1' } })).status, 403);
  assert.equal((await write(`/api/sites/${shared.id}/warehouse/sql`, { sql: 'SELECT 1' }, carol)).status, 403);
  assert.equal((await write('/api/sites', { host: 'carol.com' }, carol)).status, 403);
  for (const site of [shared.id, 'all']) assert.equal((await write('/api/phone/shown', { site, id: 'visits', on: false }, carol)).status, 403);
  assert.equal((await write('/api/shares', { site: shared.id, email: 'dave@example.com' }, carol)).status, 403);
  assert.equal((await call('/api/google/properties', { cookie: carol })).status, 403);
  assert.equal((await call('/api/mcp/tokens', { cookie: carol })).status, 403);
  // Alice's site is still there after all that.
  assert.ok(JSON.parse((await call('/api/state', { cookie: alice })).body).sites.some((s) => s.id === shared.id));

  // An invited person it's shared with sees it beside their own sites.
  await write('/api/shares', { site: shared.id, email: 'bob@example.com' }, alice);
  const bobSites = JSON.parse((await call('/api/state', { cookie: bob })).body).sites;
  assert.ok(bobSites.some((s) => s.id === shared.id && s.shared?.by === 'alice@example.com'));
  assert.ok(!bobSites.some((s) => s.id === secret.id));

  // Removing her ends her access at once.
  const removed = await call(`/api/shares?site=${shared.id}&email=carol@example.com`, { method: 'DELETE', cookie: alice, headers: { origin: ORIGIN, 'x-studio': '1' } });
  assert.deepEqual(JSON.parse(removed.body).people.map((p) => p.email), ['bob@example.com']);
  assert.equal((await call('/api/state', { cookie: carol })).status, 401);
});

// The free tools' static host, as the gateway sees it.
const toolsRequests = [];
async function toolsFetch(url, init) {
  toolsRequests.push({ url: String(url), method: init?.method });
  const path = new URL(url).pathname;
  if (path === '/tools/utm-builder/') return new Response('<h1>UTM</h1>', { headers: { 'content-type': 'text/html; charset=utf-8', etag: '"a1"', 'set-cookie': 'x=1', 'x-vercel-id': 'iad1' } });
  if (path === '/tools/assets/site.js') return new Response('export {}', { headers: { 'content-type': 'application/javascript' } });
  if (path === '/tools/') return new Response('<link rel="stylesheet" href="/tools/assets/site.css?v=abc123def0">', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (path === '/tools/old') return new Response(null, { status: 308, headers: { location: 'https://tools.example/tools/new/' } });
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
}

test('the free tools are served publicly at /tools/ from their static host', async () => {
  const page = await call('/tools/utm-builder/');
  assert.equal(page.status, 200);
  assert.equal(page.body, '<h1>UTM</h1>');
  assert.equal(toolsRequests.at(-1).url, 'https://tools.example/tools/utm-builder/');
  assert.match(page.headers['content-security-policy'], /fonts\.googleapis\.com/);
  assert.match(page.headers['content-security-policy'], /script-src 'self'[^;]*;/);
  assert.doesNotMatch(page.headers['content-security-policy'], /script-src[^;]*unsafe-inline/);
  assert.equal(page.headers['cache-control'], 'public, max-age=300');
  assert.equal(page.headers.etag, '"a1"');
  assert.equal(page.headers['set-cookie'], undefined, 'upstream cookies are dropped');
  assert.equal(page.headers['x-vercel-id'], undefined);

  const js = await call('/tools/assets/site.js');
  assert.equal(js.headers['cache-control'], 'public, max-age=3600');
  assert.equal((await call('/tools')).headers.location, '/tools/');
  assert.equal((await call('/guides')).headers.location, '/guides/');
  await call('/guides/what-is-a-utm-code/');
  assert.equal(toolsRequests.at(-1).url, 'https://tools.example/guides/what-is-a-utm-code/');
  await call('/sitemap.xml');
  assert.equal(toolsRequests.at(-1).url, 'https://tools.example/sitemap.xml');
  assert.equal((await call('/tools/old')).headers.location, '/tools/new/');
  assert.equal((await call('/tools/missing')).status, 404);
  assert.equal((await call('/tools/utm-builder/', { method: 'POST', headers: { origin: ORIGIN } })).status, 405);
  // Only /tools and below: a lookalike path still goes to the app.
  const before = toolsRequests.length;
  await call('/toolshed');
  assert.equal(toolsRequests.length, before);
});

test('robots.txt keeps crawlers out of the app and points at the tools sitemap', async () => {
  const r = await call('/robots.txt');
  assert.equal(r.status, 200);
  assert.match(r.body, /Disallow: \/api\//);
  assert.match(r.body, /Sitemap: https:\/\/sitelens\.test\/sitemap\.xml/);
});

test('home and sign-in pages may load the brand fonts; both link the free tools', async () => {
  const home = await call('/');
  assert.match(home.headers['content-security-policy'], /font-src 'self'/);
  assert.match(home.body, /font-family: 'Google Sans Variable'/);
  assert.doesNotMatch(home.body, /fonts\.googleapis\.com|Bricolage Grotesque|Host Grotesk/);
  const font = await call('/fonts/google-sans-latin-wght-normal.woff2');
  assert.equal(font.headers['content-type'], 'font/woff2');
  assert.equal(font.body.slice(0, 4), 'wOF2');
  assert.doesNotMatch(home.headers['content-security-policy'], /script-src[^;]*unsafe-inline/);
  assert.match(home.body, /href="\/tools\/did-it-work\/"/);
  // Stamped with the tools build's version, so a tools deploy gets past CDN caches.
  assert.match(home.body, /<script type="module" src="\/tools\/assets\/site\.js\?v=abc123def0">/);
  assert.doesNotMatch(home.body, /<script>(?!<)/, 'no inline script');
  const login = await call('/login');
  assert.match(login.headers['content-security-policy'], /fonts\.googleapis\.com/);
  assert.match(login.body, /href="\/tools\/">Free tools/);
  assert.match(login.body, /href="\/home">← Back to home/);
});

test('the home page’s film waits for its turn to load, and can be sent in parts', async () => {
  const { body } = await call('/home');
  const [film] = body.match(/<video[^>]*>/);
  for (const word of ['muted', 'loop', 'playsinline', 'controls', 'preload="none"', 'aria-label=']) assert.ok(film.includes(word), word);
  assert.doesNotMatch(film, /autoplay/); // the script starts it, unless the visitor asked for less motion
  const src = film.match(/src="([^"]+)"/)[1];
  const whole = await call(src, { method: 'HEAD' });
  const size = Number(whole.headers['content-length']);
  assert.deepEqual([whole.status, whole.headers['content-type'], whole.headers['accept-ranges']], [200, 'video/mp4', 'bytes']);
  const part = async (range) => { const r = await call(src, { headers: { range } }); return [r.status, r.headers['content-range'], r.headers['content-length']]; };
  assert.deepEqual(await part('bytes=0-1'), [206, `bytes 0-1/${size}`, '2']);
  assert.deepEqual(await part(`bytes=${size - 5}-`), [206, `bytes ${size - 5}-${size - 1}/${size}`, '5']);
  assert.deepEqual(await part('bytes=-5'), [206, `bytes ${size - 5}-${size - 1}/${size}`, '5']);
  assert.equal((await part(`bytes=${size}-`))[0], 416);
  assert.equal((await call(film.match(/poster="([^"]+)"/)[1], { method: 'HEAD' })).headers['content-type'], 'image/jpeg');
});

test('the landing page advertises Reddit Cycles without Content Cycles', async () => {
  const home = await call('/');
  assert.equal(home.status, 200);
  assert.match(home.body, /Reddit cycles/);
  assert.doesNotMatch(home.body, /content cycles|which articles to grow|worth writing more of|[?&]to=cycles/i);
});

test('the tour is public: the design with sample data, frameable only by the home page, no inline script', async () => {
  const r = await call('/tour/');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  assert.match(r.body, /<div id="stage"/);
  assert.match(r.body, /<script src="\/tour\/tour\.js"><\/script>/);
  assert.doesNotMatch(r.body, /<script>/, 'the CSP allows no inline JS');
  const csp = r.headers['content-security-policy'];
  assert.match(csp, /frame-ancestors 'self'/);
  assert.doesNotMatch(csp, /unsafe-eval/);
  const js = await call('/tour/tour.js');
  assert.equal(js.status, 200);
  assert.match(js.headers['content-type'], /javascript/);
  assert.match(js.body, /tour start/);
  assert.doesNotMatch(js.body, /onchange=/);
  assert.equal((await call('/tour?to=search')).headers.location, '/tour/?to=search');
  assert.match((await call('/')).body, /href="\/tour\/">Explore the full product tour/);
});

test('the old live demo is gone: /demo goes to the tour, and its old cookie opens nothing', async () => {
  const r = await call('/demo?to=timeline');
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, '/tour/?to=timeline');
  assert.ok([r.headers['set-cookie']].flat().some((c) => c.startsWith('__Host-kauzl-demo=;') && /Max-Age=0/.test(c)));
  assert.equal((await call('/demo')).headers.location, '/tour/');
  const cookie = '__Host-kauzl-demo=1';
  assert.match((await call('/', { cookie })).body, /Why an owl/);
  assert.equal((await call('/api/state', { cookie })).status, 401);
  // A real site set as DEMO_SITE is never shown to visitors any more.
  gatewayEnv.DEMO_SITE = 'alice@example.com/anything';
  try {
    assert.equal((await call('/api/state', { cookie })).status, 401);
    assert.equal((await call('/demo')).headers.location, '/tour/');
  } finally {
    delete gatewayEnv.DEMO_SITE;
  }
});

/* ---------- Early access: waitlist, invites, admin ---------- */

function postForm(path, fields, { cookie, origin = ORIGIN, ip, visitor } = {}) {
  const body = new URLSearchParams(fields).toString();
  return new Promise((resolve, reject) => {
    const req = request(`${base}${path}`, {
      method: 'POST',
      headers: { host: HOST, origin, 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}), ...(ip ? { 'fly-client-ip': ip } : {}), ...(visitor ? { 'cf-connecting-ip': visitor } : {}) },
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const waitlisted = () => gateway.db.prepare('SELECT email, source FROM waitlist ORDER BY email').all().map((r) => ({ ...r }));

test('home offers the web and phone apps and the waitlist API rejects bad emails, bots and other sites', async () => {
  const home = await call('/');
  assert.ok(home.body.includes('href="/start">Open web app'));
  assert.ok(home.body.includes('href="/start?view=phone">Open phone view'));
  assert.doesNotMatch(home.body, /for Mac|Apple silicon|macOS|get\.kazekit\.com\/kauzl/i);
  assert.match(home.body, /href="\/start">Open Kauzl/);
  assert.match(home.body, /iPhone app/);
  assert.doesNotMatch(home.body, /Request invite|Request an account invitation/);
  assert.match(home.body, /href="#inside">Try the demo/);
  assert.match(home.body, /Sample feed/);
  assert.match(home.body, /Your products <small>last 28 days/);
  assert.match(home.body, /Memory rose from 52% to 91% in the last hour/);
  assert.match(home.body, /aria-label="Next Orbit Notes metrics"/);
  assert.match(home.body, /aria-label="Launch day metrics"/);
  assert.match(home.body, /Search clicks<small>186 more than before/);
  for (const metric of ['Visits today', 'Search clicks', 'Memory used', 'Visits', 'App Store downloads']) {
    assert.ok(home.body.includes(`data-chart="${metric}"`));
  }
  assert.match(home.body, /class="headline">I built a way to turn meeting notes into tasks/);
  assert.doesNotMatch(home.body, /Ask AI|Sample answer/);
  assert.match(home.body, /What did you do today/);
  assert.match(home.body, /Google Analytics<\/span>/);
  assert.doesNotMatch(home.body, />@\w/); // its logo and name, not a handle
  assert.match(home.body, /420 visits that day, usually 160/);
  for (const source of ['web', 'app', 'github', 'hosting', 'social']) {
    assert.ok(home.body.includes(`value="${source}" aria-pressed="false"`));
    assert.ok(home.body.includes(`data-source="${source}"`));
  }
  assert.match(home.body, /id="early-access"/);

  const ok = await postForm('/waitlist', { email: ' New.Person@Example.com ', from: 'home' }, { ip: '203.0.113.1' });
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.location, '/waitlist?joined=home');
  const thanks = await call('/waitlist?joined=home');
  assert.match(thanks.body, /You’re on the list/);
  // The thank-you page records the join in kauzl.com's analytics (no tag ID here, so no scripts).
  assert.match(thanks.body, /data-event="waitlist_join" data-event-detail="home"/);
  // An unknown source (or a bot's thank-you) records nothing.
  assert.doesNotMatch((await call('/waitlist?joined=1')).body, /data-event=/);
  // Joining twice keeps one row, from where they first came.
  await postForm('/waitlist', { email: 'new.person@example.com', from: 'login' }, { ip: '203.0.113.1' });
  assert.deepEqual(waitlisted().filter((r) => r.email === 'new.person@example.com'), [{ email: 'new.person@example.com', source: 'home' }]);

  const bad = await postForm('/waitlist', { email: 'not-an-email' }, { ip: '203.0.113.2' });
  assert.match(decodeURIComponent(bad.headers.location), /doesn’t look like an email/);
  // The hidden field: a bot gets the thank-you, and nothing is kept.
  await postForm('/waitlist', { email: 'bot@example.com', website: 'http://spam' }, { ip: '203.0.113.2' });
  assert.ok(!waitlisted().some((r) => r.email === 'bot@example.com'));
  // Posted from another site: refused.
  assert.equal((await postForm('/waitlist', { email: 'csrf@example.com' }, { origin: 'https://evil.test', ip: '203.0.113.2' })).status, 403);
  assert.ok(!waitlisted().some((r) => r.email === 'csrf@example.com'));
});

test('the waitlist is rate-limited per address', async () => {
  const ip = '203.0.113.50';
  for (let i = 0; i < 10; i++) await postForm('/waitlist', { email: `burst${i}@example.com` }, { ip });
  const over = await postForm('/waitlist', { email: 'burst-over@example.com' }, { ip });
  assert.match(decodeURIComponent(over.headers.location), /Too many tries/);
  assert.ok(!waitlisted().some((r) => r.email === 'burst-over@example.com'));
});

test('someone not invited who tries to sign in lands on the waitlist', async () => {
  const { done } = await signIn('curious@example.com');
  assert.match(decodeURIComponent(done.headers.location), /You’re on the waitlist now/);
  assert.ok(waitlisted().some((r) => r.email === 'curious@example.com' && r.source === 'sign-in'));
  assert.match((await call('/login')).body, /action="\/waitlist"/);
});

test('admins see the waitlist and who is live, invite people, and only admins can', async () => {
  const outsider = await call('/admin');
  assert.equal(outsider.status, 302);
  assert.equal(outsider.headers.location, '/login');

  const alice = (await signIn('alice@example.com')).cookie;
  const page = await call('/admin', { cookie: alice });
  assert.equal(page.status, 200);
  assert.match(page.body, /new\.person@example\.com/);
  assert.match(page.body, /<b>\d+<\/b><span>Live now/);
  const csv = await call('/admin/waitlist.csv', { cookie: alice });
  assert.match(csv.headers['content-type'], /text\/csv/);
  assert.match(csv.body, /^email,source,joined\r\n/);
  assert.match(csv.body, /"curious@example\.com","sign-in"/);

  // Invite from the waitlist: they can sign in at once, and leave the waitlist view.
  const inv = await postForm('/admin/invite', { email: 'curious@example.com' }, { cookie: alice });
  assert.equal(inv.status, 303);
  assert.match(decodeURIComponent(inv.headers.location), /Invited curious@example\.com/);
  const curious = await signIn('curious@example.com');
  assert.equal(curious.done.headers.location, '/');
  assert.match((await call('/admin', { cookie: alice })).body, /mailto:curious%40example\.com/);
  // Invited people stay on the waitlist view, marked, so a test with an invited email still shows up.
  assert.match((await call('/admin', { cookie: alice })).body, /curious@example\.com<\/td><td>Tried to sign in<\/td><td class="when">[^<]*<\/td>\s*<td class="acts"><span class="tag">Invited<\/span>/);

  // Not an admin: the page doesn't exist for them, and they can't invite.
  assert.equal((await call('/admin', { cookie: curious.cookie })).status, 404);
  assert.equal((await postForm('/admin/invite', { email: 'friend@example.com' }, { cookie: curious.cookie })).status, 404);
  assert.ok(!gateway.db.prepare('SELECT 1 FROM invites WHERE email = ?').get('friend@example.com'));

  // Revoke: their session stops working at once. Server-list people stay invited.
  await postForm('/admin/revoke', { email: 'curious@example.com' }, { cookie: alice });
  assert.equal((await call('/api/me', { cookie: curious.cookie })).status, 401);
  const keep = await postForm('/admin/revoke', { email: 'bob2@example.com' }, { cookie: alice });
  assert.match(decodeURIComponent(keep.headers.location), /stay invited/);

  await postForm('/admin/waitlist/remove', { email: 'new.person@example.com' }, { cookie: alice });
  assert.ok(!waitlisted().some((r) => r.email === 'new.person@example.com'));
});

test('invites made in /admin survive a restart', async () => {
  const alice = (await signIn('alice@example.com')).cookie;
  await postForm('/admin/invite', { email: 'tester@example.com' }, { cookie: alice });
  const again = createGateway({ dataDir: dir, masterKey, host: HOST, allowedEmails: parseEmails('alice@example.com'), env: gatewayEnv, fetchImpl: fakeFetch, startJobs: false });
  const s2 = createServer((req, res) => again.handle(req, res));
  await new Promise((r) => s2.listen(0, '127.0.0.1', r));
  try {
    const port = s2.address().port;
    const go = (path, headers = {}) => new Promise((resolve) => request(`http://127.0.0.1:${port}${path}`, { headers: { host: HOST, 'fly-client-ip': '198.51.100.250', ...headers } }, (res) => { res.resume(); res.on('end', () => resolve(res)); }).end());
    const start = await go('/login/google');
    const state = new URL(start.headers.location).searchParams.get('state');
    const done = await go(`/login/callback?code=${encodeURIComponent('tester@example.com')}&state=${state}`);
    assert.equal(done.headers.location, '/');
  } finally {
    s2.close();
  }
});

test('the server keeps one row per person per active day, and admin shows retention from it', async () => {
  const alice = (await signIn('alice@example.com')).cookie;
  await call('/api/me', { cookie: alice });
  const today = new Date().toISOString().slice(0, 10);
  const rows = gateway.db.prepare("SELECT a.day FROM activity a JOIN users u ON u.id = a.user_id WHERE u.email = 'alice@example.com'").all();
  assert.deepEqual(rows.map((r) => r.day), [today]);
  assert.deepEqual(JSON.parse((await call('/api/active-days', { cookie: alice })).body), { today, days: [today] });
  const page = await call('/admin', { cookie: alice });
  assert.match(page.body, /Activity and retention/);
  assert.match(page.body, /Started week of/);
});

test('retention groups people by their first week and counts who was active each week after', async () => {
  const { retention } = await import('../server/pages.mjs');
  const now = Date.parse('2026-11-18T12:00:00Z'); // a Wednesday
  const cohorts = retention([
    { email: 'a', day: '2026-11-02' }, { email: 'a', day: '2026-11-10' }, { email: 'a', day: '2026-11-17' },
    { email: 'b', day: '2026-11-03' },
    { email: 'c', day: '2026-11-16' },
  ], now);
  assert.deepEqual(cohorts.map((c) => [c.week, c.size, c.cells.map((x) => x.n)]), [
    ['2026-11-16', 1, [1]],
    ['2026-11-02', 2, [2, 1, 1]],
  ]);
});

test('with kauzl.com analytics on, sign-in passes through a page that records sign_up, then login', async () => {
  const tagged = createGateway({ dataDir: dir, masterKey, host: HOST, allowedEmails: parseEmails('fresh@example.com'), env: { ...gatewayEnv, GOOGLE_TAG_ID: 'GTM-TEST1' }, fetchImpl: fakeFetch, startJobs: false });
  const srv = createServer((req, res) => tagged.handle(req, res));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const go = (path, headers = {}) => new Promise((resolve) => request(`http://127.0.0.1:${srv.address().port}${path}`, { headers: { host: HOST, 'fly-client-ip': '198.51.100.251', ...headers } }, (res) => {
    let body = '';
    res.on('data', (c) => (body += c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  }).end());
  const signInHere = async () => {
    const start = await go('/login/google');
    const state = new URL(start.headers.location).searchParams.get('state');
    return go(`/login/callback?code=${encodeURIComponent('fresh@example.com')}&state=${state}`);
  };
  try {
    const first = await signInHere();
    assert.equal(first.headers.location, '/signed-in?e=sign_up');
    const second = await signInHere();
    assert.equal(second.headers.location, '/signed-in?e=login');
    const cookie = String(second.headers['set-cookie']).split(';')[0];
    const page = await go('/signed-in?e=login', { cookie });
    assert.match(page.body, /data-event="login" data-event-detail="google" data-then="\/"/);
    assert.match(page.body, /<script defer src="\/tools\/assets\/ga\.js" data-ga="GTM-TEST1">/);
    assert.doesNotMatch(page.body, /<script>(?!<)/, 'no inline script');
    // Not signed in: no page, just sign-in.
    assert.equal((await go('/signed-in?e=login')).headers.location, '/login');
  } finally {
    srv.close();
  }
});

test('behind Cloudflare the limit is per visitor, and a faked visitor header off Cloudflare is ignored', async () => {
  // Many people through one Cloudflare edge: each has their own limit.
  for (let i = 0; i < 12; i++) {
    const r = await postForm('/waitlist', { email: `edge${i}@example.com` }, { ip: '162.158.10.20', visitor: `192.0.2.${i + 1}` });
    assert.doesNotMatch(decodeURIComponent(r.headers.location), /Too many/);
  }
  // Straight to the server (not Cloudflare) with a new fake visitor each time: still one address.
  let last;
  for (let i = 0; i < 11; i++) last = await postForm('/waitlist', { email: `spoof${i}@example.com` }, { ip: '198.51.100.77', visitor: `192.0.2.${100 + i}` });
  assert.match(decodeURIComponent(last.headers.location), /Too many tries/);
});

test('a flood from many addresses stops at the hourly cap; people already on the list are unaffected', async () => {
  const capped = createGateway({ dataDir: await mkdtemp(join(tmpdir(), 'studio-cap-')), masterKey, host: HOST, allowedEmails: parseEmails('alice@example.com'), env: gatewayEnv, fetchImpl: fakeFetch, startJobs: false, waitlistPerHour: 2 });
  const srv = createServer((req, res) => capped.handle(req, res));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const post = (email, n) => new Promise((resolve) => {
    const req = request(`http://127.0.0.1:${srv.address().port}/waitlist`, { method: 'POST', headers: { host: HOST, origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded', 'fly-client-ip': `198.51.100.${n}` } }, (res) => { res.resume(); res.on('end', () => resolve(decodeURIComponent(res.headers.location))); });
    req.end(new URLSearchParams({ email }).toString());
  });
  try {
    assert.equal(await post('one@example.com', 1), '/waitlist?joined=waitlist');
    assert.equal(await post('two@example.com', 2), '/waitlist?joined=waitlist');
    assert.match(await post('three@example.com', 3), /Lots of requests/);
    assert.equal(capped.db.prepare('SELECT COUNT(*) AS n FROM waitlist').get().n, 2);
    assert.equal(await post('one@example.com', 4), '/waitlist?joined=waitlist');
  } finally {
    srv.close();
  }
});

// No sign-in: /start, from its own address so the sign-in limit stays out of the way.
async function startBrowser() {
  const res = await call('/start', { headers: { 'fly-client-ip': `198.51.100.${++signIns}` } });
  assert.equal(res.headers.location, '/');
  const set = String(res.headers['set-cookie'] || '');
  assert.match(set, /^__Host-kauzl-browser=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=\d+/);
  return set.split(';')[0];
}

test('the phone view opens for a new browser and reuses an existing browser session', async () => {
  const first = await call('/start?view=phone', { headers: { 'fly-client-ip': '198.51.100.220' } });
  assert.equal(first.headers.location, '/phone');
  const cookie = first.headers['set-cookie'][0].split(';')[0];
  const again = await call('/start?view=phone', { cookie });
  assert.equal(again.headers.location, '/phone');
  assert.equal(again.headers['set-cookie'], undefined);
  assert.equal((await call('/start?view=other', { cookie })).headers.location, '/');
});

test('no sign-in: /start opens Kauzl in this browser, with its own sealed folder', async () => {
  const one = await startBrowser();
  const two = await startBrowser();
  assert.notEqual(one, two);
  assert.equal((await call('/', { cookie: one })).status, 200);
  assert.doesNotMatch((await call('/', { cookie: one })).body, /Get early access/, 'the app, not the home page');
  assert.equal((await write('/api/sites', { host: 'browser-one.com' }, one)).status, 200);
  const state = JSON.parse((await call('/api/state', { cookie: one })).body);
  assert.equal(state.browser, true);
  assert.ok(state.sites.some((s) => s.host === 'browser-one.com'));
  assert.ok(!JSON.parse((await call('/api/state', { cookie: two })).body).sites.some((s) => s.host === 'browser-one.com'));
  assert.deepEqual(JSON.parse((await call('/api/me', { cookie: one })).body), { email: '', hosted: true, viewer: false, browser: true });
  // And it can turn a number off in the phone's Trends, for itself alone.
  const menu = async (cookie) => JSON.parse((await call('/api/phone?site=demo', { cookie })).body).numbers.map((n) => n.id);
  assert.ok((await menu(one)).includes('search'));
  assert.equal((await write('/api/phone/shown', { site: 'demo', id: 'search', on: false }, one)).status, 200);
  assert.deepEqual([(await menu(one)).includes('search'), (await menu(two)).includes('search')], [false, true]);
  // A second /start with the cookie keeps the same browser.
  const again = await call('/start', { cookie: one });
  assert.equal(again.headers.location, '/');
  assert.equal(again.headers['set-cookie'], undefined);
  // A forged or malformed cookie opens nothing.
  assert.equal((await call('/api/state', { cookie: '__Host-kauzl-browser=forged' })).status, 401);
});

test('a browser folder opens only with its cookie: the server and MASTER_KEY alone cannot read it', async () => {
  const cookie = await startBrowser();
  assert.equal((await write('/api/sites', { host: 'sealed-browser.com' }, cookie)).status, 200);
  const secret = cookie.split('=')[1];
  const user = browserUserFrom(masterKey, secret);
  const raw = await readFile(join(dir, 'users', user.id, 'studio.json'), 'utf8');
  assert.ok(!raw.includes('sealed-browser.com'));
  // The master key's per-user key does not open it; the browser's does.
  await assert.rejects(createStore(join(dir, 'users', user.id), { key: userKey(masterKey, user.id) }).get());
  assert.ok((await createStore(join(dir, 'users', user.id), { key: user.key }).sites()).some((s) => s.host === 'sealed-browser.com'));
  // Nor does the same secret with another master key.
  assert.notDeepEqual(browserUserFrom(randomBytes(32), secret).key, user.key);
  assert.equal(browserUserFrom(masterKey, 'short'), null);
});

test('a browser cannot share sites or make MCP tokens, and forgetting it deletes its folder', async () => {
  const cookie = await startBrowser();
  assert.equal((await call('/api/mcp/tokens', { cookie })).status, 403);
  assert.equal((await write('/api/mcp/tokens', { label: 'x' }, cookie)).status, 403);
  assert.equal((await call('/api/shares?site=demo', { cookie })).status, 403);
  assert.equal((await call('/admin', { cookie })).status, 404);
  assert.equal((await write('/api/sites', { host: 'forget-me.com' }, cookie)).status, 200);
  const { id } = browserUserFrom(masterKey, cookie.split('=')[1]);
  assert.ok((await readdir(join(dir, 'users'))).includes(id));
  const out = await call('/logout', { method: 'POST', cookie, headers: { origin: ORIGIN } });
  assert.equal(out.headers.location, '/home');
  assert.match(String(out.headers['set-cookie']), /__Host-kauzl-browser=; .*Max-Age=0/);
  assert.ok(!(await readdir(join(dir, 'users'))).includes(id));
  // The old cookie now opens an empty folder, not the old data.
  assert.ok(!JSON.parse((await call('/api/state', { cookie })).body).sites.some((s) => s.host === 'forget-me.com'));
});

test('the sign-in page offers starting in this browser before Google', async () => {
  const page = (await call('/login')).body;
  assert.ok(page.indexOf('href="/start"') > 0 && page.indexOf('href="/start"') < page.indexOf('href="/login/google"'));
});

test('a source that fails says why: never a 502, whose body Cloudflare replaces', async () => {
  const src = await readFile(new URL('../server/index.mjs', import.meta.url), 'utf8');
  assert.match(src, /writeHead\(status === 502 \? 424 : status/);
  const { cookie } = await signIn('alice@example.com');
  const res = await call('/api/extensions/abcdefghijklmnopabcdefghijklmnop/analytics', { cookie });
  assert.notEqual(res.status, 502);
  assert.ok(JSON.parse(res.body).error);
});
