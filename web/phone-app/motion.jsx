// How the app moves. One rule: something moves only to show what changed.
// Everything can be interrupted, and stands still for people who ask for less motion.
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const EASE = 'cubic-bezier(.32,.72,0,1)';

// A list of numbers that settles on its target like a weight on a soft spring, without a bounce.
// Give it a new target halfway and it carries on from where it is. Returns [values, settled].
export function useSpring(target, { speed = 11 } = {}) {
  const key = target.map((n) => n.toFixed(2)).join();
  const s = useRef(null);
  if (!s.current) s.current = { x: target, v: target.map(() => 0), key, done: true };
  const [, draw] = useState(0);
  useLayoutEffect(() => {
    const c = s.current;
    if (c.key === key && c.done) return undefined;
    const to = target;
    const end = () => { c.x = to; c.v = to.map(() => 0); c.done = true; };
    c.key = key;
    if (still() || c.x.length !== to.length) { end(); draw((n) => n + 1); return undefined; }
    c.done = false;
    const x0 = c.x;
    const v0 = c.v;
    let t0 = 0;
    let id = requestAnimationFrame(function step(now) {
      t0 ||= now - 16;
      const t = (now - t0) / 1000;
      // Close enough that nobody could see the rest.
      if (t > 0.05 && c.x.every((n, i) => Math.abs(n - to[i]) < 0.35 && Math.abs(c.v[i]) < 8)) end();
      else {
        const e = Math.exp(-speed * t);
        c.x = to.map((goal, i) => { const d = x0[i] - goal; return goal + (d + (v0[i] + speed * d) * t) * e; });
        c.v = to.map((goal, i) => { const d = x0[i] - goal; const k = v0[i] + speed * d; return (k - speed * (d + k * t)) * e; });
        id = requestAnimationFrame(step);
      }
      draw((n) => n + 1);
    });
    return () => cancelAnimationFrame(id);
  }, [key, speed]);
  return [s.current.x, s.current.done && s.current.key === key];
}

// Runs from 0 to 1 once, when `run` is true at the start.
export function useOnce(run, ms) {
  const [p, set] = useState(run && !still() ? 0 : 1);
  useEffect(() => {
    if (p === 1) return undefined;
    let t0 = 0;
    let id = requestAnimationFrame(function step(now) {
      t0 ||= now;
      const t = Math.min(1, (now - t0) / ms);
      set(t < 1 ? 0.5 - Math.cos(Math.PI * t) / 2 : 1);
      if (t < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, []);
  return p;
}

// Keeps something on screen while it leaves. '' = gone, 'in' or 'out' otherwise.
export function useLeaving(open, ms) {
  const [state, set] = useState(open ? 'in' : '');
  useEffect(() => {
    if (open) { set('in'); return undefined; }
    if (!state) return undefined;
    set('out');
    const id = setTimeout(() => set(''), still() ? 0 : ms);
    return () => clearTimeout(id);
  }, [open]);
  return state;
}

// A sheet, drawn as it was while it slides away. `on`: its entry in the stack, or nothing.
export function Leaving({ on, ms = 260, children }) {
  const is = useLeaving(Boolean(on), ms);
  const last = useRef(on);
  if (on) last.current = on;
  return is ? children(last.current, is) : null;
}

// The white pill behind the chosen button: it slides to the next one.
export function Slide({ on }) {
  const me = useRef(null);
  useLayoutEffect(() => {
    const el = me.current;
    const row = el.parentElement;
    const place = () => {
      const b = row.querySelector('[aria-pressed=true],[aria-current=page]');
      el.style.opacity = b ? 1 : 0;
      if (!b) return;
      el.style.width = `${b.offsetWidth}px`;
      el.style.transform = `translateX(${b.offsetLeft}px)`;
    };
    place();
    const ready = requestAnimationFrame(() => el.classList.add('ready'));
    const watch = new ResizeObserver(place);
    for (const b of row.querySelectorAll('button')) watch.observe(b);
    return () => { cancelAnimationFrame(ready); watch.disconnect(); };
  }, [on]);
  return <i ref={me} class="slide" aria-hidden="true" />;
}

// A number whose changed digits roll: up when it grew, down when it fell.
// Under a finger it follows at once instead.
export function Roll({ text, value, quick }) {
  const was = useRef({ text, value, turn: 0, old: text, up: true });
  const w = was.current;
  if (w.text !== text) Object.assign(w, { old: quick || w.quick ? text : w.text, up: (value ?? 0) >= (w.value ?? 0), turn: w.turn + 1, text, value });
  w.quick = quick;
  const now = [...text].reverse();
  const old = [...w.old].reverse();
  return (
    <b class="roll" aria-label={text}>
      {now.map((c, i) => {
        const moved = c !== old[i] && w.turn > 0 && w.old !== text;
        return (
          <span key={`${i}`} aria-hidden="true">
            <i key={moved ? `${w.turn}` : 'same'} class={moved ? (w.up ? 'roll-up' : 'roll-down') : ''} style={moved ? { animationDelay: `${(now.length - 1 - i) * 22}ms` } : undefined}>{c}</i>
            {moved && old[i] && <u key={`o${w.turn}`} class={w.up ? 'roll-off-up' : 'roll-off-down'}>{old[i]}</u>}
          </span>
        );
      }).reverse()}
    </b>
  );
}

// A list whose rows travel to their new place. A row that wasn't there fades in.
export function Rows({ items, id, row, className = '' }) {
  const list = useRef(null);
  const seen = useRef(null);
  useLayoutEffect(() => {
    const next = new Map([...list.current.children].map((li) => [li.dataset.id, li.offsetTop - list.current.offsetTop]));
    if (seen.current && !still()) {
      for (const li of list.current.children) {
        const from = seen.current.get(li.dataset.id);
        const to = next.get(li.dataset.id);
        if (from === undefined) li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 90, fill: 'backwards', easing: 'ease-out' });
        else if (from !== to) li.animate([{ transform: `translateY(${from - to}px)` }, { transform: 'none' }], { duration: 420, easing: EASE });
      }
    }
    seen.current = next;
  });
  return <ul ref={list} class={className}>{items.map((x, i) => <li key={id(x, i)} data-id={id(x, i)}>{row(x)}</li>)}</ul>;
}
