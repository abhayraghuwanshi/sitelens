// A page that tells what's going on with one thing, an app in a store, a repo or a database: what
// happened in a sentence with its people drawn, the days under it, then one plain part after another.
// Beside it, smaller, what it's made of and what you can do. The words come from the server.
import { useState } from 'preact/hooks';
import { Crowd } from '../components/crowd/Crowd.jsx';
import { LineChart, kindColor } from '../charts/LineChart.jsx';

// `wide`: a page of several, whose cards stand on their own.
export function Story({ children, aside, wide = false }) {
  return <div class={wide ? 'st wide' : 'st'}><article class="st-main">{children}</article>{aside && <aside class="st-side">{aside}</aside>}</div>;
}

// What it says, with the number it starts with as the biggest thing on the page.
export function Said({ children }) {
  const [, n, rest] = /^(\D?\d[\d,.]*(?:%|[kM]| [KMGT]B)?) (.+)$/.exec(children) || [];
  return n ? <><b class="st-n">{n}</b> {unbroken(rest)}</> : unbroken(children);
}

// A name with hyphens in it stays in one piece while it fits.
const unbroken = (text) => String(text).split(/(\S*\w-\w\S*)/).map((part, i) => (i % 2 ? <span class="st-whole">{part}</span> : part));

// The first thing you read. `who`: its icon, name and where it is.
export function Lead({ icon, name, place, title, text, art, say, children }) {
  return (
    <section class={`st-lead${alone(art)}`}>
      <p class="st-who">{icon}<b>{name}</b><span>{place}</span></p>
      <h2><Said>{title}</Said></h2>
      {text && <p>{text}</p>}
      <Drawn art={art} say={say} />
      {children}
    </section>
  );
}

// One thing on its own, a jar or a house, stands beside the words; a crowd goes under them.
const alone = (art) => (art?.kind === 'thing' && art.n === 1 ? ' one' : '');
export const Drawn = ({ art, say }) => (art ? <div class="st-art"><Crowd art={art} />{say && <small>{say}</small>}</div> : null);

// One more thing about it, said in its title.
export function Part({ title, text, art, say, children }) {
  return <section class={`st-part${alone(art)}`}><h3><Said>{title}</Said></h3>{text && <p>{text}</p>}<Drawn art={art} say={say} />{children}</section>;
}

// What isn't connected yet, and the one thing that fixes it.
export function Ask({ title, text, act, href, onAct }) {
  const away = /^https?:/.test(href || '') ? { target: '_blank', rel: 'noreferrer' } : {};
  return (
    <section class="st-ask">
      <span><b>{title}</b>{text && <small>{text}</small>}</span>
      {act && (href ? <a class="btn primary" href={href} {...away}>{act}</a> : <button type="button" class="btn" onClick={onAct}>{act}</button>)}
    </section>
  );
}

// Past half a year a line of days is a scribble: each point is a week added up, or how it stood at its end.
const MOST_DAYS = 180;
function byWeek({ days, dates, labels, marks, whole }) {
  const weeks = [];
  for (let end = days.length; end > 0; end -= 7) weeks.unshift([Math.max(0, end - 7), end]);
  const first = (date) => weeks.find(([, end]) => dates[end - 1] >= date);
  const known = weeks.map(([a, b]) => days.slice(a, b).filter((v) => v !== null));
  return {
    days: known.map((list) => (!list.length ? null : whole ? list.at(-1) : list.reduce((x, y) => x + y, 0))), dates: weeks.map(([a]) => dates[a]), labels: weeks.map(([a]) => labels[a]),
    marks: marks.filter((m) => m.date >= dates[0] && first(m.date)).map((m) => ({ ...m, date: dates[first(m.date)[0]] })),
  };
}

// What the dots on a graph are, in words: "24 Dec v2.0.22". The last few, when there are many.
const short = (m) => (m.version ? `v${m.version}` : m.kind === 'release' ? m.label.split(' ').slice(1).join(' ') : m.kind === 'post' || m.kind === 'mention' ? m.label.split(':')[0] : m.label);
function Marked({ marks, dates, labels }) {
  const seen = marks.filter((m) => dates.includes(m.date)).slice(-4);
  return seen.length > 0 && <ul class="st-marks">{seen.map((m) => <li key={m.id}><i style={{ background: kindColor(m.kind) }} />{labels[dates.indexOf(m.date)]} <b>{short(m)}</b></li>)}</ul>;
}

// The days as one smooth line. `whole`: a count of what there is, so it isn't shaded like an amount a day,
// its scale is around it, and days nobody counted are crossed with dots. `named`: say what its dots are. `href`: where that number has more.
export function Days({ label: called, href, named = true, format = String, whole = false, marks: given = [], ...all }) {
  const weekly = all.days.length > MOST_DAYS;
  const { days, dates, labels, marks } = weekly ? byWeek({ ...all, marks: given, whole }) : { ...all, marks: given };
  const from = days.findIndex((v) => v !== null);
  const gaps = whole && days.slice(from, days.findLastIndex((v) => v !== null)).includes(null);
  const label = weekly ? called.replace(/each day$/, 'each week') : called;
  return (
    <figure class="st-days">
      <figcaption>{href ? <a href={href}>{label}</a> : label}</figcaption>
      <LineChart labels={labels} dates={dates} annotations={marks} height={200} area={!whole} fit={whole} bridge={whole} format={format}
        series={[{ label, values: days.map((v) => (v === null ? NaN : v)) }]} />
      {gaps && <small class="st-gaps">Dotted where Kauzl has no numbers.</small>}
      {named && <Marked marks={marks} dates={dates} labels={labels} />}
    </figure>
  );
}

// Names with their number, the most first. One alone is said by the title. A row with an `href` opens; past `few` the rest wait for a click.
export function Ranked({ title, text = '', rows, few = 8, unit = (n) => n.toLocaleString('en-US') }) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, few);
  return (
    <section class="st-box">
      <h3>{title}</h3>
      {text && <p class="st-small">{text}</p>}
      {!(rows.length === 1 && rows[0].note === '100%') && <ol class="st-rank">{list.map((r) => <li key={r.name}>{r.href ? <a href={r.href}>{r.name}</a> : <span>{r.name}</span>}{r.note && <small>{r.note}</small>}<b>{r.show || unit(r.value)}</b></li>)}</ol>}
      {rows.length > list.length && <button type="button" class="link-btn" onClick={() => setAll(true)}>{rows.length - list.length} more</button>}
    </section>
  );
}

// What you put out, the newest first: its day, what was in it, and what came after.
const FEW = 3;
export function Released({ versions, text = '' }) {
  const [all, setAll] = useState(false);
  if (!versions.length) return null;
  const list = all ? versions : versions.slice(0, FEW);
  const more = versions.length - list.length;
  return (
    <Part title={versions.length === 1 ? `Version ${plain(versions[0])} is out` : 'What you shipped'} text={text}>
      <ol class="st-log">
        {list.map((v) => (
          <li key={v.version}>
            <time dateTime={v.date}>{v.when}</time>
            <div><b>Version {plain(v)}{v.early && ', an early one'}</b>{v.notes && <p class="st-notes">{v.notes}</p>}{v.after && <p>{v.after}</p>}</div>
          </li>
        ))}
      </ol>
      {more > 0 && <button type="button" class="link-btn" onClick={() => setAll(true)}>{more} earlier {more === 1 ? 'version' : 'versions'}</button>}
    </Part>
  );
}
const plain = (v) => v.version.replace(/^v(?=\d)/, '');

// Several of them: a card each, which opens its page.
export const Cards = ({ children }) => <div class="st-cards">{children}</div>;
export function Glance({ href, icon, name, place, title, text, art, say, foot, children }) {
  return (
    <a class="st-card" href={href}>
      <span class="st-who">{icon}<b>{name}</b><span>{place}</span></span>
      <span class="st-card-t"><Said>{title}</Said></span>
      {text && <span class="st-card-p">{text}</span>}
      {art && <Crowd art={art} />}
      {say && <span class="st-card-say">{say}</span>}
      {children}
      {foot && <small>{foot}</small>}
    </a>
  );
}
