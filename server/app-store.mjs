// App Store downloads, from App Store Connect.
//
// The public listing (rating, version) needs no key and is read with the other
// stores in cws.mjs. Downloads are only in Apple's own reports: one gzipped,
// tab-separated file per day for the whole developer account
// (GET /v1/salesReports, SALES · SUMMARY · DAILY · 1_0). Kauzl reads each day
// once and keeps only the numbers of the apps it tracks, and the names of the
// others so they can be added (app-store-found.mjs).
//
// Sign-in: a team API key with the Sales and Reports role. It's three things
// (issuer ID, key ID, a .p8 private key) plus the vendor number the reports are
// filed under. The private key lives in `sources`, beside the other keys, and is
// never sent to the browser.
//
// A day Apple hasn't published yet is unknown (null), never zero.

import { createPrivateKey, sign } from 'node:crypto';
import { promisify } from 'node:util';
import { gunzip as gunzipCb } from 'node:zlib';
import { LOOK_DAYS, mergeFound, NEW_DAYS, notAdded, noteApps, withListings } from './app-store-found.mjs';
import { SourceError, historyRange } from './github.mjs';
import { isApp } from '../shared/stores.js';

const gunzip = promisify(gunzipCb);
const API = 'https://api.appstoreconnect.apple.com/v1/salesReports';
const DAY = 86_400_000;
const KEEP_DAYS = 365; // Apple keeps daily reports for a year
const AT_ONCE = 4;
const SAVE_EVERY = 40;
const EVERY = 3 * 3_600_000;
const MAX_REPORT = 60_000_000; // unpacked; a day is normally a few KB
const HELP = 'Create a team key with the Sales and Reports role in App Store Connect → Users and Access → Integrations.';

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const appId = (id) => String(id).replace(/^ios-/, '');
const fail = (message, kind = 'validation', hint = '') => new SourceError(message, { kind, ...(hint ? { hint } : {}) });

// ---------- the key ----------

// A .p8 pasted into a form can lose its line breaks; put them back.
export function cleanKey(text) {
  const body = /-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/.exec(String(text || ''))?.[1].replace(/\s+/g, '');
  if (!body || !/^[A-Za-z0-9+/]+=*$/.test(body)) throw fail('That isn’t the whole .p8 file. It starts with “-----BEGIN PRIVATE KEY-----”.');
  const pem = `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  let key;
  try {
    key = createPrivateKey(pem);
  } catch {
    throw fail('That .p8 file couldn’t be read. Download the key again, or create a new one.');
  }
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw fail('That isn’t an App Store Connect key.');
  return pem;
}

export function appStoreToken({ key, keyId, issuerId }, nowMs = Date.now()) {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const iat = Math.floor(nowMs / 1000);
  const unsigned = `${part({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${part({ iss: issuerId, iat, exp: iat + 600, aud: 'appstoreconnect-v1' })}`;
  return `${unsigned}.${sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

// What was pasted, down to the part that matters: people copy the words beside it too.
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i;
export function tidyIds({ issuerId, keyId, vendor }) {
  const text = (v) => String(v || '').trim();
  const numbers = text(vendor).match(/\d+/g) || [];
  return {
    issuerId: UUID.exec(text(issuerId))?.[0] || text(issuerId),
    keyId: text(keyId),
    vendor: numbers.length === 1 ? numbers[0] : text(vendor),
  };
}

// ---------- one day's report ----------

// Product types: 1… and F1… are first downloads, 3… downloads again, 7… and F7
// updates, IA… and FI… in-app purchases (IA3 is a restore, which isn't a sale).
export function typeOf(code) {
  const c = String(code || '').trim();
  if (/^F?1/.test(c)) return 'downloads';
  if (/^3/.test(c)) return 'again';
  if (/^F?7/.test(c)) return 'updates';
  if (/^(IA|FI)/.test(c) && !/^IA3/.test(c)) return 'purchases';
  return '';
}

export function parseReport(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = (lines.shift() || '').split('\t').map((h) => h.trim().toLowerCase());
  const at = (...names) => head.findIndex((h) => names.some((n) => h === n || h.startsWith(`${n} (`)));
  const col = {
    sku: at('sku'), title: at('title'), type: at('product type identifier'), units: at('units'), proceeds: at('developer proceeds'),
    currency: at('currency of proceeds'), country: at('country code'), app: at('apple identifier'), parent: at('parent identifier'),
  };
  if (col.units < 0 || col.type < 0 || col.app < 0) throw fail('Apple’s report has a layout Kauzl doesn’t know.', 'parse');
  return lines.map((line) => {
    const c = line.split('\t');
    const cell = (i) => (i < 0 ? '' : String(c[i] ?? '').trim());
    return {
      sku: cell(col.sku), title: cell(col.title), kind: typeOf(cell(col.type)), units: Number(cell(col.units)) || 0, proceeds: Number(cell(col.proceeds)) || 0,
      currency: cell(col.currency), country: cell(col.country), app: cell(col.app), parent: cell(col.parent),
    };
  });
}

// Rows → { <app id>: { d, r, u, b, c: { US: 3 }, p: { USD: 1.4 } } } for the apps asked for.
// An in-app purchase names its app by SKU, so `skus` (SKU → app id) says whose it is.
export function tally(rows, apps, skus = {}) {
  const out = {};
  for (const r of rows) {
    if (!r.kind) continue;
    const app = r.kind === 'purchases' ? skus[r.parent] : r.app;
    if (!app || !apps.has(app)) continue;
    const day = (out[app] ||= { d: 0, r: 0, u: 0, b: 0, c: {}, p: {} });
    // Negative units are refunds: money back, but the download still happened.
    const units = Math.max(0, r.units);
    if (r.kind === 'downloads') {
      day.d += units;
      if (units && r.country) day.c[r.country] = (day.c[r.country] || 0) + units;
    } else day[{ again: 'r', updates: 'u', purchases: 'b' }[r.kind]] += units;
    const money = r.units * r.proceeds;
    if (money && r.currency) day.p[r.currency] = Math.round(((day.p[r.currency] || 0) + money) * 100) / 100;
  }
  return out;
}

// ---------- App Store Connect ----------

export function createAppStore({ store, fetchImpl = fetch, now = Date.now, log = console }) {
  let running = null;

  async function config() {
    const s = await store.get();
    const a = s.appStore || {};
    return {
      creds: s.sources?.appStoreKey ? { key: s.sources.appStoreKey, keyId: a.keyId, issuerId: a.issuerId, vendor: a.vendor } : null,
      saved: a,
      apps: new Set((s.extensions || []).map((e) => e.id).filter(isApp).map(appId)),
    };
  }

  // One day's rows; [] when nothing sold; null when Apple hasn't got it (yet).
  async function report(creds, date) {
    const url = new URL(API);
    for (const [k, v] of Object.entries({ frequency: 'DAILY', reportType: 'SALES', reportSubType: 'SUMMARY', version: '1_0', vendorNumber: creds.vendor, reportDate: date })) url.searchParams.set(`filter[${k}]`, v);
    let res;
    try {
      res = await fetchImpl(url, { headers: { Authorization: `Bearer ${appStoreToken(creds, now())}`, Accept: 'application/a-gzip, application/json' }, signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      throw fail(`Couldn’t reach App Store Connect: ${err.message}`, 'source');
    }
    if (res.ok) {
      const body = Buffer.from(await res.arrayBuffer());
      return parseReport((body[0] === 0x1f && body[1] === 0x8b ? await gunzip(body, { maxOutputLength: MAX_REPORT }) : body).toString('utf8'));
    }
    const said = (await res.json().catch(() => ({}))).errors?.[0] || {};
    const detail = String(said.detail || said.title || '');
    if (res.status === 404) return /no sales/i.test(detail) ? [] : null;
    if (res.status === 401) throw fail('Apple didn’t accept this key. Check the issuer ID and key ID, and that the key hasn’t been revoked.', 'appstore-auth', HELP);
    if (res.status === 403) throw fail('This key can’t read sales reports.', 'appstore-auth', HELP);
    if (res.status === 400 && /vendor/i.test(detail)) throw fail('Apple doesn’t know that vendor number.', 'appstore-auth', 'It’s in App Store Connect → Payments and Financial Reports, at the top left.');
    if (res.status === 429) throw fail('Apple is limiting requests right now. Kauzl tries again later.', 'source');
    throw fail(`App Store Connect returned HTTP ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ''}.`, 'source');
  }

  const setError = (message, kind = '') => store.update((s) => { if (s.appStore) Object.assign(s.appStore, { error: message, errorKind: kind }); });

  const same = (s, creds) => s.sources?.appStoreKey === creds.key && s.appStore?.vendor === creds.vendor;
  const daysBack = (n) => Array.from({ length: n }, (_, i) => isoDay(now() - (i + 1) * DAY));
  const reports = async (creds, dates, each) => {
    for (let i = 0; i < dates.length; i += AT_ONCE) {
      each(await Promise.all(dates.slice(i, i + AT_ONCE).map(async (date) => ({ date, rows: await report(creds, date) }))));
    }
  };

  // Keeps the apps seen in the reports just read, and looks up the ones that could be added.
  async function keepFound(creds, seen) {
    const { saved, apps } = await config();
    const found = mergeFound(saved.found, seen);
    const all = await withListings(found, Object.keys(found).filter((id) => !apps.has(id) && (found[id].off === undefined || (found[id].off && seen[id]))), fetchImpl);
    await store.update((s) => { if (same(s, creds)) s.appStore.found = all; });
  }

  // Nothing to count yet, or connected before Kauzl kept names: only look which apps there are.
  async function look(creds, days) {
    const seen = {};
    await reports(creds, daysBack(days), (got) => { for (const g of got) noteApps(g.rows || [], seen); });
    await keepFound(creds, seen);
  }

  async function run() {
    const { creds } = await config();
    if (!creds) return;
    try {
      await read(creds);
    } catch (err) {
      await setError(err.message, err.kind || 'source');
      throw err;
    }
  }

  async function read(creds) {
    const { saved, apps } = await config();
    if (!apps.size) {
      await look(creds, saved.found ? NEW_DAYS : LOOK_DAYS);
      await store.update((s) => { if (same(s, creds)) Object.assign(s.appStore, { syncedAt: now(), error: '', errorKind: '' }); });
      return;
    }
    // An app added since the last run was left out of the days already read.
    const isNew = [...apps].some((a) => !(saved.covers || []).includes(a));
    const done = new Set(isNew ? [] : saved.read || []);
    const covers = [...apps];
    const missing = daysBack(KEEP_DAYS).filter((d) => !done.has(d));
    const seen = {};
    let skus = { ...(saved.skus || {}) };
    let first = isNew;
    for (let i = 0; i < missing.length; i += SAVE_EVERY) {
      const got = [];
      await reports(creds, missing.slice(i, i + SAVE_EVERY), (some) => got.push(...some));
      const known = got.filter((g) => g.rows);
      for (const g of known) {
        noteApps(g.rows, seen);
        for (const r of g.rows) if (r.sku && r.app && r.kind && r.kind !== 'purchases' && apps.has(r.app)) skus = { ...skus, [r.sku]: r.app };
      }
      let stop = false;
      await store.update((s) => {
        // Disconnected, or another account connected, while this was reading.
        if (!same(s, creds)) { stop = true; return; }
        const a = s.appStore;
        if (first) Object.assign(a, { read: [], days: {}, covers });
        first = false;
        a.skus = skus;
        a.days ||= {};
        for (const g of known) {
          const day = tally(g.rows, apps, skus);
          if (Object.keys(day).length) a.days[g.date] = day;
          else delete a.days[g.date];
        }
        const oldest = isoDay(now() - KEEP_DAYS * DAY);
        a.read = [...new Set([...(a.read || []), ...known.map((g) => g.date)])].filter((d) => d >= oldest).sort();
        for (const d of Object.keys(a.days)) if (d < oldest) delete a.days[d];
        Object.assign(a, { syncedAt: now(), error: '', errorKind: '' });
      });
      if (stop) return;
    }
    if (!saved.found && missing.length < LOOK_DAYS) await look(creds, LOOK_DAYS);
    else await keepFound(creds, seen);
  }

  // One run at a time; a second ask joins the first.
  function sync() {
    running ||= run().finally(() => { running = null; });
    return running;
  }
  const inBackground = () => { sync().catch((err) => log.warn?.(`  App Store sync failed: ${err.message}`)); };

  // An app was just added: read its past now, after whatever is being read.
  async function added() {
    await running?.catch(() => {});
    if ((await config()).creds) inBackground();
  }

  // Asked for on a page: catch up if it's been a while (a browser's own folder has no timers).
  async function freshen() {
    const { creds, saved, apps } = await config();
    if (!creds) return;
    const left = [...apps].some((a) => !(saved.covers || []).includes(a));
    if (saved.errorKind === 'appstore-auth' && !left) return; // it needs a new key, not another try
    if (now() - Math.max(left ? 0 : saved.syncedAt || 0, saved.triedAt || 0) <= (left ? 60_000 : EVERY)) return;
    await store.update((s) => { if (s.appStore) s.appStore.triedAt = now(); });
    inBackground();
  }

  // Downloads per day, null where Apple's report isn't in yet. Throws when there's no key to read with.
  async function installDays(id, dates) {
    const { creds, saved } = await config();
    if (!creds) throw fail('App Store downloads need an App Store Connect key.', 'needs-app-store', 'Add one under Connections → App Store Connect.');
    if (saved.errorKind === 'appstore-auth' && !saved.read?.length) throw fail(saved.error, 'appstore-auth', HELP);
    const read = new Set((saved.covers || []).includes(appId(id)) ? saved.read || [] : []);
    return dates.map((d) => (read.has(d) ? saved.days?.[d]?.[appId(id)]?.d || 0 : null));
  }

  return {
    sync,
    added,
    freshen,
    installDays,
    async status() {
      const { creds, saved, apps } = await config();
      return {
        source: creds ? 'settings' : '', keyId: saved.keyId || '', issuerId: saved.issuerId || '', vendor: saved.vendor || '',
        apps: apps.size, days: (saved.read || []).length, through: saved.read?.at(-1) || '', syncedAt: saved.syncedAt || 0,
        syncing: Boolean(running), error: creds ? saved.error || '' : '',
        found: creds ? notAdded(saved.found, apps) : [],
      };
    },
    // Checked against Apple before it's saved. A blank key keeps the saved one.
    async connect({ issuerId, keyId, vendor, key }) {
      const { creds: old, saved } = await config();
      const next = tidyIds({ issuerId, keyId, vendor });
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(next.issuerId)) throw fail('The issuer ID looks like 57246542-96fe-1a63-e053-0824d011072a.');
      if (!/^[A-Z0-9]{8,14}$/i.test(next.keyId)) throw fail('The key ID is about 10 letters and digits, like 2X9R4HXF34.');
      if (!/^\d{5,12}$/.test(next.vendor)) throw fail('The vendor number is digits only, like 85012345.');
      const pem = String(key || '').trim() ? cleanKey(key) : old?.key;
      if (!pem) throw fail('Add the .p8 private key too.');
      await report({ key: pem, ...next }, isoDay(now() - 3 * DAY));
      await store.update((s) => {
        s.sources = { ...(s.sources || {}), appStoreKey: pem };
        const kept = saved.vendor === next.vendor ? s.appStore : {}; // another account's numbers don't carry over
        s.appStore = { ...kept, ...next, error: '', errorKind: '' };
      });
      inBackground();
      return { ok: true };
    },
    async disconnect() {
      await store.update((s) => {
        if (s.sources) delete s.sources.appStoreKey;
        delete s.appStore;
      });
      return { ok: true };
    },
    // What one app brought you between two days, in each currency: [{ currency, days: Map(date → amount), through }].
    async sales(id, from, to) {
      const { creds, saved } = await config();
      const app = appId(id);
      if (!creds || !(saved.covers || []).includes(app)) return [];
      const read = (saved.read || []).filter((d) => d >= from && d <= to);
      const paid = (d) => saved.days?.[d]?.[app]?.p || {};
      return [...new Set(read.flatMap((d) => Object.keys(paid(d))))].map((currency) => ({ currency, days: new Map(read.map((d) => [d, paid(d)[currency] || 0])), through: read.at(-1) }));
    },
    // One app's downloads over a period, beside the period before.
    async view(id, range) {
      const { creds, saved } = await config();
      if (!creds) return { status: 'off' };
      const app = appId(id);
      const covered = (saved.covers || []).includes(app);
      const read = new Set(covered ? saved.read || [] : []);
      const on = (d) => (read.has(d) ? saved.days?.[d]?.[app] || { d: 0, r: 0, u: 0, b: 0, c: {}, p: {} } : null);
      const days = range.dates.map(on);
      // The same days of the period before, so a report that isn't in yet doesn't look like a fall.
      const before = range.dates.filter((_, i) => days[i]).map((d) => on(isoDay(Date.parse(`${d}T00:00:00Z`) - range.dates.length * DAY)));
      const known = days.filter(Boolean);
      const add = (list, field) => list.reduce((n, d) => n + d[field], 0);
      const merge = (field) => {
        const out = {};
        for (const d of known) for (const [k, v] of Object.entries(d[field] || {})) out[k] = (out[k] || 0) + v;
        return Object.entries(out).sort((a, b) => b[1] - a[1]);
      };
      const proceeds = merge('p').map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }));
      return {
        status: known.length ? 'ready' : saved.error ? 'error' : 'waiting',
        error: saved.error || '',
        syncing: Boolean(running),
        through: covered ? saved.read?.at(-1) || '' : '',
        days: days.map((d) => (d ? d.d : null)),
        updateDays: days.map((d) => (d ? d.u : null)),
        downloads: add(known, 'd'),
        // Only when all of them are in: half of them would look like a rise.
        previous: before.length && before.every(Boolean) ? add(before, 'd') : null,
        again: add(known, 'r'),
        updates: add(known, 'u'),
        purchases: add(known, 'b'),
        proceeds,
        // Per day in the currency most of it came in; the others can't be added to it.
        salesDays: days.map((d) => (d ? d.p?.[proceeds[0]?.currency] || 0 : null)),
        countries: merge('c').slice(0, 10).map(([country, downloads]) => ({ country, downloads })),
        // Never in Apple's reports: no downloads yet, or another account's app.
        seen: Object.values(saved.days || {}).some((d) => d[app]),
      };
    },
    start() {
      inBackground();
      const timer = setInterval(inBackground, EVERY);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}

export function appStoreRoutes({ appStore }) {
  return [
    ['GET', /^\/api\/app-store\/status$/, async () => appStore.status()],
    ['POST', /^\/api\/app-store\/connect$/, async ({ body }) => appStore.connect(body || {})],
    ['POST', /^\/api\/app-store\/disconnect$/, async () => appStore.disconnect()],
    ['GET', /^\/api\/app-store\/apps\/(ios-\d{5,12})$/, async ({ match, query }) => {
      const range = historyRange(query.get('range') || '28d');
      await appStore.freshen();
      return { range, ...(await appStore.view(match[1], range)) };
    }],
  ];
}
