import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storeStory } from '../server/store-story.mjs';
import { addDays } from '../server/calendar.mjs';

const TODAY = '2026-12-30';
const dates = Array.from({ length: 28 }, (_, i) => addDays('2026-12-02', i));
const range = { key: '28d', start: dates[0], end: dates.at(-1), dates };
const tell = (x, more = {}) => storeStory(x, { range, today: TODAY, ...more });
const point = (date, more) => ({ date, users: null, rating: null, ratings: null, version: '1.0', ...more });

const app = {
  id: 'ios-1', store: 'appstore', title: 'Lantern', country: 'us', released: '2026-10-21',
  history: [point('2026-12-28', { rating: 4.8, ratings: 12, version: '1.2' })],
  versions: [{ version: '1.2', date: '2026-12-20', notes: 'A dimmer light.' }, { version: '1.0', date: '2026-10-21', notes: '' }],
};
const reports = (more = {}) => ({
  status: 'ready', seen: true, days: dates.map((d) => (d === '2026-12-21' ? 21 : 2)), downloads: 75, previous: 40, updates: 9, through: dates.at(-1),
  countries: [{ country: 'US', downloads: 60 }, { country: 'IN', downloads: 15 }], proceeds: [{ amount: 24.43, currency: 'USD' }], ...more,
});

test('an app says how many people downloaded it, against before, and names the day that stood out', () => {
  const s = tell(app, { app: reports() });
  assert.equal(s.head.title, '75 people downloaded Lantern in the last 28 days');
  assert.equal(s.head.text, 'That’s 35 more than in the 28 days before. 21 downloaded it on 21 December, the busiest day.');
  assert.equal(s.from[0].title, 'Most downloads are from the United States');
  assert.deepEqual(s.from[0].rows[0], { name: 'United States', value: 60, note: '80%' });
  assert.match(s.money.title, /^\$24\.43 came to you$/);
  assert.equal(s.rating.title, '4.8 out of 5 from 12 people');
  assert.equal(s.graph.whole, false);
  assert.equal(s.ask, null);
});

test('a version says what the week after it looked like, only once that week is over and known', () => {
  const [newest, first] = tell(app, { app: reports() }).versions;
  assert.equal(newest.after, '33 people downloaded it in the week after, 14 in the week before.');
  assert.equal(newest.notes, 'A dimmer light.');
  assert.equal(first.after, '');
});

test('without the App Store key an app tells its ratings and asks for the one thing missing', () => {
  const s = tell(app, { app: { status: 'off' } });
  assert.equal(s.head.title, '4.8 out of 5 from 12 people who rated Lantern');
  assert.equal(s.rating, null, 'said once, not twice');
  assert.equal(s.ask.act, 'Connect App Store');
  assert.equal(s.graph, null);
});

test('nobody came, nobody rated: it says so and draws no one', () => {
  const none = tell({ ...app, history: [] }, { app: reports({ days: dates.map(() => 0), downloads: 0, previous: 3, proceeds: [], countries: [], updates: 0 }) });
  assert.equal(none.head.title, 'Nobody downloaded Lantern in the last 28 days');
  assert.equal(none.head.text, '3 people did in the 28 days before.');
  assert.equal(none.head.art, null);
  assert.equal(none.rating.title, 'Nobody has rated Lantern yet');
  assert.equal(none.money, null);
});

const ext = {
  id: 'a'.repeat(32), store: 'chrome', title: 'Tab Tidy',
  history: [point('2026-11-30', { users: 90, rating: 4.5, ratings: 4 }), point('2026-12-15', { users: 101, rating: 4.9, ratings: 6 }), point('2026-12-29', { users: 111, rating: 4.9, ratings: 7, version: '1.1' })],
};

test('an extension says how many people have it, and what it couldn’t read yet', () => {
  const s = tell(ext, { installsError: { kind: 'needs-listing-ga' } });
  assert.equal(s.head.title, '111 people use Tab Tidy');
  assert.match(s.head.text, /^That’s 21 more than on 30 November\. The Chrome Web Store counts/);
  assert.equal(s.rating.text, '3 new ratings since 30 November. It was 4.5 then.');
  assert.equal(s.graph.whole, true);
  assert.equal(s.ask.act, 'Open the dashboard');
});

test('with its store page counted it says who looked, who installed and where they came from', () => {
  const installs = {
    totals: { visitors: 100, installers: 31, installs: 31 }, series: { installs: dates.map((_, i) => (i < 3 ? 2 : 1)) },
    sources: [{ source: 'google', installs: 20, visitors: 60 }, { source: '(direct)', installs: 11, visitors: 40 }], countries: [{ country: 'DE', installs: 31 }],
  };
  const s = tell(ext, { installs });
  assert.deepEqual([s.came.title, s.came.text], ['100 people opened its store page', '31 of them installed it, about 3 in 10.']);
  assert.deepEqual(s.from.map((f) => f.title), ['Most came from Google', 'All installs are from Germany']);
});

test('one day of numbers draws no line, and says when it starts', () => {
  const s = tell({ ...ext, history: ext.history.slice(-1) });
  assert.equal(s.graph, null);
  assert.match(s.wait, /starts here tomorrow/);
});

test('the day that stood out names what you put out then, and a version doesn’t take the credit for a post', () => {
  const notes = [{ date: '2026-12-27', kind: 'post', label: 'Your Hacker News post: Show HN' }, { date: '2026-12-27', kind: 'post', label: 'Your X post: out now' }, { date: '2026-12-22', kind: 'extension', version: '1.1', label: 'Tab Tidy v1.1' }];
  const days = dates.map((d) => (d === '2026-12-27' ? 20 : 1));
  const installs = { totals: { visitors: 100, installers: 47, installs: 47 }, series: { installs: days }, sources: [], countries: [] };
  const s = tell({ ...ext, versions: [{ version: '1.1', date: '2026-12-22', notes: '' }] }, { installs, notes });
  assert.match(s.came.text, /20 installed it on 27 December, the busiest day\. You posted on Hacker News and X that day\.$/);
  assert.match(s.versions[0].after, /in the week before\. You posted on Hacker News and X that week too\.$/);
  const quiet = tell({ ...ext, versions: [] }, { installs, notes: [notes[2]] });
  assert.match(quiet.came.text, /Kauzl saw no post or release for it around then\.$/);
});
