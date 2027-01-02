import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFeed, resultDays } from '../server/feed.mjs';
import { withPeople } from '../server/feed-people.mjs';
import { createVitals } from '../server/vitals.mjs';
import { tidyDeploy } from '../shared/sitelens/deploy.js';
import { figuresOf, toneOf, whatText } from '../shared/sitelens/news.js';

const at = (text) => Date.parse(`${text}:00Z`);

test('a deploy that failed says so; the newest that went live says who came that day', () => {
  const product = { key: 'site:a', label: 'Shop', site: 'a', host: 'shop.com' };
  const event = (date, label) => ({ date, at: at(`${date}T10:00`), kind: 'deploy', label, scope: 'site:a' });
  const items = buildFeed({
    events: [event('2026-12-01', 'Deploy: New prices'), event('2026-12-02', 'Deploy: New home'), event('2026-12-03', 'Failed deploy on shop: Oops')], ownerOf: () => product,
    trackOf: () => ({ label: 'visits', last: '2026-12-02', at: () => ({ value: 30, usual: 20 }) }),
  });
  assert.deepEqual(items.map((x) => x.after?.value), [undefined, 30, undefined]);
  assert.equal(whatText('ship', items[0].entries), 'Deploy failed');
  assert.equal(toneOf('ship', items[0].entries), 'warn');
  const told = withPeople(items, { today: '2026-12-03' }).items;
  assert.deepEqual(told.map((x) => x.art && [x.art.kind, x.art.thing || '', x.art.n]), [['thing', 'parcel', 1], ['people', '', 30], undefined]);
  assert.equal(tidyDeploy('Failed deploy on shop: Oops').text, 'Oops');
  assert.equal(tidyDeploy('Deploy on plain-site: New prices').text, 'New prices');
});

test('a number is shown against the two weeks before it, when there are enough of them', () => {
  const day = (i) => `2026-12-${String(i).padStart(2, '0')}`;
  const series = new Map(Array.from({ length: 13 }, (_, i) => [day(i + 1), 4]).concat([[day(14), 9]]));
  const got = resultDays(series, day(14));
  assert.equal(got.usual, 4);
  assert.equal(got.days.at(-1), 9);
  assert.deepEqual(resultDays(series, day(3)), {});
  assert.deepEqual(resultDays(null, day(3)), {});
  assert.deepEqual(figuresOf('result', [{ value: 9, label: 'Sign-ups', ...got }, { value: 2, label: 'New stars' }]).map((f) => f.note), ['Usually 4 a day', '']);
  assert.equal(figuresOf('link', [{ name: 'a' }, { name: 'b' }]).length, 0, 'several links are a list');
  assert.equal(figuresOf('ship', [{ text: 'v1' }]).length, 0);
});

test('the speed check looks again after a deploy', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pictures-'));
  let clock = at('2026-12-01T09:00');
  let runs = 0;
  let shipped = 0;
  const vitals = createVitals({
    dbPath: join(dir, 'vitals.db'), env: {}, now: () => clock, deployedAt: async () => new Map([['up.test', shipped]]),
    store: { get: async () => ({ sources: { googleApiKey: 'k' } }), sites: async () => [{ id: 'a', host: 'up.test' }] },
    fetchImpl: async (url) => {
      if (!String(url).includes('runPagespeed')) return Response.json({}, { status: 404 });
      runs += 1;
      return Response.json({ lighthouseResult: { audits: {} } });
    },
  });
  try {
    await vitals.auditStale();
    clock += 4 * 3_600_000;
    await vitals.auditStale();
    assert.equal(runs, 2, 'nothing new, so it waits for tomorrow');
    shipped = clock - 1000;
    await vitals.auditStale();
    assert.equal(runs, 4);
  } finally { vitals.stop(); await rm(dir, { recursive: true, force: true }); }
});

