import { bridged, curve } from '@shared/graph.js';
import { useState } from 'preact/hooks';
import { useElementWidth } from '../hooks.js';
import { placeAnnotations, kindColor } from './annotations.js';
import { fitted, niceMax } from './scale.js';

export { kindColor, niceMax };

// Line chart with a crosshair tooltip. One y-axis only. By default series[0] is
// the primary (solid, accent) and later series are comparisons (dashed, muted);
// series that set `color` are drawn solid in that color (categorical mode).
// series: [{ label, values: number[], color? }], labels: string[] (x categories)
// annotations (optional): [{ date: 'YYYY-MM-DD', label, kind, url? }] drawn as
// vertical markers at the matching entry of `dates` (aligned with labels;
// 'YYYY-MM-DD', 'YYYYMMDD' or 'YYYYMMDDHH' — hourly charts mark the day's first hour).
// bars="auto": one series that is zero on most days is drawn as a bar per day, since a
// line through a few deploys or pull requests only draws spikes.
// bridge: for a count of what there is: days without a number are crossed with a faint dashed line.
// onSelect (optional): called with the hovered index on click, e.g. to explain that day.
// onRange (optional): called with (from, to) indexes when the pointer drags across
// days; `selected` ([from, to]) shades a stretch that's open. With onSelect, the
// chart takes focus and ← → move between days, Enter opens one.
export function LineChart({ series, labels, height = 240, format = String, area = true, bars = '', tooltipTitle, annotations = [], dates = [], onSelect, onRange, selected, hint, fit = false, bridge = false }) {
  const [ref, width] = useElementWidth();
  const [hover, setHover] = useState(null);
  const [drag, setDrag] = useState(null); // [start, current] while the pointer is down
  const pad = { top: 12, right: 12, bottom: 26, left: 44 };
  const w = Math.max(0, width - pad.left - pad.right);
  const h = height - pad.top - pad.bottom;
  const n = labels.length;
  const finite = series.flatMap((s) => s.values.filter(Number.isFinite));
  // Whole counts reach at least 1; money under a dollar gets its own scale.
  const top = Math.max(0, ...finite);
  const peak = top === 0 || finite.every(Number.isInteger) ? Math.max(1, top) : top;
  // Small whole-number data (daily installs…) gets whole-number gridlines, never 1.25 rounded to "1".
  const integral = finite.every(Number.isInteger) && peak <= 10;
  // `fit`: a total that only creeps up gets a scale around it, so the line shows how it moved.
  const near = fit ? fitted(finite) : null;
  const min = near ? near.min : 0;
  const max = near ? near.max : integral ? (peak <= 4 ? 4 : peak <= 6 ? 6 : peak <= 8 ? 8 : 10) : niceMax(peak);
  const x = (i) => (n <= 1 ? w / 2 : (i / (n - 1)) * w);
  const y = (v) => h - ((v - min) / (max - min)) * h;
  const ticks = near ? near.ticks : integral
    ? Array.from({ length: max / (max <= 6 ? 1 : 2) + 1 }, (_, i) => i * (max <= 6 ? 1 : 2))
    // Counts get whole numbers up the side: 10, 20, 30, not 12.5 rounded to 13.
    : (finite.every(Number.isInteger) && max % 4 && max % 5 === 0 ? [0, 0.2, 0.4, 0.6, 0.8, 1] : [0, 0.25, 0.5, 0.75, 1]).map((t) => t * max);
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(w / 72))));
  const markers = placeAnnotations(annotations, dates);
  const hoverNotes = hover === null ? [] : markers.find((m) => m.i === hover)?.items || [];

  // One smooth line per run of known days, so a gap is neither crossed nor shaded.
  const runsOf = (values) => {
    const runs = [];
    values.forEach((v, i) => {
      if (!Number.isFinite(v)) return;
      if (!(i > 0 && Number.isFinite(values[i - 1]))) runs.push([]);
      runs.at(-1).push([x(i), y(v)]);
    });
    return runs;
  };
  const across = (values) => { const at = values.flatMap((v, i) => (Number.isFinite(v) ? [i] : [])); return bridged(at.map((i) => [x(i), y(values[i])]), (k) => at[k + 1] - at[k] === 1); };
  const line = (values) => runsOf(values).filter((run) => run.length > 1).map(curve).join('');
  const shadeUnder = (values) => runsOf(values).filter((run) => run.length > 1).map((run) => `${curve(run)}L${run.at(-1)[0]} ${h}L${run[0][0]} ${h}Z`).join('');

  const indexAt = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left - pad.left;
    return Math.max(0, Math.min(n - 1, Math.round(n <= 1 ? 0 : (px / w) * (n - 1))));
  };
  function onMove(event) {
    const i = indexAt(event);
    setHover(i);
    if (drag) setDrag([drag[0], i]);
  }
  function onDown(event) {
    if (!onRange || event.button > 0) return;
    const i = indexAt(event);
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDrag([i, i]);
  }
  function onUp(event) {
    const i = indexAt(event);
    if (drag && onRange && drag[0] !== i) onRange(Math.min(drag[0], i), Math.max(drag[0], i));
    else if (onSelect) onSelect(i);
    setDrag(null);
  }
  function onKey(event) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      setHover((h) => Math.max(0, Math.min(n - 1, h === null ? n - 1 : h + (event.key === 'ArrowLeft' ? -1 : 1))));
    } else if (event.key === 'Enter' && hover !== null && onSelect) {
      event.preventDefault();
      onSelect(hover);
    } else if (event.key === 'Escape') setHover(null);
  }
  const shade = drag && drag[0] !== drag[1] ? [Math.min(...drag), Math.max(...drag)] : !drag && selected ? selected : null;
  const clickable = onSelect || onRange;

  const primary = series[0];
  const colorOf = (s, k) => s.color || (k === 0 ? 'var(--series-1)' : 'var(--series-muted)');
  const dashed = (s, k) => !s.color && k > 0;
  const days = series.length === 1 ? finite : [];
  const asBars = bars === 'auto' && area && days.some((v) => v > 0) && days.filter((v) => !v).length >= days.length / 2;
  const showArea = area && series.length === 1 && !asBars;
  const barW = Math.max(2, Math.min(14, (w / Math.max(1, n)) * 0.6));
  return (
    <div class="chart" ref={ref}>
      {width > 0 && (
        <svg height={height} role="img" aria-label={`${primary?.label || 'Trend'} over time${onSelect ? '. Left and right arrows move between days, Enter opens one.' : ''}`}
          tabIndex={onSelect ? 0 : undefined} onKeyDown={onSelect ? onKey : undefined} onBlur={() => !drag && setHover(null)}
          onPointerMove={onMove} onPointerLeave={() => !drag && setHover(null)}
          onPointerDown={clickable ? onDown : undefined} onPointerUp={clickable ? onUp : undefined}
          style={clickable ? { cursor: 'pointer', touchAction: onRange ? 'pan-y' : undefined, userSelect: 'none' } : undefined}>
          <g transform={`translate(${pad.left},${pad.top})`}>
            {shade && n > 1 && <rect class="chart-sel" x={x(shade[0])} y={0} width={Math.max(1, x(shade[1]) - x(shade[0]))} height={h} fill="var(--series-1)" opacity="0.1" />}
            <g class="grid">
              {ticks.map((t) => (
                <line key={t} x1={0} x2={w} y1={y(t)} y2={y(t)} stroke-dasharray={t === min ? undefined : '2 3'} class={t === min ? 'baseline' : ''} />
              ))}
            </g>
            <g class="axis">
              {ticks.map((t) => (
                <text key={t} x={-8} y={y(t)} dy="0.32em" text-anchor="end">{format(t, true)}</text>
              ))}
              {labels.map((label, i) =>
                i % labelEvery === 0 ? (
                  <text key={i} x={x(i)} y={h + 18} text-anchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{label}</text>
                ) : null,
              )}
            </g>
            {showArea && primary && n > 1 && (
              <path d={shadeUnder(primary.values)} fill="var(--series-1)" opacity="0.08" />
            )}
            {/* Draw back to front so series[0] sits on top. */}
            {asBars && primary.values.map((v, i) => (v > 0
              ? <rect key={i} x={Math.max(0, Math.min(w - barW, x(i) - barW / 2))} y={y(v)} width={barW} height={h - y(v)} rx="2" fill={colorOf(primary, 0)} /> : null))}
            {bridge && primary && <path d={across(primary.values).gaps} fill="none" stroke={colorOf(primary, 0)} stroke-width="1.5" stroke-dasharray="1 5" stroke-linecap="round" opacity="0.7" />}
            {!asBars && series.map((s, k) => ({ s, k })).reverse().map(({ s, k }) => (
              <path key={k} d={bridge ? across(s.values).known : line(s.values)} fill="none" stroke={colorOf(s, k)} stroke-width="2"
                stroke-dasharray={dashed(s, k) ? '4 4' : undefined} stroke-linejoin="round" stroke-linecap="round" />
            ))}
            {/* A point with no finite neighbour draws no line segment; show it as a dot. */}
            {!asBars && series.map((s, k) => s.values.map((v, i) =>
              Number.isFinite(v) && !Number.isFinite(s.values[i - 1]) && !Number.isFinite(s.values[i + 1])
                ? <circle key={`${k}:${i}`} cx={x(i)} cy={y(v)} r={2.5} fill={colorOf(s, k)} />
                : null,
            ))}
            {hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={0} y2={h} stroke="var(--border-strong)" />
                {series.map((s, k) =>
                  Number.isFinite(s.values[hover]) ? (
                    <circle key={k} cx={x(hover)} cy={y(s.values[hover])} r={4} fill={colorOf(s, k)} stroke="var(--surface)" stroke-width="2" />
                  ) : null,
                )}
              </g>
            )}
            <rect width={w} height={h} fill="transparent" />
            {markers.map((m) => (
              <g key={m.i} class="annotation" tabindex="0" role="note" aria-label={m.items.map((a) => `${a.date}: ${a.label}`).join('; ')}
                onFocus={() => setHover(m.i)} onBlur={() => setHover(null)} onMouseEnter={() => setHover(m.i)} style={{ outline: 'none' }}>
                <line x1={x(m.i)} x2={x(m.i)} y1={0} y2={h} stroke={kindColor(m.items[0].kind)} stroke-dasharray="3 3" opacity="0.8" pointer-events="none" />
                <rect x={x(m.i) - 4} y={-6} width={8} height={8} rx={m.items.length > 1 ? 1 : 4} fill={kindColor(m.items[0].kind)}
                  stroke="var(--surface)" stroke-width="1.5" style={{ cursor: 'default' }} />
                <rect x={x(m.i) - 6} y={-8} width={12} height={h + 8} fill="transparent" />
              </g>
            ))}
          </g>
        </svg>
      )}
      {hover !== null && width > 0 && (
        <div class="tooltip" style={{ left: `${Math.min(width - 80, Math.max(80, pad.left + x(hover)))}px`, top: `${pad.top + Math.min(...series.map((s) => (Number.isFinite(s.values[hover]) ? y(s.values[hover]) : h)))}px` }}>
          <div class="tt-title">{tooltipTitle ? tooltipTitle(hover) : labels[hover]}</div>
          {series.map((s, k) => (
            <div class="tt-row" key={k}>
              <span class="tt-key">
                <i style={{ background: colorOf(s, k) }} />
                {s.label}
              </span>
              <b>{Number.isFinite(s.values[hover]) ? format(s.values[hover]) : '—'}</b>
            </div>
          ))}
          {hoverNotes.map((a) => (
            <div class="tt-row" key={a.id || a.label} style={{ marginTop: '4px', justifyContent: 'flex-start' }}>
              <span class="tt-key"><i style={{ background: kindColor(a.kind), borderRadius: '50%' }} />{a.label}</span>
            </div>
          ))}
          {onSelect && <div class="tt-hint">{hint || 'Click to see what happened'}</div>}
        </div>
      )}
      {series.length > 1 && (
        <div class="legend mt-6">
          {series.map((s, k) => (
            <span key={k}>
              <i class={dashed(s, k) ? 'dashed' : ''} style={dashed(s, k) ? undefined : { background: colorOf(s, k) }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Sparkline({ values, width = 120, height = 32 }) {
  const max = Math.max(1, ...values);
  const n = values.length;
  const pts = values.map((v, i) => [n <= 1 ? 0 : (i / (n - 1)) * width, height - 2 - (v / max) * (height - 4)]);
  return (
    <svg width={width} height={height} aria-hidden="true" style={{ display: 'block' }}>
      <path d={curve(pts)} fill="none" stroke="var(--series-1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}
