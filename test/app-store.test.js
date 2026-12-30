import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { createStore } from '../server/store.mjs';
import { createExtensionTracker, extensionView, parseAppStoreListing, parseExtensionInput, EXTENSION_ID_RE } from '../server/cws.mjs';
import { appStoreToken, cleanKey, createAppStore, parseReport, tally, tidyIds, typeOf } from '../server/app-store.mjs';
import { createOutcomes } from '../server/outcomes.mjs';
import { createProducts } from '../server/products.mjs';
import { digestText } from '../server/alerts.mjs';
import { deriveTerms } from '../server/mentions.mjs';
import { historyRange } from '../server/github.mjs';
import { installsLabel, isApp } from '../shared/stores.js';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const day = (ago) => new Date(NOW - ago * 86_400_000).toISOString().slice(0, 10);
const PEM = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' });
const CREDS = { issuerId: '57246542-96fe-1a63-e053-0824d011072a', keyId: '2X9R4HXF34', vendor: '85012345', key: PEM };

const HEAD = 'Provider\tProvider Country\tSKU\tDeveloper\tTitle\tVersion\tProduct Type Identifier\tUnits\tDeveloper Proceeds\tBegin Date\tEnd Date\tCustomer Currency\tCountry Code\tCurrency of Proceeds\tApple Identifier\tCustomer Price\tPromo Code\tParent Identifier\tSubscription\tPeriod\tCategory\tCMB';
const row = ({ sku = 'desk', title = 'Desk', type = '1F', units = 1, proceeds = 0, country = 'US', currency = 'USD', app = '111111', parent = ' ' }) =>
  ['APPLE', 'US', sku, 'Me', title, '1.0', type, units, proceeds, '12/01/2026', '12/01/2026', currency, country, currency, app, proceeds, ' ', parent, ' ', ' ', 'Utilities', ' '].join('\t');
const report = (...rows) => [HEAD, ...rows.map(row)].join('\n');

const reply = (status, body) => ({ ok: status < 400, status, arrayBuffer: async () => gzipSync(body), json: async () => ({ errors: [{ status: String(status), detail: body }] }) });

// A made-up App Store Connect: `days` maps a date to its report, or to a reply of its own.
// `shop`: what the store says about an app, by its ID.
async function setup(days = {}, { apps = ['ios-111111'], connect = true, shop = {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-appstore-'));
  const store = createStore(dir);
  await store.update((s) => { s.extensions = apps.map((id) => ({ id, store: 'appstore', label: id, history: [], imports: {} })); });
  const asked = [];
  const looked = [];
  let clock = NOW;
  const appStore = createAppStore({
    store, now: () => clock, log: {},
    fetchImpl: async (url, init) => {
      if (url.host === 'itunes.apple.com') {
        looked.push([url.searchParams.get('country'), url.searchParams.get('id')]);
        return { ok: true, json: async () => ({ results: url.searchParams.get('id').split(',').filter((id) => shop[id]).map((id) => ({ trackId: Number(id), ...shop[id] })) }) };
      }
      const date = url.searchParams.get('filter[reportDate]');
      asked.push({ date, url, auth: init.headers.Authorization });
      const d = days[date];
      return typeof d === 'object' ? d : d ? reply(200, d) : reply(404, date >= day(1) ? 'Report is not available yet.' : 'There were no sales for the date specified.');
    },
  });
  if (connect) {
    await appStore.connect(CREDS);
    await appStore.sync();
  }
  return { dir, store, appStore, asked, looked, shop, days, later: (ms) => { clock += ms; }, done: () => rm(dir, { recursive: true, force: true }) };
}

test('an App Store link names the app and its country; a TestFlight link says why it can’t be used', () => {
  assert.deepEqual(parseExtensionInput('https://apps.apple.com/de/app/cool-desk/id6445870319?l=en'), { store: 'appstore', ref: '6445870319', country: 'de' });
  assert.deepEqual(parseExtensionInput('https://apps.apple.com/app/id6445870319', 'chrome'), { store: 'appstore', ref: '6445870319', country: 'us' });
  assert.deepEqual(parseExtensionInput('id6445870319', 'appstore'), { store: 'appstore', ref: '6445870319', country: 'us' });
  assert.throws(() => parseExtensionInput('https://testflight.apple.com/join/abc'), /TestFlight/);
  assert.throws(() => parseExtensionInput('my app', 'appstore'), /App Store link/);
  assert.ok(EXTENSION_ID_RE.test('ios-6445870319') && !EXTENSION_ID_RE.test('ios-x'));
});

test('Apple’s lookup becomes a listing with no user count, and an unrated app has no rating', () => {
  const app = { trackName: 'Desk', version: '2.1', currentVersionReleaseDate: '2026-11-27T14:02:07Z', averageUserRating: 4.6432, userRatingCount: 87, artworkUrl100: 'https://a/i.png' };
  assert.deepEqual(parseAppStoreListing({ results: [app] }), { title: 'Desk', users: null, usersPlus: false, rating: 4.6, ratings: 87, version: '2.1', updated: 'November 27, 2026', icon: 'https://a/i.png' });
  assert.equal(parseAppStoreListing({ results: [{ ...app, averageUserRating: 0, userRatingCount: 0 }] }).rating, null);
  assert.equal(parseAppStoreListing({ resultCount: 0, results: [] }), null);
});

test('an app is tracked in the country of its link, then and on every later check', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-appstore-'));
  const urls = [];
  let results = [{ trackName: 'Desk', version: '1.0', userRatingCount: 0 }];
  const tracker = createExtensionTracker({ store: createStore(dir), log: {}, fetchImpl: async (url) => { urls.push(String(url)); return { ok: true, status: 200, json: async () => ({ results }), text: async () => '' }; } });
  try {
    assert.equal((await tracker.add('https://apps.apple.com/de/app/desk/id111111', '', 'chrome')).id, 'ios-111111');
    await tracker.snapshot('ios-111111');
    assert.deepEqual(urls.at(-1), 'https://itunes.apple.com/lookup?id=111111&country=de');
    const view = extensionView((await tracker.list())[0], { start: '2000-01-01', end: '2100-01-01', dates: [] });
    assert.deepEqual([view.storeLabel, view.url, view.country], ['App Store', 'https://apps.apple.com/de/app/id111111', 'de']);
    results = [];
    await assert.rejects(tracker.add('https://apps.apple.com/fr/app/x/id222222'), (e) => /FR App Store/.test(e.message) && /TestFlight/.test(e.hint));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the token is a short-lived ES256 JWT Apple can check, and a key pasted on one line still works', () => {
  const pem = cleanKey(PEM.replace(/\n/g, ' '));
  const [head, body, sig] = appStoreToken({ ...CREDS, key: pem }, NOW).split('.');
  const read = (s) => JSON.parse(Buffer.from(s, 'base64url'));
  assert.deepEqual(read(head), { alg: 'ES256', kid: CREDS.keyId, typ: 'JWT' });
  const claims = read(body);
  assert.deepEqual([claims.iss, claims.aud], [CREDS.issuerId, 'appstoreconnect-v1']);
  assert.ok(claims.exp - claims.iat <= 1200);
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key: createPublicKey(PEM), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.throws(() => cleanKey('hello'), /whole \.p8/);
  assert.throws(() => cleanKey(generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })), /isn’t an App Store Connect key/);
});

test('a report counts first downloads, keeps updates and repeats apart, and puts purchases with their app', () => {
  assert.deepEqual(['1', '1F', '1T', 'F1', '1EP', '3F', '7', 'F7', 'IA1', 'IAY-M', 'FI1', 'IA3', ''].map(typeOf),
    ['downloads', 'downloads', 'downloads', 'downloads', 'downloads', 'again', 'updates', 'updates', 'purchases', 'purchases', 'purchases', '', '']);
  const rows = parseReport(report(
    { units: 5 }, { units: 2, country: 'DE' }, { units: -1, proceeds: 0.7 }, { type: '3F', units: 3 }, { type: '7F', units: 40 },
    { type: 'IAY', units: 2, proceeds: 1.4, sku: 'pro', app: '999999', parent: 'desk' }, { app: '222222', units: 50 },
  ));
  assert.deepEqual(tally(rows, new Set(['111111']), { desk: '111111' }), { 111111: { d: 7, r: 3, u: 40, b: 2, c: { US: 5, DE: 2 }, p: { USD: 2.1 } } });
  assert.throws(() => parseReport('a\tb\n1\t2'), /layout/);
});

test('a year is read once; a day Apple hasn’t published is unknown and asked for again', async () => {
  const t = await setup({ [day(2)]: report({ units: 4 }), [day(3)]: report({ units: 6 }, { type: 'IA1', units: 1, proceeds: 2, parent: 'desk', app: '9', sku: 'pro' }) });
  try {
    assert.deepEqual(await t.appStore.installDays('ios-111111', [day(4), day(3), day(2), day(1), day(0)]), [0, 6, 4, null, null]);
    const q = t.asked[0].url.searchParams;
    assert.deepEqual(['frequency', 'reportType', 'reportSubType', 'version', 'vendorNumber'].map((k) => q.get(`filter[${k}]`)), ['DAILY', 'SALES', 'SUMMARY', '1_0', '85012345']);
    assert.equal(new Set(t.asked.slice(1).map((a) => a.date)).size, 365);
    const before = t.asked.length;
    t.days[day(1)] = report({ units: 9 });
    await t.appStore.sync();
    assert.deepEqual(t.asked.slice(before).map((a) => a.date), [day(1)]);
    assert.deepEqual(await t.appStore.installDays('ios-111111', [day(1)]), [9]);
    const view = await t.appStore.view('ios-111111', historyRange('7d', NOW));
    assert.deepEqual([view.status, view.downloads, view.previous, view.purchases, view.proceeds, view.through], ['ready', 19, 0, 1, [{ currency: 'USD', amount: 2 }], day(1)]);
    assert.deepEqual(view.countries, [{ country: 'US', downloads: 19 }]);
    // Each number on the app's page has its own days, unknown where Apple hasn't reported.
    assert.deepEqual([view.days, view.updateDays, view.salesDays].map((d) => d.length), [7, 7, 7]);
    assert.equal(view.salesDays.reduce((n, v) => n + v, 0), 2);
  } finally {
    await t.done();
  }
});

test('an app added later gets its past filled in too', async () => {
  const t = await setup({ [day(5)]: report({ units: 1 }, { app: '222222', sku: 'two', units: 8 }) });
  try {
    await t.store.update((s) => { s.extensions.push({ id: 'ios-222222', store: 'appstore', label: 'Two', history: [], imports: {} }); });
    assert.deepEqual(await t.appStore.installDays('ios-222222', [day(5)]), [null], 'not read for it yet, so not zero');
    await t.appStore.sync();
    assert.deepEqual(await t.appStore.installDays('ios-222222', [day(5), day(6)]), [8, 0]);
    assert.deepEqual(await t.appStore.installDays('ios-111111', [day(5)]), [1]);
  } finally {
    await t.done();
  }
});

test('with no app in Kauzl yet, the ones in Apple’s reports are found and can be added', async () => {
  const two = { app: '222222', sku: 'two', title: 'Two in the report' };
  const t = await setup({
    [day(2)]: report({ ...two, country: 'IN', units: 5 }, { ...two, country: 'US', units: 1 }, { app: '333333', sku: 'gone', title: 'Gone' }),
    [day(3)]: report({ app: '9', type: 'IA1', title: 'Pro plan', parent: 'two' }),
  }, { apps: [], shop: { 222222: { trackName: 'Two', artworkUrl100: 'https://a/2.png' } } });
  try {
    const { found, error } = await t.appStore.status();
    assert.deepEqual([found, error], [[{ id: 'ios-222222', name: 'Two', icon: 'https://a/2.png', link: 'https://apps.apple.com/in/app/id222222' }], ''], 'one that’s not on sale, and a purchase, are left out');
    assert.deepEqual(t.looked.sort(), [['in', '222222'], ['us', '333333']]);
    const before = t.asked.length;
    await t.appStore.sync();
    assert.ok(t.asked.length - before < 10, 'only the newest days after the first look');
    assert.equal((await t.appStore.status()).found[0].name, 'Two', 'the store’s name, not the report’s');
    // Added: it leaves the list, and its past is read without waiting for the next round.
    await t.store.update((s) => { s.extensions.push({ id: 'ios-222222', store: 'appstore', label: 'Two', history: [], imports: {} }); });
    await t.appStore.added();
    await t.appStore.sync();
    assert.deepEqual(await t.appStore.installDays('ios-222222', [day(3), day(2)]), [0, 6]);
    assert.deepEqual((await t.appStore.status()).found, []);
  } finally {
    await t.done();
  }
});

test('an account connected before names were kept is looked through once', async () => {
  const t = await setup({ [day(9)]: report({ units: 2 }, { app: '222222', sku: 'two', title: 'Two' }) }, { shop: { 222222: { trackName: 'Two' } } });
  try {
    assert.deepEqual((await t.appStore.status()).found.map((a) => a.name), ['Two']);
    await t.store.update((s) => { delete s.appStore.found; });
    await t.appStore.sync();
    assert.deepEqual((await t.appStore.status()).found.map((a) => a.name), ['Two']);
    const before = t.asked.length;
    await t.appStore.sync();
    assert.deepEqual(t.asked.slice(before).map((a) => a.date), [day(1)]);
    assert.deepEqual(await t.appStore.installDays('ios-111111', [day(9)]), [2]);
  } finally {
    await t.done();
  }
});

test('the words copied beside an ID are left out', () => {
  assert.deepEqual(tidyIds({ issuerId: `Issuer ID\n${CREDS.issuerId} Copy`, keyId: ' 2X9R4HXF34 ', vendor: 'Vendor # 85012345' }), { issuerId: CREDS.issuerId, keyId: '2X9R4HXF34', vendor: '85012345' });
  assert.equal(tidyIds({ vendor: '12 and 34567' }).vendor, '12 and 34567', 'two numbers: it can’t tell which');
});

test('a key Apple refuses isn’t saved, a saved one never leaves the server, and disconnecting deletes it with its numbers', async () => {
  const t = await setup({ [day(3)]: reply(403, 'Forbidden') }, { connect: false });
  try {
    await assert.rejects(t.appStore.connect(CREDS), (e) => /can’t read sales reports/.test(e.message) && /Sales and Reports/.test(e.hint));
    await assert.rejects(t.appStore.connect({ ...CREDS, vendor: 'abc' }), /vendor number/);
    await assert.rejects(t.appStore.connect({ ...CREDS, key: '' }), /private key/);
    assert.equal((await t.store.get()).sources.appStoreKey, undefined);
    t.days[day(3)] = reply(400, 'Invalid vendor number specified.');
    await assert.rejects(t.appStore.connect(CREDS), /doesn’t know that vendor number/);
    delete t.days[day(3)];
    await t.appStore.connect(CREDS);
    await t.appStore.sync();
    assert.ok(!JSON.stringify([await t.appStore.status(), await t.appStore.view('ios-111111', historyRange('7d', NOW))]).includes('PRIVATE'));
    await t.appStore.connect({ ...CREDS, key: '' }); // a blank key keeps the saved one
    await t.appStore.sync();
    await t.appStore.disconnect();
    const saved = await readFile(join(t.dir, 'studio.json'), 'utf8');
    assert.ok(!saved.includes('PRIVATE') && !JSON.parse(saved).appStore);
    assert.equal((await t.appStore.view('ios-111111', historyRange('7d', NOW))).status, 'off');
    await assert.rejects(t.appStore.installDays('ios-111111', [day(2)]), (e) => e.kind === 'needs-app-store');
  } finally {
    await t.done();
  }
});

test('a key that stops working says so, keeps what was read, and isn’t tried again on every visit', async () => {
  const t = await setup({ [day(2)]: report({ units: 4 }) });
  try {
    t.days[day(1)] = reply(401, 'Unauthorized');
    await assert.rejects(t.appStore.sync(), /didn’t accept this key/);
    assert.match((await t.appStore.status()).error, /didn’t accept/);
    assert.deepEqual(await t.appStore.installDays('ios-111111', [day(2)]), [4]);
    const before = t.asked.length;
    t.later(86_400_000);
    await t.appStore.freshen();
    assert.equal(t.asked.length, before);
  } finally {
    await t.done();
  }
});

const site = { id: 's1', label: 'Desk', host: 'desk.com' };
const outcomes = (extensionIds, installDays, goals = [{ label: 'Downloads', source: 'installs', role: 'outcome' }]) => createOutcomes({
  store: { sites: async () => [site] }, products: { list: async () => [{ id: 'p', siteId: 's1', repos: [], extensionIds }] },
  auth: { installsToken: async () => 't' }, listingProperty: async () => null, installDays, siteConfig: { applied: async () => ({ goals }) },
});

test('downloads work as a goal: unknown days are left out, and a missing key says so', async () => {
  const from = '2026-12-20';
  const known = await outcomes(['ios-111111'], async (id, dates) => dates.map((d) => (d > '2026-12-23' ? null : 2))).goalDays(site, from, '2026-12-25');
  assert.deepEqual(known.rows.map((r) => [r.date, r.value]), ['20', '21', '22', '23'].map((d) => [`2026-12-${d}`, 2]));
  assert.equal(known.goals[0].late, true, 'so a missing day reads as not reported, not as zero');
  // With an extension beside it, the days Apple hasn't sent still count the extension.
  const both = await outcomes(['ios-111111', 'x'], async (id, dates) => dates.map(() => (isApp(id) ? null : 3))).goalDays(site, from, from);
  assert.deepEqual(both.rows.map((r) => r.value), [3]);
  const none = await outcomes(['ios-111111'], async () => { throw Object.assign(new Error('key'), { kind: 'needs-app-store' }); }).goalDays(site, from, from);
  assert.deepEqual([none.rows, none.blocked], [[], [{ key: 'Downloads', why: 'appkey' }]]);
});

test('store numbers are named for what they are', () => {
  assert.deepEqual([[], ['x'], ['ios-1'], ['ios-1', 'x']].map(installsLabel), ['Extension installs', 'Extension installs', 'App Store downloads', 'Store installs']);
  assert.deepEqual(deriveTerms({ extensions: [{ id: 'ios-6445870319' }] }).map((t) => t.term), ['id6445870319']);
  const text = digestText({ day: 'd', sites: [], alerts: [], extensions: [{ id: 'ios-1', label: 'Desk', users: null, rating: 4.6, installs: 12 }, { id: 'ios-2', label: 'New', users: null, rating: null }] });
  assert.match(text, /Desk: 12 App Store downloads, 4\.6★/);
  assert.ok(!/users|New/.test(text));
});

test('a product with an app shows its downloads without inventing listing views', async () => {
  const history = [{ date: day(1), users: null, rating: 4.6, ratings: 9, version: '1.0' }];
  const products = createProducts({
    store: { get: async () => ({ products: [{ id: 'desk', label: 'Desk', siteId: '', repos: [], extensionIds: ['ios-111111'], keywords: [], domains: [] }], extensions: [], sites: [] }), sites: async () => [] },
    auth: {}, extensions: { list: async () => [{ id: 'ios-111111', store: 'appstore', label: 'Desk', history, imports: {} }] },
    listingProperty: async () => { throw new Error('never asked for an app'); }, githubDb: () => null,
    appStore: { installDays: async (id, dates) => dates.map((_, i) => (i === dates.length - 1 ? null : 1)) },
  });
  const view = await products.get('desk', '7d');
  const installs = view.kpis.find((k) => k.key === 'installs');
  assert.equal(installs.value, 6);
  assert.equal(installs.meta, 'from the App Store');
  assert.equal(view.series.listingViews, undefined);
});
