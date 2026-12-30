// A sign-in that has left for the other service and hasn't come back yet. Kept in the store, not in
// memory: the server restarts with every deploy, and that mustn't break a sign-in somebody is in the middle of.

import { randomBytes } from 'node:crypto';

const MOST = 20; // anyone can press Connect and never come back

export function createStartedSignIns(store, now = Date.now) {
  return {
    // → the state to send along, which works once.
    async add(what, minutes) {
      const state = randomBytes(18).toString('base64url');
      await store.update((s) => {
        const open = Object.entries(s.startedSignIns || {}).filter(([, x]) => x.expires >= now());
        s.startedSignIns = Object.fromEntries([...open.slice(1 - MOST), [state, { ...what, expires: now() + minutes * 60_000 }]]);
      });
      return state;
    },
    // What was kept with it, or null when it's unknown, used or too old.
    async take(state) {
      if (!Object.hasOwn((await store.get()).startedSignIns || {}, String(state))) return null;
      let what = null;
      await store.update((s) => {
        what = s.startedSignIns?.[state] || null;
        if (what) delete s.startedSignIns[state];
      });
      return what && what.expires >= now() ? what : null;
    },
  };
}
