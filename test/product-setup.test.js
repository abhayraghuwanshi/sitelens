import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeProduct, createProducts } from '../server/products.mjs';
import { registrarKey, guessHosting, createProductSetup } from '../server/product-setup.mjs';
import { gradeDomains, hostingContext, gradeDeploys } from '../server/journey.mjs';
import { deriveTerms } from '../server/mentions.mjs';

const NOW = Date.parse('2026-10-30T12:00:00Z');
const DAY = 86_400_000;

test('normalizeProduct: domains, hosting and keywords per stage', () => {
  const p = normalizeProduct({
    label: 'Infraplan',
    domains: ['https://InfraPlan.cloud/path', { name: 'infraplan.cloud' }, { name: 'docs.infraplan.cloud', registrar: 'hostinger' }],
    hosting: { provider: 'hostinger', note: 'Business plan' },
    keywords: ['Infra Plan', 'infra plan'],
  });
  assert.deepEqual(p.domains, [{ name: 'infraplan.cloud' }, { name: 'docs.infraplan.cloud', registrar: 'hostinger' }]);
  assert.deepEqual(p.hosts, [{ provider: 'hostinger', note: 'Business plan' }], 'an older single host becomes a list of one');
  assert.equal(p.hosting, undefined);
  assert.deepEqual(p.keywords, ['infra plan']);
  // A domain alone is enough to make a product.
  assert.equal(normalizeProduct({ label: 'X', domains: ['x-site.com'] }).id, 'x');
  assert.throws(() => normalizeProduct({ label: 'X', domains: ['not a domain'] }), /isn’t a domain/);
  assert.throws(() => normalizeProduct({ label: 'X', domains: ['a.com'], hosting: { provider: 'heroku2' } }), /Unknown hosting/);
  assert.throws(() => normalizeProduct({ label: 'X', domains: ['a.com'], hosting: { provider: 'firebase', firebase: { project: 'my-proj-1', service: 'web' } } }), /analytics site/);
  assert.throws(() => normalizeProduct({ label: 'X', domains: ['a.com'], keywords: ['abc'] }), /4–60/);
  // Old products (no new fields) keep their exact shape.
  assert.deepEqual(normalizeProduct({ label: 'Y', siteId: 's1' }), { id: 'y', label: 'Y', siteId: 's1', repos: [], extensionIds: [] });
});

test('registrarKey and guessHosting read RDAP names and DNS answers', () => {
  assert.equal(registrarKey('HOSTINGER operations, UAB'), 'hostinger');
  assert.equal(registrarKey('GoDaddy.com, LLC'), 'godaddy');
  assert.equal(registrarKey('Some Registrar Ltd'), 'other');
  assert.equal(registrarKey(''), '');
  assert.equal(guessHosting({ a: ['76.76.21.21'], cname: [] }), 'vercel');
  assert.equal(guessHosting({ a: [], cname: ['cool.netlify.app'] }), 'netlify');
  assert.equal(guessHosting({ a: ['185.199.110.153'], cname: [] }), 'github-pages');
  assert.equal(guessHosting({ a: ['35.219.200.52'], cname: [] }), 'firebase');
  assert.equal(guessHosting({ a: ['1.2.3.4'], cname: [] }), '');
});

test('gradeDomains: worst domain wins and items name the domain', () => {
  const ok = { host: 'a.com', rdap: { expires: NOW + 300 * DAY }, tls: { validTo: NOW + 60 * DAY, trusted: true }, dns: { a: ['1.1.1.1'], aaaa: [], cname: [] } };
  const soon = { ...ok, host: 'b.cloud', rdap: { expires: NOW + 20 * DAY } };
  const g = gradeDomains([ok, soon], [{ name: 'a.com' }, { name: 'b.cloud', registrar: 'hostinger' }], NOW);
  assert.equal(g.status, 'warn');
  assert.equal(g.headline, 'b.cloud: domain expires in 20d');
  assert.ok(g.items.some((i) => i.label === 'b.cloud · Domain'));
  assert.equal(g.domains[1].renewUrl, 'https://hpanel.hostinger.com/domains');
  assert.equal(gradeDomains([ok], [{ name: 'a.com' }], NOW).headline, 'Domain, DNS and SSL are fine');
});

test('hostingContext explains hosts without a deploy feed', () => {
  const quiet = gradeDeploys({ ships: [], dates: ['2026-10-30'] });
  const h = hostingContext(quiet, [{ provider: 'hostinger', note: 'Business plan' }], false);
  assert.equal(h.headline, 'Hostinger: no deploy feed. Add a note when you ship');
  assert.equal(h.items[0].text, 'Hostinger · Business plan');
  assert.equal(hostingContext(quiet, [{ provider: 'firebase' }], false).headline, 'Firebase backend not linked yet');
  const two = hostingContext(quiet, [{ provider: 'firebase' }, { provider: 'fly' }], false);
  assert.equal(two.headline, quiet.headline, 'another host with deploys still answers');
  assert.deepEqual(two.items.slice(0, 2).map((i) => i.text), ['Firebase App Hosting', 'Fly.io']);
  assert.equal(hostingContext(quiet, null, false), quiet);
});

test('deriveTerms searches product keywords under the product scopes', () => {
  const terms = deriveTerms({ products: [{ label: 'Cooldesk', siteId: 's1', repos: [], extensionIds: [], keywords: ['cool desk'] }] });
  assert.deepEqual(terms.find((t) => t.term === 'cool desk').scopes, ['site:s1']);
});

test('setup.save writes the hosting choice through to Firebase and Vercel links', async () => {
  const calls = [];
  let saved;
  const setup = createProductSetup({
    products: { save: async (input) => (saved = normalizeProduct(input)) },
    store: {},
    firebase: { status: async () => ({ links: [{ siteId: 's1', project: 'old-proj-1', service: 'web' }] }), setLink: async (...a) => calls.push(['firebase', ...a]) },
    vercel: { setMatch: async (...a) => calls.push(['vercel', ...a]) },
    journey: { clear: () => {} },
    mentions: {},
  });
  const out = await setup.save({ label: 'App', siteId: 's1', hosting: { provider: 'firebase', firebase: { project: 'new-proj-1', service: 'web' } } });
  assert.deepEqual(out.linked, ['firebase']);
  assert.deepEqual(calls[0], ['firebase', 's1', { project: 'new-proj-1', service: 'web', location: '' }]);
  // Same backend again: no relink (relinking wipes the site's log history).
  calls.length = 0;
  const again = createProductSetup({
    products: { save: async (input) => normalizeProduct(input) },
    store: {},
    firebase: { status: async () => ({ links: [{ siteId: 's1', project: 'new-proj-1', service: 'web' }] }), setLink: async (...a) => calls.push(a) },
    vercel: {}, journey: {}, mentions: {},
  });
  assert.deepEqual((await again.save({ label: 'App', siteId: 's1', hosting: { provider: 'firebase', firebase: { project: 'new-proj-1', service: 'web' } } })).linked, []);
  assert.equal(calls.length, 0);
  await setup.save({ label: 'App', siteId: 's1', hosting: { provider: 'vercel', vercel: { projectId: 'prj_abc123' } } });
  assert.deepEqual(calls.at(-1), ['vercel', 's1', ['prj_abc123']]);
  assert.ok(saved);
});

test('setup.save links the chosen Netlify site or Fly.io app to the site', async () => {
  const calls = [];
  const setup = createProductSetup({
    products: { save: async (input) => normalizeProduct(input) },
    store: {},
    firebase: { status: async () => ({ links: [] }) },
    vercel: {},
    netlify: { setMatch: async (...a) => calls.push(['netlify', ...a]) },
    fly: { setMatch: async (...a) => calls.push(['fly', ...a]) },
    journey: { clear: () => {} },
    mentions: {},
  });
  assert.deepEqual((await setup.save({ label: 'App', siteId: 's1', hosting: { provider: 'netlify', netlify: { siteId: 'abc-123' } } })).linked, ['netlify']);
  assert.deepEqual(calls.at(-1), ['netlify', 's1', ['abc-123']]);
  assert.deepEqual((await setup.save({ label: 'App', siteId: 's1', hosting: { provider: 'fly', fly: { app: 'my-app' } } })).linked, ['fly']);
  assert.deepEqual(calls.at(-1), ['fly', 's1', ['my-app']]);
  // Bad IDs are refused before anything is linked.
  await assert.rejects(setup.save({ label: 'App', siteId: 's1', hosting: { provider: 'fly', fly: { app: 'Not An App' } } }), /Fly\.io app/);
  await assert.rejects(setup.save({ label: 'App', siteId: 's1', hosting: { provider: 'netlify', netlify: { siteId: 'a b' } } }), /Netlify site/);
  assert.equal(calls.length, 2);
});

test('guessHosting knows Fly.io from its CNAME', () => {
  assert.equal(guessHosting({ cname: ['my-app.fly.dev.'], a: [] }), 'fly');
  assert.equal(guessHosting({ cname: ['my-app.fly.dev'], a: [] }), 'fly');
  assert.equal(guessHosting({ cname: ['notfly.dev.example.com'], a: [] }), '');
});

test('a site can run on several hosts, and taking one out unlinks only that one', async () => {
  const calls = [];
  const matcher = (key) => ({ setMatch: async (...a) => calls.push([key, ...a]) });
  const setup = createProductSetup({
    products: { save: async (input) => normalizeProduct(input) },
    store: {},
    firebase: { status: async () => ({ links: [{ siteId: 's1', project: 'my-proj-1', service: 'web' }] }), setLink: async (...a) => calls.push(['firebase', ...a]) },
    vercel: matcher('vercel'), netlify: matcher('netlify'), fly: matcher('fly'),
    journey: {}, mentions: {},
  });
  const vercel = { provider: 'vercel', vercel: { projectIds: ['prj_abc123', 'prj_def456'] } };
  const fly = { provider: 'fly', fly: { apps: ['my-app'] } };
  const firebase = { provider: 'firebase', firebase: { project: 'my-proj-1', service: 'web' } };
  const save = async (hosts, hostsBefore) => { calls.length = 0; return setup.save({ label: 'App', siteId: 's1', hosts, hostsBefore }); };

  const both = await save([vercel, fly, { provider: 'fly', fly: { app: 'other' } }], []);
  assert.deepEqual(both.hosts, [vercel, fly], 'one entry a host');
  assert.deepEqual(both.linked, ['vercel', 'fly']);
  assert.deepEqual(calls, [['vercel', 's1', ['prj_abc123', 'prj_def456']], ['fly', 's1', ['my-app']]]);

  const one = await save([fly], [vercel, fly]);
  assert.deepEqual(one.unlinked, ['vercel']);
  assert.deepEqual(calls, [['fly', 's1', ['my-app']], ['vercel', 's1', []]]);

  // One of two projects taken out: the other stays linked.
  const fewer = await save([{ provider: 'vercel', vercel: { projectIds: ['prj_def456'] } }], [vercel]);
  assert.deepEqual([fewer.unlinked, calls], [[], [['vercel', 's1', ['prj_def456']]]]);
  await assert.rejects(save([{ provider: 'vercel', vercel: { projectIds: ['prj_abc123', 'nope'] } }], []), /Vercel project ID/);

  // Still picked, but no app chosen any more.
  assert.deepEqual((await save([{ provider: 'fly' }], [fly])).unlinked, ['fly']);

  // Unlinking Firebase deletes its history, so only a form that showed it can do that.
  assert.deepEqual((await save([fly])).unlinked, []);
  assert.equal(calls.some(([key]) => key === 'firebase'), false);
  assert.deepEqual((await save([{ provider: 'firebase' }], [firebase])).unlinked, []);
  assert.deepEqual((await save([], [firebase])).unlinked, ['firebase']);
  assert.deepEqual(calls, [['firebase', 's1', null]]);
});

test('a product saved with one host reads as a list of hosts', async () => {
  const saved = { products: [{ id: 'app', label: 'App', siteId: 's1', hosting: { provider: 'fly', fly: { app: 'my-app' } } }, { id: 'b', label: 'B', siteId: 's2', hosts: [{ provider: 'vercel' }] }] };
  const products = createProducts({ store: { get: async () => saved } });
  const [a, b] = await products.list();
  assert.deepEqual(a, { id: 'app', label: 'App', siteId: 's1', hosts: [{ provider: 'fly', fly: { apps: ['my-app'] } }] }, 'and its single app as a list of apps');
  assert.deepEqual(b.hosts, [{ provider: 'vercel' }]);
});
