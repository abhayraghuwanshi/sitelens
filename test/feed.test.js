import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeed, createFeed, mainResult, readChange } from '../server/feed.mjs';
import { setHomeRepo, showsOnHome } from '../server/home-repos.mjs';
import { createOutcomes } from '../server/outcomes.mjs';

const shop = { key: 'site:s1', label: 'Shop', site: 's1' };
const ownerOf = () => shop;
const deploy = (n) => ({ id: `d${n}`, date: '2026-12-28', kind: 'deploy', label: `Deploy v${n}`, scope: 'site:s1' });
const alert = (metric, extra = {}) => ({ id: metric, date: '2026-12-28', rule: 'traffic', direction: 'down', title: `Shop: ${metric} dropped -100%`, value: 0, baseline: 24.4, subject: { type: 'site', id: 's1', label: 'Shop' }, ...extra });

test('a day of deploys is one entry, and visits and visitors falling is one piece of news', () => {
  const items = buildFeed({
    events: [deploy(1), deploy(2), { ...deploy(3), date: '2026-12-27' }],
    alerts: [alert('users'), alert('sessions'), alert('mentioned', { rule: 'mentions' })],
    results: [{ date: '2026-12-28', product: shop, label: 'Sign-ups', value: 3 }, { date: '2026-12-27', product: shop, label: 'Sign-ups', value: 0 }],
    ownerOf,
  });
  assert.deepEqual(items.map((x) => [x.date, x.kind, x.entries.length]), [['2026-12-28', 'change', 1], ['2026-12-28', 'result', 1], ['2026-12-28', 'ship', 2], ['2026-12-27', 'ship', 1]]);
  assert.deepEqual([items[0].entries[0].what, items[0].entries[0].value, items[0].entries[0].up], ['Visits', 0, false]);
});

test('a change reads as it’s counted now, not as when the alert fired', () => {
  const went = readChange(alert('Went live', { value: 12, direction: 'up', title: 'Shop: Went live jumped 300%' }));
  assert.deepEqual([went.what, went.value, went.up, went.days], ['Went live', 12, true, undefined]);
  // The day was still being counted: 0 then, 11 now.
  const late = readChange(alert('sessions'), new Map([['2026-12-27', 25], ['2026-12-28', 11]]));
  assert.equal(late.value, 11);
  assert.deepEqual([late.days.length, ...late.days.slice(-3)], [14, 0, 25, 11]);
  // Once counted it was an ordinary day, so there's nothing to tell.
  assert.equal(readChange(alert('sessions'), new Map([['2026-12-28', 22]])), null);
  assert.deepEqual(buildFeed({ alerts: [alert('sessions')], seriesOf: () => new Map([['2026-12-28', 22]]), ownerOf }), []);
});

test('a product’s main result is its first goal, never a sum, and is only compared with a full period', () => {
  const rows = [{ date: '2026-12-20', key: 'Installs', value: 4 }, { date: '2026-11-10', key: 'Installs', value: 3 }, { date: '2026-12-20', key: 'Stars', value: 9 }];
  assert.deepEqual(mainResult({ goals: [{ key: 'Seen', role: 'step' }, { key: 'Deploys', source: 'deploys' }, { key: 'Installs' }, { key: 'Stars' }], rows }, '2026-12-01'), { label: 'Installs', value: 4, previous: 3 });
  assert.equal(mainResult({ goals: [{ key: 'Installs', sparse: true }], rows }, '2026-12-01').previous, null);
  assert.equal(mainResult({ goals: [], rows }, '2026-12-01'), null);
});

const sites = [{ id: 'b', label: 'Overlay', host: 'b.com' }, { id: 'a', label: 'Desk', host: 'a.com' }];
const products = { list: async () => [
  { id: 'overlay', label: 'Overlay', siteId: 'b', repos: [], extensionIds: ['ext'] },
  { id: 'desk', label: 'Desk', siteId: 'a', repos: [], extensionIds: ['ext'] },
  { id: 'lab', label: 'Lab', siteId: '', repos: [], extensionIds: ['own'] },
] };
const outcomesFor = (goals) => createOutcomes({
  store: { sites: async () => sites }, products, auth: { installsToken: async () => 't' }, listingProperty: async () => { throw new Error('off'); },
  siteConfig: { applied: async (s) => ({ goals: goals[s.id] || null }) },
});

test('an extension two sites share counts for the one whose goals name it', async () => {
  const installs = [{ source: 'installs', label: 'Installs', role: 'outcome' }];
  assert.equal((await outcomesFor({ a: installs }).claims(sites)).get('installs:ext'), 'a');
  assert.equal((await outcomesFor({}).claims(sites)).get('installs:ext'), 'b');
  // The other one isn't told its goal is broken: it's counted elsewhere.
  const other = await outcomesFor({ a: installs, b: installs }).goalDays(sites[1], '2026-12-01', '2026-12-02', { among: sites });
  assert.deepEqual([other.goals, other.blocked], [[], []]);
});

test('the feed lists products without a site, and gives what they share to one product', async () => {
  const feed = createFeed({
    store: { sites: async () => sites, get: async () => ({}) }, products, extensions: { list: async () => [] },
    calendar: { events: async () => ({ events: [{ id: 'v', date: '2026-12-24', kind: 'extension', label: 'v2', scope: 'ext:ext' }], alerts: [] }) },
    outcomes: {
      claims: async () => new Map([['installs:ext', 'a']]),
      goalDays: async (s, from, to, { among } = {}) => (among && s.id === 'b' ? { goals: [], rows: [] } : { goals: [{ key: 'Installs' }], rows: [{ date: '2026-12-23', key: 'Installs', value: 2 }] }),
      productDays: async () => { throw new Error('no access'); },
    },
    today: () => '2026-12-28',
  });
  const out = await feed.get();
  assert.deepEqual(out.items.map((x) => [x.date, x.kind, x.product.label]), [['2026-12-24', 'ship', 'Desk'], ['2026-12-23', 'result', 'Desk']]);
  assert.deepEqual(out.products.map((p) => [p.label, p.site, p.result?.value ?? null]), [['Overlay', 'b', 2], ['Desk', 'a', 2], ['Lab', '', null]]);
  // A product that is only one listing opens that listing's page.
  assert.deepEqual(out.products.map((p) => p.href ?? null), [null, null, '#/extensions?item=own']);
  assert.deepEqual(out.errors, ['Lab: no access']);
});

test('Home starts with your own starred public repos, and your switch wins', async () => {
  const repo = { name: 'Me/app', visibility: 'public', stars: 3, fork: false, archived: false };
  assert.equal(showsOnHome(repo, {}, 'me'), true);
  assert.equal(showsOnHome(repo, { 'Me/app': false }, 'me'), false);
  for (const off of [{ stars: 0 }, { fork: true }, { name: 'team/app' }]) {
    assert.equal(showsOnHome({ ...repo, ...off }, {}, 'me'), false);
    assert.equal(showsOnHome({ ...repo, ...off }, { [off.name || repo.name]: true }, 'me'), true);
  }
  // Never a private one, even if it was public when you switched it on.
  for (const visibility of ['private', '']) assert.equal(showsOnHome({ ...repo, visibility }, { 'Me/app': true }, 'me'), false);

  let saved = { homeRepos: { other: true } };
  const store = { update: async (fn) => { saved = fn(saved); } };
  await setHomeRepo(store, { name: 'Me/app', on: false }, ['Me/app']);
  assert.deepEqual(saved.homeRepos, { other: true, 'Me/app': false });
  await assert.rejects(setHomeRepo(store, { name: 'x/y', on: true }, ['Me/app']), /isn’t synced/);
  await assert.rejects(setHomeRepo(store, { name: 'Me/app' }, ['Me/app']), /Say whether/);
});

test('news from a repo you don’t follow stays out of the feed', () => {
  const pull = (repo) => ({ repo, number: 1, title: repo, date: '2026-12-28', state: 'open' });
  const items = buildFeed({
    pulls: [pull('me/app'), pull('team/old')],
    alerts: [alert('issues', { rule: 'issues', subject: { type: 'repo', id: 'team/old', label: 'team/old' } })],
    ownerOf: ({ id }) => (id === 'me/app' ? shop : null),
  });
  assert.deepEqual(items.map((x) => [x.kind, x.entries[0].text]), [['pull', 'me/app']]);
});

test('issues raised are their own entry, beside pull requests', () => {
  const raised = (number) => ({ repo: 'me/app', number, title: `Issue ${number}`, author: 'ana', date: '2026-12-28', state: 'open' });
  const items = buildFeed({ issues: [raised(8), raised(9)], pulls: [raised(7)], ownerOf: () => shop });
  assert.deepEqual(items.map((x) => [x.kind, x.entries.map((e) => [e.repo, e.number, e.by])]), [['issue', [['me/app', 8, 'ana'], ['me/app', 9, 'ana']]], ['pull', [['me/app', 7, 'ana']]]]);
});
