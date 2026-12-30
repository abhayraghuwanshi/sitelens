// One step in from Trends: a row of a list with its own line, or one thing you did and the days
// around it. It slides over the page and goes back the same way.
import { useEffect, useRef } from 'preact/hooks';
import { useData } from './data.js';
import { Glyph, ICON, Owl } from './looks.jsx';
import { afterIt, datesAlong, dayName, howCame, scaleOf, shift, shortDay, sourceName, unitOf } from './trends.js';
import { TrendLine } from './TrendLine.jsx';
import { nth, say, short } from './words.js';

const query = (o) => new URLSearchParams(o).toString();
const THE = /^(United|Netherlands|Philippines|Dominican|Czech Rep)/;
const visits = (n) => `${say(n)} ${n === 1 ? 'visit' : 'visits'}`;

export function Deep({ is, of, ...p }) {
  const me = useRef(null);
  // From the left edge back, as anywhere on an iPhone.
  useEffect(() => {
    let x = null;
    const down = (e) => { x = e.touches[0].clientX < 28 ? e.touches[0].clientX : null; };
    const up = (e) => { if (x !== null && e.changedTouches[0].clientX - x > 70) p.close(); x = null; };
    const el = me.current;
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchend', up);
    el.querySelector('button')?.focus({ preventScroll: true });
    return () => { el.removeEventListener('touchstart', down); el.removeEventListener('touchend', up); };
  }, []);
  return (
    <div ref={me} class={`t-deep t-deep-${is}`} role="dialog" aria-modal="true" aria-label={of.name || of.title}>
      <header><button type="button" class="t-back" aria-label="Back" onClick={p.close}><Glyph d={ICON.back} size={22} width={2.2} /></button><b class="one">{of.title ? p.siteName : heading(of, p.siteName)}</b></header>
      {of.title ? <Act e={of} {...p} /> : <Source row={of} {...p} />}
    </div>
  );
}

function heading({ by, name }, site) {
  if (by === 'source') return name === 'Direct' ? `${sourceName(name)}, ${site}` : `From ${name}, to ${site}`;
  if (by === 'country') return `From ${THE.test(name) ? 'the ' : ''}${name}, to ${site}`;
  return `${name}, ${site}`;
}

function Graph({ values, at, days, data, label }) {
  const scale = scaleOf(values.filter((v) => v !== null), data);
  return <TrendLine values={values} at={at} scale={scale} labels={scale.map((v) => short(v, data))} dates={datesAlong(values.length).map((i) => ({ i, text: shortDay(days[i]) }))} label={label} />;
}

const Say = ({ text }) => text && <div class="t-owl"><Owl size={24} /><p>{text}</p></div>;

function Source({ row, day, days, sites, go }) {
  const last = days.at(-1).date;
  const { data, error, waiting, retry } = useData(`/phone/row?${query({ site: row.site, by: row.by, key: row.key, to: last, days: days.length > 28 ? 90 : 28 })}`);
  if (error) return <div class="t-top t-say"><p>This didn’t load.</p><button type="button" class="t-more" onClick={retry}>Try again</button></div>;
  if (!data || waiting) return <div class="t-top t-say t-wait" role="status">Loading</div>;
  const mine = data.sites.filter((s) => row.site === 'all' || s.id === row.site);
  const whole = mine[0]?.days.map((_, i) => mine.reduce((a, s) => a + s.days[i], 0)) || [];
  const values = whole.slice(-days.length);
  const at = days.findIndex((d) => d.date === day.date);
  const all = values.reduce((a, b) => a + b, 0);
  const that = (s) => s.days.at(at - days.length);
  const others = row.by === 'page' ? [] : data.sites.filter((s) => s.id !== row.site && that(s) > 0).sort((a, b) => that(b) - that(a));
  return (
    <>
      <section class="t-top">
        <h1 class="t-num"><b>{say(values[at])}</b> <span>{values[at] === 1 ? 'visit' : 'visits'}</span></h1>
        <p class="t-line">{dayName(day.date)}, <b>{say(all)} in {days.length} days</b></p>
        <Graph values={values} at={at} days={days.map((d) => d.date)} data={{}} label={`${row.name}, day by day. ${visits(all)} in ${days.length} days.`} />
      </section>
      <section class="t-sheet">
        <Say text={howCame(row.by, row.name)} />
        {row.by === 'source' && row.name === 'Google' && <Typed site={row.site} date={day.date} />}
        {others.length > 0 && (
          <>
            <h2>{row.site === 'all' ? 'Where they went' : 'Your other sites, that day'}</h2>
            <ul>{others.map((s) => <li key={s.id} class="t-row"><button type="button" onClick={() => go(s.id, row.by)} disabled={!sites.some((x) => x.id === s.id)}><span class="grow t-name">{s.name}</span><b>{say(that(s))}</b><Glyph d={ICON.go} size={18} width={2} /></button></li>)}</ul>
          </>
        )}
      </section>
    </>
  );
}

// What people typed into Google that day, for as many as Google tells.
function Typed({ site, date }) {
  const { data, waiting } = useData(`/phone/lens?${query({ site, metric: 'search', by: 'query', from: date, to: date, back: 7 })}`);
  const rows = waiting || !data ? [] : data.rows.filter((r) => r.n).slice(0, 8);
  if (!rows.length) return null;
  return (
    <>
      <h2>What they typed</h2>
      <p class="t-note">Google hides some searches, so these don’t add up.</p>
      <ul>{rows.map((r) => <li key={r.name} class="t-row"><span class="grow t-name">{r.name}</span>{r.spot > 0 && <small>{nth(r.spot)} on Google</small>}<b>{say(r.n)}</b></li>)}</ul>
    </>
  );
}

function Act({ e, data, name, days: near, show }) {
  // Something from before the 7 days on the line gets every day there is.
  const days = near.some((d) => d.date === e.date) ? near : data.days;
  const at = days.findIndex((d) => d.date === e.date);
  const v = (date) => { const n = data.days.find((d) => d.date === date)?.v; return n === undefined || n === null ? '–' : say(n, data); };
  const unit = unitOf(data, name, 2);
  return (
    <>
      <section class="t-top">
        <h1 class="t-title">{e.title}</h1>
        <p class="t-line">{dayName(e.date)}</p>
        <div class="t-two">{[['The day before', -1], ['That day', 0], ['The day after', 1]].map(([t, n]) => <p key={t}><small>{t}</small><b>{v(shift(e.date, n))}</b></p>)}</div>
        <Graph values={days.map((d) => d.v)} at={at} days={days.map((d) => d.date)} data={data} label={`${name}, day by day`} />
      </section>
      <section class="t-sheet">
        <Say text={afterIt(e.effect)} />
        <p class="t-note">The line and the three numbers are your {unit}.</p>
        {e.open && <button type="button" class="wide" onClick={() => show(e.open.thing ? { thing: { ...e.open.thing, sub: dayName(e.date) } } : e.open)}>{e.kind === 'post' ? 'See the post' : 'Read more'}</button>}
      </section>
    </>
  );
}
