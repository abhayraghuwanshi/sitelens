// Data sources: saved connections to your own databases that custom metrics
// query. Each kind answers two things with plain rows: run(sql, params) for a
// metric, and tables() for the editor's table list. Platforms (Supabase, Neon,
// PlanetScale…) are presets over a kind: the same driver, their own hints.
//
// Kinds and how they read:
//  - postgres: the `postgres` driver, inside a READ ONLY transaction with a
//    statement timeout. Supabase, Neon, Railway, Render, RDS…
//  - mysql: `mysql2`, START TRANSACTION READ ONLY, then rolled back.
//  - turso: libSQL over HTTP (POST /v2/pipeline), no driver needed.
//  - d1: Cloudflare's REST query endpoint.
//  - supabase: a project picked after signing in (connect.mjs), through Supabase's
//    own endpoint for read-only queries. No password, so nothing is kept here but
//    which project; `supabaseToken` (in the options) has the sign-in.
//  - sqlite: a local file through node:sqlite, opened read-only, in a process of its
//    own (sqlite-read.mjs). Desktop only.
//  - upstash: Redis over HTTP. It has no SQL, so metrics can't read it; only its
//    own page (databases.mjs) does.
//
// Some platforms take a second, optional key for what a database can't say about
// itself, like the plan's limits (`account`). It's kept beside the first one.
//
// Hosted, a database host must resolve to a public address (as fetches do, see
// net-guard.mjs); the driver then connects to that checked address, with the
// name kept for TLS, so a DNS answer can't change in between.
//
// No query may hold Kauzl up: runOn gives each one TIMEOUT_MS and MAX_BYTES, and stops
// it when whoever asked has gone.
//
// Secrets (connection strings, tokens) stay on the server; status() shows only
// where a source points.

import { fork } from 'node:child_process';
import { once } from 'node:events';
import { lookup } from 'node:dns/promises';
import { connect as connectTo, isIP } from 'node:net';
import { EngineError } from './engines.mjs';
import { isPrivateAddress } from './net-guard.mjs';
import { SUPABASE_API, SUPABASE_ORG } from './connect.mjs';

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 5 * 1024 * 1024; // more than this would fill a small server's memory, and hold it up while it's read
const MAX_TABLES = 200;
const text = (v, max = 400) => String(v ?? '').trim().slice(0, max);

const fail = (message, kind = 'metric-source', hint = '') => new EngineError(message, { status: 502, kind, ...(hint ? { hint } : {}) });

// ---------- keeping a query in bounds ----------

const tooBig = () => fail('That’s more data than Kauzl can read at once (5 MB).', 'metric-query', 'Ask for fewer columns or rows, or leave out the big ones.');
const tooSlow = (ms) => new EngineError(`The query was stopped after ${Math.round(ms / 1000)} seconds.`, { status: 504, kind: 'metric-query', hint: 'Ask for fewer days or rows. An index on the date column helps too.' });
const stopped = () => new EngineError('The query was stopped.', { status: 409, kind: 'metric-stopped' });

// An answer's JSON, given up on once it's too big. Null when it isn't JSON.
async function readJson(res) {
  if (!res.body) return res.json().catch(() => null);
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of res.body) {
      size += chunk.byteLength;
      if (size > MAX_BYTES) throw tooBig(); // leaving the loop ends the download
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (err) {
    if (err instanceof EngineError) throw err;
    return null;
  }
}

// The connection a driver talks over. Counted here, under any encryption, because a driver
// only hands over an answer once all of it is in memory.
function countedSocket(host, port, { quit, signal }) {
  const socket = connectTo({ host, port });
  socket.setNoDelay(true);
  const slow = setTimeout(() => socket.destroy(Object.assign(new Error('it didn’t answer in 10 seconds'), { code: 'ETIMEDOUT' })), 10_000);
  socket.once('connect', () => clearTimeout(slow));
  // Stopped: a moment for the database to be told, then hung up.
  const hangUp = () => { setTimeout(() => socket.destroy(), socket.connecting ? 0 : 2000).unref(); };
  if (signal.aborted) setTimeout(() => socket.destroy(), 2000).unref();
  else signal.addEventListener('abort', hangUp, { once: true });
  const timer = setInterval(() => {
    if (socket.bytesRead <= MAX_BYTES) return;
    quit(tooBig());
    socket.destroy();
  }, 20);
  socket.once('close', () => { clearInterval(timer); clearTimeout(slow); });
  return socket;
}

// SQLite answers on the thread that asks, so it gets a process that can be ended.
function readSqlite(path, sql, params, signal) {
  return new Promise((resolve, reject) => {
    const child = fork(new URL('./sqlite-read.mjs', import.meta.url), { execArgv: ['--no-warnings'], serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const end = () => child.kill('SIGKILL');
    signal.addEventListener('abort', end, { once: true });
    process.once('exit', end);
    child.once('message', ({ rows, error, tooBig: big }) => {
      if (rows) resolve(rows);
      else reject(big ? tooBig() : fail(`SQLite: ${error}`, /no such|syntax/i.test(error) ? 'metric-query' : 'metric-source'));
    });
    child.once('error', (err) => reject(fail(`SQLite: ${err.message}`)));
    child.once('exit', () => {
      signal.removeEventListener('abort', end);
      process.off('exit', end);
      reject(stopped()); // unless it answered first
    });
    child.send({ path, sql, params, maxBytes: MAX_BYTES }, () => {});
  });
}

// ---------- connection strings ----------

const EXAMPLE = { 'postgres:': 'postgresql://user:password@host:5432/db', 'mysql:': 'mysql://user:password@host:3306/db' };
function parseUrl(value, protocols) {
  const example = EXAMPLE[protocols[0]];
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new EngineError(`That isn’t a connection string. One looks like ${example}`, { kind: 'validation' });
  }
  if (!protocols.includes(url.protocol)) throw new EngineError(`It should start with ${protocols[0]}// (like ${example})`, { kind: 'validation' });
  if (!url.hostname) throw new EngineError('The connection string has no host.', { kind: 'validation' });
  return url;
}

const isLocalHost = (host) => ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host);

// Hosted: the address the driver may connect to. Desktop: the name as given.
async function reachable(host, hosted) {
  if (!hosted) return host;
  const bare = host.replace(/^\[|\]$/g, '');
  const addresses = isIP(bare) ? [{ address: bare }] : await lookup(bare, { all: true }).catch((err) => {
    throw fail(`Couldn’t find ${host}: ${err.code || err.message}`);
  });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw fail(`Refusing to connect to ${host}: it is a private or internal address.`, 'metric-source', 'Hosted Kauzl only reaches databases on the public internet.');
  }
  return addresses[0].address;
}

// sslmode=disable → none, verify-full/verify-ca → checked, else encrypted
// without checking the certificate (libpq's "require"), off for localhost.
function tlsFor(url, servername) {
  const mode = url.searchParams.get('sslmode') || url.searchParams.get('ssl-mode') || '';
  if (/^disable$/i.test(mode) || (!mode && isLocalHost(url.hostname))) return false;
  return { servername, rejectUnauthorized: /^verify/i.test(mode) };
}

const where = (url) => `${decodeURIComponent(url.username || '')}${url.username ? '@' : ''}${url.hostname}${url.pathname.length > 1 ? url.pathname : ''}`;

// ---------- kinds ----------

export const KINDS = {
  postgres: {
    label: 'PostgreSQL',
    marker: (i) => `$${i}`,
    secret: { label: 'Connection string', placeholder: 'postgresql://user:password@host:5432/database', help: 'A read-only database user is best.' },
    fields: [],
    check: (ds) => parseUrl(ds.secret, ['postgres:', 'postgresql:']),
    where: (ds) => where(parseUrl(ds.secret, ['postgres:', 'postgresql:'])),
    async run(ds, sql, params, { hosted, signal, quit }) {
      const url = parseUrl(ds.secret, ['postgres:', 'postgresql:']);
      const host = await reachable(url.hostname, hosted);
      const { default: postgres } = await import('postgres');
      const db = postgres({
        host,
        port: Number(url.port) || 5432,
        database: decodeURIComponent(url.pathname.slice(1)) || 'postgres',
        username: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        ssl: tlsFor(url, url.hostname),
        max: 1,
        idle_timeout: 1,
        connect_timeout: 10,
        prepare: false, // poolers (Supabase, Neon) in transaction mode can't keep prepared statements
        onnotice: () => {},
        connection: { application_name: 'kauzl' },
        socket: async (_, to, port) => {
          const socket = countedSocket(to, port, { quit, signal });
          await once(socket, 'connect');
          return socket;
        },
      });
      let query;
      // Tells the database to stop too, so it isn't left working on an answer nobody reads.
      signal.addEventListener('abort', () => query?.cancel()?.catch?.(() => {}), { once: true });
      try {
        return await db.begin('read only', async (tx) => {
          await tx.unsafe(`SET LOCAL statement_timeout = ${TIMEOUT_MS}`);
          // Never the simple protocol: it takes several statements, and a COMMIT would end the read-only transaction.
          query = tx.unsafe(sql, params, { simple: false });
          return [...await query];
        });
      } catch (err) {
        throw explain(err, 'Postgres');
      } finally {
        db.end({ timeout: 1 }).catch(() => {});
      }
    },
    tables: `SELECT table_schema || '.' || table_name AS "table", column_name AS "column", data_type AS "type"
      FROM information_schema.columns WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY table_schema = 'public' DESC, table_schema, table_name, ordinal_position LIMIT 3000`,
  },

  mysql: {
    label: 'MySQL',
    marker: () => '?',
    secret: { label: 'Connection string', placeholder: 'mysql://user:password@host:3306/database', help: 'A read-only database user is best.' },
    fields: [],
    check: (ds) => parseUrl(ds.secret, ['mysql:']),
    where: (ds) => where(parseUrl(ds.secret, ['mysql:'])),
    async run(ds, sql, params, { hosted, signal, quit }) {
      const url = parseUrl(ds.secret, ['mysql:']);
      const host = await reachable(url.hostname, hosted);
      const { default: mysql } = await import('mysql2/promise');
      let conn;
      const socket = countedSocket(host, Number(url.port) || 3306, { quit, signal });
      signal.addEventListener('abort', () => socket.destroy(), { once: true });
      try {
        conn = await mysql.createConnection({
          host,
          port: Number(url.port) || 3306,
          user: decodeURIComponent(url.username),
          password: decodeURIComponent(url.password),
          database: decodeURIComponent(url.pathname.slice(1)) || undefined,
          ssl: tlsFor(url, url.hostname) || undefined,
          connectTimeout: 10_000,
          dateStrings: true, // DATE stays '2026-11-01', not local midnight
          supportBigNumbers: true,
          stream: socket,
        });
        // The database stops it by itself too: MySQL knows the first, MariaDB the second.
        await conn.query(`SET SESSION max_execution_time = ${TIMEOUT_MS}`).catch(() => {});
        await conn.query(`SET SESSION max_statement_time = ${TIMEOUT_MS / 1000}`).catch(() => {});
        await conn.query('START TRANSACTION READ ONLY');
        const [rows] = await conn.query(sql, params);
        await conn.query('ROLLBACK').catch(() => {});
        return rows;
      } catch (err) {
        throw explain(err, 'MySQL');
      } finally {
        if (signal.aborted) conn?.destroy();
        else conn?.end().catch(() => {});
        if (!conn) socket.destroy();
      }
    },
    tables: `SELECT table_name AS \`table\`, column_name AS \`column\`, data_type AS \`type\`
      FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY table_name, ordinal_position LIMIT 3000`,
  },

  turso: {
    label: 'Turso (libSQL)',
    marker: () => '?',
    secret: { label: 'Auth token', placeholder: 'eyJhbGciOi… (turso db tokens create <db> --read-only)', help: 'A --read-only token is best.' },
    fields: [{ key: 'url', label: 'Database URL', placeholder: 'libsql://my-db-me.turso.io', pattern: /^(libsql|https):\/\/[a-z0-9.-]+(:\d+)?\/?$/i, hint: 'libsql://<db>-<org>.turso.io, from `turso db show <db> --url`.' }],
    where: (ds) => ds.config.url.replace(/^\w+:\/\//, ''),
    async run(ds, sql, params, { fetchImpl, signal }) {
      const base = ds.config.url.replace(/^libsql:/i, 'https:').replace(/\/$/, '');
      const args = params.map((v) => (typeof v === 'number' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) }));
      let res;
      try {
        res = await fetchImpl(`${base}/v2/pipeline`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${ds.secret}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: [{ type: 'execute', stmt: { sql, args } }, { type: 'close' }] }),
          signal,
        });
      } catch (err) {
        throw fail(`Couldn’t reach Turso: ${err.message}`);
      }
      if (res.status === 401 || res.status === 403) throw fail('Turso rejected the token.', 'metric-auth', 'Create one with `turso db tokens create <db> --read-only`.');
      const data = await readJson(res) || {};
      const first = data.results?.[0];
      if (!res.ok || first?.type !== 'ok') throw fail(`Turso: ${first?.error?.message || data.message || `returned ${res.status}`}`, 'metric-query');
      const { cols = [], rows = [] } = first.response?.result || {};
      return rows.map((r) => Object.fromEntries(cols.map((c, i) => [c.name, cell(r[i])])));
    },
    tables: SQLITE_TABLES(),
  },

  d1: {
    label: 'Cloudflare D1',
    marker: () => '?',
    secret: { label: 'API token', placeholder: 'Account → D1 → Read', optionalEnv: 'CLOUDFLARE_API_TOKEN', help: 'Leave blank to keep using the Cloudflare token already saved or set in .env.' },
    fields: [
      { key: 'accountId', label: 'Account ID', placeholder: '32 hex characters', pattern: /^[a-f0-9]{32}$/, hint: 'On the right of the Cloudflare dashboard’s Workers & Pages page.' },
      { key: 'databaseId', label: 'Database ID', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx', pattern: /^[a-f0-9-]{36}$/, hint: 'Storage & Databases → D1 → your database, or `database_id` in wrangler.toml.' },
    ],
    where: (ds) => `D1 ${ds.config.databaseId.slice(0, 8)}…`,
    async run(ds, sql, params, { fetchImpl, signal }) {
      return runD1({ accountId: ds.config.accountId, databaseId: ds.config.databaseId, secret: ds.secret, sql, params, fetchImpl, signal });
    },
    tables: SQLITE_TABLES("AND m.name NOT LIKE '\\_cf\\_%' ESCAPE '\\'"),
  },

  sqlite: {
    label: 'SQLite file',
    desktopOnly: true,
    marker: () => '?',
    secret: null,
    fields: [{ key: 'path', label: 'File path', placeholder: '/Users/me/app/data.db', pattern: /^(\/|~\/|[a-z]:\\)/i, hint: 'The full path to a .db / .sqlite file on this computer.' }],
    where: (ds) => ds.config.path.split(/[\\/]/).pop(),
    run: (ds, sql, params, { signal }) => readSqlite(ds.config.path.replace(/^~(?=\/)/, process.env.HOME || '~'), sql, params, signal),
    tables: SQLITE_TABLES(),
  },
};

KINDS.supabase = {
  label: 'Supabase',
  // Its read-only endpoint takes a query and nothing else: sent with parameters, it
  // answers “cannot insert multiple commands into a prepared statement”.
  marker: (_, value) => (typeof value === 'number' ? String(value) : `'${value}'`),
  dialect: 'postgres',
  secret: null,
  fields: [],
  where: (ds) => ds.config.orgName || '',
  // Which project, from the list Supabase gave: there's no form to fill in.
  config(input = {}, previous = {}) {
    const { ref = '', org = '', orgName = '' } = { ...previous, ...input };
    if (!/^[a-z]{20}$/.test(ref) || !SUPABASE_ORG.test(org)) throw new EngineError('Pick a project from your Supabase list.', { kind: 'validation' });
    return { ref, org, orgName: text(orgName, 80) };
  },
  async run(ds, sql, _params, { fetchImpl, supabaseToken, signal }) {
    const token = await supabaseToken(ds.config.org);
    let res;
    try {
      res = await fetchImpl(`${SUPABASE_API}/v1/projects/${ds.config.ref}/database/query/read-only`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: sql, disable_statement_timeout: false }),
        signal,
      });
    } catch (err) {
      throw fail(`Couldn’t reach Supabase: ${err.message}`);
    }
    const data = await readJson(res);
    if (res.ok && Array.isArray(data)) return data;
    if (res.status === 401) throw fail('Supabase needs connecting again.', 'metric-auth');
    if (res.status === 403) throw fail('Supabase doesn’t let Kauzl read this project.', 'metric-auth');
    if (res.status === 429) throw fail('Supabase asked Kauzl to wait a moment.', 'metric-limit');
    const message = String(data?.message || `it returned ${res.status}`).replace(/^Failed to run (read-only )?sql query:\s*/i, '');
    throw fail(`Supabase: ${message}`, res.status > 500 ? 'metric-source' : 'metric-query', /relation .* does not exist/i.test(message) ? 'Write the table with its schema, like public.orders.' : '');
  },
  tables: KINDS.postgres.tables,
};

KINDS.upstash = {
  label: 'Upstash Redis',
  sql: false,
  marker: () => '?',
  secret: { label: 'REST token', placeholder: 'The read-only one is enough', help: 'The read-only token is best.' },
  fields: [{ key: 'url', label: 'REST URL', placeholder: 'https://your-db.upstash.io', pattern: /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.upstash\.io\/?$/i, hint: 'https://….upstash.io, called KV_REST_API_URL or UPSTASH_REDIS_REST_URL in your project.' }],
  where: (ds) => new URL(ds.config.url).hostname,
};

function SQLITE_TABLES(extra = '') {
  return `SELECT m.name AS "table", p.name AS "column", p.type AS "type"
    FROM sqlite_master m JOIN pragma_table_info(m.name) p
    WHERE m.type IN ('table', 'view') AND m.name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ${extra}
    ORDER BY m.name, p.cid LIMIT 3000`;
}

function cell(v) {
  if (!v || v.type === 'null') return null;
  if (v.type === 'integer') return Number(v.value);
  return v.value;
}

// Driver errors in plain words: auth, unreachable, or the query itself.
function explain(err, name) {
  if (err instanceof EngineError) return err;
  const code = err.code || '';
  const msg = err.message || String(err);
  if (/28P01|28000|ER_ACCESS_DENIED|password authentication/i.test(`${code} ${msg}`)) return fail(`${name} rejected the user or password.`, 'metric-auth', 'Check the connection string; a read-only user is best.');
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|CONNECT_TIMEOUT|EBLOCKED/.test(code) || /timeout|connect/i.test(code)) {
    return fail(`Couldn’t reach ${name}: ${msg}`, 'metric-source', 'Check the host and port, and that the database accepts connections from outside.');
  }
  if (/self.signed|certificate|SSL|TLS/i.test(msg)) return fail(`${name}: ${msg}`, 'metric-source', 'Add ?sslmode=disable for a database without TLS, or ?sslmode=verify-full to check the certificate.');
  return fail(`${name}: ${msg}`, 'metric-query');
}

export async function runD1({ accountId, databaseId, secret, sql, params, fetchImpl, signal = AbortSignal.timeout(TIMEOUT_MS) }) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
      signal,
    });
  } catch (err) {
    throw fail(`Couldn’t reach Cloudflare: ${err.message}`);
  }
  const data = await readJson(res) || {};
  const message = data.errors?.map((e) => e.message).filter(Boolean).join(' ') || `Cloudflare returned ${res.status}.`;
  if (res.status === 401 || res.status === 403 || data.errors?.some((e) => e.code === 10000)) {
    throw fail(`Cloudflare rejected the token: ${message}`, 'metric-auth',
      'Create a token at dash.cloudflare.com/profile/api-tokens with Account → D1 → Read for this account.');
  }
  if (!res.ok || data.success === false) throw fail(`D1: ${message}`, 'metric-query');
  const result = Array.isArray(data.result) ? data.result[data.result.length - 1] : data.result;
  return result?.results || [];
}

// ---------- platforms: what the "Add a database" picker shows ----------

export const PLATFORMS = [
  { key: 'supabase', limitHint: 'Supabase’s free plan allows 500 MB.', note: 'Postgres, hosted', kind: 'postgres', label: 'Supabase', help: 'Project → Connect → Session pooler → URI. Swap in your database password.',
    account: { title: 'Supabase access token', adds: 'Adds data sent out, active users, requests, invoices, and whether the project is paused.', fields: [],
      secret: { label: 'Access token', placeholder: 'sbp_…', help: 'supabase.com/dashboard/account/tokens. Reading is enough: projects, organization, usage and billing.' } } },
  { key: 'upstash', limitHint: 'Upstash’s free plan allows 250 MB.', note: 'Redis, hosted', kind: 'upstash', label: 'Upstash', help: 'console.upstash.com → your database → REST API: the URL and the read-only token.',
    account: { title: 'Upstash account key', adds: 'Adds the commands used this month and your plan’s limits. Upstash doesn’t offer it for accounts made through Vercel or Fly.io.',
      fields: [{ key: 'email', label: 'Upstash email', placeholder: 'you@example.com', pattern: /^[^\s:@]+@[^\s:@]+\.[^\s:@]+$/, hint: 'the address you sign in to Upstash with.' }],
      secret: { label: 'API key', placeholder: 'Read-only', help: 'Account → Developer API → Create API key, and pick Read Only.' } } },
  { key: 'neon', limitHint: 'Neon’s free plan allows 1 GB (1024) a project.', note: 'Serverless Postgres', kind: 'postgres', label: 'Neon', help: 'Project dashboard → Connect → connection string.' },
  { key: 'postgres', note: 'Railway, Render, RDS…', kind: 'postgres', label: 'PostgreSQL', help: 'Railway, Render, RDS, Fly or your own server: the postgresql:// URL.' },
  { key: 'mysql', note: 'Railway, RDS…', kind: 'mysql', label: 'MySQL', help: 'Railway, RDS, DigitalOcean or your own server: the mysql:// URL.' },
  { key: 'planetscale', note: 'MySQL, hosted', kind: 'mysql', label: 'PlanetScale', help: 'Database → Connect → General → the mysql:// URL. Add ?sslmode=verify-full.' },
  { key: 'turso', note: 'SQLite at the edge', kind: 'turso', label: 'Turso', help: '`turso db show <db> --url`, and a read-only token from `turso db tokens create <db> --read-only`.' },
  { key: 'd1', limitHint: 'Cloudflare’s free plan allows 500 MB a database.', note: 'SQLite on Cloudflare', kind: 'd1', label: 'Cloudflare D1', help: 'A token from dash.cloudflare.com/profile/api-tokens with Account → D1 → Read.' },
  { key: 'sqlite', note: 'A file on this computer', kind: 'sqlite', label: 'SQLite file', help: 'A database file on this computer, opened read-only.' },
];

// ---------- definitions ----------

// A saved source from the form. `previous` keeps its secret when the form
// leaves the secret blank (the browser never sees it).
export function normalizeDataSource(input = {}, previous = null, { hosted = false, siteIds = [] } = {}) {
  const platform = PLATFORMS.find((p) => p.key === input.platform) || PLATFORMS.find((p) => p.kind === input.kind);
  if (!platform) throw new EngineError('Pick a platform.', { kind: 'validation' });
  // Signed in to Supabase, unless a connection string takes its place.
  const signedIn = platform.key === 'supabase' && !text(input.secret, 2000) && (input.kind || previous?.kind) === 'supabase';
  const kindKey = signedIn ? 'supabase' : platform.kind;
  const kind = KINDS[kindKey];
  if (kind.desktopOnly && hosted) throw new EngineError(`${kind.label} works in the desktop app only.`, { kind: 'validation' });
  const name = text(input.name, 60) || platform.label;
  const config = kind.config?.(input.config, previous?.kind === kindKey ? previous.config : {}) || {};
  for (const f of kind.fields) {
    const value = text(input.config?.[f.key], 500);
    if (!f.pattern.test(f.key === 'path' ? value : value.toLowerCase())) throw new EngineError(`${f.label} doesn’t look right: ${f.hint}`, { kind: 'validation' });
    config[f.key] = f.key === 'path' ? value : value.toLowerCase();
  }
  const secret = text(input.secret, 2000) || (previous?.kind === kindKey ? previous.secret || '' : '');
  if (kind.secret && !secret && !kind.secret.optionalEnv) throw new EngineError(`Add the ${kind.secret.label.toLowerCase()}.`, { kind: 'validation' });
  const ds = { id: previous?.id || input.id, kind: kindKey, platform: platform.key, name, config, ...(secret ? { secret } : {}) };
  const account = !signedIn && normalizeAccount(platform, input.account, previous?.platform === platform.key ? previous.account : null);
  if (account) ds.account = account;
  // The sites that use it, and how big it may get. A form that doesn't send them keeps what's saved.
  const used = Array.isArray(input.siteIds) ? input.siteIds.map(String) : previous?.siteIds || [];
  const sites = [...new Set(used)].filter((id) => siteIds.includes(id));
  if (sites.length) ds.siteIds = sites;
  const limit = input.limitMb === undefined ? previous?.limitMb : input.limitMb;
  if (limit !== undefined && limit !== null && limit !== '') {
    const mb = Number(limit);
    if (!Number.isFinite(mb) || mb <= 0 || mb > 1e9) throw new EngineError('The size limit is a number of megabytes, like 500.', { kind: 'validation' });
    ds.limitMb = mb;
  }
  kind.check?.(ds);
  return ds;
}

// The optional second key. Left blank it keeps the saved one; `remove` takes it out.
function normalizeAccount(platform, input, previous) {
  const spec = platform.account;
  if (!spec || input?.remove) return null;
  const secret = text(input?.secret, 2000) || previous?.secret || '';
  const config = Object.fromEntries(spec.fields.map((f) => [f.key, text(input?.config?.[f.key], 200) || previous?.config?.[f.key] || '']));
  const given = Boolean(secret) || Object.values(config).some(Boolean);
  if (!given) return null;
  if (!secret) throw new EngineError(`Add the ${spec.title} too, or leave that part empty.`, { kind: 'validation' });
  for (const f of spec.fields) if (!f.pattern.test(config[f.key])) throw new EngineError(`${f.label} doesn’t look right: ${f.hint}`, { kind: 'validation' });
  return { config, secret };
}

// What the browser may see about a source.
export function publicDataSource(ds, env = {}) {
  const kind = KINDS[ds.kind];
  let at = '';
  try { at = kind.where(ds); } catch { at = ''; }
  return {
    id: ds.id,
    kind: ds.kind,
    platform: ds.platform,
    name: ds.name,
    config: ds.config,
    where: at,
    siteIds: ds.siteIds || [],
    limitMb: ds.limitMb ?? null,
    account: ds.account ? { saved: true, config: ds.account.config } : { saved: false, config: {} },
    secret: !kind.secret ? 'none' : ds.secret ? 'saved' : kind.secret.optionalEnv && env[kind.secret.optionalEnv] ? 'env' : 'missing',
  };
}

export function kindsForBrowser({ hosted = false } = {}) {
  return {
    kinds: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, {
      label: v.label,
      sql: v.sql !== false,
      secret: v.secret ? { label: v.secret.label, placeholder: v.secret.placeholder, help: v.secret.help || '' } : null,
      fields: v.fields.map(({ key, label, placeholder, hint }) => ({ key, label, placeholder, hint })),
      placeholders: v.dialect || (v.marker(1) === '$1' ? 'postgres' : 'sqlite'),
    }])),
    platforms: PLATFORMS.filter((p) => !(hosted && KINDS[p.kind].desktopOnly)).map(({ account, ...p }) => ({
      ...p, account: account ? { ...account, fields: account.fields.map(({ pattern, ...f }) => f) } : null })),
  };
}

// Runs one statement against a source. The caller has already bound the window. It ends by
// itself when it takes too long or brings too much; `signal` ends it sooner.
export async function runOn(ds, sql, params, { hosted = false, fetchImpl = fetch, env = {}, supabaseToken, signal, timeoutMs = TIMEOUT_MS } = {}) {
  const kind = KINDS[ds.kind];
  if (!kind) throw fail('Unknown kind of database.');
  if (!kind.run) throw fail(`${kind.label} has no tables to query.`, 'metric-query');
  if (kind.desktopOnly && hosted) throw fail(`${kind.label} works in the desktop app only.`);
  const secret = ds.secret || (kind.secret?.optionalEnv ? env[kind.secret.optionalEnv] : '') || '';
  if (kind.secret && !secret) throw new EngineError(`${ds.name} has no ${kind.secret.label.toLowerCase()} yet.`, { status: 409, kind: 'needs-metric-token', hint: 'Open it under Databases and add one.' });
  const ending = new AbortController();
  const quit = (reason) => ending.abort(reason);
  const leave = () => quit(signal.reason instanceof EngineError ? signal.reason : stopped());
  if (signal?.aborted) leave();
  else signal?.addEventListener('abort', leave, { once: true });
  const timer = setTimeout(() => quit(tooSlow(timeoutMs)), timeoutMs);
  // Whatever a driver makes of being cut off, this is what the person is told, at once.
  const cut = new Promise((_, reject) => {
    if (ending.signal.aborted) reject(ending.signal.reason);
    ending.signal.addEventListener('abort', () => reject(ending.signal.reason), { once: true });
  });
  cut.catch(() => {});
  try {
    ending.signal.throwIfAborted();
    const running = kind.run({ ...ds, secret }, sql, params, { hosted, fetchImpl, supabaseToken, signal: ending.signal, quit });
    running.catch(() => {});
    return await Promise.race([running, cut]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', leave);
  }
}

// Tables and their columns, for the editor. Also the connection test.
export async function listTables(ds, opts) {
  const rows = await runOn(ds, KINDS[ds.kind].tables, [], opts);
  const tables = new Map();
  for (const r of rows) {
    const name = String(r.table ?? r.TABLE ?? '');
    if (!name) continue;
    if (!tables.has(name)) {
      if (tables.size >= MAX_TABLES) break;
      tables.set(name, []);
    }
    tables.get(name).push({ name: String(r.column ?? r.COLUMN ?? ''), type: String(r.type ?? r.TYPE ?? '').toLowerCase() });
  }
  // Supabase wants a signed-in query to name each table in full.
  return [...tables].map(([name, columns]) => ({ name: ds.kind === 'supabase' ? name : name.replace(/^public\./, ''), columns }));
}
