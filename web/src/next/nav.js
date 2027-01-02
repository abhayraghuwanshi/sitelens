// Where everything lives in the app (docs/redesign/README.md → Navigation).
// One scope (a site, or All sites) and one view. Routes:
//   All sites:  #/ (Sites) · #/inbox · #/timeline · #/live · #/<report> (pick a site)
//   One site:   #/site/<id>/home (its Home) · #/site/<id> (its Timeline) · #/site/<id>/<view>[?tab=<tab>]
//   A product without a site: #/feed?of=product:<id>
// Older links (#/todos, #/alerts, #/calendar, #/site/<id>/<old report>…) land in
// the right view and tab through LEGACY below.

import { docOf } from '../../../shared/sitelens/docs.js';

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

// ── What a page is, for going back (trail.js) ──
// Home, Trends and Sources are where you start, so they have no way back.
const STARTS = new Set(['story', 'feed', 'timeline', 'jobs']);
// Account's tabs. The first is the one without a ?tab.
export const ACCOUNT_TABS = [
  { key: 'sites', label: 'Sites & products' },
  { key: 'integrations', label: 'Connections' },
  { key: 'mcp', label: 'Claude & agents' },
  { key: 'activity', label: 'Your activity' },
];
// What opens over a page, by its name in the address; ?panel= does on every page.
const OVER = { inbox: ['open'], search: ['q'], traffic: ['src', 'post', 'add'], pages: ['ix'], jobs: ['job'], timeline: ['day'] };

const split = (href) => {
  const [path, search = ''] = String(href).replace(/^#/, '').split('?');
  return [path.split('/').filter(Boolean), new URLSearchParams(search)];
};

// The one thing a page shows, or '' for a list. A form starts with +.
const ITEM = {
  pages: (p) => (p.get('edit') ? '+' : '') + (p.get('article') || p.get('path') || ''),
  github: (p) => p.get('repo'),
  extensions: (p) => (p.has('add') ? '+add' : p.get('item')),
  hosting: (p) => p.get('item'),
  databases: (p) => (p.get('query') ? 'query' : p.get('item')),
  jobs: (p) => (['github', 'sql', 'api'].includes(p.get('new')) ? '+number' : p.has('new') ? '+new' : ''),
  goals: (p) => (p.get('edit') ? '+goals' : ''),
  docs: (p) => p.get('d') || 'how',
  feed: (p) => p.get('of'),
  health: (p) => p.get('site'),
  outcomes: (p, parts) => parts[1],
  posts: (p, parts) => parts[1],
  account: (p) => {
    const [i, tab, edit] = ['i', 'tab', 'edit'].map((k) => p.get(k));
    if (i === 'metrics' && p.get('source')) return `+source:${p.get('source')}`;
    if (i === 'metrics' && edit) return `+metric:${edit}`;
    if ((i && i !== 'mcp') || p.get('connected')) return `i:${i || 'google'}`; // back from Google's sign-in
    if (p.get('product') || (tab === 'products' && edit)) return `+product:${p.get('product') || edit}`;
    if (edit === 'new') return '+site';
    const part = p.get('part') || p.get('focus');
    if (edit) return part ? `+part:${edit}:${part}` : `site:${edit}`;
    return '';
  },
};

function tabOf(view, tab, params) {
  if (view === 'account') return params.get('i') === 'mcp' ? 'mcp' : ACCOUNT_TABS.slice(1).some((t) => t.key === tab) ? tab : '';
  if (view === 'journeys' && tab === 'funnels') return tab;
  return SECTIONS[view]?.tabs.slice(1).some(([k]) => k === tab) ? tab : '';
}

// An address as a page: `key` is the page or item, `open` is what's open over it. Two addresses with the same key
// and nothing else open are one page that looks different (its period, its sort), which is no step to go back through.
export function pageOf(href) {
  const [parts, params] = split(href);
  const to = resolve(parts, params);
  const view = to.view === 'feed' && !params.get('of') ? 'story' : to.view;
  const item = ITEM[view]?.(params, parts) || '';
  const tab = item ? '' : tabOf(view, to.tab || params.get('tab'), params);
  const open = [...(OVER[view] || []).filter((k) => params.get(k)).map((k) => `${k}=${params.get(k)}`), ...(params.get('panel') || '').split(',').filter(Boolean)];
  if (view === 'timeline' && params.get('z') === 'day') open.push('z=day'); // a whole day, instead of the calendar
  return { key: [to.scope, view, tab, item].join('/'), scope: to.scope, view, tab, item, open, form: item.startsWith('+'), top: STARTS.has(view) && !(view === 'jobs' && item), path: params.get('path') || '' };
}

// Where "←" goes on a page you didn't come to from another one (a link someone sent you).
const PARENT = {
  pages: ({ scope, item, form }) => (form ? `#/site/${scope}/pages?article=${encodeURIComponent(item.slice(1))}` : item && hrefFor(scope, 'pages')),
  diagnose: ({ scope, path }) => `${hrefFor(scope, 'pages')}${path ? `?article=${encodeURIComponent(path)}` : ''}`,
  journeys: ({ scope, tab }) => tab && hrefFor(scope, 'journeys'),
  raw: ({ scope }) => hrefFor(scope, 'journeys'),
  goals: ({ scope }) => `#/site/${scope}/timeline?by=goal`,
  jobs: ({ scope, item }) => `${hrefFor(scope, 'jobs')}${item === '+number' ? '?new=1' : ''}`,
  'alert-settings': () => '#/inbox',
  setup: () => '#/account',
  posts: ({ item }) => item && '#/posts',
  docs: ({ item }) => item !== 'how' && '#/docs',
  account: ({ item }) => {
    const [kind, id, part] = item.split(':');
    if (part) return `#/account?tab=sites&edit=${encodeURIComponent(id)}`;
    return { 'i': '#/account?tab=integrations', '+source': '#/account?i=metrics', '+metric': '#/account?i=metrics', '+site': '#/account', site: '#/account', '+product': '#/account' }[kind];
  },
  ...Object.fromEntries(['github', 'extensions', 'hosting', 'databases'].map((view) => [view, ({ scope, item }) => item && hrefFor(scope, view)])),
};
export function parentOf(page, sites = []) {
  // Someone else's site has no Home here.
  const home = sites.find((s) => s.id === page.scope)?.shared ? 'timeline' : 'story';
  return PARENT[page.view]?.(page) || hrefFor(page.scope, home);
}

// What "←" calls a page: `said`, the name it gave itself (useName in trail.js), or the one its address has. With a
// day open over it, which day. A page of the same name on another product says whose it is.
const NAMES = { feed: 'Home', live: 'Live', account: 'Account', docs: 'Docs', 'alert-settings': 'Notification settings', setup: 'Config file', health: 'Site health', posts: 'Posts', mentions: 'Mentions', outcomes: 'Goals' };
const siteName = (sites, id) => sites.find((s) => s.id === id)?.label;
const ITEM_NAME = {
  pages: ({ item, form }) => (form ? 'Edit the page' : item),
  github: ({ item }) => item.split('/').at(-1),
  extensions: ({ form }) => (form ? 'Add to Stores' : 'Listing'),
  hosting: () => 'Project',
  databases: ({ item }) => (item === 'query' ? 'Run a query' : 'Database'),
  posts: () => 'Post',
  jobs: ({ item }) => (item === '+new' ? 'Add to your feed' : 'Add a number'),
  goals: () => 'Edit goals',
  docs: ({ item }) => item !== 'how' && docOf(item)?.title,
  account: ({ item }, sites) => {
    const [kind, id] = item.split(':');
    if (kind === 'site' || kind === '+part') return `${siteName(sites, id) || 'Site'} settings`;
    if (kind === 'i') return id === 'metrics' ? 'Databases' : docOf(id)?.title || 'Connection';
    return { '+source': id === 'new' ? 'Add a database' : 'Edit the database', '+metric': 'Metric', '+site': 'Add a site', '+product': 'Product' }[kind];
  },
};
const dayName = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export function nameOf(page, sites = [], now = null, said = '') {
  const { view, tab, item, scope } = page;
  const tabName = view === 'account' ? ACCOUNT_TABS.find((t) => t.key === (tab || 'sites')).label : tab && SECTIONS[view].tabs.find(([k]) => k === tab)?.[1];
  const name = said || (item && ITEM_NAME[view]?.(page, sites)) || tabName || VIEWS.find((v) => v.key === view)?.label || SECTIONS[view]?.label || NAMES[view] || 'Back';
  const day = now && /^day[=:](\d{4}-\d\d-\d\d)$/.exec(page.open.at(-1) || '')?.[1];
  return [name, now && now.scope !== scope && nameOf(now, sites) === name && (siteName(sites, scope) || 'All sites'), day && dayName(day)].filter(Boolean).join(' · ');
}
