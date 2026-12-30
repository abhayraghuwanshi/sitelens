import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHosting } from '../server/hosting.mjs';
import { createOutcomes } from '../server/outcomes.mjs';
import { createAlerts } from '../server/alerts.mjs';
import { createFeed } from '../server/feed.mjs';
import { createPhoneNews } from '../server/phone-news.mjs';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const at = (day) => Date.parse(`${day}T10:00:00Z`);
const site = { id: 's1', host: 'a.com', label: 'A' };
const off = { status: async () => ({ tokenSource: '' }) };
const none = { status: async () => ({ links: [] }), annotations: async () => [] };
const store = { get: async () => ({}), sites: async () => [site] };
const vercel = {
  status: async () => ({ tokenSource: 'settings' }),
  matches: async () => ({ s1: { projectIds: ['prj_1'] } }),
  projects: async () => [{ id: 'prj_1', name: 'a-web', webAnalytics: { enabled: false } }],
  deployments: async (id, { since, until }) => [
    { id: 'd3', created: at('2026-12-27'), state: 'READY', commit: 'New pricing', inspectUrl: 'https://v/3' },
    { id: 'd2', created: at('2026-12-27'), state: 'ERROR', commit: 'Broken' },
    { id: 'd1', created: at('2026-12-20'), state: 'READY', commit: 'First' },
    { id: 'd0', created: at('2026-12-20'), state: 'BUILDING' },
  ].filter((d) => d.created >= since && d.created <= until),
};
const make = (over = {}) => createHosting({ store, vercel, netlify: off, fly: off, firebase: none, env: {}, now: () => NOW, ...over });

test('a site’s hosting: its deploys, failed ones apart, and what the host counted', async () => {
  const h = make();
  assert.equal(h.known(site), false, 'the first screen never waits for a host');
  const o = await h.overview(site, '28d');
  assert.equal(h.known(site), true);
  assert.equal(o.hosts.length, 1);
  assert.deepEqual([o.hosts[0].name, o.hosts[0].project, o.hosts[0].deploys.count, o.hosts[0].deploys.failed], ['Vercel', 'a-web', 2, 1]);
  assert.equal(o.hosts[0].deploys.failedDays.reduce((n, v) => n + (v || 0), 0), 1);
  assert.deepEqual(o.hosts[0].deploys.latest.map((d) => [d.label, d.ok]), [['New pricing', true], ['Broken', false], ['First', true]]);
  assert.match(o.hosts[0].traffic.note, /Web Analytics/);
  assert.equal(h.known({ id: 'demo', demo: true }), false);
});

test('two projects in one Vercel account: each has its own page, and their deploys add up', async () => {
  const h = make({ vercel: { ...vercel, matches: async () => ({ s1: { projectIds: ['prj_1', 'prj_2'] } }), projects: async () => [{ id: 'prj_2', name: 'a-api' }, { id: 'prj_1', name: 'a-web' }] } });
  const o = await h.overview(site, '28d');
  assert.deepEqual(o.hosts.map((x) => [x.item, x.project]), [['vercel:prj_1', 'a-web'], ['vercel:prj_2', 'a-api']]);
  assert.equal((await h.deployDays(site, '2026-12-01', '2026-12-28')).days.get('2026-12-27'), 2);
});

test('a host that can’t be reached says so instead of looking like no host', async () => {
  const h = make({ vercel: { ...vercel, matches: async () => { throw new Error('bad token'); } } });
  const o = await h.overview(site, '28d');
  assert.deepEqual([o.hosts, o.errors.map((e) => e.message)], [[], ['bad token']]);
  await assert.rejects(h.deployDays(site, '2026-12-01', '2026-12-28'), /Vercel: bad token/);
  assert.equal(await make({ vercel: off }).deployDays(site, '2026-12-01', '2026-12-28'), null);
});

test('a full list only counts days it covers whole', async () => {
  const releases = Array.from({ length: 50 }, (_, i) => ({ version: 50 - i, status: 'complete', created: at('2026-12-28') - i * 6 * 3_600_000 }));
  const fly = { status: async () => ({ tokenSource: 'env' }), matches: async () => ({ s1: { apps: ['a'] } }), apps: async () => [{ name: 'a', org: 'o' }], releases: async () => releases };
  const got = await make({ vercel: off, fly }).deployDays(site, '2026-12-01', '2026-12-28');
  assert.ok(got.from > '2026-12-01');
  assert.equal(got.days.get('2026-12-26'), 4);
});

test('deploys can be a goal: a day without one is zero, a host that fails is an error', async () => {
  const run = (hosting) => createOutcomes({
    store, products: { list: async () => [] }, auth: {}, listingProperty: async () => null, hosting,
    siteConfig: { applied: async () => ({ goals: [{ label: 'Deploys', source: 'deploys', role: 'outcome' }] }) },
  });
  const days = await run(make()).goalDays(site, '2026-12-26', '2026-12-28');
  assert.deepEqual(days.goals.map((g) => g.key), ['Deploys']);
  assert.deepEqual(days.rows.map((r) => r.value), [0, 1, 0]);
  const bad = await run(make({ vercel: { ...vercel, deployments: async () => { throw new Error('down'); } } })).goalDays(site, '2026-12-26', '2026-12-28');
  assert.deepEqual([bad.goals, bad.errors], [[], ['Deploys: down']]);
  assert.equal((await run(make()).suggest({ siteId: 's1' })).hosted, true);
});

test('signed in to Vercel: deploys show, and visits and charges are never asked for', async () => {
  const never = async () => { throw new Error('Web Analytics not found.'); };
  const o = await make({ vercel: { ...vercel, status: async () => ({ tokenSource: 'oauth' }), projects: async () => [{ id: 'prj_1', name: 'a-web', webAnalytics: { enabled: true } }], analytics: never, charges: never } }).overview(site, '28d');
  const [h] = o.hosts;
  assert.deepEqual([h.deploys.count, h.problems, h.traffic.numbers, h.traffic.note, h.cost.amount], [2, [], [], '', null]);
  assert.match(h.cost.note, /shows deploys.*access token/);
});

test('cost: Fly is worked out from list prices, Vercel is what was charged, the rest say they don’t share it', async () => {
  const fly = {
    status: async () => ({ tokenSource: 'env' }), matches: async () => ({ s1: { apps: ['a'] } }), apps: async () => [{ name: 'a', org: 'o' }], releases: async () => [],
    traffic: async () => ({ requests: 200, errors: 3, p95ms: 235, days: [] }),
    cost: async () => ({ amount: 8.95, currency: 'USD', parts: [{ name: '1 GB machine', note: 'Singapore', amount: 8.5 }], stopped: 1, unpriced: [] }),
    usage: async () => new Map([['2026-12-27', { memory: 300, memoryTotal: 1000, disk: 40, diskTotal: 3000, requests: 90 }], ['2026-12-28', { requests: 50 }]]),
  };
  const charged = { ...vercel, charges: async () => ({ amount: 3, currency: 'USD', days: new Map([['2026-12-27', 3]]), parts: [{ name: 'Builds', amount: 3 }], tagged: true, any: true }) };
  const netlify = { status: async () => ({ tokenSource: 'env' }), matches: async () => ({ s1: { siteIds: ['n1'] } }), sites: async () => [{ id: 'n1', name: 'n', account: 'me' }], deploys: async () => [], plan: async (a) => (a === 'me' ? 'Pro' : '') };
  const o = await make({ vercel: charged, netlify, fly }).overview(site, '7d');
  const [v, n, f] = ['vercel', 'netlify', 'fly'].map((k) => o.hosts.find((h) => h.key === k));
  assert.deepEqual([f.cost.kind, f.cost.amount], ['estimate', 8.95]);
  assert.match(f.cost.note, /estimate.*neither is a stopped machine/);
  assert.deepEqual([v.cost.kind, v.cost.amount, v.cost.days.at(-2)], ['charged', 3, 3]);
  assert.deepEqual([n.cost.kind, n.cost.amount, n.plan], ['none', null, 'Pro']);
  const memory = f.traffic.numbers.find((x) => x.key === 'memory');
  assert.deepEqual([memory.value, memory.of, memory.days.slice(-2)], [300, 1000, [300, null]]);
  assert.deepEqual(v.deploys.days.slice(-2), [1, 0]);
  assert.deepEqual([f.item, f.problems, n.problems], ['fly:a', [], []]);
});

test('memory, disk or cost that can’t be read never hides the rest of a host', async () => {
  const fail = async () => { throw new Error('no metrics'); };
  const fly = { status: async () => ({ tokenSource: 'env' }), matches: async () => ({ s1: { apps: ['a'] } }), apps: async () => [{ name: 'a', org: 'o' }], releases: async () => [], traffic: async () => ({ requests: 200, errors: 0, p95ms: 235, days: [] }), cost: fail, usage: fail };
  const f = (await make({ vercel: off, fly }).overview(site, '7d')).hosts[0];
  assert.equal(f.traffic.numbers[0].value, 200);
  assert.match(f.traffic.note, /no metrics/);
  assert.match(f.cost.note, /no metrics/);
});

test('all hosting: a project two sites share is listed once', async () => {
  const two = { ...store, sites: async () => [site, { id: 's2', host: 'b.com', label: 'B' }] };
  const o = await make({ store: two, vercel: { ...vercel, matches: async () => ({ s1: { projectIds: ['prj_1'] }, s2: { projectIds: ['prj_1'] } }), charges: async () => ({ amount: 0, currency: 'USD', days: new Map(), parts: [], tagged: true, any: false }) } }).all('28d');
  assert.deepEqual(o.hosts.map((h) => [h.item, h.site.label, h.cost.amount]), [['vercel:prj_1', 'A', null]]);
});

test('every Fly app is checked once for room, and one that can’t be read says so', async () => {
  const fly = { status: async () => ({ tokenSource: 'env' }), matches: async ([s]) => ({ [s.id]: { apps: s.id === 's1' ? ['a', 'b'] : ['a'] } }), apps: async () => [{ name: 'a', org: 'o' }, { name: 'b', org: 'o' }],
    room: async (name) => { if (name === 'b') throw new Error('no metrics'); return { disk: { value: 9, of: 10, among: 1 }, memory: null }; } };
  const two = { ...store, sites: async () => [site, { id: 's2', host: 'b.com', label: 'B' }] };
  const got = await make({ store: two, vercel: off, fly }).check();
  assert.deepEqual(got.map((x) => [x.id, x.siteId, x.use.map((u) => u.key), x.error]), [['fly:a', 's1', ['disk'], ''], ['fly:b', 's1', [], 'no metrics']]);
  assert.deepEqual(await make({ vercel: off }).check(), []);
  await assert.rejects(make({ vercel: off, fly: { ...fly, matches: async () => { throw new Error('bad token'); } } }).check(), /bad token/);
});

test('Fly nearly full: one alert at 80% and one when full, and it stays on top of Home until it’s fixed', async () => {
  let t = NOW;
  const state = { sites: [site], alerts: [] };
  const mem = { get: async () => state, update: async (fn) => fn(state), sites: async () => state.sites };
  const app = { id: 'fly:a-web', name: 'a-web', platform: 'Fly.io', siteId: 's1', url: 'https://fly.io/apps/a-web', error: '' };
  const GB = 1024 ** 3;
  let answer = [];
  const alerts = createAlerts({ store: mem, engines: {}, extensions: { list: async () => [] }, auth: {}, now: () => t, notify: { desktop: async () => ({}), webhook: async () => ({}) },
    hosting: { check: async () => { if (answer instanceof Error) throw answer; return answer; } } });
  const disk = (gb) => [{ ...app, use: [{ key: 'disk', value: gb * GB, of: 10 * GB, among: 1 }] }];
  const hour = async (next) => { answer = next; t += 3_600_000; const { fired } = await alerts.run(); return [fired.map((a) => a.title), (await alerts.warnings()).map((w) => w.title)]; };
  assert.deepEqual(await hour(disk(7.9)), [[], []]);
  assert.deepEqual(await hour(disk(8.6)), [['a-web: disk 86% used'], ['a-web: disk 86% used']]);
  assert.deepEqual(await hour(disk(9)), [[], ['a-web: disk 90% used']], 'told once, and the number on Home stays current');
  // Fly not answering isn't the same as fixed.
  assert.deepEqual((await hour([{ ...app, use: [], error: 'timed out' }]))[1], ['a-web: disk 90% used']);
  assert.deepEqual((await hour(new Error('bad token')))[1], ['a-web: disk 90% used']);
  assert.deepEqual(await hour(disk(9.9)), [['a-web: disk is full'], ['a-web: disk is full']]);

  // Its disk and its memory are two things to fix, so two rows in the Inbox.
  const both = [{ ...app, use: [{ key: 'disk', value: 99, of: 100, among: 1 }, { key: 'memory', value: 90, of: 100, among: 1 }] }];
  assert.deepEqual((await hour(both))[0], ['a-web: memory 90% used']);
  assert.equal((await alerts.unread()).unread, 2);
  assert.deepEqual((await alerts.feed()).alerts.map((a) => a.from), ['fly', 'fly', 'fly']);
  await hour(disk(9.9));
  state.alerts = state.alerts.filter((a) => a.part === 'disk');

  const day = new Date(NOW).toLocaleDateString('en-CA');
  const feed = createFeed({ store: mem, products: { list: async () => [] }, extensions: { list: async () => [] }, warnings: () => alerts.warnings(), today: () => day,
    calendar: { events: async () => ({ events: [], alerts: state.alerts.map((a) => ({ ...a, date: day })) }) }, outcomes: { claims: async () => new Map(), goalDays: async () => ({ goals: [], rows: [] }), productDays: async () => null } });
  const [home, one] = [await feed.get(), await feed.get({ of: 'site:s1' })];
  for (const got of [home, one]) assert.deepEqual(got.warnings.map((w) => [w.product.label, w.app, w.title, w.full, w.via, w.source]), [['A', 'a-web', 'Disk is full', true, ['fly'], 'hosting']]);
  assert.deepEqual(home.items.flatMap((x) => x.entries.map((e) => e.text)), ['disk 86% used'], 'what’s on top isn’t a post as well');
  const phone = await createPhoneNews({ feed, calendar: { metrics: async () => null }, store: mem }).news();
  assert.deepEqual(phone.warnings.map((w) => [w.key, w.from, w.logo, w.title]), [['site:s1', 'Fly.io', 'fly', 'Disk is full']]);

  assert.deepEqual((await hour(disk(3)))[1], [], 'gone once it’s fixed');
  await hour(disk(8.6));
  await alerts.saveSettings({ rules: { hosting: { enabled: true, full: 0.9 } } });
  assert.deepEqual(await alerts.warnings(), []);
  // After a day without an answer it's no longer known.
  await alerts.saveSettings({});
  await hour(disk(8.6));
  t += 25 * 3_600_000;
  assert.deepEqual((await hour(new Error('bad token')))[1], []);
});
