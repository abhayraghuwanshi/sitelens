import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { decimalsOf } from '../server/payment-providers.mjs';
import { addUp, createPayments, ownersOf } from '../server/payments.mjs';
import { moneyPosts, moneyWeek, ownFlows } from '../server/feed-money.mjs';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const DAY = 86_400_000;
const sec = (day) => Date.parse(`${day}T10:00:00Z`) / 1000;
const dirs = [];
after(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

// A fake service: routes are "host/path" → (query) => body, or [status, body].
async function setup(routes, { sites = [{ id: 'shop', host: 'shop.example', label: 'Shop' }], now = NOW } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-pay-'));
  dirs.push(dir);
  const store = createStore(dir);
  for (const s of sites) await store.saveSite(s);
  const clock = { now };
  const calls = [];
  const fetchImpl = async (given, init) => {
    const url = new URL(String(given));
    calls.push({ path: url.pathname, query: url.searchParams, headers: init.headers });
    const route = routes[url.host + url.pathname];
    const got = route ? route(url.searchParams, init.headers) : [404, {}];
    const [status, body] = Array.isArray(got) ? got : [200, got];
    return { ok: status < 400, status, json: async () => body };
  };
  const payments = createPayments({ store, fetchImpl, now: () => clock.now, log: {} });
  return { store, payments, calls, clock, routes };
}

const S = 'api.stripe.com/v1';
const charge = (id, day, amount, more = {}) => ({ id: `ch_${id}`, payment_intent: `pi_${id}`, created: sec(day), status: 'succeeded', captured: true, amount, amount_captured: amount, currency: 'usd', billing_details: { email: 'buyer@example.com', name: 'A Buyer' }, ...more });
const stripeRoutes = (more = {}) => ({
  [`${S}/charges`]: () => ({ data: [charge('a', '2026-12-18', 2000), charge('b', '2026-12-18', 500), charge('c', '2026-12-19', 900, { status: 'failed' })], has_more: false }),
  [`${S}/refunds`]: () => ({ data: [{ id: 're_1', payment_intent: 'pi_b', created: sec('2026-12-19'), status: 'succeeded', amount: 500, currency: 'usd' }], has_more: false }),
  [`${S}/products`]: () => ({ data: [{ id: 'prod_1', name: 'Shop Pro' }], has_more: false }),
  [`${S}/invoices`]: () => ({ data: [], has_more: false }),
  [`${S}/checkout/sessions`]: () => ({ data: [], has_more: false }),
  ...more,
});
const KEY = 'rk_live_fake_for_tests';

test('Stripe: what people paid less refunds, per day; a failed charge isn’t money', async () => {
  const { store, payments } = await setup(stripeRoutes());
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  const [n, ...more] = await payments.numbers(['shop']);
  assert.equal(more.length, 0);
  assert.deepEqual([n.label, n.currency, n.counts, n.whole, n.via], ['Stripe', 'USD', true, '2026-12-19', ['stripe']]);
  assert.deepEqual([n.points['2026-12-17'], n.points['2026-12-18'], n.points['2026-12-19']], [0, 25, -5]);
  assert.equal(n.points['2026-12-20'], undefined, 'today isn’t over');
  // Who paid is never kept.
  assert.doesNotMatch(JSON.stringify(await store.get()), /buyer@example|A Buyer|pi_a|ch_a/);
});

test('the key is checked before it’s kept, and a wrong kind says which', async () => {
  const { store, payments } = await setup({ [`${S}/charges`]: () => [401, { error: {} }], [`${S}/refunds`]: () => [401, { error: {} }] });
  await assert.rejects(payments.connect('stripe', KEY), /didn’t accept this key/);
  await assert.rejects(payments.connect('stripe', 'rk_test_something'), /test key/);
  await assert.rejects(payments.connect('stripe', 'pk_live_something'), /publishable/);
  await assert.rejects(payments.connect('paddle', 'pdl_sdbx_apikey_x'), /sandbox/);
  await assert.rejects(payments.connect('constructor', KEY), /no payment service/);
  await assert.rejects(payments.connect('stripe', '  '), /Paste the key/);
  assert.equal((await payments.status('stripe')).source, '');
  assert.equal((await store.get()).sources?.stripeKey, undefined);
});

test('a key without access says what to allow', async () => {
  const { payments } = await setup(stripeRoutes({ [`${S}/refunds`]: () => [403, { error: {} }] }));
  await assert.rejects(payments.connect('stripe', KEY), /allowed to read refunds in Stripe/);
});

test('every page is read', async () => {
  const { payments, calls } = await setup(stripeRoutes({
    [`${S}/charges`]: (q) => (q.get('starting_after') === 'ch_a' ? { data: [charge('b', '2026-12-17', 300)], has_more: false } : { data: [charge('a', '2026-12-17', 200)], has_more: true }),
    [`${S}/refunds`]: () => ({ data: [], has_more: false }),
  }));
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  assert.equal((await payments.numbers(['shop']))[0].points['2026-12-17'], 5);
  assert.equal(calls[0].headers.Authorization, `Bearer ${KEY}`);
});

const TWO = [{ id: 'shop', host: 'shop.example', label: 'Shop' }, { id: 'notes', host: 'notesapp.example', label: 'Notes App' }];
const twoProducts = () => stripeRoutes({
  [`${S}/products`]: () => ({ data: [{ id: 'prod_1', name: 'Shop Pro' }, { id: 'prod_2', name: 'Notes App yearly' }, { id: 'prod_3', name: 'Consulting' }], has_more: false }),
  [`${S}/charges`]: () => ({ data: [charge('a', '2026-12-18', 2000), charge('b', '2026-12-18', 500), charge('d', '2026-12-18', 7000)], has_more: false }),
  [`${S}/refunds`]: () => ({ data: [], has_more: false }),
  [`${S}/invoices`]: () => ({ data: [{ payments: { data: [{ payment: { payment_intent: 'pi_a' } }] }, lines: { data: [{ amount: 2000, pricing: { price_details: { product: 'prod_1' } } }] } }], has_more: false }),
  [`${S}/checkout/sessions`]: (q) => (q.get('payment_intent') ? { data: [{ line_items: { data: [{ amount_total: 7000, price: { product: 'prod_3' } }] } }] } : { data: [{ payment_intent: 'pi_b', line_items: { data: [{ amount_total: 500, price: { product: 'prod_2' } }] } }], has_more: false }),
  [`${S}/invoice_payments`]: () => ({ data: [] }),
});

test('several products: matched by name, the rest is on no website, and a pick moves it', async () => {
  const { payments } = await setup(twoProducts(), { sites: TWO });
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  const at = async () => Object.fromEntries((await payments.numbers(['shop', 'notes'])).map((n) => [n.siteId, n.points['2026-12-18']]));
  // "Shop" has 4 letters, "Notes App" more.
  assert.deepEqual(await at(), { shop: 20, notes: 5 });
  const [left] = await payments.loose();
  assert.deepEqual([left.product, left.days.get('2026-12-18')], [null, 70]);

  await payments.setMatch('stripe', 'notes', ['prod_3']);
  assert.deepEqual(await at(), { shop: 20, notes: 70 });
  await payments.setMatch('stripe', 'shop', ['all']);
  assert.deepEqual(await at(), { shop: 25, notes: 70 }, 'everything no other website has');
  assert.deepEqual(await payments.loose(), []);
  await payments.setMatch('stripe', 'notes', ['all']);
  assert.deepEqual(await at(), { notes: 95 }, 'only one website has everything');
  await payments.setMatch('stripe', 'notes', []);
  assert.deepEqual(await at(), {});
  await assert.rejects(payments.setMatch('stripe', 'notes', ['prod_9']), /Pick from/);
  await assert.rejects(payments.setMatch('stripe', 'gone', ['all']), /removed/);
});

test('ownersOf: one website has everything; one product goes whole to the website it’s named after', () => {
  const pro = { id: 'p', name: 'Notes App Pro' };
  assert.equal(ownersOf([pro, { id: 'q', name: 'Else' }], [TWO[0]]).of('q'), 'shop');
  assert.equal(ownersOf([pro], TWO).of(''), 'notes');
  assert.equal(ownersOf([pro], TWO, { shop: ['p'] }).of('p'), 'shop');
  assert.equal(ownersOf([], TWO).of(''), '');
  assert.equal(ownersOf([pro], [{ ...TWO[0], demo: true }]).rest, '');
});

test('a second product keeps the older days with the first', async () => {
  const { store, payments, routes, clock } = await setup(stripeRoutes());
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  await store.update((s) => { s.payments.stripe.days['2026-06-01'] = { '': { USD: 1000 } }; s.payments.stripe.from = '2026-06-01'; });
  Object.assign(routes, twoProducts());
  clock.now += DAY;
  await payments.sync('stripe');
  const saved = (await store.get()).payments.stripe;
  assert.deepEqual(saved.days['2026-06-01'], { prod_1: { USD: 1000 } });
  assert.equal(saved.from, '2026-06-01');
  assert.deepEqual(saved.siteMap, { shop: ['all'] }, 'your only website keeps it when you add another');
});

test('the newest week is read again and replaced, older days stay', async () => {
  const { store, payments, routes, clock, calls } = await setup(stripeRoutes());
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  await store.update((s) => { s.payments.stripe.days['2026-11-01'] = { '': { USD: 700 } }; });
  routes[`${S}/charges`] = () => ({ data: [charge('a', '2026-12-18', 3000)], has_more: false });
  clock.now += DAY;
  calls.length = 0;
  await payments.sync('stripe');
  const { days } = (await store.get()).payments.stripe;
  assert.deepEqual(days['2026-12-18'], { '': { USD: 3000 } });
  assert.deepEqual(days['2026-11-01'], { '': { USD: 700 } });
  assert.equal(calls.find((c) => c.path === '/v1/charges').query.get('created[gte]'), String(Date.parse('2026-12-14T00:00:00Z') / 1000));
});

test('a failed sync keeps the numbers and says so; disconnecting forgets them', async () => {
  const { store, payments, routes } = await setup(stripeRoutes());
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  routes[`${S}/charges`] = () => [401, {}];
  await assert.rejects(payments.sync('stripe'), /didn’t accept/);
  assert.match((await payments.status('stripe')).error, /didn’t accept/);
  assert.equal((await payments.numbers(['shop']))[0].points['2026-12-18'], 25);
  await payments.disconnect('stripe');
  const s = await store.get();
  assert.deepEqual([s.sources.stripeKey, s.payments.stripe], [undefined, undefined]);
  assert.deepEqual(await payments.numbers(['shop']), []);
});

test('a new key for the same account keeps the older days, another account’s starts over', async () => {
  const { store, payments, routes } = await setup(stripeRoutes());
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  await store.update((s) => { s.payments.stripe.days['2026-06-01'] = { '': { USD: 1000 } }; });
  await payments.connect('stripe', `${KEY}_2`);
  await payments.sync('stripe');
  assert.ok((await store.get()).payments.stripe.days['2026-06-01']);
  routes[`${S}/products`] = () => ({ data: [{ id: 'prod_other', name: 'Else' }], has_more: false });
  await payments.connect('stripe', `${KEY}_3`);
  await payments.sync('stripe');
  assert.equal((await store.get()).payments.stripe.days['2026-06-01'], undefined);
});

test('its page says what came in lately, and what each website sells', async () => {
  const { payments } = await setup(twoProducts(), { sites: TWO });
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  const page = await payments.page('stripe');
  assert.deepEqual(page.made, ['$95']);
  assert.deepEqual(page.choices.map((c) => c.id), ['all', 'prod_1', 'prod_2', 'prod_3']);
  assert.deepEqual(page.sites.map((s) => [s.label, s.ids]), [['Shop', ['prod_1']], ['Notes App', ['prod_2']]]);
});

test('disconnected while it was reading: nothing comes back', async () => {
  const { store, payments, routes } = await setup(stripeRoutes());
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  const charges = routes[`${S}/charges`];
  let off;
  routes[`${S}/charges`] = () => { off ||= payments.disconnect('stripe'); return charges(); };
  const run = payments.sync('stripe');
  await run;
  await off;
  assert.equal((await store.get()).payments.stripe, undefined);
});

const D = 'live.dodopayments.com';
test('Dodo Payments: products come from asking one by one; a full refund without an amount is the payment’s', async () => {
  const pay = (id, day, total_amount, currency = 'USD') => ({ payment_id: id, created_at: `${day}T08:00:00Z`, total_amount, currency, status: 'succeeded', customer: { email: 'buyer@example.com' } });
  const all = { p1: [pay('pay_1', '2026-12-18', 1500)], p2: [pay('pay_2', '2026-12-18', 90000, 'JPY'), pay('pay_3', '2026-12-19', 400)] };
  const { store, payments } = await setup({
    [`${D}/payments`]: (q) => ({ items: q.get('page_number') > 0 ? [] : q.get('product_id') ? all[q.get('product_id')] : Object.values(all).flat() }),
    [`${D}/refunds`]: () => ({ items: [{ refund_id: 'r', payment_id: 'pay_3', created_at: '2026-12-19T09:00:00Z', amount: null, currency: null, status: 'succeeded' }] }),
    [`${D}/products`]: () => ({ items: [{ product_id: 'p1', name: 'Shop' }, { product_id: 'p2', name: 'Notes App' }] }),
  }, { sites: TWO });
  await payments.connect('dodo', 'dodo-fake-key');
  await payments.sync('dodo');
  const got = await payments.numbers(['shop', 'notes']);
  assert.deepEqual(got.map((n) => [n.siteId, n.label, n.points['2026-12-18'], n.points['2026-12-19']]), [['shop', 'Dodo Payments', 15, 0], ['notes', 'Dodo Payments (JPY)', 90000, 0], ['notes', 'Dodo Payments (USD)', 0, 0]]);
  assert.doesNotMatch(JSON.stringify(await store.get()), /buyer@example/);
});

const P = 'api.polar.sh/v1';
test('Polar: the order says its product; refunds stop where they’re too old', async () => {
  const pages = [];
  const { payments } = await setup({
    [`${P}/orders/`]: () => ({ items: [{ id: 'o1', created_at: '2026-12-18T08:00:00Z', status: 'partially_refunded', total_amount: 1200, currency: 'usd', product_id: 'a' }, { id: 'o2', created_at: '2026-12-18T08:00:00Z', status: 'pending', total_amount: 5000, currency: 'usd', product_id: 'a' }], pagination: { max_page: 1 } }),
    [`${P}/refunds/`]: (q) => { pages.push(q.get('page')); return { items: [{ id: 'r1', order_id: 'o1', created_at: '2026-12-19T08:00:00Z', status: 'succeeded', amount: 200, tax_amount: 40, currency: 'usd' }, { id: 'r2', order_id: 'o0', created_at: '2025-01-01T08:00:00Z', status: 'succeeded', amount: 900, currency: 'usd' }], pagination: { max_page: 9 } }; },
    [`${P}/products/`]: () => ({ items: [{ id: 'a', name: 'Plan' }], pagination: { max_page: 1 } }),
  });
  await payments.connect('polar', 'polar_oat_fake');
  pages.length = 0;
  await payments.sync('polar');
  const [n] = await payments.numbers(['shop']);
  assert.deepEqual([n.points['2026-12-18'], n.points['2026-12-19']], [12, -2.4]);
  assert.ok(pages.every((p) => p === '1'));
});

const L = 'api.paddle.com';
test('Paddle: amounts are text, pages follow its link, a chargeback is money given back', async () => {
  const sale = (id, total) => ({ id, billed_at: '2026-12-18T08:00:00Z', currency_code: 'EUR', details: { totals: { grand_total: total }, line_items: [{ product: { id: 'pro' }, totals: { total } }] } });
  const none = { pagination: { has_more: false } };
  const { payments } = await setup({
    [`${L}/transactions`]: (q) => (q.get('after') === 't1' ? { data: [sale('t2', '250')], meta: none } : { data: [sale('t1', '1000')], meta: { pagination: { has_more: true, next: 'https://api.paddle.com/transactions?after=t1' } } }),
    [`${L}/adjustments`]: () => ({ data: [{ transaction_id: 't1', action: 'chargeback', status: 'approved', created_at: '2026-12-19T08:00:00Z', currency_code: 'EUR', totals: { total: '1000' } }, { transaction_id: 't2', action: 'refund', status: 'rejected', created_at: '2026-12-19T08:00:00Z', currency_code: 'EUR', totals: { total: '250' } }], meta: none }),
    [`${L}/products`]: () => ({ data: [{ id: 'pro', name: 'Pro' }], meta: none }),
  });
  await payments.connect('paddle', 'pdl_live_apikey_fake');
  await payments.sync('paddle');
  const [n] = await payments.numbers(['shop']);
  assert.deepEqual([n.currency, n.points['2026-12-18'], n.points['2026-12-19']], ['EUR', 12.5, -10]);
});

test('Paddle says a bad key is “not allowed”; it’s still a bad key', async () => {
  const no = () => [403, { error: { code: 'invalid_token' } }];
  const { payments } = await setup({ [`${L}/transactions`]: no, [`${L}/adjustments`]: no });
  await assert.rejects(payments.connect('paddle', 'pdl_live_apikey_fake'), /didn’t accept/);
});

test('smallest units: none for yen, three for dinar, and Stripe’s own two', () => {
  assert.deepEqual([decimalsOf('dodo', 'USD'), decimalsOf('dodo', 'JPY'), decimalsOf('dodo', 'KWD'), decimalsOf('stripe', 'ISK'), decimalsOf('polar', 'ISK')], [2, 0, 3, 2, 0]);
  assert.deepEqual(addUp([{ at: NOW, minor: 5, currency: 'USD', product: '' }, { at: NaN, minor: 5, currency: 'USD' }, { at: NOW, minor: 0, currency: 'USD' }]), { '2026-12-20': { '': { USD: 5 } } });
});

test('in the feed’s money post, also what no website has', async () => {
  const { payments } = await setup(twoProducts(), { sites: TWO });
  await payments.connect('stripe', KEY);
  await payments.sync('stripe');
  const card = (id) => ({ key: `site:${id}`, site: id, label: id });
  const flows = [...await payments.loose(), ...ownFlows(await payments.numbers(['shop', 'notes']), card)];
  const post = moneyWeek({ flows }, { today: '2026-12-20', own: false });
  assert.equal(post.title, 'You made $95');
  assert.deepEqual(post.under.map((r) => [r.title, r.sub, r.value]), [['Stripe', 'Not on a website yet', '$70'], ['Stripe', 'shop', '$20'], ['Stripe', 'notes', '$5']]);
  assert.match(post.under[1].link, /^#\/site\/shop\/timeline\?by=job&f=pay-stripe-usd-shop$/);
  assert.equal(moneyWeek({ flows }, { today: '2026-12-20', own: true }).title, 'You made $95');
  assert.ok(moneyPosts(flows, { from: '2026-12-01', to: '2026-12-19' }).every((p) => p.product));
});
