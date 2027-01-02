// Who a piece of news in the feed came from, by a short key: github, reddit. The feed shows its logo and
// its name (placesOf in shared/sitelens/news.js).
// Only what the news itself says: its service, its link or its text. Nothing known, no name.

const HOSTS = [
  [/(^|\.)reddit\.com$|^redd\.it$/, 'reddit'], [/^news\.ycombinator\.com$/, 'hackernews'], [/(^|\.)producthunt\.com$/, 'producthunt'],
  [/(^|\.)(x|twitter)\.com$|^t\.co$/, 'x'], [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'linkedin'], [/^bsky\.app$/, 'bluesky'], [/^dev\.to$/, 'devto'], [/^lobste\.rs$/, 'lobsters'],
  [/(^|\.)medium\.com$/, 'medium'], [/(^|\.)github\.com$/, 'github'], [/(^|\.)netlify\.com$/, 'netlify'], [/(^|\.)vercel\.com$/, 'vercel'], [/^fly\.io$/, 'fly'], [/^console\.firebase\.google\.com$/, 'firebase'],
  [/^chromewebstore\.google\.com$/, 'chromewebstore'], [/^microsoftedge\.microsoft\.com$/, 'edgeaddons'], [/^addons\.mozilla\.org$/, 'firefoxaddons'], [/^apps\.apple\.com$/, 'appstore'],
  [/^youtu\.be$/, 'youtube'],
];
const STORE = { chrome: 'chromewebstore', edge: 'edgeaddons', firefox: 'firefoxaddons', appstore: 'appstore' };
const PLATFORM = { hn: 'hackernews', ph: 'producthunt' };
const NAMES = { ycombinator: 'hackernews', twitter: 'x' };

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
const known = (list) => [...new Set(list.filter(Boolean))];

function ofHost(host) {
  const h = host.toLowerCase().replace(/^www\./, '');
  const hit = HOSTS.find(([re]) => re.test(h));
  if (hit) return hit[1];
  // "blog.example.co.uk" → example
  const parts = h.split('.').slice(0, -1);
  if (parts.length > 1 && /^(co|com|org|net)$/.test(parts.at(-1))) parts.pop();
  return slug(parts.at(-1) || h);
}
function ofUrl(url) {
  try { return ofHost(new URL(url).hostname); } catch { return ''; }
}

// A deploy, release, post, mention, ad or note from the calendar.
export function eventHandles({ kind, source = '', label = '', url = '' }) {
  // The sample site's own deploys and releases say who theirs would be from.
  if (source === 'demo' && kind === 'deploy') return ['vercel'];
  if (source === 'demo' && kind === 'release') return ['github'];
  if (kind === 'claude') return ['claude'];
  if (kind === 'note' || kind === 'custom') return ['you'];
  if (kind === 'ad') return known([slug(/^(\w+) Ads:/.exec(label)?.[1] ? `${/^(\w+) Ads:/.exec(label)[1]}ads` : '')]);
  if (['vercel', 'netlify', 'cloudflarepages', 'fly', 'firebase', 'github'].includes(source)) return [source];
  if ((kind === 'post' || kind === 'mention') && !url && /^(Show|Ask|Tell|Launch) HN: /.test(label)) return ['hackernews'];
  if (kind === 'post' || kind === 'mention') return known([ofUrl(url) || slug(/^(?:Your )?([\w. ]+?)(?: post)?: /.exec(label)?.[1] || '')]);
  // A deploy's own address is your site's, so only a service we know counts.
  const host = /^https?:/.test(url) ? new URL(url).hostname.replace(/^www\./, '') : '';
  return known([HOSTS.find(([re]) => re.test(host))?.[1]]);
}

// A UTM link: the place its visits came from.
export function linkHandles(from) {
  const name = String(from || '').trim();
  if (!name || /^\(|^(direct|unknown)$/i.test(name)) return ['googleanalytics'];
  const h = /^[\w-]+(\.[\w-]+)+$/.test(name) ? ofHost(name) : slug(name);
  return known([PLATFORM[h] || NAMES[h] || h]);
}

// Where a goal is counted. `stores` are those the product is in; a goal named after one is only that one's.
export function goalHandles({ source, label = '' }, stores = []) {
  if (source === 'event' || source === 'page') return ['googleanalytics'];
  if (['downloads', 'stars', 'pulls'].includes(source)) return ['github'];
  if (source !== 'installs') return [];
  const all = known(stores.map((s) => STORE[s]));
  const named = all.filter((s) => slug(label).includes(s));
  return named.length ? named : all;
}

export const changeHandles = (what) => ({ Visits: ['googleanalytics'], Visitors: ['googleanalytics'], 'Search clicks': ['googlesearch'] })[what] || [];

// An alert about someone's service is that service's news; the rest is what Kauzl checked.
export function alertHandles({ subject, detail = '' }, stores = []) {
  if (subject?.type === 'repo') return ['github'];
  if (subject?.type === 'extension' && stores.length) return known(stores.map((s) => STORE[s]));
  if (subject?.type === 'host') return [subject.id.split(':')[0]];
  if (subject?.type === 'database') {
    const on = /\b(Supabase|Upstash|Neon|Cloudflare|PlanetScale|Turso|MongoDB|Redis|Postgres(?:QL)?|MySQL)\b/i.exec(detail)?.[1];
    if (on) return [slug(on)];
  }
  return ['kauzl'];
}
