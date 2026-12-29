// The graph on Trends: one smooth line you can touch. Slide sideways and the number above follows;
// let go and that day stays picked. Up and down still scrolls the page.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { curve, sample } from '@shared/graph.js';
import { useSpring } from './motion.jsx';
import { beside } from './trends.js';

const BEND = 90; // points a changing line is drawn with
const LABELS = 38; // room on the right for the numbers
const PAD = 10; // so the dot is never cut off at the top
const f = (n) => +n.toFixed(1);

function useWidth(ref) {
  const [w, set] = useState(() => Math.min(innerWidth, 480) - 40);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => set(Math.round(e.contentRect.width)));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return w;
}

// `values` with null where nothing was reported, `at` the picked one, `rings` where you did something,
// `name` what you did on the picked day. `onPick(i, done)`: not done while the finger is still down.
export function TrendLine({ values, scale, labels, dates, at, rings = [], name = '', label, sayDay, onPick }) {
  const box = useRef(null);
  const touch = useRef(null);
  const width = useWidth(box) - LABELS;
  const height = innerHeight < 720 ? 104 : 124;
  const n = values.length - 1;
  const x = (i) => 2 + (i * (width - 4)) / Math.max(1, n);
  const y = (v) => PAD + height - ((v - scale[0]) / (scale[2] - scale[0])) * height;
  const known = values.map((v, i) => [i, v]).filter(([, v]) => v !== null);
  const points = known.map(([i, v]) => [x(i), y(v)]);
  const spot = values[at] === null || values[at] === undefined ? null : [x(at), y(values[at])];
  const [shape, settled] = useSpring(points.length > 1 ? sample(points, BEND).flat() : [0, 0]);
  const [dot] = useSpring(spot || points.at(-1) || [0, 0], { speed: touch.current?.on ? 40 : 14 });
  const bent = settled ? points : Array.from({ length: shape.length / 2 }, (_, i) => [shape[i * 2], shape[i * 2 + 1]]);
  // About seven points a letter; a long name is cut at a word.
  const room = Math.floor(width / 7);
  const title = name.length > room ? `${name.slice(0, room - 1).replace(/\s+\S*$/, '')}…` : name;
  const words = name && spot && beside(points, known.findIndex(([i]) => i === at), title.length * 7, { right: width + 10, bottom: PAD + height });

  const pick = (i, done) => onPick(known.reduce((best, [k]) => (Math.abs(k - i) < Math.abs(best - i) ? k : best), known[0][0]), done);
  const under = (e) => ((e.clientX - box.current.getBoundingClientRect().left - 2) / (width - 4)) * n;
  const down = (e) => { touch.current = { x: e.clientX, on: false }; };
  const move = (e) => {
    const t = touch.current;
    if (!t) return;
    if (!t.on && Math.abs(e.clientX - t.x) < 5) return;
    if (!t.on) { t.on = true; box.current.setPointerCapture?.(e.pointerId); }
    pick(under(e), false);
  };
  // A tap picks its day too. Taken over by a scroll, nothing changes.
  const up = (e) => { if (touch.current) pick(under(e), true); touch.current = null; };
  const cancel = () => { const was = touch.current; touch.current = null; if (was?.on) pick(at, true); };
  const key = (e) => {
    const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: n }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    // Past a gap to the next day that has a number.
    const next = known.map(([i]) => i).filter((i) => (to < at ? i <= to : i >= to));
    if (next.length) onPick(to < at ? next.at(-1) : next[0], true);
  };
  const slider = onPick && known.length > 1 ? { role: 'slider', tabIndex: 0, 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': n, 'aria-valuenow': at, 'aria-valuetext': sayDay, onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: cancel, onKeyDown: key } : { role: 'img', 'aria-label': label };
  return (
    <div ref={box} class="t-graph" style={{ height: `${height + 48}px` }} {...slider}>
      <svg aria-hidden="true" width={width} height={height + PAD * 2} fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
        {scale.map((v) => <path key={v} class="t-rule" d={`M0 ${f(y(v))}H${width}`} />)}
        <path class="t-path" d={curve(bent)} stroke-width="3" />
        {settled && rings.filter((i) => i !== at && values[i] !== null).map((i) => <circle key={i} class="t-ring" cx={f(x(i))} cy={f(y(values[i]))} r="4.500" stroke-width="2.200" />)}
        {spot && <circle class="t-dot" cx={f(dot[0])} cy={f(dot[1])} r="7" />}
        {words && <text class="t-words" x={f(words.x)} y={f(words.y)} text-anchor="middle">{title}</text>}
      </svg>
      <div aria-hidden="true">
        {scale.map((v, i) => <span key={i} class="t-mark" style={{ top: `${f(y(v) - 8)}px`, right: 0 }}>{labels[i]}</span>)}
        {dates.map(({ i, text }) => <span key={i} class="t-mark" style={{ top: `${height + PAD + 14}px`, left: `${f(x(i))}px`, transform: `translateX(${i === 0 ? '-2px' : i === n ? '-100%' : '-50%'})` }}>{text}</span>)}
      </div>
    </div>
  );
}
