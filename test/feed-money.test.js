import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adFlows, createCosts, moneyPosts, moneyWeek, oneBill, ownFlows, saleFlows } from '../server/feed-money.mjs';
import { addDays } from '../server/calendar.mjs';
import { buildFeed } from '../server/feed.mjs';
import { figuresOf, isMoney, lookOf, postText, whatText } from '../shared/sitelens/news.js';
import { resultWords } from '../server/phone-home-results.mjs';
import { moneyCard } from '../server/phone-home-sites.mjs';
import { coins, moneyText } from '../shared/sitelens/money.js';

const today = '2026-12-30'; // a Wednesday
const last = '2026-12-29';
const shop = { key: 'site:s1', label: 'Shop', site: 's1', host: 'shop.test' };
// `back` days ago → amount
const days = (by, n = 28) => new Map(Array.from({ length: n }, (_, i) => [addDays(last, i - n + 1), by[n - 1 - i] || 0]));
const sales = (by, currency = 'USD', through = last) => saleFlows({ id: 'ios-1', title: 'Lantern' }, shop, [{ currency, days: days(by), through }])[0];
const rows = (x) => x.under.map((r) => [r.title, r.value]);

test('amounts read as money', () => {
  assert.deepEqual([moneyText(84, 'USD'), moneyText(12.5, 'USD'), moneyText(1200, 'INR'), moneyText(30), moneyText(-3, 'EUR')], ['$84', '$12.50', '₹1,200', '30', '-€3']);
});

test('the week’s money is one post: what came in against the week before, and each place it came from or went to', () => {
  const ads = adFlows(shop, { currency: 'USD', days: [...days({ 0: 1 })].map(([date, v]) => ({ date, earned: v ? 24 : 0, spent: v ? 30 : 0 })) }, last);
  const got = moneyWeek({ flows: [sales({ 1: 40, 3: 20, 8: 72 }), ...ads], costs: [{ id: 'fly:shop', name: 'Fly.io', sub: 'shop', amount: 7, currency: 'USD', kind: 'estimate', via: ['fly'] }] }, { today });
  assert.deepEqual([got.title, got.text, got.when, got.weekly], ['You made $84', '$12 more than the week before.', 'last 7 days', undefined]);
  assert.deepEqual(rows(got), [['App Store', '$60'], ['Ads on your site', '$24'], ['You spent on ads', '$30'], ['Fly.io', 'about $7']]);
  assert.equal(got.under.at(-1).sub, 'A month, shop');
  // Past 40 coins, one stands for more.
  assert.deepEqual([got.art.thing, got.art.n, got.say], ['coin', 8, 'Each coin is about $10.']);
  assert.deepEqual(got.via, ['appstore', 'googleanalytics', 'fly']);
});

test('an amount in coins', () => {
  assert.deepEqual([coins(9, 'USD').art.n, coins(40, 'USD').art.n, coins(900, 'INR').art.n], [9, 40, 9]);
  assert.deepEqual([coins(9, 'USD').art.plain, coins(900, 'INR').art.plain, coins(900, 'INR').say], [undefined, true, 'Each coin is about ₹100.']);
  assert.deepEqual([coins(0.7, 'USD'), coins(0, 'USD'), coins(-3, 'USD')], [null, null, null]);
});

test('money has a place of its own in the filter', () => {
  assert.deepEqual([{ about: 'money', via: ['supabase'] }, { type: 'bill' }, { currency: 'USD' }, { type: 'deploy' }].map(isMoney), [true, true, true, false]);
});

test('two currencies are never added up', () => {
  const got = moneyWeek({ flows: [sales({ 1: 40 }), sales({ 1: 900 }, 'INR')] }, { today });
  assert.deepEqual([got.title, got.text, got.art, got.say], ['You made ₹900 and $40', '', null, '']);
});

test('a report that isn’t in yet doesn’t look like a fall', () => {
  const late = sales({ 2: 10, 3: 5 }, 'USD', '2026-12-27');
  const got = moneyWeek({ flows: [late] }, { today });
  assert.deepEqual([got.title, got.when, got.art.n, got.say], ['You made $15', '7 days to 27 December', 15, 'Each coin is $1.']);
  // One that stopped weeks ago doesn't hold the others back.
  assert.equal(moneyWeek({ flows: [sales({ 1: 4 }), sales({ 20: 9 }, 'USD', '2026-12-08')] }, { today }).when, 'last 7 days');
});

test('nothing this week, only ads, only costs, or nothing at all', () => {
  assert.deepEqual([moneyWeek({ flows: [sales({ 9: 12 })] }, { today })].map((x) => [x.title, x.text]), [['No money came in', '$12 less than the week before.']]);
  const spent = adFlows(shop, { currency: 'EUR', days: [{ date: last, earned: null, spent: 30 }] }, last);
  assert.equal(moneyWeek({ flows: spent }, { today }).title, 'You spent €30 on ads');
  // What it costs changes slowly: once a week, on its Monday.
  const cost = moneyWeek({ costs: [{ id: 'fly:shop', name: 'Fly.io', sub: 'shop', amount: 7.4, currency: 'USD', kind: 'estimate', via: ['fly'] }] }, { today });
  assert.deepEqual([cost.title, cost.date, cost.weekly, cost.when], ['Running your products costs about $7.40 a month', '2026-12-28', true, '28 December']);
  assert.equal(moneyWeek({ flows: [sales({})] }, { today }), null);
});

test('a day far above usual, and a sale after two quiet weeks, are posts of their own', () => {
  const got = moneyPosts([sales({ 0: 4, 5: 0.7 }), sales(Object.fromEntries(Array.from({ length: 28 }, (_, i) => [i, i === 2 ? 30 : 5])), 'EUR')], { from: '2026-12-01', to: today });
  assert.deepEqual(got.map((p) => [p.date, p.entry.value, p.entry.currency]), [['2026-12-24', 0.7, 'USD'], [last, 4, 'USD'], ['2026-12-27', 30, 'EUR']]);
  const [item] = buildFeed({ numbers: [got[2]] });
  assert.deepEqual([whatText(item.kind, item.entries), lookOf(item.kind, item.entries), postText(item.kind, item.entries)], ['Money', 'money', '€30 App Store sales']);
  assert.deepEqual([figuresOf('result', item.entries)[0].value, figuresOf('result', item.entries)[0].note], ['€30', 'Usually €5 a day']);
  assert.equal(figuresOf('result', [got[0].entry])[0].note, 'Nothing in the two weeks before');
  assert.equal(resultWords(got[1].entry, { name: 'Shop' }).title, '$4 from App Store sales');
  // Spending isn't a good day.
  assert.deepEqual(moneyPosts(adFlows(shop, { currency: 'USD', days: [...days({ 0: 90 })].map(([date, spent]) => ({ date, spent, earned: null })) }, last), { from: '2026-12-01', to: today }), []);
});

test('a number of your own counts as money when it’s in a currency and adds up', () => {
  const n = { id: 'j', siteId: 's1', label: 'Payments', counts: true, currency: 'INR', points: { [last]: 500 }, whole: last, source: 'app', via: ['supabase'] };
  const flows = ownFlows([n, { ...n, id: 'k', counts: false }, { ...n, id: 'l', currency: undefined }, { ...n, id: 'm', siteId: 'gone' }], (id) => (id === 's1' ? shop : null));
  assert.deepEqual(flows.map((f) => f.id), ['job:j']);
  const card = moneyCard(moneyWeek({ flows }, { today }));
  assert.deepEqual([card.title, card.product, card.open, card.under[0].value], ['You made ₹500', 'Money', { number: { site: 's1', metric: 'job:j' } }, '₹500']);
  assert.equal(moneyCard(null), null);
});

test('a bill is told on its day, once for databases that share it', () => {
  const bill = { id: 'a', name: 'Supabase', sub: '', amount: 25, currency: 'USD', kind: 'invoice', day: '2026-12-03', via: ['supabase'] };
  assert.equal(oneBill([bill, { ...bill, id: 'b' }, { ...bill, id: 'c', kind: 'month' }]).length, 2);
  const [item] = buildFeed({ bills: [{ ...bill, product: shop }] });
  assert.deepEqual([item.date, item.entries[0].text, whatText(item.kind, item.entries)], ['2026-12-03', 'Supabase billed you $25', 'Bill']);
});

test('prices that are slow or fail don’t hold the feed', async () => {
  const databases = { costs: async () => [{ id: 'db', key: 'upstash', platform: 'Upstash', name: 'Cache', siteId: 's1', cost: { amount: 3, currency: 'USD', kind: 'month' } }] };
  let done;
  let asked = 0;
  const slow = createCosts({ databases, hosting: { costs: () => { asked += 1; return new Promise((ok) => { done = ok; }); } } });
  const site = [{ id: 's1' }];
  assert.deepEqual((await slow(site)).map((c) => c.name), ['Upstash']);
  done([{ key: 'fly', id: 'shop', name: 'Fly.io', project: 'shop', siteId: 's1', cost: { amount: 7, currency: 'USD', kind: 'estimate' } }]);
  await new Promise((ok) => { setTimeout(ok, 5); });
  assert.deepEqual([(await slow(site)).map((c) => c.name), asked], [['Fly.io', 'Upstash'], 1]);
  const broken = createCosts({ databases, hosting: { costs: async () => { throw new Error('no'); } } });
  assert.equal((await broken(site)).length, 1);
  assert.deepEqual(await broken([{ id: 'demo', demo: true }]), []);
});

test('the sample site has money of its own, which matches what its Traffic page says', async () => {
  const { createAdDays, createCampaigns } = await import('../server/campaigns.mjs');
  const { sampleMoney } = await import('../server/money-sample.mjs');
  const site = { id: 'demo', demo: true };
  const now = () => Date.parse(`${today}T12:00:00Z`);
  const total = (m) => Math.round([...m.values()].reduce((a, b) => a + b, 0) * 100) / 100;
  const { money } = await createCampaigns({ now }).get(site);
  for (const back of [0, 5, 40]) {
    const got = await createAdDays({ now })(site, addDays(last, -27 - back), addDays(last, -back));
    assert.deepEqual({ spent: total(got.spent), earned: total(got.earned) }, money);
  }
  assert.equal((await createAdDays({ now })(site, last, addDays(today, 3))).spent.size, 1, 'nothing for days that aren’t over');
  const card = { key: 'site:demo', label: 'Demo site', site: 'demo', demo: true };
  const sample = sampleMoney(card, { from: addDays(last, -60), last });
  assert.match(moneyWeek({ flows: sample.flows, costs: sample.costs }, { today }).title, /^You made \$\d+/);
  assert.equal(sample.costs[1].day, '2026-12-03');
  // Inside one product, its name isn't said again on every row.
  assert.deepEqual([true, false].map((own) => moneyWeek({ flows: sample.flows }, { today, own }).under[0].sub), ['', 'Demo site']);
  assert.equal(sampleMoney(card, { from: '2026-12-01', last: '2027-01-02' }).costs[1].day, '2026-12-03');
});
