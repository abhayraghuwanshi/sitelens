import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../server/calendar.mjs';
import { inZone } from '../server/day.mjs';
import { bucket, choicesOf, cleanTitle, createPhone, dayShare, goalName, isSame, placeOf, reasons, sentence, tidyEvents } from '../server/phone.mjs';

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

test('deploys on one day are one line, and a post loses its label', () => {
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

test('today is compared by the clock the site’s visits are counted on, not the reader’s', async () => {
  const at = Date.parse('2027-01-01T08:06:00Z'); // 13:36 in India, six minutes into the day in Los Angeles
  const t = '2027-01-01';
  const today = { la: 0, gmt: 24 };
  const calendar = { async metrics({ site, from, to }) {
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, sessions: (site === 'all' ? ['la', 'gmt'] : [site]).reduce((n, id) => n + (d === t ? today[id] : 48), 0) });
    return { days, totals: {}, currency: '', errors: [] };
  } };
  const history = { hours: async (s, d) => Array(24).fill(d === t ? 0 : 2), timeZone: (s) => ({ la: 'America/Los_Angeles', gmt: 'Etc/GMT' })[s.id] };
  const store = { async sites() { return [{ id: 'la', label: 'LA', propertyId: '1' }, { id: 'gmt', label: 'GMT', propertyId: '2' }]; } };
  const phone = createPhone({ calendar, history, engines: {}, store, now: () => new Date(at) });
  const say = async (site) => (await inZone('Asia/Kolkata', () => phone.number({ site, metric: 'visits', range: 'today' }))).sentence.text;
  assert.equal(await say('la'), 'About the same as usual');
  assert.equal(await say('gmt'), '8 more than usual', '24 against a third of 48');
  assert.equal(await say('all'), '8 more than usual', 'each by its own clock');
});

test('a few visits late in the day don’t make the morning’s usual zero', async () => {
  const t = '2027-01-01';
  const calendar = { async metrics({ from, to }) {
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, sessions: d === t ? 12 : 5 });
    return { days, totals: {}, currency: '', errors: [] };
  } };
  const history = { hours: async () => Array.from({ length: 24 }, (_, h) => (h > 18 ? 1 : 0)), timeZone: () => 'Etc/GMT' };
  const store = { async sites() { return [{ id: 'a', label: 'A', propertyId: '1' }]; } };
  const phone = createPhone({ calendar, history, engines: {}, store, now: () => new Date('2027-01-01T08:18:00Z') });
  assert.equal((await inZone('Asia/Kolkata', () => phone.number({ metric: 'visits', range: 'today' }))).sentence.text, '11 more than usual');
});

test('a week says how it compares with the one before', async () => {
  const n = await world().number({ metric: 'visits', range: '7d' });
  assert.equal(n.value, 760);
  assert.equal(n.sentence.text, '60 more than the 7 days before');
});

test('search uses the last day Google has reported, and names it', async () => {
  const n = await world().number({ metric: 'search', range: 'today' });
  assert.equal(n.value, 20);
  assert.equal(n.sentence.text, 'On Friday, about as usual');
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
  assert.deepEqual([n.value, n.line.points.at(-1).v], [14, 2]);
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
  await assert.rejects(world().number({ metric: 'goal:nope' }), /isn’t set up/);
  await assert.rejects(world().number({ range: 'never' }), /Unknown range/);
});

test('live adds sites up and puts sign-ups first', async () => {
  const l = await world().live();
  assert.equal(l.value, 3);
  assert.equal(l.points.at(-1), 3);
  assert.deepEqual(l.feed.map((f) => f.title), ['Signed up', 'Home']);
  assert.deepEqual([l.countries, l.devices], [[{ name: 'India', n: 3 }], [{ name: 'Phone', n: 2 }]]);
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

test('numbers from your own database join the menu, and a day without one stays a gap', async () => {
  const app = createPhone({
    store: { sites: async () => [{ id: 'a', label: 'A' }] },
    calendar: {
      metrics: async () => ({ totals: { sessions: 5, clicks: null }, days: [] }),
      breakdown: async () => ({ dates: ['2026-12-26', '2026-12-27', '2026-12-28'], errors: [], rows: [{ key: 'metric:m1', summary: 'average', days: [4, null, 6] }] }),
    },
    customMetrics: { list: async () => [{ id: 'm1', siteId: 'a', label: 'In use' }, { id: 'm2', siteId: 'gone', label: 'Other' }] },
  });
  assert.deepEqual((await app.menu({ site: 'a' })).numbers.filter((n) => n.id.startsWith('metric:')), [{ id: 'metric:m1', name: 'In use' }]);
  const got = await app.daily('a', 'metric:m1', '2026-12-26', '2026-12-28');
  assert.deepEqual([got.summary, got.days.map((d) => d.v)], ['average', [4, null, 6]]);
  await assert.rejects(app.daily('a', 'metric:m2', '2026-12-26', '2026-12-28'), /isn’t set up/);
});

test('a number turned off is out of Trends, per site, and at least one stays', async () => {
  const state = { sites: [{ id: 'a', label: 'A', propertyId: '1' }, { id: 'b', label: 'B', propertyId: '2' }] };
  const store = { sites: async () => state.sites, get: async () => state, update: async (fn) => { await fn(state); return state; } };
  const calendar = {
    metrics: async () => ({ totals: { sessions: 5, clicks: 2 }, days: [] }),
    breakdown: async () => ({ rows: [{ key: 'Sign-ups', value: 3, previous: 1 }] }),
  };
  const app = createPhone({ store, calendar });
  const ids = async (site) => (await app.menu({ site })).numbers.map((n) => n.id);
  await app.setShown({ site: 'a', id: 'search', on: false });
  assert.deepEqual(await ids('a'), ['live', 'visits', 'goal:Sign-ups']);
  assert.deepEqual([await ids('b'), await ids('all')], Array(2).fill(['live', 'visits', 'search', 'goal:Sign-ups']), 'each has its own');
  const { numbers, choices } = await app.menu({ site: 'a' });
  assert.deepEqual(choices.map((n) => n.on), [true, true, false, true]);
  assert.ok(numbers.every((n) => !('on' in n)));

  for (const id of ['live', 'goal:Sign-ups']) await app.setShown({ site: 'a', id, on: false });
  await assert.rejects(app.setShown({ site: 'a', id: 'visits', on: false }), /One number has to stay on/);
  assert.deepEqual(state.trendsOff, { a: ['search', 'live', 'goal:Sign-ups'] });
  await app.setShown({ site: 'a', id: 'search', on: true });
  assert.deepEqual(await ids('a'), ['visits', 'search']);

  await assert.rejects(app.setShown({ site: 'nope', id: 'search', on: false }), /Unknown site/);
  await assert.rejects(app.setShown({ site: 'a', id: 'nope', on: false }), /isn’t here any more/);
  for (const bad of [undefined, {}, { site: 'a', id: 'search' }, { site: 'a', id: 5, on: false }, { site: 'a', id: 'x'.repeat(301), on: true }]) await assert.rejects(app.setShown(bad), /Pick a number/);

  // With one site left, all of them is that one, and what was kept for the other goes with the next change.
  state.trendsOff.b = ['search'];
  state.sites.pop();
  await app.setShown({ site: 'all', id: 'search', on: false });
  assert.deepEqual([await ids('a'), await ids('all')], [['visits'], ['visits']]);
  assert.deepEqual(Object.keys(state.trendsOff), ['a']);
});

test('when every number left was turned off, the first one shows anyway', () => {
  const on = (ids, off) => choicesOf(ids.map((id) => ({ id })), off).filter((n) => n.on).map((n) => n.id);
  assert.deepEqual(on(['live', 'visits', 'search'], ['live', 'visits', 'search']), ['visits']);
  assert.deepEqual(on(['live'], ['live']), ['live']);
  assert.deepEqual(on([], ['live']), []);
});
