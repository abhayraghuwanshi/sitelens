import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { createAuth, parseServiceAccount, SERVICE_SCOPES } from '../server/auth.mjs';

function memoryStore(state) {
  return {
    async get() { return state; },
    async update(fn) { fn(state); return state; },
  };
}
const env = { GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' };
const oauth = () => ({ auth: { mode: 'oauth', email: 'a@b.c', refreshToken: 'r1', accessToken: 'old', expiresAt: 0, scopes: [] } });

test('a refused refresh marks the sign-in broken; the next good refresh clears it', async () => {
  const state = oauth();
  let ok = false;
  const fetchImpl = async () => (ok
    ? new Response(JSON.stringify({ access_token: 'new', expires_in: 3600 }), { status: 200 })
    : new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }));
  const auth = createAuth({ store: memoryStore(state), port: 1, env, fetchImpl });
  await assert.rejects(auth.token(), /invalid_grant/);
  assert.match((await auth.status()).broken, /Sign in again/);
  ok = true;
  assert.equal(await auth.token(), 'new');
  assert.equal((await auth.status()).broken, undefined);
});

test('a network failure does not mark the sign-in broken', async () => {
  const state = oauth();
  const auth = createAuth({ store: memoryStore(state), port: 1, env, fetchImpl: async () => new Response('{}', { status: 503 }) });
  await assert.rejects(auth.token());
  assert.equal((await auth.status()).broken, undefined);
});

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyFile = JSON.stringify({ type: 'service_account', project_id: 'p1', client_email: 'kauzl@p1.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://evil.example/token' });

test('a service account key connects Google with no sign-in, and its token renews itself', async () => {
  const state = { auth: null };
  const calls = [];
  let n = 0;
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    const body = new URLSearchParams(String(init.body));
    assert.equal(body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [h, p, sig] = body.get('assertion').split('.');
    assert.ok(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url')), 'signed with the key');
    const claims = JSON.parse(Buffer.from(p, 'base64url'));
    assert.equal(claims.iss, 'kauzl@p1.iam.gserviceaccount.com');
    assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
    assert.equal(claims.scope, SERVICE_SCOPES.join(' '));
    return Response.json({ access_token: `sa${++n}`, expires_in: 3600 });
  };
  const auth = createAuth({ store: memoryStore(state), port: 1, env: {}, fetchImpl });
  assert.equal((await auth.useServiceAccount(keyFile)).email, 'kauzl@p1.iam.gserviceaccount.com');
  const status = await auth.status();
  assert.equal(status.mode, 'service');
  assert.equal(status.expiresAt, null);
  assert.equal(status.expired, false);
  assert.ok(!JSON.stringify(status).includes('PRIVATE KEY'), 'status never carries the key');
  assert.equal(await auth.token(), 'sa1');
  state.auth.expiresAt = Date.now() - 1; // an hour later
  assert.equal(await auth.token(), 'sa2');
  // Tokens come only from Google, never from the key file's token_uri.
  assert.ok(calls.every((u) => u === 'https://oauth2.googleapis.com/token'));
});

test('a bad service account key is refused before anything is saved', async () => {
  assert.throws(() => parseServiceAccount('not json'), /whole JSON/);
  assert.throws(() => parseServiceAccount('{"type":"authorized_user"}'), /isn’t a service account/);
  assert.throws(() => parseServiceAccount(JSON.stringify({ type: 'service_account', client_email: 'a@b', private_key: 'nope' })), /can’t be read/);
  const state = { auth: null };
  const auth = createAuth({ store: memoryStore(state), port: 1, env: {}, fetchImpl: async () => Response.json({ error: 'invalid_grant', error_description: 'Invalid JWT Signature.' }, { status: 400 }) });
  await assert.rejects(auth.useServiceAccount(keyFile), /Invalid JWT Signature/);
  assert.equal(state.auth, null);
});

test('Google sign-in asks for Analytics and Search Console; BigQuery and logs only when added', async () => {
  const auth = createAuth({ store: memoryStore({ auth: null }), port: 1, env, fetchImpl: async () => new Response('{}') });
  const scope = async (extras) => new URL(await auth.startUrl(extras)).searchParams.get('scope');
  assert.match(await scope(), /analytics\.readonly/);
  assert.match(await scope(), /webmasters\.readonly/);
  assert.doesNotMatch(await scope(), /bigquery|logging/);
  assert.match(await scope(['bigquery']), /auth\/bigquery/);
  assert.doesNotMatch(await scope(['bigquery', 'nope']), /logging|nope/);
  assert.match(await scope(['logging']), /logging\.read/);
  // A service account still gets every data scope: there's no consent screen to verify.
  assert.ok(SERVICE_SCOPES.some((s) => s.endsWith('/bigquery')) && SERVICE_SCOPES.some((s) => s.endsWith('logging.read')));
});

test('a second sign-in reads extension installs, and the service account keeps the rest', async () => {
  const state = { auth: { mode: 'service', email: 'sa@p', accessToken: 'sa', expiresAt: Date.now() + 3_600_000 } };
  let scope = 'openid email https://www.googleapis.com/auth/analytics.readonly';
  let refused = false;
  const fetchImpl = async (url, init) => {
    if (String(url).includes('tokeninfo')) return Response.json({ email: 'me@x.com', scope, expires_in: 0 });
    if (new URLSearchParams(String(init.body)).get('grant_type') === 'authorization_code') return Response.json({ access_token: 'mine', refresh_token: 'r' });
    return refused ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({ access_token: 'mine2', expires_in: 3600 });
  };
  const auth = createAuth({ store: memoryStore(state), port: 1, env, fetchImpl });
  assert.equal(await auth.installsToken(), 'sa', 'the main connection until there is a second one');
  const begin = async () => new URL(await auth.startUrl([], { installs: true })).searchParams;
  const asked = await begin();
  assert.equal(asked.get('scope'), scope);
  assert.deepEqual(await auth.finish({ code: 'c', state: asked.get('state') }), { installs: true });
  assert.equal(state.auth.mode, 'service');
  assert.deepEqual((await auth.status()).installs, { email: 'me@x.com' });
  state.installsAuth.expiresAt = 0;
  assert.equal(await auth.installsToken(), 'mine2');
  assert.equal(await auth.token(), 'sa');

  state.installsAuth.expiresAt = 0;
  refused = true;
  await assert.rejects(auth.installsToken(), (e) => e.kind === 'installs-auth');
  assert.deepEqual((await auth.status()).installs, { email: 'me@x.com', broken: true });
  assert.equal((await auth.status()).broken, undefined);

  await auth.signOutInstalls();
  assert.equal(await auth.installsToken(), 'sa');
  scope = 'openid email';
  await assert.rejects(auth.finish({ code: 'c', state: (await begin()).get('state') }), /tick the Google Analytics box/);
  assert.equal(state.installsAuth, null);
});

test('signing in with Google keeps the key it replaces, and signing out brings it back', async () => {
  const state = {};
  const fetchImpl = async (url, init) => (String(url).includes('tokeninfo') ? Response.json({ email: 'me@x.com', scope: 'openid', expires_in: 3600 })
    : Response.json({ access_token: new URLSearchParams(String(init.body)).get('grant_type') === 'authorization_code' ? 'mine' : 'sa', refresh_token: 'r', expires_in: 3600 }));
  const auth = createAuth({ store: memoryStore(state), port: 1, env, fetchImpl });
  const signIn = async () => auth.finish({ code: 'c', state: new URL(await auth.startUrl()).searchParams.get('state') });
  const { email } = await auth.useServiceAccount(keyFile);
  await signIn();
  await signIn(); // twice: the key stays kept
  const status = await auth.status();
  assert.equal(status.email, 'me@x.com');
  assert.equal(status.savedKey, email);
  assert.ok(!JSON.stringify(status).includes('PRIVATE KEY'));
  await auth.signOut();
  assert.deepEqual([state.auth.mode, state.auth.email, state.savedKey], ['service', email, null]);
  state.auth.expiresAt = 0;
  assert.equal(await auth.token(), 'sa', 'the key still works');
  await auth.signOut();
  assert.equal(state.auth, null, 'removing the key itself removes it');
});
