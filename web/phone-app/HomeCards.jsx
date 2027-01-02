// What Home is made of: a post about one thing, a list of plain rows, and a pair of halves.
import { BRAND_MARKS, BRAND_NAMES } from '../../shared/brand-marks.js';
import { Crowd } from '../src/components/crowd/Crowd.jsx';
import { Labels } from '../src/components/PostParts.jsx';
import { SiteIcon } from '../src/components/SiteIcon.jsx';
import { actOf, goes } from './home.js';
import { Glyph, ICON } from './looks.jsx';

// `to` comes from goes(). An address leaves the iPhone app for the browser.
export function Tap({ to, go, children, ...p }) {
  if (to.url) return <a {...p} draggable={false} href={to.url} target="_blank" rel="noopener">{children}</a>;
  return <button type="button" {...p} onClick={() => go(to)}>{children}</button>;
}
const Go = () => <Glyph d={ICON.go} size={18} width={2.2} />;

export function Card({ card, of, go, ask, later }) {
  if (card.type === 'pair') return <div class="h-pair">{card.items.map((x) => <Half key={x.id} x={x} of={of} go={go} />)}</div>;
  if (card.type === 'list') return <section class="h-card"><List title={card.title} rows={card.rows} of={of} go={go} /></section>;
  return <Post card={card} of={of} go={go} ask={ask} later={later} />;
}

// The title is the button, and lies over the whole card; the buttons in the card lie over it.
const Title = ({ to, go, text, ...p }) => <h2 {...p}>{to ? <Tap to={to} go={go} class="h-open">{text}</Tap> : text}</h2>;

function Post({ card: c, of, go, ask, later }) {
  const to = goes(c.open, of);
  const act = goes(c.act?.open, of);
  const alone = c.art?.n === 1;
  return (
    <article class="h-card h-post">
      <Who c={c} own={c.key === of} to={to} />
      {c.labels && <Labels post={c} />}
      <Title to={to} go={go} text={c.title} class={c.size === 'big' ? 'h-big' : 'h-small'} />
      {c.text && <p>{c.text}</p>}
      {(c.quote || alone) && <div class="h-said">{c.quote && <blockquote>“{c.quote}”</blockquote>}{alone && <Crowd art={c.art} />}</div>}
      {c.art && !alone && <Crowd art={c.art} />}
      {c.under?.length > 0 && <ul class="h-under">{c.under.map((r) => <li key={r.id}><Row r={r} to={goes(r.open, of)} go={go} bare /></li>)}</ul>}
      {(act || c.ask || c.later) && (
        <div class="h-btns">
          {act && <Tap to={act} go={go} class={c.need ? 'h-btn h-solid' : 'h-btn'}>{actOf(c.act, act)}</Tap>}
          {c.ask && <button type="button" class="h-btn" onClick={ask}>{c.ask.label}</button>}
          {c.later && <button type="button" class="h-btn" onClick={later}>Later</button>}
        </div>
      )}
    </article>
  );
}

// Whose news it is and from when. On one product's own Home its name would only repeat, so the
// place the news came from stands there instead.
function Who({ c, own, to }) {
  const brand = Object.hasOwn(BRAND_MARKS, c.logo) ? c.logo : '';
  const name = own ? BRAND_NAMES[brand] || (c.key ? '' : c.product) : c.product;
  return (
    <div class="h-who">
      {(own || !c.key) && brand ? <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: BRAND_MARKS[brand] }} />
        : !own && <SiteIcon site={{ id: c.site, label: c.product, host: c.host, demo: c.demo }} />}
      <p>{name && <b>{name}</b>} <span>{name ? c.when : c.when.replace(/^./, (x) => x.toUpperCase())}</span></p>
      {c.need && <b class="h-need">Needs you</b>}
      {to && <Go />}
    </div>
  );
}

// A title and plain rows. A row that needs you has a dot, unless they all do: the title says so then.
export function List({ title, rows, of, go }) {
  const mark = rows.some((r) => !r.need);
  return <><h2 class="h-small">{title}</h2><ul class="h-rows">{rows.map((r) => <li key={r.id}><Row r={r} to={goes(r.open, of)} go={go} mark={mark && r.need} /></li>)}</ul></>;
}

function Row({ r, to, go, mark, bare }) {
  const inside = (
    <>
      <span class="grow"><span class="h-name">{r.title}{mark && <i class="h-dot" role="img" aria-label="Needs you" />}</span>{r.sub && <small>{r.sub}</small>}</span>
      {r.value && <b>{r.value}</b>}
      {to && !bare && <Go />}
    </>
  );
  return to ? <Tap to={to} go={go} class="h-row">{inside}</Tap> : <div class="h-row">{inside}</div>;
}

function Half({ x, of, go }) {
  return (
    <section class="h-card h-half">
      <Title to={goes(x.open, of)} go={go} text={x.title} />
      <p><b>{x.value}</b> {x.text}</p>
    </section>
  );
}
