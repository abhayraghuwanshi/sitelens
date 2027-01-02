// Where you are. Home and Trends each have a stack: a root page, the pages opened from it, and a sheet
// on top. Nothing here draws (nav.jsx does); each step gives a new state (test/phone-nav.test.js).
// An entry is { page } or { sheet }, an id of its own, and whatever it was opened with.

export const start = (home, trends) => ({ tab: 'home', last: 2, home: [{ ...home, page: 'home', id: 1 }], timeline: [{ ...trends, page: 'trends', id: 2 }] });

// Home and Trends share the bar at the bottom. Any other page covers it.
export const covers = (e) => e.page !== 'home' && e.page !== 'trends';
export const isSetting = (e) => covers(e) && e.page !== 'deep';

const here = (s) => s[s.tab];
const put = (s, list) => ({ ...s, [s.tab]: list });

export const top = (s) => here(s).at(-1);
export const pagesOf = (s) => here(s).filter((e) => e.page);
export const pageOf = (s) => pagesOf(s).at(-1);
export const sheetOf = (s) => (top(s).sheet ? top(s) : null);
export const deep = (s) => here(s).length - 1; // how many times Back does something

export const push = (s, entry) => ({ ...put(s, [...here(s), { ...entry, id: s.last + 1 }]), last: s.last + 1 });
// One step, or as many as the browser went. Never past the root.
export const back = (s, steps = 1) => (deep(s) ? put(s, here(s).slice(0, Math.max(1, here(s).length - steps))) : s);
// In place of what only led here: Back skips it.
export const swap = (s, entry) => push(back(s), entry);
// Back to the nearest entry that may stay.
export function cut(s, stays) {
  const at = Math.max(0, here(s).findLastIndex(stays));
  return at === deep(s) ? s : put(s, here(s).slice(0, at + 1));
}
// The whole sheet, however many steps it has.
export const shut = (s) => cut(s, (e) => e.page);
export const root = (s) => back(s, deep(s));
export const turn = (s, tab) => ({ ...shut(s), tab });

// Home's product as a site of Trends, and back: one without a website is there under its own key, a repo isn't.
export const siteOf = (of, sites) => (of.startsWith('site:') ? of.slice(5) : sites.some((x) => x.id === of) ? of : 'all');
const productOf = (site, sites) => (site === 'all' ? '' : sites.some((x) => x.id === site && x.alone) ? site : `site:${site}`);
// To the other tab, about the same product. One that already is stays as it was, so a repo on Home does too.
export function cross(s, tab, sites) {
  const from = pagesOf(s).findLast((e) => !covers(e));
  const next = turn(s, tab);
  const to = pageOf(next);
  if (!from || tab === s.tab || covers(to)) return next;
  const site = from.page === 'home' ? siteOf(from.of, sites) : from.site;
  if (site === (to.page === 'home' ? siteOf(to.of, sites) : to.site)) return next;
  return set(next, to.page === 'home' ? { of: productOf(site, sites) } : { site });
}

export const edit = (s, fn) => ({ ...s, home: s.home.map(fn), timeline: s.timeline.map(fn) });
// Other choices on a page, the one on screen unless told which.
export const set = (s, patch, id = pageOf(s).id) => edit(s, (e) => (e.id === id ? { ...e, ...patch } : e));
// An answer that comes after you left its page moves nothing.
export const stillOn = (id, change) => (s) => (top(s).id === id ? change(s) : s);

// One gesture is one step. A tap that starts before the last move has settled was the end of a double tap
// on what made it, not a choice of what is under the finger now.
export const SETTLE = 350; // about as long as a page slides
export function settling() {
  let until = 0;
  let early = false;
  return {
    moved(now) { until = now + SETTLE; },
    down(now) { early = now < until; return early; },
    // `pressed`: by a finger, so by when it went down. Keys and screen readers only click.
    click(now, pressed) { return now < until || (pressed && early); },
  };
}

// Keeps the browser's history as deep as the stack, so its own Back button closes one thing at a time.
// The root is step 0, the page's own entry: Back from there leaves, as on any website.
export function trail(history, pop) {
  let at = history.state?.kauzl ?? 0; // more than 0 after a reload further in
  let want = 0;
  let going = false; // our own go() is on its way
  const even = () => {
    if (going) return;
    while (at < want) { at += 1; history.pushState({ kauzl: at }, ''); }
    if (at > want) { going = true; history.go(want - at); }
  };
  return {
    to(depth) { want = depth; even(); },
    moved(state) {
      const steps = at - (state?.kauzl ?? 0);
      const ours = going;
      at -= steps;
      going = false;
      if (!ours && steps > 0) pop(steps);
      even();
    },
  };
}
