// The lists under the graph: who, from where, on which page, typing what. One plain row for each,
// for the picked day or for every day on the line.
import { useState } from 'preact/hooks';
import { useData } from './data.js';
import { Glyph, ICON } from './looks.jsx';
import { Slide } from './motion.jsx';
import { dayMonth, dayName, shortDay, sourceName, total, unitOf, weekday, weeksOf } from './trends.js';
import { ago, gap, lastOn, nth, say } from './words.js';

const query = (o) => new URLSearchParams(o).toString();
const FIRST = 10;

// Which lists a number has. `why`: the picked day was far enough from usual to look into.
export function listsFor(metric, why, repos = 0) {
  if (metric === 'live') return [['now', 'Latest'], ['half', 'Last half hour']];
  if (metric === 'search') return [['query', 'Searches'], ['page', 'Pages'], ['country', 'Countries'], ['device', 'Devices']];
  if (metric === 'visits') return [...(why ? [['why', 'Why']] : []), ['source', 'From'], ['page', 'Pages'], ['link', 'UTM links'], ['country', 'Countries'], ['device', 'Devices'], ['browser', 'Browsers'], ['posts', 'Posts']];
  // Numbers anybody can see: they start with what happened, since the line itself moves slowly.
  if (metric === 'stars') return [['who', 'Who'], ...(repos > 1 ? [['repo', 'Repos']] : []), ['week', 'By week'], ['did', 'What you did']];
  if (/^store:/.test(metric)) return [['did', 'What happened'], ['week', 'By week']];
  return [['week', 'By week'], ['did', 'What you did']];
}

// `v` is the number, `note` a quiet word beside it, `sub` a small second line. With `go` it opens.
function Row({ name, sub, note, v, go, quiet }) {
  const inside = (
    <>
      <span class="grow"><span class="t-name">{name}</span>{sub && <small>{sub}</small>}</span>
      {note && <small>{note}</small>}
      {v !== undefined && v !== '' && <b>{v}</b>}
      {go && <Glyph d={ICON.go} size={18} width={2} />}
    </>
  );
  return <li class={quiet ? 't-row quiet-row' : 't-row'}>{go ? <button type="button" onClick={go}>{inside}</button> : inside}</li>;
}

function RowList({ rows, last }) {
  const [all, setAll] = useState(false);
  const long = rows.length > FIRST + 1 && !all;
  return (
    <>
      <ul>{(long ? rows.slice(0, FIRST) : rows).map((r, i) => <Row key={`${r.name}${r.sub || ''}${i}`} {...r} />)}{!long && last && <Row {...last} quiet />}</ul>
      {long && <button type="button" class="t-more" onClick={() => setAll(true)}>Show all {rows.length}<Glyph d={ICON.go} size={18} width={2} /></button>}
    </>
  );
}

const Wait = () => <p class="t-say t-wait" role="status">Loading</p>;
function Failed({ error, retry }) {
  return <div class="t-say"><p>{error.status === 401 || error.kind === 'auth' ? 'Google needs you to sign in again.' : 'This didn’t load.'}</p><button type="button" class="t-more" onClick={retry}>Try again</button></div>;
}
const missing = (errors) => errors.length > 0 && <p class="t-note">{[...new Set(errors)].join(', ')} didn’t answer, so some are missing.</p>;

// One day, or every day on the line.
function Switch({ day, count, whole, pick }) {
  return (
    <div class="t-switch" role="group" aria-label="One day or all of them">
      <Slide on={`${whole}${day}`} />
      <button type="button" aria-pressed={!whole} onClick={() => pick(false)}>{dayName(day) === 'Yesterday' ? 'Yesterday' : shortDay(day)}</button>
      <button type="button" aria-pressed={whole} onClick={() => pick(true)}>All {count} days</button>
    </div>
  );
}

const EMPTY = { search: 'Google didn’t say what brought them.', visits: 'I counted nobody here.' };

// Visits or searches, split one way.
function Split({ data, name, by, day, days, whole, setWhole, open }) {
  const span = whole ? { from: days[0].date, to: days.at(-1).date } : { from: day.date, to: day.date };
  const got = useData(`/phone/lens?${query({ site: data.site, metric: data.metric, by, ...span, back: whole ? days.length : 7 })}`);
  const sum = whole ? total(days, data.summary) : day.v;
  const rows = (got.waiting ? [] : got.data?.rows || []).map((r) => ({
    name: by === 'source' ? sourceName(r.name) : r.name, sub: by === 'query' ? movedTo(r) : by === 'page' ? r.hint : '', v: say(r.n),
    note: by === 'query' ? (r.spot ? `${nth(r.spot)} on Google` : '') : r.usual ? `usually ${r.usual}` : '',
    go: r.key ? () => open({ by, key: r.key, name: r.name, site: r.site || data.site }) : null,
  }));
  // Google leaves out searches only a few people make, so the rows can add up to less.
  const hidden = by === 'query' && rows.length && rows.length < 50 ? sum - got.data.rows.reduce((a, r) => a + r.n, 0) : 0;
  return (
    <>
      <div class="t-span"><Switch day={day.date} count={days.length} whole={whole} pick={setWhole} />{whole && <small>{say(sum)} {unitOf(data, name, sum)}</small>}</div>
      {got.error ? <Failed error={got.error} retry={got.retry} /> : !got.data || got.waiting ? <Wait />
        : !rows.length ? <p class="t-say">{EMPTY[data.metric]}</p>
          : <><RowList key={`${by}${whole}`} rows={rows} last={hidden > 0 && { name: 'Searches Google hides', v: say(hidden) }} />{missing(got.data.errors)}</>}
    </>
  );
}
const movedTo = ({ spot, spotWas }) => (spot && spotWas && spot !== spotWas ? `${spot < spotWas ? 'Up' : 'Down'} from ${nth(spotWas)}` : '');

function Why({ site, day, open }) {
  const { data, error, waiting, retry } = useData(`/phone/why?${query({ site, date: day.date })}`);
  if (error) return <Failed error={error} retry={retry} />;
  if (!data || waiting) return <Wait />;
  if (!data.rows.length) return <p class="t-say">Nothing moved enough to tell.</p>;
  return (
    <>
      <p class="t-note">Compared with a usual {weekday(day.date)}</p>
      <RowList rows={data.rows.map((r) => ({ name: sourceName(r.name), sub: r.hint && `You posted there: ${r.hint}`, v: gap(r.by), quiet: r.place === 'rest', go: r.place === 'rest' ? null : () => open({ by: 'source', key: r.name, name: r.name, site }) }))} />
    </>
  );
}

function Links({ site, last, show }) {
  const { data, error, waiting, retry } = useData(`/phone/lens?${query({ site, metric: 'visits', by: 'link', from: last, to: last })}`);
  if (error) return <Failed error={error} retry={retry} />;
  if (!data || waiting) return <Wait />;
  if (!data.rows.length) return <p class="t-say">No UTM links brought visits in the last 12 months. Add ?utm_campaign=a-name to a link you share and it shows up here.</p>;
  return (
    <>
      <p class="t-note">Links you tagged with utm_campaign, last 12 months</p>
      <RowList rows={data.rows.map((r) => ({ name: r.name, sub: [r.hint, `last visit ${lastOn(r.last)}`].filter(Boolean).join(', '), v: say(r.n), go: () => show({ name: r.name, site: r.site, product: r.product }) }))} />
      {missing(data.errors)}
    </>
  );
}

function Live({ data, list }) {
  if (list === 'half') {
    if (!data.countries.length) return <p class="t-say">Nobody in the last half hour.</p>;
    const rows = (l) => l.map((r) => ({ name: r.name, v: say(r.n) }));
    return <><RowList rows={rows(data.countries)} />{data.devices.length > 0 && <><h2>On</h2><RowList rows={rows(data.devices)} /></>}</>;
  }
  if (!data.feed.length) return <p class="t-say">Nobody in the last half hour.</p>;
  return <RowList rows={data.feed.map((x) => ({ name: x.title, sub: x.detail, v: ago(x.ago) }))} />;
}

// Who gave the stars, the newest first. The figure beside a name would only say 1, so there is none.
function Stars({ data, show }) {
  if (!data.people.length) return <p class="t-say">GitHub hasn’t said who yet. Their names show up here after the next check, within a few hours.</p>;
  const many = data.repos.length > 1;
  return <RowList rows={data.people.map((p) => {
    const repo = p.repo.split('/').pop();
    const day = dayName(p.at);
    return { name: p.login, sub: many ? `${day}, ${repo}` : day, go: () => show({ thing: { title: `${p.login} gave you a star`, sub: `${day}, ${repo}`, url: `https://github.com/${p.login}`, place: 'GitHub' } }) };
  })} />;
}

// A store only tells today's number, so its line starts on the day it was first looked at.
function sinceWhen({ metric }, days) {
  const first = days.find((d) => d.v !== null);
  return /^store:/.test(metric) && first && first !== days[0] && <p class="t-note">Counted since {dayMonth(first.date)}. The store only tells the number of today.</p>;
}

const LESS = 3;
// What you did in these days, and what this number did after each.
export function Did({ data, title, fig, open }) {
  const [all, setAll] = useState(!title);
  const { did } = data;
  return (
    <section class={title ? 't-did' : ''}>
      {title && <h2><i class="t-o" aria-hidden="true" />What you did lately</h2>}
      {!did.length ? <p class="t-say">{data.running ? 'Nothing in the last year.' : 'Nothing in these days.'} Add one from the owl on Home, or connect GitHub in Settings to see releases here.</p> : !data.running && <p class="t-note">{fig} that day and the next, compared with usual</p>}
      <ul>{(all ? did : did.slice(0, LESS)).map((e) => <Row key={e.id} name={e.title} sub={dayName(e.date)} v={e.effect} go={() => open(e)} />)}</ul>
      {!all && did.length > LESS && <button type="button" class="t-more" onClick={() => setAll(true)}>Show {did.length - LESS} more<Glyph d={ICON.go} size={18} width={2} /></button>}
    </section>
  );
}

export function List({ list, data, name, day, days, whole, setWhole, open, act, show }) {
  if (data.metric === undefined) return <Live data={data} list={list} />;
  if (list === 'week') return <RowList rows={weeksOf(days, data.summary).map((w) => ({ name: w.name, v: say(w.v, data) }))} />;
  if (list === 'did') return <>{sinceWhen(data, days)}<Did data={data} fig={name} open={act} /></>;
  if (list === 'who') return <Stars data={data} show={show} />;
  if (list === 'repo') return <RowList rows={[...data.repos].sort((a, b) => b.stars - a.stars).map((r) => ({ name: r.name.split('/').pop(), sub: r.name.split('/')[0], v: say(r.stars) }))} />;
  if (list === 'why') return <Why site={data.site} day={day} open={open} />;
  if (list === 'link') return <Links site={data.site} last={days.at(-1).date} show={show} />;
  if (list === 'posts') {
    const posts = data.did.filter((e) => e.kind === 'post' || e.kind === 'mention');
    if (!posts.length) return <p class="t-say">No posts in these days. Add one from the owl on Home and I’ll show what came after it.</p>;
    return <RowList rows={posts.map((e) => ({ name: e.title, sub: dayName(e.date), v: e.effect, go: () => act(e) }))} />;
  }
  return <Split data={data} name={name} by={list} day={day} days={days} whole={whole} setWhole={setWhole} open={open} />;
}
