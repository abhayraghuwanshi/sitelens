import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPhoneDoor, phoneKey } from '../server/phone-door.mjs';

const key = 'a'.repeat(24);
function knock(url, { method = 'GET', cookie = '' } = {}) {
  let passed = null;
  const out = { status: 0, headers: {}, body: '' };
  const door = createPhoneDoor({ key, port: 4318, handle: (req) => { passed = req; } });
  door({ url, method, headers: { host: '192.168.1.5:4319', cookie } }, { writeHead(s, h) { out.status = s; out.headers = h; return this; }, end(b = '') { out.body = b; } });
  return { ...out, passed };
}
const cookie = `kauzl_phone=${key}`;

test('nothing opens without the private link', () => {
  for (const url of ['/phone', '/api/phone', '/api/state', '/phone?key=wrong', '/phone.webmanifest']) assert.equal(knock(url).status, 403, url);
  assert.equal(knock('/phone', { cookie: 'kauzl_phone=nope' }).status, 403);
});

test('the link becomes a cookie, and the key leaves the address', () => {
  const r = knock(`/phone?key=${key}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.Location, '/phone');
  assert.match(r.headers['Set-Cookie'], /HttpOnly; SameSite=Lax/);
});

test('a phone reaches the phone app and nothing else', () => {
  for (const url of ['/phone', '/assets/phone-Ab_1.js', '/phone-look.js', '/api/phone', '/api/phone/sites', '/api/phone/home?site=all', '/api/phone/news?site=all', '/api/phone/link?site=a&name=x', '/api/phone/number?metric=visits', '/api/phone/trend?metric=visits', '/api/phone/why?date=x', '/api/phone/lens?by=page', '/api/phone/row?by=page', '/api/phone/post?id=manual:a', '/api/phone/item?repo=me/app&number=12']) assert.equal(knock(url, { cookie }).passed?.headers.host, '127.0.0.1:4318', url);
  assert.ok(knock('/api/timeline', { cookie, method: 'POST' }).passed);
  for (const url of ['/', '/api/phone/setup', '/api/phone/find?q=a', '/api/phone/analytics', '/api/phone/repos', '/api/phone/connections', '/api/phone/connections/vercel', '/api/phone/accounts', '/api/phone/posts', '/api/github/item?repo=me/app&number=12', '/api/state', '/api/settings', '/auth/google', '/assets/../api/state', '/assets/%2e%2e/index.html']) assert.equal(knock(url, { cookie }).status, 404, url);
  for (const url of ['/api/phone', '/api/phone/shown']) assert.equal(knock(url, { cookie, method: 'POST' }).status, 404, url);
});

test('the key is kept between starts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kauzl-'));
  assert.equal(phoneKey(dir), phoneKey(dir));
});
