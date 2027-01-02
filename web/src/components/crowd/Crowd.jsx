// The people (or the one thing) on a card, on the phone's Home and in the web's feed. See crowd.js for who stands where.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { LAYERS, drawn, layout } from './crowd.js';
import './crowd.css';

// Cards are all as wide as each other, so the next one starts with the width of the last.
let lastWidth = 0;
// Pictures that have already come in: coming back to Home doesn't play them again.
const met = new Set();

function useWidth(ref, fixed) {
  const [width, set] = useState(() => fixed || lastWidth || Math.min(innerWidth, 480) - 40);
  useLayoutEffect(() => {
    if (fixed) return undefined;
    const take = (w) => { if (w > 0) set(lastWidth = Math.floor(w)); };
    take(ref.current.getBoundingClientRect().width);
    const watch = new ResizeObserver(([e]) => take(e.contentRect.width));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, []);
  return width;
}

// True from the first time it is on screen.
function useMet(ref, key) {
  const [seen, set] = useState(() => met.has(key));
  useEffect(() => {
    if (seen) return undefined;
    const watch = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      met.add(key);
      set(true);
      watch.disconnect();
    }, { threshold: 0.15 });
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [seen]);
  return seen;
}

const Parts = ({ layers, not }) => LAYERS.map((k) => k !== not && layers[k] && <path key={k} class={`crowd-${k}`} d={layers[k]} />);

// One after another, each with a shadow that grows from their feet. All shadows lie under everybody.
// While the app opens they wait for the owl to leave.
function OneByOne({ each }) {
  const wait = document.getElementById('splash') ? 420 : 0;
  const turn = (x, y, i) => ({ transformOrigin: `${x}px ${y}px`, animationDelay: `${wait + i * 70}ms` });
  return [
    ...each.map(({ x, y, layers }, i) => <path key={`s${i}`} class="crowd-shadow crowd-falls" style={turn(x, y, i)} d={layers.shadow} />),
    ...each.map(({ x, y, layers }, i) => <g key={`p${i}`} class="crowd-comes" style={turn(x, y, i)}><Parts layers={layers} not="shadow" /></g>),
  ];
}

function Drawing({ art, artKey, alone, label }) {
  const box = useRef(null);
  const width = useWidth(box, alone ? 320 : 0); // somebody alone is as wide as they are drawn
  const [before] = useState(() => met.has(artKey));
  const seen = useMet(box, artKey);
  // The same element back means Preact has nothing to compare, however often the page draws.
  return useMemo(() => {
    const { one, layers, each, ...size } = layout(art, width);
    const name = label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' };
    return (
      <div ref={box} class={`crowd${one ? ' crowd-one' : ''}${before ? ' crowd-on' : seen ? ' crowd-on crowd-in' : ''}`} {...name}>
        <svg aria-hidden="true" width={size.width} height={size.height}>
          {each.length ? <OneByOne each={each} /> : <g class="crowd-comes"><Parts layers={layers} /></g>}
        </svg>
      </div>
    );
  }, [artKey, width, seen, label]);
}

// `art` as the server sends it. Anything it can't draw is nothing at all, not an empty space.
export function Crowd({ art, label = '' }) {
  const key = JSON.stringify(art);
  const n = drawn(art);
  return n ? <Drawing key={key} art={art} artKey={key} alone={n === 1} label={label} /> : null;
}
