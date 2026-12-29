import { useState } from 'preact/hooks';
import { formatNumber } from '@shared/format.js';
import { LineChart } from '../charts/LineChart.jsx';
import { Card, ErrorState, Segmented } from './ui.jsx';

// One product's page. An app, an extension and a repo all use this same layout: its name
// and what you can do, a row of numbers, the picked number as a chart, and a short list
// beside it of where it comes from. What only one of them has goes underneath.
//
// numbers: [{ key, label, value, change?, meta?, series?, note?, area?, bars?, format? }]. One with a
//   `series` ([{ label, values }], null for a day that isn't known) can be pressed to chart it.
// first: the key of the number whose chart it opens on, so pages of one kind open alike.
// lists: [{ key, label, rows: [{ name, value, note? }], empty, note?, format? }].
// aside: replaces the lists, e.g. to ask for a sign-in. blocked: replaces the chart and lists.
export function ProductPage({ icon, name, sub, actions, first = '', numbers, dates, labels, annotations, lists = [], aside, blocked, empty, foot, error, children }) {
  const [picked, setPicked] = useState('');
  // A chart needs two known days. It opens on the first number that has something to show.
  const drawn = (n) => n.series?.some((s) => s.values.filter(Number.isFinite).length > 1);
  const moved = (n) => drawn(n) && n.series.some((s) => s.values.some((v) => v > 0));
  const shown = numbers.find((n) => n.key === picked && drawn(n)) || numbers.find((n) => n.key === first && drawn(n)) || numbers.find(moved) || numbers.find(drawn);
  const side = aside || (lists.length > 0 && <Side lists={lists} />);
  const format = shown?.format || ((v, axis) => formatNumber(v, { compact: axis }));
  return (
    <>
      <Card
        class="pp"
        title={<span class="pp-name">{icon}<span>{name}</span></span>}
        sub={sub}
        actions={<div class="row pp-acts">{actions}</div>}
      >
        <div class="pp-nums" role="group" aria-label="Numbers">
          {numbers.map((n) => {
            const body = (
              <>
                <span class="label">{n.label}</span>
                <b>{n.value}</b>
                <span class="meta">
                  {Number.isFinite(n.change) && <span class={`delta ${n.change > 0 ? 'up' : n.change < 0 ? 'down' : 'flat'}`}>{n.change > 0 ? '+' : ''}{formatNumber(n.change)}</span>}
                  {n.meta && <span>{n.meta}</span>}
                </span>
              </>
            );
            return drawn(n)
              ? <button type="button" key={n.key} class="pp-num" aria-pressed={n === shown} onClick={() => setPicked(n.key)}>{body}</button>
              : <div key={n.key} class="pp-num">{body}</div>;
          })}
        </div>
        {blocked || (
          <div class={`pp-body${side ? ' two' : ''}`}>
            <div class="pp-chart">
              {shown ? (
                <>
                  <p class="pp-cap">{shown.caption || `${shown.label} a day`}{shown.note ? <span class="muted"> · {shown.note}</span> : null}</p>
                  <LineChart labels={labels} series={shown.series.map((s) => ({ ...s, values: s.values.map((v) => (v === null ? NaN : v)) }))}
                    format={format} height={220} area={shown.area !== false} annotations={annotations} dates={dates} />
                </>
              ) : <p class="note">{empty || 'Nothing to chart in this period yet.'}</p>}
            </div>
            {side && <div class="pp-side">{side}</div>}
          </div>
        )}
        {foot && <div class="note pp-foot">{foot}</div>}
        {error && <ErrorState error={error} />}
      </Card>
      {children}
    </>
  );
}

const FIRST = 6;

function Side({ lists }) {
  const [key, setKey] = useState('');
  const [all, setAll] = useState(false);
  const list = lists.find((l) => l.key === key) || lists.find((l) => l.rows.length) || lists[0];
  const rows = all ? list.rows : list.rows.slice(0, FIRST);
  return (
    <>
      {lists.length > 1
        ? <Segmented label="Show" value={list.key} options={lists.map((l) => ({ key: l.key, label: l.label }))} onChange={(k) => { setKey(k); setAll(false); }} />
        : <p class="pp-cap">{list.label}</p>}
      {rows.length ? (
        <ol class="pp-list">
          {rows.map((r) => <li key={r.name} title={r.name}><span>{r.name}{r.note && <small>{r.note}</small>}</span><b>{(list.format || formatNumber)(r.value)}</b></li>)}
        </ol>
      ) : <p class="muted small m-0">{list.empty}</p>}
      {list.rows.length > rows.length && <button type="button" class="btn ghost" onClick={() => setAll(true)}>Show {list.rows.length - rows.length} more</button>}
      {list.note && rows.length > 0 && <p class="muted small m-0">{list.note}</p>}
    </>
  );
}
