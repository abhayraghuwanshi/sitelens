import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countryName, createPhoneLens, mergeSearch, pageName } from '../server/phone-lens.mjs';
import { nth } from '../web/phone-app/words.js';

const SITES = [{ id: 'a', label: 'Site A', host: 'a.com', searchSite: 'sc-domain:a.com', propertyId: '1' }, { id: 'b', label: 'Site B', host: 'b.com', searchSite: 'sc-domain:b.com', propertyId: '2' }];
const DAYS = { from: '2026-12-01', to: '2026-12-07', back: '7' };
function world(search, sites = SITES, report = undefined) {
  const calls = [];
  const calendar = { breakdown: async (q) => { calls.push(q); return { errors: [], rows: q.by === 'page' ? [{ key: 'Site A /blog/press-leaves', value: 9 }, { key: 'Site B /', value: 4 }] : [{ key: 'mobile', value: 7 }, { key: 'desktop', value: 3 }, { key: 'tablet', value: 0 }] }; } };
  const run = async (q) => { calls.push(q); return search(q); };
  return { calls, ...createPhoneLens({ calendar, store: { sites: async () => sites }, auth: { token: async () => 't' }, search: run, ...(report ? { report } : {}) }) };
}

test('names people use, not codes or paths', () => {
  assert.equal(countryName('ind'), 'India');
  assert.equal(countryName('zzz'), 'Unknown');
  assert.deepEqual(pageName('/blog/how-to-press-leaves/?x=1'), { name: 'How to press leaves', path: '/blog/how-to-press-leaves/' });
  assert.equal(pageName('/').name, 'Home page');
  assert.equal(pageName('(not set)').name, 'Unknown page');
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(nth), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd', '111th']);
});

test('a spot on several sites is weighted by how often each was shown', () => {
  const m = mergeSearch([[{ key: 'x', clicks: 1, impressions: 90, position: 2 }], [{ key: 'x', clicks: 2, impressions: 10, position: 12 }]]);
  assert.deepEqual(m.get('x'), { clicks: 3, impressions: 100, spot: 3 });
});

test('searches: clicks, spot now and in the span before', async () => {
  const w = world(({ body }) => (body.startDate === '2026-12-01'
    ? [{ key: 'press leaves', clicks: 5, impressions: 50, position: 3.2 }, { key: 'nobody clicked', clicks: 0, impressions: 900, position: 40 }]
    : [{ key: 'press leaves', clicks: 1, impressions: 50, position: 8 }]), [SITES[0]]);
  const r = await w.lens({ site: 'a', metric: 'search', by: 'query', ...DAYS });
  assert.deepEqual(r.rows, [{ n: 5, name: 'press leaves', spot: 3, spotWas: 8 }]);
  assert.deepEqual(w.calls.map((c) => [c.body.startDate, c.body.endDate]), [['2026-12-01', '2026-12-07'], ['2026-11-24', '2026-11-30']]);
});

test('the same path on two sites stays two pages; one site failing is said', async () => {
  const both = world(({ siteUrl }) => [{ key: `https://${siteUrl.slice(10)}/`, clicks: 2, impressions: 9, position: 1 }]);
  assert.deepEqual((await both.lens({ metric: 'search', by: 'page', ...DAYS })).rows.map((r) => r.hint), ['Site A, /', 'Site B, /']);
  const half = world(({ siteUrl }) => { if (siteUrl.endsWith('b.com')) throw new Error('no'); return [{ key: 'IND', clicks: 2, impressions: 9, position: 1 }]; });
  const r = await half.lens({ metric: 'search', by: 'country', ...DAYS });
  assert.deepEqual([r.rows, r.errors], [[{ n: 2, name: 'India' }], ['Site B']]);
  const none = world(() => { throw new Error('no'); });
  await assert.rejects(none.lens({ metric: 'search', by: 'country', ...DAYS }), /no/);
});

test('visits by page and device; anything else is refused', async () => {
  const w = world(() => []);
  assert.deepEqual((await w.lens({ metric: 'visits', by: 'page', ...DAYS })).rows, [{ n: 9, key: '/blog/press-leaves', site: 'a', name: 'Press leaves', hint: 'Site A, /blog/press-leaves' }, { n: 4, key: '/', site: 'b', name: 'Home page', hint: 'Site B, /' }]);
  assert.deepEqual((await w.lens({ metric: 'visits', by: 'device', ...DAYS })).rows.map((r) => r.name), ['Phone', 'Computer']);
  await assert.rejects(w.lens({ metric: 'visits', by: 'query', ...DAYS }), /Unknown view/);
  await assert.rejects(w.lens({ metric: 'search', by: 'page', from: 'x', to: 'y' }), /from and to/);
  await assert.rejects(w.lens({ site: 'zz', metric: 'visits', by: 'page', ...DAYS }), /Unknown site/);
});

test('UTM links cover 12 months whatever days are picked, one row per campaign', async () => {
  const asked = [];
  const row = (date, sessionCampaignName, sessionSource, sessions) => ({ date, sessionCampaignName, sessionSource, sessionMedium: 'social', sessions: String(sessions) });
  const w = world(() => [], SITES, async (q) => {
    asked.push(q);
    if (q.propertyId === '2') throw new Error('no');
    return { rows: [row('20260301', 'Launch_Post', 'reddit', 5), row('20260310', 'launch-post', 'twitter', 2), row('20261201', '(organic)', 'google', 90), row('20261105', 'news', 'newsletter', 9)] };
  });
  const r = await w.lens({ metric: 'visits', by: 'link', ...DAYS });
  assert.deepEqual(r.rows.map((x) => [x.name, x.n, x.last]), [['news', 9, '2026-11-05'], ['Launch_Post', 7, '2026-03-10']]);
  assert.match(r.rows[1].hint, /^Site A, Reddit and X$/);
  assert.deepEqual(r.errors, ['Site B']);
  assert.deepEqual(asked[0].body.dateRanges, [{ startDate: '2025-12-07', endDate: '2026-12-07' }]);
  await assert.rejects(w.lens({ site: 'b', metric: 'visits', by: 'link', ...DAYS }), /no/);
  await assert.rejects(w.lens({ metric: 'search', by: 'link', ...DAYS }), /Unknown view/);
});
