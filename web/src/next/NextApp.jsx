import { useEffect, useRef, useState } from 'preact/hooks';
import { useBottomSheet } from './sheet.js';
import { usePersistent, useAsync } from '../hooks.js';
import { api } from '../api.js';
import { Icon } from '../components/icons.jsx';
import { Logo } from '../components/Logo.jsx';
import { ErrorState, Segmented } from '../components/ui.jsx';
import { TimelineJobs } from './TimelineJobs.jsx';
import { Timeline } from './Timeline.jsx';
import { Setup } from '../pages/Setup.jsx';
import { SiteAccess } from './SiteAccess.jsx';
import { Settings } from '../pages/Settings.jsx';
import { Outcomes } from '../pages/Outcomes.jsx';
import { Extensions } from '../pages/Extensions.jsx';
import { Health } from '../pages/Health.jsx';
import { useUnreadAlerts } from '../pages/Alerts.jsx';
import { AlertSettings } from './Alerts.jsx';
import { GitHub } from '../pages/GitHub.jsx';
import { Hosting } from './Hosting.jsx';
import { Databases } from './Databases.jsx';
import { SectionGoals } from './SectionGoals.jsx';
import { Posts } from '../pages/Posts.jsx';
import { Mentions } from '../pages/Mentions.jsx';
import { Page, PageBack } from './Page.jsx';
import { LeaveOut } from './LeaveOut.jsx';
import { Sites, ADD_SITE } from './Sites.jsx';
import { ProductFeed } from './ProductFeed.jsx';
import { LivePage, LiveAll, useLiveCounts } from './Live.jsx';
import { Inbox } from './Inbox.jsx';
import { Section, PickSite } from './Section.jsx';
import { Jump } from './Jump.jsx';
import { NO_ITEM, SECTIONS, walk, resolve, hrefFor, viewsFor, hasWarehouse, hasSection, PHONE_TABS, MORE_VIEWS, VIEWS } from './nav.js';
import { SidePanel } from './Panel.jsx';
import { localDays } from './Activity.jsx';
import { DocsPage } from '../docs/DocsPage.jsx';
import { ConfigFile } from './ConfigFile.jsx';
import './next.css';

// The app's one layout (docs/redesign/README.md). One scope switcher (a site, or
// All sites), then Timeline (a site's home) · Inbox and the reports: Pages · Search ·
// Traffic · Journeys · Goals. Account sits at the bottom. On phones the sidebar
// becomes a top bar (scope, jump, account) and a tab bar (Timeline, Inbox, Pages,
// Search, More); the scope list, More and the account menu open as sheets.
// Routes are in nav.js; older links still land in the right place.
const WIDE = { outcomes: Outcomes, extensions: Extensions, github: GitHub, hosting: Hosting, databases: Databases, posts: Posts, mentions: Mentions };
const MORE_KEYS = new Set([...MORE_VIEWS.map((v) => v.key), 'live', 'raw', 'account']);

export function NextApp({ state, route, onTheme, themeIcon, onReload }) {
  const { sites, auth } = state;
  const [lastSite, setLastSite] = usePersistent('site', 'demo');
  const [inspectorCollapsed, setInspectorCollapsed] = usePersistent('tl-inspector-collapsed', false);
  const [siteRange, setSiteRange] = usePersistent('sectionRange', '28d');
  const [timelineToolbar, setTimelineToolbar] = useState(null);
  const { scope, view, tab } = resolve(route.parts, route.params);
  const site = scope === 'all' ? null : sites.find((s) => s.id === scope) || null;
  useEffect(() => {
    if (site && site.id !== lastSite) setLastSite(site.id);
  }, [site?.id]);

  // The way you came to this page (nav.js), for its back link.
  const trail = useRef([]);
  trail.current = walk(trail.current, { place: `${scope}/${view}`, view, label: view === 'account' ? 'Account' : view === 'live' ? 'Live' : VIEWS.find((v) => v.key === view)?.label || SECTIONS[view]?.label || 'Back', href: `#${location.hash.replace(/^#/, '') || '/'}` });
  const came = trail.current.at(-2);
  // A site's own section never goes back to the all-sites page it opened, or the two would point at each other.
  const backFrom = (fallback) => (came && !(site && WIDE[came.view]) ? { href: came.href, label: came.label } : fallback);

  // Pages the sidebar has no item for (Notifications and the reports) go back to where they were opened, or Home.
  const pageBack = NO_ITEM.has(view) ? backFrom({ href: site && !site.shared ? hrefFor(site.id, 'story') : '#/', label: 'Home' }) : null;

  // One open overlay at a time: 'scopes' | 'user' | 'more' | 'jump'. Going anywhere closes it.
  const [pop, setPop] = useState(null);
  const where = route.parts.join('/') + route.params.toString();
  useEffect(() => { setPop(null); }, [where]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') setPop(null);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  // A click anywhere else closes an open menu. Phone sheets have their own backdrop.
  useEffect(() => {
    if (!pop) return undefined;
    const away = (e) => {
      const menu = document.querySelector('.nx-anchor > .nx-pop');
      if (menu?.getClientRects().length && !menu.parentElement.contains(e.target)) setPop(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [pop]);
  // Counts today towards your streak where the server keeps no record of its own.
  useEffect(() => { localDays(); }, []);
  const toggle = (name) => setPop((p) => (p === name ? null : name));

  // Setup moved onto the site's Edit page, as its "Config file" part; the sample site can't be edited, so it keeps a read-only page.
  const setupMoved = view === 'setup' && site && !site.demo && !site.shared;
  useEffect(() => {
    if (setupMoved) location.replace(`#/account?tab=sites&edit=${encodeURIComponent(site.id)}&part=measures`);
  }, [setupMoved, site?.id]);

  // Goals saved on pages, every site: the ones behind wait on Home.
  const goals = useAsync(() => Promise.all(sites.map((s) => api.get(`/sites/${s.id}/goals`).then((r) => r.goals, () => []))).then((all) => all.flat()), [sites.map((s) => s.id).join()]);
  const behindFor = (id) => (goals.data || []).filter((g) => g.status === 'behind' && (!id || g.site === id)).length;
  const alertCounts = useUnreadAlerts();
  const live = useLiveCounts(sites);
  const unread = (id) => (id ? alertCounts.bySite[id] || 0 : alertCounts.unread || 0);
  const waiting = (id) => unread(id) + behindFor(id);
  const liveFor = (id) => (id ? live.bySite[id] : live.total);
  const scopeId = site?.id || 'all';
  // Reports are for one site. With All sites in scope they open the last site
  // you looked at (or the first one) instead of asking you to pick.
  const reportSite = (v) => {
    const ok = sites.filter((s) => (v !== 'journeys' && v !== 'raw') || hasWarehouse(s));
    return ok.find((s) => s.id === lastSite) || ok[0] || null;
  };
  const linkFor = (v) => {
    if (site || !SECTIONS[v]) return hrefFor(scopeId, v);
    const s = reportSite(v);
    return s ? hrefFor(s.id, v) : hrefFor('all', v);
  };
  const autoSite = scope === 'all' && SECTIONS[view] ? reportSite(view) : null;
  useEffect(() => {
    if (!autoSite) return;
    const q = route.params.toString();
    location.replace(hrefFor(autoSite.id, view) + (q ? `?${q}` : ''));
  }, [autoSite?.id, view, where]);
  const editHref = (s) => `#/account?tab=sites&edit=${encodeURIComponent(s.id)}`;

  let body;
  if (scope !== 'all' && !site) body = <ErrorState error={{ message: 'That site was removed or never existed.' }} />;
  else if (view === 'account') body = <Page title="Account" sub="Sites, sign-ins and keys, once for all your sites"><Settings state={state} params={route.params} onChange={onReload} siteExtras={siteExtras} siteMeasures={siteMeasures} /></Page>;
  else if (view === 'docs') body = <DocsPage params={route.params} />;
  else if (view === 'alert-settings') body = <Page title="Notification settings" sub="What to watch on every site, and where notifications go" back={{ href: '#/inbox', label: 'Notifications' }}><AlertSettings /></Page>;
  else if (view === 'inbox') body = <Inbox site={site} sites={sites} params={route.params} />;
  else if (view === 'live') body = site
    ? <Page title="Live" sub={`Who is on ${site.label} right now`}><LivePage key={site.id} site={site} /></Page>
    : <Page title="Live now" sub="Every site, right now"><LiveAll sites={sites} live={live} /></Page>;
  else if (view === 'jobs') body = <TimelineJobs site={site} sites={sites} />;
  else if (view === 'timeline') body = <Timeline key={site?.id || 'all'} site={site} sites={sites} params={route.params}
    inspectorCollapsed={inspectorCollapsed} setInspectorCollapsed={setInspectorCollapsed} toolbarTarget={timelineToolbar} />;
  else if (view === 'story' && site?.shared) body = <ErrorState error={{ message: `Only ${site.shared.by}, who shared ${site.label}, can see this.` }} />;
  else if ((view === 'story' && site) || (view === 'feed' && route.params.get('of'))) body = <ProductFeed key={site?.id || route.params.get('of')} site={site} of={site ? `site:${site.id}` : route.params.get('of')} auth={auth} browser={state.browser} goals={goals} />;
  else if (view === 'story' || view === 'feed') body = <Sites sites={sites} auth={auth} viewer={state.viewer} browser={state.browser} goals={goals} name={state.name} onReload={onReload} />;
  else if (view === 'setup' && site?.shared) body = <ErrorState error={{ message: `Settings are for ${site.shared.by}, who shared ${site.label} with you to view.` }} />;
  else if (setupMoved) body = null;
  else if (view === 'setup' && site) body = <Page title="Config file" sub={`${site.label} is sample data, so this is read-only`}><Setup site={site} /></Page>;
  else if (SECTIONS[view] && !site) body = autoSite ? null : <PickSite view={view} sites={sites} />;
  else if (SECTIONS[view] && (view === 'journeys' || view === 'raw') && !hasWarehouse(site)) body = <Page title={SECTIONS[view].label}><p class="muted">{view === 'raw' ? 'Raw data' : 'Journeys'} need the site’s GA4 BigQuery export. Connect it in the <a href={editHref(site)}>site’s settings</a>.</p></Page>;
  else if (SECTIONS[view]) body = <Section key={`${site.id}:${view}`} view={view} tab={tab} site={site} params={route.params} auth={auth} ranges={state.ranges} />;
  else if (view === 'health') body = <Page title="Site health"><Health sites={sites} params={route.params} /></Page>;
  else if (WIDE[view]) {
    const View = WIDE[view];
    const wideRange = ['github', 'extensions', 'hosting', 'databases'].includes(view) && state.ranges.history.some((r) => r.key === siteRange) ? siteRange : '28d';
    // One item's page goes back to the list it's in.
    const asking = view === 'databases' && Boolean(route.params.get('query')); // the query runner
    const itemOpen = asking || Boolean(route.params.get('repo') || route.params.get('item'));
    const wideTitle = asking ? 'Run a query' : VIEWS.find((v) => v.key === view)?.label || view[0].toUpperCase() + view.slice(1);
    const toList = itemOpen && { href: `#/${site ? `site/${site.id}/` : ''}${view}`, label: { github: 'All repos', hosting: 'All hosting', databases: 'All databases' }[view] || 'All stores' };
    const props = { id: route.parts[1], params: route.params, onChange: () => {}, sync: state.sources?.github, onSynced: () => {} };
    if (site?.shared) body = <ErrorState error={{ message: `Only ${site.shared.by}, who shared ${site.label}, can see this.` }} />;
    else if (site) {
      // A section of one site: the same page, for that site only, with a period to pick.
      const params = new URLSearchParams(route.params);
      params.set('site', site.id);
      const ranges = state.ranges.history;
      const range = ranges.some((r) => r.key === siteRange) ? siteRange : '28d';
      body = (
        <Page title={wideTitle} sub={site.label}
          back={toList || backFrom({ href: hrefFor(site.id, 'timeline'), label: 'Trends' })}
          time={asking ? null : <Segmented label="Date range" value={range} options={ranges} onChange={setSiteRange} />}>
          {!site.demo && !itemOpen && <SectionGoals key={`${site.id}:${view}`} site={site} view={view} />}
          <View {...props} range={range} params={params} />
        </Page>
      );
    } else body = <Page title={wideTitle} back={toList || backFrom({ href: '#/', label: 'Home' })}
      time={(!asking && ['github', 'hosting', 'databases'].includes(view)) || (view === 'extensions' && !route.params.has('add')) ? <Segmented label="Date range" value={wideRange} options={state.ranges.history} onChange={setSiteRange} /> : null}><View {...props} range={route.params.get('range') || wideRange} /></Page>;
  } else body = <ErrorState error={{ message: 'There’s nothing at this address.' }} />;

  // Inside an existing site's settings: its config file (goals, funnels, search, alerts).
  function siteMeasures(s) {
    return <ConfigFile site={s} />;
  }
  // Two parts of a site's settings, each on its own: who it's shared with, and which visits it leaves out.
  function siteExtras(s, which = '') {
    const sharing = <SiteAccess site={s} hosted={state.hosted} browser={state.browser} />;
    const leaveOut = <LeaveOut site={s} onSaved={onReload} />;
    return which === 'sharing' ? sharing : which === 'leaveout' ? leaveOut : <>{sharing}{leaveOut}</>;
  }

  // Switching scope keeps the view where the new scope has it.
  const keep = view === 'account' || view === 'docs' || view === 'alert-settings' || view === 'health' || view === 'setup' || WIDE[view] ? 'story' : view;
  const scopeHref = (id) => {
    const s = sites.find((x) => x.id === id);
    // All sites has no reports; it goes to the Sites list.
    const kept = (id === 'all' && SECTIONS[keep]) || ((keep === 'journeys' || keep === 'raw') && s && !hasWarehouse(s)) ? 'story' : keep;
    // Someone else's site has no feed here.
    const v = s?.shared && kept === 'story' ? 'timeline' : kept;
    return hrefFor(id, v, v === view ? tab : '');
  };
  const views = viewsFor(site);
  // Home is that of whatever is picked; "All sites" in the menu on top goes back to every product's.
  const homeHref = site && !site.shared ? hrefFor(site.id, 'story') : '#/';
  const conn = state.demo
    ? (sites.some((s) => s.showcase) ? 'Live demo · view only' : 'Demo · sample data')
    : state.viewer ? 'Viewing shared sites'
    : state.browser && !auth.connected ? 'This browser · no sign-in'
    : auth.connected ? (auth.expired ? 'Google sign-in expired' : auth.broken ? 'Google needs you' : 'Google connected') : 'Google not connected';

  const scopeBtn = (phone) => (
    <button type="button" class="nx-scope" onClick={() => toggle('scopes')} aria-expanded={pop === 'scopes'} aria-haspopup="true">
      {phone && <Logo size={24} title="" />}
      <span class="nx-who"><b>{site ? site.label : 'All sites'}</b>{phone && (site || view !== 'story') && <small>{site ? (site.demo ? 'Sample data' : site.shared ? `Shared by ${site.shared.by}` : site.host || site.id) : `${sites.length} site${sites.length === 1 ? '' : 's'}`}</small>}</span>
      <Icon name={phone ? 'updown' : 'chevron'} size={phone ? 15 : 13} />
    </button>
  );

  const scopeRows = (
    <div class="nx-pop-list" role="menu">
      <a role="menuitem" class={`nx-pop-row${!site ? ' on' : ''}`} href={scopeHref('all')} onClick={() => setPop(null)}>
        <Icon name="grid" /><b>All sites</b><span class="nx-pop-meta">{liveFor() != null && <span>{liveFor()} now</span>}</span>
      </a>
      <hr />
      {sites.map((s) => (
        <div key={s.id} class={`nx-pop-row nx-pop-site${site?.id === s.id ? ' on' : ''}`}>
          <a role="menuitem" class="nx-pop-main" href={scopeHref(s.id)} onClick={() => setPop(null)}>
            <span class={`nx-live-dot${liveFor(s.id) ? ' on' : ''}`} aria-hidden="true" />
            <span class="nx-pop-name">{s.label}{s.demo ? <span class="muted"> · sample</span> : s.shared ? <span class="muted"> · shared</span> : null}</span>
            <span class="nx-pop-meta">
              {[liveFor(s.id) != null && `${liveFor(s.id)} now`, waiting(s.id) && `${waiting(s.id)} waiting`].filter(Boolean).join(' · ')}
            </span>
          </a>
          {!state.viewer && !s.demo && !s.shared && (
            <a class="nx-pop-gear" href={editHref(s)} aria-label={`${s.label} settings`} title="Site settings"><Icon name="settings" size={14} /></a>
          )}
        </div>
      ))}
      {!state.viewer && <><hr /><a role="menuitem" class="nx-pop-row" href={ADD_SITE}><Icon name="plus" />Add a site</a></>}
    </div>
  );

  const userRows = (
    <div class="nx-pop-list" role="menu">
      {state.browser && <div class="nx-noacct-sheet"><NoAccount /></div>}
      {!state.viewer && <a role="menuitem" class="nx-pop-row" href="#/account"><Icon name="plug" />Sites and sign-ins</a>}
      <a role="menuitem" class="nx-pop-row" href="#/docs"><Icon name="layers" />Docs</a>
      {!state.viewer && !state.browser && <a role="menuitem" class="nx-pop-row" href="#/account?tab=mcp"><Icon name="terminal" />Connect Claude (MCP)</a>}
      <button type="button" role="menuitem" class="nx-pop-row" onClick={() => { onTheme(); setPop(null); }}><Icon name={themeIcon} />{themeIcon === 'sun' ? 'Light theme' : 'Dark theme'}</button>
      {state.hosted && (
        <>
          <hr />
          <form method="post" action="/logout" onSubmit={(e) => { if (state.browser && !confirm('Forget this browser? Your sites, keys and notes here are deleted for good.')) return e.preventDefault(); try { indexedDB.deleteDatabase('kauzl-phone'); } catch { /* nothing was saved */ } return undefined; }}>
            <button type="submit" role="menuitem" class="nx-pop-row"><Icon name="out" />{state.demo ? 'Leave demo' : state.browser ? 'Forget this browser' : 'Sign out'}</button>
          </form>
        </>
      )}
    </div>
  );

  const liveN = liveFor(site?.id);
  const liveLabel = liveN == null ? 'Live' : `${liveN} on now`;
  const accountLabel = state.viewer ? 'Viewer' : 'Account';
  const morePanel = (
    <div class="nx-more-sheet">
      <span class="nx-more-head">{site ? site.label : 'All sites'}</span>
      <a class={`nx-mlive${view === 'live' ? ' on' : ''}`} href={hrefFor(scopeId, 'live')}>
        <span class={`nx-live-dot${liveN ? ' on' : ''}`} aria-hidden="true" />
        <span><b>{liveN == null ? 'Live' : `${liveN} on now`}</b><small>Who is on {site ? site.label : 'your sites'} right now</small></span>
        <span class="nx-mlive-go">See who →</span>
      </a>
      <div class="nx-mtiles">
        {MORE_VIEWS.filter((v) => (!v.section || hasSection(site, v.key)) && (!v.warehouse || hasWarehouse(site)) && !(v.key === 'jobs' && site?.shared)).map((v) => (
          <a key={v.key} class={`nx-mtile${view === v.key ? ' on' : ''}`} href={linkFor(v.key)}>
            <span class="nx-mti"><Icon name={v.icon} size={18} /></span><b>{v.label}</b><small>{v.fact}</small>
          </a>
        ))}
      </div>
      <div class="nx-pop-list nx-mrows">
        {site && hasWarehouse(site) && <a class="nx-pop-row" href={hrefFor(site.id, 'raw', 'events')}><Icon name="layers" />Raw data<span class="nx-pop-meta">Events, SQL</span></a>}
        {!state.viewer && <a class="nx-pop-row" href="#/account"><Icon name="settings" />Account<span class="nx-pop-meta">Sites, sign-ins, keys</span></a>}
      </div>
    </div>
  );

  const inMore = MORE_KEYS.has(view) || Boolean(SECTIONS[view]);
  const inboxN = unread(site?.id);
  const homeN = homeHref === '#/' ? waiting() : waiting(site.id);
  const showTimelineToolbar = view === 'timeline' && (scope === 'all' || site);
  const showInspector = showTimelineToolbar && route.params.get('z') !== 'day';
  const inspectorLabel = inspectorCollapsed ? 'Expand details' : 'Collapse details';

  return (
    <div class="nx">
      {/* Desktop */}
      <header class="nx-dtop">
        <div class="nx-dcontext">
          <a class="nx-dbrand" href="#/" aria-label="Kauzl home"><Logo size={30} title="" /><span>Kauzl</span></a>
          <div class="nx-anchor nx-dscope">
            {scopeBtn(false)}
            {pop === 'scopes' && <div class="nx-pop nx-pop-scopes">{scopeRows}</div>}
          </div>
        </div>
        {showTimelineToolbar && <div class="nx-dtimeline" ref={setTimelineToolbar} onPointerDown={() => setPop(null)} />}
        <div class="nx-dactions">
          {showInspector && (
            <button type="button" class="nx-icon-btn tl-insp-toggle" aria-expanded={!inspectorCollapsed} aria-controls="tl-inspector"
              aria-label={inspectorLabel} title={inspectorLabel}
              onClick={() => { setInspectorCollapsed(!inspectorCollapsed); setPop(null); }}>
              <Icon name="panelRight" size={17} />
            </button>
          )}
        </div>
      </header>
      <aside class="nx-side">
        {site?.shared && <p class="nx-shared" title={`Shared by ${site.shared.by}`}><Icon name="eye" size={13} /><span>View only</span></p>}
        <a class={`nx-livelink${view === 'live' ? ' on' : ''}`} href={hrefFor(scopeId, 'live')}
          aria-label={liveLabel}>
          <span class={`nx-live-dot${liveN ? ' on' : ''}`} aria-hidden="true" />
          <span>{liveN == null ? 'Live' : <><b>{liveN}</b> on now</>}</span>
          <span class="nx-livelink-go">See who →</span>
        </a>
        <nav class="nx-nav" aria-label="Views">
          {/* Reports open from the Timeline; page checks open from each page's Checks. */}
          {/* Notifications open from Home's "Waiting on you", so Home carries its count. */}
          <NavItem href={homeHref} icon="grid" active={view === 'story' || view === 'feed' || view === 'inbox'} label={`${homeHref === '#/' ? 'Home, every site' : `${site.label}’s Home`}${homeN ? `, ${homeN} waiting` : ''}`}>
            Home{homeN ? <span class="nx-count">{homeN}</span> : null}
          </NavItem>
          {views.filter((v) => !v.report && !['story', 'inbox'].includes(v.key)).map((v) => (
            <NavItem key={v.key} href={linkFor(v.key)} icon={v.icon} active={view === v.key} label={v.label}>{v.label}</NavItem>
          ))}
        </nav>
        <div class="nx-side-foot">
          <button type="button" class="nx-item" onClick={() => toggle('jump')} aria-haspopup="dialog" aria-label="Search: jump to a site or page">
            <Icon name="search" size={16} /> <span class="nx-item-text">Search</span>
          </button>
          <div class="nx-anchor">
            <button type="button" class={`nx-item${view === 'account' ? ' active' : ''}`} onClick={() => toggle('user')}
              aria-label={`${accountLabel} and theme, ${conn}`} title={conn} aria-expanded={pop === 'user'} aria-haspopup="true">
              <span class="nx-avatar" aria-hidden="true">{initial(auth, state)}</span> <span class="nx-item-text">{accountLabel}</span>
            </button>
            {pop === 'user' && <div class="nx-pop nx-pop-user">{userRows}</div>}
          </div>
        </div>
      </aside>

      {/* Phone */}
      <header class="nx-ptop">
        {scopeBtn(true)}
        {state.browser && <button type="button" class="nx-ptop-btn nx-noacct-chip" onClick={() => toggle('user')} aria-label="Saved on this browser: sign in to use Kauzl on any device"><Icon name="cloud" size={14} />Sign in</button>}
        <button type="button" class="nx-icon-btn nx-ptop-btn" onClick={() => toggle('jump')} aria-label="Jump to"><Icon name="search" size={16} /></button>
        <button type="button" class="nx-avatar nx-ptop-btn" onClick={() => toggle('user')} aria-label="Account and theme" aria-expanded={pop === 'user'}>{initial(auth, state)}</button>
      </header>

      <main class="nx-main">{state.demo && <DemoBanner site={sites.find((s) => s.showcase)} />}<PageBack.Provider value={pageBack}>{body}</PageBack.Provider></main>
      <SidePanel site={site} sites={sites} params={route.params} />

      <nav class="nx-tabbar" aria-label="Views">
        {PHONE_TABS.map((k) => {
          const v = VIEWS.find((x) => x.key === k);
          const on = view === k;
          return (
            <a key={k} href={k === 'story' ? homeHref : linkFor(k)} class={on ? 'on' : undefined} aria-current={on ? 'page' : undefined}
              aria-label={k === 'inbox' && inboxN ? `${v.label}, ${inboxN} new` : undefined} onClick={() => on && scrollTo({ top: 0, behavior: 'smooth' })}>
              <span class="nx-tab-i"><Icon name={v.icon} size={21} />{k === 'inbox' && inboxN ? <span class="nx-badge">{inboxN}</span> : null}</span>
              <span>{v.label}</span>
            </a>
          );
        })}
        <button type="button" class={inMore || pop === 'more' ? 'on' : undefined} onClick={() => toggle('more')} aria-expanded={pop === 'more'}>
          <span class="nx-tab-i"><Icon name="more" size={21} /></span>
          <span>More</span>
        </button>
      </nav>

      {(pop === 'scopes' || pop === 'more' || pop === 'user') && (
        <PhoneSheet label={pop === 'scopes' ? 'Sites' : pop === 'more' ? 'More' : 'Account'} onClose={() => setPop(null)}>
          {pop === 'scopes' ? scopeRows : pop === 'more' ? morePanel : userRows}
        </PhoneSheet>
      )}
      {pop === 'jump' && <Jump sites={sites} scope={scopeId} viewer={state.viewer} onClose={() => setPop(null)} />}
    </div>
  );
}

const initial = (auth, state) => (state.viewer ? 'V' : (auth.email || 'A')[0].toUpperCase());

// The public demo (kauzl.com/demo, server/hosted.mjs): say what this is and how to get your own.
// With a showcase site (DEMO_SITE) it's a real site's live numbers; otherwise sample data.
function DemoBanner({ site }) {
  return (
    <div class="nx-demo" role="note">
      {site
        ? <p class="m-0"><strong>You’re looking at {site.host || site.label}’s own analytics</strong>, live: its traffic, searches, sitemap pages and AI answers. View only.</p>
        : <p class="m-0"><strong>You’re looking around the demo.</strong> The numbers are sample data, and nothing here can be changed.</p>}
      <div class="nx-demo-actions">
        <a class="btn primary" href="/login">Sign in</a>
        <a class="btn" href="/home">About Kauzl</a>
      </div>
    </div>
  );
}

// No-sign-in browser mode: say plainly where the setup lives, beside the account.
// Signing in opens an account; this browser's setup doesn't move into it yet.
function NoAccount() {
  return (
    <div class="nx-noacct" role="note">
      <span class="nx-noacct-h"><Icon name="cloud" size={14} /><b>Saved on this browser</b></span>
      <span class="nx-noacct-t">Sign in to use Kauzl on any device. What you set up here stays in this browser.</span>
      <a class="btn primary small" href="/login">Sign in</a>
    </div>
  );
}

function NavItem({ href, icon, active, label, children }) {
  return (
    <a class={`nx-item${active ? ' active' : ''}`} href={href} aria-current={active ? 'page' : undefined} aria-label={label}>
      <Icon name={icon} size={16} /> <span class="nx-item-text">{children}</span>
    </a>
  );
}

// The phone's sites, More and account sheets: pull down, tap outside or press Back to close.
function PhoneSheet({ label, onClose, children }) {
  const box = useRef(null);
  useBottomSheet(box, onClose, { back: true });
  return (
    <div class="nx-sheet-wrap">
      <div class="nx-scrim" onClick={onClose} />
      <div class="nx-sheet" ref={box} role="dialog" aria-modal="true" aria-label={label}>
        <span class="nx-grab" aria-hidden="true" />
        {children}
      </div>
    </div>
  );
}
