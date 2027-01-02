import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFeed, createFeed, followed, mainResult, readChange } from '../server/feed.mjs';
import { SOURCES, isFrom, logosOf, aroundText, afterText, lookOf, newsLook } from '../shared/sitelens/news.js';
import { setHomeRepo, showsOnHome } from '../server/home-repos.mjs';
import { todaySoFar } from '../server/feed-today.mjs';
import { createOutcomes } from '../server/outcomes.mjs';
import { openWritable } from '../server/github-sync.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

test('each repo on Home says whose it is: a site’s, a product’s without one, or nobody’s', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-feed-'));
  try {
    const path = join(dir, 'github.db');
    const db = openWritable(path);
    ['me/desk', 'me/lab', 'me/dotfiles'].forEach((name, i) => {
      db.prepare('INSERT INTO repos (id, name, private) VALUES (?, ?, 0)').run(i + 1, name);
      db.prepare("INSERT INTO repo_stats (repo_id, date, stars) VALUES (?, '2026-12-28T00:00:00Z', ?)").run(i + 1, 9 - i);
    });
    db.close();
    const none = async () => ({ goals: [], rows: [] });
    const out = await createFeed({
      store: { sites: async () => sites, get: async () => ({ homeRepos: { 'me/desk': true, 'me/lab': true, 'me/dotfiles': true } }) }, extensions: { list: async () => [{ id: 'own', store: 'chrome', title: 'Lab for Chrome', history: [{ date: '2026-12-27', users: 9 }, { date: '2026-12-28', users: 12, rating: 4.5, ratings: 2 }] }] },
      products: { list: async () => [{ id: 'desk', label: 'Desk', siteId: 'a', repos: ['me/desk'], extensionIds: [] }, { id: 'lab', label: 'Lab', siteId: '', repos: ['me/lab'], extensionIds: ['own'] }] },
      calendar: { events: async () => ({ events: [], alerts: [] }) },
      outcomes: { claims: async () => new Map([['stars:me/desk', 'a']]), goalDays: none, productDays: none },
      githubDbPath: () => path, today: () => '2026-12-28',
    }).get();
    assert.deepEqual(out.openSource.map((r) => [r.short, r.owner]), [['desk', 'site:a'], ['lab', 'product:lab'], ['dotfiles', 'repo:me/dotfiles']]);
    // The keys Home's products go by.
    assert.deepEqual(out.products.map((p) => p.key), ['site:b', 'site:a', 'product:lab']);
    // Each has its store listings, with what the store last said.
    assert.deepEqual(out.products.map((p) => p.stores), [[], [], [{ id: 'own', name: 'Lab for Chrome', via: ['chromewebstore'], users: 12, usersPlus: false, rating: 4.5, ratings: 2 }]]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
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

test('every entry says where it came from', () => {
  const on = (kind, extra = {}) => ({ id: kind, date: '2026-12-28', kind, label: kind, scope: 'site:s1', ...extra });
  const items = buildFeed({
    events: [on('deploy'), on('extension'), on('post'), on('ad')],
    results: [{ date: '2026-12-28', product: shop, label: 'Installs', value: 3, source: 'app' }],
    alerts: [alert('Installs', { rule: 'goals', direction: 'up', value: 30, baseline: 2 })], sourceOf: (key, what) => (key === 'site:s1' && what === 'Installs' ? 'app' : 'web'),
    ownerOf,
  });
  const sources = Object.fromEntries(items.map((x) => [x.kind, x.entries.map((e) => e.source).sort()]));
  assert.deepEqual(sources, { change: ['app'], result: ['app'], ship: ['app', 'hosting'], talk: ['social'], note: ['web'] });
  const [release] = buildFeed({ events: [on('release')], ownerOf });
  assert.equal(release.entries[0].source, 'github');
  // A full database or a host in trouble is hosting news.
  const [low] = buildFeed({ alerts: [{ ...alert('db', { rule: 'databases', subject: { type: 'database', id: 'd', label: 'Cache' } }), value: undefined }], ownerOf: () => shop });
  assert.equal(low.entries[0].source, 'hosting');
});

test('a link’s visits from a social site are under Web and under Social; a newsletter’s only under Web', () => {
  const link = (name, from) => ({ date: '2026-12-28', product: shop, name, value: 12, first: true, from });
  const [{ entries }] = buildFeed({ links: [link('launch', 'reddit'), link('hn', 'news.ycombinator.com'), link('weekly', 'newsletter')], ownerOf });
  const under = (source) => entries.filter((e) => isFrom(e, source)).map((e) => e.name);
  assert.deepEqual([under('web'), under('social'), under('hosting')], [['launch', 'hn', 'weekly'], ['launch', 'hn'], []]);
  assert.deepEqual(SOURCES.map(([key]) => key), ['web', 'app', 'github', 'hosting', 'social']);
});

test('a change says what went out that day and the day before, and never more than when', () => {
  const at = (id, kind, date) => ({ id, date, kind, label: id, scope: 'site:s1' });
  const items = buildFeed({
    events: [deploy(1), deploy(2), at('p', 'post', '2026-12-28'), at('r', 'release', '2026-12-27'), at('old', 'post', '2026-12-26'), { ...at('x', 'post', '2026-12-28'), scope: 'site:other' }],
    alerts: [alert('sessions')], ownerOf: ({ id }) => (id === 's1' ? shop : { key: 'site:other', label: 'Other', site: 'other' }),
  });
  const { around } = items.find((x) => x.kind === 'change');
  assert.deepEqual(around, [{ type: 'post', n: 1 }, { type: 'deploy', n: 2 }, { type: 'release', n: 1, before: true }]);
  assert.equal(aroundText(around), 'Same day: you posted and 2 deploys. Day before: a release');
  assert.equal(aroundText(), '');
});

test('a post says what followed it, only on whole days with a usual to compare with', () => {
  const days = new Map([['2026-12-26', { value: 60, usual: 12.4 }], ['2026-12-27', { value: 30, usual: 12 }], ['2026-12-20', { value: 5, usual: null }]]);
  const track = { label: 'visits', last: '2026-12-27', at: (d) => days.get(d) || null };
  assert.equal(afterText(followed(track, '2026-12-26')), '90 visits that day and the next, usually 24');
  assert.equal(afterText(followed(track, '2026-12-27')), '30 visits that day, usually 12');
  assert.equal(followed(track, '2026-12-28'), null); // today isn't over
  assert.equal(followed(track, '2026-12-20'), null);
  assert.equal(afterText(null), '');
});

test('a download, a star and a sign-up each have their own icon', () => {
  assert.deepEqual([{ label: 'Installs', source: 'app' }, { label: 'Stars', source: 'github' }, { label: 'Downloads', source: 'github' }, { label: 'Sign-ups', source: 'web' }].map((e) => newsLook(lookOf('result', [e])).icon), ['download', 'star', 'download', 'target']);
  assert.equal(lookOf('ship', [{ type: 'deploy' }, { type: 'release' }]), 'release');
  assert.equal(lookOf('talk', [{ type: 'mention' }]), 'mention');
});

test('one product’s feed has only its own news, its four sources and its visits', async () => {
  const day = (n) => new Date(Date.UTC(2026, 11, 28 - n)).toISOString().slice(0, 10);
  const asked = [];
  const feed = createFeed({
    store: { sites: async () => sites, get: async () => ({}) }, products, extensions: { list: async () => [] },
    outcomes: { goalDays: async () => ({ goals: [], rows: [] }), productDays: async () => ({ goals: [], rows: [] }), claims: async () => new Map() },
    calendar: {
      events: async ({ site }) => { asked.push(site); return { events: [{ id: 'p', date: day(3), kind: 'post', label: 'Your Reddit post: Hi', scope: 'site:a' }, { id: 'q', date: day(3), kind: 'post', label: 'Not mine', scope: 'site:b' }] }; },
      metrics: async () => ({ days: Array.from({ length: 56 }, (_, i) => ({ date: day(i), sessions: i === 3 ? 40 : 10, users: 5, clicks: null, baseline: 10 })) }),
    },
    today: () => day(0),
  });
  const one = await feed.get({ of: 'site:a' });
  assert.deepEqual([asked, one.items.map((x) => x.entries.map((e) => e.text)), one.product.label], [['a'], [['Your Reddit post: Hi']], 'Desk']);
  assert.deepEqual(one.items[0].after, { label: 'visits', value: 50, usual: 20, days: 2 });
  assert.deepEqual([one.product.sources.web.label, one.product.sources.app.value, one.product.sources.github, one.product.sources.social.value, one.product.days[day(3)]], ['visits', null, null, 1, 40]);
  assert.deepEqual([one.product.sources.web.via, one.product.sources.social.via], [['googleanalytics'], ['reddit']]);
  assert.equal((await feed.get({ of: 'product:lab' })).product.sources.web, null);
  await assert.rejects(feed.get({ of: 'site:gone' }), /removed or never existed/);
});

test('what you note yourself is its own post, apart from the day’s alerts', () => {
  const note = { id: 'n', date: '2026-12-28', kind: 'note', label: 'Sent the newsletter', scope: 'site:s1' };
  const items = buildFeed({ events: [note], alerts: [{ id: 'a', date: '2026-12-28', rule: 'hosting', title: 'Shop: Build failed', subject: { type: 'site', id: 's1', label: 'Shop' } }], ownerOf });
  assert.deepEqual(items.map((x) => [x.kind, x.entries.map((e) => e.text), lookOf(x.kind, x.entries)]), [['said', ['Sent the newsletter'], 'note'], ['note', ['Build failed'], 'alert']]);
});

test('in one product’s feed a post is from the place it came from', () => {
  assert.deepEqual([logosOf(['googleanalytics', 'fly']), logosOf(undefined)], [['analytics', 'fly'], []]);
});

test('an app you just added is in the feed from its first day, and nothing is told twice', async () => {
  const app = { id: 'own', store: 'appstore', label: 'Lab', released: '2026-03-01', versions: [{ version: '1.1', date: '2026-12-20', notes: 'Dark mode' }, { version: '1.0', date: '2026-03-01', notes: '' }], history: [{ date: '2026-12-26', users: null, rating: 5, ratings: 3, version: '1.1' }] };
  const none = { goals: [], rows: [] };
  const world = ({ events = [], added = '2026-12-26' } = {}) => createFeed({
    store: { sites: async () => [{ id: 'demo', label: 'Sample', demo: true }], get: async () => ({}) }, products: { list: async () => [{ id: 'lab', label: 'Lab', siteId: '', repos: [], extensionIds: ['own'] }] },
    extensions: { list: async () => [{ ...app, history: [{ ...app.history[0], date: added }] }] },
    calendar: { events: async () => ({ events, alerts: [] }) }, outcomes: { claims: async () => new Map(), goalDays: async () => none, productDays: async () => none }, today: () => '2026-12-28',
  });
  const { apps } = await world().get();
  assert.deepEqual(apps.map((a) => [a.about, a.date, a.product.label, a.source, a.via[0]]), ['first', 'version', 'ratings'].map((x) => [x, '2026-12-26', 'Lab', 'app', 'appstore']));
  assert.deepEqual([apps[1].quote, apps[2].figure, apps[2].text], ['Dark mode', { value: '5', label: 'Out of 5, from 3 ratings' }, '']);
  assert.equal(apps[0].link, '#/extensions?item=own');
  // Its newest version is a post of its own already.
  const out = { id: 'cws-own-1.1', date: '2026-12-20', kind: 'extension', label: 'Lab v1.1', scope: 'ext:own' };
  assert.deepEqual((await world({ events: [out] }).get()).apps.map((a) => a.about), ['first', 'ratings']);
  // Long added, it says one thing while there's no news, and nothing once there is; its own feed has room.
  const old = { added: '2026-08-01' };
  assert.deepEqual((await world(old).get()).apps.map((a) => a.about), ['first']);
  assert.deepEqual((await world({ ...old, events: [out] }).get()).apps, []);
  assert.deepEqual((await world({ ...old, events: [out] }).get({ of: 'product:lab' })).apps.map((a) => a.about), ['first', 'ratings']);
});

test('today so far has each site’s visits and what was counted today, and says which posts it tells', () => {
  const today = '2026-12-28';
  const lab = { key: 'site:s2', label: 'Lab', site: 's2' };
  const item = (product, date, ...entries) => ({ id: `${date}:result:${product.key}`, date, kind: 'result', product, entries });
  const items = [item(shop, today, { label: 'Went live', value: 3, source: 'web', via: ['googleanalytics'] }), item(lab, today, { label: 'Downloads', value: 48, source: 'github', via: ['github'] }), item(lab, today, { label: 'App Store', value: 9, currency: 'USD' }), item(shop, '2026-12-27', { label: 'Went live', value: 10, source: 'web' })];
  const sites = [{ product: lab, days: [{ date: today, sessions: 0 }] }, { product: shop, days: [{ date: '2026-12-27', sessions: 30 }, { date: today, sessions: 9 }] }];
  const rows = todaySoFar({ sites, items, today });
  assert.deepEqual(rows.map((r) => [r.title, r.sub, r.value, r.link, r.item]), [
    ['Shop', '', '9 visits', '#/site/s1/traffic', ''], ['3 people went live', 'Shop', '', '', items[0].id], ['Lab was downloaded 48 times', '', '', '', items[1].id],
  ]);
  assert.deepEqual(todaySoFar({ sites: [sites[1]], items: [], today, own: true }).map((r) => [r.title, r.value]), [['Visits', '9']]);
  assert.deepEqual(todaySoFar({ sites: [sites[0]], items: [], today }), []);
});
