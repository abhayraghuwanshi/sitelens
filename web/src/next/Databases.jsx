// Databases: what's going on in each one (server/database-story.mjs writes it). From a product, only the
// ones it uses. ?query=<database>, or ?query=any for the first: ask it a question and see the rows.
import { api, qs } from '../api.js';
import { dayLabel } from '../day.js';
import { useAsync } from '../hooks.js';
import { Empty, ErrorState, Loading } from '../components/ui.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Icon } from '../components/icons.jsx';
import { RunQuery } from './RunQuery.jsx';
import { Ask, Cards, Days, Glance, Lead, Part, Ranked, Story } from './Story.jsx';
import { useName } from './trail.js';

const formLink = (query) => `#/account?${new URLSearchParams({ i: 'metrics', ...query })}`;
const editLink = (id) => formLink({ source: id });
const jobLink = (p) => `#/site/${p.site}/timeline?by=job&f=${p.job}`;
export const queryLink = (site, item = 'any') => `#/${site ? `site/${encodeURIComponent(site)}/` : ''}databases?query=${encodeURIComponent(item)}`;

export function Databases({ range, params }) {
  const site = params.get('site') || '';
  return params.get('query') ? <RunQuery picked={params.get('query')} site={site} /> : <Told range={range} site={site} item={params.get('item') || ''} />;
}

function Told({ range, site, item }) {
  const data = useAsync(() => api.get(`/databases${site ? `/${site}` : ''}${qs({ range })}`), [site, range]);
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading height={360} />;
  const stories = data.data.databases.map((d) => d.story);
  const add = formLink({ source: 'new', ...(site ? { site } : {}) });
  if (!stories.length) return <None site={site} add={add} />;
  const one = stories.find((s) => s.id === item) || (site && stories.length === 1 ? stories[0] : null);
  if (item && !one) return <Empty title="Not here any more">This database was removed, or this product doesn’t use it. <a href="#/databases">All databases</a></Empty>;
  return one ? <Database key={one.id} s={one} dates={data.data.range.dates} site={site} all={!item} /> : <Every stories={stories} site={site} add={add} />;
}

const None = ({ site, add }) => (
  <div class="state">
    <h3>{site ? 'No database here yet' : 'No databases yet'}</h3>
    <p>{site ? 'Add one, or open one you have and tick this product in it.' : 'Add Supabase, Upstash, Neon, Postgres, MySQL, PlanetScale, Turso or Cloudflare D1. Kauzl can count the people in it, and says when it’s filling up.'}</p>
    <a class="btn primary" href={add}>Add a database</a> {site && <a class="btn ghost" href="#/databases">All databases</a>}
  </div>
);

// Every one of them, what's wrong first.
function Every({ stories, site, add }) {
  const href = (id) => `#/${site ? `site/${site}/` : ''}databases?item=${encodeURIComponent(id)}`;
  const list = [...stories].sort((a, b) => b.wrong - a.wrong);
  return (
    <>
      <div class="st-top">
        {stories.some((s) => s.canAsk) && <a class="btn" href={queryLink(site)}><Icon name="play" size={13} /> Run a query</a>}
        <a class="btn" href={add}><Icon name="plus" size={14} /> Add a database</a>
      </div>
      <Cards>
        {list.map((s) => <Glance key={s.id} href={href(s.id)} icon={<BrandIcon name={s.brand} small />} name={s.name} place={s.place} title={s.head.title} text={s.head.text} art={s.head.art} say={s.head.say}
          foot={[...s.parts.slice(0, 2).map((p) => p.title), !site && s.sites.map((x) => x.label).join(', ')].filter(Boolean).join(' · ')} />)}
      </Cards>
    </>
  );
}

const MB = 1024 ** 2;
const bytes = (v) => (v >= 1024 * MB ? `${(v / 1024 / MB).toFixed(1)} GB` : v >= MB ? `${(v / MB).toFixed(v < 10 * MB ? 1 : 0)} MB` : `${Math.round(v / 1024)} KB`);
const money = (currency) => (v) => new Intl.NumberFormat('en-US', { style: 'currency', currency, trailingZeroDisplay: 'stripIfInteger' }).format(v);

function Database({ s, dates, site, all }) {
  useName(s.name);
  const line = ({ bytes: size, currency, ...graph }, href) => <Days href={href} {...graph} dates={dates} labels={dates.map(dayLabel)} {...(size ? { format: bytes } : currency ? { format: money(currency) } : {})} />;
  const body = (p) => <>{p.fix && <p><a class="btn primary" href={editLink(s.id)}>Fix the connection</a></p>}{p.graph && line(p.graph, p.job && jobLink(p))}</>;
  return (
    <Story aside={<>
      {s.from.map((f) => <Ranked key={f.key} title={f.title} rows={f.rows} />)}
      <section class="st-box st-do" aria-label={s.name}>
        {s.canAsk && <a href={queryLink(site, s.id)}>Run a query</a>}
        <a href={editLink(s.id)}>Change its settings</a>
        {all && <a href="#/databases">All databases</a>}
        {s.notes.map((n) => <p key={n}>{n}</p>)}
      </section>
    </>}>
      <Lead icon={<BrandIcon name={s.brand} small />} name={s.name} place={s.place} title={s.head.title} text={s.head.text} art={s.head.art} say={s.head.say}>{body(s.head)}</Lead>
      {s.askPeople && <Ask title="Count the people in it" text="Ask it a question once, like how many signed up each day. The answer comes in every day, here and on Home." act="Ask it something" href={queryLink(site, s.id)} />}
      {s.parts.map((p) => <Part key={p.key} title={p.title} text={p.text} art={p.art} say={p.say}>{body(p)}</Part>)}
      {s.account && <Ask title={s.account.act} text={s.account.text} act="Add it" href={editLink(s.id)} />}
    </Story>
  );
}
