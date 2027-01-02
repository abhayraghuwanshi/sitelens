import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { createCloudflarePages, matchPages, publicDeploy } from '../server/cloudflare-pages.mjs';
import { createHosting } from '../server/hosting.mjs';
import { normalizeProduct } from '../server/products.mjs';

const NOW = Date.parse('2026-11-27T12:00:00Z');
const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const stage = (name, status) => ({ latest_stage: { name, status } });
const DEPLOYS = [
  { id: 'dddddddd-1', created_on: '2026-11-26T10:00:00Z', ...stage('deploy', 'success'), deployment_trigger: { metadata: { branch: 'main', commit_hash: 'abcdef1234', commit_message: 'Ship checkout\n\nMore' } } },
  { id: 'dddddddd-2', created_on: '2026-11-25T10:00:00Z', ...stage('build', 'failure'), deployment_trigger: { metadata: { commit_message: 'Break the build' } } },
  { id: 'dddddddd-3', created_on: '2026-11-24T10:00:00Z', ...stage('build', 'active') },
  { id: 'dddddddd-4', created_on: '2026-11-23T10:00:00Z', is_skipped: true, ...stage('deploy', 'success') },
  { id: 'dddddddd-5', created_on: '2026-11-22T10:00:00Z', ...stage('build', 'canceled') },
];
const dirs = [];
after(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'studio-pages-'));
  dirs.push(dir);
  const store = createStore(dir);
  await store.saveSite({ id: 'shop', host: 'shop.example' });
  await store.saveSite({ id: 'docs', host: 'docs-x1.pages.dev' });
  const calls = [];
  const fetchImpl = async (given, init) => {
    const url = new URL(String(given));
    const path = url.pathname.replace('/client/v4', '');
    calls.push(path + url.search);
    const json = (status, result, more = {}) => ({ ok: status < 400, status, json: async () => ({ success: status < 400, result, errors: [], ...more }) });
    if (init.headers.Authorization !== 'Bearer good') return json(403, null, { errors: [{ message: 'Authentication error' }] });
    if (path === '/accounts') return json(200, [{ id: A, name: 'Mine' }, { id: B, name: 'Client' }]);
    if (path === `/accounts/${B}/pages/projects`) return json(403, null);
    if (path === `/accounts/${A}/pages/projects`) {
      const extra = Array.from({ length: 9 }, (_, i) => ({ name: `extra-${i}`, subdomain: `extra-${i}.pages.dev`, domains: [] }));
      return json(200, url.searchParams.get('page') === '1'
        ? [{ name: 'shop', subdomain: 'shop-9z.pages.dev', domains: ['shop-9z.pages.dev', 'www.shop.example'], deployment_configs: { production: { env_vars: { KEY: { value: 'hidden-value' } } } } }, ...extra]
        : [{ name: 'docs', subdomain: 'docs-x1.pages.dev', domains: ['docs-x1.pages.dev'] }]);
    }
    if (path === `/accounts/${A}/pages/projects/shop/deployments`) return json(200, DEPLOYS);
    return json(200, []);
  };
  return { store, calls, pages: createCloudflarePages({ store, fetchImpl, now: () => NOW }) };
}

test('a token is checked before it’s saved', async () => {
  const { store, pages } = await setup();
  await assert.rejects(pages.saveToken('bad'), (err) => err.kind === 'cloudflare-pages-auth' && /Cloudflare Pages: Read/.test(err.hint));
  assert.equal((await pages.status()).tokenSource, '');
  assert.deepEqual(await pages.saveToken(' good '), { ok: true, projects: 11 });
  assert.equal((await pages.status()).tokenSource, 'settings');
  await pages.saveToken('');
  assert.equal((await store.get()).sources.cloudflarePagesToken, undefined);
});

test('every page of projects, one refused account doesn’t hide the other, and no build settings leave', async () => {
  const { pages, calls } = await setup();
  await pages.saveToken('good');
  const list = await pages.projects();
  assert.equal(list.length, 11);
  assert.doesNotMatch(JSON.stringify(list), /hidden-value/);
  assert.ok(calls.some((c) => /projects\?page=2&per_page=10/.test(c)));
});

test('matched by own domain or pages.dev; a hand pick wins', async () => {
  const { pages, store } = await setup();
  await pages.saveToken('good');
  const sites = await store.sites();
  const m = await pages.matches(sites);
  assert.deepEqual([m.shop.projects, m.docs.projects], [[`${A}/shop`], [`${A}/docs`]]);
  await pages.setMatch('shop', []);
  assert.deepEqual((await pages.matches(sites)).shop, { project: '', projects: [], manual: true });
  await assert.rejects(pages.setMatch('shop', ['../../user/tokens']), /isn’t a Cloudflare Pages project/);
  assert.deepEqual(matchPages([{ id: 'x', host: '' }], await pages.projects()).x.projects, []);
});

test('deploys that went live or failed are marks; running, skipped and cancelled ones aren’t', async () => {
  const { pages } = await setup();
  await pages.saveToken('good');
  const marks = (await pages.annotations({ from: '2026-11-01', to: '2026-11-27' })).filter((m) => m.scope === 'site:shop');
  assert.deepEqual(marks.map((m) => [m.date, m.label]), [['2026-11-26', 'Deploy on shop: Ship checkout'], ['2026-11-25', 'Failed deploy on shop: Break the build']]);
  assert.equal(marks[0].url, `https://dash.cloudflare.com/${A}/pages/view/shop/dddddddd-1`);
  assert.equal(publicDeploy({}).state, '');
});

test('a site’s Hosting page counts them', async () => {
  const { pages, store } = await setup();
  await pages.saveToken('good');
  const off = { status: async () => ({ tokenSource: '' }) };
  const hosting = createHosting({ store, vercel: off, netlify: off, fly: off, firebase: off, pages, env: {}, now: () => NOW });
  const { hosts, errors } = await hosting.overview(await store.site('shop'), '28d');
  assert.deepEqual(errors, []);
  assert.deepEqual([hosts[0].name, hosts[0].project, hosts[0].deploys.count, hosts[0].deploys.failed, hosts[0].cost.kind], ['Cloudflare Pages', 'shop', 1, 1, 'none']);
  assert.match(hosts[0].cost.note, /Cloudflare/);
});

test('a product keeps the projects picked for it', () => {
  const made = (projects) => normalizeProduct({ label: 'Shop', siteId: 'shop', hosts: [{ provider: 'cloudflare-pages', 'cloudflare-pages': { projects } }] });
  assert.deepEqual(made([`${A}/shop`]).hosts, [{ provider: 'cloudflare-pages', 'cloudflare-pages': { projects: [`${A}/shop`] } }]);
  assert.throws(() => made(['nope']), /Cloudflare Pages project/);
});
