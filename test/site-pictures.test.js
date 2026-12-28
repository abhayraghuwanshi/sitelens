import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFeed, resultDays } from '../server/feed.mjs';
import { newsRow } from '../server/phone-news.mjs';
import { pictureDays, readPicture, samplePicture } from '../server/site-pictures.mjs';
import { createVitals } from '../server/vitals.mjs';
import { tidyDeploy } from '../shared/sitelens/deploy.js';
import { figuresOf, toneOf, whatText } from '../shared/sitelens/news.js';

const at = (text) => Date.parse(`${text}:00Z`);
const shot = (data) => ({ lighthouseResult: { audits: { 'final-screenshot': { details: { data } } } } });

test('only a real picture is kept from the speed check', () => {
  const got = readPicture(shot(`data:image/jpeg;base64,${Buffer.from('abc').toString('base64')}`));
  assert.equal(got.type, 'image/jpeg');
  assert.equal(got.body.toString(), 'abc');
  for (const bad of ['data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PGI+', 'https://x.com/a.png', '', null]) assert.equal(readPicture(shot(bad)), null);
  assert.equal(readPicture({}), null);
});

test('a deploy gets the first picture taken after it, never one from before it or after the next', () => {
  const pictures = [{ at: at('2026-12-01T09:00'), look: 'a' }, { at: at('2026-12-01T18:00'), look: 'b' }, { at: at('2026-12-05T18:00'), look: 'c' }];
  const days = (...ships) => Object.fromEntries([...pictureDays(ships, pictures)].map(([d, p]) => [d, p.look]));
  assert.deepEqual(days({ date: '2026-12-01', at: [at('2026-12-01T12:00')] }), { '2026-12-01': 'b' });
  assert.deepEqual(days({ date: '2026-12-01', at: [at('2026-12-01T12:00')] }, { date: '2026-12-02', at: [at('2026-12-01T17:00')] }), { '2026-12-02': 'b' });
  assert.deepEqual(days({ date: '2026-12-02', at: [at('2026-12-02T12:00')] }), {}, 'days later is no longer about this deploy');
  assert.deepEqual(days({ date: '2026-12-01', at: [undefined] }), {}, 'without a time, only from the day after');
});

test('one look is shown once: on the newest deploy, or where it began when that was long ago', () => {
  const kept = (...dates) => {
    const ships = dates.map((date) => ({ date, at: [at(`${date}T10:00`)] }));
    return [...pictureDays(ships, ships.map((s) => ({ at: s.at[0] + 3_600_000, look: 'same' }))).keys()];
  };
  assert.deepEqual(kept('2026-12-01', '2026-12-02', '2026-12-03'), ['2026-12-03']);
  assert.deepEqual(kept('2026-12-01', '2026-12-08', '2026-12-15'), ['2026-12-01', '2026-12-15']);
});

test('the feed puts the picture on the deploy, and none on a failed one', () => {
  const product = { key: 'site:a', label: 'Shop', site: 'a', host: 'shop.com' };
  const event = (date, label) => ({ date, at: at(`${date}T10:00`), kind: 'deploy', label, scope: 'site:a' });
  const items = buildFeed({
    events: [event('2026-12-01', 'Deploy: New prices'), event('2026-12-02', 'Failed deploy on shop: Oops')], ownerOf: () => product,
    picturesFor: (p, ships) => pictureDays(ships, ships.map((s) => ({ at: s.at[0] + 1, look: s.date }))),
  });
  assert.deepEqual(items.map((x) => x.picture), [undefined, `/api/sites/a/picture?at=${at('2026-12-01T10:00') + 1}`]);
  assert.equal(whatText('ship', items[0].entries), 'Deploy failed');
  assert.equal(toneOf('ship', items[0].entries), 'warn');
  assert.equal(newsRow(items[1]).picture, items[1].picture);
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

test('the speed check keeps the desktop picture and looks again after a deploy', async () => {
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
      return Response.json(shot(`data:image/jpeg;base64,${Buffer.from(String(url).includes('desktop') ? 'wide' : 'tall').toString('base64')}`));
    },
  });
  try {
    await vitals.auditStale();
    const [one, ...more] = vitals.pictures('UP.test');
    assert.equal(more.length, 0);
    assert.equal(Buffer.from(vitals.picture('up.test', one.at).body).toString(), 'wide');
    assert.equal(vitals.picture('up.test', 1), null);
    clock += 4 * 3_600_000;
    await vitals.auditStale();
    assert.equal(runs, 2, 'nothing new, so it waits for tomorrow');
    shipped = clock - 1000;
    await vitals.auditStale();
    assert.equal(runs, 4);
  } finally { vitals.stop(); await rm(dir, { recursive: true, force: true }); }
});

test('the sample site has two pictures of its own', async () => {
  for (const n of [1, 2]) assert.ok((await samplePicture(n)).body.length > 1000);
  assert.equal(await samplePicture(3), null);
});
