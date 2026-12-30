// One query on a SQLite file, in a process of its own (data-sources.mjs starts it). SQLite answers
// on the thread that asks, so a slow query on Kauzl's own would hold up everything else, and
// nothing could stop it. This one can be ended at any moment.

import { DatabaseSync } from 'node:sqlite';

const sizeOf = (v) => (typeof v === 'string' ? v.length : v?.byteLength ?? 8);

process.once('message', ({ path, sql, params, maxBytes }) => {
  let db;
  let answer;
  try {
    db = new DatabaseSync(path, { readOnly: true, timeout: 5000 });
    const rows = [];
    let size = 0;
    for (const row of db.prepare(sql).iterate(...params)) {
      for (const v of Object.values(row)) size += sizeOf(v);
      if (size > maxBytes) { answer = { tooBig: true }; break; }
      rows.push({ ...row });
    }
    answer ||= { rows };
  } catch (err) {
    answer = { error: err.message };
  }
  try { db?.close(); } catch { /* it ends with the process */ }
  process.send(answer, () => process.disconnect());
});
