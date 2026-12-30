import { useEffect, useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { Ask } from './Ask.jsx';
import { Bar, Panel } from './Bar.jsx';
import { forget, forgetNumbers, useData, useOld, warm } from './data.js';
import { Goals } from './Goals.jsx';
import { homePath } from './home.js';
import { Home } from './Home.jsx';
import { Slide, useLeaving } from './motion.jsx';
import { LimitSheet } from './LimitSheet.jsx';
import { LinkSheet } from './LinkSheet.jsx';
import { Settings } from './Settings.jsx';
import { CAN_SET, DESK, Empty, Trouble } from './states.jsx';
import { useSkin } from './skin.js';
import { postPath, ThingSheet } from './ThingSheet.jsx';
import { trendPath, Trends } from './Trends.jsx';
import { RANGES } from './trends.js';
import { since } from './words.js';

// The last view, so the app opens where you left it. Private windows may refuse storage.
const kept = () => { try { return JSON.parse(localStorage.getItem('kauzl-phone')) || {}; } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem('kauzl-phone', JSON.stringify(v)); } catch { /* fine without it */ } };

// A post, a GitHub issue or anything else to read; a link and a limit have sheets of their own.
const aThing = (it) => Boolean(it.post || it.item || it.thing);
const q = (o) => new URLSearchParams(o).toString();

export function Phone() {
  const [view, setView] = useState(() => ({ site: 'all', metric: '', range: '28d', tab: 'home', ...kept() }));
  const [panel, setPanel] = useState(false);
  const [adding, setAdding] = useState(false);
  const [goaling, setGoaling] = useState(false);
  const [asking, setAsking] = useState(null);
  const [link, setLink] = useState(null);
  const [shown, setShown] = useState(null); // stays while the sheet slides away
  const [fresh, setFresh] = useState(0);
  const set = (patch) => setView((v) => { const next = { ...v, ...patch }; keep({ site: next.site, metric: next.metric, range: next.range }); return next; });
  // Whose day Home shows: a site by its id, a product without one or a repo by its key.
  // An app without one is a place on Trends too, under its key.
  const alone = view.site.startsWith('product:');
  const of = view.site === 'all' ? view.of || '' : alone ? view.site : `site:${view.site}`;
  // Home is asked for with the menu, not after it: the app opens on it.
  useState(() => { if (view.tab === 'home') warm(homePath(of)); });
  const menu = useData(`/phone?${q({ site: view.site })}`);

  // A site that was removed, or a menu that no longer has the chosen number.
  useEffect(() => { if (!menu.waiting && menu.error?.kind === 'validation' && view.site !== 'all') set({ site: 'all' }); }, [menu.error]);
  const [last, setLast] = useState(null);
  useEffect(() => { if (menu.data) setLast(menu.data); }, [menu.data]);
  const numbers = menu.data?.numbers || last?.numbers || [];
  const sites = menu.data?.sites || last?.sites || [];
  const webs = sites.filter((s) => !s.alone); // goals and posts belong to a website
  // Opens on what matters: your first goal, else visits, else what has something to show.
  const metric = numbers.some((n) => n.id === view.metric) ? view.metric
    : (numbers.find((n) => n.id.startsWith('goal:') && !n.quiet) || numbers.find((n) => n.id === 'visits' && !n.quiet) || numbers.find((n) => n.id !== 'live' && !n.quiet) || numbers[0])?.id || '';
  const range = RANGES.some(([id]) => id === view.range) ? view.range : '28d';
  const trends = view.tab === 'timeline';
  useSkin();
  useEffect(() => {
    // The other tab loads early, so changing to it is instant.
    if (!metric || view.tab === 'settings') return undefined;
    const next = trends ? homePath(of) : trendPath({ site: view.site, metric, range });
    const id = setTimeout(() => warm(next), 900);
    return () => clearTimeout(id);
  }, [metric, range, of, view.tab]);
  const panelIs = useLeaving(panel, 180);
  const addIs = useLeaving(adding, 260);
  const goalsIs = useLeaving(goaling, 260);
  const linkIs = useLeaving(Boolean(link), 260);
  const askIs = useLeaving(Boolean(asking), 260);
  // A row on Home opens its own site's number; going back to Home shows the sites you had there.
  const open = (to) => { scrollTo(0, 0); set({ tab: 'timeline', look: '', ...to, from: view.site }); };
  const show = (it) => { setShown(it); setLink(it); };
  // A product on Home is the one you're looking at, on Trends too. One without any numbers there, or a
  // repo, is only on Home (`of`).
  const look = (key) => { scrollTo(0, 0); set(key.startsWith('site:') ? { site: key.slice(5), of: '', from: '' } : sites.some((s) => s.id === key) ? { site: key, of: '', from: '' } : { site: 'all', of: key, from: '' }); };
  const go = (tab) => { if (tab !== view.tab) scrollTo(0, 0); set({ tab, look: '', first: '', ...(tab === 'home' && view.from ? { site: view.from, from: '' } : {}) }); setPanel(false); };
  const pick = (id) => { scrollTo(0, 0); set({ metric: id }); setPanel(false); };
  const site = sites.find((s) => s.id === view.site);
  // Added, connected or removed something: the numbers are asked for again. What's gone isn't looked at any more.
  const changed = (gone) => { forgetNumbers(); setFresh((n) => n + 1); if (gone && gone === of) set({ site: 'all', of: '', from: '' }); else menu.retry(); };
  const start = () => { scrollTo(0, 0); set({ tab: 'settings', first: 'add' }); };
  const leave = (then) => () => { setPanel(false); then(); };

  return (
    <div class="phone">
      {view.tab === 'settings' ? <Settings key={view.first || ''} canSet={CAN_SET} first={view.first} goals={setGoaling} changed={changed} />
        : menu.error && !numbers.length ? <Trouble error={menu.error} retry={menu.retry} />
        : view.tab === 'home' && sites.length ? <Home of={of} sites={sites} look={look} open={open} show={show} ask={setAsking} fresh={fresh} add={CAN_SET && sites.every((s) => s.id === 'demo') ? start : null} />
          : !numbers.length ? (menu.data && !menu.waiting ? <Empty add={CAN_SET ? start : null} /> : <div class="wait" role="status" aria-label="Loading" />)
            : <Trends site={view.site} siteName={site?.name || 'All your sites'} sites={sites} metric={metric} range={range} numbers={numbers} first={view.look} pick={pick} go={(id) => { scrollTo(0, 0); set({ site: id, metric: 'visits', of: '', from: '' }); }} ask={setAsking} show={show} />}
      {panel && <button type="button" class="scrim" aria-label="Close" onClick={() => setPanel(false)} />}
      {panelIs && (
        <Panel is={panelIs} home={!trends} of={of} site={view.site} sites={sites} look={look} range={range}
          setSite={(id) => set({ site: id, of: '', from: '' })} setRange={trends && metric !== 'live' ? (id) => set({ range: id }) : null}
          add={!trends && sites.length > 0 ? leave(() => setAdding(true)) : null} settings={() => go('settings')} goals={CAN_SET && webs.length > 0 ? leave(() => setGoaling(true)) : null} />
      )}
      {view.tab !== 'settings' && <Old />}
      <Bar tab={view.tab} go={go} numbers={numbers} metric={metric} pick={pick} name={site?.name || (trends ? 'All sites' : 'All products')} panel={panel} toggle={() => setPanel(!panel)} />
      {askIs && <Ask is={askIs} topic={asking} site={alone ? 'all' : view.site} name={site?.name || 'All sites'} close={() => setAsking(null)} />}
      {linkIs && shown.limit && <LimitSheet is={linkIs} w={shown.limit} close={() => setLink(null)} />}
      {linkIs && aThing(shown) && <ThingSheet key={JSON.stringify(shown)} is={linkIs} open={shown} close={() => setLink(null)} />}
      {linkIs && !shown.limit && !aThing(shown) && <LinkSheet is={linkIs} link={shown} graph={(to) => { setLink(null); open(to); }} close={() => setLink(null)} />}
      {goalsIs && <Goals is={goalsIs} sites={webs} site={goaling?.id ? goaling : alone ? null : site} close={() => setGoaling(false)} saved={menu.retry} />}
      {addIs && <Add is={addIs} sites={webs} site={alone ? 'all' : view.site} close={() => setAdding(false)} done={(saved) => { setAdding(false); setFresh((n) => n + 1); if (saved.kind === 'post') show({ post: saved.id }); }} />}
    </div>
  );
}

// The numbers on screen are the last ones saved. Shows only if newer ones take a moment.
function Old() {
  const old = useOld();
  if (!old) return null;
  const { at, error, retry } = old;
  return (
    <p class={error ? 'old old-stuck' : 'old'} role="status">
      <span>{error?.kind === 'auth' ? 'Google needs you to sign in again on kauzl.com. ' : error ? `Can’t reach ${DESK} just now. ` : ''}These are from {since(at)}</span>
      {error ? <button type="button" onClick={retry}>Try again</button> : <small>Updating</small>}
    </p>
  );
}

// Add a post or a note. A link to a known site becomes a post, so its visits can be matched.
function Add({ is, sites, site, close, done }) {
  const [text, setText] = useState('');
  const [to, setTo] = useState(site === 'all' ? sites[0]?.id : site);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const link = text.match(/https?:\/\/\S+/)?.[0] || '';
  const save = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const d = new Date();
      const saved = await api.post('/timeline', { url: link, text: text.replace(link, '').trim(), site: to, date: d.toLocaleDateString('en-CA') });
      forget(postPath(saved.id)); // added again: its sheet shows what's true now
      done(saved);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label="Add something you did">
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <form class="card" onSubmit={save}>
        <h2>What did you do?</h2>
        <textarea rows="3" value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="Paste a link to your post, or write a note" aria-label="A link or a note" autofocus />
        {sites.length > 1 && <div class="strip"><Slide on={to} />{sites.map((s) => <button type="button" key={s.id} class="site" aria-pressed={to === s.id} onClick={() => setTo(s.id)}>{s.name}</button>)}</div>}
        {error && <p class="note bad">{error}</p>}
        <button type="submit" class="main" disabled={!text.trim() || busy}>{busy ? 'Adding' : 'Add'}</button>
      </form>
    </div>
  );
}
