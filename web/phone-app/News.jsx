import { useEffect, useState } from 'preact/hooks';
import { SOURCES, ideasOf } from '@shared/news.js';
import { BRAND_MARKS } from '../../shared/brand-marks.js';
import { AskButton } from './Ask.jsx';
import { useData } from './data.js';
import { NumberCard, PictureCard } from '../src/components/PostCards.jsx';
import { SiteIcon } from '../src/components/SiteIcon.jsx';
import { Badge, Glyph, ICON } from './looks.jsx';
import { Rows } from './motion.jsx';
import { Names } from './Phone.jsx';
import { usePager } from './pager.js';
import { say } from './words.js';

const FILTERS = [['all', 'All'], ['products', 'Products'], ...SOURCES];
const DAYS_AT_ONCE = 4;
const STATE = { open: 'Open', merged: 'Merged', closed: 'Closed', draft: 'Draft' };

// Home is what's new across your products, newest day first, with the products themselves one tab
// over: the same as Home on the web. A row about a number opens it on the Timeline.
export function News({ site, sites, open, show, add, ask, fresh }) {
  const { data, error, waiting, retry } = useData(`/phone/news?${new URLSearchParams({ site })}`);
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(DAYS_AT_ONCE);
  useEffect(() => { if (fresh) retry(); }, [fresh]);
  useEffect(() => { setFilter('all'); setShown(DAYS_AT_ONCE); }, [site]);
  const has = (key) => key === 'all' || (key === 'products' ? data?.products.length + data?.repos.length > 0 : data?.days.some((d) => d.rows.some((r) => r.source === key)));
  const tabs = FILTERS.filter(([key]) => has(key)).map(([id, name]) => ({ id, name }));
  const on = tabs.some((t) => t.id === filter) ? filter : 'all';
  const pick = (id) => { setFilter(id); setShown(DAYS_AT_ONCE); };
  const { root, page, turn } = usePager({ tabs: tabs.map((t) => t.id), on, pick });
  const days = (data?.days || []).map((d) => ({ ...d, rows: d.rows.filter((r) => on === 'all' || r.source === on) })).filter((d) => d.rows.length);
  // What happened lately to one product or repo, each with its day.
  const latest = (mine) => (data?.days || []).flatMap((d) => d.rows.filter(mine).map((r) => ({ ...r, on: d.on }))).slice(0, 12);
  const one = sites.find((s) => s.id === site);
  const where = one ? `At ${one.name}` : sites.length === 1 ? `At ${sites[0].name}` : 'All products';
  const body = () => {
    if (error) return <div class="quiet"><p>Couldn’t load what’s new.</p><button type="button" class="more" onClick={retry}>Try again</button></div>;
    if (!data) return <div class="wait-short" role="status" aria-label="Loading" />;
    if (on === 'products') return <Products data={data} show={show} latest={latest} />;
    return (
      <>
        {!days.length && <p class="quiet">Nothing yet. Goals reached, installs, releases, issues, posts and mentions show up here.</p>}
        {days.slice(0, shown).map((d) => (
          <div key={d.date} class="news-run">
            <Rows className="posts" items={d.rows} id={(r) => r.id} row={(r) => <Row r={r} when={d.when} open={open} show={show} ask={ask} />} />
          </div>
        ))}
        {days.length > shown && <button type="button" class="more" onClick={() => setShown(shown + DAYS_AT_ONCE)}>Show earlier</button>}
        {data.errors.length > 0 && <p class="note">Some of this couldn’t be read just now.</p>}
      </>
    );
  };
  return (
    <main class={`home news${waiting ? ' now-wait' : ''}`} ref={root}>
      <Names numbers={tabs} metric={on} pick={pick} label="Show" />
      <div class="hero news-top">
        <div><h1>What’s new</h1><p class="said">{where}</p></div>
        <span class="acts"><AskButton onClick={() => ask({ kind: 'timeline', about: `Home: what’s new ${one ? `at ${one.name}` : 'across their products'}. ${days.slice(0, 3).flatMap((d) => d.rows.map((r) => `${d.on}: ${r.product}, ${r.title}`)).slice(0, 8).join('; ')}` })} /><button type="button" class="round" aria-label="Add something you did" onClick={add}><Glyph d={ICON.plus} size={20} /></button></span>
      </div>
      <section class="sheet"><div class="page" ref={page}><div class="fill" key={turn}>{body()}</div></div></section>
    </main>
  );
}

// The logo of where it came from, or an icon for what it is.
const Mark = ({ r }) => (Object.hasOwn(BRAND_MARKS, r.logo) ? <span class="badge logo badge-small"><svg aria-hidden="true" width={16} height={16} viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: BRAND_MARKS[r.logo] }} /></span> : <Badge kind={r.icon} small />);

// One post, as on X: "Sample app @github · Yesterday" over the news, then what kind it is as a tag.
// `when`: its day.
export function Row(p) {
  const { r, ask } = p;
  if (!ask) return <Post {...p} />;
  const about = `${r.product}, ${r.date}, from ${r.from || 'Kauzl'}: ${r.news}`;
  return <><Post {...p} /><button type="button" class="post-ask" aria-label={`Ask AI about ${r.title}`} onClick={() => ask({ kind: 'post', name: r.product, site: r.site || 'all', ideas: ideasOf(r.kind), about })}><Glyph d={ICON.ask} size={18} width={1.9} /></button></>;
}

function Post({ r, when, open, show }) {
  const rest = [r.from, when].filter(Boolean).join(' · ');
  const more = r.more.charAt(0).toUpperCase() + r.more.slice(1);
  const inside = (
    <>
      <span class="face"><SiteIcon site={{ id: r.site, label: r.product, host: r.host, demo: r.demo }} /><Mark r={r} /></span>
      <span class="grow"><span class="post-top"><b>{r.product}</b> {rest}</span>{r.figures.length > 0 ? <NumberCard figures={r.figures} tone={r.link && r.kind === 'link' && r.figures[0].note ? 'up' : r.tone} /> : <><span class="lines">{r.title}</span>{more && <small class="lines">{more}</small>}</>}{r.picture && <PictureCard src={r.picture} host={r.host} />}{r.tie && <small class="tie">{r.tie}</small>}
        <span class="tags"><span class={`state state-${r.tone}`}>{r.what}</span>{r.state && <span class={`state state-${r.state}`}>{STATE[r.state] || r.state}</span>}</span>
      </span>
    </>
  );
  if (r.metric && r.site) return <button type="button" class="tap" onClick={() => open({ site: r.site, metric: r.metric })}>{inside}</button>;
  if (r.link) return <button type="button" class="tap" onClick={() => show({ kind: 'link', it: { name: r.link, site: r.site, product: r.product } })}>{inside}</button>;
  if (r.links && open) return <button type="button" class="tap" onClick={() => open({ site: r.site, metric: 'visits', look: 'link' })}>{inside}</button>;
  // Outside pages leave the iPhone app for the browser.
  if (r.url) return <a class="tap" draggable={false} href={r.url} target="_blank" rel="noopener">{inside}</a>;
  return inside;
}

function Products({ data: { products, repos }, show, latest }) {
  return (
    <>
      {products.length > 0 && (
        <div class="news-day">
          <h2>Your products <small>last 28 days</small></h2>
          <Rows className="two" items={products} id={(p) => p.key} row={(p) => (
            <button type="button" class="tap" onClick={() => show({ kind: 'product', it: p, rows: latest((r) => r.key === p.key) })}>
              <span class="mono" aria-hidden="true">{p.name[0].toUpperCase()}</span><span class="grow"><span class="one">{p.name}</span><small class="one">{p.host || 'No website'}</small></span>
              {p.value !== null && <span class="end"><b>{say(p.value)}</b><small>{p.label}{p.was !== null && `, was ${say(p.was)}`}</small></span>}
            </button>
          )} />
        </div>
      )}
      {repos.length > 0 && (
        <div class="news-day">
          <h2>Open source</h2>
          <Rows className="two" items={repos} id={(r) => r.full} row={(r) => (
            <button type="button" class="tap" onClick={() => show({ kind: 'repo', it: r, rows: latest((x) => x.repos.includes(r.full)) })}>
              <Badge kind="github" /><span class="grow"><span class="one">{r.name}</span><small class="one">{r.more}</small></span>
              <span class="end"><b>{say(r.stars)}</b><small>{r.gained > 0 ? `stars, ${say(r.gained)} new` : r.stars === 1 ? 'star' : 'stars'}</small></span>
            </button>
          )} />
        </div>
      )}
    </>
  );
}
