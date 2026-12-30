import { formatNumber, formatDate } from '@shared/format.js';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Empty, Loading, ErrorState } from '../components/ui.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Icon } from '../components/icons.jsx';
import { Bento } from '../components/Bento.jsx';
import { ProductPage } from '../components/ProductPage.jsx';
import { RunQuery } from './RunQuery.jsx';

const dayLabel = (iso) => formatDate(iso.replaceAll('-', ''));
const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;
const TIGHT = 0.8; // the share the alerts warn at, unless changed
const cash = (currency) => (amount) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
const size = (b) => (b >= GB ? `${Number((b / GB).toFixed(1))} GB` : b >= MB ? `${Number((b / MB).toFixed(b < 10 * MB ? 1 : 0))} MB` : b > 0 ? `${Math.max(1, Math.round(b / KB))} KB` : '0 MB');
const show = (n, v = n.value) => (n.unit === 'bytes' ? size(v) : formatNumber(v));
const share = (n) => (n.of ? n.value / n.of : 0);
const percent = (n) => (share(n) > 0 && share(n) < 0.01 ? 'under 1%' : `${Math.floor(share(n) * 100)}%`);
export const TROUBLE = { paused: 'Paused', spent: 'Commands used up', down: 'Not answering', locked: 'Can’t sign in', error: 'Couldn’t check' };

// Upstash is keys and values, with nothing to SELECT from.
const canQuery = (db) => db.key !== 'upstash';
const formLink = (query) => `#/account?${new URLSearchParams({ i: 'metrics', ...query })}`;

// Your databases. Each has the same page as a host, an app or a repo: how full it is, what it's
// used for, and its biggest tables. From a site, only the ones that site uses.
// ?query=<database>, or ?query=any for the first: write a query and see its rows.
export function Databases({ range, params }) {
  return params.get('query') ? <RunQuery picked={params.get('query')} site={params.get('site') || ''} /> : <Numbers range={range} params={params} />;
}

export const queryLink = (site, item = 'any') => `#/${site ? `site/${encodeURIComponent(site)}/` : ''}databases?query=${encodeURIComponent(item)}`;

function Numbers({ range, params }) {
  const site = params.get('site') || '';
  const data = useAsync(() => api.get(`/databases${site ? `/${site}` : ''}${qs({ range })}`), [site, range]);
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading height={360} />;
  const { databases } = data.data;
  const add = formLink({ source: 'new', to: 'page', ...(site ? { site } : {}) });

  if (!databases.length) {
    return (
      <div class="state">
        <h3>{site ? 'No database on this site' : 'No databases yet'}</h3>
        <p>{site ? 'Add one, or open one you have and tick this site in it.' : 'Add Supabase, Upstash, Neon, Postgres, MySQL, PlanetScale, Turso or Cloudflare D1 to see how full it is and be warned before it runs out.'}</p>
        <a class="btn primary" href={add}>Add a database</a> {site && <a class="btn ghost" href="#/databases">All databases</a>}
      </div>
    );
  }
  const item = params.get('item') || '';
  const one = databases.find((d) => d.item === item) || (site && databases.length === 1 ? databases[0] : null);
  if (item && !one) return <Empty title="Not here any more">This database was removed, or this site doesn’t use it. <a href="#/databases">All databases</a></Empty>;
  if (one) {
    return (
      <>
        <DatabasePage key={one.item} db={one} range={data.data.range} site={site} />
        {!item && <p class="note"><a href="#/databases">All databases</a></p>}
      </>
    );
  }
  return <List databases={databases} range={data.data.range} sites={!site} add={add} query={databases.some(canQuery) && queryLink(site)} href={(d) => `#/${site ? `site/${site}/` : ''}databases?item=${encodeURIComponent(d.item)}`} />;
}

// What's wrong with it, or the limit it's close to. Nothing to say is said by staying quiet.
function statusOf(db, tight) {
  if (TROUBLE[db.state.key]) return { text: TROUBLE[db.state.key], full: true };
  return tight && { text: `${tight.label} ${percent(tight)} used`, full: share(tight) >= 1 };
}

// All of them at once, each with every number it has. The big one is what it's closest to running out of.
function List({ databases, range, sites, add, query, href }) {
  const tiles = databases.map((d) => {
    const tight = d.numbers.filter((n) => share(n) >= TIGHT).sort((a, b) => share(b) - share(a))[0];
    const main = tight || d.numbers.find((n) => n.key === 'size') || d.numbers[0];
    // The line under it is its own, or the first number's that has one.
    const drawn = [main, ...d.numbers].find((n) => (n?.days || []).filter(Number.isFinite).length > 2);
    const facts = d.numbers.filter((n) => n !== main).map((n) => ({ label: n.label, value: show(n), meta: n.of ? `of ${show(n, n.of)}` : n.meta, warn: share(n) >= TIGHT }));
    if (d.cost && d.cost.amount !== null) facts.push({ label: 'Cost', value: cash(d.cost.currency)(d.cost.amount), meta: d.cost.kind === 'invoice' ? 'last invoice' : 'this month so far' });
    if (d.tables.length) facts.push({ label: 'Biggest table', value: d.tables[0].name, meta: size(d.tables[0].bytes) });
    return {
      key: d.item, href: href(d), icon: <BrandIcon name={d.key} />, name: d.name, sub: [d.platform, d.plan].filter(Boolean).join(' · '), status: statusOf(d, tight),
      main: main && { value: show(main), label: main.label.toLowerCase(), meta: main.of ? `of ${show(main, main.of)}` : main.meta },
      ...(drawn ? { chart: { label: drawn.caption, values: drawn.days, dates: range.dates.map(dayLabel), format: (v) => show(drawn, v) } } : {}),
      say: TROUBLE[d.state.key] ? d.state.message : '', facts, tags: sites ? d.sites.map((s) => s.label) : [],
    };
  });
  return <Bento label={databases.length === 1 ? 'database' : 'databases'} tiles={tiles} actions={<div class="row gap-8">{query && <a class="btn" href={query}><Icon name="play" size={13} /> Run a query</a>}<a class="btn" href={add}>Add a database</a></div>} />;
}

function DatabasePage({ db, range, site }) {
  const { cost, state } = db;
  const numbers = db.numbers.map((n) => {
    const bytes = n.unit === 'bytes';
    return {
      key: n.key, label: n.label, value: show(n),
      meta: n.of ? <><span class={share(n) >= TIGHT ? 'text-bad' : undefined}>{percent(n)} of {show(n, n.of)}</span>{n.meta && ` · ${n.meta}`}</> : n.meta,
      caption: n.caption, area: n.bars,
      series: n.days && [{ label: n.label, values: bytes ? n.days.map((v) => (v === null ? null : v / MB)) : n.days }],
      ...(bytes ? { format: (v) => size(v * MB) } : {}),
    };
  });
  if (cost && cost.amount !== null) numbers.push({ key: 'cost', label: 'Cost', value: cash(cost.currency)(cost.amount), meta: cost.kind === 'invoice' ? `invoice of ${dayLabel(cost.day)}` : 'this month so far' });
  const lists = [
    ...(db.tables.length ? [{ key: 'tables', label: 'Biggest tables', rows: db.tables.map((t) => ({ name: t.name, value: t.bytes, note: Number.isFinite(t.rows) ? `${formatNumber(t.rows)} rows` : '' })), format: size, empty: '' }] : []),
    ...(cost?.parts.length ? [{ key: 'cost', label: 'Invoices', rows: cost.parts.map((p) => ({ name: dayLabel(p.name), value: p.amount })), format: cash(cost.currency), empty: '' }] : []),
  ];
  const trouble = TROUBLE[state.key];
  const edit = formLink({ source: db.item, to: 'page' });
  const more = db.canAccount && !db.account;
  const notes = [cost?.note, ...db.notes].filter(Boolean);
  return (
    <>
      {trouble && <p class="nx-note-line bad m-0" role="status">{state.message || trouble}{state.since && Date.now() - state.since > 3_600_000 ? ` Since ${dayLabel(new Date(state.since).toISOString().slice(0, 10))}.` : ''}</p>}
      <ProductPage icon={<BrandIcon name={db.key} small />} name={db.name} sub={[db.platform, db.plan && `${db.plan} plan`, db.sites.map((s) => s.label).join(', ')].filter(Boolean).join(' · ')}
        actions={<>{canQuery(db) && <a class="btn" href={queryLink(site, db.item)}><Icon name="play" size={13} /> Run a query</a>}<a class="btn ghost" href={edit}>Edit</a></>}
        numbers={numbers} dates={range.dates} labels={range.dates.map(dayLabel)} lists={lists}
        blocked={!numbers.length && <p class="note">{trouble ? 'Its numbers come back once it answers again.' : 'It answered, but shared no numbers.'}</p>}
        empty="Kauzl saves one reading a day, so the chart starts tomorrow."
        foot={(notes.length > 0 || more) && (
          <>
            {more && <p class="m-0"><a href={edit}>{db.key === 'upstash' ? 'Add your Upstash account key' : 'Add a Supabase access token'}</a> to see {db.key === 'upstash' ? 'commands used this month and your plan’s limits' : 'data sent out, requests, invoices, your plan’s limits, and whether it’s paused'}.</p>}
            {notes.map((n) => <p key={n} class="m-0">{n}</p>)}
          </>
        )} />
    </>
  );
}
