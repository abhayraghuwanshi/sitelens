import { useCallback, useEffect, useState } from 'preact/hooks';
import { api, onRefreshed } from '../src/api.js';

// Answers from the last few minutes, so going back to a number is instant. One less than a minute old
// isn't asked for again.
const recent = new Map();
const RECENT = 5 * 60_000;
const NEW = 60_000;
const known = (path) => { const hit = recent.get(path); return hit && Date.now() - hit.at < RECENT ? hit.data : null; };
// Asks early for a screen you may open next.
export const warm = (path) => { if (!known(path)) api.get(path).then((data) => recent.set(path, { data, at: Date.now() })).catch(() => {}); };

// For something about to be edited: the next screen waits for the answer of now.
export const forget = (path) => recent.delete(path);

// Loads a path. Until the answer is here, `data` is still the last one and `waiting` is true,
// so the screen changes from one thing to the next instead of going blank between them.
// Without a path it asks for nothing.
export function useData(path, { every = 0 } = {}) {
  const [state, setState] = useState(() => { const data = known(path); return { path: data ? path : '', data, error: null }; });
  // `again`: ask even though it's new, for a retry or a pull down.
  const load = useCallback((quiet, again = false) => {
    if (!path) return undefined;
    let live = true;
    const have = !quiet && known(path);
    if (have) setState({ path, data: have, error: null });
    if (have && !again && !every && Date.now() - recent.get(path).at < NEW) return undefined;
    api.get(path).then((data) => { recent.set(path, { data, at: Date.now() }); if (live) setState({ path, data, error: null }); })
      .catch((error) => live && setState((s) => ((quiet || have) && s.path === path && s.data ? s : { path, data: null, error })));
    return () => { live = false; };
  }, [path, every]);
  useEffect(() => load(false), [load]);
  useEffect(() => onRefreshed(() => load(true)), [load]);
  useEffect(() => {
    if (!every) return undefined;
    const tick = () => document.visibilityState === 'visible' && load(true);
    const id = setInterval(tick, every);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [load, every]);
  const here = state.path === path;
  // Already known: shown at once, not after one more draw of the last one.
  const ready = here ? null : known(path);
  if (ready) return { data: ready, of: path, waiting: false, error: null, retry: () => load(false, true) };
  return { data: state.data, of: state.path, waiting: !here, error: here ? state.error : null, retry: () => load(false, true) };
}
