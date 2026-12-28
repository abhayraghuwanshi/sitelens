import { useState } from 'preact/hooks';
import { Icon } from '../components/icons.jsx';
import { hourText, laneOf } from './dayline.js';

const n = (v) => Math.round(v).toLocaleString('en-US');

// The day hour by hour: visits as bars over a usual day's shape, what happened pinned to
// its hour above them, and goals reached under them. `now` (an hour) ends today's line.
// Hover or tap an hour and the line on top reads it out.
export function DayLine({ hours, usual, goals, marks, now = null, wd, narrow = false }) {
  const [on, setOn] = useState(-1);
  const top = Math.max(1, ...hours, ...(usual || []));
  const busiest = hours.indexOf(Math.max(...hours));
  const last = now === null ? 23 : Math.floor(now);
  const pins = laneOf(marks, { gap: narrow ? 2 : 7, rows: narrow ? 2 : 3 });
  const rows = pins.length ? Math.max(...pins.map((p) => p.row)) + 1 : 0;
  const reached = goals?.some(Boolean);
  const goalText = (v) => `${n(v)} goal${v === 1 ? '' : 's'}`;
  const say = (h) => [
    `${n(hours[h])} visit${hours[h] === 1 ? '' : 's'}`,
    usual && `usually ~${n(usual[h])}`,
    goals?.[h] ? `${goalText(goals[h])} reached` : '',
  ].filter(Boolean).join(' · ');
  // A usual day as steps, one per hour.
  const steps = usual && usual.map((v, h) => `${h ? 'L' : 'M'}${h},${100 - (v / top) * 100} L${h + 1},${100 - (v / top) * 100}`).join(' ');
  const key = (
    <p class="dl-key">
      <span><i class="v" />Visits</span>
      {usual && <span><i class="u" />A usual {wd}</span>}
      {reached && <span><i class="g" />Goals reached</span>}
    </p>
  );
  return (
    <section class={`dl${narrow ? ' narrow' : ''}`} aria-label="The day, hour by hour">
      <div class="dl-head">
        <h3 class="nx-label-sm">Hour by hour</h3>
        {!narrow && key}
        <span class="dl-say">{on >= 0
          ? <><b>{hourText(on)}–{hourText(on + 1)}</b> {on > last ? 'still to come' : say(on)}</>
          : hours[busiest] ? <>Busiest at <b>{hourText(busiest)}</b> · {n(hours[busiest])} visits</> : 'No visits yet'}</span>
      </div>
      {rows > 0 && (
        <div class="dl-pins" style={`--rows:${rows}`}>
          {pins.map((p, i) => (
            <span key={i} class={`dl-pin${p.hour > 15 ? ' end' : ''}`} style={`left:${(p.hour / 24) * 100}%;--row:${p.row}`} title={`${hourText(p.hour)} · ${p.label}`}>
              <i><Icon name={p.icon} size={12} /></i>{!narrow && <span><b>{hourText(p.hour)}</b> {p.label}</span>}
            </span>
          ))}
        </div>
      )}
      <div class="dl-plot" role="img" aria-label={`Visits by hour: ${hours.slice(0, last + 1).map((v, h) => `${hourText(h)} ${n(v)}`).join(', ')}`} onMouseLeave={() => setOn(-1)}>
        {hours.map((v, h) => (
          <span key={h} class={`dl-hour${on === h ? ' on' : ''}${h > last ? ' later' : ''}`} onMouseEnter={() => setOn(h)} onClick={() => setOn(h)}>
            {h <= last && <i class={h === busiest && v ? 'top' : ''} style={`height:${v ? Math.max(2, (v / top) * 100) : 0}%`} />}
          </span>
        ))}
        {steps && <svg viewBox="0 0 24 100" preserveAspectRatio="none" aria-hidden="true"><path d={steps} vector-effect="non-scaling-stroke" /></svg>}
        {pins.map((p, i) => <u key={i} style={`left:${(p.hour / 24) * 100}%`} />)}
        {now !== null && <em class={now > 21 ? 'end' : ''} style={`left:${(now / 24) * 100}%`}><span>Now</span></em>}
      </div>
      {reached && (
        <div class="dl-goals" aria-label="Goals reached by hour">
          {goals.map((v, h) => <span key={h} onMouseEnter={() => setOn(h)} title={v ? `${hourText(h)} · ${goalText(v)}` : undefined}>{v ? <b>{narrow ? '' : v}</b> : null}</span>)}
        </div>
      )}
      <div class="dl-axis" aria-hidden="true">{[0, 6, 12, 18].map((h) => <span key={h}>{hourText(h)}</span>)}</div>
      {narrow && key}
    </section>
  );
}
