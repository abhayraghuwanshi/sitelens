// Verified purchases. Only a hash of the token is kept, never the token.
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function openStore(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS purchases (
      token_hash  TEXT PRIMARY KEY,
      product_id  TEXT NOT NULL,
      biodata_id  TEXT NOT NULL,
      verified_at INTEGER NOT NULL
    ) STRICT;
  `);
  const select = db.prepare(
    'SELECT product_id AS productId, biodata_id AS biodataId, verified_at AS verifiedAt FROM purchases WHERE token_hash = ?');
  const insert = db.prepare(
    'INSERT INTO purchases VALUES (?, ?, ?, ?) ON CONFLICT (token_hash) DO NOTHING');
  return {
    find: (token) => select.get(hashToken(token)),
    /** Records the purchase and returns the stored row: the first writer wins. */
    claim(token, productId, biodataId, now = Date.now()) {
      const hash = hashToken(token);
      insert.run(hash, productId, biodataId, now);
      return select.get(hash);
    },
    close: () => db.close(),
  };
}
