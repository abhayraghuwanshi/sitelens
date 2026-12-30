import test from 'node:test';
import assert from 'node:assert/strict';
import { nameOf, pageOf, parentOf, switchable } from '../web/src/next/nav.js';
import { createTrail } from '../web/src/next/trail.js';

const SITES = [{ id: 'a', label: 'Site A' }, { id: 'b', label: 'Site B' }, { id: 'c', label: 'Site C', shared: { by: 'x' } }];

// A browser with one tab: its history, and the app's trail in it.
function browser(url = '#/', { away = 0 } = {}) {
  const tab = { steps: [...Array.from({ length: away }, () => ({ url: 'elsewhere' })), { url, state: null }], at: away, saved: {}, tall: 5000 };
  let w;
  const open = () => {
    const on = {};
    const hash = (href) => href.slice(href.indexOf('#'));
    const fire = (type) => { for (const f of [...(on[type] || [])]) f({ type }); };
    const later = [];
    w = {
      scrollY: 0, innerHeight: 800, on, later,
      Event: class { constructor(type) { this.type = type; } },
      ResizeObserver: class { constructor(f) { this.f = f; } observe() { w.grow = this.f; } disconnect() { if (w.grow === this.f) w.grow = null; } },
      addEventListener: (k, f) => { (on[k] ||= []).push(f); },
      removeEventListener: (k, f) => { on[k] = (on[k] || []).filter((x) => x !== f); },
      dispatchEvent: (e) => fire(e.type),
      setTimeout: (f) => { later.push(f); return f; },
      clearTimeout: (f) => { const i = later.indexOf(f); if (i >= 0) later.splice(i, 1); },
      scrollTo: (x, y) => { w.scrollY = y; },
      sessionStorage: { getItem: (k) => tab.saved[k] ?? null, setItem: (k, v) => { tab.saved[k] = v; } },
      document: { documentElement: { get scrollHeight() { return tab.tall; } }, getElementById: () => ({}), addEventListener: (k, f) => { (on[k] ||= []).push(f); } },
      location: {
        get hash() { return tab.steps[tab.at].url; },
        set hash(v) { tab.steps = [...tab.steps.slice(0, tab.at + 1), { url: `#${v.replace(/^#/, '')}`, state: null }]; tab.at += 1; fire('popstate'); fire('hashchange'); },
      },
      history: {
        get state() { return tab.steps[tab.at].state; },
        pushState: (state, _, href) => { tab.steps = [...tab.steps.slice(0, tab.at + 1), { url: hash(href), state }]; tab.at += 1; },
        replaceState: (state, _, href) => { tab.steps[tab.at] = { url: href ? hash(href) : tab.steps[tab.at].url, state }; },
        go: (n) => { if (!tab.steps[tab.at + n]) return; const from = tab.steps[tab.at].url; tab.at += n; fire('popstate'); if (tab.steps[tab.at].url !== from) fire('hashchange'); },
        back: () => w.history.go(-1),
      },
    };
    const trail = createTrail(w);
    trail.start();
    return trail;
  };
  let trail = open();
  const seen = () => tab.steps[tab.at].url;
  return {
    get w() { return w; },
    get trail() { return trail; },
    tab,
    go: (...hrefs) => { hrefs.forEach((h) => trail.go(h)); return seen(); },
    back: () => { w.history.back(); return seen(); },
    link: () => { const b = trail.back(SITES); return b && `${b.label} ${b.href}`; },
    follow: () => { trail.goBack(); return seen(); }, // presses "←"
    reload: () => { for (const f of w.on.pagehide) f(); trail = open(); return seen(); },
    seen,
    all: () => tab.steps.map((s) => s.url),
  };
}

test('“←” names where you came from, and going there undoes the step', () => {
  const b = browser('#/site/a/home');
  b.go('#/site/a/traffic');
  assert.equal(b.link(), 'Home #/site/a/home');
  assert.equal(b.follow(), '#/site/a/home');
  assert.equal(b.tab.at, 0, 'nothing was added to the history');
  assert.equal(b.link(), null);
});

test('“←” and the browser’s Back agree after a step back, and never go round in circles', () => {
  const b = browser('#/');
  b.go('#/site/a/traffic', '#/site/a');
  assert.equal(b.back(), '#/site/a/traffic');
  assert.equal(b.link(), 'Home #/');
  b.go('#/site/a/journeys', '#/site/a/raw?tab=events');
  assert.deepEqual([b.link(), b.follow(), b.link(), b.follow(), b.link(), b.follow(), b.link()], [
    'Journeys #/site/a/journeys', '#/site/a/journeys', 'Traffic #/site/a/traffic', '#/site/a/traffic', 'Home #/', '#/', null]);
  b.go('#/site/a/inbox', '#/alerts?view=settings');
  assert.deepEqual([b.follow(), b.link()], ['#/site/a/inbox', 'Home #/'], 'a site’s own Notifications, not everyone’s');
});

test('a page that looks different is the same step, and an item is its own', () => {
  const b = browser('#/site/a/home');
  b.go('#/site/a/pages', '#/site/a/pages?sort=rising', '#/site/a/pages?sort=rising&show=cut', '#/site/a/pages?article=%2Fblog');
  assert.equal(b.tab.at, 2);
  assert.equal(b.link(), 'Pages #/site/a/pages?sort=rising&show=cut');
  assert.deepEqual([b.back(), b.back()], ['#/site/a/pages?sort=rising&show=cut', '#/site/a/home']);
  b.go('#/site/a/search?eng=bing', '#/site/a/search?tab=ai');
  assert.equal(b.link(), 'Search #/site/a/search?eng=bing', 'a tab is a page of its own');
  b.go('#/site/b/search?tab=ai');
  assert.equal(b.link(), 'AI answers · Site A #/site/a/search?tab=ai');
});

test('closing a panel goes back to the page under it', () => {
  const b = browser('#/');
  b.go('#/site/a/traffic', '#/site/a/traffic?panel=day%3A2026-12-01', '#/site/a/traffic?panel=day%3A2026-12-01%2Cpage%3A%252Fx');
  assert.equal(b.link(), 'Home #/', 'a panel isn’t a page');
  assert.equal(b.go('#/site/a/traffic'), '#/site/a/traffic');
  assert.deepEqual([b.tab.at, b.back()], [1, '#/']);
  // A step back inside the panel, and one opened by a link someone sent.
  b.go('#/site/a/traffic', '#/site/a/traffic?src=x', '#/site/a/traffic?src=x&panel=day%3A2026-12-01', '#/site/a/traffic?src=x');
  assert.equal(b.tab.at, 2);
  const c = browser('#/site/a/inbox?open=9');
  assert.deepEqual([c.go('#/site/a/inbox'), c.all()], ['#/site/a/inbox', ['#/site/a/inbox']]);
  // What changed while it was open stays changed.
  const d = browser('#/site/a/search');
  d.go('#/site/a/search?q=x', '#/site/a/search?q=x&range=7d', '#/site/a/search?range=7d');
  assert.deepEqual([d.seen(), d.tab.at], ['#/site/a/search?range=7d', 0]);
});

test('in Trends each day is a step, and its period isn’t', () => {
  const b = browser('#/site/a');
  b.go('#/site/a/timeline?month=2026-11', '#/site/a/timeline?month=2026-11&day=2026-11-03', '#/site/a/timeline?month=2026-11&day=2026-11-04');
  assert.deepEqual([b.tab.at, b.back()], [2, '#/site/a/timeline?month=2026-11&day=2026-11-03']);
  b.go('#/site/a/timeline?z=day&end=2026-11-03', '#/site/a/timeline?z=day&end=2026-11-02');
  assert.equal(b.go('#/site/a/timeline?month=2026-11&day=2026-11-02'), '#/site/a/timeline?month=2026-11&day=2026-11-02');
  assert.equal(b.tab.at, 2, 'the whole day is closed, not under it');
  assert.equal(b.go('#/site/a/timeline?month=2026-10'), '#/site/a/timeline?month=2026-10');
  assert.equal(b.tab.at, 0);
});

test('a redirect leaves no step, and none that repeats the one before', () => {
  const b = browser('#/site/a/home');
  b.go('#/site/a/goals');
  b.trail.redirect('#/site/a/timeline?by=goal');
  assert.deepEqual([b.back(), b.all()], ['#/site/a/home', ['#/site/a/home', '#/site/a/timeline?by=goal']]);
  b.go('#/site/a/timeline?by=goal', '#/site/a/goals');
  b.trail.redirect('#/site/a/timeline?by=goal');
  assert.deepEqual([b.tab.at, b.back()], [1, '#/site/a/home']);
});

test('a saved form gives its step to the result, and a cancelled one goes back', () => {
  const b = browser('#/site/a/home');
  b.go('#/account?tab=sites&edit=new');
  b.trail.finish('#/site/b');
  assert.deepEqual([b.seen(), b.back()], ['#/site/b', '#/site/a/home']);
  // One form that led to another: the result opens on the page the first was opened from.
  b.go('#/site/a/jobs', '#/site/a/jobs?new=1', '#/site/a/jobs?new=sql', '#/account?i=metrics&source=new&site=a&timeline=jobs');
  b.trail.finish('#/site/a/jobs?new=sql&db=7');
  assert.deepEqual([b.seen(), b.link()], ['#/site/a/jobs?new=sql&db=7', 'Add to your feed #/site/a/jobs?new=1']);
  b.trail.finish('#/site/a/jobs?job=job%3A7');
  assert.equal(b.seen(), '#/site/a/jobs?job=job%3A7');
  assert.deepEqual([b.back(), b.back()], ['#/site/a/jobs', '#/site/a/home']);
  // From a page that isn't the result's.
  b.go('#/site/a/jobs?new=1', '#/site/a/jobs?new=api');
  b.trail.finish('#/site/a/jobs?job=job%3A8');
  assert.deepEqual([b.seen(), b.back()], ['#/site/a/jobs?job=job%3A8', '#/site/a/home']);
  b.go('#/site/a', '#/account?tab=sites&edit=a&part=hosting');
  assert.equal(b.follow(), '#/site/a');
});

test('a reload keeps the way back', () => {
  const b = browser('#/');
  b.go('#/site/a/traffic', '#/docs?d=github');
  assert.equal(b.reload(), '#/docs?d=github');
  assert.equal(b.link(), 'Traffic #/site/a/traffic');
  b.back();
  b.reload();
  assert.deepEqual([b.link(), b.follow()], ['Home #/', '#/']);
});

test('a link someone sent goes back to the page it belongs to', () => {
  const b = browser('#/site/a/pages?article=%2Fblog', { away: 1 });
  assert.equal(b.link(), 'Pages #/site/a/pages');
  assert.equal(b.follow(), '#/site/a/pages');
  assert.equal(b.tab.at, 1, 'in its place, not after it');
  assert.equal(b.follow(), '#/site/a/home');
  const parent = (href) => parentOf(pageOf(href), SITES);
  assert.deepEqual(['#/account', '#/docs', '#/docs?d=github', '#/alerts?view=settings', '#/site/a/raw?tab=sql', '#/site/c/traffic', '#/account?i=github', '#/account?tab=sites&edit=a&part=code', '#/site/a/github?repo=o%2Fr', '#/github?repo=o%2Fr', '#/site/a/pages?article=%2Fx&edit=1', '#/site/a/diagnose?path=%2Fx'].map(parent),
    ['#/', '#/', '#/docs', '#/inbox', '#/site/a/journeys', '#/site/c', '#/account?tab=integrations', '#/account?tab=sites&edit=a', '#/site/a/github', '#/github', '#/site/a/pages?article=%2Fx', '#/site/a/pages?article=%2Fx']);
});

test('steps of another site in between aren’t counted', () => {
  const b = browser('#/account?i=google');
  // Signing in leaves the app and comes back to a new step.
  b.tab.steps.push({ url: 'elsewhere' }, { url: '#/settings?connected=1', state: null });
  b.tab.at = 2;
  b.reload();
  assert.equal(b.link(), 'Connections #/account?tab=integrations');
});

test('a phone’s sheet closes with Back, and what’s picked in it stays picked', () => {
  const b = browser('#/site/a/search');
  let id = b.trail.openSheet();
  assert.deepEqual([b.back(), b.trail.sheetOpen(id), b.tab.at], ['#/site/a/search', false, 0]);
  id = b.trail.openSheet();
  b.go('#/site/a/search?eng=bing');
  b.trail.closeSheet(id);
  assert.deepEqual([b.seen(), b.tab.at], ['#/site/a/search?eng=bing', 0]);
  id = b.trail.openSheet();
  b.go('#/site/b/search');
  b.trail.closeSheet(id);
  assert.deepEqual([b.seen(), b.link(), b.back()], ['#/site/b/search', 'Search · Site A #/site/a/search?eng=bing', '#/site/a/search?eng=bing']);
  // Forward, or a reload, onto a sheet that's closed.
  id = b.trail.openSheet();
  b.trail.closeSheet(id);
  b.w.history.go(1);
  assert.equal(b.tab.at, 0);
  b.trail.openSheet();
  b.reload();
  assert.equal(b.tab.at, 0);
});

test('coming back is to the same place on the page, with as much of it shown', () => {
  const b = browser('#/');
  b.trail.keep('feed', 21);
  b.w.scrollY = 1800;
  b.go('#/?panel=doc%3Ahow', '#/site/a/traffic');
  assert.deepEqual([b.w.scrollY, b.trail.kept('feed')], [0, undefined]);
  b.tab.tall = 900;
  b.back();
  assert.deepEqual([b.w.scrollY, b.trail.kept('feed')], [0, 21], 'waits for its content');
  b.tab.tall = 5000;
  b.w.grow();
  assert.equal(b.w.scrollY, 1800);
  b.go('#/');
  assert.equal(b.w.scrollY, 1800, 'closing a panel moves nothing');
  b.reload();
  b.w.grow();
  assert.equal(b.w.scrollY, 1800);
});

test('an address set by hand is a step too, and a missing one isn’t waited for', () => {
  const b = browser('#/');
  b.w.location.hash = '/site/a/traffic';
  assert.equal(b.link(), 'Home #/');
  b.tab.steps.shift(); // the browser forgot the first
  b.tab.at -= 1;
  b.follow();
  b.w.later.splice(0).forEach((f) => f());
  assert.equal(b.seen(), '#/');
});

test('the way back says which day, or what an item calls itself', () => {
  const b = browser('#/site/a?day=2026-12-03');
  b.go('#/site/a/pages?article=%2Fx');
  assert.equal(b.link(), 'Trends · 3 Dec #/site/a?day=2026-12-03');
  b.go('#/site/a/traffic?panel=day%3A2026-12-04', '#/posts/9');
  assert.equal(b.link(), 'Traffic · 4 Dec #/site/a/traffic?panel=day%3A2026-12-04');
  b.trail.call('A launch post');
  b.go('#/site/a/databases');
  assert.equal(b.link(), 'A launch post #/posts/9');
  b.go('#/site/a/databases?item=7', '#/site/a/databases?query=7');
  assert.equal(b.link(), 'Database #/site/a/databases?item=7');
});

test('every page but Home, Trends and Sources has a way back, by name', () => {
  for (const v of ['#/', '#/site/a/home', '#/feed?of=product%3Ax', '#/site/a', '#/timeline', '#/jobs', '#/site/a/jobs']) assert.ok(pageOf(v).top, v);
  for (const v of ['#/inbox', '#/live', '#/account', '#/docs', '#/site/a/setup', '#/site/a/raw', '#/site/a/jobs?new=1', '#/site/a/github']) assert.ok(!pageOf(v).top, v);
  assert.deepEqual(['#/account?tab=integrations', '#/account?tab=sites&edit=a', '#/account?i=vercel', '#/site/a/github?repo=o%2Fr', '#/databases?query=any', '#/docs', '#/site/a/pages?tab=health', '#/site/a/pages?article=%2Fx'].map((h) => nameOf(pageOf(h), SITES)),
    ['Connections', 'Site A settings', 'Vercel', 'r', 'Run a query', 'Docs', 'Health', '/x']);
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
