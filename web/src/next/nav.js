// Where everything lives in the app (docs/redesign/README.md → Navigation).
// One scope (a site, or All sites) and one view. Routes:
//   All sites:  #/ (Sites) · #/inbox · #/timeline · #/live · #/<report> (pick a site)
//   One site:   #/site/<id>/home (its Home) · #/site/<id> (its Timeline) · #/site/<id>/<view>[?tab=<tab>]
//   A product without a site: #/feed?of=product:<id>
// Older links (#/todos, #/alerts, #/calendar, #/site/<id>/<old report>…) land in
// the right view and tab through LEGACY below.

// View registry. Report routes remain available for Timeline drill-downs.
export const VIEWS = [
  // 'story' is Home: of every product (Sites.jsx), or of the site you picked (ProductFeed.jsx), which is what
  // picking one opens. Someone else's shared site has none.
  { key: 'story', label: 'Home', icon: 'grid', own: true },
  { key: 'timeline', label: 'Trends', icon: 'calendar' },
  { key: 'jobs', label: 'Sources', icon: 'plug' },
  { key: 'inbox', label: 'Notifications', icon: 'bell' },
  { key: 'pages', label: 'Pages', icon: 'pages', report: true },
  { key: 'search', label: 'Search', icon: 'search', report: true },
  { key: 'traffic', label: 'Traffic', icon: 'arrows', report: true },
  { key: 'journeys', label: 'Journeys', icon: 'route', report: true, warehouse: true },
  { key: 'goals', label: 'Goals', icon: 'target', report: true },
  { key: 'diagnose', label: 'Page checks', icon: 'terminal', report: true },
  // Only on a site that has one: its repos, its app or extension, its host, its database.
  { key: 'github', label: 'GitHub', icon: 'github', section: true },
  { key: 'extensions', label: 'Stores', icon: 'puzzle', section: true },
  { key: 'hosting', label: 'Hosting', icon: 'cloud', section: true },
  { key: 'databases', label: 'Databases', icon: 'database', section: true },
];

// Each report's question and its tabs. Components are attached in Section.jsx.
export const SECTIONS = {
  pages: { label: 'Pages', q: 'Which content works', tabs: [['pages', 'All pages'], ['health', 'Health']] },
  search: { label: 'Search', q: 'How Google, Bing and AI tools show you', tabs: [['queries', 'Searches'], ['ai', 'AI answers']] },
  traffic: { label: 'Traffic', q: 'Where people come from', tabs: [['sources', 'Traffic']] },
  journeys: { label: 'Journeys', q: 'What people do once they’re here', tabs: [['journeys', 'Journeys']] },
  goals: { label: 'Goals', q: 'Is it working', tabs: [['numbers', 'Goals']] },
  // Not in the sidebar: each page's Checks box runs these and links here for all of them.
  diagnose: { label: 'Page checks', q: 'Run a check on a page', tabs: [['run', 'Page checks']] },
  raw: { label: 'Raw data', q: 'Every event, and the warehouse itself', tabs: [['events', 'Events'], ['paths', 'Sessions'], ['sql', 'SQL']] },
};

// Old view names → [view, tab, extra params]. Covers Explore's tabs and the old sidebar.
export const LEGACY = {
  todos: ['inbox', ''],
  alerts: ['inbox', ''],
  articles: ['pages', 'pages'],
  cycles: ['pages', 'pages'],
  health: ['pages', 'health'],
  search: ['search', 'queries'],
  searches: ['search', 'queries'],
  bing: ['search', 'queries'],
  demand: ['search', 'queries'],
  ai: ['search', 'ai'],
  campaigns: ['traffic', 'sources'],
  overview: ['timeline', ''],
  story: ['timeline', ''],
  posts: ['traffic', 'sources'],
  mentions: ['traffic', 'sources'],
  sessions: ['raw', 'paths'],
  paths: ['raw', 'paths'],
  funnels: ['journeys', 'funnels'],
  routes: ['journeys', 'journeys'],
  retention: ['journeys', 'retention'],
  events: ['raw', 'events'],
  sql: ['raw', 'sql'],
  outcomes: ['goals', 'numbers'],
  explore: ['pages', 'pages'],
};

const VIEW_KEYS = new Set([...VIEWS.map((v) => v.key), 'live', 'raw', 'setup', 'docs', 'feed']);

// The route as { scope, view, tab }. `scope` is a site id or 'all'; `view` is a
// VIEWS key, 'live', 'raw', 'setup', 'account' or 'health' (the old all-sites page).
export function resolve(parts, params) {
  const [section, siteId, rawView] = parts;
  if (params.get('section') === 'jobs' && (section === 'timeline' || (section === 'site' && (!rawView || rawView === 'timeline')))) {
    return { scope: section === 'site' ? siteId : 'all', view: 'jobs', tab: '' };
  }
  if (section === 'site') {
    if (rawView === 'home') return { scope: siteId, view: 'story', tab: '' };
    let view = rawView === 'story' ? 'timeline' : rawView || 'timeline';
    let tab = params.get('tab') || '';
    // Pages' old searches view (?view=searches) is Search now.
    if (view === 'pages' && params.get('view') === 'searches') [view, tab] = ['search', 'queries'];
    else if (!VIEW_KEYS.has(view) && LEGACY[view]) {
      // Old links carried their own params (an open article, a funnel); keep them, but not ?tab.
      [view, tab] = [LEGACY[view][0], LEGACY[view][1]];
    }
    // The Story links to one route (?open=); that's the Routes tab, not the default Steps.
    if (view === 'journeys' && !tab && params.get('open')) tab = 'journeys';
    return { scope: siteId, view, tab };
  }
  if (!section) return { scope: 'all', view: 'story', tab: '' };
  // One site's repos or extension are a section of that site.
  if (['github', 'extensions', 'hosting', 'databases'].includes(section) && params.get('site')) return { scope: params.get('site'), view: section, tab: '' };
  if (section === 'calendar') return { scope: params.get('site') || 'all', view: 'timeline', tab: '' };
  if (section === 'todos') return { scope: 'all', view: 'inbox', tab: '' };
  if (section === 'alerts') return { scope: 'all', view: params.get('view') === 'settings' ? 'alert-settings' : 'inbox', tab: '' };
  if (section === 'settings' || section === 'account') return { scope: 'all', view: 'account', tab: '' };
  // The full uptime and PageSpeed history (?full=1) is still its own page.
  if (section === 'health' && params.get('site') && !params.get('full')) return { scope: params.get('site'), view: 'pages', tab: 'health' };
  if (VIEW_KEYS.has(section)) return { scope: 'all', view: section, tab: params.get('tab') || '' };
  return { scope: 'all', view: section, tab: '' };
}

// The link for a scope + view (+ tab).
export function hrefFor(scope, view, tab = '') {
  const q = tab ? `?tab=${encodeURIComponent(tab)}` : '';
  if (view === 'account') return '#/account';
  if (scope === 'all') return view === 'story' ? '#/' : `#/${view}${q}`;
  if (view === 'story') return `#/site/${scope}/home`;
  return view === 'timeline' && !q ? `#/site/${scope}` : `#/site/${scope}/${view}${q}`;
}

// Views a site shows: Journeys and Raw data need its BigQuery export.
export const hasWarehouse = (site) => !site || site.modes?.warehouse !== false;
export const hasSection = (site, key) => Boolean(site && !site.shared && site.sections?.[key]);
export function viewsFor(site) {
  return VIEWS.filter((v) => (!v.section || hasSection(site, v.key)) && (!v.warehouse || hasWarehouse(site)) && !(v.own && site?.shared) && !(v.key === 'jobs' && site?.shared));
}

// The products a page can be switched to, in the row above it: { all, sites }, or null for a page without the
// row. Home has none (it lists your products), nor do Account and the guides. `all`: the page also has
// one for every product together. On a phone the name in the top bar does this.
const OF_ALL = new Set(['timeline', 'jobs', 'inbox', 'live']);
export function switchable(view, site, sites) {
  const section = VIEWS.some((v) => v.key === view && v.section);
  if (!OF_ALL.has(view) && !section && !SECTIONS[view]) return null;
  if (!site && !OF_ALL.has(view) && !section) return null;
  const has = sites.filter((s) => (section ? hasSection(s, view) : view === 'jobs' ? !s.demo && !s.shared : view === 'journeys' || view === 'raw' ? hasWarehouse(s) : true));
  const all = OF_ALL.has(view) || section;
  return has.length + (all ? 1 : 0) > 1 ? { all, sites: has } : null;
}

// Phone: the bar at the bottom, then More for the rest. 
export const PHONE_TABS = ['story', 'timeline', 'inbox'];
export const MORE_VIEWS = [
  { key: 'jobs', icon: 'plug', label: 'Sources', fact: 'Choose what comes into your feed' },
  { key: 'journeys', icon: 'route', label: 'Journeys', fact: 'What people do once here', warehouse: true },
  { key: 'github', icon: 'github', label: 'GitHub', fact: 'Stars, traffic, issues and pull requests', section: true },
  { key: 'extensions', icon: 'puzzle', label: 'Stores', fact: 'Downloads, users and rating', section: true },
  { key: 'hosting', icon: 'cloud', label: 'Hosting', fact: 'Deploys and what your host counted', section: true },
  { key: 'databases', icon: 'database', label: 'Databases', fact: 'How full they are, and if they answer', section: true },
];

// Views without an item in the sidebar: each has a back link.
export const NO_ITEM = new Set(['inbox', 'live', 'health', 'raw', ...VIEWS.filter((v) => v.report).map((v) => v.key)]);

// The pages you went through to get here, as [{ place, view, label, href }], this one last. Going back to
// one drops what came after it, so two pages never point at each other. Home, Trends and Sources start afresh,
// and the same view of another site takes the place of the one before it.
const STARTS = new Set(['story', 'feed', 'timeline', 'jobs']);
export function walk(trail, now) {
  if (STARTS.has(now.view)) return [now];
  const seen = trail.findIndex((x) => x.place === now.place);
  const before = seen >= 0 ? trail.slice(0, seen) : trail.at(-1)?.view === now.view ? trail.slice(0, -1) : trail;
  return [...before, now].slice(-20);
}
