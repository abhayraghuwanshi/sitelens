import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { useKeyboard } from './Ask.jsx';
import { change as changeData, forget, useData } from './data.js';
import { useDraft } from './drafts.js';
import { add, choices, pageOf, remove, results } from './goals.js';
import { Glyph, ICON } from './looks.jsx';
import { menuPath } from './Trends.jsx';
import { switchesOf, turned } from './trends.js';

const FEW = 6;
const MOST = 12; // a site's file holds this many
const COUNTS = { installs: 'From its store page', downloads: 'From your GitHub releases', stars: 'New stars on GitHub', pulls: 'Raised on GitHub', deploys: 'Went live on your host' };
const says = (g) => (g.source === 'page' ? `Visits to ${g.match}` : COUNTS[g.source] || g.match);

const fileOf = (site) => `/sites/${site.id}/config`;
const ALL = { id: 'all', name: 'All sites' };
// Goals belong to a website. All sites together, and a product without one, only have what Trends shows.
const bare = (site) => site.id === 'all' || Boolean(site.alone);

// The Goals button in the owl's menu opens this: a site's goals, and which numbers Trends shows for it.
// One site goes straight to its own; All sites asks which one, and `back` goes to that list again.
export function Goals({ is, sites, site: picked, pick, back, close, saved, turnedOff }) {
  const height = useKeyboard();
  const site = picked && (sites.find((s) => s.id === picked.id) || picked);
  const title = site && bare(site) ? 'Shown in Trends' : 'Goals';
  // With one site, all of them is that one.
  const shown = site && <Shown key={site.id} site={site} places={sites.length === 1 ? [site.id, 'all'] : [site.id]} turnedOff={turnedOff} titled={!bare(site)} />;
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label={title} style={height ? { bottom: 'auto', height: `${height}px` } : undefined}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card goals">
        <header>{back && <button type="button" class="round" aria-label="Back" onClick={back}><Glyph d={ICON.back} size={20} width={2.2} /></button>}<span class="grow"><h2>{title}</h2><small>{site ? site.name : 'What matters to you, and what Trends shows'}</small></span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        {site && (bare(site) ? <div class="scrolls">{shown}</div> : <Site key={site.id} site={site} shown={shown} done={() => { forget(fileOf(site)); saved(); }} />)}
        {(back || !site) && <ul class="scrolls goal-sites" hidden={Boolean(site)}>{[...(sites.length > 1 ? [ALL] : []), ...sites].map((s) => (bare(s) ? <BareRow key={s.id} site={s} open={() => pick(s)} /> : <SiteRow key={s.id} site={s} open={() => pick(s)} />))}</ul>}
      </div>
    </div>
  );
}

const BareRow = ({ site, open }) => <li><button type="button" onClick={open}><span class="grow one">{site.name}</span><small>Shown in Trends</small><Glyph d={ICON.go} size={18} width={2} /></button></li>;

function SiteRow({ site, open }) {
  const { data, error } = useData(fileOf(site));
  const n = results(data?.config?.goals || []).length;
  return <li><button type="button" onClick={open}><span class="grow one">{site.name}</span><small>{error ? 'Couldn’t check' : !data ? '' : n ? `${n} goal${n === 1 ? '' : 's'}` : 'Set goals'}</small><Glyph d={ICON.go} size={18} width={2} /></button></li>;
}

// Every number Trends has for this site, each with a switch that saves by itself. Off is only out of Trends.
function Shown({ site, places, turnedOff, titled }) {
  const menu = useData(menuPath(site.id));
  const file = useData(bare(site) ? '' : fileOf(site));
  const [busy, setBusy] = useState([]);
  const [error, setError] = useState('');
  const data = menu.waiting ? null : menu.data;
  const ready = data?.choices && (bare(site) || file.data || file.error);
  const list = switchesOf(data, results(file.data?.config?.goals || []).map((g) => g.label));
  const turn = async ({ id, on }) => {
    const show = (to) => places.forEach((p) => changeData(menuPath(p), (m) => turned(m, id, to)));
    setError('');
    setBusy((b) => [...b, id]);
    show(!on);
    try {
      await api.post('/phone/shown', { site: site.id, id, on: !on });
      show(!on);
      if (on) turnedOff(places, id);
    } catch (err) { show(on); setError(err.message); }
    setBusy((b) => b.filter((x) => x !== id));
  };
  if (ready && !list.length) return titled ? null : <p class="note">No numbers here yet. What you connect shows up here.</p>;
  return (
    <section class="shown" aria-label="Shown in Trends">
      {titled && <h3>Shown in Trends</h3>}
      {menu.error ? <p class="note bad">Couldn’t load the numbers. <button type="button" class="more" onClick={menu.retry}>Try again</button></p> : !ready && <p class="note" role="status">Loading</p>}
      {ready && <ul>{list.map((n) => (
        <li key={n.id}><button type="button" role="switch" aria-checked={n.on} aria-disabled={n.last || busy.includes(n.id)} onClick={() => { if (!n.last && !busy.includes(n.id)) turn(n); }}><span class="grow"><span class="one">{n.name}</span>{n.last && <small>One has to stay on</small>}</span><i class="switch" aria-hidden="true" /></button></li>
      ))}</ul>}
      {error && <p class="note bad" role="alert">{error}</p>}
      {ready && <p class="note">Turning one off only takes it out of Trends. Kauzl still counts it.</p>}
    </section>
  );
}

function Site({ site, shown, done }) {
  useState(() => forget(fileOf(site))); // about to be edited
  const config = useData(fileOf(site));
  const products = useData('/products');
  if (config.error || products.error) return <><p class="note bad">Couldn’t load this site’s goals.</p><button type="button" class="wide" onClick={() => { config.retry(); products.retry(); }}>Try again</button></>;
  if (!config.data || !products.data) return <p class="note" role="status">Loading</p>;
  if (site.id === 'demo') return <Sample goals={results(config.data.config?.goals || [])} shown={shown} />;
  const product = products.data.products.find((p) => p.siteId === site.id);
  return <Edit site={site} file={config.data} store={product?.extensionIds || []} repos={Boolean(product?.repos?.length)} shown={shown} done={done} />;
}

// The built-in sample site: its goals show what one looks like, and can't be changed.
function Sample({ goals, shown }) {
  return (
    <div class="scrolls">
      <ul>{goals.map((g) => <li key={g.source + g.match}><span class="grow"><span class="one">{g.label}</span><small class="one">{says(g)}</small></span></li>)}</ul>
      <p class="note">This is the sample site, so its goals can’t be changed. Add your own app in Settings to set goals for it.</p>
      {shown}
    </div>
  );
}

function Edit({ site, file, store, repos, shown, done }) {
  const [draft, change, kept] = useDraft(`goals ${site.id}`, { goals: null, page: '' });
  const { page } = draft;
  const goals = draft.goals || file.config?.goals || [];
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sent = useData(`/outcomes/goals?${new URLSearchParams({ site: site.id, store: store.length ? '1' : '', repos: repos ? '1' : '' })}`);
  const list = results(goals);
  const more = choices({ goals, events: sent.data?.events, suggested: sent.data?.suggested, store, repos, hosted: sent.data?.hosted });
  const full = goals.length >= MOST;
  const path = pageOf(page);
  const put = (g) => { setError(''); change({ goals: add(goals, g) }); };
  const save = async () => {
    setBusy(true);
    setError('');
    try { await api.post(`/sites/${site.id}/config/goals`, { goals, to: 'kauzl' }); kept(); done(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <>
      <div class="scrolls">
        {list.length ? <ul>{list.map((g) => <li key={g.source + g.match}><span class="grow"><span class="one">{g.label}</span><small class="one">{says(g)}</small></span><button type="button" class="round" aria-label={`Remove ${g.label}`} onClick={() => change({ goals: remove(goals, g) })}><Glyph d={ICON.close} size={16} width={2} /></button></li>)}</ul>
          : <p class="note">No goals yet. Pick what counts as a win for this site.</p>}
        {shown}
        {full ? <p class="note">That’s the most a site can have. Remove one to add another.</p> : (
          <>
            <h3>Add a goal</h3>
            {!sent.data && !sent.error && <p class="note" role="status">Checking what your site tracks</p>}
            {sent.error && <p class="note">Couldn’t check what your site tracks. <button type="button" class="more" onClick={sent.retry}>Try again</button></p>}
            {sent.data && !more.length && <p class="note">Nothing else is tracked on this site yet. You can count visits to a page.</p>}
            <ul>{(all ? more : more.slice(0, FEW)).map((g) => <li key={g.source + g.match}><span class="grow"><span class="one">{g.label}</span><small class="one">{g.source === 'event' ? `${g.people.toLocaleString('en-US')} ${g.people === 1 ? 'person' : 'people'} in 28 days` : says(g)}</small></span><button type="button" class="round" aria-label={`Add ${g.label}`} onClick={() => put(g)}><Glyph d={ICON.plus} size={18} /></button></li>)}</ul>
            {!all && more.length > FEW && <button type="button" class="more" onClick={() => setAll(true)}>Show {more.length - FEW} more</button>}
            {!store.length && <p class="note">Have an app or extension? Add its store page to this site in Settings and its downloads can be a goal here.</p>}
            <form class="page-goal" onSubmit={(e) => { e.preventDefault(); if (path) { put({ source: 'page', match: path, label: `Visited ${path}`.slice(0, 60) }); change({ page: '' }); } }}>
              <input type="text" inputmode="url" autocapitalize="off" autocomplete="off" aria-label="A page to count visits to" placeholder="Or a page, like /pricing" value={page} onInput={(e) => change({ page: e.currentTarget.value })} maxLength={200} />
              <button type="submit" class="round" aria-label="Add this page" disabled={!path}><Glyph d={ICON.plus} size={20} /></button>
            </form>
          </>
        )}
      </div>
      {file.source?.type === 'repo' && draft.goals && <p class="note">These goals come from a file on GitHub. After saving, Kauzl uses its own copy instead.</p>}
      {error && <p class="note bad" role="alert">{error}</p>}
      <button type="button" class="main" disabled={busy || !draft.goals} onClick={save}>{busy ? 'Saving' : 'Save'}</button>
    </>
  );
}
