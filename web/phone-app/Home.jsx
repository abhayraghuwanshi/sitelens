// Home: one minute in the morning. The number, what needs you first, what happened, then plain
// lines and the end. The server decides what is said and in which order (server/phone-home.mjs).
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { AskButton } from './Ask.jsx';
import { useData } from './data.js';
import { aboutDay, askAbout, goes, homePath, keepLater, lineOf, readLater, readLine, sortCards } from './home.js';
import { Card, List, Tap } from './HomeCards.jsx';
import { Glyph, ICON } from './looks.jsx';
import { Rows, still } from './motion.jsx';
import { dayName, iso, isYesterday, shift } from './trends.js';
import { say } from './words.js';

// `of`: one product by its key, '' for all of them. `back`: only when it was opened from another page.
export function Home({ of, sites, look, open, graph, show, ask, fresh, add, back }) {
  const got = useData(homePath(of));
  useEffect(() => { if (fresh) got.retry(); }, [fresh]);
  // A product that was removed.
  useEffect(() => { if (of && got.error?.kind === 'validation') look(''); }, [got.error]);
  // One product's day never stands under another one's name.
  const data = got.of === homePath(of) ? got.data : null;
  const name = of && (got.data?.products.find((p) => p.key === of)?.name || sites.find((s) => `site:${s.id}` === of)?.name || of.split(/[:/]/).at(-1));
  const go = (to) => (to.number ? graph(to.number) : to.of ? open({ page: 'home', of: to.of }) : show(to.link || to));
  const date = data?.date || dayName(iso(new Date()));
  return (
    <main class="home h-home">
      {of && (
        <header class="h-one">
          {back && <button type="button" class="t-back" aria-label="Back" onClick={back}><Glyph d={ICON.back} size={22} width={2.2} /></button>}
          <div><h1>{name}</h1><p>{date}</p></div>
          {!back && <button type="button" class="h-all" onClick={() => look('')}><span>All products</span></button>}
        </header>
      )}
      <Top key={`top ${of}`} top={data?.top} date={of ? '' : date} go={go} />
      {/* Only the sample site so far. */}
      {add && data?.products.every((p) => p.key === 'site:demo') && <button type="button" class="main h-add" onClick={add}>Add your own app</button>}
      {data ? <Day key={of} {...{ data, of, name, go, ask }} /> : got.error ? <div class="quiet"><p>Couldn’t load what’s new.</p><button type="button" class="more" onClick={got.retry}>Try again</button></div>
        : <div class="wait-short" role="status" aria-label="Loading" />}
    </main>
  );
}

// The date, the number that sums the day up, and its last weeks as a line. Slide sideways and the
// line goes back in time; the number is always the day at its end.
function Top({ top, date, go }) {
  const slide = useRef(null);
  const [back, setBack] = useState(0); // days, with fractions while it moves
  const to = goes(top?.open);
  const before = top?.before || [];
  const days = top ? [...before, ...top.days] : [];
  const line = top && lineOf(days, W, H, { span: top.days.length, back });
  const away = line ? days.length - 1 - line.at : 0;
  const value = away ? days[line.at] : top?.value;
  const num = top && `${say(value)} ${away ? (value === 1 ? 'visit' : 'visits') : top.label}`;
  const follow = ({ currentTarget: el }) => setBack((-el.scrollLeft * before.length) / Math.max(1, el.scrollWidth - el.clientWidth));
  const newest = () => slide.current.scrollTo({ left: 0, behavior: still() ? 'auto' : 'smooth' });
  return (
    <section class="h-top">
      {date && <h1 class="h-date">{date}</h1>}
      {top && (
        <>
          {line && <Line line={line} label={readLine(top.days, top.name)}>{away ? <button type="button" onClick={newest}>{isYesterday(top.day) ? 'Show yesterday' : 'Show the latest'}</button> : top.name}</Line>}
          <h2 class="h-num">{to ? <Tap to={to} go={go} class="h-open">{num}</Tap> : num}</h2>
          <p>{away ? `on ${dayName(shift(top.day, -away))}.` : top.text}</p>
          {/* About now, so not beside an older day; its place stays. */}
          {top.more && <p style={away ? { visibility: 'hidden' } : undefined}>{top.more}</p>}
          {line && before.length > 0 && <div class="h-slide" ref={slide} aria-hidden="true" tabIndex={-1} onScroll={follow} onClick={to ? () => go(to) : undefined}><i style={{ '--older': before.length / (top.days.length - 1) }} /></div>}
        </>
      )}
    </section>
  );
}

const [W, H] = [148, 38];
function Line({ line, label, children }) {
  const id = useId(); // more than one Home can be open
  return (
    <div class="h-line">
      <small>{children}</small>
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        {/* It fades out on the left where there are older days. */}
        <linearGradient id={`${id}-older`}><stop offset="0" stop-color="#fff" stop-opacity={line.more ? 0 : 1} /><stop offset=".16" stop-color="#fff" /></linearGradient>
        <mask id={`${id}-seen`} maskUnits="userSpaceOnUse" x="-4" y="-6" width={W + 4} height={H + 12}><rect x="-4" y="-6" width={W + 4} height={H + 12} fill={`url(#${id}-older)`} stroke="none" /></mask>
        <path d={line.path} pathLength="1" mask={`url(#${id}-seen)`} /><circle cx={line.dot[0]} cy={line.dot[1]} r="5" fill="currentColor" stroke="none" />
      </svg>
    </div>
  );
}

function Day({ data, of, name, go, ask }) {
  const today = iso(new Date());
  const [off, setOff] = useState(() => readLater(today));
  const { shown, put } = sortCards(data.cards, off, today);
  const later = (id) => setOff(keepLater({ ...readLater(today), [id]: today }));
  const back = () => setOff(keepLater({}));
  const row = (card) => <Card card={card} of={of} go={go} ask={() => ask(askAbout(card))} later={() => later(card.id)} />;
  return (
    <div class="h-day">
      {data.cards.length > 0 ? <Rows className="h-cards" items={shown} id={(c) => c.id} row={row} /> : !data.top && <p class="quiet">Nothing yet. New people, questions, stars and updates show up here.</p>}
      <section class="h-end">
        <h2>{data.end.title}</h2>
        {/* What comes first may be the one you put off. */}
        <p role="status">{put.length ? `You put off ${put.length === 1 ? 'one thing' : `${put.length} things`} until tomorrow.` : data.end.text}</p>
        {data.errors.length > 0 && <p class="note">Some of this couldn’t be read just now.</p>}
        <div class="h-btns">
          <AskButton onClick={() => ask({ kind: 'timeline', name, about: aboutDay(data, shown, name) })} />
          {put.length > 0 && <button type="button" class="more" onClick={back}>Show it now</button>}
        </div>
      </section>
      {data.earlier.length > 0 && <Earlier days={data.earlier} of={of} go={go} />}
    </div>
  );
}

function Earlier({ days, of, go }) {
  const [on, setOn] = useState(false);
  return (
    <section class="h-earlier">
      <button type="button" class="more" aria-expanded={on} onClick={() => setOn(!on)}>{on ? 'Hide earlier days' : 'Earlier'}</button>
      {on && days.map((d) => <div key={d.date} class="h-card h-past"><List title={d.name} rows={d.rows} of={of} go={go} /></div>)}
    </section>
  );
}
