// Draws the stack (stack.js). Every page you can go back to stays on the page as you left it, scroll
// and all; a new one slides in over it, and slides away again on Back or under your finger.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { EASE, still } from './motion.jsx';
import { Shown } from './shown.js';
import { back, covers, deep, pageOf, pagesOf, settling, sheetOf, top, trail } from './stack.js';
import { direction, EDGE, landing, speed } from './swipe.js';

const PUSH = 380;
const POP = 260;
const viewOf = (id) => document.getElementById(`view-${id}`);

export function useNav(first) {
  const [nav, draw] = useState(first);
  const now = useRef(nav);
  const left = useRef(new Map()); // page id: how far down it was, and what you tapped
  const [slide, setSlide] = useState(null); // { way, other }: the second page on screen while one moves
  const steps = useRef(null);
  const [taps] = useState(settling);

  // `change`: one of the steps in stack.js. `quick`: a finger already moved the page.
  const go = useCallback((change, quick = false) => {
    const was = now.current;
    const next = change(was);
    if (next === was) return;
    const [a, b] = [pageOf(was), pageOf(next)];
    now.current = next;
    if (top(was).id !== top(next).id) taps.moved(performance.now());
    if (a.id !== b.id) {
      left.current.set(a.id, { y: scrollY, on: document.activeElement });
      // News that came in above may have moved the other one.
      // One that is about another product now starts at its top.
      const same = [...was.home, ...was.timeline].includes(b);
      if (viewOf(b.id)) left.current.set(b.id, { ...left.current.get(b.id), y: same ? viewOf(b.id).scrollTop : 0 });
      const way = pagesOf(was).some((e) => e.id === b.id) ? 'pop' : 'push';
      setSlide(quick || was.tab !== next.tab || still() ? null : { way, other: a });
    }
    draw(next);
    steps.current?.to(deep(next));
  }, []);

  useEffect(() => {
    history.scrollRestoration = 'manual';
    steps.current = trail(history, (n) => go((s) => back(s, n)));
    steps.current.to(deep(now.current));
    const moved = (e) => steps.current.moved(e.state);
    addEventListener('popstate', moved);
    return () => removeEventListener('popstate', moved);
  }, []);

  useEffect(() => {
    if (!slide || slide.way === 'drag') return undefined;
    const id = setTimeout(() => setSlide(null), slide.way === 'push' ? PUSH : POP);
    return () => clearTimeout(id);
  }, [slide]);

  // Before anything is drawn, so a page never jumps to its place.
  const page = pageOf(nav);
  const last = useRef(page.id);
  useLayoutEffect(() => {
    if (last.current === page.id) return;
    const old = viewOf(last.current);
    if (old) old.scrollTop = left.current.get(last.current).y;
    last.current = page.id;
    const { y = 0, on } = left.current.get(page.id) || {};
    scrollTo(0, y);
    if (on?.isConnected && on.matches('button, a')) on.focus({ preventScroll: true });
  }, [page.id]);

  const root = useRef(null);
  useEdge({ root, now, go, setSlide });
  // Heard before any button or graph. Scrolling and typing go on as ever.
  useEffect(() => {
    const down = (e) => { if (taps.down(e.timeStamp)) e.stopPropagation(); };
    const click = (e) => { if (taps.click(e.timeStamp, e.detail > 0)) { e.stopPropagation(); e.preventDefault(); } };
    const el = root.current;
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('click', click, true);
    return () => { el.removeEventListener('pointerdown', down, true); el.removeEventListener('click', click, true); };
  }, []);

  return { nav, page, sheet: sheetOf(nav), go, root, slide };
}

// Every page that was opened and is still in a stack, with `draw(entry)` inside. The other tab's root
// waits until you first go there.
export function Views({ nav, slide, draw }) {
  const page = pageOf(nav);
  const seen = useRef(new Set());
  seen.current.add(page.id);
  const other = slide?.other;
  const all = ['home', 'timeline'].flatMap((tab) => {
    const pages = nav[tab].filter((e) => e.page && seen.current.has(e.id));
    return tab === nav.tab && other && !pages.some((e) => e.id === other.id) ? [...pages, other] : pages;
  });
  return all.map((e) => {
    const on = e.id === page.id;
    const moves = on || e.id === other?.id;
    return (
      <div key={e.id} id={`view-${e.id}`} inert={!on} class={['view', !on && 'view-off', !on && moves && 'view-seen', slide?.way === 'push' && on && 'view-push', slide?.way === 'pop' && !on && moves && 'view-pop'].filter(Boolean).join(' ')} style={{ zIndex: moves ? levelOf(e, page, slide) : undefined }}>
        <Shown.Provider value={on}>{draw(e)}</Shown.Provider>
      </div>
    );
  });
}

// The bar is at 3. Of two pages on screen the moving one is above, and the bar is over both unless that one covers it.
function levelOf(e, page, slide) {
  if (!slide) return covers(e) ? 4 : undefined;
  const upper = slide.way === 'pop' ? slide.other : page;
  if (e.id === upper.id) return covers(e) ? 5 : 1;
  return covers(e) && covers(upper) ? 4 : 0;
}

// From the left edge back, as anywhere on an iPhone: the page follows the finger, with the one before
// it underneath. A sheet just closes.
function useEdge({ root, now, go, setSlide }) {
  useEffect(() => {
    const el = root.current;
    let t = null; // the touch being followed
    let busy = false;
    const start = (e) => {
      const p = e.touches[0];
      const x = p.clientX - el.getBoundingClientRect().left;
      // A graph reads its days under the finger.
      const ours = !busy && e.touches.length === 1 && x < EDGE && deep(now.current) > 0 && !e.target.closest('.t-graph');
      t = ours ? { x: p.clientX, y: p.clientY, dx: 0, axis: '', trail: [], id: pageOf(now.current).id, sheet: Boolean(sheetOf(now.current)) } : null;
    };
    const move = (e) => {
      if (!t) return;
      const p = e.touches[0];
      const dx = p.clientX - t.x;
      const dy = p.clientY - t.y;
      // Before a row under the finger starts to scroll.
      if (e.cancelable && (t.axis || dx > Math.abs(dy))) e.preventDefault();
      if (!t.axis) {
        t.axis = direction(dx, dy);
        if (t.axis === 'y' || dx < 0) { t = null; return; }
        if (!t.axis) return;
        t.x = p.clientX; // from where the finger is now, so the page doesn't jump
        if (!t.sheet) setSlide({ way: 'drag', other: pagesOf(now.current).at(-2) });
      }
      t.trail.push([e.timeStamp, p.clientX]);
      if (t.trail.length > 6) t.trail.shift();
      t.dx = Math.max(0, p.clientX - t.x);
      if (!t.sheet) viewOf(t.id).style.transform = `translateX(${t.dx}px)`;
    };
    const end = async (e) => {
      const s = t;
      t = null;
      if (s?.axis !== 'x') return;
      const width = el.clientWidth;
      const v = speed(s.trail, e.timeStamp);
      const leaves = e.type !== 'touchcancel' && landing({ dx: s.dx, v, width }) === -1;
      if (s.sheet) { if (leaves) go(back); return; }
      const view = viewOf(s.id);
      if (view && !still()) {
        busy = true;
        const ms = leaves ? Math.max(110, Math.min(240, (width - s.dx) / Math.max(1.4, Math.abs(v)))) : 320;
        const to = view.animate([{ transform: `translateX(${s.dx}px)` }, { transform: leaves ? `translateX(${width}px)` : 'none' }], { duration: ms, easing: leaves ? 'ease-out' : EASE, fill: 'forwards' });
        view.style.transform = '';
        await new Promise((done) => { setTimeout(done, ms); });
        busy = false;
        // The page that left goes with its animation.
        if (!leaves) to.cancel();
      } else if (view) view.style.transform = '';
      // Not if the Back button was quicker.
      if (leaves && pageOf(now.current).id === s.id) go(back, true);
      else setSlide((x) => (x?.way === 'drag' ? null : x));
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);
}
