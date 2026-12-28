import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhoneNews, newsDays, newsRow } from '../server/phone-news.mjs';

const shop = { key: 'site:s1', label: 'Shop', site: 's1', host: 'shop.com' };
const lab = { key: 'product:lab', label: 'Lab', site: '' };
const item = (kind, entries, extra = {}) => ({ id: `${kind}1`, date: '2026-12-28', kind, product: shop, entries, ...extra });
const says = (r) => [r.icon, r.title, r.more];

test('each kind of news is one short row, and a number opens the number it’s about', () => {
  const result = newsRow(item('result', [{ label: 'Sign-ups', value: 3 }, { label: 'Went live', value: 1 }]));
  assert.deepEqual([result.title, result.metric, result.group], ['3 sign-ups, 1 went live', 'goal:Sign-ups', 'results']);
  const fell = newsRow(item('change', [{ what: 'Visits', up: false, value: 5, usual: 24.4, alert: 'a1' }]));
  assert.deepEqual([...says(fell), fell.metric, fell.group], ['down', 'Visits fell to 5', 'usually 24 a day', 'visits', 'alerts']);
  const ship = (...texts) => says(newsRow(item('ship', texts.map((text) => ({ type: 'deploy', text })))));
  assert.deepEqual(ship('Deploy: New pricing page'), ['deploy', 'New pricing page', 'went live']);
  assert.deepEqual(ship('Deploy shop v72: Release', 'Deploy shop v71: Release'), ['deploy', '2 updates went live', 'v72']);
  const issue = newsRow(item('issue', [{ text: 'It crashes', repo: 'me/shop', number: 4, by: 'ana', state: 'open' }]));
  assert.deepEqual([issue.key, issue.repos], ['site:s1', ['me/shop']]); // so a product or repo can show its own news
  assert.deepEqual([issue.title, issue.more, issue.state, issue.url], ['It crashes', 'issue by ana', 'open', 'https://github.com/me/shop/issues/4']);
  assert.equal(newsRow(item('pull', [{ text: 'a', repo: 'me/shop', number: 4 }, { text: 'b', repo: 'me/shop', number: 5 }])).title, '2 pull requests raised');
  // Only a web address becomes a link.
  assert.equal(newsRow(item('talk', [{ type: 'mention', text: 'Reddit: Nice', url: 'javascript:alert(1)' }])).url, '');
});

test('one site shows only its own news, day by day', () => {
  const feed = { today: '2026-12-28', items: [item('note', [{ text: 'Hi' }]), item('note', [{ text: 'Lab' }], { product: lab }), item('note', [{ text: 'Old' }], { date: '2026-12-27' })] };
  assert.deepEqual(newsDays(feed).map((d) => [d.name, d.rows.length]), [['Today', 2], ['Yesterday', 1]]);
  assert.deepEqual(newsDays(feed, 's1').map((d) => d.rows.length), [1, 1]);
});

test('a product without a result shows its visits, and a half-known past isn’t compared', async () => {
  const day = (i) => new Date(Date.UTC(2026, 10, 2 + i)).toISOString().slice(0, 10); // 2 Nov … 27 Dec
  const make = (from) => createPhoneNews({
    feed: { get: async () => ({ today: '2026-12-28', items: [], products: [{ ...shop, result: null }, { ...lab, result: { label: 'Downloads', value: 9, previous: 4 } }], openSource: [{ name: 'me/kit', short: 'kit', stars: 2, starsGained: 1, issuesOpen: 1, pullsOpen: 0 }], errors: [] }) },
    store: { sites: async () => [{ id: 's1', label: 'Shop' }] },
    calendar: { metrics: async () => ({ days: Array.from({ length: 56 }, (_, i) => ({ date: day(i), sessions: i < from ? null : i < 28 ? 1 : 2 })) }) },
  });
  const all = await make(0).news();
  assert.deepEqual(all.products.map((p) => [p.name, p.value, p.label, p.was]), [['Shop', 56, 'visits', 28], ['Lab', 9, 'downloads', 4]]);
  assert.deepEqual([all.repos[0].more, all.repos[0].full, all.repos[0].issues], ['1 open issue', 'me/kit', 1]);
  assert.equal((await make(20).news()).products[0].was, null);
  const one = await make(0).news({ site: 's1' });
  assert.deepEqual([one.products.length, one.repos.length], [1, 0]);
});
