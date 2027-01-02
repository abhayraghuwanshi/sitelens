import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../server/calendar.mjs';
import { createPhone } from '../server/phone.mjs';
import { createPhoneLens } from '../server/phone-lens.mjs';
import { createPhoneTrend, effectOf, usualOf } from '../server/phone-trend.mjs';
import { afterIt, beside, compared, datesAlong, dayName, iconOf, moved, scaleOf, tabName, total, unitOf, weeksOf } from '../web/phone-app/trends.js';

const T = '2026-12-29'; // a Tuesday
const range = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

// 100 visits a day, half of them from Google. Reddit brought 60 more yesterday, after a post.
function world({ start = '2026-01-01', reported = T } = {}) {
  const y = addDays(T, -1);
  const reddit = (d) => (d === y ? 60 : 0);
  const base = (d) => (d < start ? 0 : 100);
  const calendar = {
    metrics: async ({ from, to }) => ({ totals: {}, errors: [], days: range(from, to).map((date) => ({ date, sessions: date === T ? 40 : base(date) + reddit(date), clicks: date <= reported ? 20 : null })) }),
    counts: async () => true,
    breakdown: async ({ by, from, to, key, site }) => {
      const dates = range(from, to);
      const rows = [{ key: 'Google', f: (d) => base(d) / 2 }, { key: 'Direct', f: (d) => base(d) / 2 }, { key: 'Reddit', f: reddit }]
        .map(({ key: k, f }) => ({ key: k, days: dates.map(f), value: dates.reduce((a, d) => a + f(d), 0) }));
      if (by === 'page') return { dates, errors: [], rows: [{ key: site === 'all' ? 'B /pricing' : '/pricing', value: 9, days: dates.map(() => 9) }] };
      return { dates, errors: [], rows: rows.filter((r) => !key || r.key === key) };
    },
    events: async ({ from, to }) => ({ events: [
      { id: 'p', date: y, kind: 'post', label: 'Your Reddit post: Hello' },
      { id: 'd', date: y, kind: 'deploy', label: 'Deploy: copy' },
      { id: 'r', date: '2026-12-10', kind: 'release', label: 'v2.0' },
    ].filter((e) => e.date >= from && e.date <= to) }),
  };
  const store = { sites: async () => [{ id: 'a', label: 'A', propertyId: '1', searchSite: 's' }, { id: 'b', label: 'B', propertyId: '2' }] };
  const phone = createPhone({ calendar, store, now: () => new Date(2026, 11, 29, 12) });
  return { ...createPhoneTrend({ phone, calendar, now: () => new Date(2026, 11, 29, 12) }), ...createPhoneLens({ calendar, store, auth: { token: async () => '' }, search: async () => [], links: {} }) };
}

test('the line ends on the last whole day, with what is usual for each one', async () => {
  const r = await world().trend({ site: 'a', metric: 'visits' });
  assert.equal(r.days.length, 28);
  assert.deepEqual(r.days.at(-1), { date: '2026-12-28', v: 160, usual: 100 });
  assert.equal(r.soFar, 40);
  assert.equal((await world().trend({ site: 'a', days: '90' })).days.length, 90);
  await assert.rejects(world().trend({ days: '7' }), /28 or 90/);
  // Search is late: its line ends where Google stopped.
  assert.equal((await world({ reported: '2026-12-26' }).trend({ site: 'a', metric: 'search' })).days.at(-1).date, '2026-12-26');
});

test('what you did says what came after, and waits for the next day first', async () => {
  const { did } = await world().trend({ site: 'a', metric: 'visits' });
  assert.deepEqual(did.map((e) => [e.title, e.effect]), [['Hello', 'Too early'], ['copy', 'Too early'], ['v2.0', 'Same']]);
  const days = range('2026-11-01', '2026-12-28').map((date) => ({ date, v: date === '2026-12-20' ? 180 : 100 }));
  const effect = effectOf({ days, posted: new Set(['2026-12-20']), last: '2026-12-28' });
  assert.equal(effect({ date: '2026-12-20', kind: 'post' }), '+80');
  assert.equal(effect({ date: '2026-12-20', kind: 'release' }), ''); // the post may have done it
});

test('a new number has no usual until it has two weeks behind it', () => {
  const days = range('2026-12-01', '2026-12-28').map((date) => ({ date, v: date < '2026-12-10' ? 0 : 10 }));
  assert.equal(usualOf(days)('2026-12-20'), null);
  assert.equal(usualOf(days)('2026-12-26'), 10);
  assert.equal(usualOf([])('2026-12-26'), null);
});

test('why adds up to the gap on screen', async () => {
  assert.deepEqual((await world().why({ site: 'a', date: '2026-12-28' })).rows.map((r) => [r.name, r.by, r.hint]), [['Reddit', 60, 'Hello']]);
  assert.deepEqual((await world({ start: '2026-12-20' }).why({ site: 'a', date: '2026-12-28' })).rows, []);
  await assert.rejects(world().why({ date: 'x' }), /YYYY-MM-DD/);
  await assert.rejects(world().why({ date: '2027-01-01' }), /YYYY-MM-DD/);
});

test('one day’s rows say what each usually brings, and open on their own days', async () => {
  const w = world();
  const one = await w.lens({ site: 'a', metric: 'visits', by: 'source', from: '2026-12-28', to: '2026-12-28' });
  assert.deepEqual(one.rows.map((r) => [r.key, r.n, r.usual]), [['Reddit', 60, 0], ['Google', 50, 50], ['Direct', 50, 50]]);
  const page = (await w.lens({ metric: 'visits', by: 'page', from: '2026-12-28', to: '2026-12-28' })).rows[0];
  assert.deepEqual([page.key, page.site, page.name], ['/pricing', 'b', 'Pricing']);
  const row = await w.row({ site: 'a', by: 'source', key: 'Reddit', to: '2026-12-28' });
  assert.deepEqual(row.sites.map((s) => [s.id, s.days.length, s.days.at(-1)]), [['a', 28, 60], ['b', 28, 60]]);
  assert.deepEqual((await w.row({ site: 'b', by: 'page', key: '/pricing', to: '2026-12-28' })).sites.map((s) => s.id), ['b']);
  await assert.rejects(w.row({ by: 'link', key: 'x', to: '2026-12-28' }), /Unknown row/);
});

test('days are named the way you’d say them', () => {
  const now = new Date(2026, 11, 29, 9);
  assert.equal(dayName('2026-12-28', now), 'Yesterday');
  assert.equal(dayName('2026-12-24', now), 'Thursday 24 December');
  assert.equal(compared({ v: 45, usual: 36.5 }, '2026-12-28', {}), 'usually 37 on Mondays');
  assert.equal(compared({ v: 45, usual: null }, '', {}), 'too early to compare');
  assert.equal(compared({ v: null, usual: 4 }, '', {}), 'nothing reported');
  assert.deepEqual([moved({ v: 10, usual: 12.4 }), moved({ v: 9, usual: 12.4 }), moved({ v: 9, usual: null })], [false, true, false]);
});

test('a goal’s name reads on from its number', () => {
  const goal = { unit: ['', ''] };
  assert.equal(unitOf(goal, 'Downloads', 122), 'downloads');
  assert.equal(unitOf(goal, 'App Store downloads', 3), 'App Store downloads');
  assert.equal(unitOf(goal, 'GA signup', 3), 'GA signup');
  assert.equal(unitOf({ unit: ['visit', 'visits'] }, 'Visits', 1), 'visit');
});

test('weeks are whole, newest first, and add up the way the number is meant', () => {
  const days = range('2026-11-26', '2026-12-28').map((date, i) => ({ date, v: i % 2 ? 4 : null }));
  const weeks = weeksOf(days);
  assert.deepEqual(weeks.map((w) => w.name).slice(0, 4), ['22 to 28 December', '15 to 21 December', '8 to 14 December', '1 to 7 December']);
  assert.equal(weeks.length, 4);
  assert.deepEqual([total(days.slice(0, 4)), total(days.slice(0, 4), 'average'), total(days.slice(0, 4), 'latest'), total([{ v: null }])], [8, 4, 4, null]);
});

test('three round labels hold every day; a running total is not a flat line', () => {
  assert.deepEqual(scaleOf([28, 5]), [0, 15, 30]);
  assert.deepEqual(scaleOf([0, 0]), [0, 2, 4]);
  assert.deepEqual(scaleOf([0.4, 0.31], { money: true }), [0, 0.2, 0.4]);
  const [lo, , hi] = scaleOf([1204, 1220], { summary: 'latest' });
  assert.ok(lo > 1190 && lo <= 1204 && hi >= 1220);
  for (let n = 1; n < 5000; n = Math.ceil(n * 1.3)) { const [, mid, top] = scaleOf([n]); assert.ok(top >= n && Number.isInteger(mid), String(n)); }
  assert.deepEqual([datesAlong(28), datesAlong(2)], [[0, 9, 18, 27], [0, 1]]);
});

test('the name of what you did stays on the graph and off the line', () => {
  const points = Array.from({ length: 28 }, (_, i) => [i * 12, 60 + (i % 2) * 20]);
  for (const i of [0, 13, 27]) {
    const { x, y } = beside(points, i, 120, { right: 334, bottom: 134 });
    assert.ok(x - 60 >= -2 && x + 60 <= 334, `${i}: ${x}`);
    assert.ok(y - 11 > 80 || y < 60, `${i}: ${y}`);
  }
});

test('the days after something you did are never called its doing', () => {
  assert.match(afterIt('−32'), /^Fewer than usual.*can’t say this did it/);
  assert.match(afterIt('+4'), /^More than usual/);
  assert.match(afterIt('Too early'), /day after it/);
  assert.match(afterIt(''), /can’t compare/);
});

test('every number has an icon, and a name that fits under it', () => {
  assert.notEqual(iconOf({ id: 'visits', name: 'Visits' }), iconOf({ id: 'goal:x', name: 'x' }));
  assert.equal(iconOf({ id: 'goal:App Store downloads', name: 'App Store downloads' }), iconOf({ id: 'metric:1', name: 'Downloads' }));
  assert.deepEqual(['New installs', 'App Store downloads', 'In use', 'New'].map(tabName), ['Installs', 'Downloads', 'In use', 'New']);
});
