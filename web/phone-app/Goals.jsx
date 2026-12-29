import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { useKeyboard } from './Ask.jsx';
import { forget, useData } from './data.js';
import { add, choices, pageOf, remove, results } from './goals.js';
import { Glyph, ICON } from './looks.jsx';

const FEW = 6;
const MOST = 12; // a site's file holds this many
const COUNTS = { installs: 'From its store page', downloads: 'From your GitHub releases', stars: 'New stars on GitHub', pulls: 'Raised on GitHub', deploys: 'Went live on your host' };
const says = (g) => (g.source === 'page' ? `Visits to ${g.match}` : COUNTS[g.source] || g.match);

const fileOf = (site) => `/sites/${site.id}/config`;

// The Goals button in the owl's menu opens this. One site goes straight to its goals; All sites asks which one.
export function Goals({ is, sites, site, close, saved }) {
  const [picked, setPicked] = useState(() => { const one = site || (sites.length === 1 ? sites[0] : null); if (one) forget(fileOf(one)); return one; });
  const height = useKeyboard();
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label="Goals" style={height ? { bottom: 'auto', height: `${height}px` } : undefined}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card goals">
        <header><span><h2>Goals</h2><small>{picked ? picked.name : 'The results that matter to you, like sign-ups'}</small></span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        {picked ? <Site key={picked.id} site={picked} done={() => { forget(fileOf(picked)); saved(); close(); }} />
          : <ul class="scrolls goal-sites">{sites.map((s) => <SiteRow key={s.id} site={s} open={() => { forget(fileOf(s)); setPicked(s); }} />)}</ul>}
      </div>
    </div>
  );
}

function SiteRow({ site, open }) {
  const { data, error } = useData(fileOf(site));
  const n = results(data?.config?.goals || []).length;
  return <li><button type="button" onClick={open}><span class="grow one">{site.name}</span><small>{error ? 'Couldn’t check' : !data ? '' : n ? `${n} goal${n === 1 ? '' : 's'}` : 'Set goals'}</small><Glyph d={ICON.go} size={18} width={2} /></button></li>;
}

function Site({ site, done }) {
  const config = useData(fileOf(site));
  const products = useData('/products');
  if (config.error || products.error) return <><p class="note bad">Couldn’t load this site’s goals.</p><button type="button" class="wide" onClick={() => { config.retry(); products.retry(); }}>Try again</button></>;
  if (!config.data || !products.data) return <p class="note" role="status">Loading</p>;
  if (site.id === 'demo') return <Sample goals={results(config.data.config?.goals || [])} />;
  const product = products.data.products.find((p) => p.siteId === site.id);
  return <Edit site={site} file={config.data} store={product?.extensionIds || []} repos={Boolean(product?.repos?.length)} done={done} />;
}

// The built-in sample site: its goals show what one looks like, and can't be changed.
function Sample({ goals }) {
  return (
    <>
      <ul>{goals.map((g) => <li key={g.source + g.match}><span class="grow"><span class="one">{g.label}</span><small class="one">{says(g)}</small></span></li>)}</ul>
      <p class="note">This is the sample site, so its goals can’t be changed. Add your own app in Settings to set goals for it.</p>
    </>
  );
}

function Edit({ site, file, store, repos, done }) {
  const [before] = useState(() => file.config?.goals || []);
  const [goals, setGoals] = useState(before);
  const [page, setPage] = useState('');
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sent = useData(`/outcomes/goals?${new URLSearchParams({ site: site.id, store: store.length ? '1' : '', repos: repos ? '1' : '' })}`);
  const list = results(goals);
  const more = choices({ goals, events: sent.data?.events, suggested: sent.data?.suggested, store, repos, hosted: sent.data?.hosted });
  const full = goals.length >= MOST;
  const path = pageOf(page);
  const put = (g) => { setError(''); setGoals(add(goals, g)); };
  const save = async () => {
    setBusy(true);
    setError('');
    try { await api.post(`/sites/${site.id}/config/goals`, { goals, to: 'kauzl' }); done(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <>
      <div class="scrolls">
        {list.length ? <ul>{list.map((g) => <li key={g.source + g.match}><span class="grow"><span class="one">{g.label}</span><small class="one">{says(g)}</small></span><button type="button" class="round" aria-label={`Remove ${g.label}`} onClick={() => setGoals(remove(goals, g))}><Glyph d={ICON.close} size={16} width={2} /></button></li>)}</ul>
          : <p class="note">No goals yet. Pick what counts as a win for this site.</p>}
        {full ? <p class="note">That’s the most a site can have. Remove one to add another.</p> : (
          <>
            <h3>Add a goal</h3>
            {!sent.data && !sent.error && <p class="note" role="status">Checking what your site tracks</p>}
            {sent.error && <p class="note">Couldn’t check what your site tracks. <button type="button" class="more" onClick={sent.retry}>Try again</button></p>}
            {sent.data && !more.length && <p class="note">Nothing else is tracked on this site yet. You can count visits to a page.</p>}
            <ul>{(all ? more : more.slice(0, FEW)).map((g) => <li key={g.source + g.match}><span class="grow"><span class="one">{g.label}</span><small class="one">{g.source === 'event' ? `${g.people.toLocaleString('en-US')} ${g.people === 1 ? 'person' : 'people'} in 28 days` : says(g)}</small></span><button type="button" class="round" aria-label={`Add ${g.label}`} onClick={() => put(g)}><Glyph d={ICON.plus} size={18} /></button></li>)}</ul>
            {!all && more.length > FEW && <button type="button" class="more" onClick={() => setAll(true)}>Show {more.length - FEW} more</button>}
            {!store.length && <p class="note">Have an app or extension? Add its store page to this site in Settings and its downloads can be a goal here.</p>}
            <form class="page-goal" onSubmit={(e) => { e.preventDefault(); if (path) { put({ source: 'page', match: path, label: `Visited ${path}`.slice(0, 60) }); setPage(''); } }}>
              <input type="text" inputmode="url" autocapitalize="off" autocomplete="off" aria-label="A page to count visits to" placeholder="Or a page, like /pricing" value={page} onInput={(e) => setPage(e.currentTarget.value)} maxLength={200} />
              <button type="submit" class="round" aria-label="Add this page" disabled={!path}><Glyph d={ICON.plus} size={20} /></button>
            </form>
          </>
        )}
      </div>
      {file.source?.type === 'repo' && goals !== before && <p class="note">These goals come from a file on GitHub. After saving, Kauzl uses its own copy instead.</p>}
      {error && <p class="note bad" role="alert">{error}</p>}
      <button type="button" class="main" disabled={busy || goals === before} onClick={save}>{busy ? 'Saving' : 'Save'}</button>
    </>
  );
}
