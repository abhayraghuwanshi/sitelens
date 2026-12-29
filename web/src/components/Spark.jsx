import { curve } from '@shared/graph.js';
// A small line without axes: { points: [{ at, v }], max: the last `at` }. `top`: the value that
// reaches the top, when several are compared.
export function Spark({ line, top: shared = 0 }) {
  const pts = line?.points || [];
  if (pts.length < 3) return <span class="nx-num-line" />;
  const top = Math.max(1, shared, ...pts.map((p) => p.v));
  const xy = pts.map((p, i) => [(line.max ? p.at / line.max : i / (pts.length - 1)) * 100, 26 - (p.v / top) * 24]);
  return (
    <svg class="nx-num-line" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <path d={curve(xy)} fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}
