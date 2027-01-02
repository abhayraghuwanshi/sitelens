// A query, however slow or big, never holds Kauzl up (server/data-sources.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runOn } from '../server/data-sources.mjs';
import { createStore } from '../server/store.mjs';
import { createCustomMetrics } from '../server/custom-metrics.mjs';

const ENDLESS = 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) AS n FROM c';
const soon = (ms) => new Promise((r) => { setTimeout(r, ms); });

// The longest this process went without a turn while `work` ran.
async function longestPause(work) {
  let last = performance.now();
  let worst = 0;
  const timer = setInterval(() => { const at = performance.now(); worst = Math.max(worst, at - last); last = at; }, 5);
  try { await work(); } finally { clearInterval(timer); }
  return worst;
}

async function withFile(run) {
  const dir = await mkdtemp(join(tmpdir(), 'studio-query-'));
  const path = join(dir, 'app.db');
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE t (id INTEGER, at TEXT, bytes BLOB); INSERT INTO t VALUES (1, '2026-11-01', x'0102')");
  db.close();
  try { await run({ dir, path, ds: { kind: 'sqlite', name: 'App', config: { path } } }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test('sqlite: a query that never ends is stopped, and everything else goes on meanwhile', () => withFile(async ({ ds }) => {
  const pause = await longestPause(() => assert.rejects(runOn(ds, ENDLESS, [], { timeoutMs: 600 }), { kind: 'metric-query', message: /stopped after/ }));
  assert.ok(pause < 300, `held up for ${Math.round(pause)} ms`);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(runOn(ds, ENDLESS, [], { signal: stop.signal }), { kind: 'metric-stopped' });
  assert.deepEqual((await runOn(ds, 'SELECT id, at FROM t WHERE id = ?', [1])).map((r) => ({ ...r })), [{ id: 1, at: '2026-11-01' }]);
  assert.equal((await runOn(ds, 'SELECT bytes FROM t', []))[0].bytes.byteLength, 2);
}));

test('sqlite: an answer too big to hold is refused', () => withFile(async ({ ds }) => {
  await assert.rejects(runOn(ds, "SELECT printf('%.*c', 9000000, 'x') AS big", []), { message: /more data than/ });
}));

test('over HTTP: the download ends once it’s too big, and a slow one at its time', async () => {
  const ds = { kind: 'd1', name: 'D1', secret: 's', config: { accountId: 'a'.repeat(32), databaseId: 'b'.repeat(36) } };
  let sent = 0;
  let ended = false;
  const body = () => new ReadableStream({
    async pull(c) { sent += 1; await soon(0); c.enqueue(new Uint8Array(1024 * 1024)); },
    cancel() { ended = true; },
  });
  await assert.rejects(runOn(ds, 'SELECT 1', [], { fetchImpl: async () => new Response(body()) }), { message: /more data than/ });
  assert.ok(ended && sent < 10, `${sent} MB read`);
  const never = (_, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
  await assert.rejects(runOn(ds, 'SELECT 1', [], { fetchImpl: never, timeoutMs: 50 }), { message: /stopped after/ });
});

// As much of a Postgres server as the driver needs: SELECT is answered by `answer`.
async function fakePostgres(answer) {
  const seen = { cancelled: 0, sql: [] };
  const msg = (type, body = Buffer.alloc(0)) => { const b = Buffer.alloc(5 + body.length); b.write(type); b.writeInt32BE(body.length + 4, 1); body.copy(b, 5); return b; };
  const ready = msg('Z', Buffer.from('T'));
  const done = (tag) => msg('C', Buffer.from(`${tag}\0`));
  const cancelled = () => msg('E', Buffer.from('SERROR\0C57014\0Mcanceling statement due to user request\0\0'));
  const open = new Set();
  const server = createServer((socket) => {
    open.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => open.delete(socket));
    let started = false;
    let left = Buffer.alloc(0);
    let sql = '';
    socket.on('data', (chunk) => {
      left = Buffer.concat([left, chunk]);
      for (;;) {
        const at = started ? 1 : 0;
        if (left.length < at + 4) return;
        const size = left.readInt32BE(at) + at;
        if (left.length < size) return;
        const type = started ? String.fromCharCode(left[0]) : '';
        const part = left.subarray(at + 4, size);
        left = left.subarray(size);
        if (!started) {
          if (part.readInt32BE(0) === 80877102) { // “cancel”, on a connection of its own
            seen.cancelled += 1;
            for (const s of open) s.stopped?.();
            socket.end();
            return;
          }
          started = true;
          socket.write(Buffer.concat([msg('R', Buffer.alloc(4)), msg('K', Buffer.alloc(8, 1)), msg('Z', Buffer.from('I'))]));
          continue;
        }
        if (type === 'Q') {
          const q = part.toString('utf8').replace(/\0$/, '');
          socket.write(Buffer.concat([done(q.split(' ')[0].toUpperCase()), msg('Z', Buffer.from(/^(commit|rollback)/i.test(q) ? 'I' : 'T'))]));
        }
        if (type === 'P') sql = part.toString('utf8').split('\0')[1];
        if (type === 'S') {
          if (!/^\s*select/i.test(sql)) { socket.write(Buffer.concat([msg('1'), msg('2'), msg('n'), done('SET'), ready])); continue; }
          seen.sql.push(sql);
          const column = Buffer.concat([Buffer.from([0, 1]), Buffer.from('n\0'), Buffer.alloc(6), Buffer.from([0, 0, 0, 25, 255, 255, 255, 255, 255, 255, 0, 0])]);
          const row = (text) => { const v = Buffer.from(text); const head = Buffer.alloc(6); head.writeInt16BE(1); head.writeInt32BE(v.length, 2); return msg('D', Buffer.concat([head, v])); };
          socket.stopped = () => socket.write(Buffer.concat([cancelled(), msg('Z', Buffer.from('E'))]));
          socket.write(Buffer.concat([msg('1'), msg('2'), msg('t', Buffer.alloc(2)), msg('T', column)]));
          answer(socket, row, () => socket.write(Buffer.concat([done('SELECT 1'), ready])));
        }
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const ds = { kind: 'postgres', name: 'PG', secret: `postgresql://u:p@127.0.0.1:${server.address().port}/db`, config: {} };
  return { ds, seen, close: () => { for (const s of open) s.destroy(); server.close(); } };
}

test('postgres: answers, tells the database to stop a slow query, and cuts off a huge one', async () => {
  const good = await fakePostgres((s, row, end) => { s.write(row('7')); end(); });
  try {
    assert.deepEqual((await runOn(good.ds, 'SELECT 7 AS n', [])).map((r) => ({ ...r })), [{ n: '7' }]);
  } finally { good.close(); }

  const slow = await fakePostgres(() => {});
  try {
    await assert.rejects(runOn(slow.ds, 'SELECT pg_sleep(99) AS n', [], { timeoutMs: 400 }), { message: /stopped after/ });
    for (let i = 0; i < 40 && !slow.seen.cancelled; i++) await soon(25);
    assert.equal(slow.seen.cancelled, 1);
  } finally { slow.close(); }

  let sent = 0;
  const huge = await fakePostgres((s, row) => {
    const more = () => { if (s.destroyed) return; sent += 1; s.write(row('x'.repeat(1024 * 1024)), () => setTimeout(more, 2)); };
    more();
  });
  try {
    await assert.rejects(runOn(huge.ds, 'SELECT big AS n', []), { message: /more data than/ });
    const by = sent;
    await soon(200);
    assert.ok(sent < 60 && sent - by < 10, `${sent} MB sent`);
  } finally { huge.close(); }
});

// As much of a MySQL server as the driver needs.
async function fakeMysql() {
  const packet = (n, body) => { const head = Buffer.alloc(4); head.writeUIntLE(body.length, 0, 3); head[3] = n; return Buffer.concat([head, body]); };
  const str = (v) => Buffer.concat([Buffer.from([v.length]), Buffer.from(v)]);
  const ok = Buffer.from([0, 0, 0, 2, 0, 0, 0]);
  const eof = Buffer.from([254, 0, 0, 2, 0]);
  const hello = Buffer.concat([Buffer.from([10]), Buffer.from('8.0.0\0'), Buffer.from([1, 0, 0, 0]), Buffer.alloc(8, 65), Buffer.from([0, 0x09, 0xa2, 33, 2, 0, 0x08, 0, 21]), Buffer.alloc(10), Buffer.alloc(12, 66), Buffer.from([0]), Buffer.from('mysql_native_password\0')]);
  const column = Buffer.concat([...['def', '', '', '', 'n', 'n'].map(str), Buffer.from([12, 33, 0, 20, 0, 0, 0, 253, 0, 0, 0, 0, 0])]);
  const open = new Set();
  const server = createServer((socket) => {
    open.add(socket);
    socket.on('error', () => {});
    socket.write(packet(0, hello));
    let known = false;
    socket.on('data', (data) => {
      const sql = data.subarray(5).toString('utf8');
      if (!known) { known = true; socket.write(packet(2, ok)); } else if (/^SELECT 7/.test(sql)) {
        socket.write(Buffer.concat([Buffer.from([1]), column, eof, str('7'), eof].map((b, n) => packet(n + 1, b))));
      } else if (/^SELECT big/.test(sql)) {
        socket.write(Buffer.concat([Buffer.from([1]), column, eof].map((b, n) => packet(n + 1, b))));
        let n = 4;
        const more = () => { if (!socket.destroyed) socket.write(packet(n++ % 256, Buffer.concat([Buffer.from([253, 0, 0, 16]), Buffer.alloc(1024 * 1024, 120)])), () => setTimeout(more, 2)); };
        more();
      } else if (!/^SELECT/.test(sql)) socket.write(packet(1, ok));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { ds: { kind: 'mysql', name: 'My', secret: `mysql://u:p@127.0.0.1:${server.address().port}/db`, config: {} }, open, close: () => { for (const c of open) c.destroy(); server.close(); } };
}

test('mysql: answers, stops a slow query and hangs up on a huge one', async () => {
  const { ds, open, close } = await fakeMysql();
  try {
    assert.deepEqual((await runOn(ds, 'SELECT 7 AS n', [], { timeoutMs: 1500 })).map((r) => ({ ...r })), [{ n: '7' }]);
    await assert.rejects(runOn(ds, 'SELECT sleep(99)', [], { timeoutMs: 400 }), { message: /stopped after/ });
    await assert.rejects(runOn(ds, 'SELECT big', [], { timeoutMs: 3000 }), { message: /more data than/ });
    await soon(100);
    assert.ok([...open].at(-1).destroyed || [...open].at(-1).readableEnded);
  } finally { close(); }
});

test('runQuery: a newer query takes the place of the one before, and a long one is refused before it’s read', () => withFile(async ({ dir, path }) => {
  const metrics = createCustomMetrics({ store: createStore(dir) });
  const { id } = await metrics.saveDataSource({ platform: 'sqlite', name: 'App', config: { path } });
  const first = metrics.runQuery(id, ENDLESS);
  first.catch(() => {});
  await soon(150);
  assert.deepEqual((await metrics.runQuery(id, 'SELECT 1 AS a')).rows, [[1]]);
  await assert.rejects(first, { kind: 'metric-stopped' });
  const at = performance.now();
  await assert.rejects(metrics.runQuery(id, `SELECT ${'/*'.repeat(300_000)}`), /too long/);
  assert.ok(performance.now() - at < 200);
}));
