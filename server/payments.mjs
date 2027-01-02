// Payments: what people paid you through Stripe, Dodo Payments, Polar or Paddle, less what you gave back.
// Each service's own way of saying it is in payment-providers.mjs.
//
// Kept in the store are only amounts: for each day (UTC, as the services date them), what each
// product brought in each currency. Names, emails and cards are in the services' answers and are dropped there.
//
// The newest week is read again each time, since a payment can take days to go through.
// A service's products each belong to one website at most, so no payment is counted twice:
//   siteMap  site id → ['all'] or product ids. 'all' is everything no other website has.
// With one website, everything is its. With several, a product named like one is its until you pick.
// Money no website has is still in the feed of everything (loose).

import { PROVIDERS, decimalsOf } from './payment-providers.mjs';
import { SourceError } from './github.mjs';
import { moneyText } from '../shared/sitelens/money.js';

const DAY = 86_400_000;
const KEEP_DAYS = 365;
const FIRST_DAYS = 90;
const AGAIN_DAYS = 7;
const EVERY = 3 * 3_600_000;
const MOST_PAGES = 300;
const LOOKUPS = 40; // payments asked about one by one, in one run
const ALL = 'all';
const LATELY = 28; // days in the total its page shows
const SITE = /^[\w-]{1,80}$/;

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const midnight = (ms) => Math.floor(ms / DAY) * DAY;
const fail = (message, kind = 'validation', hint = '') => new SourceError(message, { kind, hint });
const plain = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

// One service's API with one key. `may` is for what the key may not be allowed to read.
function client(provider, key, fetchImpl) {
  async function get(path, query = {}) {
    const url = new URL(`${provider.url}${path}`);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    let res;
    try {
      res = await fetchImpl(url, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...provider.headers }, signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      throw fail(`Couldn’t reach ${provider.name}: ${err.message}`, 'source');
    }
    const body = await res.json().catch(() => null);
    if (res.ok && body) return body;
    const code = String(body?.error?.code || body?.code || '');
    if (res.status === 401 || code === 'invalid_token') throw fail(`${provider.name} didn’t accept this key.${provider.hint ? ` ${provider.hint}` : ''}`, 'payments-auth');
    if (res.status === 403) throw fail(`This key isn’t allowed to read ${path.split('/')[1].replaceAll('_', ' ')} in ${provider.name}. Give it read access and try again.`, 'payments-scope');
    if (res.status === 429) throw fail(`${provider.name} is limiting requests right now. Kauzl tries again later.`, 'source');
    throw fail(`${provider.name} returned HTTP ${res.status}.`, 'source');
  }
  // ask(last answer, page) → [path, query]. Half a list would be a wrong total, so too long a one is an error.
  async function pages(ask, rowsOf, more) {
    const out = [];
    let last = null;
    for (let n = 0; n < MOST_PAGES; n += 1) {
      last = await get(...ask(last, n));
      out.push(...rowsOf(last));
      if (!more(last, n)) return out;
    }
    throw fail(`There are more payments in ${provider.name} than Kauzl can read at once.`, 'source');
  }
  const may = (fn, otherwise) => fn().catch((err) => { if (err.kind === 'payments-scope') return otherwise; throw err; });
  return { get, pages, may };
}

// Which website each product's money is for: product id ('' is a payment with none) → site id.
// With a single product there's nothing to tell apart: whoever has it has everything.
export function ownersOf(products, sites, siteMap = {}) {
  const real = sites.filter((s) => !s.demo);
  const mine = real.filter((s) => Object.hasOwn(siteMap, s.id));
  const named = real.filter((s) => !Object.hasOwn(siteMap, s.id))
    .flatMap((s) => [s.label, String(s.host || '').replace(/^www\./, '').replace(/\.[a-z.]+$/, '')].map(plain).filter((n) => n.length > 3).map((n) => [n, s.id]))
    .sort((a, b) => b[0].length - a[0].length); // the longest name fits best
  const picked = (id) => mine.find((s) => siteMap[s.id].includes(id))?.id || '';
  const byName = (p) => (p && named.find(([n]) => plain(p.name).includes(n))?.[1]) || '';
  const only = products.length === 1 ? products[0] : null;
  const rest = picked(ALL) || (real.length === 1 && !mine.length ? real[0].id : '') || (only && (picked(only.id) || byName(only))) || '';
  return { rest, of: (product) => (products.length < 2 ? rest : picked(product) || rest || byName(products.find((p) => p.id === product))) };
}

// Payments → { day: { product: { USD: 1200 } } }, in each currency's smallest unit.
export function addUp(rows) {
  const days = {};
  for (const r of rows) {
    if (!r.minor || !r.currency || !Number.isFinite(r.at)) continue;
    const of = ((days[isoDay(r.at)] ||= {})[r.product || ''] ||= {});
    of[r.currency] = (of[r.currency] || 0) + r.minor;
  }
  return days;
}

export function createPayments({ store, fetchImpl = fetch, now = Date.now, log = console }) {
  const running = new Map(); // service → promise
  const asked = new Map(); // "service payment" → its product, so nobody is asked twice
  const the = (key) => { if (!Object.hasOwn(PROVIDERS, key)) throw fail('There’s no payment service called that.'); return PROVIDERS[key]; };
  const tokenOf = (s, key) => s.sources?.[`${key}Key`] || '';
  const savedOf = (s, key) => s.payments?.[key] || {};
  const own = async () => (await store.sites()).filter((s) => !s.demo);

  // Puts a product on the payments whose list didn't say.
  async function withProducts(key, api, rows, since, products) {
    const p = PROVIDERS[key];
    const bare = () => rows.filter((r) => !r.product);
    if (products.length < 2 || !bare().length) return;
    const sold = await p.sold?.(api, since, products) || new Map();
    for (const r of bare()) r.product = sold.get(r.id) || asked.get(`${key} ${r.id}`) || '';
    const left = [...new Set(bare().map((r) => r.id))].filter((id) => !asked.has(`${key} ${id}`)).slice(0, LOOKUPS);
    for (const id of left) {
      // One that's gone, or that the key can't read, only stays without a product.
      const product = await p.productOf(api, id).catch((err) => { if (err.kind === 'payments-auth' || /limiting/.test(err.message)) throw err; return ''; });
      if (asked.size > 5000) asked.clear();
      asked.set(`${key} ${id}`, product);
      for (const r of rows) if (r.id === id && !r.product) r.product = product;
    }
  }

  async function read(key, token) {
    const api = client(PROVIDERS[key], token, fetchImpl);
    const saved = savedOf(await store.get(), key);
    const started = now();
    const products = await api.may(() => PROVIDERS[key].products(api), saved.products || []);
    const split = products.length > 1;
    // Read from further back the first time, and when there are products to tell apart that weren't before.
    const first = !saved.through || (split && !saved.split);
    const since = midnight(started) - (first ? FIRST_DAYS : Math.max(AGAIN_DAYS, Math.ceil((started - Date.parse(saved.through)) / DAY) + 1)) * DAY;
    const rows = await PROVIDERS[key].read(api, since);
    await withProducts(key, api, rows, since, products);
    const sites = await own();
    const from = isoDay(since);
    const oldest = isoDay(started - KEEP_DAYS * DAY);
    await store.update((s) => {
      // Disconnected, or given another key, while this was reading.
      if (tokenOf(s, key) !== token) return;
      const was = savedOf(s, key);
      // Days from when there was one product were all that one's.
      const one = split && !was.split && was.products?.length === 1 ? was.products[0].id : '';
      const kept = Object.fromEntries(Object.entries(was.days || {}).filter(([d]) => d < from && d >= oldest)
        .map(([d, by]) => [d, one && by[''] ? { [one]: by[''] } : by]));
      s.payments = { ...s.payments, [key]: {
        // Your only website keeps it when you add another.
        ...(sites.length === 1 && !was.siteMap ? { siteMap: { [sites[0].id]: [ALL] } } : {}),
        ...was, products, split, days: { ...kept, ...addUp(rows) },
        from: [[was.from || from, from].sort()[0], oldest].sort()[1],
        through: isoDay(started - DAY), // today isn't over
        syncedAt: now(), error: '', errorKind: '',
      } };
    });
  }

  // One run of a service at a time; a second ask joins it.
  function sync(key) {
    if (!running.has(key)) {
      running.set(key, (async () => {
        const token = tokenOf(await store.get(), key);
        if (!token) return;
        try {
          await read(key, token);
        } catch (err) {
          await store.update((s) => { if (tokenOf(s, key) === token) s.payments = { ...s.payments, [key]: { ...savedOf(s, key), error: err.message, errorKind: err.kind || 'source', triedAt: now() } }; });
          throw err;
        }
      })().finally(() => running.delete(key)));
    }
    return running.get(key);
  }
  const inBackground = (key) => { sync(key).catch((err) => log.warn?.(`  ${PROVIDERS[key].name} sync failed: ${err.message}`)); };

  // Catches up if it's been a while: a browser's own folder has no timers.
  async function freshen() {
    const s = await store.get();
    for (const key of Object.keys(PROVIDERS)) {
      const saved = savedOf(s, key);
      if (!tokenOf(s, key) || ['payments-auth', 'payments-scope'].includes(saved.errorKind)) continue; // those need a new key, not another try
      if (now() - Math.max(saved.syncedAt || 0, saved.triedAt || 0) >= EVERY) inBackground(key);
    }
  }

  async function status(key) {
    the(key);
    const s = await store.get();
    const saved = savedOf(s, key);
    const on = Boolean(tokenOf(s, key));
    return { source: on ? 'settings' : '', login: '', error: on ? saved.error || '' : '', syncing: on && running.has(key), syncedAt: saved.syncedAt || 0, through: saved.through || '', from: saved.from || '' };
  }

  // Your websites and what each one sells there.
  async function page(key) {
    const now_ = await status(key);
    const saved = savedOf(await store.get(), key);
    const sites = await own();
    const products = saved.products || [];
    const { rest, of } = ownersOf(products, sites, saved.siteMap);
    const choices = [{ id: ALL, name: `Everything in ${PROVIDERS[key].name}` }, ...(products.length > 1 ? products : [])];
    const picked = Object.fromEntries(sites.map((s) => [s.id, {
      ids: rest === s.id ? [ALL] : products.length > 1 ? products.filter((p) => of(p.id) === s.id).map((p) => p.id) : [],
      hand: Object.hasOwn(saved.siteMap || {}, s.id),
    }]));
    return {
      ...now_, name: PROVIDERS[key].name, choices, picked, looking: now_.syncing && !now_.syncedAt, made: saved.through ? lately(key, saved) : null,
      sites: sites.map((s) => ({ id: s.id, label: s.label || s.host, host: s.host || '', ...picked[s.id] })),
    };
  }

  // The last 28 days in words, each currency by itself: ['$95', '€12']. None: [].
  function lately(key, { days = {}, through }) {
    const from = isoDay(Date.parse(through) - (LATELY - 1) * DAY);
    const sums = {};
    for (const [day, by] of Object.entries(days)) if (day >= from && day <= through) for (const amounts of Object.values(by)) for (const [c, v] of Object.entries(amounts)) sums[c] = (sums[c] || 0) + v;
    return Object.entries(sums).filter(([, v]) => v).map(([c, v]) => moneyText(v / 10 ** decimalsOf(key, c), c));
  }

  // Checked with the service before it's kept: it has to be able to read payments and refunds.
  async function connect(key, given) {
    const provider = the(key);
    const token = String(given ?? '').trim();
    if (!token) throw fail('Paste the key first.');
    if (!/^[!-~]{8,500}$/.test(token)) throw fail('That doesn’t look like a whole key. Copy it again.');
    const wrong = provider.wrong?.(token);
    if (wrong) throw fail(wrong);
    const api = client(provider, token, fetchImpl);
    await provider.check(api);
    // A new key for the same account, such as after the old one ran out, goes on where it stopped.
    const had = savedOf(await store.get(), key).products || [];
    const same = had.length > 0 && (await api.may(() => provider.products(api), [])).some((p) => had.some((x) => x.id === p.id));
    await running.get(key)?.catch(() => {});
    await store.update((s) => {
      if (tokenOf(s, key) === token) return;
      s.sources = { ...(s.sources || {}), [`${key}Key`]: token };
      // Another account's numbers don't carry over.
      s.payments = { ...s.payments, [key]: same ? { ...savedOf(s, key), error: '', errorKind: '' } : {} };
    });
    inBackground(key);
    return { ok: true };
  }

  async function disconnect(key) {
    the(key);
    await store.update((s) => {
      if (s.sources) delete s.sources[`${key}Key`];
      if (s.payments) delete s.payments[key];
    });
    return { ok: true };
  }

  // What one website sells. Whatever it takes, another website no longer has.
  async function setMatch(key, siteId, ids) {
    the(key);
    const sites = await own();
    if (!SITE.test(String(siteId)) || !sites.some((s) => s.id === siteId)) throw fail('That website was removed.');
    const { choices, picked } = await page(key);
    const wanted = [...new Set([ids ?? []].flat().map(String).filter(Boolean))];
    if (wanted.some((id) => !choices.some((c) => c.id === id))) throw fail(`Pick from what ${PROVIDERS[key].name} has.`);
    const mine = wanted.includes(ALL) ? [ALL] : wanted;
    await store.update((s) => {
      // The others keep what they show now, also what was only matched by name.
      const others = sites.filter((x) => x.id !== siteId && (picked[x.id].hand || picked[x.id].ids.length));
      const siteMap = Object.fromEntries(others.map((x) => [x.id, picked[x.id].ids.filter((id) => !mine.includes(id))]));
      s.payments = { ...s.payments, [key]: { ...savedOf(s, key), siteMap: { ...siteMap, [siteId]: mine } } };
    });
    return { ok: true };
  }

  // Everything that came in, per website and currency: [{ key, name, siteId, currency, points, through }]. '' is no website.
  async function incomes() {
    await freshen();
    const s = await store.get();
    const sites = await own();
    const out = [];
    for (const key of Object.keys(PROVIDERS)) {
      const saved = savedOf(s, key);
      if (!tokenOf(s, key) || !saved.through) continue;
      const { of } = ownersOf(saved.products || [], sites, saved.siteMap);
      const sums = new Map();
      for (const [day, byProduct] of Object.entries(saved.days || {})) {
        for (const [product, amounts] of Object.entries(byProduct)) {
          for (const [currency, minor] of Object.entries(amounts)) {
            const siteId = of(product);
            const id = `${siteId} ${currency}`;
            if (!sums.has(id)) sums.set(id, { key, name: PROVIDERS[key].name, siteId, currency, through: saved.through, minor: new Map() });
            const at = sums.get(id).minor;
            at.set(day, (at.get(day) || 0) + minor);
          }
        }
      }
      for (const { minor, ...income } of sums.values()) {
        const unit = 10 ** decimalsOf(key, income.currency);
        // A day without a payment is a zero, not a gap. Today is only there once it has one.
        const points = {};
        for (let t = Date.parse(saved.from); isoDay(t) <= saved.through; t += DAY) points[isoDay(t)] = 0;
        for (const [day, v] of minor) points[day] = v / unit;
        out.push({ ...income, points });
      }
    }
    return out;
  }

  // The same as the numbers you add yourself (timeline-jobs.mjs), so they're in the feed and in Trends.
  async function numbers(siteIds) {
    const all = (await incomes()).filter((x) => siteIds.includes(x.siteId));
    const labelOf = new Map((await own()).map((s) => [s.id, s.label || s.host]));
    return all.map((x) => {
      const label = all.some((y) => y.key === x.key && y.siteId === x.siteId && y.currency !== x.currency) ? `${x.name} (${x.currency})` : x.name;
      const id = `pay-${x.key}-${x.currency.toLowerCase()}-${x.siteId}`;
      return {
        id, siteId: x.siteId, label, points: x.points, counts: true, currency: x.currency, whole: x.through, source: 'web', via: [x.key],
        ...(all.some((y) => y.key === x.key && y.siteId !== x.siteId) ? { name: `${label}, ${labelOf.get(x.siteId)}` } : {}),
        link: `#/site/${encodeURIComponent(x.siteId)}/timeline?${new URLSearchParams({ by: 'job', f: id })}`,
      };
    });
  }

  return {
    keys: Object.keys(PROVIDERS), status, page, connect, disconnect, setMatch, sync, freshen, numbers,
    series: async (siteId) => (await numbers([siteId])).map(({ id, label, points, currency }) => ({ id, label, points, currency, summary: 'sum' })),
    // Money on no website yet, for the feed of everything.
    loose: async () => (await incomes()).filter((x) => !x.siteId).map((x) => ({
      id: `pay:${x.key}:${x.currency}`, dir: 'in', name: x.name, sub: 'Not on a website yet', product: null, currency: x.currency, source: 'web', via: [x.key],
      days: new Map(Object.entries(x.points)), through: x.through, link: `#/account?i=${x.key}`,
    })),
    // Each service with money on this website, for its Sources page.
    sources: async (siteId) => {
      const mine = new Set((await numbers([siteId])).map((n) => n.via[0]));
      return Promise.all([...mine].map(async (key) => ({ key, name: PROVIDERS[key].name, ...(await status(key)) })));
    },
    every: EVERY,
    start() {
      freshen().catch(() => {});
      const timer = setInterval(() => freshen().catch(() => {}), EVERY / 4);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}

export function paymentRoutes({ payments }) {
  const at = (end = '') => new RegExp(`^/api/payments/([a-z]+)${end}$`);
  const shown = async (key) => {
    const { picked, ...rest } = await payments.page(key);
    return rest;
  };
  return [
    ['GET', at(), async ({ match }) => shown(match[1])],
    ['POST', at('/key'), async ({ match, body }) => { await (String(body?.token ?? '').trim() ? payments.connect(match[1], body.token) : payments.disconnect(match[1])); return shown(match[1]); }],
    ['POST', at('/match'), async ({ match, body }) => { await payments.setMatch(match[1], body?.site, body?.ids); return shown(match[1]); }],
  ];
}
