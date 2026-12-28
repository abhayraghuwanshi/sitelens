import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { Page } from './Page.jsx';
import { Icon } from '../components/icons.jsx';
import { pushPanel } from './Panel.jsx';
import { useTodos } from '../components/Todos.jsx';
import { JourneyLine } from './Journeys.jsx';
import { Widgets } from './Widgets.jsx';
import { Feed, OpenSource, Products } from './Feed.jsx';
import { stageOf } from './Inbox.jsx';

export const ADD_SITE = '#/account?tab=sites&edit=new';

// All sites' home, the page you see when no site is picked. On top: a few numbers as
// widgets. Left: a feed of what's new across every product. Right: your products and
// open-source repos, what's waiting on you, ways to start, and the docs.
// Picking a product leaves this page for that site's Timeline.
export function Sites({ sites, auth, viewer, browser = false, goals, name = '', onReload }) {
  const stories = useAsync(() => Promise.all(sites.map((s) => api.get(`/sites/${s.id}/story?range=28d`).catch(() => null))), [sites.map((s) => s.id).join()]);
  // A viewer's own account has nothing of its own to report.
  const feed = useAsync(() => (viewer ? null : api.get('/feed')), [viewer, sites.map((s) => s.id).join()]);
  const byId = Object.fromEntries(sites.map((s, i) => [s.id, stories.data?.[i] || null]));
  // The one that moved most first.
  const ordered = stories.data ? [...sites].sort((a, b) => Math.abs(byId[b.id]?.change ?? 0) - Math.abs(byId[a.id]?.change ?? 0)) : sites;
  const products = <Products sites={ordered} stories={byId} loading={stories.loading} feed={feed} />;
  const fresh = !viewer && !sites.some((s) => !s.demo);

  return (
    <Page title={<Greeting name={name} canName={!viewer} onSaved={onReload} />} sub={fresh ? <>This is sample data. <a href={ADD_SITE}>Add your site</a> to see your own.</> : `${sites.length} site${sites.length === 1 ? '' : 's'} · what’s new across them, newest first`}>
      <Widgets goals={goals} />
      <div class="nx-home">
        <div class="nx-home-col">
          {viewer ? products : <Feed feed={feed} />}
          {sites.some((s) => s.modes?.warehouse) && (
            <section class="nx-home-sec k-journeys" aria-label="Journeys">
              <h2 class="nx-label-sm">Journeys <span class="nx-home-note">how many reach your goal, and where they stop · last 28 days</span></h2>
              <div class="nx-home-sites">{sites.filter((s) => s.modes?.warehouse).map((s) => <JourneyLine key={s.id} site={s} />)}</div>
            </section>
          )}
        </div>
        <div class="nx-home-col">
          {!viewer && products}
          {!viewer && <OpenSource feed={feed} />}
          <Waiting sites={sites} auth={auth} viewer={viewer} goals={goals} />
          {!viewer && (
            <section class="nx-home-sec k-start" aria-label="Start">
              <h2 class="nx-label-sm">Start</h2>
              <ul class="nx-home-links">
                {!browser && !(auth?.connected && !auth.expired) && <li><a href="#/account?i=google"><Icon name="plug" size={15} />Connect Google</a></li>}
                <li><a href={ADD_SITE}><Icon name="plus" size={15} />Add a site</a></li>
                <li><a href="#/account?tab=integrations"><Icon name="layers" size={15} />All connections</a></li>
                <li><a href="#/inbox?add=1"><Icon name="check" size={15} />Add a to-do</a></li>
              </ul>
            </section>
          )}
          <section class="nx-home-sec k-learn" aria-label="Docs">
            <h2 class="nx-label-sm">Docs</h2>
            <ul class="nx-home-links">
              <li><a href={pushPanel({ kind: 'doc', key: 'how' })}><Icon name="sparkles" size={15} /><span>How Kauzl works<small>What it reads, and why it compares days</small></span></a></li>
              <li><a href="#/docs?d=google"><Icon name="plug" size={15} /><span>Connect your data<small>Where to get each key: Google, GitHub, Vercel, Bing and more</small></span></a></li>
              <li><a href={pushPanel({ kind: 'doc', key: 'safety' })}><Icon name="lock" size={15} /><span>How your data is kept safe<small>What Kauzl can see, and how to stop it</small></span></a></li>
            </ul>
            <a class="nx-home-more" href="#/docs">All docs →</a>
          </section>
        </div>
      </div>
    </Page>
  );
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
function Waiting({ sites, auth, viewer, goals }) {
  const todos = useTodos({ status: 'open' });
  const nameOf = (id) => sites.find((s) => s.id === id)?.label || '';
  const items = [];
  if (!viewer && auth?.connected && (auth.expired || auth.broken)) {
    items.push({ key: 'google', icon: 'triangle', tone: 'bad', title: auth.expired ? 'Google sign-in expired' : 'Google needs you', meta: 'Analytics and Search Console stop updating until you reconnect', href: '#/account?i=google', at: Infinity });
  }
  for (const t of todos.data?.todos || []) {
    const [stage] = stageOf(t);
    items.push({ key: `t${t.id}`, icon: 'check', tone: '', title: t.title, meta: [nameOf(t.site), stage].filter(Boolean).join(' · '), href: `#/inbox?tab=todos&open=${encodeURIComponent(t.id)}`, at: t.entries?.at(-1)?.at || t.createdAt || 0 });
  }
  for (const g of (goals?.data || []).filter((x) => x.status === 'behind')) {
    items.push({ key: `g${g.site}${g.path}`, icon: 'target', tone: 'bad', title: g.goal, meta: [nameOf(g.site), 'Goal behind'].filter(Boolean).join(' · '), href: `#/site/${g.site}/pages?article=${encodeURIComponent(g.path)}`, at: 0 });
  }
  items.sort((a, b) => b.at - a.at);
  const loading = !todos.data && todos.loading;
  const shown = items.slice(0, 6);
  return (
    <section class="nx-home-sec k-wait" aria-label="Waiting on you">
      <h2 class="nx-label-sm">Waiting on you{items.length > 0 && <span class="nx-home-n">{items.length}</span>}</h2>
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
      <a class="nx-home-more" href="#/inbox">{items.length > shown.length ? `All ${items.length} in the Inbox →` : 'Open the Inbox →'}</a>
    </section>
  );
}
