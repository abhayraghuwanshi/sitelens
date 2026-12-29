import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../web/phone-app/', import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), 'utf8');

// The owl waits for one of these. Were Home's posts renamed, every opening would take the full six seconds.
test('everything the opening waits for is still on the phone’s pages', () => {
  const [, list] = /READY = '([^']+)'/.exec(read('opening.js'));
  const names = new Set(list.match(/\.[\w-]+/g).map((c) => c.slice(1)));
  const used = new Set(readdirSync(dir).filter((f) => f.endsWith('.jsx')).flatMap((f) => [...read(f).matchAll(/class(?:Name)?=(?:"([^"]*)"|\{([^}]*)\})/g)].flatMap((m) => (m[1] ?? m[2]).split(/[^\w-]+/))));
  assert.ok(names.has('posts'));
  assert.deepEqual([...names].filter((n) => !used.has(n)), []);
});
