import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addDays, createCalendarStore } from '../server/calendar-store.mjs';
import { createCalendar } from '../server/calendar.mjs';
import { createStore } from '../server/store.mjs';
import { createVisits } from '../server/visits.mjs';
import { createPlausible } from '../server/plausible.mjs';
import { createPostHog } from '../server/posthog.mjs';
import { topOf } from '../server/phone-home-sites.mjs';

const NOW = new Date(2026, 10, 2, 15, 0, 0).getTime();
const range = (from, to) => (from > to ? [] : [from, ...range(addDays(from, 1), to)]);
const SITE = { id: 'a', label: 'A', host: 'www.a.com' };

// A service that counts one site: 10 visits a day, all from Hacker News.
function service({ on = true, id = 'a.com', people = 8, ...more } = {}) {
  const s = { on, id, down: false, asked: 0 };
  return Object.assign(s, {
    status: async () => ({ keySource: s.on ? 'settings' : '', ...more }),
    matches: async ([site]) => { if (s.down) throw new Error('down'); return { [site.id]: { siteId: s.id, manual: false } }; },
    days: async (_, from, to) => { s.asked += 1; if (s.down) throw new Error('down'); return range(from, to).filter((d) => d > '2026-10-20').map((date) => ({ date, sessions: 10, users: people, views: 20 })); },
    by: async (_, dim, from, to) => range(from, to).map((date) => ({ date, key: dim === 'source' ? 'news.ycombinator.com' : '/', value: 10 })),
  });
}

async function withHistory(services, fn, site = SITE) {
  const dir = await mkdtemp(join(tmpdir(), 'visits-'));
  const store = createStore(dir);
  await store.update((s) => { s.showDemo = false; s.sites = [site]; });
  const history = createCalendarStore({ dbPath: join(dir, 'calendar.db'), store, visits: createVisits(services), auth: { token: async () => { throw new Error('Google must not be asked'); } }, now: () => NOW, log: {} });
  try {
    await fn({ store, history, calendar: createCalendar({ store, history, annotations: { list: async () => [] }, now: () => NOW }) });
  } finally {
    history.stop();
    await rm(dir, { recursive: true, force: true });
  }
}

test('the first connected service that knows the site counts it, and one that is down keeps its place', async () => {
  const plausible = service({ on: false });
  const posthog = service({ projectId: '7' });
  const cloudflare = service({ id: 'tag' });
  const visits = createVisits({ plausible, posthog, cloudflare });
  const last = { key: 'posthog', id: 'a.com', project: '7' };
  assert.deepEqual(await visits.of(SITE), last);
  posthog.down = true;
  assert.deepEqual(await visits.of(SITE, last), last);
  assert.deepEqual(await visits.of(SITE), { key: 'cloudflare', id: 'tag' });
  // PostHog leaves out a site nobody visited this month; another project is another count.
  Object.assign(posthog, { down: false, id: '' });
  assert.deepEqual(await visits.of(SITE, last), last);
  assert.deepEqual(await visits.of(SITE, { ...last, project: '8' }), { key: 'cloudflare', id: 'tag' });
  Object.assign(cloudflare, { down: true });
  await assert.rejects(visits.of(SITE), /down/);
  cloudflare.on = false;
  assert.equal(await visits.of(SITE), null);
});

test('without Google Analytics, days, lists and Trends come from the service that counts the site', async () => {
  const plausible = service();
  await withHistory({ plausible }, async ({ history, calendar }) => {
    const { days } = await calendar.metrics({ site: 'a', from: '2026-10-30', to: '2026-11-01' });
    assert.ok(days.some((d) => d.sessions === 10 && d.users === 8), JSON.stringify(days));
    const list = await calendar.breakdown({ site: 'a', by: 'source', from: '2026-11-01', to: '2026-11-01' });
    assert.equal(list.rows[0].value, 10);
    assert.equal(await calendar.counts(SITE), true);
    assert.equal(history.status().sites[0].from, 'Plausible');
    assert.equal(await history.hours(SITE, '2026-11-01'), null);
    // An outage answers from what's kept; disconnecting forgets it.
    plausible.down = true;
    assert.ok((await calendar.metrics({ site: 'a', from: '2026-10-30', to: '2026-11-01' })).days.some((d) => d.sessions === 10));
    plausible.on = false;
    assert.equal((await calendar.metrics({ site: 'a', from: '2026-10-30', to: '2026-11-01' })).days[0].sessions, null);
    assert.equal(await calendar.counts(SITE), false);
  });
});

test('visits without people leave people unknown, not zero', async () => withHistory({ cloudflare: service({ people: null }) }, async ({ calendar }) => {
  const { days } = await calendar.metrics({ site: 'a', from: '2026-10-30', to: '2026-11-01' });
  assert.ok(days.some((d) => d.sessions === 10));
  assert.ok(days.every((d) => d.users === null));
}));

test('a site with Google Analytics never asks the others', async () => {
  const plausible = service();
  await withHistory({ plausible }, async ({ history }) => {
    assert.equal(await history.via({ ...SITE, propertyId: '1' }), null);
    await history.syncAll();
    assert.equal(plausible.asked, 0);
  }, { ...SITE, propertyId: '1' });
});

test('Home names whoever is late', () => {
  const site = (from) => ({ key: from, site: from, label: from, host: '', measured: true, from, visits: [{ date: '2026-10-31', v: 3 }] });
  const more = (...from) => topOf(from.map(site), { today: '2026-11-02', uptime: new Map() }).more;
  assert.match(more('Google'), /^Google hasn’t counted yesterday yet/);
  assert.match(more('Plausible'), /^Plausible hasn’t/);
  assert.match(more('Google', 'Cloudflare'), /^Yesterday isn’t counted yet/);
});

const saved = async (sources, more, fn) => {
  const dir = await mkdtemp(join(tmpdir(), 'visits-svc-'));
  try {
    const store = createStore(dir);
    await store.update((s) => { s.sources = sources; Object.assign(s, more); });
    await fn(store);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

test('Plausible: visits by day, and by where they came from', async () => saved({ plausibleKey: 'k' }, {}, async (store) => {
  const asked = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    asked.push(body);
    return Response.json({ results: body.dimensions.length === 1 ? [{ dimensions: ['2026-10-30'], metrics: [5, 4, 9] }] : [{ dimensions: ['2026-10-30', 'Direct / None'], metrics: [3] }, { dimensions: ['2026-10-30', 'Google'], metrics: [2] }] });
  };
  const p = createPlausible({ store, env: {}, fetchImpl });
  assert.deepEqual(await p.days('a.com', '2026-10-30', '2026-10-30'), [{ date: '2026-10-30', sessions: 5, users: 4, views: 9 }]);
  assert.deepEqual(await p.by('a.com', 'source', '2026-10-30', '2026-10-30'), [{ date: '2026-10-30', key: '(direct)', value: 3 }, { date: '2026-10-30', key: 'Google', value: 2 }]);
  await p.by('a.com', 'page', '2026-10-30', '2026-10-30');
  assert.deepEqual(asked.map((b) => b.dimensions), [['time:day'], ['time:day', 'visit:source'], ['time:day', 'visit:entry_page']]);
}));

test('PostHog: a visit is a session, on the day it began, and no list stops at 100 rows', async () => saved({ posthogKey: 'k' }, { posthog: { projectId: '7' } }, async (store) => {
  const asked = [];
  const fetchImpl = async (url, init) => {
    const sql = JSON.parse(init.body).query.query;
    asked.push(sql);
    if (sql.includes('AS key')) return Response.json({ columns: ['day', 'key', 'visits'], results: [['2026-10-30', '$direct', 3], ['2026-10-30', 'www.google.com', 2]] });
    if (sql.includes('AS sessions')) return Response.json({ columns: ['day', 'sessions', 'bounced'], results: [['2026-10-30', 5, 1]] });
    return Response.json({ columns: ['day', 'visitors', 'pageviews'], results: [['2026-10-30', 4, 9]] });
  };
  const p = createPostHog({ store, env: {}, fetchImpl });
  assert.deepEqual(await p.days('a.com', '2026-10-30', '2026-10-30'), [{ date: '2026-10-30', sessions: 5, users: 4, views: 9 }]);
  assert.deepEqual((await p.by('a.com', 'source', '2026-10-30', '2026-10-30')).map((r) => [r.key, r.value]), [['(direct)', 3], ['google.com', 2]]);
  assert.ok(asked.every((sql) => / LIMIT \d+$/.test(sql)));
}));
