import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keeps, sort } from '../web/phone-app/saved.js';
import { canWait } from '../web/phone-app/data.js';
import { since } from '../web/phone-app/words.js';
import { createApp, selfFetch } from '../server/index.mjs';
import { createStore } from '../server/store.mjs';

const NOW = Date.parse('2026-12-29T12:00:00');
const HOUR = 3_600_000;

test('only this account’s numbers are shown, and the rest are deleted', () => {
  const rows = [
    { path: '/phone?site=all', at: NOW - HOUR, who: 'me' },
    { path: '/phone/news?site=all', at: NOW - 2 * HOUR, who: 'someone-else' },
    { path: '/phone/number?a', at: NOW - 20 * 24 * HOUR, who: 'me' },
  ];
  assert.deepEqual(sort(rows, 'me', NOW), { mine: [rows[0]], drop: [rows[1].path, rows[2].path] });
  assert.deepEqual(sort(rows, '', NOW).mine, []); // a page that doesn't say whose it is shows none
  const many = Array.from({ length: 70 }, (_, i) => ({ path: `/phone/number?${i}`, at: NOW - i, who: 'me' }));
  assert.deepEqual([sort(many, 'me', NOW).mine.length, sort(many, 'me', NOW).drop.length], [60, 10]);
});

test('numbers and the feed are saved, not who you are, what you asked or who’s here now', () => {
  assert.ok(['/phone?site=all', '/phone/news?site=all', '/phone/number?site=a', '/phone/timeline?site=a'].every(keeps));
  assert.ok(!['/me', '/phone/live?site=a', '/phone/ask?id=1', '/sites/a/config', '/claude/status'].some(keeps));
});

test('saved numbers stand while the server can’t answer, not when it says they’re wrong', () => {
  assert.ok([{}, { status: 503 }, { status: 429 }, { status: 401, kind: 'auth' }].every(canWait));
  assert.ok(![{ status: 401, kind: 'login' }, { status: 400, kind: 'validation' }, { status: 404 }].some(canWait));
});

test('says when they’re from', () => {
  assert.equal(since(NOW - HOUR, NOW), '11:00 am');
  assert.equal(since(NOW - 18 * HOUR, NOW), 'yesterday, 6:00 pm');
  assert.equal(since(NOW - 5 * 24 * HOUR, NOW), '24 Dec');
});

test('the phone’s page says whose numbers it may show, differently for each account', { skip: !existsSync(new URL('../web/dist/phone.html', import.meta.url)) && 'needs npm run build' }, async () => {
  const tag = async () => {
    const app = createApp({ store: createStore(mkdtempSync(join(tmpdir(), 'kauzl-'))), env: {}, fetchImpl: async () => { throw new Error('offline'); } });
    const ask = async () => /name="kauzl-data" content="([a-f0-9]{24})"/.exec(await (await selfFetch(app.handle, 'http://127.0.0.1:4318/phone')).text())?.[1];
    const [one, again] = [await ask(), await ask()];
    assert.ok(one);
    assert.equal(one, again);
    return one;
  };
  assert.notEqual(await tag(), await tag());
});
