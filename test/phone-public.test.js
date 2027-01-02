import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extensionVersions } from '../server/annotations.mjs';
import { addDays, createCalendar } from '../server/calendar.mjs';
import { createExtensionTracker, isoDay, parseAppStoreVersions, parseFirefoxVersions } from '../server/cws.mjs';
import { openWritable } from '../server/github-sync.mjs';
import { createPhoneHome } from '../server/phone-home.mjs';
import { longAgo } from '../server/phone-home-store.mjs';
import { createPhone } from '../server/phone.mjs';
import { createPhonePublic, listingDays } from '../server/phone-public.mjs';
import { createPhoneTrend } from '../server/phone-trend.mjs';
import { createStore } from '../server/store.mjs';
import { grown } from '../web/phone-app/trends.js';

const T = new Date().toLocaleDateString('en-CA');
const back = (n) => addDays(T, -n);

const page = (items) => `<html><script type="application/json" id="serialized-server-data">${JSON.stringify({ data: [{ data: { shelfMapping: { mostRecentVersion: { seeAllAction: { pageData: { shelves: [{ items }] } } } } } }] })}</script></html>`;

test('every version of an app is read from its own page, with its day and notes', () => {
  assert.deepEqual(parseAppStoreVersions(page([
    { primarySubtitle: '1.1', secondarySubtitle: 'Sat Dec 26 2026 21:48:45 GMT+0000 (Coordinated Universal Time)', text: 'Dark mode' },
    { primarySubtitle: '1.0', secondarySubtitle: 'Tue Dec 01 2026 08:00:00 GMT+0000 (Coordinated Universal Time)' },
    { primarySubtitle: '', secondarySubtitle: 'soon' },
  ])), [{ version: '1.1', date: '2026-12-26', notes: 'Dark mode' }, { version: '1.0', date: '2026-12-01', notes: '' }]);
  assert.deepEqual([parseAppStoreVersions('<html></html>'), parseAppStoreVersions('<script id="serialized-server-data">{</script>')], [[], []]);
  assert.deepEqual(parseFirefoxVersions({ results: [{ version: '2.0', file: { created: '2026-11-02T10:00:00Z' }, release_notes: { 'en-US': '<ul><li>Faster &amp; smaller</li></ul>' } }] }), [{ version: '2.0', date: '2026-11-02', notes: 'Faster & smaller' }]);
  // A store's day has no time zone: it's that day wherever this runs.
  assert.deepEqual([isoDay('December 24, 2026'), isoDay('soon')], ['2026-12-24', '']);
});

test('the versions are only read again when there is a new one, and a failure waits for next time', async () => {
  const store = createStore(mkdtempSync(join(tmpdir(), 'public-')));
  let version = '1.0';
  let broken = true;
  const pages = [];
  const tracker = createExtensionTracker({ store, log: {}, fetchImpl: async (url) => {
    if (String(url).includes('/lookup')) return { ok: true, status: 200, json: async () => ({ results: [{ trackName: 'Desk', version, releaseDate: '2026-12-01T08:00:00Z', userRatingCount: 0 }] }) };
    pages.push(version);
    return broken ? { ok: false, status: 500 } : { ok: true, status: 200, text: async () => page([{ primarySubtitle: '1.0', secondarySubtitle: '2026-12-01T08:00:00Z' }]) };
  } });
  await tracker.add('https://apps.apple.com/us/app/desk/id111111');
  assert.equal((await tracker.list())[0].versions, undefined);
  broken = false;
  await tracker.snapshot('ios-111111');
  await tracker.snapshot('ios-111111');
  const [app] = await tracker.list();
  assert.deepEqual([app.released, app.versions], ['2026-12-01', [{ version: '1.0', date: '2026-12-01', notes: '' }]]);
  version = '1.1';
  await tracker.snapshot('ios-111111');
  assert.deepEqual(pages, ['1.0', '1.0', '1.1']);
});

test('each version is an event on the day it came out, and the first one says so', () => {
  const app = { id: 'ios-1', store: 'appstore', label: 'Desk', released: '2026-12-01', versions: [{ version: '1.1', date: '2026-12-20', notes: 'Dark mode' }, { version: '1.0', date: '2026-12-02', notes: '' }], history: [{ date: '2026-12-28', version: '1.1' }] };
  assert.deepEqual(extensionVersions([app]).map((e) => [e.date, e.label, Boolean(e.first), e.notes || '', e.place]), [['2026-12-01', 'Desk first came out', true, '', 'App Store'], ['2026-12-20', 'Desk v1.1', false, 'Dark mode', 'App Store']]);
  // Chrome only says when the newest one came out.
  assert.deepEqual(extensionVersions([{ id: 'a', label: 'Tab', history: [{ date: '2026-12-28', version: '2.0', out: '2026-12-24' }] }]).map((e) => [e.date, e.label]), [['2026-12-24', 'Tab v2.0']]);
});

test('days before a listing was first checked are unknown, and long ago is said in words', () => {
  assert.deepEqual(listingDays({ history: [{ date: '2026-12-02', users: 5 }, { date: '2026-12-04', users: 7 }] }, 'users', ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']), [null, 5, 5, 7]);
  assert.deepEqual(['2026-12-29', '2026-12-28', '2026-12-26', '2026-07-29', '2024-12-29'].map((d) => longAgo(d, '2026-12-29')), ['today', 'yesterday', 'three days ago', 'about five months ago', 'about two years ago']);
});

// A product with a website nobody was counted on, and one that is only an app.
async function world({ added = 0 } = {}) {
  const store = createStore(mkdtempSync(join(tmpdir(), 'public-')));
  await store.update((s) => ({ ...s, sites: [{ id: 's1', label: 'Desk', host: 'desk.test' }],
    products: [{ id: 'p1', label: 'Desk', siteId: 's1', extensionIds: ['a'], repos: ['me/desk'] }, { id: 'p2', label: 'Pocket', siteId: '', extensionIds: ['ios-1'], repos: [] }],
    extensions: [
      { id: 'a', label: 'Desk', version: '2.0', history: [{ date: back(added + 3), users: 100, rating: 4.9, ratings: 7, version: '2.0', out: back(added + 9) }, { date: T, users: 110, rating: 4.9, ratings: 7, version: '2.0', out: back(added + 9) }] },
      { id: 'ios-1', store: 'appstore', label: 'Pocket', released: back(200), versions: [{ version: '1.1', date: back(5), notes: 'Dark mode' }, { version: '1.0', date: back(200), notes: '' }], history: [{ date: back(added), users: null, rating: 5, ratings: 3, version: '1.1', out: back(5) }] },
    ] }));
  const db = openWritable(join(store.dir, 'github.db'));
  db.prepare("INSERT INTO repos (id, name, private) VALUES (1, 'me/desk', 0)").run();
  db.prepare("INSERT INTO repo_stats (repo_id, date, stars) VALUES (1, ?, 2)").run(`${T}T00:00:00Z`);
  for (const [who, day] of [['ana', back(40)], ['bo', back(2)]]) db.prepare('INSERT INTO stargazers (repo_id, login, at) VALUES (1, ?, ?)').run(who, `${day}T10:00:00Z`);
  db.prepare("INSERT INTO sync_meta VALUES ('stars:1', '2')").run();
  db.close();
  const githubDbPath = () => join(store.dir, 'github.db');
  const annotations = { list: async ({ from, to, scopes }) => extensionVersions((await store.get()).extensions).filter((e) => e.date >= from && e.date <= to && (!scopes || scopes.includes(e.scope))) };
  const calendar = createCalendar({ store, annotations, githubDbPath, history: { series: async () => ({ ga: null, sc: null }) } });
  const phone = createPhone({ calendar, store, open: createPhonePublic({ store, calendar, githubDbPath }) });
  const home = createPhoneHome({ calendar, store, products: { list: async () => (await store.get()).products }, githubDbPath, registeredOn: async () => back(800), feed: { get: async () => ({ today: T, items: [], warnings: [], openSource: [], errors: [] }) } });
  return { ...phone, ...createPhoneTrend({ phone, calendar }), ...home };
}

test('Trends has the numbers anybody can see, also for a product that is only an app', async () => {
  const w = await world();
  const all = await w.menu();
  assert.deepEqual(all.sites.map((s) => [s.id, s.name, Boolean(s.alone)]), [['s1', 'Desk', false], ['product:p2', 'Pocket', true]]);
  assert.deepEqual((await w.menu({ site: 's1' })).numbers.map((n) => n.name), ['In use', 'Stars']);
  assert.deepEqual((await w.menu({ site: 'product:p2' })).numbers.map((n) => n.id), ['store:ratings']);
  assert.deepEqual((await w.sites()).sites.map((s) => s.id), ['s1'], 'only a website can be shared to');
  await assert.rejects(w.menu({ site: 'product:gone' }), /Unknown site/);

  const used = await w.trend({ site: 's1', metric: 'store:users' });
  assert.deepEqual([used.days.at(-1), used.days.at(-4).v, used.days.at(-5).v], [{ date: T, v: 110, usual: null }, 100, null]);
  assert.deepEqual(used.did.map((e) => [e.title, e.effect, e.open.thing.place]), [['Desk v2.0', '', 'Chrome Web Store']]);
  assert.equal(grown(used.days.at(-1), used.days, used).startsWith('10 more than on '), true);
  const rated = await w.trend({ site: 'product:p2', metric: 'store:ratings' });
  assert.deepEqual(rated.did.map((e) => e.title), ['Pocket v1.1', 'Pocket first came out']);
  assert.equal(grown(rated.days.at(-1), rated.days, rated), 'counted from this day on');
});

test('stars are a graph that goes back to the first one, with who gave them', async () => {
  const stars = await (await world()).trend({ site: 'all', metric: 'stars' });
  assert.deepEqual([stars.days.at(-1).v, stars.days.at(-4).v, stars.unit], [2, 1, ['star', 'stars']]);
  assert.deepEqual(stars.people.map((p) => p.login), ['bo', 'ana']);
});

test('a running total in one sentence is where it stands, never the days added up', async () => {
  const n = await (await world()).number({ site: 's1', metric: 'store:users', range: '7d' });
  assert.deepEqual([n.value, n.line.points.at(-1).v], [110, 110]);
  assert.deepEqual((await (await world()).number({ site: 's1', metric: 'store:users' })).sentence.text, '10 more than the day before');
});

test('Home tells about an app the week it is added, on its own Home, and when there is no other news', async () => {
  const titles = (got) => got.cards.filter((c) => c.type === 'post').map((c) => c.title);
  const fresh = await (await world()).home();
  assert.deepEqual([fresh.top, fresh.errors], [null, []]);
  assert.deepEqual([titles(fresh).length, ...titles(fresh).slice(0, 2)], [4, 'Somebody gave you a star', '110 people use Desk']);
  assert.match(titles(fresh)[2], /^Pocket first came out on /);
  assert.deepEqual(fresh.cards[1].open, { number: { site: 's1', metric: 'store:users' } });
  assert.deepEqual(fresh.cards[2].open.thing.rows.map((r) => r.title), ['Version 1.1', 'Version 1.0']);
  const own = await (await world({ added: 90 })).home({ of: 'product:p2' });
  assert.deepEqual(titles(own).map((t) => t.replace(/ on .*/, '')), ['Pocket first came out', 'Version 1.1 came out', '3 people gave Pocket 5 out of 5']);
  assert.equal(own.cards[1].quote, 'Dark mode');
  assert.equal(own.cards[2].open.number.site, 'product:p2');
});
