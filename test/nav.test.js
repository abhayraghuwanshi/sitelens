import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_ITEM, switchable, walk } from '../web/src/next/nav.js';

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

test('the row of products is on the pages that can be switched, with only the products that have one', () => {
  const site = (id, more = {}) => ({ id, label: id, modes: { warehouse: false }, sections: {}, ...more });
  const sites = [site('demo', { demo: true }), site('a', { sections: { github: true } }), site('b', { modes: { warehouse: true } }), site('c', { shared: { by: 'x' }, sections: { github: true } })];
  const row = (view, of = sites[1]) => { const got = switchable(view, of, sites); return got && [got.all, got.sites.map((s) => s.id).join()]; };
  assert.deepEqual([row('timeline', null), row('timeline')], [[true, 'demo,a,b,c'], [true, 'demo,a,b,c']]);
  assert.deepEqual([row('jobs'), row('github'), row('search')], [[true, 'a,b'], [true, 'a'], [false, 'demo,a,b,c']]);
  // Home lists them itself; one product alone has nothing to switch to.
  assert.deepEqual(['story', 'feed', 'account', 'docs', 'journeys', 'databases'].map((v) => row(v)), [null, null, null, null, null, null]);
  assert.equal(switchable('search', null, sites), null);
});
