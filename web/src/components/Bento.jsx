import { useState } from 'preact/hooks';
import { Spark } from './Spark.jsx';
import { layout } from './bento-layout.js';

const FACTS = 7;

// Everything in one section at once: databases, hosts, store listings. Each is a tile with the same
// parts in the same order, and opens its own page.
//   tiles: [{ key, href, icon, name, sub, status?: { text, full? }, main?: { value, label, meta? },
//     chart?: { label, values, dates, format, top? }, say?, facts: [{ label, value, meta?, warn? }], tags? }]
export function Bento({ label, tiles, actions }) {
  const look = tiles.filter((t) => t.status).length;
  return (
    <section class="bento-all" aria-label={label}>
      <div class="bento-top"><p class="m-0"><b>{tiles.length} {label}</b>{look > 0 && <span class="muted"> · {look} need{look === 1 ? 's' : ''} a look</span>}</p>{actions}</div>
      <ul class="bento">
        {layout(tiles).map(({ tile, wide }) => <li key={tile.key} class={wide.map((n) => `wide-${n}`).join(' ') || undefined}><Tile {...tile} /></li>)}
      </ul>
    </section>
  );
}

function Tile({ href, icon, name, sub, status, main, chart, say, facts, tags = [] }) {
  const known = (chart?.values || []).filter(Number.isFinite).length;
  return (
    <a class="bento-tile" href={href}>
      <span class="bento-name">{icon}<span><b>{name}</b><small>{sub}</small></span>{status && <span class={`nx-pill ${status.full ? 'down' : 'warn'}`}>{status.text}</span>}</span>
      {main && <span class="bento-main"><b>{main.value}</b> <span>{main.label}{main.meta && <small> {main.meta}</small>}</span></span>}
      {known > 2 && <Chart {...chart} />}
      {say && <span class="bento-say">{say}</span>}
      {facts.length > 0 && (
        <span class="bento-facts">
          {facts.slice(0, FACTS).map((f) => <span key={f.label}><small>{f.label}</small><b class={f.warn ? 'text-bad' : undefined}>{f.value}</b>{f.meta && <small>{f.meta}</small>}</span>)}
        </span>
      )}
      {tags.length > 0 && <span class="bento-tags">{tags.map((t) => <span key={t} class="nx-pill">{t}</span>)}</span>}
    </a>
  );
}

// A tile's graph: the line under it says what it is, and the day under the pointer while there is one.
function Chart({ label, values, dates = [], format = String, top }) {
  const [on, setOn] = useState(-1);
  const points = values.map((v, at) => ({ at, v })).filter((p) => Number.isFinite(p.v));
  const move = (e) => {
    if (e.pointerType === 'touch') return; // a tap opens the page
    const box = e.currentTarget.getBoundingClientRect();
    setOn(Math.max(0, Math.min(values.length - 1, Math.floor(((e.clientX - box.left) / box.width) * values.length))));
  };
  return (
    <span class="bento-chart">
      <span class="bento-plot" onPointerMove={move} onPointerLeave={() => setOn(-1)}>
        <Spark line={{ points, max: values.length - 1 }} top={top} />
        {on >= 0 && <i style={{ left: `${((on + 0.5) / values.length) * 100}%` }} />}
      </span>
      <small>{on >= 0 && dates[on] ? <>{dates[on]}: <b>{Number.isFinite(values[on]) ? format(values[on]) : 'not known'}</b></> : label}</small>
    </span>
  );
}
