// Trends: one number, its line, and the lists under it. Touch a day on the line and everything
// below is about that day. The numbers themselves are in the bar (Bar.jsx).
import { Fragment } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { useData, warm } from './data.js';
import { Glyph, ICON } from './looks.jsx';
import { Roll, still, useLeaving } from './motion.jsx';
import { usePager } from './pager.js';
import { Behind, Blocked, Trouble, Unmeasured } from './states.jsx';
import { TrendLine } from './TrendLine.jsx';
import { Did, List, listsFor } from './TrendLists.jsx';
import { compared, datesAlong, grown, dayMonth, dayName, isYesterday, moved, scaleOf, shortDay, spanOf, shownIn, unitOf } from './trends.js';
import { say, short } from './words.js';

const LIVE_EVERY = 30_000;
const query = (o) => new URLSearchParams(o).toString();
// 7 and 28 days are one answer, so changing between them asks for nothing.
export const trendPath = ({ site, metric, range }) => (metric === 'live' ? `/phone/live?${query({ site })}`
  : `/phone/trend?${query({ site, metric, days: spanOf(range) > 28 ? 90 : 28 })}`);

// The numbers a page can show, and the one it shows. `all`: the menu of all sites, until its own is here.
export const menuPath = (site) => `/phone?${query({ site })}`;
export function useMenu({ site = 'all', metric = '', asked = '' }, all) {
  const menu = useData(menuPath(site));
  const own = menu.waiting ? null : menu.data;
  const { sites = [] } = own || all || {};
  const numbers = shownIn(own || all, asked);
  const id = (is) => numbers.find(is)?.id;
  // Opens on what matters: your first goal, else visits, else what has something to show.
  const first = () => id((n) => n.id.startsWith('goal:') && !n.quiet) || id((n) => n.id === 'visits' && !n.quiet) || id((n) => n.id !== 'live' && !n.quiet) || numbers[0]?.id || '';
  return { menu, numbers, name: sites.find((s) => s.id === site), metric: id((n) => n.id === metric) || (metric && !own ? '' : first()) };
}

// `here`: its entry in the stack. `back`: only on one that was opened from another page.
export function Trends({ here: { site = 'all', metric: chosen, asked, range = '28d', list: first }, all, named, change, ...p }) {
  const { menu, numbers, name, metric } = useMenu({ site, metric: chosen, asked }, all);
  // A site that was removed.
  useEffect(() => { if (menu.error?.kind === 'validation' && site !== 'all') change({ site: 'all' }); }, [menu.error]);
  if (menu.error && !numbers.length) return <Trouble error={menu.error} retry={menu.retry} />;
  if (!metric && menu.data && !menu.waiting && !numbers.length) return <Unmeasured name={name && named(name).name} connect={() => p.open({ page: 'connections' })} />;
  if (!metric) return <div class="wait" role="status" aria-label="Loading" />;
  return <Numbers {...p} {...{ site, metric, range, numbers, first }} siteName={name ? named(name).name : 'All your sites'} />;
}

function Numbers({ site, siteName, metric, range, numbers, first, pick, ask, show, open, back, every, setEvery }) {
  const pathOf = (id) => trendPath({ site, metric: id, range });
  const path = pathOf(metric);
  const { data, of, error, waiting, retry } = useData(path, { every: metric === 'live' ? LIVE_EVERY : 0 });
  const { root, page, turn } = usePager({ tabs: numbers.map((n) => n.id), on: metric, pick, back: Boolean(back) });
  // The numbers on either side load early, so a swipe has something to show.
  const near = numbers.findIndex((n) => n.id === metric);
  useEffect(() => {
    const id = setTimeout(() => [numbers[near + 1], numbers[near - 1]].forEach((n) => n && warm(pathOf(n.id))), 500);
    return () => clearTimeout(id);
  }, [site, metric, range, numbers.length]);
  const live = of.startsWith('/phone/live');
  const has = data && (live ? data.value !== null : data.days.length > 0);
  // The day and the list stay from one number to the next, where both have them.
  const [day, setDay] = useState('');
  const [list, setList] = useState(first || '');
  useEffect(() => { setDay(''); }, [site]);
  // What a running total did after a post says nothing, so there it opens as itself.
  const step = (to) => {
    if (data?.running) { show(to.open?.thing ? { thing: { ...to.open.thing, sub: dayMonth(to.date) } } : to.open); return; }
    const days = shownOf(data, range);
    open({ page: 'deep', of: to, data, days, day: dayIn(days, day), siteName, name: numbers.find((n) => n.id === data.metric)?.name });
  };
  const frame = { siteName, waiting, list, setList, numbers, metric, pick, ask, up: back, every, setEvery };

  const body = () => {
    if (error) return <Trouble error={error} retry={retry} />;
    if (!data) return <div class="wait" role="status" aria-label="Loading" />;
    if (!has && !waiting) {
      if (live) return <p class="quiet">Google Analytics didn’t answer. It will try again in a moment.</p>;
      if (data.blocked && data.blocked.why !== 'later') return <Blocked {...data.blocked} />;
      return data.errors.length ? <Trouble error={{ status: 502, message: 'Google didn’t answer. It usually works again in a minute.' }} retry={retry} /> : <p class="quiet">No numbers here yet. Google can take a day or two to send the first ones.</p>;
    }
    const name = numbers.find((n) => n.id === (data.metric || 'live'))?.name || 'Live';
    if (live) return <Now {...frame} {...{ data, site, range }} />;
    return has ? <Days key={site} {...frame} {...{ data, name, range, day, setDay, show, open: step, act: step }} /> : <div class="wait" />;
  };
  return (
    <main class="trends" ref={root}>
      <div class="page" ref={page}><Fragment key={turn}>{body()}</Fragment></div>
    </main>
  );
}

const shownOf = (data, range) => data.days.slice(-spanOf(range));
// The picked day, or the last one that has a number.
const dayIn = (days, day) => days.find((d) => d.date === day && d.v !== null) || days.findLast((d) => d.v !== null) || days.at(-1);

// The name, Ask, the number and the lists: the same frame for days and for Live.
function Frame({ siteName, waiting, num, value, unit, say: line, how, quick, back, ask, graph, notice, lists, on, setList, numbers, metric, pick, name, up, every, setEvery, children }) {
  const head = useRef(null);
  const top = useRef(null);
  const [past, setPast] = useState(false); // scrolled below the big number
  const everyIs = useLeaving(every, 260);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => setPast(!e.isIntersecting && e.boundingClientRect.top < 200), { rootMargin: `-${head.current.offsetHeight + 24}px 0px 0px 0px` });
    watch.observe(top.current);
    return () => watch.disconnect();
  }, []);
  // Another list starts at its own top, with the lists' names where your finger left them.
  const choose = (id) => {
    const stick = top.current.parentElement.offsetHeight - head.current.offsetHeight - 30;
    if (scrollY > stick) scrollTo(0, stick);
    setList(id);
  };
  return (
    <div class={waiting ? 'now now-wait' : 'now'} aria-busy={waiting}>
      <header class="t-head" ref={head}>
        {up && <button type="button" class="t-back" aria-label="Back" onClick={up}><Glyph d={ICON.back} size={22} width={2.2} /></button>}
        <b class="one">{siteName}</b>
        {back && <button type="button" class="t-backto" onClick={back.go}>{back.text}</button>}
        <button type="button" class="t-ask" onClick={ask}><span>Ask</span></button>
        <button type="button" class={past ? 't-mini t-mini-on' : 't-mini'} tabIndex={past ? 0 : -1} aria-hidden={!past} aria-label="Back to the line" onClick={() => scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' })}>{num} {unit}, {line[0].toLowerCase()}{line.slice(1)}</button>
      </header>
      <section class="t-top">
        <h1 class="t-num hero" ref={top}><Roll text={num} value={value} quick={quick} /> <span>{unit}</span></h1>
        <p class="t-line">{line}{how && ', '}{how && <b>{how}</b>}</p>
        {graph}
      </section>
      <section class="t-body">
        <div class="t-tabs">
          <Tabs lists={lists} on={on} pick={choose} />
          <button type="button" class="t-all" aria-label="Every number and list" onClick={() => setEvery(true)}>All</button>
        </div>
        <div class="t-sheet fill">{notice}{children}</div>
      </section>
      {everyIs && <Everything is={everyIs} {...{ numbers, metric, lists, on, name }} number={(id) => { setEvery(false); pick(id); }} list={(id) => { setEvery(false); choose(id); }} close={() => setEvery(false)} />}
    </div>
  );
}

function Tabs({ lists, on, pick }) {
  const row = useRef(null);
  useLayoutEffect(() => {
    const b = row.current.querySelector('[aria-pressed=true]');
    if (b) row.current.scrollTo({ left: b.offsetLeft - 60, behavior: still() ? 'auto' : 'smooth' });
  }, [on]);
  return <div class="looks" ref={row} role="group" aria-label="Which list">{lists.map(([id, label]) => <button type="button" key={id} aria-pressed={id === on} onClick={() => pick(id)}>{label}</button>)}</div>;
}

function Days({ data, name, range, day, setDay, list, setList, ask, show, open, act, ...frame }) {
  const [over, setOver] = useState(''); // under the finger, before it lets go
  const [whole, setWhole] = useState(false);
  const days = shownOf(data, range);
  const last = days.findLast((d) => d.v !== null).date;
  const here = dayIn(days, day);
  const now = over ? dayIn(days, over) : here;
  const at = days.indexOf(now);
  const lists = listsFor(data.metric, moved(here), data.repos?.length);
  const on = lists.some(([id]) => id === list) ? list : lists[0][0];
  const unit = unitOf(data, name, now.v);
  const how = data.running ? grown(now, days, data) : compared(now, now.date === last && isYesterday(last) ? last : '', data);
  const known = days.filter((d) => d.v !== null).map((d) => d.v);
  const scale = scaleOf(known, data);
  // Deploys are many and small: they are in the list, not on the line.
  const did = data.did.filter((e) => e.kind !== 'deploy');
  const onDay = did.find((e) => e.date === now.date);
  const toDay = (i, done) => { const { date } = days[i]; setOver(done ? '' : date); if (done) setDay(date === last ? '' : date); };
  const graph = (
    <TrendLine values={days.map((d) => d.v)} at={at} scale={scale} labels={scale.map((v) => short(v, data))} rings={[...new Set(did.map((e) => days.findIndex((d) => d.date === e.date)))].filter((i) => i >= 0)}
      dates={datesAlong(days.length).map((i) => ({ i, text: shortDay(days[i].date) }))} name={onDay?.title || ''} label={`${name}, day by day`} sayDay={`${dayName(now.date)}: ${say(now.v, data)} ${unit}, ${how}`} onPick={toDay} />
  );
  return (
    <Frame {...frame} name={name} num={say(now.v, data)} value={now.v} unit={unit} say={dayName(now.date)} how={how} quick={Boolean(over)} graph={graph} lists={lists} on={on} setList={setList}
      back={here.date !== last && { text: isYesterday(last) ? 'Show yesterday' : data.running ? 'Show today' : 'Show the latest', go: () => setDay('') }}
      ask={() => ask({ kind: data.metric, about: `${name}: ${say(now.v, data)} ${unit} on ${now.date}, ${how}. On screen: ${days[0].date} to ${last}.` })} notice={<Behind {...data} />}>
      <div class={over ? 't-lists t-lists-wait' : 't-lists'}>
        <List key={`${data.metric}${on}`} list={on} data={data} name={name} day={here} days={days} whole={whole} setWhole={setWhole} open={open} act={act} show={show} />
        {data.errors.length > 0 && <p class="t-note">{[...new Set(data.errors)].join(', ')} didn’t answer, so this may be low.</p>}
        {on === lists[0][0] && on !== 'week' && !data.running && <Did data={data} title fig={name} open={act} />}
      </div>
    </Frame>
  );
}

// Who is here now, over the last half hour. Smoothed, so one visit isn't a spike.
function Now({ data, site, list, setList, range, ask, ...frame }) {
  const visits = useData(trendPath({ site, metric: 'visits', range }));
  const soFar = visits.waiting ? null : visits.data?.soFar ?? null;
  const points = data.points.length ? data.points : [0, 0];
  const values = points.map((_, i) => { const near = points.slice(Math.max(0, i - 2), i + 3); return near.reduce((a, b) => a + b, 0) / near.length; });
  const n = values.length - 1;
  const scale = scaleOf(values);
  const lists = listsFor('live');
  const on = lists.some(([id]) => id === list) ? list : 'now';
  const unit = data.value === 1 ? 'person here now' : 'people here now';
  const how = soFar === null ? '' : `${say(soFar)} ${soFar === 1 ? 'visit' : 'visits'} so far today`;
  return (
    <Frame {...frame} name="Live" num={say(data.value)} value={data.value} unit={unit} say="Right now" how={how} lists={lists} on={on} setList={setList}
      ask={() => ask({ kind: 'live', about: `Live: ${say(data.value)} ${unit}. ${how}` })}
      graph={<TrendLine values={values} at={n} scale={scale} labels={scale.map((v) => short(v))} dates={[0, Math.round(n / 2), n].map((i) => ({ i, text: i === n ? 'Now' : `${values.length - i} min ago` }))} label="People here, the last half hour" />}>
      <List list={on} data={data} />
      {data.errors.length > 0 && <p class="t-note">{data.errors.join(', ')} didn’t answer, so this may be low.</p>}
    </Frame>
  );
}

// Every number, and every list of the one you're on, in two plain columns.
function Everything({ is, numbers, metric, lists, on, name, number, list, close }) {
  const column = (title, items, chosen, go) => (
    <div><h3>{title}</h3>{items.map(([id, label]) => <button type="button" key={id} aria-pressed={id === chosen} onClick={() => go(id)}>{label}</button>)}</div>
  );
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label="Everything here">
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card t-every">
        <header><h2>Everything here</h2><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        <div class="t-columns">{column('Numbers', numbers.map((n) => [n.id, n.name]), metric, number)}{column(`Under ${name}`, lists, on, list)}</div>
      </div>
    </div>
  );
}
