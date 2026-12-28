import { useEffect, useRef, useState } from 'preact/hooks';
import { useData } from './data.js';
import { Badge, kindOf } from './looks.jsx';
import { Rows } from './motion.jsx';
import { nth, say } from './words.js';

// Other ways to look at a number. Only visits and searches can be split like this.
const LOOKS = {
  search: [['query', 'Searches'], ['posts', 'Posts'], ['page', 'Page'], ['country', 'Country'], ['device', 'Device']],
  visits: [['why', 'Why'], ['posts', 'Posts'], ['link', 'UTM links'], ['source', 'From'], ['page', 'Page'], ['country', 'Country'], ['device', 'Device'], ['browser', 'Browser']],
};
export const looksFor = (metric) => LOOKS[metric] || [];

export function Tabs({ looks, on, pick }) {
  const row = useRef(null);
  useEffect(() => {
    const b = row.current?.querySelector('[aria-pressed=true]');
    if (b) row.current.scrollTo({ left: b.offsetLeft - 70, behavior: 'smooth' });
  }, [on]);
  return (
    <div class="looks" ref={row} role="group" aria-label="Look at it by">
      {looks.map(([id, label]) => <button type="button" key={id} aria-pressed={id === on} onClick={() => pick(id)}>{label}</button>)}
    </div>
  );
}

// "3 Nov", with the year only when it isn't this one.
export const lastOn = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }) });

const FIRST = 10;
export function Looked({ site, metric, by, days }) {
  const path = `/phone/lens?${new URLSearchParams({ site, metric, by, ...days })}`;
  const { data, error, waiting, retry } = useData(path);
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [path]);
  if (error) return <div class="quiet"><p>{error.status === 401 || error.kind === 'auth' ? 'Google needs you to sign in again.' : 'Google didn’t answer.'}</p><button type="button" class="more" onClick={retry}>Try again</button></div>;
  // Never the last tab's rows under this tab's name.
  if (!data || waiting) return <p class="quiet" role="status">Asking Google</p>;
  const link = by === 'link';
  if (!data.rows.length && link) return <p class="quiet">No UTM links brought visits in the last 12 months. Add ?utm_campaign=a-name to a link you share and it shows up here.</p>;
  if (!data.rows.length) return <p class="quiet">{metric === 'search' ? 'Google has no searches to show for these days.' : 'No visits to show for these days.'}</p>;
  const rows = all ? data.rows : data.rows.slice(0, FIRST);
  const search = by === 'query';
  return (
    <>
      {link && <p class="note">Every link you tagged with utm_campaign, over the last 12 months.</p>}
      <p class="cols"><span>{search ? 'Spot on Google' : ''}</span><span>{metric === 'search' ? 'Clicks' : 'Visits'}</span></p>
      <Rows className={search || by === 'page' || link ? 'found' : ''} items={rows} id={(r, i) => `${r.name}${r.hint || ''}${i}`} row={(r) => (
        <>
          {search && <span class="spot">{r.spot ? nth(r.spot) : '–'}</span>}
          {r.place && <Badge kind={r.place} />}
          <span class="grow"><span class="one">{r.name}</span>{search ? <Moved row={r} /> : (r.hint || r.last) && <small class="one">{[r.hint, r.last && `last visit ${lastOn(r.last)}`].filter(Boolean).join(', ')}</small>}</span>
          <b>{say(r.n)}</b>
        </>
      )} />
      {data.rows.length > FIRST && !all && <button type="button" class="more" onClick={() => setAll(true)}>Show {data.rows.length - FIRST} more</button>}
      {data.errors.length > 0 && <p class="note">{[...new Set(data.errors)].join(', ')} didn’t answer, so some are missing.</p>}
    </>
  );
}

function Moved({ row: { spot, spotWas } }) {
  if (!spot || !spotWas || spot === spotWas) return null;
  const up = spot < spotWas;
  return <small class={up ? 'good' : 'bad'}>{up ? 'Up' : 'Down'} from {nth(spotWas)}</small>;
}

export function Posts({ data }) {
  const { posts } = data;
  const when = data.range === 'today' ? 'in the last 4 weeks' : 'for these days';
  if (!posts.length) return <p class="quiet">Nothing posted {when}. Add a post with the plus on Home and it shows up here.</p>;
  return (
    <>
      <p class="note">{data.range === 'today' ? 'From the last 4 weeks. ' : ''}{data.metric === 'search' ? 'Search reacts slowly, so check the days after too.' : 'We can’t tell which of these made a difference.'}</p>
      <Rows className="two" items={posts} id={(e, i) => `${e.title}${e.date}${i}`} row={(e) => <><Badge kind={kindOf(e)} /><span class="grow"><span class="one">{e.title}</span><small>{e.when}</small></span></>} />
    </>
  );
}
