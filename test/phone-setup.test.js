import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExtensionTracker } from '../server/cws.mjs';
import { appsOf, createPhoneSetup, searchFor, websitesIn } from '../server/phone-setup.mjs';
import { createProducts } from '../server/products.mjs';
import { createStore } from '../server/store.mjs';
import { createStoreSearch, hostIn, parseAppStoreSearch, parseChromeSearch, parseFirefoxSearch, rank } from '../server/store-search.mjs';
import { keeps } from '../web/phone-app/saved.js';
import { belongsTo, country, nextOf, partsOf } from '../web/phone-app/setup.js';

const cache = { wrap: (key, ttl, fresh, load) => load() };
const ID = 'abcdefghijklmnopabcdefghijklmnop';
const CHROME = `<h1>Search results</h1><div data-item-id="${ID}" jsname="x"><img src="https://lh3.googleusercontent.com/banner=s275-w275-h175"><img src="https://lh3.googleusercontent.com/icon=s60" srcset="https://lh3.googleusercontent.com/icon=s120 2x"><div><h2 class="a">Tabs &amp; Notes</h2></div><p class="b"><svg width="24"><path d="M0 0"/></svg><span class="c">notes.example</span></p></div><div data-item-id="bad"><h2>No ID</h2></div>`;
const answer = (body, ok = true) => ({ ok, status: ok ? 200 : 503, json: async () => body, text: async () => body });

test('each store’s answer becomes the same kind of row', () => {
  assert.deepEqual(parseChromeSearch(CHROME), [{ id: ID, store: 'chrome', name: 'Tabs & Notes', by: 'notes.example', icon: 'https://lh3.googleusercontent.com/icon=s60', link: `https://chromewebstore.google.com/detail/${ID}` }]);
  assert.deepEqual(parseAppStoreSearch({ results: [{ trackId: 12345, trackName: 'Notes', sellerName: 'Me', artworkUrl100: 'i' }, { artistName: 'no app' }] }, 'in'), [{ id: 'ios-12345', store: 'appstore', name: 'Notes', by: 'Me', icon: 'i', link: 'https://apps.apple.com/in/app/id12345' }]);
  assert.equal(parseFirefoxSearch({ results: [{ id: 7, slug: 'notes', name: { 'en-US': 'Notes' }, authors: [{ name: 'Me' }] }] })[0].link, 'https://addons.mozilla.org/firefox/addon/notes/');
  assert.deepEqual([parseChromeSearch(''), parseAppStoreSearch(null), parseFirefoxSearch({})], [[], [], []]);
});

test('names that match come first, and ones that only sound alike are left out', () => {
  const row = (name, by = '') => ({ id: name, name, by });
  const names = (lists, q, host) => rank(lists, q, host).map((x) => x.name);
  assert.deepEqual(names([[row('Zendesk'), row('CoolDesk Pro')], [row('New Tab by Cooldesk'), row('Cooldesk')]], 'cool desk'), ['Cooldesk', 'CoolDesk Pro', 'New Tab by Cooldesk']);
  assert.deepEqual(names([[row('New Tab by Cooldesk')]], 'cooldesk new tab'), ['New Tab by Cooldesk']);
  assert.deepEqual(names([[row('Zendesk')]], 'cooldesk'), ['Zendesk'], 'nothing matches: what the store thinks is shown');
  assert.deepEqual(names([[row('Desk Connect')], [row('A better tab', 'cool-desk.com')]], 'cool-desk.com', 'cool-desk.com'), ['A better tab']);
});

test('a website is told from a name', () => {
  assert.deepEqual(['Cool-Desk.com', 'https://www.a.co.uk/x?y', 'habit tracker', 'localhost', 'a..b', '-a.com'].map(hostIn), ['cool-desk.com', 'www.a.co.uk', '', '', '', '']);
});

test('searching asks every store, and says which didn’t answer', async () => {
  const asked = [];
  const find = createStoreSearch({ cache, fetchImpl: async (url) => { asked.push(String(url)); if (/itunes/.test(url)) return answer({ results: /country=in/.test(url) ? [] : [{ trackId: 12345, trackName: 'Tabs' }] }); return /chromewebstore/.test(url) ? answer(CHROME) : answer('', false); } });
  const got = await find('tabs', { country: 'in' });
  assert.deepEqual(got.apps.map((a) => a.name), ['Tabs', 'Tabs & Notes']);
  assert.deepEqual(got.missed, ['Firefox Add-ons']);
  assert.ok(asked.some((u) => /country=us/.test(u)), 'an app that isn’t sold here is looked for in the US');
  asked.length = 0;
  assert.deepEqual(await find('https://notes.example/pricing'), { apps: [], missed: [], host: 'notes.example' });
  assert.deepEqual(await find('a'), { apps: [], missed: [], host: '' });
  assert.equal(asked.length, 0, 'a link to a website and one letter ask nobody');
  await assert.rejects(find('https://testflight.apple.com/join/abc'), /TestFlight/);
});

function kauzl({ google = {}, connected = true, github } = {}) {
  const store = createStore(mkdtempSync(join(tmpdir(), 'kauzl-')));
  const extensions = createExtensionTracker({ store, fetchImpl: async () => answer({ results: [{ trackId: 12345, trackName: 'Notes', averageUserRating: 4.5, userRatingCount: 9, version: '1' }], resultCount: 1 }) });
  const auth = { token: async () => { if (!connected) throw new Error('Connect Google first.'); return 't'; }, status: async () => ({ connected, email: 'me@example.com', mode: 'oauth', oauthAvailable: true }) };
  const products = createProducts({ store, auth, extensions, githubDb: () => { throw new Error('none'); } });
  const gone = [];
  const setup = createPhoneSetup({ store, auth, products, extensions, cache, github, find: async () => ({ apps: [{ id: 'ios-12345', store: 'appstore', name: 'Notes' }], missed: [], host: 'notes.example' }), removed: (id) => gone.push(id),
    google: { listAccountSummaries: async () => [{ id: '9', name: 'Notes', account: 'Me' }], listDataStreams: async () => [], runReport: async () => ({ rows: [{ hostName: 'www.notes.example', sessions: '40' }, { hostName: '(not set)', sessions: '3' }] }), listSearchSites: async () => [{ siteUrl: 'sc-domain:notes.example' }], ...google } });
  return { store, products, extensions, setup, gone };
}
const APP = { app: { link: 'https://apps.apple.com/us/app/notes/id12345' } };

test('an app and its website become one app', async () => {
  const { setup, products } = kauzl();
  assert.deepEqual((await setup.setup()).apps, [], 'the sample site isn’t yours');
  const { key } = await setup.add({ ...APP, name: 'My notes' });
  assert.equal(key, 'product:my-notes');
  assert.equal((await setup.search('notes', 'us')).apps[0].have, true);
  const site = await setup.add({ site: { host: 'https://www.notes.example/', property: '9' }, to: key });
  const { apps } = await setup.setup();
  assert.equal(apps.length, 1);
  assert.deepEqual({ ...apps[0], stores: apps[0].stores.length }, { key: site.key, name: 'My notes', site: site.key.slice(5), host: 'www.notes.example', property: '9', search: true, stores: 1, repos: [] });
  assert.equal((await products.list()).length, 1);
  assert.equal((await setup.search('notes', 'us')).site.have, true, 'with or without www, it’s the same website');
  await assert.rejects(setup.add({ site: { host: 'notes.example' } }), /already here/);
});

const HUB = (names, more = {}) => ({ source: async () => 'oauth', available: () => true, choose: () => 'https://github.com/apps/x', status: () => ({ login: 'me' }), repos: () => names.map((name) => ({ name, about: '', private: false, stars: 1 })), sync: async () => {}, ...more });

test('a repo is found by name or link, and is an app by itself', async () => {
  const { setup } = kauzl({ github: HUB(['me/notes-cli', 'me/other']) });
  assert.deepEqual((await setup.setup()).github, { connected: true, again: false, login: 'me', signIn: true });
  assert.deepEqual((await setup.search('notes', 'us')).repos.map((r) => [r.name, r.have]), [['me/notes-cli', false]]);
  const { key } = await setup.add({ repo: 'me/notes-cli' });
  assert.deepEqual((await setup.setup()).apps.map((a) => [a.key, a.name, a.repos]), [[key, 'notes-cli', ['me/notes-cli']]]);
  const link = await setup.search('https://github.com/me/notes-cli', 'us');
  assert.deepEqual([link.repos[0].have, link.apps, link.link], [true, [], 'me/notes-cli']);
  assert.deepEqual((await setup.search('https://github.com/you/theirs', 'us')).repos, []);
  await assert.rejects(setup.add({ repo: 'you/theirs' }), /can’t see that repo/);
  await assert.rejects(setup.setRepo({ key, repo: 'me/notes-cli', on: false }), /all the app has/);
});

test('repos are ticked on and off an app', async () => {
  const { setup } = kauzl({ github: HUB(['me/notes', 'me/other']) });
  const { key } = await setup.add({ site: { host: 'notes.example' }, name: 'Notes' });
  const now = async () => (await setup.setup()).apps[0].repos;
  const on = await setup.setRepo({ key, repo: 'me/notes', on: true });
  await setup.setRepo({ key: on.key, repo: 'me/other', on: true });
  assert.deepEqual(await now(), ['me/notes', 'me/other']);
  assert.deepEqual((await setup.repos()).repos.map((r) => r.used), [['Notes'], ['Notes']]);
  await setup.setRepo({ key: on.key, repo: 'me/notes', on: false });
  assert.deepEqual(await now(), ['me/other']);
});

test('without GitHub there are no repos, and a sign-in that ended says so', async () => {
  const { setup } = kauzl();
  assert.deepEqual(await setup.repos(), { syncing: false, error: '', choose: '', repos: [] });
  assert.deepEqual((await setup.setup()).github, { connected: false, again: false, login: '', signIn: false });
  const ended = kauzl({ github: HUB([], { status: () => ({ again: true }) }) });
  assert.equal((await ended.setup.setup()).github.again, true);
});

test('adding the same app twice changes nothing', async () => {
  const { setup, products } = kauzl();
  const [a, b] = [await setup.add(APP), await setup.add(APP)];
  assert.equal(a.key, b.key);
  assert.equal((await products.list()).length, 1);
});

test('a website that can’t join leaves nothing behind', async () => {
  const { setup } = kauzl();
  await assert.rejects(setup.add({ site: { host: 'notes.example' }, to: 'product:gone' }), /removed/);
  assert.deepEqual((await setup.setup()).apps, []);
  await assert.rejects(setup.add({ site: { host: 'not a site' } }), /example\.com/);
});

test('connecting Google Analytics keeps the rest, and only ever swaps www', async () => {
  const { setup, store } = kauzl();
  const id = (await setup.add({ site: { host: 'notes.example' }, name: 'Notes' })).key.slice(5);
  assert.deepEqual((await setup.analytics('9')).websites, [{ host: 'www.notes.example', visits: 40 }]);
  assert.deepEqual((await setup.analytics('')).properties[0].used, []);
  await setup.connect({ site: id, property: '9', host: 'www.notes.example' });
  assert.deepEqual((({ host, label, propertyId, searchSite }) => ({ host, label, propertyId, searchSite }))(await store.site(id)), { host: 'www.notes.example', label: 'Notes', propertyId: '9', searchSite: 'sc-domain:notes.example' });
  await setup.connect({ site: id, property: '8', host: 'other.example' });
  assert.equal((await store.site(id)).host, 'www.notes.example');
  await assert.rejects(setup.connect({ site: 'demo', property: '9' }), /removed/);
  await assert.rejects(setup.analytics('9/../x'), /numeric/);
});

test('Search Console not answering doesn’t stop a website from being added', async () => {
  const { setup } = kauzl({ google: { listSearchSites: async () => { throw new Error('no access'); } } });
  await setup.add({ site: { host: 'notes.example', property: '9' } });
  assert.equal((await setup.setup()).apps[0].search, false);
});

test('removing takes the app, its website and its store page, not one another app uses', async () => {
  const { setup, store, products, extensions, gone } = kauzl();
  const { key } = await setup.add(APP);
  const site = await setup.add({ site: { host: 'notes.example' }, to: key });
  await products.save({ label: 'Bundle', extensionIds: ['ios-12345'] });
  await setup.remove(site.key);
  assert.deepEqual(gone, [site.key.slice(5)]);
  assert.equal((await store.sites()).filter((s) => !s.demo).length, 0);
  assert.equal((await extensions.list()).length, 1);
  await setup.remove('product:bundle');
  assert.equal((await extensions.list()).length, 0);
  await assert.rejects(setup.remove('product:bundle'), /removed/);
});

test('a store page nobody linked is an app by itself', () => {
  const apps = appsOf({ sites: [{ id: 'demo', demo: true }], products: [], extensions: [{ id: ID, title: 'Tabs' }] });
  assert.deepEqual(apps.map((a) => [a.key, a.name, a.stores[0].store]), [[`store:${ID}`, 'Tabs', 'Chrome Web Store']]);
});

test('a property with no visits yet shows the address it was set up with', () => {
  assert.deepEqual(websitesIn([], [{ defaultUri: 'https://notes.example' }, { defaultUri: '' }]), [{ host: 'notes.example', visits: 0 }]);
  assert.equal(searchFor('www.notes.example', [{ siteUrl: 'https://www.notes.example/' }]), 'https://www.notes.example/');
  assert.equal(searchFor('notes.example', [{ siteUrl: 'sc-domain:other.example' }]), '');
});

test('the phone guesses which app a thing belongs to only when it’s clear', () => {
  const apps = [{ key: 'a', name: 'New Tab by Cooldesk', host: '', site: '' }, { key: 'b', name: 'Kauzl', host: 'kauzl.com', site: 's' }];
  assert.equal(belongsTo(apps, { host: 'cool-desk.com' }), 'a');
  assert.equal(belongsTo(apps, { host: 'kauzl.com' }), '', 'it has a website');
  assert.equal(belongsTo(apps, { name: 'Kauzl for iPhone' }), 'b');
  assert.equal(belongsTo(apps, { name: 'Dock', by: 'kauzl.com' }), 'b');
  assert.equal(belongsTo(apps, { name: 'Something else' }), '');
  assert.deepEqual([country(['en-IN', 'en']), country(['es-419']), country(['zh-Hant-TW']), country([undefined])], ['in', 'us', 'tw', 'us']);
  assert.equal(partsOf({ host: 'a.com', stores: [{ store: 'App Store' }, { store: 'App Store' }], repos: [] }), 'a.com, App Store');
  assert.match(nextOf({ site: 's', stores: [], repos: [] }), /Connect Google Analytics/);
});

test('searches and settings aren’t kept on the phone', () => {
  assert.deepEqual(['/phone/home', '/phone?site=all', '/phone/setup', '/phone/find?q=a', '/phone/analytics?property=1', '/phone/connections/vercel', '/phone/repos', '/phone/accounts'].map(keeps), [true, true, false, false, false, false, false, false]);
});
