import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { nameOf, pageOf, parentOf } from './nav.js';

// Going from page to page, and back. The browser's own history is the only trail: "←", a panel's ✕, Escape,
// Cancel and Save go back through it, so they always agree with the browser's Back button.
//   go(href)      opens a page, item or panel as a new step. The same page looking different (its period, its
//                 sort) takes the present step's place, and an address with less open goes back to it.
//   goBack()      to the page before this one, or to the page this one belongs to when there is none.
//   finish(href)  a form is saved: its result takes the form's place.
//   redirect(href) this address is really that one.
// Each step has an id in history.state. What we know of it is in sessionStorage, so a reload keeps it:
//   { id, href, name: what it calls itself, y: how far down it was, kept: what was unfolded,
//     sheet: a sheet that isn't in the address, cut: nothing of ours before it }

const KEEP = 60; // steps
const tidy = (href) => {
  const [path, search = ''] = String(href).replace(/^#/, '').split('?');
  const q = new URLSearchParams(search).toString();
  return `#${path || '/'}${q ? `?${q}` : ''}`;
};

// ── The rules, on a list of steps and where you are in it ──

// How many steps back the nearest one is that `ok` says yes to, without leaving the page you're on. 0: none.
function onThisPage(list, at, ok) {
  const { key } = pageOf(list[at].href);
  for (let i = at; i > 0 && !list[i].cut; i--) {
    const before = pageOf(list[i - 1].href);
    if (before.key !== key) return 0;
    if (!list[i - 1].sheet && ok(before)) return at - i + 1;
  }
  return 0;
}

// What going to an address means from here: 'stay', 'push', 'replace', or how many steps back it is.
export function moveTo(list, at, href) {
  if (tidy(href) === list[at].href) return 'stay';
  const [from, to] = [pageOf(list[at].href), pageOf(href)];
  if (from.key !== to.key) return 'push';
  const has = (a, b) => b.open.every((x) => a.open.includes(x));
  if (has(from, to) && has(to, from)) return 'replace';
  // A whole day goes back to its calendar, whichever day that then has open.
  const calendar = from.open.includes('z=day') && !to.open.includes('z=day');
  const less = has(from, to);
  if (!less && !calendar) return 'push';
  return onThisPage(list, at, (x) => (calendar ? !x.open.includes('z=day') : has(x, to) && has(to, x))) || (less ? 'replace' : 'push');
}

// The page before this one: { back: steps, href }. `back` is 0 when it isn't in the history.
export function before(list, at, sites) {
  const now = pageOf(list[at].href);
  for (let i = at; i > 0 && !list[i].cut; i--) {
    if (!list[i - 1].sheet && pageOf(list[i - 1].href).key !== now.key) return { back: at - i + 1, href: list[i - 1].href };
  }
  return { back: 0, href: parentOf(now, sites) };
}

// Where a form's result goes: the page it was opened from when that's where the result is, else the form's
// own step (the first, when one form led to another). `over`: it takes that step's place.
export function resultOf(list, at, href) {
  const { key } = pageOf(href);
  let first = at;
  for (let i = at; i > 0 && !list[i].cut; i--) {
    const page = pageOf(list[i - 1].href);
    if (page.key === key) return { back: at - i + 1, over: false };
    if (!page.form) break;
    first = i - 1;
  }
  return { back: at - first, over: true };
}

// The browser is at `id` now (none on a new step): the list and where that is in it.
export function arrive(list, at, { id, href, fresh, load = false }) {
  const known = id ? list.findIndex((x) => x.id === id) : -1;
  if (known >= 0) return { list: list.map((x, i) => (i === known ? { ...x, href } : x)), at: known };
  if (!load && !id && list[at]?.href === href) return { list, at };
  const step = { id: id || fresh, href };
  // A page of ours that was opened again after another site, or in a new tab: what came before can't be counted.
  if (load || at < 0) return { list: [...list, { ...step, cut: true }].slice(-KEEP), at: Math.min(list.length, KEEP - 1) };
  // From before the steps we still know.
  if (id) return { list: [{ ...step, cut: true }, { ...list[0], cut: true }, ...list.slice(1)], at: 0 };
  const next = [...list.slice(0, at + 1), step].slice(-KEEP);
  return { list: next, at: next.length - 1 };
}

// ── The browser ──

export function createTrail(w) {
  const { history, location } = w;
  let list = [];
  let at = -1;
  let going = null; // on the way back: what to do on arrival
  let release = () => {}; // stops holding a page at its place

  const newId = () => Math.random().toString(36).slice(2, 10);
  const address = () => tidy(location.hash);
  const save = () => { try { w.sessionStorage.setItem('trail', JSON.stringify(list)); } catch { /* full or blocked: kept in memory */ } };
  const tell = () => w.dispatchEvent(new w.Event('hashchange'));
  const leaving = () => { if (list[at] && !list[at].sheet) list[at].y = Math.round(w.scrollY); };

  // Keeps the page at `y` while its content comes in, until you touch it.
  function hold(y) {
    release();
    if (!y) return w.scrollTo(0, 0);
    const root = w.document.getElementById('app');
    const put = () => { if (w.document.documentElement.scrollHeight - w.innerHeight >= y) w.scrollTo(0, y); };
    const watch = new w.ResizeObserver(put);
    const stops = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const timer = w.setTimeout(() => release(), 5000);
    release = () => {
      release = () => {};
      watch.disconnect();
      w.clearTimeout(timer);
      stops.forEach((k) => w.removeEventListener(k, release, true));
    };
    stops.forEach((k) => w.addEventListener(k, release, true));
    watch.observe(root);
    return undefined;
  }

  // Reads where the browser is.
  function look(load = false) {
    const was = list[at] && pageOf(list[at].href).key;
    const known = list.length && list[at]?.id === history.state?.step;
    if (!load && !known) leaving();
    const now = arrive(list, at, { id: history.state?.step, href: address(), fresh: newId(), load });
    const moved = load || now.at !== at || now.list.length !== list.length;
    ({ list, at } = now);
    if (history.state?.step !== list[at].id) history.replaceState({ step: list[at].id }, '');
    // A sheet that's no longer open is no place to be: the page under it is.
    if (moved && list[at].sheet) return history.back();
    save();
    if (moved && pageOf(list[at].href).key !== was) hold(list[at].y || 0);
    return undefined;
  }

  function push(href, more = {}) {
    leaving();
    const same = pageOf(list[at].href).key === pageOf(href).key;
    const step = { id: newId(), href: tidy(href), ...(same ? { y: list[at].y, kept: list[at].kept, name: list[at].name } : {}), ...more };
    list = [...list.slice(0, at + 1), step].slice(-KEEP);
    at = list.length - 1;
    history.pushState({ step: step.id }, '', step.href);
    save();
    if (!same) hold(0);
    if (!more.sheet) tell();
    return step.id;
  }

  function replace(href, more = {}) {
    const same = pageOf(list[at].href).key === pageOf(href).key;
    list[at] = { ...list[at], href: tidy(href), ...(same ? {} : { y: 0, kept: undefined, name: undefined }), ...more };
    history.replaceState({ step: list[at].id }, '', list[at].href);
    save();
    if (!same) hold(0);
    tell();
  }

  function travel(back, then = null) {
    leaving();
    const missed = list[at - back].href;
    going = { then, timer: w.setTimeout(() => { going = null; replace(missed); then?.(); }, 1000) }; // the browser had no such step
    history.go(-back);
  }
  function landed() {
    if (!going) return;
    const { then, timer } = going;
    going = null;
    w.clearTimeout(timer);
    then?.();
  }

  function go(href) {
    if (going) { going.then = () => go(href); return; }
    if (list[at].sheet) { fromSheet(href); return; }
    const how = moveTo(list, at, href);
    if (how === 'push') push(href);
    else if (how === 'replace') replace(href);
    else if (how !== 'stay') travel(how, () => go(href)); // it may look different now
  }

  // A page opened from a sheet takes the sheet's step. Changing how the page looks leaves the sheet
  // where it is, and the page under it gets the new address when it closes.
  function fromSheet(href) {
    const opens = moveTo(list, at, href) === 'push';
    if (tidy(href) !== list[at].href) replace(href, opens ? { sheet: false } : {});
  }

  function redirect(href) {
    if (going) { going.then = () => redirect(href); return; }
    if (tidy(href) === list[at].href) return;
    // The step before is that page already.
    if (at > 0 && !list[at].cut && !list[at].sheet && list[at - 1].href === tidy(href)) travel(1);
    else replace(href);
  }

  function goBack(parent) {
    if (going) return;
    const { back, href } = before(list, at);
    if (back) travel(back);
    else redirect(parent || href);
  }

  function finish(href) {
    const { back, over } = resultOf(list, at, href);
    const show = () => (over ? redirect(href) : go(href));
    if (back) travel(back, show);
    else show();
  }

  const openSheet = () => push(list[at].href, { sheet: true });
  const sheetOpen = (id) => list[at]?.id === id && Boolean(list[at].sheet);
  function closeSheet(id) {
    if (!sheetOpen(id) || going) return;
    const { href } = list[at];
    travel(1, () => go(href));
  }

  // Links in the app go through go(), so each is the right kind of step; opened in a new tab they're plain links.
  function onClick(e) {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a || (a.target && a.target !== '_self')) return;
    e.preventDefault();
    if (a.hasAttribute('data-back')) goBack(a.getAttribute('href'));
    else go(a.getAttribute('href'));
  }

  function start() {
    try { list = JSON.parse(w.sessionStorage.getItem('trail')) || []; } catch { list = []; }
    history.scrollRestoration = 'manual';
    w.addEventListener('popstate', () => { look(); landed(); });
    w.addEventListener('hashchange', () => look());
    w.addEventListener('pagehide', () => { leaving(); save(); });
    w.document.addEventListener('click', onClick);
    look(true);
  }

  // The "←" of the page you're on, or null where you start.
  function back(sites) {
    const now = pageOf(list[at].href);
    if (now.top) return null;
    const { back: steps, href } = before(list, at, sites);
    return { href, label: nameOf(pageOf(href), sites, now, steps ? list[at - steps].name : '') };
  }

  const call = (name) => { if (list[at] && name) { list[at].name = name; save(); } };
  const kept = (name) => list[at]?.kept?.[name];
  const keep = (name, value) => { if (list[at]) { list[at].kept = { ...list[at].kept, [name]: value }; save(); } };

  return { start, go, goBack, finish, redirect, back, openSheet, closeSheet, sheetOpen, call, kept, keep, steps: () => ({ list, at }) };
}

export const trail = typeof window === 'undefined' ? null : createTrail(window);
export const go = (href) => trail.go(href);
export const finish = (href) => trail.finish(href);
export const redirect = (href) => trail.redirect(href);
export const goBack = () => trail.goBack();

// An address that's really another one: shows nothing, and takes you there.
export function Redirect({ to }) {
  useLayoutEffect(() => { redirect(to); }, [to]);
  return null;
}

// An item's own name, for the "←" of the pages opened from it.
export function useName(name) {
  useEffect(() => trail.call(name), [name]);
}

// Something that opens over a page and isn't in its address: Back closes it.
export function useBackCloses(onClose, on = true) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!on) return undefined;
    const step = trail.openSheet();
    const onPop = () => { if (!trail.sheetOpen(step)) close.current(); };
    addEventListener('popstate', onPop);
    return () => {
      removeEventListener('popstate', onPop);
      trail.closeSheet(step); // closed by a tap: its step goes too, unless a page opened from it took it
    };
  }, [on]);
}

// State that's still there when you come back to the page: what was unfolded, how much was shown.
export function useKept(name, initial) {
  const [value, set] = useState(() => trail.kept(name) ?? initial);
  return [value, (next) => { trail.keep(name, next); set(next); }];
}
