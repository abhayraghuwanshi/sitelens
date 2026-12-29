// Home: one minute in the morning. The number, what needs you first, what happened, then plain
// lines and the end. The server decides what is said and in which order (server/phone-home.mjs).
import { useEffect, useState } from 'preact/hooks';
import { AskButton } from './Ask.jsx';
import { useData } from './data.js';
import { aboutDay, askAbout, goes, homePath, keepLater, lineOf, readLater, readLine, sortCards } from './home.js';
import { Card, List, Tap } from './HomeCards.jsx';
import { Rows } from './motion.jsx';
import { dayName, iso } from './trends.js';
import { say } from './words.js';

// `of`: one product by its key, '' for all of them.
export function Home({ of, sites, look, open, show, ask, fresh }) {
  const got = useData(homePath(of));
  useEffect(() => { if (fresh) got.retry(); }, [fresh]);
  // One product's day never stands under another one's name.
  const data = got.of === homePath(of) ? got.data : null;
  const name = of && (got.data?.products.find((p) => p.key === of)?.name || sites.find((s) => `site:${s.id}` === of)?.name || of.split(/[:/]/).at(-1));
  const go = (to) => (to.number ? open(to.number) : to.of ? look(to.of) : show(to.limit ? to : to.link));
  const date = data?.date || dayName(iso(new Date()));
  return (
    <main class="home h-home">
      {of && (
        <header class="h-one">
          <div><h1>{name}</h1><p>{date}</p></div>
          <button type="button" class="h-all" onClick={() => look('')}><span>All products</span></button>
        </header>
      )}
      <Top top={data?.top} date={of ? '' : date} go={go} />
      {data ? <Day key={of} {...{ data, of, name, go, ask }} /> : got.error ? <div class="quiet"><p>Couldn’t load what’s new.</p><button type="button" class="more" onClick={got.retry}>Try again</button></div>
        : <div class="wait-short" role="status" aria-label="Loading" />}
    </main>
  );
}

// The date, the number that sums the day up, and its last weeks as a line.
function Top({ top, date, go }) {
  const to = goes(top?.open);
  const num = top && `${say(top.value)} ${top.label}`;
  return (
    <section class="h-top">
      {date && <h1 class="h-date">{date}</h1>}
      {top && (
        <>
          <Line days={top.days} name={top.name} />
          <h2 class="h-num">{to ? <Tap to={to} go={go} class="h-open">{num}</Tap> : num}</h2>
          <p>{top.text}</p>
          {top.more && <p>{top.more}</p>}
        </>
      )}
    </section>
  );
}

const [W, H] = [148, 38];
function Line({ days, name }) {
  const line = lineOf(days, W, H);
  if (!line) return null;
  return (
    <div class="h-line">
      <small>{name}</small>
      <svg role="img" aria-label={readLine(days, name)} viewBox={`0 0 ${W} ${H}`} fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <path d={line.path} /><circle cx={line.dot[0]} cy={line.dot[1]} r="5" fill="currentColor" stroke="none" />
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
