// Going back in the phone app: always to exactly where you came from.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { back, covers, cross, cut, deep, edit, isSetting, pageOf, pagesOf, push, root, set, SETTLE, settling, sheetOf, shut, start, stillOn, swap, top, trail, turn } from '../web/phone-app/stack.js';
import { EDGE, speed } from '../web/phone-app/swipe.js';

const first = () => start({ of: '' }, { site: 'all', metric: 'visits', range: '28d' });
const path = (s) => [...pagesOf(s).map((e) => e.page), sheetOf(s)?.sheet].filter(Boolean).join(' ');

test('Back closes the sheet, then the page, then stays', () => {
  let s = push(push(first(), { page: 'trends', site: 'a' }), { sheet: 'ask' });
  assert.equal(path(s), 'home trends ask');
  assert.equal(path(s = back(s)), 'home trends');
  assert.equal(path(s = back(s)), 'home');
  assert.equal(back(s), s);
  assert.equal(path(back(push(push(s, { page: 'main' }), { page: 'app' }), 9)), 'home');
});

test('a page you come back to is the same one, with its choices', () => {
  const s = set(first(), { of: 'site:a' });
  const before = pageOf(s);
  assert.equal(pageOf(back(push(s, { page: 'trends', site: 'b' }))), before);
  assert.equal(before.of, 'site:a');
});

test('a sheet that opens a page is there again on Back', () => {
  let s = push(push(first(), { sheet: 'link' }), { page: 'trends' });
  assert.equal(sheetOf(s), null);
  assert.equal(pageOf(s).page, 'trends');
  assert.equal(path(s = back(s)), 'home link');
  assert.equal(path(back(s)), 'home');
});

test('each tab has its own stack and choices', () => {
  let s = push(first(), { page: 'trends', site: 'a', metric: 'stars' });
  s = set(s, { metric: 'visits' });
  s = turn(s, 'timeline');
  assert.equal(deep(s), 0);
  assert.equal(pageOf(s).site, 'all');
  s = set(s, { site: 'b' });
  s = turn(push(s, { sheet: 'panel' }), 'home'); // the sheet closes on the way
  assert.deepEqual([path(s), pageOf(s).site, pageOf(s).metric], ['home trends', 'a', 'visits']);
  assert.equal(s.home[0].of, '');
  assert.deepEqual([s.timeline.length, s.timeline[0].site], [1, 'b']);
  assert.equal(path(root(s)), 'home');
});

test('the other tab is about the product you picked', () => {
  const sites = [{ id: 'a' }, { id: 'b' }, { id: 'product:x', alone: true }];
  const from = (of) => cross(set(first(), { of }), 'timeline', sites);
  assert.deepEqual(['', 'site:a', 'product:x', 'repo:me/r'].map((of) => pageOf(from(of)).site), ['all', 'a', 'product:x', 'all']);
  assert.deepEqual([pageOf(from('site:a')).metric, pageOf(from('site:a')).range], ['visits', '28d']);
  // And back: another site picked in Trends is the one on Home.
  const home = (s, site) => pageOf(cross(set(s, { site }), 'home', sites)).of;
  assert.deepEqual(['b', 'product:x', 'all'].map((site) => home(from('site:a'), site)), ['site:b', 'product:x', '']);
  // Nothing else picked: Home is the very page you left, also one Trends has no numbers for.
  const repo = set(first(), { of: 'repo:me/r' });
  assert.equal(pageOf(cross(cross(repo, 'timeline', sites), 'home', sites)), pageOf(repo));
  // A product opened from Home counts as picked, and Back still goes to all of them.
  let s = cross(push(push(first(), { page: 'home', of: 'site:b' }), { sheet: 'panel' }), 'timeline', sites);
  assert.deepEqual([path(s), pageOf(s).site], ['trends', 'b']);
  s = cross(s, 'home', sites);
  assert.deepEqual([pageOf(s).of, pageOf(back(s)).of], ['site:b', '']);
});

test('what only led somewhere is skipped on Back', () => {
  const s = swap(push(first(), { sheet: 'panel' }), { page: 'main' });
  assert.equal(path(s), 'home main');
  assert.equal(path(back(s)), 'home');
});

test('✕ closes a sheet with all its steps, Back only the last', () => {
  const s = push(push(push(first(), { page: 'main' }), { sheet: 'goals' }), { sheet: 'goals', site: { id: 'a' } });
  assert.deepEqual([path(back(s)), top(back(s)).site], ['home main goals', undefined]);
  assert.equal(path(shut(s)), 'home main');
  assert.equal(shut(first()).home.length, 1);
});

test('after adding an app, Back goes to where adding began', () => {
  const begin = (s) => cut(s, (e) => !isSetting(e) || e.page === 'main');
  const add = (s) => push(push(s, { page: 'add' }), { page: 'new' });
  assert.equal(path(push(begin(add(first())), { page: 'app' })), 'home app');
  assert.equal(path(push(begin(add(push(first(), { page: 'main' }))), { page: 'app' })), 'home main app');
  assert.deepEqual(['home', 'trends', 'deep', 'main'].map((page) => [covers({ page }), isSetting({ page })]), [[false, false], [false, false], [true, false], [true, true]]);
});

test('an answer that comes after you left moves nothing, and ids are never used twice', () => {
  const s = push(first(), { page: 'there' });
  const { id } = top(s);
  assert.equal(path(stillOn(id, back)(s)), 'home');
  const gone = push(back(s), { page: 'app' });
  assert.notEqual(top(gone).id, id);
  assert.equal(stillOn(id, back)(gone), gone);
});

test('a product that was removed is looked at nowhere', () => {
  const s = edit(turn(set(first(), { of: 'site:a' }), 'timeline'), (e) => (e.of === 'site:a' ? { ...e, of: '' } : e));
  assert.equal(s.home[0].of, '');
});

// A browser's history: go() answers later, as in a browser.
function browser(before = [null], at = before.length - 1) {
  const all = [...before];
  const waiting = [];
  const b = {
    out: false,
    get state() { return all[at]; },
    get at() { return at; },
    get length() { return all.length; },
    pushState(state) { all.splice(at + 1, Infinity, state); at += 1; },
    replaceState(state) { all[at] = state; },
    go(n) { waiting.push(n); },
    // Everything that was asked for happens, one after another.
    settle() { while (waiting.length) { const to = at + waiting.shift(); if (to < 0 || to >= all.length) continue; at = to; b.moved?.(all[at]); } },
    press() { b.go(-1); b.settle(); },
  };
  return b;
}
function app(b) {
  let s = first();
  const t = trail(b, (n) => go((x) => back(x, n)));
  function go(change) { const next = change(s); if (next === s) return; s = next; t.to(deep(s)); }
  b.moved = t.moved;
  t.to(deep(s));
  b.settle();
  return { go: (change) => { go(change); b.settle(); }, go2: go, get s() { return s; } };
}

test('the browser’s Back closes one thing at a time, and from the root it leaves', () => {
  const b = browser([{ other: true }, null]);
  const a = app(b);
  const root_ = b.at;
  assert.deepEqual([root_, b.length], [1, 2]); // nothing added under or over it
  a.go((s) => push(s, { page: 'main' }));
  a.go((s) => push(s, { page: 'app' }));
  a.go((s) => push(s, { sheet: 'goals' }));
  assert.equal(b.at, root_ + 3);
  for (const now of ['home main app', 'home main', 'home']) { b.press(); assert.equal(path(a.s), now); }
  assert.equal(b.at, root_);
  a.go((s) => push(s, { page: 'main' }));
  b.press();
  assert.deepEqual([path(a.s), b.at], ['home', root_]);
  b.press();
  assert.deepEqual(b.state, { other: true });
});

test('‹ and the browser’s Back mix without a doubled or dead press', () => {
  const b = browser();
  const a = app(b);
  for (const page of ['main', 'connections', 'connection']) a.go((s) => push(s, { page }));
  a.go(back);
  assert.equal(path(a.s), 'home main connections');
  b.press();
  assert.equal(path(a.s), 'home main');
  // Two quick taps, and a page opened before the browser has caught up.
  a.go2(back);
  a.go2((s) => push(s, { page: 'trends' }));
  b.settle();
  assert.deepEqual([path(a.s), b.at], ['home trends', 1]);
  b.press();
  assert.equal(path(a.s), 'home');
});

test('changing tabs keeps the browser as deep as the tab you’re on', () => {
  const b = browser();
  const a = app(b);
  a.go((s) => push(push(s, { page: 'trends' }), { page: 'deep' }));
  a.go((s) => turn(s, 'timeline'));
  assert.equal(b.at, 0); // Trends is at its root, so Back would leave
  a.go((s) => turn(s, 'home'));
  b.press();
  assert.equal(path(a.s), 'home trends');
});

test('Forward opens nothing, and a reload in the middle starts at the root', () => {
  const b = browser();
  const a = app(b);
  a.go((s) => push(s, { page: 'main' }));
  b.press();
  b.go(1);
  b.settle();
  assert.deepEqual([path(a.s), b.at], ['home', 0]);
  const again = browser([{ other: true }, null, { kauzl: 1 }, { kauzl: 2 }]);
  const fresh = app(again);
  assert.equal(again.at, 1);
  fresh.go((s) => push(s, { page: 'main' }));
  again.press();
  assert.deepEqual([path(fresh.s), again.at], ['home', 1]);
  again.press();
  assert.deepEqual(again.state, { other: true });
});

// Taps as [down, up] times; a tap that gets through moves, as ‹ or a card does.
function tapping(...taps) {
  const s = settling();
  return taps.map(([down, up]) => { s.down(down); const ok = !s.click(up, true); if (ok) s.moved(up); return ok; });
}
test('a double tap is one step, and the next tap counts again', () => {
  for (const gap of [1, 60, 120, 250, 300]) assert.deepEqual(tapping([1000, 1050], [1050 + gap, 1100 + gap]), [true, false], `${gap} ms apart`);
  assert.deepEqual(tapping([1000, 1050], [1200, 1250], [1050 + SETTLE, 1100 + SETTLE]), [true, false, true]); // an ignored tap doesn’t make it longer
  // It went down too early, though it came up after.
  assert.deepEqual(tapping([1000, 1050], [1040 + SETTLE, 1100 + SETTLE]), [true, false]);
  assert.deepEqual(tapping([5, 60]), [true]); // the first tap there is
});

test('a key press goes by its own time, not by a finger’s before it', () => {
  const s = settling();
  s.moved(1000);
  assert.equal(s.down(1100), true); // the start of a scroll, so no click follows
  assert.equal(s.click(1200, false), true);
  assert.equal(s.click(1000 + SETTLE, false), false);
});

test('a finger’s speed is that of its last moment', () => {
  assert.equal(speed([[0, 0], [100, 10], [150, 60]], 180), 1);
  assert.equal(speed([[0, 5]], 0), 0);
  assert.ok(EDGE > 12);
});
