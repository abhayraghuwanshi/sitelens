import { useEffect, useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { Ask } from './Ask.jsx';
import { Bar } from './Bar.jsx';
import { signOut, useData, useOld, warm } from './data.js';
import { Goals } from './Goals.jsx';
import { Glyph, ICON } from './looks.jsx';
import { Slide, useLeaving } from './motion.jsx';
import { News, newsPath } from './News.jsx';
import { LimitSheet } from './LimitSheet.jsx';
import { LinkSheet } from './LinkSheet.jsx';
import { DESK, Empty, HOSTED, Trouble } from './states.jsx';
import { useSkin } from './skin.js';
import { trendPath, Trends } from './Trends.jsx';
import { RANGES } from './trends.js';
import { since } from './words.js';

// `npm run phone` over Wi-Fi only lets a phone look and add to the timeline (server/phone-door.mjs).
const CAN_SET = HOSTED || ['127.0.0.1', 'localhost'].includes(location.hostname);

// The last view, so the app opens where you left it. Private windows may refuse storage.
const kept = () => { try { return JSON.parse(localStorage.getItem('kauzl-phone')) || {}; } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem('kauzl-phone', JSON.stringify(v)); } catch { /* fine without it */ } };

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
  // Home's feed is asked for with the menu, not after it: the app opens on it.
  useState(() => { if (view.tab === 'home') warm(newsPath(view.site === 'all' ? '' : `site:${view.site}`)); });
  const menu = useData(`/phone?${q({ site: view.site })}`);

  // A site that was removed, or a menu that no longer has the chosen number.
  useEffect(() => { if (!menu.waiting && menu.error?.kind === 'validation' && view.site !== 'all') set({ site: 'all' }); }, [menu.error]);
  const [last, setLast] = useState(null);
  useEffect(() => { if (menu.data) setLast(menu.data); }, [menu.data]);
  const numbers = menu.data?.numbers || last?.numbers || [];
  const sites = menu.data?.sites || last?.sites || [];
  // Opens on what matters: your first goal, else visits.
  const metric = numbers.some((n) => n.id === view.metric) ? view.metric
    : (numbers.find((n) => n.id.startsWith('goal:') && !n.quiet) || numbers.find((n) => n.id === 'visits') || numbers[0])?.id || '';
  const range = RANGES.some(([id]) => id === view.range) ? view.range : '28d';
  const trends = view.tab === 'timeline';
  useSkin(trends);
  useEffect(() => {
    // The other tab loads early, so changing to it is instant.
    if (!metric || view.tab === 'settings') return undefined;
    const next = trends ? newsPath(view.site === 'all' ? '' : `site:${view.site}`)
      : trendPath({ site: view.site, metric, range });
    const id = setTimeout(() => warm(next), 900);
    return () => clearTimeout(id);
  }, [metric, range, view.site, view.tab]);
  const panelIs = useLeaving(panel, 180);
  const addIs = useLeaving(adding, 260);
  const goalsIs = useLeaving(goaling, 260);
  const linkIs = useLeaving(Boolean(link), 260);
  const askIs = useLeaving(Boolean(asking), 260);
  // A row on Home opens its own site's number; going back to Home shows the sites you had there.
  const open = (to) => { scrollTo(0, 0); set({ tab: 'timeline', look: '', ...to, from: view.site }); };
  const show = (it) => { setShown(it); setLink(it); };
  // A product on Home is the site you're looking at, on Trends too. One without a website, or a
  // repo, is only on Home (`of`).
  const look = (key) => { scrollTo(0, 0); set(key.startsWith('site:') ? { site: key.slice(5), of: '', from: '' } : { site: 'all', of: key, from: '' }); };
  const go = (tab) => { if (tab !== view.tab) scrollTo(0, 0); set({ tab, look: '', ...(tab === 'home' && view.from ? { site: view.from, from: '' } : {}) }); setPanel(false); };
  const pick = (id) => { scrollTo(0, 0); set({ metric: id }); setPanel(false); };
  const site = sites.find((s) => s.id === view.site);

  return (
    <div class={trends ? 'phone on-trends' : 'phone'}>
      <div class="sky" />
      {view.tab === 'settings' ? <Settings />
        : menu.error && !numbers.length ? <Trouble error={menu.error} retry={menu.retry} />
        : view.tab === 'home' && sites.length ? <News of={view.site === 'all' ? view.of || '' : `site:${view.site}`} sites={sites} look={look} open={open} show={show} add={() => setAdding(true)} ask={setAsking} fresh={fresh} />
          : !numbers.length ? (menu.data && !menu.waiting ? <Empty /> : <div class="wait" role="status" aria-label="Loading" />)
            : <Trends site={view.site} siteName={site?.name || 'All your sites'} sites={sites} metric={metric} range={range} numbers={numbers} first={view.look} pick={pick} go={(id) => { scrollTo(0, 0); set({ site: id, metric: 'visits', of: '', from: '' }); }} ask={setAsking} show={show} />}
      {panel && <button type="button" class="scrim" aria-label="Close" onClick={() => setPanel(false)} />}
      {panelIs && (
        <div class={`panel panel-${panelIs}`} role="group" aria-label="Sites, dates and settings">
          <div class="strip">
            <Slide on={`${view.site}${sites.length}`} />
            {[{ id: 'all', name: 'All sites' }, ...sites].map((s) => <button type="button" key={s.id} class="site" aria-pressed={view.site === s.id} onClick={() => set({ site: s.id, of: '', from: '' })}>{s.name}</button>)}
          </div>
          {trends && metric !== 'live' && (
            <div class="ranges"><Slide on={range} />{RANGES.map(([id, label]) => <button type="button" key={id} aria-pressed={range === id} onClick={() => set({ range: id })}>{label}</button>)}</div>
          )}
          <div class="panel-end">
            <button type="button" class="to-settings" onClick={() => go('settings')}><Glyph d={ICON.settings} size={22} width={1.6} />Settings</button>
            {CAN_SET && sites.length > 0 && <button type="button" class="to-settings" onClick={() => { setPanel(false); setGoaling(true); }}><Glyph d={ICON.goal} size={22} width={1.6} />Goals</button>}
          </div>
        </div>
      )}
      {view.tab !== 'settings' && <Old />}
      <Bar tab={view.tab} go={go} numbers={numbers} metric={metric} pick={pick} site={site} panel={panel} toggle={() => setPanel(!panel)} />
      {askIs && <Ask is={askIs} topic={asking} site={view.site} name={site?.name || 'All sites'} close={() => setAsking(null)} />}
      {linkIs && shown.limit && <LimitSheet is={linkIs} w={shown.limit} close={() => setLink(null)} />}
      {linkIs && !shown.limit && <LinkSheet is={linkIs} link={shown} graph={(to) => { setLink(null); open(to); }} close={() => setLink(null)} />}
      {goalsIs && <Goals is={goalsIs} sites={sites} site={goaling?.id ? goaling : site} close={() => setGoaling(false)} saved={menu.retry} />}
      {addIs && <Add is={addIs} sites={sites} site={view.site} close={() => setAdding(false)} done={() => { setAdding(false); setFresh((n) => n + 1); }} />}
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
      await api.post('/timeline', { url: link, text: text.replace(link, '').trim(), site: to, date: d.toLocaleDateString('en-CA') });
      done();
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

// Always reachable, even when the numbers aren't: it's where you sign out.
function Settings() {
  return (
    <main class="home settings">
      <h1>Settings</h1>
      <section class="sheet">
        <h2>Account</h2>
        {HOSTED ? <Account /> : <p class="note">This is Kauzl on your own computer, so there’s no account to sign out of.</p>}
        <h2>Sites and Google</h2>
        {/* target=_blank leaves the iPhone app for the browser, which has its own sign-in. */}
        {HOSTED ? <><p class="note">Add a site or connect Google on the web. You may need to sign in there once.</p><a class="wide" href="/#/account?tab=sites" target="_blank" rel="noopener">Open kauzl.com</a></>
          : <p class="note">To add a site or connect Google, open {DESK} on your computer.</p>}
      </section>
    </main>
  );
}
function Account() {
  const { data, error, retry } = useData('/me');
  if (error) return <><p class="note bad">Couldn’t load your account.</p><button type="button" class="wide" onClick={retry}>Try again</button></>;
  if (!data) return <p class="note" role="status">Loading</p>;
  // Using Kauzl in this browser without an account: signing out there would delete its data.
  if (!data.email) return <><p class="note">You’re using Kauzl in this browser without an account.</p><a class="wide" href="/login">Sign in</a></>;
  return <><p class="note">Signed in as</p><p class="who">{data.email}</p><p class="note">Your last numbers are kept on this phone so the app opens with them. Signing out removes them.</p><SignOut /></>;
}

function SignOut() {
  const go = async (e) => { e.preventDefault(); const form = e.currentTarget; await signOut(); form.submit(); };
  return <form method="post" action="/logout" onSubmit={go}><button type="submit" class="wide bad">Sign out</button></form>;
}

