// What you typed in a sheet and didn't save, until the app closes. Opened again, it's still there.
import { useState } from 'preact/hooks';

const kept = new Map();
const open = (key, first) => { if (!kept.has(key)) kept.set(key, { value: first }); return kept.get(key); };

// Returns [value, change, done]. `change` also works after the sheet has closed.
export function useDraft(key, first) {
  const [it] = useState(() => open(key, first));
  const [, draw] = useState(0);
  it.draw = draw; // the one on screen
  const change = (patch) => { it.value = { ...it.value, ...(typeof patch === 'function' ? patch(it.value) : patch) }; it.draw((n) => n + 1); };
  return [it.value, change, () => kept.delete(key)];
}
