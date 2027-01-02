// What each payment service says about money, as one shape. payments.mjs adds it up and keeps it.
//
//   read(api, since)      → [{ id, at, minor, currency, product }]: a payment, or a refund as a negative amount.
//                           `id` is the payment it's about; `product` is '' when the list doesn't say.
//   products(api)         → [{ id, name }]
//   sold(api, since, all) → Map(payment id → product id), for a service whose list leaves the product out
//   productOf(api, id)    → the product of one payment
//
// Amounts are what people paid, tax included, in the currency's smallest unit. Fees aren't taken off.
// Who paid is in the answers too. It's never passed on from here.

const iso = (ms) => new Date(ms).toISOString();
const list = (v) => (Array.isArray(v) ? v : []);
const up = (c) => String(c || '').toUpperCase();
// A payment for several things counts for the one that cost the most.
const biggest = (lines, idOf, amountOf) => [...list(lines)].sort((a, b) => (Number(amountOf(b)) || 0) - (Number(amountOf(a)) || 0)).map(idOf).find(Boolean) || '';

// How many decimals a currency has (ISO 4217); two unless it's here.
const NONE = ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
const THREE = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];
export const decimalsOf = (key, currency) => PROVIDERS[key]?.decimals?.[currency] ?? (NONE.includes(currency) ? 0 : THREE.includes(currency) ? 3 : 2);

/* --- Stripe ---
   GET /v1/charges and /v1/refunds are the money. What was bought is on the invoice (subscriptions)
   or the checkout session (one-time), found by the payment's own ID. */

const stripeProduct = (l) => l.pricing?.price_details?.product || l.price?.product || '';
const invoiceProduct = (inv) => biggest(inv?.lines?.data, stripeProduct, (l) => l.amount);
const sessionProduct = (s) => biggest(s?.line_items?.data, (l) => l.price?.product, (l) => l.amount_total);
const stripePages = (api, path, query) => api.pages((last) => [path, { limit: 100, ...query, ...(last ? { starting_after: last.data.at(-1).id } : {}) }], (got) => list(got.data), (got) => got.has_more && got.data?.length);

const stripe = {
  name: 'Stripe', url: 'https://api.stripe.com/v1',
  headers: { 'Stripe-Version': '2025-03-31.basil' },
  // Stripe writes these two with two decimals that are always 00, and this one without any.
  decimals: { ISK: 2, UGX: 2, MGA: 0 },
  wrong: (key) => (/^(sk|rk)_test_/.test(key) ? 'That’s a test key. Make one with test mode switched off, so Kauzl reads real payments.'
    : /^pk_/.test(key) ? 'That’s a publishable key. Kauzl needs a restricted key, which starts with rk_live_.' : ''),
  check: (api) => Promise.all([api.get('/charges', { limit: 1 }), api.get('/refunds', { limit: 1 })]),
  async read(api, since) {
    const created = { 'created[gte]': Math.floor(since / 1000) };
    const [charges, refunds] = [await stripePages(api, '/charges', created), await stripePages(api, '/refunds', created)];
    return [
      ...charges.filter((c) => c.status === 'succeeded' && c.captured).map((c) => ({ id: c.payment_intent || c.id, at: c.created * 1000, minor: c.amount_captured ?? c.amount, currency: up(c.currency), product: '' })),
      ...refunds.filter((r) => r.status === 'succeeded' || r.status === 'pending').map((r) => ({ id: r.payment_intent || r.charge || r.id, at: r.created * 1000, minor: -r.amount, currency: up(r.currency), product: '' })),
    ];
  },
  products: async (api) => (await stripePages(api, '/products', {})).map((p) => ({ id: p.id, name: p.name || p.id })),
  async sold(api, since) {
    const out = new Map();
    const created = { 'created[gte]': Math.floor(since / 1000) };
    for (const inv of await api.may(() => stripePages(api, '/invoices', { ...created, status: 'paid', 'expand[]': 'data.payments' }), [])) {
      const product = invoiceProduct(inv);
      if (product) for (const p of list(inv.payments?.data)) if (p.payment?.payment_intent) out.set(p.payment.payment_intent, product);
    }
    for (const s of await api.may(() => stripePages(api, '/checkout/sessions', { ...created, status: 'complete', 'expand[]': 'data.line_items' }), [])) {
      const product = sessionProduct(s);
      if (product && s.payment_intent) out.set(s.payment_intent, product);
    }
    return out;
  },
  async productOf(api, id) {
    if (!id.startsWith('pi_')) return '';
    const paid = (await api.get('/invoice_payments', { 'payment[type]': 'payment_intent', 'payment[payment_intent]': id, limit: 1 })).data?.[0];
    if (paid?.invoice) return invoiceProduct(await api.get(`/invoices/${encodeURIComponent(paid.invoice)}`));
    return sessionProduct((await api.get('/checkout/sessions', { payment_intent: id, limit: 1, 'expand[]': 'data.line_items' })).data?.[0]);
  },
};

/* --- Dodo Payments ---
   Its list of payments leaves out the product, but can be asked for one product at a time. */

const dodoPages = (api, path, query = {}) => api.pages((last, n) => [path, { page_size: 100, page_number: n, ...query }], (got) => list(got.items), (got) => got.items?.length === 100);
const MANY = 40; // products asked for one by one

const dodo = {
  name: 'Dodo Payments', url: 'https://live.dodopayments.com',
  hint: 'Make it with Live Mode switched on.',
  check: (api) => Promise.all([api.get('/payments', { page_size: 1 }), api.get('/refunds', { page_size: 1 })]),
  async read(api, since) {
    const query = { created_at_gte: iso(since), status: 'succeeded' };
    const [payments, refunds] = [await dodoPages(api, '/payments', query), await dodoPages(api, '/refunds', query)];
    const paid = new Map(payments.map((p) => [p.payment_id, p]));
    return [
      ...payments.map((p) => ({ id: p.payment_id, at: Date.parse(p.created_at), minor: p.total_amount, currency: up(p.currency), product: '' })),
      // A refund may leave its amount out: then a full one is the payment's.
      ...refunds.map((r) => { const of = paid.get(r.payment_id); return { id: r.payment_id, at: Date.parse(r.created_at), minor: -(r.amount ?? (r.is_partial ? 0 : of?.total_amount) ?? 0), currency: up(r.currency || of?.currency), product: '' }; }),
    ];
  },
  products: async (api) => (await dodoPages(api, '/products')).map((p) => ({ id: p.product_id, name: p.name || p.product_id })),
  async sold(api, since, products) {
    const out = new Map();
    for (const { id } of products.slice(0, MANY)) {
      for (const p of await dodoPages(api, '/payments', { created_at_gte: iso(since), status: 'succeeded', product_id: id })) if (!out.has(p.payment_id)) out.set(p.payment_id, id);
    }
    return out;
  },
  async productOf(api, id) {
    const p = await api.get(`/payments/${encodeURIComponent(id)}`);
    return list(p.product_cart)[0]?.product_id || (p.subscription_id && (await api.get(`/subscriptions/${encodeURIComponent(p.subscription_id)}`)).product_id) || '';
  },
};

/* --- Polar --- Refunds can't be asked for by day: they come newest first, until they're too old. */

const polarPages = (api, path, query = {}, more = () => true) => api.pages((last, n) => [path, { limit: 100, page: n + 1, ...query }], (got) => list(got.items), (got, n) => n + 1 < (got.pagination?.max_page || 0) && more(got.items));
const PAID = ['paid', 'refunded', 'partially_refunded'];

const polar = {
  name: 'Polar', url: 'https://api.polar.sh/v1',
  headers: { 'Polar-Version': '2026-10' },
  check: (api) => Promise.all([api.get('/orders/', { limit: 1 }), api.get('/refunds/', { limit: 1 })]),
  async read(api, since) {
    const orders = await polarPages(api, '/orders/', { created_after: iso(since) });
    const refunds = await polarPages(api, '/refunds/', { sorting: '-created_at' }, (items) => Date.parse(items.at(-1)?.created_at) >= since);
    const product = new Map(orders.map((o) => [o.id, o.product_id || '']));
    return [
      ...orders.filter((o) => PAID.includes(o.status)).map((o) => ({ id: o.id, at: Date.parse(o.created_at), minor: o.total_amount, currency: up(o.currency), product: o.product_id || '' })),
      ...refunds.filter((r) => r.status === 'succeeded' && Date.parse(r.created_at) >= since).map((r) => ({ id: r.order_id || r.id, at: Date.parse(r.created_at), minor: -(r.amount + (r.tax_amount || 0)), currency: up(r.currency), product: product.get(r.order_id) || '' })),
    ];
  },
  products: async (api) => (await polarPages(api, '/products/')).map((p) => ({ id: p.id, name: p.name || p.id })),
  productOf: async (api, id) => (await api.get(`/orders/${encodeURIComponent(id)}`)).product_id || '',
};

/* --- Paddle --- Amounts are text. Refunds and chargebacks are "adjustments", which can't be asked for by day either. */

const paddlePages = (api, path, query, more = () => true) => api.pages((last) => [path, { ...query, ...(last ? { after: new URL(last.meta.pagination.next).searchParams.get('after') } : {}) }], (got) => list(got.data),
  (got) => got.meta?.pagination?.has_more && got.meta.pagination.next && more(got.data));
const paddleProduct = (t) => biggest(t.details?.line_items, (l) => l.product?.id, (l) => l.totals?.total) || list(t.items)[0]?.price?.product_id || '';
const BACK = { refund: -1, chargeback: -1, chargeback_reverse: 1 };

const paddle = {
  name: 'Paddle', url: 'https://api.paddle.com',
  wrong: (key) => (/^pdl_sdbx_/.test(key) ? 'That’s a sandbox key. Make one in your live Paddle account, so Kauzl reads real payments.' : ''),
  check: (api) => Promise.all([api.get('/transactions', { per_page: 1 }), api.get('/adjustments', { per_page: 1 })]),
  async read(api, since) {
    const sales = await paddlePages(api, '/transactions', { status: 'paid,completed', 'billed_at[GTE]': iso(since), per_page: 30 });
    const changes = await paddlePages(api, '/adjustments', { per_page: 50, order_by: 'id[DESC]' }, (rows) => Date.parse(rows.at(-1)?.created_at) >= since);
    const product = new Map(sales.map((t) => [t.id, paddleProduct(t)]));
    return [
      ...sales.map((t) => ({ id: t.id, at: Date.parse(t.billed_at || t.created_at), minor: Number(t.details?.totals?.grand_total) || 0, currency: up(t.currency_code), product: product.get(t.id) })),
      ...changes.filter((a) => BACK[a.action] && a.status === 'approved' && Date.parse(a.created_at) >= since)
        .map((a) => ({ id: a.transaction_id, at: Date.parse(a.created_at), minor: BACK[a.action] * Math.abs(Number(a.totals?.total) || 0), currency: up(a.currency_code), product: product.get(a.transaction_id) || '' })),
    ];
  },
  products: async (api) => (await paddlePages(api, '/products', { per_page: 200, status: 'active,archived' })).map((p) => ({ id: p.id, name: p.name || p.id })),
  productOf: async (api, id) => paddleProduct((await api.get(`/transactions/${encodeURIComponent(id)}`)).data || {}),
};

export const PROVIDERS = { stripe, dodo, polar, paddle };
