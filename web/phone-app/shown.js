// Pages you came from stay as you left them, out of sight. Whether this one is on screen now.
import { createContext } from 'preact';
import { useContext, useEffect, useRef } from 'preact/hooks';

export const Shown = createContext(true);

// Runs when you come back to a page, not when it first opens.
export function useComeBack(fn) {
  const on = useContext(Shown);
  const was = useRef(on);
  useEffect(() => {
    const came = on && !was.current;
    was.current = on;
    if (came) fn();
  }, [on]);
  return on;
}
