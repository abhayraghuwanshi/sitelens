import { useEffect, useRef, useState } from 'preact/hooks';
import { SOURCES, ideasOf } from '@shared/news.js';
import { BRAND_MARKS } from '../../shared/brand-marks.js';
import { AskButton } from './Ask.jsx';
import { useData } from './data.js';
import { Meter, NumberCard, PictureCard } from '../src/components/PostCards.jsx';
import { SiteIcon } from '../src/components/SiteIcon.jsx';
import { Badge, Glyph, ICON } from './looks.jsx';
import { Rows } from './motion.jsx';
import { Names } from './Phone.jsx';
import { usePager } from './pager.js';
import { say } from './words.js';

const FILTERS = [['all', 'All'], ...SOURCES];
const DAYS_AT_ONCE = 4;
const STATE = { open: 'Open', merged: 'Merged', closed: 'Closed', draft: 'Draft' };

// Everyone's news, or one product's (`site:<id>`, `product:<id>`). A repo has no feed of its own to ask for.
export const newsPath = (of = '') => `/phone/news?${new URLSearchParams(of.startsWith('product:') ? { of } : { site: of.startsWith('site:') ? of.slice(5) : 'all' })}`;
const isRepo = (key) => key.startsWith('repo:');

// Home is what's new across your products, newest day first. The products are a row on top: tapping
// one (or the logo on a post) turns Home into its own feed, as a profile on X does. A row about a
// number opens it on Trends.
export function News({ of, sites, look, open, show, goals, add, ask, fresh }) {
  const mine = useData(of && !isRepo(of) ? newsPath(of) : '');
  // Opening on one product asks for that first, then for the rest.
  const rest = useRef(false);
  rest.current ||= !of || isRepo(of) || Boolean(mine.data || mine.error);
  const all = useData(rest.current ? newsPath() : '');
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(DAYS_AT_ONCE);
  useEffect(() => { if (fresh) { mine.retry(); all.retry(); } }, [fresh]);
  useEffect(() => setShown(DAYS_AT_ONCE), [of]); // the filter stays, where that product has it
  const whole = all.of ? all.data : null;
  const people = [
    ...(whole?.products || sites.map((s) => ({ key: `site:${s.id}`, name: s.name, site: s.id, host: '', value: null }))),
    ...(whole?.repos || []).map((r) => ({ ...r, key: `repo:${r.full}` })),
  ];
  const one = people.find((p) => p.key === of);
  // What the whole feed already has about this product shows at once; its own fuller feed takes over.
  const part = (d) => ({ ...d, rows: d.rows.filter((r) => r.key === of || (isRepo(of) && r.repos.includes(of.slice(5)))) });
  const data = !of ? whole : mine.data && !isRepo(of) && mine.of === newsPath(of) ? mine.data : whole && { ...whole, facts: [], warnings: whole.warnings.filter((w) => w.key === of), days: whole.days.map(part).filter((d) => d.rows.length) };
  const { error, retry } = of && mine.error ? mine : all;

  const tabs = FILTERS.filter(([key]) => key === 'all' || data?.days.some((d) => d.rows.some((r) => r.sources.includes(key))) || data?.warnings.some((w) => w.source === key)).map(([id, name]) => ({ id, name }));
  const on = tabs.some((t) => t.id === filter) ? filter : 'all';
  const pick = (id) => { setFilter(id); setShown(DAYS_AT_ONCE); };
  const { root, page, turn } = usePager({ tabs: tabs.map((t) => t.id), on, pick });
  const days = (data?.days || []).map((d) => ({ ...d, rows: d.rows.filter((r) => on === 'all' || r.sources.includes(on)) })).filter((d) => d.rows.length);
  const warnings = (data?.warnings || []).filter((w) => on === 'all' || w.source === on);
  const where = one ? one.full || one.host || 'No website' : people.length === 1 ? `At ${people[0].name}` : 'All products';
  const about = `Home: what’s new ${one ? `at ${one.name}` : 'across their products'}. ${days.slice(0, 3).flatMap((d) => d.rows.map((r) => `${d.on}: ${r.product}, ${r.title}`)).slice(0, 8).join('; ')}`;
  const body = () => {
    if (error && !data) return <div class="quiet"><p>Couldn’t load what’s new.</p><button type="button" class="more" onClick={retry}>Try again</button></div>;
    if (!data) return <div class="wait-short" role="status" aria-label="Loading" />;
    return (
      <>
        {!days.length && !warnings.length && <p class="quiet">{one ? 'Nothing in the last 8 weeks. Results, releases, issues, posts and mentions show up here.' : 'Nothing yet. Goals reached, installs, releases, issues, posts and mentions show up here.'}</p>}
        {days.slice(0, shown).map((d) => (
          <div key={d.date} class="news-run">
            <Rows className="posts" items={d.rows} id={(r) => r.id} row={(r) => <Row r={r} when={d.when} open={open} show={show} ask={ask} look={r.key !== of && people.some((p) => p.key === r.key) ? look : null} />} />
          </div>
        ))}
        {days.length > shown && <button type="button" class="more" onClick={() => setShown(shown + DAYS_AT_ONCE)}>Show earlier</button>}
        {data.errors.length > 0 && <p class="note">Some of this couldn’t be read just now.</p>}
      </>
    );
  };
  return (
    <main class="home news" ref={root}>
      <Names numbers={tabs} metric={on} pick={pick} label="Show" />
      <div class="hero news-top">
        <div><h1>{one?.name || 'What’s new'}</h1><p class="said">{where}</p></div>
        <span class="acts"><AskButton onClick={() => ask({ kind: 'timeline', about })} /><button type="button" class="round" aria-label="Add something you did" onClick={add}><Glyph d={ICON.plus} size={20} /></button></span>
      </div>
      <section class="sheet">
        {people.length > 1 && <People people={people} on={of} look={look} />}
        {one && <About one={one} facts={data?.facts || []} open={open} goals={goals} />}
        {warnings.length > 0 && <Rows className="posts warns" items={warnings} id={(w) => w.id} row={(w) => <Warning w={w} />} />}
        <div class="page" ref={page}><div class="fill" key={`${of}${turn}`}>{body()}</div></div>
      </section>
    </main>
  );
}

const Face = ({ of: p }) => (p.full ? <Badge kind="github" /> : <SiteIcon site={{ id: p.site, label: p.name, host: p.host }} />);
const stars = (r) => (r.stars === 1 ? 'star' : 'stars');

// Your products and open source, each with its main number. `on`: whose feed this is, '' for everyone's.
function People({ people, on, look }) {
  const row = useRef(null);
  useEffect(() => {
    const b = row.current?.querySelector('[aria-pressed=true]');
    if (b) row.current.scrollTo({ left: b.offsetLeft - 90, behavior: 'smooth' });
  }, [on, people.length]);
  return (
    <div class="people" ref={row} role="group" aria-label="Your products">
      <button type="button" aria-pressed={!on} onClick={() => look('')}><span><b>All</b><small>products</small></span></button>
      {people.map((p) => (
        <button type="button" key={p.key} aria-pressed={p.key === on} onClick={() => look(p.key === on ? '' : p.key)}>
          <Face of={p} />
          <span><b class="one">{p.name}</b><small class="one">{p.full ? `${say(p.stars)} ${stars(p)}` : p.value === null ? p.host || 'No numbers yet' : `${say(p.value)} ${p.label}`}</small></span>
        </button>
      ))}
    </div>
  );
}

// The top of one product's feed: its numbers, each opening its line on Trends, and where to go from here.
function About({ one, facts, open, goals }) {
  const list = one.full
    ? [[one.stars, stars(one)], [one.gained, 'new stars'], [one.downloads, 'downloads'], [one.issues, one.issues === 1 ? 'open issue' : 'open issues'], [one.pulls, one.pulls === 1 ? 'open pull request' : 'open pull requests']].filter(([n], i) => !i || n > 0).map(([n, label]) => ({ n, label, was: null }))
    : facts.length || one.value === null ? facts : [{ n: one.value, label: one.label, was: one.was, metric: one.metric }];
  return (
    <div class="about">
      {one.about && <p>{one.about}</p>}
      {list.length > 0 && <p class="counts">{list.map((f) => {
        const said = <><b>{say(f.n)}</b> {f.label}{f.was > 0 && `, was ${say(f.was)}`}</>;
        return f.metric && one.site ? <button type="button" key={f.label} onClick={() => open({ site: one.site, metric: f.metric })}>{said}</button> : <span key={f.label}>{said}</span>;
      })}</p>}
      {!one.full && list.length > 0 && <p class="note">Last 28 days{list.some((f) => f.label === 'stars') && ', stars in total'}</p>}
      <div class="about-to">
        {one.site && <button type="button" onClick={() => open({ site: one.site, metric: one.metric || '' })}>Trends</button>}
        {one.site && goals && <button type="button" onClick={() => goals({ id: one.site, name: one.name })}>Goals</button>}
        {/* Outside pages leave the iPhone app for the browser. */}
        {(one.url || one.host) && <a href={one.url || `https://${one.host}`} target="_blank" rel="noopener" draggable={false}>{one.full ? 'Open on GitHub' : 'Open site'}</a>}
      </div>
    </div>
  );
}

// Nearly full: above the posts until it's fixed. Opens where it's fixed, when that's known.
function Warning({ w }) {
  const Line = w.url ? 'a' : 'span';
  return (
    <Line class="tap" {...(w.url ? { href: w.url, target: '_blank', rel: 'noopener', draggable: false } : {})}>
      <span class="face"><SiteIcon site={{ id: w.site, label: w.product, host: w.host, demo: w.demo }} /><Mark r={{ logo: w.logo, icon: 'alert' }} /></span>
      <span class="grow"><span class="post-top"><b>{w.product}</b> {[w.from, 'Now'].filter(Boolean).join(' · ')}</span><span class="lines">{w.title}</span><Meter share={w.share} full={w.full} /><small>{w.app}: {w.detail}</small>
        <span class="tags"><span class={`state state-${w.full ? 'down' : 'warn'}`}>{w.full ? 'Full' : 'Nearly full'}</span></span>
      </span>
    </Line>
  );
}

// The logo of where it came from, or an icon for what it is.
const Mark = ({ r }) => (Object.hasOwn(BRAND_MARKS, r.logo) ? <span class="badge logo badge-small"><svg aria-hidden="true" width={16} height={16} viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: BRAND_MARKS[r.logo] }} /></span> : <Badge kind={r.icon} small />);

// One post, as on X: "Sample app @github · Yesterday" over the news, then what kind it is as a tag.
// `when`: its day. `look` opens the product's own feed from its logo.
function Row({ look, ...p }) {
  const { r, ask } = p;
  const about = `${r.product}, ${r.date}, from ${r.from || 'Kauzl'}: ${r.news}`;
  return <><Post {...p} />{look && <button type="button" class="post-who" aria-label={`Show only ${r.product}`} onClick={() => look(r.key)} />}<button type="button" class="post-ask" aria-label={`Ask AI about ${r.title}`} onClick={() => ask({ kind: 'post', name: r.product, site: r.site || 'all', ideas: ideasOf(r.kind), about })}><Glyph d={ICON.ask} size={18} width={1.9} /></button></>;
}

function Post({ r, when, open, show }) {
  const rest = [r.from, when].filter(Boolean).join(' · ');
  const more = r.more.charAt(0).toUpperCase() + r.more.slice(1);
  const inside = (
    <>
      <span class="face"><SiteIcon site={{ id: r.site, label: r.product, host: r.host, demo: r.demo }} /><Mark r={r} /></span>
      <span class="grow"><span class="post-top"><b>{r.product}</b> {rest}</span>{r.figures.length > 0 ? <NumberCard figures={r.figures} tone={r.link && r.kind === 'link' && r.figures[0].note ? 'up' : r.tone} day={when} date={r.date} /> : <><span class="lines">{r.title}</span>{more && <small class="lines">{more}</small>}</>}{r.picture && <PictureCard src={r.picture} host={r.host} />}{r.tie && <small class="tie">{r.tie}</small>}
        <span class="tags"><span class={`state state-${r.tone}`}>{r.what}</span>{r.state && <span class={`state state-${r.state}`}>{STATE[r.state] || r.state}</span>}</span>
      </span>
    </>
  );
  if (r.metric && r.site) return <button type="button" class="tap" onClick={() => open({ site: r.site, metric: r.metric })}>{inside}</button>;
  if (r.link) return <button type="button" class="tap" onClick={() => show({ name: r.link, site: r.site, product: r.product })}>{inside}</button>;
  if (r.links) return <button type="button" class="tap" onClick={() => open({ site: r.site, metric: 'visits', look: 'link' })}>{inside}</button>;
  // Outside pages leave the iPhone app for the browser.
  if (r.url) return <a class="tap" draggable={false} href={r.url} target="_blank" rel="noopener">{inside}</a>;
  return inside;
}
