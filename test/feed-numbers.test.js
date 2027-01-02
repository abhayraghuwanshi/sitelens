import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numberPosts } from '../server/feed-numbers.mjs';
import { createFeed } from '../server/feed.mjs';
import { resultWords } from '../server/phone-home-results.mjs';
import { createTimelineJobs } from '../server/timeline-jobs.mjs';
import { figuresOf } from '../shared/sitelens/news.js';

const shop = { key: 'site:s1', label: 'Shop', site: 's1', host: 'shop.test' };
const from = '2026-12-01', to = '2026-12-30';
const on = (n) => `2026-12-${String(n).padStart(2, '0')}`;
const posts = (n, more = {}) => numberPosts([{ id: 'j', siteId: 's1', label: 'New orders', source: 'app', via: ['postgres'], whole: '2026-12-29', ...n }], { productOf: (id) => (id === 's1' ? shop : null), from, to, ...more });

test('a count is one post, its last whole day, and the days far above usual; today is still going up', () => {
  const points = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [on(i + 1), i === 28 ? 2 : i === 20 ? 9 : i % 2 ? 0 : 2]));
  const got = posts({ counts: true, points });
  assert.deepEqual(got.map((p) => [p.date, p.entry.value]), [[on(21), 9], [on(29), 2]]);
  const last = got.at(-1);
  assert.deepEqual([last.date, last.entry.value, last.entry.days.length, last.entry.metric, last.entry.via], ['2026-12-29', 2, 14, 'job:j', ['postgres']]);
  assert.ok(last.entry.usual > 0 && last.entry.usual < 3);
});

test('a total is a post when it changes, also down to nothing, and says what it was', () => {
  const got = posts({ counts: false, points: { [on(20)]: 5, [on(21)]: 5, [on(24)]: 8, [on(30)]: 0 } });
  assert.deepEqual(got.map((p) => [p.date, p.entry.value, p.entry.was]), [[on(20), 5, null], [on(24), 8, 5], [on(30), 0, 8]]);
  // The days between are as the last one read.
  assert.deepEqual(got.at(-1).entry.days?.slice(-7), [8, 8, 8, 8, 8, 8, 0]);
  assert.deepEqual(figuresOf('result', [got[1].entry]).map((f) => f.note), ['Was 5 before']);
  // 8 in all isn't 8 new people.
  assert.deepEqual(resultWords({ ...got[1].entry, label: 'Sign-ups' }, { name: 'Shop' }), { title: 'Sign-ups: 8', count: false, fresh: false });
});

test('a number the feed tells already, or of another account’s site, is no post', () => {
  const points = { [on(20)]: 5 };
  assert.deepEqual(posts({ points }, { taken: (p, label) => p === shop && label === 'New orders' }), []);
  assert.deepEqual(posts({ points, siteId: 'gone' }), []);
  assert.deepEqual(posts({ points: {} }), []);
});

test('a number you add shows up in the feed until you say it shouldn’t', async () => {
  const site = { id: 's1', label: 'Shop', host: 'shop.test' };
  const state = { dataSources: [{ id: 'db', kind: 'postgres' }] };
  const store = { get: async () => state, update: async (fn) => fn(state), sites: async () => [site] };
  const now = Date.parse('2026-12-30T10:00:00Z');
  const jobs = createTimelineJobs({
    store, github: {}, now: () => now,
    metrics: { list: async () => [], define: async ({ source, sql, summary }) => ({ source, sql, summary }), run: async () => ({ rows: 2, dates: [on(28), on(29), on(30)], values: [3, 4, 1] }) },
  });
  const input = { type: 'sql', label: 'New orders', dataSource: 'db', sql: 'select 1', summary: 'sum', schedule: 'daily' };
  const { id } = await jobs.create('s1', input);
  await jobs.runNow('s1', id);
  const [row] = (await jobs.list('s1')).jobs;
  assert.deepEqual([row.brand, row.counts, row.latest], ['sql', true, { date: on(29), value: 4 }]);

  // A service has its own logo.
  state.dataSources[0].platform = 'supabase';
  assert.equal((await jobs.list('s1')).jobs[0].brand, 'supabase');

  const none = async () => ({ goals: [], rows: [] });
  const feed = createFeed({
    store, numbers: jobs.forFeed, products: { list: async () => [] }, extensions: { list: async () => [] }, calendar: { events: async () => ({ events: [], alerts: [] }) },
    outcomes: { claims: async () => new Map(), goalDays: none, productDays: none }, today: () => to,
  });
  const said = async () => (await feed.get({ of: 'site:s1' })).items.map((x) => [x.date, x.kind, x.entries.map((e) => `${e.value} ${e.label}`).join()]);
  assert.deepEqual(await said(), [[on(29), 'result', '4 New orders']]);
  await jobs.update('s1', id, { ...input, feed: false });
  assert.deepEqual(await said(), []);
  // It keeps its days, and Trends still has it.
  assert.equal(Object.keys((await jobs.series('s1'))[0].points).length, 3);
});
