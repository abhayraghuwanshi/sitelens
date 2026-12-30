import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOCS, DOC_GROUPS, docOf, pieces, samplePoints, waysOf } from '../shared/sitelens/docs.js';
import { BRAND_MARKS } from '../shared/brand-marks.js';
import { docPage, docPath } from '../server/docs-pages.mjs';
import { createConnect } from '../server/connect.mjs';

test('every guide has what its pages draw', () => {
  assert.equal(new Set(DOCS.map((d) => d.slug)).size, DOCS.length);
  assert.equal(new Set(DOCS.map((d) => d.key)).size, DOCS.length);
  for (const d of DOCS) {
    assert.ok(DOC_GROUPS.includes(d.group), d.key);
    assert.match(d.slug, /^[a-z0-9-]+$/);
    assert.ok(d.brand ? BRAND_MARKS[d.brand] : d.icon, `${d.key} has a logo`);
    assert.ok(d.ways || d.steps || d.notes, `${d.key} says something`);
    if (d.ways) assert.ok(d.gets?.length && d.sample && d.sees?.length, `${d.key} says what you get and what Kauzl can see`);
    const html = docPage(docPath(`/docs/${d.slug}`));
    assert.doesNotMatch(html, /undefined|\[object|NaN/, d.key);
  }
});

test('each connection in the app has a guide', () => {
  const panels = readFileSync(new URL('../web/src/pages/Settings.jsx', import.meta.url), 'utf8').match(/const PANELS = \{([\s\S]*?)\n\};/)[1];
  for (const [, key] of panels.matchAll(/^  '?([\w-]+)'?: \{/gm)) assert.ok(docOf(key), key);
});

test('a sign-in this Kauzl can’t offer is left out of its guide', () => {
  const doc = docOf('vercel');
  assert.equal(waysOf(doc).length, 2);
  assert.deepEqual(waysOf(doc, { vercel: false }).map((w) => w.signIn), [undefined]);
  // Every sign-in named in a guide is one Kauzl has.
  const { available } = createConnect({ env: new Proxy({}, { get: () => 'x' }), store: {}, baseUrl: 'https://kauzl.test' });
  for (const w of DOCS.flatMap((d) => d.ways || [])) if (w.signIn) assert.ok(available(w.signIn), w.signIn);
});

test('pieces and samplePoints', () => {
  assert.deepEqual(pieces('run `fly` now'), [{ code: false, text: 'run ' }, { code: true, text: 'fly' }, { code: false, text: ' now' }]);
  assert.deepEqual(samplePoints([0, 10], 100, 50, 0), [[0, 50], [100, 0]]);
});
