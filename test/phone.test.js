import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../server/calendar.mjs';
import { bucket, cleanTitle, createPhone, dayShare, goalName, isSame, pins, placeOf, reasons, sentence, tidyEvents } from '../server/phone.mjs';

test('small wobbles are "about the same", real gaps are said in plain numbers', () => {
  assert.equal(isSame(4, 100), true);
  assert.equal(isSame(40, 100), false);
  assert.deepEqual(sentence({ gap: 116, usual: 1016, range: 'today' }), { text: '116 more than usual', tone: 'good' });
  assert.deepEqual(sentence({ gap: -900, usual: 4000, range: '7d' }), { text: '900 fewer than the 7 days before', tone: 'bad' });
  assert.equal(sentence({ gap: 2, usual: 500, range: 'today' }).text, 'About the same as usual');
  assert.equal(sentence({ gap: 77, usual: 346, range: 'today', day: 'Sunday' }).text, 'On Sunday, 77 more than usual');
  assert.deepEqual(sentence({ gap: 12.5, usual: 26, range: 'today', money: true, currency: 'USD', plain: true }), { text: '$12.50 more than usual', tone: 'plain' });
  // Nothing to compare with: say nothing rather than "more than zero".
  assert.equal(sentence({ gap: 50, usual: 0, range: '7d' }).text, '');
});

test('the reasons always add up to the whole change', () => {
  const rows = [{ name: 'Reddit', by: 121.4 }, { name: 'newsletter', by: -38 }, { name: 'Bing', by: 1 }];
  const list = reasons(rows, 116);
  assert.deepEqual(list.map((r) => [r.name, r.by]), [['Reddit', 121], ['newsletter', -38], ['Everything else', 33]]);
  assert.equal(list.reduce((a, r) => a + r.by, 0), 116);
  assert.deepEqual(reasons([{ name: 'Bing', by: 1 }], 1), []);
});

test('sources are grouped into places by name', () => {
  assert.equal(placeOf('Your Reddit post: hello'), 'community');
  assert.equal(placeOf('ChatGPT'), 'ai');
  assert.equal(placeOf('Google'), 'search');
  assert.equal(placeOf('X'), 'social');
  assert.equal(placeOf('newsletter'), 'email');
  assert.equal(placeOf('Direct'), 'direct');
});

test('the share of a day grows from nothing to all of it', () => {
  assert.equal(dayShare(null, 0), 0);
  assert.equal(dayShare(Array(24).fill(10), 12), 0.5);
  assert.ok(dayShare(null, 23.999) > 0.99);
});

test('weeks count back from the last day, months follow the calendar', () => {
  const days = Array.from({ length: 16 }, (_, i) => ({ date: addDays('2026-11-25', i), v: 1 }));
  assert.deepEqual(bucket(days, 'week').map((w) => w.v), [7, 7]);
  assert.deepEqual(bucket(days, 'month').map((m) => [m.key, m.v]), [['2026-11', 6], ['2026-12', 10]]);
});

test('posts get the pins first, one per point, and deploys on a day are one line', () => {
  const spot = (d) => ['2026-12-01', '2026-12-02'].indexOf(d);
  const list = pins([
    { date: '2026-12-01', kind: 'deploy', label: 'Deploy: copy' },
    { date: '2026-12-01', kind: 'post', label: 'Your Reddit post: Hello' },
    { date: '2026-12-09', kind: 'post', label: 'Outside' },
  ], spot);
  assert.deepEqual(list.map((p) => [p.i, p.title, p.place]), [[0, 'Hello', 'community']]);
  assert.deepEqual(pins([{ date: '2026-12-01', kind: 'deploy', label: 'Deploy: copy' }], spot), []);
  assert.deepEqual(tidyEvents([1, 2, 3].map((n) => ({ date: '2026-12-01', kind: 'deploy', label: `Deploy: ${n}` }))).map((e) => e.label), ['3 updates went live']);
  assert.equal(cleanTitle('Your Reddit post: Why I moved'), 'Why I moved');
});

// A small world: 100 visits a day, and a Reddit post that brought 60 more yesterday.
function world({ hour = 12, history = null } = {}) {
  const at = new Date(2026, 11, 28, hour, 0);
  const t = '2026-12-28';
  const visits = (d) => (d === t ? 50 : d === addDays(t, -1) ? 160 : 100);
  const range = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
  const calendar = {
    async metrics({ from, to }) {
      const days = range(from, to).map((date) => ({ date, sessions: visits(date), clicks: date <= addDays(t, -3) ? 20 : null, spent: null, earned: null }));
      return { days, totals: { sessions: 1, clicks: 1 }, currency: '', errors: [] };
    },
    async breakdown({ by, from, to, key }) {
      const dates = range(from, to);
      if (by === 'goal') return { dates, errors: [], rows: [{ key: 'copy_link', value: 9, previous: 4, days: dates.map(() => 2) }].filter((r) => !key || r.key === key) };
      if (by === 'query') return { dates, rows: [{ key: 'press leaves', value: 30, previous: 12, days: [] }] };
      const reddit = (d) => (d === addDays(t, -1) ? 60 : 0);
      const total = (f) => dates.reduce((a, d) => a + f(d), 0);
      return { dates, rows: [
        { key: 'Reddit', value: total(reddit), previous: 0, days: dates.map(reddit) },
        { key: 'Google', value: total((d) => visits(d) - reddit(d)), previous: 100 * dates.length, days: dates.map((d) => visits(d) - reddit(d)) },
      ] };
    },
    async events() { return { events: [{ id: 'p', date: addDays(t, -1), kind: 'post', label: 'Your Reddit post: Hello', scope: 'site:a' }, { id: 'old', date: '2026-12-10', kind: 'release', label: 'v2.0', scope: 'site:a' }] }; },
  };
  const engines = { async liveDetail() { return { now: 3, perMinute: [3, 2, 1], countries: [{ name: 'India', users: 3 }], devices: [{ name: 'mobile', users: 2 }], feed: [{ ago: 1, country: 'India', page: 'Home · a.com', device: 'mobile', source: 'google' }], wins: [{ ago: 4, event: 'sign_up', count: 1 }] }; } };
  const store = { async sites() { return [{ id: 'a', label: 'Site A', propertyId: '1' }]; } };
  return createPhone({ calendar, history, engines, store, now: () => at });
}

test('the menu lists the numbers a site has, its own goals included', async () => {
  const m = await world().menu();
  assert.deepEqual(m.numbers.map((n) => n.id), ['live', 'visits', 'search', 'goal:copy_link']);
  await assert.rejects(world().menu({ site: 'nope' }), /Unknown site/);
});

test('the site list never waits for numbers', async () => {
  const slow = new Proxy({}, { get: () => () => new Promise(() => {}) });
  const store = { async sites() { return [{ id: 'demo', label: 'Demo', demo: true }, { id: 'a', label: 'Site A' }, { id: 'b', host: 'b.com' }]; } };
  assert.deepEqual(await createPhone({ calendar: slow, engines: slow, store }).sites(), { sites: [{ id: 'a', name: 'Site A' }, { id: 'b', name: 'b.com' }] });
});

test('today is compared with a usual day up to this hour, and the line stops at now', async () => {
  const n = await world().number({ metric: 'visits', range: 'today' });
  assert.equal(n.value, 50);
  assert.equal(n.line.points.at(-1).v, 50);
  assert.equal(n.line.points[0].v, 0);
  assert.equal(n.line.points.at(-1).at, n.line.max);
  assert.equal(n.line.ticks.at(-1).text, 'Now');
  assert.equal(n.line.ahead, undefined);
});

test('a week says what changed, and points at a post without claiming it as the cause', async () => {
  const n = await world().number({ metric: 'visits', range: '7d' });
  assert.equal(n.value, 760);
  assert.equal(n.sentence.text, '60 more than the 7 days before');
  assert.deepEqual(n.changes.map((c) => [c.name, c.by, c.hint]), [['Reddit', 60, 'Hello']]);
  assert.equal(n.line.pins[0].title, 'Hello');
});

test('search uses the last day Google has reported, and names it', async () => {
  const n = await world().number({ metric: 'search', range: 'today' });
  assert.equal(n.value, 20);
  assert.equal(n.sentence.text, 'On Friday, about as usual');
  assert.equal(n.changes[0].name, 'press leaves');
});

test('a search range ends on the last reported day, so both halves are whole', async () => {
  const n = await world().number({ metric: 'search', range: '7d' });
  assert.equal(n.value, 140);
  assert.equal(n.sentence.text, 'About the same as the 7 days before');
});

test('App Store downloads end on the last day Apple reported, in the number and its line', async () => {
  const w = (late) => createPhone({
    store: { sites: async () => [{ id: 'a', label: 'A' }] }, now: () => new Date(2026, 11, 28, 12),
    calendar: {
      metrics: async () => ({ totals: {}, days: [] }), events: async () => ({ events: [] }),
      breakdown: async ({ from, to }) => {
        const dates = [];
        for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
        return { dates, errors: [], rows: [{ key: 'App Store downloads', value: 1, role: 'outcome', ...(late ? { late: true } : {}), days: dates.map((d) => (d > '2026-12-26' ? null : 2)) }] };
      },
    },
  }).number({ site: 'a', metric: 'goal:App Store downloads', range: '7d' });
  const n = await w(true);
  assert.deepEqual([n.value, n.days.to, n.line.points.at(-1).v], [14, '2026-12-26', 2]);
  // Other goals with gaps still read a gap as nothing that day.
  assert.equal((await w(false)).value, 12);
});

test('an installs goal Google refuses keeps its place and says what to do, never zero', async () => {
  const app = createPhone({
    store: { sites: async () => [{ id: 'a', label: 'A' }] },
    calendar: {
      metrics: async () => ({ totals: { sessions: 5, clicks: null }, days: [] }),
      events: async () => ({ events: [] }),
      breakdown: async () => ({ rows: [], dates: [], errors: [{ site: 'A', message: 'no' }], blocked: [{ key: 'Extension installs', why: 'access' }] }),
    },
  });
  assert.deepEqual((await app.menu({ site: 'a' })).numbers.at(-1), { id: 'goal:Extension installs', name: 'Extension installs', quiet: true });
  const n = await app.number({ site: 'a', metric: 'goal:Extension installs' });
  assert.deepEqual([n.value, n.blocked], [null, { why: 'access' }]);
  await assert.rejects(app.number({ site: 'a', metric: 'goal:Nope' }), /isn’t set up/);
});

test('goals are results: steps stay out, and one site keeps a goal nothing has reached yet', async () => {
  const menu = (sites) => createPhone({
    store: { sites: async () => sites },
    calendar: {
      metrics: async () => ({ totals: { sessions: 5, clicks: null }, days: [] }),
      breakdown: async () => ({ rows: [{ key: 'Sign-ups', value: 0, previous: 0, role: 'outcome' }, { key: 'Saw pricing', value: 9, previous: 2, role: 'step' }] }),
    },
  }).menu({ site: 'all' });
  assert.deepEqual((await menu([{ id: 'a', label: 'A' }])).numbers.slice(1), [{ id: 'goal:Sign-ups', name: 'Sign-ups', quiet: true }]);
  assert.deepEqual((await menu([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }])).numbers.map((n) => n.id), ['visits']);
});

test('a goal works like any other number', async () => {
  const n = await world().number({ metric: 'goal:copy_link', range: '7d' });
  assert.equal(n.value, 14);
  assert.deepEqual(n.changes, []);
  await assert.rejects(world().number({ metric: 'goal:nope' }), /isn’t set up/);
  await assert.rejects(world().number({ range: 'never' }), /Unknown range/);
});

test('the timeline waits two days before judging a post', async () => {
  const x = await world().timeline({ metric: 'visits' });
  assert.deepEqual(x.items.map((i) => [i.title, i.effect.text]), [['Hello', 'Too early'], ['v2.0', 'Same']]);
  assert.equal(x.days.length, 28);
});

test('live adds sites up and puts sign-ups first', async () => {
  const l = await world().live();
  assert.equal(l.value, 3);
  assert.equal(l.points.at(-1), 3);
  assert.deepEqual(l.feed.map((f) => f.title), ['Signed up', 'Home']);
  assert.deepEqual(l.facts[0], { n: 3, text: 'India' });
});

test('days Google has not sent yet are unknown, not zero', async () => {
  const at = new Date(2026, 11, 20, 15).getTime();
  const history = { status: () => ({ sites: [{ site: 'a', ga_at: at, sc_at: at, error: 'Google refused to refresh the session. Sign in again.' }] }) };
  const n = await world({ history }).number({ metric: 'visits', range: '7d' });
  assert.equal(n.value, 700);
  assert.equal(n.line.points.at(-1).say, 'On Saturday');
  assert.equal(n.since, '20 Dec');
  assert.equal(n.signIn, true);
  assert.equal((await world({ history }).number({ metric: 'visits', range: 'today' })).sentence.text, 'On 19 Dec, about as usual');
  // The newest two search days are still filling up.
  assert.equal((await world({ history }).number({ metric: 'search', range: 'today' })).sentence.text, 'On 18 Dec, about as usual');
});

test('the same goal on several sites is one number', () => {
  const sites = [{ label: 'stream overlay' }, { label: 'stream' }];
  assert.equal(goalName('stream overlay Went live', sites), 'Went live');
  assert.equal(goalName('stream Went live', sites), 'Went live');
  assert.equal(goalName('Went live', [{ label: 'Went' }]), 'Went live');
});

test('the Posts tab looks back four weeks from one day, and says which days the number covers', async () => {
  const n = await world().number({ metric: 'visits', range: 'today' });
  assert.deepEqual(n.posts.map((p) => p.title), ['Hello', 'v2.0']);
  assert.deepEqual(n.days, { from: '2026-12-28', to: '2026-12-28', back: 7 });
  const week = await world().number({ metric: 'visits', range: '7d' });
  assert.deepEqual(week.posts.map((p) => p.title), ['Hello']);
  assert.deepEqual(week.days, { from: '2026-12-21', to: '2026-12-27', back: 7 });
});
