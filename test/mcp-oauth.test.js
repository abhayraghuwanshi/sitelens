import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createGateway, parseEmails } from '../server/hosted.mjs';
import { redirectAllowed, sameRedirect } from '../server/mcp-oauth.mjs';

const HOST = 'kauzl.test';
const ORIGIN = `https://${HOST}`;
const RESOURCE = `${ORIGIN}/mcp`;
const CALLBACK = 'https://assistant.example/callback';
const DOCUMENT = 'https://code.example/client.json';
let dir;
let server;
let base;
let gateway;
let clock = Date.now();
let documentReads = 0;
let document = { client_id: DOCUMENT, client_name: 'Code helper', redirect_uris: ['http://localhost/callback'], token_endpoint_auth_method: 'none' };

async function fakeFetch(url, init = {}) {
  const u = String(url);
  if (u === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: `at:${new URLSearchParams(String(init.body)).get('code')}` });
  if (u === 'https://openidconnect.googleapis.com/v1/userinfo') return Response.json({ email: String(init.headers.Authorization).replace('Bearer at:', ''), email_verified: true });
  if (u === DOCUMENT) {
    documentReads += 1;
    return Response.json(document);
  }
  throw new Error('offline');
}

function call(path, { method = 'GET', headers = {}, body, form, cookie } = {}) {
  const sent = form ? new URLSearchParams(form).toString() : body && JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = request(`${base}${path}`, {
      method,
      headers: { host: HOST, ...(cookie ? { cookie } : {}), ...(sent ? { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' } : {}), ...headers },
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data, json: () => JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(sent);
  });
}

let signIns = 0;
async function signIn(email, back = '') {
  const headers = { 'fly-client-ip': `198.51.100.${++signIns}` };
  const start = await call(`/login/google${back ? `?${new URLSearchParams({ back })}` : ''}`, { headers });
  const state = new URL(start.headers.location).searchParams.get('state');
  const done = await call(`/login/callback?code=${encodeURIComponent(email)}&state=${state}`, { headers });
  return { cookie: String(done.headers['set-cookie'] || '').split(';')[0], location: done.headers.location };
}

const register = async (doc = { client_name: 'Assistant', redirect_uris: [CALLBACK] }) => call('/oauth/register', { method: 'POST', body: doc });

function asking(clientId, change = {}) {
  const verifier = randomBytes(32).toString('base64url');
  const params = {
    response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, state: 's t/1', scope: 'kauzl', resource: RESOURCE,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', ...change,
  };
  for (const k of Object.keys(params)) if (params[k] === undefined) delete params[k];
  return { verifier, params, path: `/oauth/authorize?${new URLSearchParams(params)}` };
}
const answer = (path, cookie, value = 'allow') => call(path, { method: 'POST', form: { answer: value }, cookie, headers: { origin: ORIGIN } });
const swap = (form) => call('/oauth/token', { method: 'POST', form });
const ping = (token) => call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'ping' }, headers: token ? { authorization: `Bearer ${token}` } : {} });

// The whole way in: register, ask, allow, swap.
async function connect(cookie, change = {}) {
  const clientId = change.client_id || (await register()).json().client_id;
  const ask = asking(clientId, change);
  const back = new URL((await answer(ask.path, cookie)).headers.location);
  const form = { grant_type: 'authorization_code', code: back.searchParams.get('code'), client_id: clientId, redirect_uri: ask.params.redirect_uri, code_verifier: ask.verifier, resource: RESOURCE };
  return { clientId, form, back, tokens: (await swap(form)).json() };
}

let alice;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'studio-oauth-'));
  gateway = createGateway({
    dataDir: dir, masterKey: randomBytes(32), host: HOST, allowedEmails: parseEmails('alice@example.com, bob@example.com'),
    env: { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'csecret' }, fetchImpl: fakeFetch, startJobs: false, now: () => clock,
  });
  server = createServer((req, res) => gateway.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  alice = (await signIn('alice@example.com')).cookie;
});
after(async () => {
  server.close();
  await rm(dir, { recursive: true, force: true });
});

test('people can be sent back to a web address or their own computer, nowhere else', () => {
  for (const ok of ['https://a.example/cb', 'http://localhost:3118/callback', 'http://127.0.0.1/callback']) assert.ok(redirectAllowed(ok), ok);
  for (const bad of ['http://a.example/cb', 'javascript:alert(1)', 'app://cb', 'https://u:p@a.example/', 'https://a.example/#x', 'http://localhost.evil.example/', '', null, 5]) assert.ok(!redirectAllowed(bad), String(bad));
  assert.ok(sameRedirect('http://localhost:51234/callback', 'http://localhost/callback'));
  assert.ok(!sameRedirect('http://localhost:51234/other', 'http://localhost/callback'));
  assert.ok(!sameRedirect('https://a.example:8443/cb', 'https://a.example/cb'));
});

test('a 401 leads an assistant to where it signs in', async () => {
  const refused = await ping();
  assert.equal(refused.status, 401);
  const place = refused.headers['www-authenticate'].match(/resource_metadata="([^"]+)"/)[1];
  assert.doesNotMatch(refused.headers['www-authenticate'], /invalid_token/);
  assert.match((await ping('koa_old')).headers['www-authenticate'], /error="invalid_token"/);
  const about = (await call(new URL(place).pathname)).json();
  assert.equal(about.resource, RESOURCE);
  assert.deepEqual(about.authorization_servers, [ORIGIN]);
  assert.equal((await call('/.well-known/oauth-protected-resource')).json().resource, RESOURCE);
  const auth = (await call('/.well-known/oauth-authorization-server')).json();
  assert.equal(auth.issuer, ORIGIN);
  assert.deepEqual(auth.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(auth.token_endpoint_auth_methods_supported, ['none']);
  assert.ok(auth.client_id_metadata_document_supported && auth.authorization_response_iss_parameter_supported);
  // Not a sign-in page: assistants look here too.
  assert.equal((await call('/.well-known/openid-configuration')).status, 404);
});

test('connecting: allow, swap the code, read; tokens are kept only as fingerprints', async () => {
  const { back, tokens } = await connect(alice);
  assert.equal(`${back.origin}${back.pathname}`, CALLBACK);
  assert.equal(back.searchParams.get('state'), 's t/1');
  assert.equal(back.searchParams.get('iss'), ORIGIN);
  assert.equal(tokens.token_type, 'Bearer');
  assert.equal(tokens.expires_in, 3600);
  assert.equal((await ping(tokens.access_token)).status, 200);
  // A refresh token is not a way in.
  assert.equal((await ping(tokens.refresh_token)).status, 401);
  const kept = JSON.stringify(gateway.db.prepare('SELECT * FROM mcp_app_tokens').all());
  assert.ok(!kept.includes(tokens.access_token) && !kept.includes(tokens.refresh_token));
  // ChatGPT reads which sign-in each tool needs.
  const list = await call('/mcp', { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers: { authorization: `Bearer ${tokens.access_token}` } });
  assert.ok(list.json().result.tools.every((t) => t.securitySchemes[0].type === 'oauth2'));
});

test('the page names the app and where it goes back to, and its words can’t become a page', async () => {
  const { client_id: id } = (await register({ client_name: '<img src=x>Nice', redirect_uris: [CALLBACK] })).json();
  const page = await call(asking(id).path, { cookie: alice });
  assert.equal(page.status, 200);
  assert.match(page.body, /Connect &lt;img src=x&gt;Nice\?/);
  assert.doesNotMatch(page.body, /<img/);
  assert.match(page.body, /assistant\.example/);
  assert.match(page.body, /alice@example\.com/);
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.doesNotMatch(page.body, /<script/);
});

test('signing in first comes back to the question; only to that page', async () => {
  const ask = asking((await register()).json().client_id);
  const page = await call(ask.path);
  assert.equal(page.status, 200);
  assert.match(page.body, /Sign in to connect/);
  assert.equal((await signIn('alice@example.com', ask.path)).location, ask.path);
  for (const elsewhere of ['https://evil.example/', '//evil.example/', '/oauth/authorize?x=1\\@evil', '/admin']) assert.equal((await signIn('alice@example.com', elsewhere)).location, '/');
});

test('cancel, another site’s form, and an account that only looks', async () => {
  const ask = asking((await register()).json().client_id);
  const no = new URL((await answer(ask.path, alice, 'cancel')).headers.location);
  assert.equal(no.searchParams.get('error'), 'access_denied');
  assert.equal(no.searchParams.get('iss'), ORIGIN);
  assert.equal(no.searchParams.get('code'), null);
  assert.equal((await call(ask.path, { method: 'POST', form: { answer: 'allow' }, cookie: alice, headers: { origin: 'https://evil.example' } })).status, 403);
  // Not signed in: a POST gives nothing away.
  assert.equal((await answer(ask.path)).headers.location, undefined);
  const owner = gateway.db.prepare('SELECT id FROM users WHERE email = ?').get('alice@example.com').id;
  gateway.db.prepare('INSERT INTO shares (owner_id, site_id, email, created_at) VALUES (?, ?, ?, ?)').run(owner, 'x', 'viewer@example.com', clock);
  assert.equal((await answer(ask.path, (await signIn('viewer@example.com')).cookie)).status, 403);
});

test('a wrong request ends on a page here, never on the address it names', async () => {
  const { client_id: id } = (await register()).json();
  for (const change of [
    { redirect_uri: 'https://evil.example/cb' }, { redirect_uri: `${CALLBACK}/more` }, { client_id: `${id}x` }, { client_id: 'kc_e30.nope' }, { client_id: 'http://code.example/client.json' },
    { response_type: 'token' }, { code_challenge: undefined }, { code_challenge_method: 'plain' }, { resource: 'https://other.example/mcp' },
  ]) {
    const page = await answer(asking(id, change).path, alice);
    assert.equal(page.status, 400, JSON.stringify(change));
    assert.equal(page.headers.location, undefined);
  }
  for (const uris of [undefined, [], ['http://a.example/'], ['javascript:alert(1)'], Array(6).fill(CALLBACK)]) assert.equal((await register({ redirect_uris: uris })).status, 400);
});

test('an app known by its public document: read once, only for someone signed in, and any port on their computer', async () => {
  const redirect = 'http://localhost:51234/callback';
  await call(asking(DOCUMENT, { redirect_uri: redirect }).path);
  assert.equal(documentReads, 0);
  const { tokens } = await connect(alice, { client_id: DOCUMENT, redirect_uri: redirect });
  assert.equal((await ping(tokens.access_token)).status, 200);
  await call(asking(DOCUMENT, { redirect_uri: redirect }).path, { cookie: alice });
  assert.equal(documentReads, 1);
  clock += 2 * 3600_000;
  // A document about someone else, or an app that must prove itself another way.
  const good = document;
  for (const bad of [{ ...good, client_id: 'https://code.example/other.json' }, { ...good, token_endpoint_auth_method: 'private_key_jwt' }, { ...good, redirect_uris: 'x' }]) {
    document = bad;
    assert.equal((await answer(asking(DOCUMENT, { redirect_uri: redirect }).path, alice)).status, 400);
  }
  document = good;
});

test('a code needs its verifier, app and address, works once, and used twice ends the connection', async () => {
  const { client_id: id } = (await register()).json();
  for (const wrong of [{ code_verifier: 'x'.repeat(43) }, { client_id: 'kc_other' }, { redirect_uri: 'https://assistant.example/' }]) {
    const ask = asking(id);
    const code = new URL((await answer(ask.path, alice)).headers.location).searchParams.get('code');
    const form = { grant_type: 'authorization_code', code, client_id: id, redirect_uri: CALLBACK, code_verifier: ask.verifier };
    assert.equal((await swap({ ...form, ...wrong })).json().error, 'invalid_grant');
    // One wrong try and it's gone.
    assert.equal((await swap(form)).status, 400);
  }
  const { form, tokens } = await connect(alice);
  assert.equal((await swap(form)).json().error, 'invalid_grant');
  assert.equal((await ping(tokens.access_token)).status, 401);
  const late = asking(id);
  const code = new URL((await answer(late.path, alice)).headers.location).searchParams.get('code');
  clock += 3 * 60_000;
  assert.equal((await swap({ grant_type: 'authorization_code', code, client_id: id, redirect_uri: CALLBACK, code_verifier: late.verifier })).status, 400);
});

test('an hour later the refresh token gives new ones; used again later, everything stops', async () => {
  const { clientId, tokens } = await connect(alice);
  clock += 3601_000;
  assert.equal((await ping(tokens.access_token)).status, 401);
  const renew = (refresh_token, client_id = clientId) => swap({ grant_type: 'refresh_token', refresh_token, client_id });
  assert.equal((await renew(tokens.refresh_token, 'kc_other')).status, 400);
  const next = (await renew(tokens.refresh_token)).json();
  assert.notEqual(next.refresh_token, tokens.refresh_token);
  assert.equal((await ping(next.access_token)).status, 200);
  // The answer got lost: the same one works again for a minute.
  assert.equal((await renew(tokens.refresh_token)).status, 200);
  clock += 2 * 60_000;
  assert.equal((await renew(tokens.refresh_token)).json().error, 'invalid_grant');
  assert.equal((await ping(next.access_token)).status, 401);
  assert.equal((await renew(next.refresh_token)).status, 400);
});

test('connected apps are listed to their owner, who can disconnect them; an app can too', async () => {
  const bob = (await signIn('bob@example.com')).cookie;
  const { tokens } = await connect(bob);
  const apps = async () => (await call('/api/mcp/tokens', { cookie: bob })).json().apps;
  await ping(tokens.access_token);
  const [app] = await apps();
  assert.deepEqual([app.name, app.place, app.lastUsed], ['Assistant', 'assistant.example', clock]);
  const remove = (cookie) => call(`/api/mcp/apps/${app.id}`, { method: 'DELETE', cookie, headers: { origin: ORIGIN, 'x-studio': '1' } });
  await remove(alice);
  assert.equal((await ping(tokens.access_token)).status, 200);
  await remove(bob);
  assert.equal((await ping(tokens.access_token)).status, 401);
  assert.equal((await apps()).length, 0);
  const again = (await connect(bob)).tokens;
  assert.equal((await call('/oauth/revoke', { method: 'POST', form: { token: again.refresh_token } })).status, 200);
  assert.equal((await ping(again.access_token)).status, 401);
  assert.equal((await call('/oauth/revoke', { method: 'POST', form: { token: 'unknown' } })).status, 200);
});

test('up to 20 apps: the longest unused makes room', async () => {
  const bob = (await signIn('bob@example.com')).cookie;
  const first = (await connect(bob)).tokens;
  for (let i = 0; i < 20; i += 1) {
    clock += 1000;
    await connect(bob);
  }
  assert.equal((await call('/api/mcp/tokens', { cookie: bob })).json().apps.length, 20);
  assert.equal((await ping(first.access_token)).status, 401);
});

test('many assistants asking from one address with no or old tokens lock nobody out', async () => {
  const { tokens } = await connect(alice);
  for (let i = 0; i < 25; i += 1) await ping(i % 2 ? undefined : `koa_${'a'.repeat(43)}`);
  assert.equal((await ping(tokens.access_token)).status, 200);
  assert.equal((await ping()).status, 401);
  // Made-up pasted tokens still count.
  for (let i = 0; i < 20; i += 1) await ping(`slk_${'a'.repeat(43)}`);
  assert.equal((await ping(`slk_${'a'.repeat(43)}`)).status, 429);
  assert.equal((await ping(tokens.access_token)).status, 200);
});
