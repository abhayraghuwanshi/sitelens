// Each saved database (data-sources.mjs) as a product with a page of its own: how full
// it is, what it's used for, and whether it still answers.
//
// Three places say it:
//  - the database itself, over the same read-only connection custom metrics use: size,
//    biggest tables, connections, and on Supabase its users and stored files.
//  - Supabase's Management API (signed in, or an optional token): paused or not, plan, data sent out,
//    active users, requests and invoices. Usage and invoices are marked experimental there.
//  - Upstash: INFO over the database's own REST address, plus its Developer API
//    (optional key) for the commands used this month and the plan's limits.
//
// Few of them keep a history, so one reading a day is saved here (databases[id].days).

import { databaseStory } from './database-story.mjs';
import { historyRange } from './github.mjs';
import { EngineError } from './engines.mjs';
import { KINDS, PLATFORMS, runOn } from './data-sources.mjs';
import { SUPABASE_API, supabaseAccessToken } from './connect.mjs';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const FRESH = 10 * 60_000;
const KEEP_DAYS = 400;
const TIMEOUT_MS = 20_000;
const MB = 1024 * 1024;
const GB = 1024 * MB;
const UPSTASH = 'https://api.upstash.com/v2';

// What the free plans allow. A paid plan charges for more in place of stopping, so it has none.
export const FREE = {
  supabase: { size: 500 * MB, files: GB, egress: 5 * GB, active: 50_000 },
  upstash: { size: 250 * MB, commands: 500_000, egress: 10 * GB },
};

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(v)));
const fail = (message, kind, hint = '') => new EngineError(message, { status: 502, kind, ...(hint ? { hint } : {}) });

const attempt = async (fn) => {
  try {
    return await fn();
  } catch (err) {
    return err;
  }
};

async function getJson(url, { headers, fetchImpl, name, ...init }) {
  let res;
  try {
    res = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw fail(`Couldn’t reach ${name}: ${err.message}`, 'metric-source');
  }
  return { status: res.status, ok: res.ok, data: await res.json().catch(() => null) };
}

/* ---------- The database itself ---------- */

// One statement each, so a check opens one connection (two on Supabase), not one per number.
const PG_SIZE = `SELECT pg_database_size(current_database())::float8 AS size,
  (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS connections,
  current_setting('max_connections')::int AS max_connections,
  (SELECT json_agg(t) FROM (
    SELECT CASE WHEN schemaname = 'public' THEN relname ELSE schemaname || '.' || relname END AS name,
      pg_total_relation_size(relid)::float8 AS bytes, n_live_tup::float8 AS rows
    FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 20) t) AS tables`;
const SUPABASE_USE = `SELECT (SELECT count(*)::int FROM auth.users) AS users,
  (SELECT count(*)::int FROM auth.users WHERE last_sign_in_at > now() - interval '30 days') AS active,
  (SELECT coalesce(sum((metadata->>'size')::float8), 0) FROM storage.objects) AS files,
  (SELECT json_agg(d) FROM (SELECT (created_at AT TIME ZONE 'UTC')::date::text AS day, count(*)::int AS value
    FROM auth.users WHERE created_at > now() - interval '${KEEP_DAYS} days' GROUP BY 1) d) AS signups`;
const MYSQL_TABLES = `SELECT table_name AS name, data_length + index_length AS bytes, table_rows AS row_count
  FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'`;

const list = (v) => (typeof v === 'string' ? JSON.parse(v) : v) || [];
const biggest = (rows) => rows.filter((t) => t.bytes > 0).sort((a, b) => b.bytes - a.bytes).slice(0, 20);

async function readSql(ds, opts) {
  const run = (sql) => runOn(ds, sql, [], opts);
  const out = { values: {}, limits: {}, days: {}, tables: [], notes: [] };
  if (ds.kind === 'postgres' || ds.kind === 'supabase') {
    const [r] = await run(PG_SIZE);
    out.values = clean({ size: num(r.size), connections: num(r.connections) });
    out.limits = clean({ connections: num(r.max_connections) });
    out.tables = biggest(list(r.tables).map((t) => ({ name: t.name, bytes: num(t.bytes) || 0, rows: num(t.rows) })));
    if (ds.platform === 'supabase') {
      const got = await attempt(() => run(SUPABASE_USE));
      if (got instanceof Error) out.notes.push('This database user can’t read sign-ins and files, so they aren’t shown.');
      else {
        const [u] = got;
        Object.assign(out.values, clean({ users: num(u.users), active: num(u.active), files: num(u.files) }));
        out.days.users = Object.fromEntries(list(u.signups).map((d) => [d.day, num(d.value) || 0]));
      }
    }
    return out;
  }
  if (ds.kind === 'mysql') {
    const rows = (await run(MYSQL_TABLES)).map((t) => ({ name: t.name, bytes: num(t.bytes) || 0, rows: num(t.row_count) }));
    out.values.size = rows.reduce((a, t) => a + t.bytes, 0);
    out.tables = biggest(rows);
    out.notes.push('MySQL works out sizes about once a day, so a big change shows up later.');
    const got = await attempt(() => run('SHOW GLOBAL STATUS LIKE \'Threads_connected\''));
    if (!(got instanceof Error)) Object.assign(out.values, clean({ connections: num(got[0]?.Value) }));
    return out;
  }
  // Turso, D1 and SQLite: the file's size, where they tell it.
  if (ds.kind === 'd1') {
    const url = `https://api.cloudflare.com/client/v4/accounts/${ds.config.accountId}/d1/database/${ds.config.databaseId}`;
    const secret = ds.secret || opts.env?.CLOUDFLARE_API_TOKEN || '';
    const got = secret ? await attempt(() => getJson(url, { headers: { Authorization: `Bearer ${secret}` }, fetchImpl: opts.fetchImpl, name: 'Cloudflare' })) : null;
    out.values = clean({ size: num(got?.data?.result?.file_size) });
  }
  const names = new Set((await run(KINDS[ds.kind].tables)).map((r) => r.table));
  out.values.tables = names.size;
  if (ds.kind !== 'd1') {
    const got = await attempt(async () => (await run('SELECT c.page_count * s.page_size AS size FROM pragma_page_count() c, pragma_page_size() s'))[0]?.size);
    if (num(got) !== null && !(got instanceof Error)) out.values.size = num(got);
  }
  if (out.values.size === undefined) out.notes.push(`${platformOf(ds).label} didn’t say how big this database is.`);
  return out;
}

/* ---------- Supabase's Management API ---------- */

// The project's id is in the connection string: the pooler's user, or the direct host.
export function supabaseRef(connection) {
  try {
    const url = new URL(connection);
    return /^[^.]+\.([a-z]{20})$/.exec(decodeURIComponent(url.username))?.[1] || /^db\.([a-z]{20})\.supabase\.co$/.exec(url.hostname)?.[1] || '';
  } catch {
    return '';
  }
}

const signedIn = (ds) => ds.kind === 'supabase';

async function supabaseGet(ds, path, { fetchImpl = fetch, supabaseToken } = {}) {
  const token = signedIn(ds) ? await supabaseToken(ds.config.org) : ds.account.secret;
  const { status, ok, data } = await getJson(`${SUPABASE_API}${path}`, { headers: { Authorization: `Bearer ${token}` }, fetchImpl, name: 'Supabase' });
  const message = data?.message || data?.errors?.[0]?.detail || data?.error?.message || `it returned ${status}`;
  if (status === 401 && signedIn(ds)) throw fail('Supabase needs connecting again.', 'metric-auth');
  if (status === 401) throw fail('Supabase rejected the access token.', 'metric-auth', 'Make a new one at supabase.com/dashboard/account/tokens.');
  if (status === 403) throw fail(signedIn(ds) ? 'Supabase doesn’t let Kauzl read this.' : 'The Supabase token isn’t allowed to read this.', 'metric-denied');
  if (!ok) throw fail(`Supabase: ${message}`, 'metric-source');
  return data;
}

async function supabaseProject(ds, opts) {
  const ref = signedIn(ds) ? ds.config.ref : supabaseRef(ds.secret);
  if (!ref) throw fail('Couldn’t tell which Supabase project this is.', 'metric-query', 'Use the Session pooler URI from Project → Connect.');
  return { ref, ...(await supabaseGet(ds, `/v1/projects/${ref}`, opts)) };
}

export const PAUSED = /^(INACTIVE|PAUSING)$/;
const ASLEEP = 'Supabase has paused this project. Restore it from its dashboard.';
export async function checkSupabase(ds, opts) {
  const project = await supabaseProject(ds, opts);
  if (signedIn(ds) && PAUSED.test(project.status)) throw fail(ASLEEP, 'metric-source');
}

const UNWELL = /^(ACTIVE_UNHEALTHY|INIT_FAILED|RESTORE_FAILED|PAUSE_FAILED|REMOVED|GOING_DOWN)$/;

async function supabaseAccount(ds, project, opts, now) {
  const out = { values: {}, limits: {}, days: {}, notes: [], plan: '', cost: null };
  const get = (path) => attempt(() => supabaseGet(ds, path, opts));
  const slug = encodeURIComponent(project.organization_slug || project.organization_id || '');
  const from = new Date(Date.parse(`${isoDay(now)}T00:00:00Z`) - 29 * DAY).toISOString();
  const window = new URLSearchParams({ start_at: from, end_at: new Date(now).toISOString(), project_refs: project.ref });
  const meter = (id) => get(`/v2/organizations/${slug}/usage/meters/${id}?${window}`);
  const [org, egress, active, counts, invoices] = await Promise.all([
    get(`/v1/organizations/${slug}`), meter('egress'), meter('monthly_active_users'),
    get(`/v1/projects/${project.ref}/analytics/endpoints/usage.api-counts?interval=7day`),
    get(`/v2/organizations/${slug}/billing/invoices?${new URLSearchParams({ 'page[limit]': '10' })}`),
  ]);
  const good = (v) => (v instanceof Error ? null : v);
  out.plan = good(org)?.plan ? org.plan[0].toUpperCase() + org.plan.slice(1) : '';
  const free = good(org)?.plan === 'free';
  if (free) Object.assign(out.limits, FREE.supabase);

  const used = good(egress)?.data?.attributes;
  if (used) {
    Object.assign(out.values, clean({ egress: num(used.summary?.quantity) }));
    if (used.granularity === 'day') out.days.egress = Object.fromEntries((used.buckets || []).map((b) => [String(b.start_at).slice(0, 10), num(b.quantity) || 0]));
  }
  Object.assign(out.values, clean({ active: num(good(active)?.data?.attributes?.summary?.quantity) }));
  const perDay = {};
  for (const r of good(counts)?.result || []) {
    // A time without a zone is UTC.
    const at = String(r.timestamp).replace(' ', 'T');
    const day = isoDay(Date.parse(/([zZ]|[+-]\d\d:?\d\d)$/.test(at) ? at : `${at}Z`) || now);
    perDay[day] = (perDay[day] || 0) + ['auth', 'realtime', 'rest', 'storage'].reduce((a, k) => a + (num(r[`total_${k}_requests`]) || 0), 0);
  }
  if (Object.keys(perDay).length) {
    out.days.requests = perDay;
    out.values.requests = Object.values(perDay).reduce((a, v) => a + v, 0);
  }

  const url = 'https://supabase.com/dashboard/org/_/billing';
  const bills = (good(invoices)?.data || []).map((x) => x.attributes).filter((x) => x && x.status !== 'void').sort((a, b) => String(b.invoice_date).localeCompare(String(a.invoice_date)));
  if (bills.length) {
    out.cost = { amount: num(bills[0].total), currency: 'USD', kind: 'invoice', day: String(bills[0].invoice_date).slice(0, 10), url,
      parts: bills.slice(0, 6).map((b) => ({ name: String(b.invoice_date).slice(0, 10), amount: num(b.total) || 0 })),
      note: 'The cost is your last Supabase invoice. It covers every project in the organization.' };
  } else out.cost = { amount: null, currency: 'USD', kind: 'none', parts: [], url, note: free ? '' : invoices instanceof Error ? '' : 'Supabase has no invoices yet.' };

  if (free) out.notes.push('Supabase’s free limits for data sent out and active users cover your whole organization. The numbers here are this project’s share.');
  out.denied = [[org, 'your plan'], [egress, 'data sent out'], [active, 'active users', 'active'], [counts, 'requests'], [invoices, 'invoices']].filter(([v]) => v instanceof Error).map(([, name, key]) => ({ name, key }));
  return out;
}

/* ---------- Upstash ---------- */

// Out of commands: Upstash refuses everything until the limit resets.
const SPENT = /max (daily )?requests? limit exceeded/i;

async function upstashCommand(ds, command, { fetchImpl = fetch } = {}) {
  const { status, ok, data } = await getJson(ds.config.url.replace(/\/$/, ''), {
    method: 'POST', body: JSON.stringify(command), headers: { Authorization: `Bearer ${ds.secret}`, 'Content-Type': 'application/json' }, fetchImpl, name: 'Upstash' });
  const message = data?.error || '';
  if (SPENT.test(message)) throw fail('Upstash has stopped answering: this month’s commands are used up.', 'database-spent');
  if (status === 401 || /WRONGPASS|unauthorized/i.test(message)) throw fail('Upstash rejected the token.', 'metric-auth', 'Copy the REST URL and token again from console.upstash.com.');
  if (!ok || message) throw fail(`Upstash: ${message || `returned ${status}`}`, status >= 500 ? 'metric-source' : 'metric-query');
  return data?.result;
}

// "used_memory:123" lines → { used_memory: '123' }.
export const parseInfo = (text) => Object.fromEntries(String(text || '').split(/\r?\n/).filter((l) => l && !l.startsWith('#') && l.includes(':')).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));

export async function readUpstash(ds, opts = {}, now = Date.now()) {
  const out = { state: 'ok', message: '', values: {}, limits: {}, days: {}, tables: [], notes: [], plan: '', cost: null };
  // INFO isn't charged as a command. A token that may not run it can still count the keys.
  const info = await attempt(() => upstashCommand(ds, ['INFO'], opts));
  if (info instanceof Error) {
    if (info.kind !== 'metric-query') throw info;
    out.values.keys = num(await upstashCommand(ds, ['DBSIZE'], opts));
  } else {
    const i = parseInfo(info);
    const keyed = Object.entries(i).filter(([k]) => /^db\d+$/.test(k));
    out.values = clean({ size: num(i.total_data_size) ?? num(i.used_memory), keys: keyed.length ? keyed.reduce((a, [, v]) => a + (num(/keys=(\d+)/.exec(v)?.[1]) || 0), 0) : null });
    const most = num(i.max_data_size) || num(i.maxmemory);
    if (most) out.limits.size = most;
  }
  if (ds.account) {
    const got = await attempt(() => upstashAccount(ds, opts, now));
    if (got instanceof Error) out.notes.push(got.message);
    else {
      Object.assign(out.values, got.values);
      Object.assign(out.limits, got.limits);
      Object.assign(out, { plan: got.plan, cost: got.cost, days: got.days });
      if (got.suspended) Object.assign(out, { state: 'paused', message: 'Upstash has suspended this database.' });
    }
  }
  if (out.values.size === undefined) out.notes.push('Upstash didn’t say how much is stored. The account key adds it.');
  return out;
}

async function upstashAccount(ds, { fetchImpl = fetch } = {}, now) {
  const headers = { Authorization: `Basic ${Buffer.from(`${ds.account.config.email}:${ds.account.secret}`).toString('base64')}` };
  const get = async (path) => {
    const { status, ok, data } = await getJson(`${UPSTASH}${path}`, { headers, fetchImpl, name: 'Upstash' });
    if (status === 401 || status === 403) throw fail('Upstash rejected the account email or API key.', 'metric-auth');
    if (!ok) throw fail(`Upstash’s account API returned ${status}.`, 'metric-source');
    return data;
  };
  const host = new URL(ds.config.url).hostname;
  const db = (await get('/redis/databases') || []).find((d) => String(d.endpoint || '').replace(/^\w+:\/\//, '').replace(/[:/].*$/, '') === host);
  if (!db) throw fail('That Upstash account doesn’t have this database.', 'metric-query');
  const s = await get(`/redis/stats/${encodeURIComponent(db.database_id)}`);
  const free = db.type === 'free' || db.database_type === 'free';
  return {
    plan: { free: 'Free', payg: 'Pay as you go', pro: 'Pro', paid: 'Paid' }[db.type] || '',
    suspended: db.state === 'suspended',
    values: clean({ size: num(s?.current_storage), commands: num(s?.total_monthly_requests), egress: num(s?.total_monthly_bandwidth) }),
    limits: { ...(free ? FREE.upstash : {}), ...clean({ size: num(db.db_disk_threshold) || null }) },
    days: { commands: clean({ [isoDay(now)]: num(s?.daily_net_commands) }) },
    cost: free ? null : { amount: num(s?.total_monthly_billing), currency: 'USD', kind: 'month', parts: [], url: 'https://console.upstash.com', note: 'The cost is what Upstash has counted for this database this month.' },
  };
}

/* ---------- One reading, whatever the database ---------- */

const platformOf = (ds) => PLATFORMS.find((p) => p.key === ds.platform) || { key: ds.kind, label: KINDS[ds.kind]?.label || ds.kind };
const STATE_OF = { 'metric-auth': 'locked', 'needs-metric-token': 'locked', 'needs-supabase': 'locked', 'database-spent': 'spent', 'metric-source': 'down' };

// Never throws: a database that doesn't answer is a reading too.
export async function readDatabase(ds, opts = {}, now = Date.now()) {
  const empty = { state: 'ok', message: '', values: {}, limits: {}, days: {}, tables: [], notes: [], plan: '', cost: null };
  let project = null;
  let account = null;
  const extra = [];
  if (ds.platform === 'supabase' && (ds.account || signedIn(ds))) {
    const got = await attempt(() => supabaseProject(ds, opts));
    // Signed in, the database is behind the same door.
    if (signedIn(ds) && STATE_OF[got.kind] === 'locked') return { ...empty, state: 'locked', message: got.message };
    if (got instanceof Error) extra.push(got.message);
    else {
      project = got;
      account = await attempt(() => supabaseAccount(ds, project, opts, now));
      if (account instanceof Error) account = null;
    }
  }
  // What it wouldn't say, less what the database itself did.
  const unsaid = (own) => {
    const names = (account?.denied || []).filter((d) => !(d.key in (own.values || {}))).map((d) => d.name);
    return names.length ? [`Supabase didn’t share ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} with ${signedIn(ds) ? 'Kauzl' : 'this token'}.`] : [];
  };
  const merge = (own) => ({
    ...empty, ...own,
    values: { ...own.values, ...account?.values }, limits: { ...own.limits, ...account?.limits }, days: { ...own.days, ...account?.days },
    notes: [...(own.notes || []), ...extra, ...(account?.notes || []), ...unsaid(own)], plan: own.plan || account?.plan || '', cost: own.cost || account?.cost || null,
  });
  if (project && PAUSED.test(project.status)) return merge({ state: 'paused', message: ASLEEP });
  const own = await attempt(() => (ds.kind === 'upstash' ? readUpstash(ds, opts, now) : readSql(ds, opts)));
  if (own instanceof Error) return merge({ state: STATE_OF[own.kind] || 'error', message: own.message });
  if (project && UNWELL.test(project.status)) return merge({ ...own, state: 'down', message: 'Supabase says this project is unhealthy.' });
  return merge(own);
}

/* ---------- The service ---------- */

// What each number is called, in the order a page shows them.
const NUMBERS = [
  ['size', 'Storage', { unit: 'bytes', caption: 'Storage each day' }],
  ['commands', 'Commands', { meta: 'this month', caption: 'Commands a day', sums: true }],
  ['users', 'Users', { caption: 'New users a day', sums: true }],
  ['active', 'Active users', { meta: 'last 30 days' }],
  ['requests', 'Requests', { meta: 'last 7 days', caption: 'Requests a day', sums: true }],
  ['egress', 'Data sent out', { unit: 'bytes', caption: 'Data sent out a day', sums: true }],
  ['files', 'Files', { unit: 'bytes', caption: 'Files each day' }],
  ['connections', 'Connections', { meta: 'now' }],
  ['keys', 'Keys', { caption: 'Keys each day' }],
  ['tables', 'Tables', {}],
];
// Saved once a day as they stand; the ones above that `sums` come with days of their own.
const DAILY = ['size', 'files', 'keys'];

export function createDatabases({ store, metrics, env = process.env, fetchImpl = fetch, hosted = env.STUDIO_HOSTED === '1', now = Date.now }) {
  const opts = { hosted, fetchImpl, env, supabaseToken: (org) => supabaseAccessToken({ org, store, env, fetchImpl, now }) };
  const held = new Map(); // id → { at, sig, reading }
  const asking = new Map(); // id → promise

  // Keeps what's worth keeping: the state it's in and since when, and today's numbers.
  async function record(ds, reading, at) {
    const today = isoDay(at);
    await store.update((s) => {
      if (!(s.dataSources || []).some((d) => d.id === ds.id)) return;
      const all = { ...(s.databases || {}) };
      const was = all[ds.id] || {};
      const same = was.state?.key === reading.state;
      const days = { ...(was.days || {}) };
      const put = (day, key, value) => { days[day] = { ...days[day], [key]: value }; };
      for (const key of DAILY) if (Number.isFinite(reading.values[key])) put(today, key, reading.values[key]);
      // Users are counted from the database every time, so their days aren't kept.
      for (const key of ['commands', 'requests', 'egress']) {
        for (const [day, value] of Object.entries(reading.days[key] || {})) put(day, key, Math.max(value, days[day]?.[key] || 0));
      }
      const first = isoDay(at - KEEP_DAYS * DAY);
      all[ds.id] = {
        days: Object.fromEntries(Object.entries(days).filter(([d]) => d >= first)),
        state: { key: reading.state, since: same ? was.state.since : at, times: same ? (was.state.times || 1) + 1 : 1 },
        okAt: reading.state === 'ok' ? at : was.okAt || 0,
      };
      s.databases = all;
    });
  }

  async function read(ds, maxAge = FRESH) {
    const sig = JSON.stringify(ds);
    const hit = held.get(ds.id);
    if (hit?.sig === sig && now() - hit.at < maxAge) return hit.reading;
    if (asking.get(ds.id)?.sig === sig) return asking.get(ds.id).promise;
    const promise = (async () => {
      const at = now();
      const reading = await readDatabase(ds, opts, at);
      held.set(ds.id, { at, sig, reading });
      await record(ds, reading, at);
      return reading;
    })().finally(() => asking.delete(ds.id));
    asking.set(ds.id, { sig, promise });
    return promise;
  }

  // The sites a database belongs to: the ones picked in its form, and those whose metrics read it.
  const sitesOf = (ds, used) => new Set([...(ds.siteIds || []), ...used.filter((m) => m.source?.dataSource === ds.id).map((m) => m.siteId)]);

  const limitsOf = (ds, reading) => ({ ...reading.limits, ...(ds.limitMb ? { size: ds.limitMb * MB } : {}) });

  function pageOf(ds, reading, saved, range, sites) {
    const limits = limitsOf(ds, reading);
    const days = saved?.days || {};
    const numbers = NUMBERS.filter(([key]) => Number.isFinite(reading.values[key])).map(([key, label, more]) => {
      const own = key === 'users' ? reading.days.users : null;
      const series = own ? range.dates.map((d) => own[d] || 0) : range.dates.map((d) => days[d]?.[key] ?? null);
      const fresh = own ? series.reduce((a, v) => a + v, 0) : 0;
      return {
        key, label, value: reading.values[key], unit: more.unit || '', of: limits[key] ?? null, caption: more.caption || '', bars: Boolean(more.sums),
        meta: own ? `${fresh} new this period` : key === 'egress' ? (ds.platform === 'supabase' ? 'last 30 days' : 'this month') : more.meta || '',
        ...(more.caption ? { days: series } : {}),
      };
    });
    const p = platformOf(ds);
    return {
      item: ds.id, key: p.key, platform: p.label, name: ds.name, where: attemptWhere(ds), plan: reading.plan,
      state: { key: reading.state, message: reading.message, since: saved?.state?.since || null },
      sites, numbers, tables: reading.tables, notes: reading.notes, cost: reading.cost, account: Boolean(ds.account) || signedIn(ds), canAccount: Boolean(p.account),
    };
  }

  const attemptWhere = (ds) => {
    try {
      return KINDS[ds.kind].where(ds);
    } catch {
      return '';
    }
  };

  async function all(rangeKey, siteId = '') {
    const range = historyRange(rangeKey, now());
    const [sources, used, sites] = [await metrics.dataSources(), await metrics.list(), await store.sites()];
    const mine = sources.map((ds) => [ds, sitesOf(ds, used)]).filter(([, ids]) => !siteId || ids.has(siteId));
    const readings = await Promise.all(mine.map(([ds]) => read(ds)));
    const saved = (await store.get()).databases || {};
    return {
      range,
      databases: mine.map(([ds, ids], i) => pageOf(ds, readings[i], saved[ds.id], range, sites.filter((x) => ids.has(x.id)).map((x) => ({ id: x.id, label: x.label || x.host || x.id })))),
    };
  }

  // Neon sleeps when it isn't used and every query wakes it, so it's only asked twice a day.
  const patience = (ds) => (ds.platform === 'neon' ? 11 * HOUR : 50 * 60_000);

  return {
    read,
    all,
    reset: () => held.clear(),
    // What the databases of these sites cost, from their last reading: nothing is asked of them here.
    async costs(siteIds) {
      const used = await metrics.list();
      return (await metrics.dataSources()).map((ds) => ({ ds, siteId: [...sitesOf(ds, used)].find((id) => siteIds.includes(id)), cost: held.get(ds.id)?.reading.cost }))
        .filter((x) => x.siteId && x.cost?.amount > 0).map(({ ds, siteId, cost }) => ({ id: ds.id, key: platformOf(ds).key, platform: platformOf(ds).label, name: ds.name, siteId, cost }));
    },
    // From what's saved, so the first screen never waits on a database.
    known: (site, saved) => !site.demo && (saved.dataSources || []).some((ds) => sitesOf(ds, saved.metrics || []).has(site.id)),
    // Every database for the alerts: how full it is, and whether it answers.
    async check() {
      const [sources, used] = [await metrics.dataSources(), await metrics.list()];
      const readings = await Promise.all(sources.map((ds) => read(ds, patience(ds))));
      const saved = (await store.get()).databases || {};
      return sources.map((ds, i) => {
        const limits = limitsOf(ds, readings[i]);
        return {
          id: ds.id, name: ds.name, platform: platformOf(ds).label, siteId: [...sitesOf(ds, used)][0] || '',
          state: { ...saved[ds.id]?.state, message: readings[i].message }, seen: Boolean(saved[ds.id]?.okAt),
          use: NUMBERS.filter(([key]) => limits[key] && Number.isFinite(readings[i].values[key])).map(([key, label, more]) => ({ key, label, unit: more.unit || '', value: readings[i].values[key], of: limits[key] })),
        };
      });
    },
    // One reading a day is all most of them keep, so they're read whether or not anyone looks.
    start() {
      const run = async () => { for (const ds of await metrics.dataSources()) await read(ds, patience(ds)); };
      const quietly = () => run().catch(() => {});
      quietly();
      const timer = setInterval(quietly, DAY / 2);
      timer.unref();
      return () => clearInterval(timer);
    },
  };
}

// `numbers`: what your own queries count in each (timeline-jobs.mjs byDatabase).
export function databaseRoutes({ databases, siteOr404, numbers = async () => new Map(), notes = async () => new Map() }) {
  const told = async (range, site) => {
    const [found, read] = [await databases.all(range, site), await numbers()];
    const mine = (db) => (read.get(db.item) || []).filter((n) => !site || n.siteId === site);
    const sites = [...new Set([...read.values()].flat().map((n) => n.siteId))];
    const days = sites.length ? await notes(sites, found.range) : new Map();
    return { range: found.range, databases: found.databases.map((db) => ({ ...db, story: databaseStory(db, { jobs: mine(db), range: found.range, today: found.range.end, notes: days }) })) };
  };
  return [
    ['GET', /^\/api\/databases$/, async ({ query }) => told(query.get('range') || '28d')],
    ['GET', /^\/api\/databases\/([\w-]+)$/, async ({ match, query }) => told(query.get('range') || '28d', (await siteOr404(match[1])).id)],
  ];
}
