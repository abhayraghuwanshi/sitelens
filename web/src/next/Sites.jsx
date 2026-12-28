import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { Icon } from '../components/icons.jsx';
import { pushPanel } from './Panel.jsx';
import { useTodos } from '../components/Todos.jsx';
import { JourneyLine } from './Journeys.jsx';
import { Widgets } from './Widgets.jsx';
import { Composer } from './Composer.jsx';
import { Feed, OpenSource, Products } from './Feed.jsx';
import { stageOf } from './Inbox.jsx';

export const ADD_SITE = '#/account?tab=sites&edit=new';

// All sites' home, the page you see when no site is picked. Laid out like a social home page:
// the feed of what's new across every product is one column down the middle, from the very top,
// with a box to add what you did. Left of it, and staying put while it scrolls: your products and
// a few numbers as widgets. Right: journeys, what's waiting on you, your open-source repos, and
// small links to the docs. A narrower window puts the right column under the left one.
// Picking a product opens its own Home, laid out the same way (ProductFeed.jsx).
export function Sites({ sites, auth, viewer, browser = false, goals, name = '', onReload }) {
  const stories = useAsync(() => Promise.all(sites.map((s) => api.get(`/sites/${s.id}/story?range=28d`).catch(() => null))), [sites.map((s) => s.id).join()]);
  // A viewer's own account has nothing of its own to report.
  const feed = useAsync(() => (viewer ? null : api.get('/feed')), [viewer, sites.map((s) => s.id).join()]);
  const byId = Object.fromEntries(sites.map((s, i) => [s.id, stories.data?.[i] || null]));
  // The one that moved most first.
  const ordered = stories.data ? [...sites].sort((a, b) => Math.abs(byId[b.id]?.change ?? 0) - Math.abs(byId[a.id]?.change ?? 0)) : sites;
  const products = <Products sites={ordered} stories={byId} loading={stories.loading} feed={feed} viewer={viewer} />;
  const fresh = !viewer && !sites.some((s) => !s.demo);

  const right = useRef(null);
  useStay(right);

  return (
    <div class="nx-page nx-homepage">
      <div class="nx-home">
        <div class="nx-home-col main">
          {viewer ? products : <Feed feed={feed}><Composer sites={sites} onAdded={feed.reload} /></Feed>}
        </div>
        <div class="nx-home-side">
          <div class="nx-home-col left">
            <header class="nx-home-hi">
              <h1><Greeting name={name} canName={!viewer} onSaved={onReload} /></h1>
              {fresh && <p class="nx-sub">This is sample data. <a href={ADD_SITE}>Add your site</a> to see your own.</p>}
            </header>
            {!viewer && products}
            <Widgets goals={goals} />
          </div>
          <div class="nx-home-col right" ref={right}>
            {sites.some((s) => s.modes?.warehouse) && (
              <section class="nx-home-sec k-journeys" aria-label="Journeys">
                <h2>Journeys <span class="nx-home-note">last 28 days</span></h2>
                <div class="nx-home-sites">{sites.filter((s) => s.modes?.warehouse).map((s) => <JourneyLine key={s.id} site={s} />)}</div>
              </section>
            )}
            <Waiting sites={sites} auth={auth} viewer={viewer} browser={browser} goals={goals} />
            {!viewer && <OpenSource feed={feed} />}
            <nav class="nx-home-foot" aria-label="More">
              {!viewer && <a href="#/account?tab=integrations">Connections</a>}
              <a href={pushPanel({ kind: 'doc', key: 'how' })}>How Kauzl works</a>
              <a href="#/docs?d=google">Connect your data</a>
              <a href={pushPanel({ kind: 'doc', key: 'safety' })}>How your data is kept safe</a>
              <a href="#/docs">All docs</a>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}

// The right column scrolls with the feed until its end is on screen, then stays there.
export function useStay(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const set = () => el.style.setProperty('--stay', `${Math.min(0, innerHeight - el.offsetHeight - 84)}px`);
    const watch = new ResizeObserver(set);
    watch.observe(el);
    addEventListener('resize', set);
    return () => { watch.disconnect(); removeEventListener('resize', set); };
  }, []);
}

// "Good morning, Abhay". Google only tells Kauzl an email, so the name is asked for once.
function Greeting({ name, canName, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState('');
  const h = new Date().getHours();
  const hello = h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const save = async (e) => {
    e.preventDefault();
    try {
      await api.post('/profile', { name: draft });
      setError('');
      setEditing(false);
      onSaved?.();
    } catch (err) { setError(err.message); }
  };
  if (editing) return (
    <form class="nx-hello" onSubmit={save}>
      <span>{hello},</span>
      <input class="input" aria-label="Your name" placeholder="Your name" value={draft} maxLength={40} autoFocus onInput={(e) => setDraft(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Escape') setEditing(false); }} />
      <button type="submit" class="btn">Save</button>
      {error && <small class="bad">{error}</small>}
    </form>
  );
  return (
    <span class="nx-hello">{name ? `${hello}, ${name}` : hello}
      {canName && <button type="button" class="nx-hello-edit" onClick={() => { setDraft(name); setEditing(true); }}>{name ? 'Change name' : 'Add your name'}</button>}
    </span>
  );
}

// Everything waiting on you, every site: a broken sign-in first, then to-dos with
// something to look at, and goals behind. Alerts are in the feed. Each opens where it's
// dealt with; the rest are in the Inbox.
// With `only`, just that site's.
export function Waiting({ sites, auth, viewer, browser, goals, only = null }) {
  const todos = useTodos({ status: 'open' });
  const nameOf = (id) => sites.find((s) => s.id === id)?.label || '';
  const items = [];
  if (!viewer && auth?.connected && (auth.expired || auth.broken)) {
    items.push({ key: 'google', icon: 'triangle', tone: 'bad', title: auth.expired ? 'Google sign-in expired' : 'Google needs you', meta: 'Analytics and Search Console stop updating until you reconnect', href: '#/account?i=google', at: Infinity });
  }
  if (!viewer && !browser && auth && !auth.connected) {
    items.push({ key: 'connect', icon: 'plug', tone: '', title: 'Connect Google', meta: 'Your visits and searches come from it', href: '#/account?i=google', at: Infinity });
  }
  const base = only ? `#/site/${only.id}/inbox` : '#/inbox';
  const here = (id) => !only || id === only.id;
  for (const t of (todos.data?.todos || []).filter((x) => here(x.site))) {
    const [stage] = stageOf(t);
    items.push({ key: `t${t.id}`, icon: 'check', tone: '', title: t.title, meta: [only ? '' : nameOf(t.site), stage].filter(Boolean).join(' · '), href: `${base}?tab=todos&open=${encodeURIComponent(t.id)}`, at: t.entries?.at(-1)?.at || t.createdAt || 0 });
  }
  for (const g of (goals?.data || []).filter((x) => x.status === 'behind' && here(x.site))) {
    items.push({ key: `g${g.site}${g.path}`, icon: 'target', tone: 'bad', title: g.goal, meta: [only ? '' : nameOf(g.site), 'Goal behind'].filter(Boolean).join(' · '), href: `#/site/${g.site}/pages?article=${encodeURIComponent(g.path)}`, at: 0 });
  }
  items.sort((a, b) => b.at - a.at);
  const loading = !todos.data && todos.loading;
  const shown = items.slice(0, 6);
  return (
    <section class="nx-home-sec k-wait" aria-label="Waiting on you">
      <h2>Waiting on you{items.length > 0 && <span class="nx-home-n">{items.length}</span>}{!viewer && <a class="nx-home-add" href={`${base}?add=1`}><Icon name="plus" size={13} />To-do</a>}</h2>
      {loading ? <p class="muted small m-0">Looking…</p>
        : !items.length ? <p class="muted small m-0">Nothing waiting. To-dos and goals that fall behind show up here.</p>
        : (
          <ul class="nx-home-wait">
            {shown.map((x) => (
              <li key={x.key}>
                <a href={x.href}>
                  <span class={`nx-home-wico${x.tone ? ` ${x.tone}` : ''}`}><Icon name={x.icon} size={13} /></span>
                  <span class="nx-home-wtext"><b>{x.title}</b><small class="muted">{x.meta}</small></span>
                </a>
              </li>
            ))}
          </ul>
        )}
      <a class="nx-home-more" href={base}>{items.length > shown.length ? `All ${items.length} in the Inbox →` : 'Open the Inbox →'}</a>
    </section>
  );
}
