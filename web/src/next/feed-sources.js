// The places that can come into your feed, and where each is connected. `id` is the one in the site's own
// list (server/timeline-sources.mjs), which says what's on already. `instead`: it counts visits too, so it's
// only offered while nothing else does.
export const PLACES = [
  { id: 'analytics', label: 'Google Analytics', fact: 'Visits, and the days that were busier than usual', part: 'analytics' },
  { id: 'plausible', label: 'Plausible', fact: 'Visits, if you count them there', href: '#/account?i=plausible', instead: true },
  { id: 'posthog', label: 'PostHog', fact: 'Visits, if you count them there', href: '#/account?i=posthog', instead: true },
  { id: 'cloudflare', label: 'Cloudflare', fact: 'Visits, if you count them there', href: '#/account?i=cloudflare', instead: true },
  { id: 'search', label: 'Google Search Console', fact: 'Clicks from Google, and what people searched for', part: 'analytics' },
  { id: 'bing', label: 'Bing Webmaster Tools', fact: 'Clicks from Bing', href: '#/account?i=bing' },
  { id: 'github', label: 'GitHub', fact: 'Stars, releases, issues and pull requests', part: 'code' },
  { id: 'extensions', label: 'App and extension stores', fact: 'Installs, new versions, ratings and reviews', part: 'distribution' },
  { id: 'posts', brand: 'x', label: 'Your accounts', fact: 'What you post on X, Reddit and others, and what people say under it', add: 'accounts' },
  { id: 'vercel', label: 'Vercel', fact: 'Each deploy, on the day it ships', part: 'hosting' },
  { id: 'netlify', label: 'Netlify', fact: 'Each deploy, failed ones too', href: '#/account?i=netlify' },
  { id: 'cloudflarepages', label: 'Cloudflare Pages', fact: 'Each deploy, failed ones too', href: '#/account?i=cloudflarepages' },
  { id: 'fly', label: 'Fly.io', fact: 'Each release, on the day it ships', href: '#/account?i=fly' },
  { id: 'firebase', label: 'Firebase App Hosting', fact: 'Each rollout, on the day it ships', part: 'hosting' },
  ...[['stripe', 'Stripe'], ['dodo', 'Dodo Payments'], ['polar', 'Polar'], ['paddle', 'Paddle']].map(([id, label]) => ({ id, label, fact: 'What people pay you, less refunds', href: `#/account?i=${id}` })),
];
const COUNTS_VISITS = ['analytics', ...PLACES.filter((p) => p.instead).map((p) => p.id)];

export const placeHref = (place, site) => place.href
  || (place.add ? `#/site/${encodeURIComponent(site.id)}/traffic?add=${place.add}` : `#/account?${new URLSearchParams({ tab: 'sites', edit: site.id, part: place.part })}`);

// The places that aren't in this site's feed yet.
export function notYet(connected) {
  const on = new Set(connected.map((row) => row.id));
  const visits = COUNTS_VISITS.some((id) => on.has(id));
  return PLACES.filter((p) => !on.has(p.id) && !(p.instead && visits));
}
