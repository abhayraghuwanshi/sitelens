import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_ITEM, walk } from '../web/src/next/nav.js';

const go = (...places) => places.reduce((t, p) => { const [scope, view] = p.split('/'); return walk(t, { place: p, view, label: view, href: `#${p}` }); }, []).map((x) => x.place);

test('a page goes back along the way you came, and two pages never point at each other', () => {
  assert.deepEqual(go('a/story', 'a/traffic', 'a/journeys'), ['a/story', 'a/traffic', 'a/journeys']);
  assert.deepEqual(go('a/story', 'a/traffic', 'a/journeys', 'a/traffic'), ['a/story', 'a/traffic'], 'back on Traffic, the way back is Home');
  assert.deepEqual(go('all/story', 'all/inbox', 'all/alert-settings', 'all/inbox'), ['all/story', 'all/inbox']);
  assert.deepEqual(go('all/story', 'all/inbox', 'a/inbox'), ['all/story', 'a/inbox'], 'another site’s Inbox isn’t a step');
  assert.deepEqual(go('a/story', 'a/traffic', 'a/timeline', 'a/journeys'), ['a/timeline', 'a/journeys']);
});

test('every page without a sidebar item has a way back', () => {
  for (const v of ['inbox', 'journeys', 'traffic', 'search', 'pages', 'raw', 'live']) assert.ok(NO_ITEM.has(v), v);
  for (const v of ['story', 'timeline', 'jobs', 'account']) assert.ok(!NO_ITEM.has(v), v);
});
