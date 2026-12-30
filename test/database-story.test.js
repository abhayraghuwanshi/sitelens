import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databaseStory, size } from '../server/database-story.mjs';
import { addDays } from '../server/calendar.mjs';

const TODAY = '2026-12-30';
const dates = Array.from({ length: 28 }, (_, i) => addDays('2026-12-03', i));
const range = { key: '28d', dates, start: dates[0], end: TODAY };
const MB = 1024 ** 2;
const store = (value, of, more = {}) => ({ key: 'size', label: 'Storage', value, unit: 'bytes', of, days: dates.map((_, i) => value - (27 - i) * MB), ...more });
const db = (more = {}) => ({ item: 'd1', key: 'supabase', platform: 'Supabase', plan: 'Free', name: 'Shop', state: { key: 'ok', message: '', since: 0 }, sites: [], numbers: [store(100 * MB, 500 * MB)], tables: [], notes: [], cost: null, account: true, canAccount: true, ...more });
const tell = (more, jobs = []) => databaseStory(db(more), { jobs, range, today: TODAY });
const points = (v) => Object.fromEntries(dates.map((d) => [d, v]));

test('how full it is, what it grew by, and when it is full at this pace', () => {
  const s = tell();
  assert.equal(s.head.title, '20% of the space in Shop is used');
  assert.equal(s.head.text, '100 MB of 500 MB. That’s 27 MB more than on 3 December. At this pace it’s full in about 13 months.');
  assert.equal(s.head.art.fill, 0.2);
  assert.equal(s.askPeople, true);
});

test('the people your queries count come before its space, up to the last whole day', () => {
  const s = tell({}, [
    { id: 'a', siteId: 's', label: 'Orders', points: points(2), counts: true, whole: '2026-12-29' },
    { id: 'b', siteId: 's', label: 'Sign-ups', points: points(1), counts: true, whole: '2026-12-29' },
    { id: 'c', siteId: 's', label: 'Paid', points: { ...points(4), [TODAY]: 6 }, counts: false, whole: '2026-12-29' },
  ]);
  assert.equal(s.head.title, '27 sign-ups in the last 28 days');
  assert.deepEqual([s.head.art.n, s.head.art.fresh], [27, 27]);
  assert.deepEqual(s.parts.map((p) => p.title), ['54 orders', '6 paid right now']);
  assert.deepEqual(s.notes, ['It uses 100 MB of 500 MB.']);
  assert.equal(s.parts[0].art, null, 'an order isn’t a person');
  assert.equal(s.askPeople, false);
});

test('what’s wrong leads, then what’s nearly used up', () => {
  const s = tell({ state: { key: 'down', message: 'Connection refused.', since: Date.parse('2026-12-27T09:00:00Z') }, numbers: [store(100 * MB, 500 * MB), { key: 'egress', label: 'Data sent out', value: 4.7 * 1024 * MB, unit: 'bytes', of: 5 * 1024 * MB, meta: 'last 30 days', caption: '', days: null }] });
  assert.equal(s.head.title, 'Shop isn’t answering');
  assert.equal(s.head.text, 'Connection refused. It’s been so since 27 December.');
  assert.equal(s.parts[0].title, '94% of the data it can send out is used');
  assert.equal(s.wrong, true);
});

test('the accounts it keeps, its biggest table and its bill', () => {
  const s = tell({ numbers: [{ key: 'users', label: 'Users', value: 340, days: dates.map((_, i) => (i === 5 ? 9 : 0)) }], tables: [{ name: 'orders', bytes: 3 * MB, rows: 1200 }, { name: 'users', bytes: MB, rows: 340 }], cost: { amount: 25, currency: 'USD', kind: 'invoice', day: '2026-12-01', parts: [] } });
  assert.equal(s.head.title, '9 new people in Shop in the last 28 days');
  assert.match(s.head.text, /^That makes 340\./);
  assert.equal(s.parts[0].title, '$25 went to Supabase');
  assert.equal(s.from[0].title, 'Orders is its biggest table');
  assert.deepEqual(s.from[0].rows[0], { name: 'orders', value: 3 * MB, show: '3 MB', note: '1,200 rows' });
});

test('sizes read as people say them', () => {
  assert.deepEqual([0, 20480, 1.5 * MB, 250 * MB, 1.25 * 1024 * MB].map(size), ['0 MB', '20 KB', '1.5 MB', '250 MB', '1.3 GB']);
});

test('a day that stood out names what that product put out, by its name', () => {
  const day = { ...points(1), '2026-12-21': 12 };
  const notes = new Map([['s', [{ date: '2026-12-21', kind: 'release', label: 'shop v2.1' }]], ['other', [{ date: '2026-12-21', kind: 'post', label: 'Your X post: hi' }]]]);
  const s = databaseStory(db(), { jobs: [{ id: 'a', siteId: 's', label: 'Sign-ups', points: day, counts: true, whole: '2026-12-29' }], range, today: TODAY, notes });
  assert.equal(s.head.text, '12 came on 21 December, the busiest day. shop v2.1 came out that day.');
});

test('losing half of what it held in a day is said first', () => {
  const s = tell({ numbers: [store(100 * MB, 500 * MB, { days: dates.map((_, i) => (i < 27 ? 300 * MB : 100 * MB)) })] });
  assert.equal(s.head.title, 'Shop got much smaller today');
  assert.match(s.head.text, /^It went from 300 MB to 100 MB\./);
});

test('what your queries count is set beside the days before, when all of those were counted', () => {
  const both = Object.fromEntries([...dates, ...dates.map((d) => addDays(d, -28))].map((d) => [d, dates.includes(d) ? 3 : 2]));
  const s = tell({}, [{ id: 'a', siteId: 's', label: 'Orders', points: both, currency: 'USD', counts: true, whole: '2026-12-29' }]);
  assert.equal(s.head.title, '$81 from orders in the last 28 days');
  assert.equal(s.head.text, 'That’s $27 more than in the 28 days before.');
});
