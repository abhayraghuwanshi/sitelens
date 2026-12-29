// Swiping sideways between numbers. The page follows the finger from the first
// moment, and the white pill at the top travels with it.
import { useEffect, useRef, useState } from 'preact/hooks';
import { EASE, still } from './motion.jsx';
import { direction, landing } from './swipe.js';

// `tabs` are ids in order, `on` the chosen one. Returns refs for the whole screen and the part that moves,
// and `turn`, a new key for each page swiped in: it arrives as itself, not changing out of the last one.
export function usePager({ tabs, on, pick }) {
  const root = useRef(null);
  const page = useRef(null);
  const [turn, setTurn] = useState(0);
  const now = useRef(null);
  now.current = { at: tabs.indexOf(on), tabs, pick };

  useEffect(() => {
    const el = root.current;
    let t = null; // the touch being followed
    let leaving = false;
    let moving = null; // the animation bringing a page in or back

    const next = (way) => now.current.tabs[now.current.at + way];
    // The pill, part of the way to the tab beside it.
    const pill = (part, glide = false) => {
      const row = el.querySelector('.names');
      const slide = row?.querySelector('.slide');
      const buttons = row ? [...row.querySelectorAll('button')] : [];
      const a = buttons[now.current.at];
      const b = buttons[now.current.at + Math.sign(part)] || a;
      if (!slide || !a) return;
      const p = Math.min(1, Math.abs(part));
      slide.classList.toggle('ready', glide);
      slide.style.width = `${a.offsetWidth + (b.offsetWidth - a.offsetWidth) * p}px`;
      slide.style.transform = `translateX(${a.offsetLeft + (b.offsetLeft - a.offsetLeft) * p}px)`;
    };
    const place = (x) => { page.current.style.transform = x ? `translateX(${x}px)` : ''; };

    const start = (e) => {
      if (leaving) return;
      const p = e.touches[0];
      // Two fingers, the screen's very edge (Safari's back), rows that scroll sideways themselves and a graph in the feed
      // (sliding reads its days) are not ours, nor is anything that opened on top.
      const ours = e.touches.length === 1 && p.clientX > 12 && p.clientX < innerWidth - 12 && !e.target.closest('.names, .looks, .people, .pc-line, .t-graph, .t-deep, .cover');
      t = ours ? { x: p.clientX, y: p.clientY, dx: 0, axis: '', trail: [], target: e.target } : null;
    };
    const move = (e) => {
      if (!t) return;
      const p = e.touches[0];
      const dx = p.clientX - t.x;
      if (!t.axis) {
        // A held finger is reading the graph.
        if (t.target.closest('.line[data-reading]')) { t = null; return; }
        t.axis = direction(dx, p.clientY - t.y);
        if (t.axis === 'y') { t = null; return; }
        if (!t.axis) return;
        moving?.cancel();
        // Starts from where the finger is now, so the page doesn't jump.
        t.x = p.clientX;
        t.trail.push([e.timeStamp, p.clientX]);
        return;
      }
      if (e.cancelable) e.preventDefault();
      t.trail.push([e.timeStamp, p.clientX]);
      if (t.trail.length > 6) t.trail.shift();
      // Past the first or last tab it pulls back.
      t.dx = next(dx < 0 ? 1 : -1) ? dx : dx * 0.22;
      place(t.dx);
      pill(next(dx < 0 ? 1 : -1) ? -t.dx / el.clientWidth : 0);
    };
    const back = (from) => {
      pill(0, true);
      place(0);
      if (from && !still()) moving = page.current.animate([{ transform: `translateX(${from}px)` }, { transform: 'none' }], { duration: 320, easing: EASE });
    };
    const end = async (e) => {
      const s = t;
      t = null;
      if (!s || s.axis !== 'x') return;
      const width = el.clientWidth;
      const first = s.trail.find(([at]) => e.timeStamp - at < 100) || s.trail.at(-1);
      const last = s.trail.at(-1);
      const v = last[0] > first[0] ? (last[1] - first[1]) / (last[0] - first[0]) : 0;
      const way = e.type === 'touchcancel' ? 0 : landing({ dx: s.dx, v, width });
      const to = way && next(way);
      if (!to) return back(s.dx);
      if (still()) { place(0); now.current.pick(to); return undefined; }
      leaving = true;
      pill(way, true);
      // It carries on at the finger's speed.
      const ms = Math.max(110, Math.min(200, (width - Math.abs(s.dx)) / Math.max(1.6, Math.abs(v))));
      const out = page.current.animate([{ transform: `translateX(${s.dx}px)`, opacity: 1 }, { transform: `translateX(${-way * width}px)`, opacity: 0.2 }], { duration: ms, easing: 'ease-out', fill: 'forwards' });
      await out.finished.catch(() => {});
      leaving = false;
      if (!page.current) return undefined;
      setTurn((n) => n + 1);
      now.current.pick(to);
      // Two frames: the next number is on the page before it shows.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!page.current) return;
        place(0);
        moving = page.current.animate([{ transform: `translateX(${way * width * 0.35}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 340, easing: EASE });
        out.cancel();
      }));
      return undefined;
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
  return { root, page, turn };
}
