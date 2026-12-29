import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, onRefreshed } from '../web/src/api.js';

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

test('a screen of numbers being refreshed loads again once, without asking for them all again', async () => {
  const asked = [];
  globalThis.fetch = async (url, { headers = {} } = {}) => {
    const waits = headers['X-Studio-Wait'] === '1';
    asked.push(`${waits ? 'wait ' : ''}${url}`);
    const n = Number(url.split('/').pop());
    if (waits) await wait(n * 10); // each comes in at its own time
    return new Response(JSON.stringify({ n, fresh: waits }), { headers: waits ? {} : { 'X-Studio-Stale': '1' } });
  };
  const paths = Array.from({ length: 8 }, (_, i) => `/number/${i}`);
  let loads = 0;
  let shown = [];
  const load = async () => { loads += 1; shown = await Promise.all(paths.map((p) => api.get(p))); };
  const off = onRefreshed(load);
  await load();
  assert.ok(shown.every((x) => !x.fresh));
  await wait(200);
  assert.deepEqual([loads, asked.length], [2, 16]); // one ask and one wait each, however many there are
  assert.ok(shown.every((x) => x.fresh));

  // Still stale a moment later: not followed again, so it can't go round and round.
  await wait(2000);
  await api.get(paths[0]);
  assert.equal(asked.length, 17);
  // Going back to a screen uses what's here; a change starts afresh.
  await api.recent(paths[0]);
  assert.equal(asked.length, 17);
  await api.post('/n/1');
  await api.recent(paths[0]);
  assert.equal(asked.length, 19);
  off();
});
