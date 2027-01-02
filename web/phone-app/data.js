import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, onRefreshed } from '../src/api.js';
import { clear, drop, keeps, restore, save } from './saved.js';
import { useComeBack } from './shown.js';

// Answers so far, so going back to a number is instant. The numbers and the feed are also saved on
// the phone (saved.js): the last ones show at once, however old, with a note of when they're from
// while newer ones load. Anything else is used for a few minutes. One less than a minute old isn't
// asked for again.
const recent = new Map();
const RECENT = 5 * 60_000;
const NEW = 60_000;
const age = (path) => Date.now() - (recent.get(path)?.at ?? -Infinity);
const known = (path) => (recent.has(path) && (keeps(path) || age(path) < RECENT) ? recent.get(path).data : null);
function learn(path, data) {
  const at = Date.now();
  recent.set(path, { data, at });
  save(path, data, at);
}
export async function open() {
  for (const { path, data, at } of await restore()) recent.set(path, { data, at });
}
export function signOut() {
  recent.clear();
  return clear();
}

// One already on its way is shared, not asked for twice.
const coming = new Map();
function ask(path) {
  if (!coming.has(path)) coming.set(path, get(path).finally(() => coming.delete(path)));
  return coming.get(path);
}
// An answer that was on its way while you changed something is from before it.
const touched = new Map();
const changes = new Set();
async function get(path) {
  const from = Date.now();
  const data = await api.get(path);
  return touched.get(path) >= from && recent.has(path) ? recent.get(path).data : data;
}
// You changed something the app can show right away: every screen with this answer has it at once.
export function change(path, fn) {
  const was = recent.get(path)?.data;
  if (!was) return;
  touched.set(path, Date.now());
  learn(path, fn(was));
  changes.forEach((tellIt) => tellIt(path));
}
// Asks early for a screen you may open next.
export const warm = (path) => { if (!known(path) || (keeps(path) && age(path) >= RECENT)) ask(path).then((data) => learn(path, data)).catch(() => {}); };

// For something about to be edited: the next screen waits for the answer of now.
export const forget = (path) => { recent.delete(path); drop(path); };
// After an app is added or removed, every number and list may be another one.
export const forgetNumbers = () => { for (const path of [...recent.keys()]) if (path.startsWith('/phone')) forget(path); };

// The server didn't answer, or can't just now: what's saved still stands. Anything else it says
// (a site that's gone, say) is about the numbers themselves.
export const canWait = (error) => !error.status || error.status >= 500 || error.status === 429 || error.kind === 'auth';

// What's on screen and saved from earlier: { at, error }, the oldest first.
const showing = new Map();
const watchers = new Set();
const tell = () => watchers.forEach((fn) => fn());
export function useOld() {
  const [, draw] = useState(0);
  useEffect(() => { const fn = () => draw((n) => n + 1); watchers.add(fn); fn(); return () => watchers.delete(fn); }, []);
  const old = [...showing.values()].filter((s) => Date.now() - s.at >= RECENT).sort((a, b) => a.at - b.at);
  if (!old.length) return null;
  return { at: old[0].at, error: old.find((s) => s.error)?.error || null, retry: () => old.forEach((s) => s.retry()) };
}

// Loads a path. Until the answer is here, `data` is still the last one and `waiting` is true,
// so the screen changes from one thing to the next instead of going blank between them.
// Without a path it asks for nothing.
export function useData(path, { every = 0 } = {}) {
  const [state, setState] = useState(() => { const data = known(path); return { path: data ? path : '', data, error: null }; });
  const [missed, setMissed] = useState(null); // why the last try for newer ones failed
  // `again`: ask even though it's new, for a retry or a pull down.
  const load = useCallback((quiet, again = false) => {
    if (!path) return undefined;
    let live = true;
    const have = !quiet && known(path);
    setMissed(null);
    if (have) setState({ path, data: have, error: null });
    if (have && !again && !every && age(path) < NEW) return undefined;
    (again ? get(path) : ask(path)).then((data) => { learn(path, data); if (live) setState({ path, data, error: null }); })
      .catch((error) => {
        // Signed out, or the session ran out: the page is on its way to the sign-in.
        if (error.status === 401 && error.kind === 'login') signOut();
        const stands = canWait(error);
        if (!stands) forget(path);
        if (!live) return;
        setMissed(error);
        setState((s) => (stands && (quiet || have) && s.path === path && s.data ? s : { path, data: null, error }));
      });
    return () => { live = false; };
  }, [path, every]);
  useEffect(() => load(false), [load]);
  // Back on this page: what was changed or forgotten meanwhile, without going blank.
  const on = useComeBack(() => load(age(path) >= NEW));
  useEffect(() => onRefreshed(() => load(true)), [load]);
  useEffect(() => {
    const fn = (at) => { if (at === path) setState({ path, data: recent.get(path).data, error: null }); };
    changes.add(fn);
    return () => changes.delete(fn);
  }, [path]);
  useEffect(() => {
    if (!path || !on || (!every && !keeps(path))) return undefined;
    // Coming back to the app, or back online: newer ones, if these are from a while ago.
    const back = () => { if (document.visibilityState === 'visible' && (every || age(path) >= RECENT)) load(true); };
    const id = every && setInterval(back, every);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); };
  }, [load, every, on]);
  const here = state.path === path;
  // Already known: shown at once, not after one more draw of the last one.
  const ready = here ? null : known(path);
  const retry = () => load(false, true);
  const data = ready || state.data;
  useEffect(() => {
    if (!on || !path || !keeps(path) || !data || !(here || ready)) return undefined;
    const me = {};
    showing.set(me, { at: recent.get(path)?.at ?? Date.now(), error: missed, retry });
    tell();
    return () => { showing.delete(me); tell(); };
  }, [path, data, missed, on]);
  if (ready) return { data: ready, of: path, waiting: false, error: null, retry };
  return { data: state.data, of: state.path, waiting: !here, error: here ? state.error : null, retry };
}
