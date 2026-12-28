import { installsLabel } from '../../shared/stores.js';

// A goal is a result: the final number a site is for. These turn what a site sends into goals.

// Everyday names for the events most sites send.
const NAMES = {
  sign_up: 'Sign-ups', login: 'Sign-ins', purchase: 'Purchases', subscribe: 'Subscriptions', generate_lead: 'Leads',
  file_download: 'Downloads started', begin_checkout: 'Checkouts started', install: 'Installs',
};
export const nameOf = (event) => NAMES[event] || event.replace(/_/g, ' ').trim().replace(/^./, (c) => c.toUpperCase());

const same = (a, b) => a.source === b.source && (a.match || '') === (b.match || '');
export const results = (goals) => goals.filter((g) => g.role !== 'step');

// What this site could count and doesn't yet: its store and releases first, then likely events, then the rest.
export function choices({ goals, events = [], suggested = [], store = [], repos = false, hosted = false }) {
  const people = new Map(events.map((e) => [e.name, e.users]));
  const likely = suggested.filter((g) => g.source === 'event' && g.role !== 'step').map((g) => g.match);
  const names = [...new Set([...likely, ...events.map((e) => e.name)])];
  const all = [
    ...(store.length ? [{ source: 'installs', label: installsLabel(store) }] : []),
    ...(repos ? [{ source: 'downloads', label: 'App downloads' }, { source: 'stars', label: 'GitHub stars' }, { source: 'pulls', label: 'Pull requests' }] : []),
    ...(hosted ? [{ source: 'deploys', label: 'Deploys' }] : []),
    ...names.map((match) => ({ source: 'event', match, label: nameOf(match), people: people.get(match) || 0 })),
  ];
  return all.filter((c) => !results(goals).some((g) => same(g, c)));
}

// Adds a result. A step that counted the same thing becomes the result instead of being counted twice.
export function add(goals, { source, match, label }) {
  return [...goals.filter((g) => !same(g, { source, match })), { source, ...(match ? { match } : {}), label, role: 'outcome' }];
}
export const remove = (goals, goal) => goals.filter((g) => !same(g, goal));

// "https://site.com/pricing" or "pricing" → "/pricing"; '' when it isn't a page.
export function pageOf(text) {
  const path = text.trim().replace(/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(?=\/|$)/i, '');
  if (!path || /\s/.test(path)) return '';
  return path.startsWith('/') ? path : `/${path}`;
}
