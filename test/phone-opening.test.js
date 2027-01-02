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
  assert.ok(names.has('h-day'));
  assert.deepEqual([...names].filter((n) => !used.has(n)), []);
});

// The page's colour is written in four places: before the first drawing, after it, in the styles and on the opening screen.
test('light and dark are the same two colours everywhere', () => {
  const css = read('phone.css');
  const page = (from) => /--page: (#\w+)/.exec(css.slice(css.indexOf(from)))[1];
  const both = [page(':root {'), page(':root[data-look=dark]')];
  const skin = read('skin.js');
  assert.deepEqual([/light: '(#\w+)'/.exec(skin)[1], /dark: '(#\w+)'/.exec(skin)[1]], both);
  const early = readFileSync(new URL('../web/public/phone-look.js', import.meta.url), 'utf8');
  assert.deepEqual(/\? '(#\w+)' : '(#\w+)'/.exec(early).slice(1).reverse(), both);
  const html = readFileSync(new URL('../web/phone.html', import.meta.url), 'utf8');
  assert.deepEqual([...html.matchAll(/--page: (#\w+)/g)].map((m) => m[1]), both);
  // It runs before the page is drawn, and the hosted page allows no inline scripts.
  assert.ok(html.indexOf('/phone-look.js') < html.indexOf('<style>'));
});
