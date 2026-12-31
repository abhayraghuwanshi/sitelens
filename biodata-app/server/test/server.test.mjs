import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createPublicKey, generateKeyPairSync, randomUUID, verify as cryptoVerify } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.mjs';
import { loadConfig, validateConfig } from '../src/config.mjs';
import { createPlayVerifier, fakeVerifier, parseServiceAccount, PlayUnavailable } from '../src/play.mjs';
import { readReceipt } from '../src/receipt.mjs';
import { openStore } from '../src/store.mjs';

const config = loadConfig();
const receiptKey = generateKeyPairSync('ed25519').privateKey;
const publicKey = createPublicKey(receiptKey);

async function start(t, options = {}) {
  const logs = [];
  const calls = [];
  const verifier = options.verifier ?? fakeVerifier;
  const store = options.store ?? openStore(':memory:');
  const server = createApp({
    config, store, receiptKey, log: (e) => logs.push(e), ...options,
    verifier: (p) => { calls.push(p); return verifier(p); },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); store.close(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const post = async (body) => {
    const res = await fetch(`${url}/v1/purchases/verify`, {
      method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
  return { url, post, logs, calls };
}
const buy = (extra = {}) => ({ productId: 'clean_pdf', purchaseToken: `fake-ok-${randomUUID()}`, biodataId: randomUUID(), ...extra });

test('health, unknown path and wrong method', async (t) => {
  const { url } = await start(t);
  assert.deepEqual(await (await fetch(`${url}/health`)).json(), { ok: true });
  assert.equal((await fetch(`${url}/nope`)).status, 404);
  assert.equal((await fetch(`${url}/constructor`)).status, 404);
  assert.equal((await fetch(`${url}/v1/purchases/verify`)).status, 405);
});

test('config has an ETag and If-None-Match gives 304', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/v1/config`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), JSON.parse(readFileSync(new URL('../config/config.json', import.meta.url), 'utf8')));
  const etag = res.headers.get('etag');
  for (const value of [etag, `W/${etag}`, `"x", ${etag}`]) {
    const again = await fetch(`${url}/v1/config`, { headers: { 'if-none-match': value } });
    assert.equal(again.status, 304);
    assert.equal(again.headers.get('etag'), etag);
    assert.equal(await again.text(), '');
  }
  assert.equal((await fetch(`${url}/v1/config`, { headers: { 'if-none-match': '"old"' } })).status, 200);
});

test('config content: prices, templates, choice lists, private fields, contrast', () => {
  const c = config.data;
  assert.deepEqual(c.products.map((p) => [p.id, p.priceInr]), [['clean_pdf', 49], ['pdf_reel', 99]]);
  assert.deepEqual(c.templates.map((x) => [x.id, x.layout, x.motif]),
    [['paithani', 'bordered', 'paithani'], ['patrika', 'editorial', 'toran'], ['warli', 'photo', 'warli']]);
  assert.deepEqual(c.sections.map((s) => s.id), ['personal', 'horoscope', 'family', 'expectations', 'contact']);
  const fields = Object.fromEntries(c.sections.flatMap((s) => s.fields).map((f) => [f.id, f]));
  for (const [id, n] of [['rashi', 12], ['nakshatra', 27], ['nadi', 3], ['gan', 3], ['charan', 4], ['bloodGroup', 8]]) {
    assert.equal(new Set(fields[id].choices.map((o) => o.label.mr)).size, n, id);
  }
  assert.deepEqual(Object.values(fields).filter((f) => f.private).map((f) => f.id), ['address', 'phone', 'phoneAlt']);

  const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  for (const { id, colors } of c.templates) for (const k of ['ink', 'accent']) {
    const [hi, lo] = [luminance(colors.paper), luminance(colors[k])].sort((a, b) => b - a);
    assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `${id}: ${k} is readable on paper`);
  }
});

test('a broken config is refused with the place named', () => {
  const broken = (change) => { const c = structuredClone(config.data); change(c); return () => validateConfig(c); };
  assert.throws(broken((c) => { c.templates[0].colors.ink = 'purple'; }), /templates\[paithani\]\.colors\.ink/);
  assert.throws(broken((c) => { c.sections[0].fields[1].label.mr = ''; }), /birthDate.*label\.mr/);
  assert.throws(broken((c) => { c.products.pop(); }), /pdf_reel is missing/);
  assert.throws(broken((c) => { c.sections[4].fields[1].private = false; }), /must be private/);
  assert.throws(broken((c) => { c.sections[1].fields[0].required = true; }), /only required field/);
  assert.throws(broken((c) => { c.sections[0].fields.push(null); }), /must be an object/);
  assert.throws(() => validateConfig(null), /must be an object/);
});

test('verify: happy path, and the receipt signature checks out', async (t) => {
  const { post } = await start(t);
  const input = buy({ productId: 'pdf_reel' });
  const { status, body } = await post(input);
  assert.equal(status, 200);
  const { receipt, ...rest } = body;
  assert.deepEqual(rest, { valid: true, productId: 'pdf_reel', biodataId: input.biodataId, includes: ['pdf', 'reel'] });

  // Checked by hand, the way the app has to do it.
  const [payload, signature] = receipt.split('.').map((p) => Buffer.from(p, 'base64url'));
  assert.ok(cryptoVerify(null, payload, publicKey, signature));
  const { issuedAt, ...claims } = JSON.parse(payload);
  assert.deepEqual(claims, { v: 1, productId: 'pdf_reel', biodataId: input.biodataId, includes: ['pdf', 'reel'] });
  assert.ok(Math.abs(Date.now() - issuedAt) < 5000);

  const forged = `${Buffer.from(JSON.stringify({ ...claims, biodataId: randomUUID() })).toString('base64url')}.${receipt.split('.')[1]}`;
  assert.equal(readReceipt(forged, publicKey), null);
  assert.equal(readReceipt(receipt, createPublicKey(generateKeyPairSync('ed25519').privateKey)), null);
});

test('verify again: the same answer, without asking Google', async (t) => {
  const { post, calls } = await start(t);
  const input = buy();
  const first = await post(input);
  const second = await post(input);
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, first.body);
  assert.equal(calls.length, 1);
});

test('a token used for another biodata gives 409, also when both arrive at once', async (t) => {
  const { post } = await start(t);
  const input = buy();
  assert.equal((await post(input)).status, 200);
  assert.equal((await post({ ...input, biodataId: randomUUID() })).status, 409);
  const race = buy();
  const both = await Promise.all([post(race), post({ ...race, biodataId: randomUUID() })]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
});

test('a token cannot be upgraded to another product', async (t) => {
  const { post } = await start(t);
  const input = buy();
  await post(input);
  const res = await post({ ...input, productId: 'pdf_reel' });
  assert.deepEqual([res.status, res.body], [402, { valid: false, reason: 'not_purchased' }]);
});

test('pending, cancelled and unknown purchases give 402 and are not stored', async (t) => {
  let state = 'pending';
  const { post } = await start(t, { verifier: async () => state });
  const input = buy();
  for (state of ['pending', 'cancelled', 'not_purchased']) {
    const res = await post(input);
    assert.deepEqual([res.status, res.body], [402, { valid: false, reason: state }]);
  }
  state = 'purchased';
  assert.equal((await post(input)).status, 200);
});

test('Google down gives 503, then the retry works', async (t) => {
  let down = true;
  const { post } = await start(t, { verifier: async () => { if (down) throw new PlayUnavailable('x'); return 'purchased'; } });
  const input = buy();
  const res = await post(input);
  assert.equal(res.status, 503);
  assert.equal(res.body.valid, undefined);
  assert.ok(res.headers.get('retry-after'));
  down = false;
  assert.equal((await post(input)).status, 200);
});

test('bad input gives 400 and never reaches Google', async (t) => {
  const { post, calls } = await start(t);
  const bad = ['', '{', 'null', '[]', '"x"', {}, buy({ productId: 'free' }), buy({ productId: '__proto__' }), buy({ productId: ['clean_pdf'] }),
    buy({ purchaseToken: '' }), buy({ purchaseToken: '..' }), buy({ purchaseToken: 'has a space' }), buy({ purchaseToken: 12345678 }),
    buy({ purchaseToken: 'a'.repeat(2049) }), buy({ biodataId: 'x' }), buy({ biodataId: undefined }), buy({ biodataId: [randomUUID()] })];
  for (const body of bad) assert.equal((await post(body)).status, 400, JSON.stringify(body));
  assert.equal(calls.length, 0);
});

test('an oversize body gives 413, with and without Content-Length', async (t) => {
  const { url, post } = await start(t);
  assert.equal((await post(buy({ pad: 'x'.repeat(9000) }))).status, 413);
  const status = await new Promise((resolve, reject) => {
    const req = request(`${url}/v1/purchases/verify`, { method: 'POST' }, (res) => { resolve(res.statusCode); req.destroy(); });
    req.on('error', reject);
    req.write('x'.repeat(9000)); // chunked, and never ended
  });
  assert.equal(status, 413);
});

test('rate limit is per client and leaves /health alone', async (t) => {
  let clock = 0;
  const { url } = await start(t, { ratePerMinute: 2, clientIpHeader: 'Fly-Client-IP', now: () => clock });
  const get = async (ip, path = '/v1/config') => (await fetch(url + path, { headers: { 'fly-client-ip': ip } })).status;
  assert.deepEqual([await get('1.1.1.1'), await get('1.1.1.1'), await get('1.1.1.1')], [200, 200, 429]);
  assert.equal(await get('2.2.2.2'), 200);
  assert.equal(await get('1.1.1.1', '/health'), 200);
  clock = 60_000;
  assert.equal(await get('1.1.1.1'), 200);
});

test('the token is not in the logs or the database, and purchases survive a restart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'biodata-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, 'sub', 'purchases.sqlite');
  const input = buy();
  const { post, logs } = await start(t, { store: openStore(path) });
  const first = await post(input);
  await post(buy({ purchaseToken: `fake-down-${input.purchaseToken}` }));
  assert.ok(logs.length >= 2);
  assert.ok(!JSON.stringify(logs).includes(input.purchaseToken));
  for (const file of readdirSync(join(dir, 'sub'))) {
    assert.ok(!readFileSync(join(dir, 'sub', file)).includes(input.purchaseToken), file);
  }
  const restarted = await start(t, { store: openStore(path) });
  assert.deepEqual((await restarted.post(input)).body, first.body);
  assert.equal(restarted.calls.length, 0);
});

test('Google verifier: JWT sign-in, URL, token reuse and answers', async () => {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = JSON.stringify({ client_email: 'a@b.test', private_key: rsa.privateKey.export({ format: 'pem', type: 'pkcs8' }) });
  const account = parseServiceAccount(Buffer.from(key).toString('base64'));
  assert.equal(parseServiceAccount(key).email, 'a@b.test');
  assert.throws(() => parseServiceAccount('{"private_key":"SECRET"}'), (e) => !e.message.includes('SECRET'));

  let answer;
  let signIns = 0;
  const fetch = async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      signIns += 1;
      const [head, claims, signature] = options.body.get('assertion').split('.');
      assert.ok(cryptoVerify('RSA-SHA256', Buffer.from(`${head}.${claims}`), rsa.publicKey, Buffer.from(signature, 'base64url')));
      const parsed = JSON.parse(Buffer.from(claims, 'base64url'));
      assert.equal(parsed.iss, 'a@b.test');
      assert.equal(parsed.aud, url);
      return Response.json({ access_token: 'at', expires_in: 3600 });
    }
    assert.equal(url, 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/app.lagnabiodata/purchases/products/clean_pdf/tokens/tok%2Fen.123');
    assert.equal(options.headers.authorization, 'Bearer at');
    if (answer instanceof Error) throw answer;
    return Response.json(answer[1], { status: answer[0] });
  };
  const verify = createPlayVerifier({ account, packageName: 'app.lagnabiodata', fetch });
  const ask = (a) => { answer = a; return verify({ productId: 'clean_pdf', purchaseToken: 'tok/en.123' }); };
  const error = (reason) => ({ error: { errors: [{ reason }] } });

  assert.equal(await ask([200, { purchaseState: 0 }]), 'purchased');
  assert.equal(await ask([200, { purchaseState: 1 }]), 'cancelled');
  assert.equal(await ask([200, { purchaseState: 2 }]), 'pending');
  assert.equal(await ask([400, error('invalid')]), 'not_purchased');
  assert.equal(await ask([404, error('purchaseTokenNotFound')]), 'not_purchased');
  assert.equal(await ask([410, error('purchaseTokenNoLongerValid')]), 'not_purchased');
  assert.equal(signIns, 1);
  // Our own faults and outages must never look like a failed payment.
  for (const a of [[200, {}], [404, error('applicationNotFound')], [404, null], [403, error('permissionDenied')],
    [429, error('x')], [500, null], new TypeError('failed: tok/en.123')]) {
    await assert.rejects(ask(a), (e) => e instanceof PlayUnavailable && !e.message.includes('tok/en'));
  }
  await assert.rejects(ask([401, error('authError')]), PlayUnavailable);
  await ask([200, { purchaseState: 0 }]);
  assert.equal(signIns, 2, 'signs in again after a 401');
});

test('start-up refuses the fake verifier in production, and missing secrets', () => {
  const main = fileURLToPath(new URL('../src/main.mjs', import.meta.url));
  const run = (env) => spawnSync(process.execPath, [main], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 10_000 });
  const secret = receiptKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');
  const production = run({ NODE_ENV: 'production', FAKE_PLAY_VERIFIER: '1', RECEIPT_PRIVATE_KEY: secret });
  assert.equal(production.status, 1);
  assert.match(production.stderr, /not allowed with NODE_ENV=production/);
  assert.match(run({ RECEIPT_PRIVATE_KEY: secret }).stderr, /GOOGLE_SERVICE_ACCOUNT_JSON is not set/);
  assert.match(run({ FAKE_PLAY_VERIFIER: '1' }).stderr, /RECEIPT_PRIVATE_KEY is not set/);
});
