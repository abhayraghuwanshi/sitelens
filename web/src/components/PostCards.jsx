import { useRef, useState } from 'preact/hooks';
import { feedLine } from '@shared/feed-line.js';
import { moneyText } from '@shared/money.js';

// The cards inside a post in the feed, on the web and the phone alike: each app gives them its own
// colours (next.css, phone.css). What goes in them comes from shared/sitelens/news.js.

// The first day's name, said from where the last one is: "14 days ago" to "Yesterday".
const firstDay = (n, last) => (/^today$/i.test(last) ? `${n - 1} days ago` : /^yesterday$/i.test(last) ? `${n} days ago` : `${n - 1} days before`);
const big = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// A number: of what, how much, against a usual day, with the line of the days up to it. Several
// share a card. `day` and `date`: the last day's name and date.
export function NumberCard({ figures, tone = '', day = 'That day', date = '' }) {
  return (
    <span class={`pc-num ${tone}${figures.length > 1 ? ' many' : ''}`}>
      {figures.map((f) => (
        <span key={f.label} class="pc-fig">
          <span class="pc-say"><span>{big(f.label)}</span><b>{f.value}</b>{f.note && <small>{f.note}</small>}</span>
          {f.days?.length > 1 && (f.usual > 0 || f.days.some(Boolean)) && <DayLine days={f.days} usual={f.usual} mark={f.mark} currency={f.currency} from={firstDay(f.days.length, day)} to={big(day)} last={date} />}
        </span>
      ))}
    </span>
  );
}

const say = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');

const DAY = 86_400_000;
const dayName = (last, back) => new Date(Date.parse(`${last}T00:00:00Z`) - back * DAY).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

// The feed's one graph: a smooth line of days, a dashed line for a usual one and a dot on the last.
// `mark` instead of `usual`: the days are percent of a limit, and from here it warns.
// Point at a day, or slide a finger along, to read it; `last` is the last day's date.
export function DayLine({ days, usual, mark, currency, from, to, last }) {
  const [at, setAt] = useState(-1);
  const down = useRef(null); // where a finger landed
  const slid = useRef(false); // it was reading, not tapping
  const share = Number.isFinite(mark);
  const tell = (n) => (currency ? moneyText(n, currency) : `${say(n)}${share ? '%' : ''}`);
  const g = feedLine(days, share ? { usual: mark, top: Math.max(100, ...days) } : { usual });
  const end = days.length - 1;
  const i = at < 0 ? end : at;
  const left = (100 * i) / end;
  const read = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(end, Math.round(((e.clientX - box.left) / box.width) * end))));
  };
  const land = (e) => { slid.current = false; down.current = e.pointerType === 'mouse' ? null : e.clientX; };
  const move = (e) => {
    if (e.pointerType !== 'mouse' && !slid.current) {
      if (down.current === null || Math.abs(e.clientX - down.current) < 6) return;
      slid.current = true;
    }
    read(e);
  };
  const lift = (e) => { if (e.type === 'pointerup' && e.pointerType === 'mouse') return; down.current = null; setAt(-1); };
  // It lies over the post's link, so a press still opens the post; the end of a slide doesn't.
  const press = (e) => {
    if (slid.current) { slid.current = false; e.preventDefault(); e.stopPropagation(); return; }
    e.currentTarget.closest('article')?.querySelector('.nx-fe-open')?.click();
  };
  return (
    <span class="pc-plot" role="img" aria-label={`${from} to ${to}: ${days.map(tell).join(', ')}${share ? `. A warning from ${tell(mark)}` : g.usual === null ? '' : `. Usually ${tell(usual)}`}`}>
      <span class={`pc-scale${share ? ' share' : currency ? ' money' : ''}`}><span>{tell(g.high)}</span>{g.sayUsual && <span style={{ bottom: `${g.usual}%` }}>{tell(share ? mark : usual)}</span>}<span>{tell(0)}</span></span>
      <span class="pc-line" data-reading={at < 0 ? undefined : '1'} onPointerDown={land} onPointerMove={move} onPointerUp={lift} onPointerLeave={lift} onPointerCancel={lift} onClick={press}>
        {g.usual !== null && <i class="pc-usual" style={{ bottom: `${g.usual}%` }} />}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={g.path} fill="none" stroke="currentColor" stroke-width="2.25" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" /></svg>
        {at >= 0 && <i class="pc-at" style={{ left: `${left}%` }} />}
        <i class="pc-dot-last" style={{ left: `${left}%`, bottom: `${g.heights[i]}%` }} />
        {at >= 0 && <b class={`pc-tip${left > 70 ? ' r' : left < 30 ? ' l' : ''}`} style={{ left: `${left}%` }}>{last ? `${dayName(last, end - i)} · ` : ''}{tell(days[i])}</b>}
      </span>
      <span class="pc-ends"><span>{from}</span><span>{to}</span></span>
    </span>
  );
}

// Close to a limit: how much of it is used, in the same card, and what it's about under it.
export function LimitCard({ w }) {
  if (!w.figure) return <><span class="nx-fe-line lines">{w.title}</span><small>{w.app}: {w.detail}</small></>;
  return (
    <>
      <NumberCard figures={[w.figure]} tone={w.full ? 'down' : 'warn'} day="today" date={new Date().toISOString().slice(0, 10)} />
      <small>{w.app} on {w.detail.split(' on ').slice(1).join(' on ')}</small>
    </>
  );
}

// A deploy: what the site looked like after it. A picture that can't be read leaves nothing behind.
export function PictureCard({ src, host }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <span class="pc-pic">
      <img src={src} alt={`${host} after this deploy`} loading="lazy" decoding="async" width="1350" height="940" onError={() => setGone(true)} />
      <small>{host} after this deploy</small>
    </span>
  );
}
