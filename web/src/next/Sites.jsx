import { useState } from 'preact/hooks';
import { formatRelative } from '@shared/format.js';
import { SiteIcon } from '../components/SiteIcon.jsx';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { Page } from './Page.jsx';
import { Icon } from '../components/icons.jsx';
import { pushPanel } from './Panel.jsx';
import { useTodos } from '../components/Todos.jsx';
import { JourneyLine } from './Journeys.jsx';
import { Widgets } from './Widgets.jsx';
import { grouped, headline, stageOf } from './Inbox.jsx';

export const ADD_SITE = '#/account?tab=sites&edit=new';

// All sites' home, the page you see when no site is picked (like an editor's
// start page). On top: a few numbers as widgets. Left: your sites, the one that moved most first, then journeys. Right: ways to start, what's waiting on you, and the docs.
// Picking a site leaves this page for that site's Timeline.
export function Sites({ sites, auth, viewer, browser = false, goals, name = '', onReload }) {
  const stories = useAsync(() => Promise.all(sites.map((s) => api.get(`/sites/${s.id}/story?range=28d`).catch(() => null))), [sites.map((s) => s.id).join()]);
  const rows = sites.map((s, i) => ({ site: s, story: stories.data?.[i] || null }));
  if (stories.data) rows.sort((a, b) => Math.abs(b.story?.change ?? 0) - Math.abs(a.story?.change ?? 0));
  const fresh = !viewer && !sites.some((s) => !s.demo);

  return (
    <Page title={<Greeting name={name} canName={!viewer} onSaved={onReload} />} sub={fresh ? <>This is sample data. <a href={ADD_SITE}>Add your site</a> to see your own.</> : `${sites.length} site${sites.length === 1 ? '' : 's'} · pick one to open its Timeline`}>
      <Widgets goals={goals} />
      <div class="nx-home">
        <div class="nx-home-col">
          <section class="nx-home-sec k-sites" aria-label="Your sites">
            <h2 class="nx-label-sm">Your sites <span class="nx-home-note">last 28 days against the 28 before</span></h2>
            <div class="nx-home-sites">
              {rows.map(({ site, story }) => (
                <a key={site.id} class="nx-home-site" href={`#/site/${site.id}`}>
                  <span class="nx-home-sname"><SiteIcon site={site} /><span><b>{site.label}</b><small class="muted">{site.demo ? 'Sample data' : site.shared ? `Shared by ${site.shared.by}` : site.host}</small></span></span>
                  <span class="nx-home-sline">{story ? story.headline : stories.loading ? 'Reading…' : 'No numbers yet: connect Google Analytics or Search Console in its settings.'}</span>
                  {story && (
                    <span class="nx-home-snum">
                      <b>{Math.round(story.value).toLocaleString('en-US')}</b>
                      <small class={story.change === null ? 'muted' : story.change >= 0 ? 'good' : 'bad'}>{changeText(story)}</small>
                    </span>
                  )}
                </a>
              ))}
            </div>
          </section>
          {sites.some((s) => s.modes?.warehouse) && (
            <section class="nx-home-sec k-journeys" aria-label="Journeys">
              <h2 class="nx-label-sm">Journeys <span class="nx-home-note">how many reach your goal, and where they stop · last 28 days</span></h2>
              <div class="nx-home-sites">{sites.filter((s) => s.modes?.warehouse).map((s) => <JourneyLine key={s.id} site={s} />)}</div>
            </section>
          )}
        </div>
        <div class="nx-home-col">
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
          <Waiting sites={sites} auth={auth} viewer={viewer} goals={goals} />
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

// Everything waiting on you, every site: a broken sign-in first, then unread
// alerts, to-dos with something to look at, and goals behind. Each opens where
// it's dealt with; the rest are in the Inbox.
function Waiting({ sites, auth, viewer, goals }) {
  const feed = useAsync(() => api.get('/alerts').catch(() => null), []);
  const todos = useTodos({ status: 'open' });
  const nameOf = (id) => sites.find((s) => s.id === id)?.label || '';
  const items = [];
  if (!viewer && auth?.connected && (auth.expired || auth.broken)) {
    items.push({ key: 'google', icon: 'triangle', tone: 'bad', title: auth.expired ? 'Google sign-in expired' : 'Google needs you', meta: 'Analytics and Search Console stop updating until you reconnect', href: '#/account?i=google', at: Infinity });
  }
  for (const g of grouped((feed.data?.alerts || []).filter((a) => !a.read))) {
    const a = g[0];
    items.push({ key: `a${a.id}`, icon: 'bell', tone: a.direction === 'down' ? 'bad' : '', title: headline(a), meta: [nameOf(a.site), formatRelative(a.at)].filter(Boolean).join(' · '), href: `#/inbox?tab=alerts&open=${encodeURIComponent(a.id)}`, at: a.at });
  }
  for (const t of todos.data?.todos || []) {
    const [stage] = stageOf(t);
    items.push({ key: `t${t.id}`, icon: 'check', tone: '', title: t.title, meta: [nameOf(t.site), stage].filter(Boolean).join(' · '), href: `#/inbox?tab=todos&open=${encodeURIComponent(t.id)}`, at: t.entries?.at(-1)?.at || t.createdAt || 0 });
  }
  for (const g of (goals?.data || []).filter((x) => x.status === 'behind')) {
    items.push({ key: `g${g.site}${g.path}`, icon: 'target', tone: 'bad', title: g.goal, meta: [nameOf(g.site), 'Goal behind'].filter(Boolean).join(' · '), href: `#/site/${g.site}/pages?article=${encodeURIComponent(g.path)}`, at: 0 });
  }
  items.sort((a, b) => b.at - a.at);
  const loading = !feed.data && feed.loading;
  const shown = items.slice(0, 6);
  return (
    <section class="nx-home-sec k-wait" aria-label="Waiting on you">
      <h2 class="nx-label-sm">Waiting on you{items.length > 0 && <span class="nx-home-n">{items.length}</span>}</h2>
      {loading ? <p class="muted small m-0">Looking…</p>
        : !items.length ? <p class="muted small m-0">Nothing waiting. New alerts and to-dos show up here.</p>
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

// From almost nothing, the starting number says more than a percentage.
function changeText(story) {
  if (story.change === null) return story.metric === 'sessions' ? 'visits' : 'clicks';
  if (story.previous * 4 < story.value) return `from ${Math.round(story.previous).toLocaleString('en-US')}`;
  return `${story.change >= 0 ? '↑' : '↓'} ${Math.round(Math.abs(story.change) * 100)}%`;
}
