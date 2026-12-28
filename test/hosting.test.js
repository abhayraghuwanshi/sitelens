import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHosting } from '../server/hosting.mjs';
import { createOutcomes } from '../server/outcomes.mjs';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const at = (day) => Date.parse(`${day}T10:00:00Z`);
const site = { id: 's1', host: 'a.com', label: 'A' };
const off = { status: async () => ({ tokenSource: '' }) };
const none = { status: async () => ({ links: [] }), annotations: async () => [] };
const store = { get: async () => ({}), sites: async () => [site] };
const vercel = {
  status: async () => ({ tokenSource: 'settings' }),
  matches: async () => ({ s1: { projectId: 'prj_1' } }),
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
  assert.deepEqual(o.hosts[0].deploys.latest.map((d) => [d.label, d.ok]), [['New pricing', true], ['Broken', false], ['First', true]]);
  assert.match(o.hosts[0].traffic.note, /Web Analytics/);
  assert.equal(h.known({ id: 'demo', demo: true }), false);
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
  const fly = { status: async () => ({ tokenSource: 'env' }), matches: async () => ({ s1: { app: 'a' } }), apps: async () => [{ name: 'a', org: 'o' }], releases: async () => releases };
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
