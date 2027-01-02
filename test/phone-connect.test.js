import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneConnect, phoneConnectRoutes } from '../server/phone-connect.mjs';
import { asked, GROUPS, keyIdOf, madeSaid, ready, reposFor, SERVICES, signInLink, stateOf, tapped, thereAs } from '../web/phone-app/connections.js';

function phone({ always = false, status = null, metrics = {} } = {}) {
  let source = '';
  let match = [];
  const saved = [];
  const tabs = {
    name: 'Tabs', needs: ['token'], always,
    status: status || (async () => ({ source, who: 'me', error: 'old error' })),
    save: async (v) => { if (v.token === 'bad') throw new Error('Tabs said no.'); source = 'settings'; saved.push(v); },
    off: async () => { source = ''; },
    choices: async () => [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two', hosts: ['two.example', 'two.host.example'] }],
    picked: async () => ({ a: { ids: match, hand: false } }),
    match: async (site, id) => { match = id ? [id] : []; },
  };
  const down = { name: 'Down', needs: ['token'], status: async () => { throw new Error('no answer'); } };
  let accounts = [{ platform: 'reddit', handle: 'me' }, { platform: 'reddit', handle: 'other' }];
  const phoneConnect = createPhoneConnect({
    store: { sites: async () => [{ id: 'demo', demo: true }, { id: 'a', host: 'a.example', label: 'A' }] },
    connect: { available: (key) => key === 'tabs' }, services: { tabs, down },
    metrics: { status: async () => ({ dataSources: [{ id: 'd', name: 'Main', platform: 'neon', kind: 'postgres', where: 'x', siteIds: ['a'] }], platforms: [{ key: 'neon', label: 'Neon', kind: 'postgres', note: '', help: '' }], kinds: { postgres: { fields: [], secret: null } } }), testDataSource: async () => ({ tables: [1, 2] }), saveDataSource: async (d) => { saved.push(d); return { id: 'new' }; }, ...metrics },
    posts: { accountState: async () => ({ accounts, platforms: [{ key: 'x', label: 'X', fetch: false }, { key: 'reddit', label: 'Reddit', fetch: true }], errors: {} }), saveAccounts: async (next) => { accounts = next; } },
  });
  return { phoneConnect, saved, accounts: () => accounts };
}

test('one service that doesn’t answer leaves the others in the list', async () => {
  const { services, databases, platforms } = await phone().phoneConnect.list();
  assert.deepEqual(services.map((s) => [s.key, s.on, s.tap, s.error]), [['tabs', false, true, ''], ['down', false, false, '']]);
  assert.deepEqual([databases[0].kind, platforms[0].name], ['Neon', 'Neon']);
});

test('a key is tried, then the websites it knows can be matched', async () => {
  const { phoneConnect, saved } = phone();
  await assert.rejects(phoneConnect.save('tabs', { token: ' ' }), /Fill in/);
  await assert.rejects(phoneConnect.save('tabs', { token: 'bad' }), /said no/);
  assert.equal((await phoneConnect.one('tabs')).sites, null);
  const on = await phoneConnect.save('tabs', { token: ' ok ' });
  assert.deepEqual([saved[0].token, on.on, on.sites], ['ok', true, [{ id: 'a', name: 'A', ids: [], as: [] }]]);
  assert.deepEqual(on.more, [{ id: 'p2', name: 'Two', host: 'two.example' }], 'one with an address can be added');
  const matched = await phoneConnect.match('tabs', { site: 'a', id: 'p2' });
  assert.deepEqual([matched.sites[0].as, matched.more], [['Two'], []]);
  assert.deepEqual((await phoneConnect.match('tabs', { site: 'a', id: '' })).sites[0].ids, []);
  await assert.rejects(phoneConnect.match('tabs', { site: 'a', id: 'p9' }), /Pick one/);
  await assert.rejects(phoneConnect.match('tabs', { site: 'demo', id: 'p1' }), /removed/);
  assert.equal((await phoneConnect.off('tabs')).on, false);
  await assert.rejects(phoneConnect.one('constructor'), /no connection/);
});

test('some services can’t be told a website isn’t there, and a key on the server stays', async () => {
  const { phoneConnect } = phone({ always: true, status: async () => ({ source: 'env', who: '', error: '' }) });
  await assert.rejects(phoneConnect.match('tabs', { site: 'a', id: '' }), /Pick one/);
  assert.equal((await phoneConnect.one('tabs')).fixed, true);
});

test('a database is read once before it’s kept', async () => {
  const { phoneConnect, saved } = phone();
  assert.deepEqual(await phoneConnect.addDatabase({ platform: 'neon', name: '', sites: ['a'] }), { id: 'new', tables: 2 });
  assert.deepEqual([saved[0].name, saved[0].siteIds], ['Neon', ['a']]);
  await assert.rejects(phoneConnect.addDatabase({ platform: 'nope' }), /kind/);
  const bad = phone({ metrics: { testDataSource: async () => { throw new Error('no such host'); } } });
  await assert.rejects(bad.phoneConnect.addDatabase({ platform: 'neon' }), /no such host/);
  assert.equal(bad.saved.length, 0);
});

test('a username changes only the first one on that site', async () => {
  const { phoneConnect, accounts } = phone();
  await phoneConnect.setAccount({ platform: 'reddit', handle: 'new' });
  await phoneConnect.setAccount({ platform: 'x', handle: 'me' });
  assert.deepEqual(accounts().map((a) => a.handle), ['new', 'other', 'me']);
  await phoneConnect.setAccount({ platform: 'reddit', handle: '' });
  assert.deepEqual(accounts().map((a) => a.handle), ['other', 'me']);
  await assert.rejects(phoneConnect.setAccount({ platform: 'nope', handle: 'me' }), /Pick where/);
});

test('every address has one route', () => {
  const routes = phoneConnectRoutes({ phoneConnect: {} });
  for (const [method, url] of [['GET', '/api/phone/connections'], ['GET', '/api/phone/connections/vercel'], ['POST', '/api/phone/connections/vercel'], ['POST', '/api/phone/connections/vercel/off'], ['POST', '/api/phone/connections/vercel/match'], ['POST', '/api/phone/databases'], ['POST', '/api/phone/databases/remove'], ['GET', '/api/phone/accounts'], ['POST', '/api/phone/accounts']]) {
    assert.equal(routes.filter(([m, re]) => m === method && re.test(url)).length, 1, `${method} ${url}`);
  }
});

test('the phone knows what to say about each service', () => {
  assert.deepEqual(GROUPS, ['Visits', 'Search', 'Hosting', 'Payments', 'Stores']);
  for (const [key, s] of Object.entries(SERVICES)) {
    assert.ok(s.about && s.gives && s.key.fields.length, key);
    assert.ok(s.key.steps.length ? /^https:/.test(s.key.href) : s.key.intro && s.key.fields.every((f) => f.say) && s.key.fields.some((f) => /^https:/.test(f.href)), key);
    assert.ok(!s.signIn || s.after, key);
  }
  assert.equal(stateOf({ on: true, error: 'x' }, 'about'), 'Needs another look');
  assert.deepEqual([thereAs({ as: [] }), thereAs({ as: ['a'] }), thereAs({ as: ['a', 'b', 'c'] })], ['Not found there', 'a', 'a and 2 more']);
  assert.equal(keyIdOf('AuthKey_2X9R4HXF34.p8'), '2X9R4HXF34');
  assert.equal(keyIdOf('key.p8'), '');
  assert.equal(keyIdOf('AuthKey_2X9R4HXF34 (1).p8'), '2X9R4HXF34');
  const apple = SERVICES.appstore.key.fields;
  const labels = (v) => asked(apple, v).map((f) => f.key);
  assert.deepEqual([labels({}), labels({ key: 'k', keyName: 'AuthKey_2X9R4HXF34.p8' }), labels({ key: 'k', keyName: 'key.p8' })], [['key', 'issuerId', 'vendor'], ['key', 'issuerId', 'vendor'], ['key', 'keyId', 'issuerId', 'vendor']]);
  const { fields } = SERVICES.vercel.key;
  assert.deepEqual([ready(fields, {}), ready(fields, { token: ' ' }), ready(fields, { token: 'x' })], [false, false, true]);
});

test('a website can sell several things: a tap adds or takes out one, and everything stands alone', () => {
  assert.deepEqual([tapped([], 'a'), tapped(['a'], 'b'), tapped(['a', 'b'], 'a'), tapped(['a', 'b'], 'all'), tapped(['all'], 'a'), tapped(['a'], '')], [['a'], ['a', 'b'], ['b'], ['all'], ['a'], []]);
  assert.deepEqual([madeSaid(null), madeSaid([]), madeSaid(['$95', '€12'])], ['', 'No payments in the last 28 days.', '$95 and €12 in the last 28 days.']);
});

test('signing in goes through Kauzl’s own sign-in where the browser is another one', () => {
  assert.equal(signInLink('github', null, false), '/auth/github', 'on your own computer');
  assert.equal(signInLink('github', { email: 'me@example.com' }, true), '/login/google?then=github');
  assert.equal(signInLink('github', { email: '' }, false), '/auth/github', 'no account: this browser has the data');
  assert.equal(signInLink('github', { email: '' }, true), '', 'and the iPhone app’s browser hasn’t');
});

test('an app’s own repos come first, then ones with its name', () => {
  const repos = ['me/zeta', 'me/cool-desk', 'me/used'].map((name) => ({ name }));
  assert.deepEqual(reposFor({ name: 'New Tab', host: 'cool-desk.com', repos: ['me/used'] }, repos).map((r) => r.name), ['me/used', 'me/cool-desk', 'me/zeta']);
});
