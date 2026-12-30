// My posts: what *you* published about your products, from the accounts you
// name, with the traffic each post likely brought.
//
//  - Reddit: /user/<name>/submitted through the official OAuth app from
//    Settings → Mentions when there is one (app-only token; Reddit's anonymous
//    JSON 403s). Without an app, the public submitted.rss feed: same posts, no
//    scores. A later OAuth sync fills the scores in.
//  - Hacker News: Algolia, tags=story,author_<name>. No key.
//  - Dev.to: /api/articles?username=<name>. No key.
//  - Medium: the public RSS feed medium.com/feed/@<name>. No key, no metrics.
//  - Product Hunt: GraphQL user(username).madePosts with the developer token.
//  - Bluesky: the public AppView, app.bsky.feed.getAuthorFeed. No key.
//  - Mastodon: the instance's public accounts/lookup + statuses API. No key.
//  - Lobsters: /~<name>/stories.json. No key.
//  - X, Instagram, LinkedIn, TikTok and anything else: added by URL. X charges
//    for every post read, and the others want a sign-in and an approved app.
//    The words of an X post you add come from its public embed. No key.
//    Their usernames are saved all the same, so they're ready when that comes.
//
// A post belongs to a product when it names one (product name, keywords,
// domains, repos) or when you assign it. Traffic is GA4 sessions from that
// platform's referrers on the post day and the two days after, or exact
// sessions for its utm_campaign when the posted link carries one.

import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { runReport } from './ga-limit.mjs';
import { hostFilter } from '../shared/sitelens/reports.js';
import { ValidationError } from './store.mjs';
import { historyRange } from './github.mjs';
import { sourceFamily } from './journey.mjs';
import { createCache } from './cache.mjs';
import { UTM_SOURCES } from '../shared/utm.js';
import { BRAND_MARKS } from '../shared/brand-marks.js';
import { plain, talkReader } from './post-talk.mjs';

const DAY = 86_400_000;
const USER_AGENT = 'node:kauzl:0.2 (local analytics dashboard)';
const WINDOW_DAYS = 3;
// How long after a look a post is looked at again, by its age: the first days are the busy ones.
const LOOK = [[3 * DAY, 15 * 60_000], [10 * DAY, 2 * 3_600_000], [30 * DAY, 6 * 3_600_000]];
const LOOKS = 10; // posts looked at in one go
const FRESH = 5 * 60_000; // opened within this long of the last look: not asked again
const lookEvery = (age) => LOOK.find(([most]) => age < most)?.[1] || Infinity;

export const PLATFORMS = {
  reddit: { label: 'Reddit', family: 'Reddit', fetch: true, handle: 'u/username' },
  hn: { label: 'Hacker News', family: 'Hacker News', fetch: true, handle: 'username' },
  devto: { label: 'Dev.to', family: 'dev.to', fetch: true, handle: 'username' },
  medium: { label: 'Medium', family: 'medium.com', fetch: true, handle: '@username' },
  ph: { label: 'Product Hunt', family: 'Product Hunt', fetch: true, handle: 'username' },
  bluesky: { label: 'Bluesky', family: 'Bluesky', fetch: true, handle: 'name.bsky.social', pattern: /^[a-z0-9.-]{3,253}\.[a-z]{2,}$/i },
  mastodon: { label: 'Mastodon', family: 'Mastodon', fetch: true, handle: 'name@mastodon.social', pattern: /^[\w.-]{1,40}@[a-z0-9.-]+\.[a-z]{2,}$/i },
  lobsters: { label: 'Lobsters', family: 'Lobsters', fetch: true, handle: 'username' },
  x: { label: 'X', family: 'X', fetch: false, handle: 'username', pattern: /^\w{1,15}$/ },
  instagram: { label: 'Instagram', family: 'Instagram', fetch: false, handle: 'username', pattern: /^[\w.]{1,30}$/ },
  linkedin: { label: 'LinkedIn', family: 'LinkedIn', fetch: false, handle: 'username or company page', pattern: /^(company\/)?[\p{L}\p{N}_%-]{2,100}$/u },
  tiktok: { label: 'TikTok', family: 'TikTok', fetch: false, handle: 'username', pattern: /^[\w.]{2,24}$/ },
  other: { label: 'Other', family: '', fetch: false },
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY, platform TEXT NOT NULL, handle TEXT, title TEXT, text TEXT,
  permalink TEXT, link TEXT, community TEXT, points INTEGER, comments INTEGER,
  created_at INTEGER NOT NULL, product TEXT DEFAULT NULL, manual INTEGER DEFAULT 0,
  hidden INTEGER DEFAULT 0, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS posts_created ON posts (created_at);
CREATE TABLE IF NOT EXISTS post_comments (
  post_id TEXT NOT NULL, id TEXT NOT NULL, by TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL,
  PRIMARY KEY (post_id, id)
);
-- A row each time a number is another one: what a post gained lately is the difference.
CREATE TABLE IF NOT EXISTS post_counts (
  post_id TEXT NOT NULL, at INTEGER NOT NULL, points INTEGER, comments INTEGER, came INTEGER,
  PRIMARY KEY (post_id, at)
);
CREATE TABLE IF NOT EXISTS post_checks (post_id TEXT PRIMARY KEY, at INTEGER NOT NULL);
`;

const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const strip = (s) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#39;|&#x27;/g, '\'').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const cleanHandle = (h) => {
  const raw = String(h || '').trim();
  // A Mastodon profile URL names the instance too: https://host/@me → me@host.
  const masto = raw.match(/^https?:\/\/([^/]+)\/@([\w.-]+)/);
  if (masto && !/bsky\.app$/.test(masto[1])) return `${masto[2]}@${masto[1]}`;
  return raw.replace(/^https?:\/\/[^/]+\//, '').replace(/^(u\/|user\/|profile\/|@|~)/i, '').replace(/[/?#].*$/, '');
};
const decode = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, '\'').replace(/&amp;/g, '&');
const firstLine = (text) => {
  const line = String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  return line.length > 120 ? `${line.slice(0, 117)}…` : line;
};

/* ---------- parsers (unit-tested) ---------- */

export function parseRedditSubmitted(json, handle) {
  return (json.data?.children || []).filter((c) => c.kind === 't3' && c.data?.id).map(({ data: d }) => ({
    id: `reddit:${d.name || `t3_${d.id}`}`,
    platform: 'reddit',
    handle,
    title: strip(d.title),
    text: strip(d.selftext).slice(0, 1000),
    permalink: `https://www.reddit.com${d.permalink}`,
    link: d.is_self ? '' : d.url || '',
    community: d.subreddit_name_prefixed || (d.subreddit ? `r/${d.subreddit}` : ''),
    points: Number(d.score) || 0,
    comments: Number(d.num_comments) || 0,
    createdAt: Math.round(Number(d.created_utc) * 1000),
  }));
}

export function parseHnStories(json, handle) {
  return (json.hits || []).map((h) => ({
    id: `hn:${h.objectID}`,
    platform: 'hn',
    handle,
    title: strip(h.title),
    text: strip(h.story_text).slice(0, 1000),
    permalink: `https://news.ycombinator.com/item?id=${h.objectID}`,
    link: h.url || '',
    community: h.title?.startsWith('Show HN') ? 'Show HN' : h.title?.startsWith('Ask HN') ? 'Ask HN' : '',
    points: Number(h.points) || 0,
    comments: Number(h.num_comments) || 0,
    createdAt: Number(h.created_at_i) * 1000,
  }));
}

export function parseDevto(list, handle) {
  return (Array.isArray(list) ? list : []).map((a) => ({
    id: `devto:${a.id}`,
    platform: 'devto',
    handle,
    title: strip(a.title),
    text: strip(a.description).slice(0, 1000),
    permalink: a.url,
    link: a.canonical_url && a.canonical_url !== a.url ? a.canonical_url : '',
    community: (a.tag_list || []).map((t) => `#${t}`).join(' '),
    points: Number(a.public_reactions_count ?? a.positive_reactions_count) || 0,
    comments: Number(a.comments_count) || 0,
    createdAt: Date.parse(a.published_at || a.published_timestamp),
  }));
}

export function parseMediumRss(xml, handle) {
  const items = String(xml || '').split('<item>').slice(1);
  return items.map((raw) => {
    const tag = (name) => strip((raw.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1]);
    const link = tag('link').replace(/\?source=.*$/, '');
    const guid = tag('guid');
    return {
      id: `medium:${guid.split('/').pop() || link}`,
      platform: 'medium',
      handle,
      title: tag('title'),
      text: tag('content:encoded').slice(0, 1000),
      permalink: link,
      link: '',
      community: [...raw.matchAll(/<category><!\[CDATA\[(.*?)\]\]><\/category>/g)].map((m) => `#${m[1]}`).join(' '),
      points: null,
      comments: null,
      createdAt: Date.parse(tag('pubDate')),
    };
  }).filter((p) => p.title && Number.isFinite(p.createdAt));
}

export function parsePhMadePosts(json, handle) {
  return (json.data?.user?.madePosts?.edges || []).map(({ node: p }) => ({
    id: `ph:${p.id}`,
    platform: 'ph',
    handle,
    title: `${p.name} — ${p.tagline || 'launch'}`,
    text: '',
    permalink: p.url,
    link: p.website || '',
    community: 'Launch',
    points: Number(p.votesCount) || 0,
    comments: Number(p.commentsCount) || 0,
    createdAt: Date.parse(p.featuredAt || p.createdAt),
  }));
}

// Reddit's public Atom feed of a user's submissions. No scores in it.
export function parseRedditRss(xml, handle) {
  return String(xml || '').split('<entry>').slice(1).map((raw) => {
    const tag = (name) => (raw.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || '';
    const permalink = (raw.match(/<link href="([^"]+)"/) || [])[1] || '';
    const html = decode(tag('content'));
    const link = (html.match(/<a href="([^"]+)">\[link\]<\/a>/) || [])[1] || '';
    const community = (permalink.match(/reddit\.com\/(r\/[^/]+)/) || [])[1] || '';
    return {
      id: `reddit:${tag('id')}`,
      platform: 'reddit',
      handle,
      title: strip(decode(tag('title'))),
      text: strip(html.replace(/<a href="[^"]+">\[(link|comments)\]<\/a>/g, '').replace(/submitted by[\s\S]*$/, '')).slice(0, 1000),
      permalink,
      link: link === permalink ? '' : decode(link),
      community: community.startsWith('r/u_') ? '' : community,
      points: null,
      comments: null,
      createdAt: Date.parse(tag('published') || tag('updated')),
    };
  }).filter((p) => /^reddit:t3_/.test(p.id) && Number.isFinite(p.createdAt));
}

// Bluesky author feed: own posts only (reposts carry a reason), title from the first line.
export function parseBlueskyFeed(json, handle) {
  return (json.feed || []).filter((f) => !f.reason && f.post?.author?.handle?.toLowerCase() === handle.toLowerCase()).map(({ post: p }) => {
    const text = String(p.record?.text || '');
    const external = p.record?.embed?.external?.uri || p.record?.embed?.media?.external?.uri || '';
    const facet = (p.record?.facets || []).flatMap((f) => f.features || []).find((f) => f.uri)?.uri || '';
    return {
      id: `bluesky:${p.uri}`,
      platform: 'bluesky',
      handle,
      title: firstLine(text) || 'Bluesky post',
      text: text.slice(0, 1000),
      permalink: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split('/').pop()}`,
      link: external || facet,
      community: '',
      points: (Number(p.likeCount) || 0) + (Number(p.repostCount) || 0),
      comments: Number(p.replyCount) || 0,
      createdAt: Date.parse(p.record?.createdAt || p.indexedAt),
    };
  });
}

export function parseMastodonStatuses(list, handle) {
  return (Array.isArray(list) ? list : []).filter((st) => !st.reblog).map((st) => {
    const lines = String(st.content || '').replace(/<p class="quote-inline">[\s\S]*?<\/p>/, '').split(/<\/p>|<br\s*\/?>/).map(strip).filter(Boolean);
    const text = lines.join('\n');
    const href = [...String(st.content || '').matchAll(/<a href="([^"]+)"(?![^>]*class="[^"]*(mention|hashtag))/g)].map((m) => decode(m[1]));
    return {
      id: `mastodon:${st.uri || st.url}`,
      platform: 'mastodon',
      handle,
      title: firstLine(text) || 'Mastodon post',
      text: text.slice(0, 1000),
      permalink: st.url || st.uri,
      link: st.card?.url || href.find((u) => !/\/@[\w.-]+\/\d+/.test(u)) || '',
      community: (st.tags || []).map((t) => `#${t.name}`).join(' '),
      points: (Number(st.favourites_count) || 0) + (Number(st.reblogs_count) || 0),
      comments: Number(st.replies_count) || 0,
      createdAt: Date.parse(st.created_at),
    };
  });
}

// Lobsters lists stories a user submitted, including other people's links.
export function parseLobsters(list, handle) {
  return (Array.isArray(list) ? list : []).map((st) => ({
    id: `lobsters:${st.short_id}`,
    platform: 'lobsters',
    handle,
    title: strip(st.title),
    text: strip(st.description_plain || st.description).slice(0, 1000),
    permalink: st.comments_url || st.short_id_url,
    link: st.url || '',
    community: (st.tags || []).map((t) => `#${t}`).join(' '),
    points: Number(st.score) || 0,
    comments: Number(st.comment_count) || 0,
    createdAt: Date.parse(st.created_at),
  }));
}

// Platform from a pasted URL, for posts added by hand.
export function platformOf(url) {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  })();
  if (/(^|\.)linkedin\.com$|^lnkd\.in$/.test(host)) return 'linkedin';
  if (/^(x|twitter)\.com$/.test(host)) return 'x';
  if (/(^|\.)instagram\.com$/.test(host)) return 'instagram';
  if (/(^|\.)tiktok\.com$/.test(host)) return 'tiktok';
  if (/(^|\.)reddit\.com$|^redd\.it$/.test(host)) return 'reddit';
  if (host === 'news.ycombinator.com') return 'hn';
  if (host === 'dev.to') return 'devto';
  if (/(^|\.)medium\.com$/.test(host)) return 'medium';
  if (/producthunt\.com$/.test(host)) return 'ph';
  if (host === 'bsky.app') return 'bluesky';
  if (host === 'lobste.rs') return 'lobsters';
  if (/\/@[\w.-]+\/\d+$/.test(url) && /mastodon|mstdn|fosstodon|hachyderm|infosec\.exchange/.test(host)) return 'mastodon';
  return host ? 'other' : '';
}

// One key per post whatever URL form it's given in, so a post added by hand and
// the same post synced later are recognised as one: Reddit by its comments id
// (old./new./redd.it alike), HN by item id, anything else by host + path.
export function postKey(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  const host = u.hostname.toLowerCase().replace(/^(www|old|new|np|m)\./, '');
  const path = u.pathname.replace(/\/+$/, '');
  if (host === 'reddit.com') {
    const id = (path.match(/\/comments\/([a-z0-9]+)/i) || [])[1];
    if (id) return `reddit:${id.toLowerCase()}`;
  }
  if (host === 'redd.it' && /^\/[a-z0-9]+$/i.test(path)) return `reddit:${path.slice(1).toLowerCase()}`;
  if (host === 'news.ycombinator.com' && u.searchParams.get('id')) return `hn:${u.searchParams.get('id')}`;
  return `${host}${path}`;
}

// Where a post's visits come from in GA4. A site Kauzl has no name for goes by its own address.
const familyOf = (p) => PLATFORMS[p.platform]?.family || (p.platform === 'other' ? sourceFamily(hostOf(p.permalink)) : '');

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

// A post added without a title: Reddit's address holds it, any other is shown without the https.
export function titleFrom(url) {
  const slug = /reddit\.com\/r\/[^/]+\/comments\/\w+\/([^/?#]+)/i.exec(url)?.[1];
  if (slug) {
    const words = slug.replace(/_+/g, ' ').trim();
    if (words) return words[0].toUpperCase() + words.slice(1);
  }
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '').slice(0, 200);
}

/* One post on X, from its address: who and which number. */
const X_POST = /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w{1,15})\/status\/(\d{1,20})(?=$|[/?#])/i;
export function xPost(url) {
  const [, name, number] = X_POST.exec(String(url || '')) || [];
  return number ? { number, url: `https://x.com/${name}/status/${number}` } : null;
}

// The number of a post on X holds the moment it was posted. 0 when that can't be right.
export function xPostedAt(number, now = Date.now()) {
  const at = Number((BigInt(number) >> 22n) + 1288834974657n);
  return at >= Date.UTC(2019, 0, 1) && at <= now ? at : 0;
}

// A title ends between words, not inside one.
const titleOf = (text) => {
  const line = text.split('\n').map((l) => l.trim()).find(Boolean) || '';
  if (line.length <= 120) return line;
  const cut = line.slice(0, 120);
  return `${(/\s/.test(cut) ? cut.replace(/\s+\S*$/, '') : cut).replace(/[\s,;:.]+$/, '')}…`;
};

// X's embed of one post: its words are the <p>, with links to its pictures and cards at the end.
export function parseXEmbed(json) {
  const p = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(String(json?.html || ''))?.[1] || '';
  const text = plain(p.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/(\s*(https?:\/\/t\.co\/\w+|pic\.(twitter|x)\.com\/\w+))+\s*$/i, '').trim();
  return { text, title: titleOf(text), handle: /^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w{1,15})\/?$/i.exec(String(json?.author_url || ''))?.[1] || '' };
}

export function utmCampaign(...urls) {
  for (const u of urls) {
    try {
      const c = new URL(u).searchParams.get('utm_campaign');
      if (c) return c;
    } catch { /* not a URL */ }
  }
  return '';
}

// Terms that tie a post to a product: name, keywords, domains, site host, repo names.
export function productTerms(product, sites = []) {
  const site = sites.find((s) => s.id === product.siteId);
  const terms = [
    product.label,
    ...(product.keywords || []),
    ...(product.domains || []).map((d) => d.name),
    site && !site.demo ? String(site.host || '').replace(/^www\./, '') : '',
    ...(product.repos || []).flatMap((r) => [r, r.split('/').pop()]),
    ...(product.extensionIds || []),
  ];
  return [...new Set(terms.map((t) => String(t || '').toLowerCase().trim()).filter((t) => t.length >= 4))];
}

export function matchProduct(post, products, sites) {
  // Filed under a site that had no product of its own at the time.
  if (post.product?.startsWith('site:')) return products.find((p) => `site:${p.siteId}` === post.product)?.id || '';
  if (post.product) return post.product;
  const hay = `${post.title} ${post.text} ${post.link}`.toLowerCase();
  const hit = products.find((p) => productTerms(p, sites).some((t) => hay.includes(t)));
  return hit?.id || '';
}

// Sessions likely sent by one post: its platform's referrers on the post day and
// the next two, split evenly between this platform's posts in the same window.
export function attribute(posts, daily) {
  return posts.map((p) => {
    const family = familyOf(p);
    const campaign = utmCampaign(p.link, p.permalink);
    if (campaign && daily.campaigns) {
      const exact = daily.campaigns.get(campaign.toLowerCase()) || 0;
      return { ...p, sessions: exact, attribution: 'utm' };
    }
    if (!family) return { ...p, sessions: null, attribution: '' };
    const days = Array.from({ length: WINDOW_DAYS }, (_, i) => isoDay(p.createdAt + i * DAY));
    let total = 0;
    for (const day of days) {
      const sessions = daily.byFamily.get(`${day}|${family}`) || 0;
      if (!sessions) continue;
      const sharing = posts.filter((o) => o.platform === p.platform && familyOf(o) === family && o.product === p.product && !utmCampaign(o.link, o.permalink)
        && day >= isoDay(o.createdAt) && day <= isoDay(o.createdAt + (WINDOW_DAYS - 1) * DAY)).length || 1;
      total += sessions / sharing;
    }
    return { ...p, sessions: Math.round(total), attribution: 'timing' };
  });
}

export function normalizeAccounts(input = []) {
  const out = [];
  for (const a of input) {
    const platform = String(a?.platform || '');
    // linkedin.com/in/me is a person, linkedin.com/company/us a page: only the page keeps its first part.
    const handle = platform === 'linkedin' ? String(a?.handle || '').trim().replace(/^(https?:\/\/)?([\w-]+\.)*linkedin\.com\//i, '').replace(/^(in\/|@)/i, '').replace(/[?#].*$|\/+$/g, '')
      : platform === 'tiktok' ? cleanHandle(String(a?.handle || '').trim().replace(/^(https?:\/\/)?([\w-]+\.)*tiktok\.com\/@?/i, '').split(/[/?#]/)[0]) : cleanHandle(a?.handle);
    if (!PLATFORMS[platform]?.handle) throw new ValidationError(`${PLATFORMS[platform]?.label || platform || 'That platform'} can’t be fetched; add its posts by URL instead.`);
    if (!(PLATFORMS[platform].pattern || /^[\w.-]{2,40}$/).test(handle)) throw new ValidationError(`“${a?.handle}” isn’t a ${PLATFORMS[platform].label} username.`);
    if (!out.some((x) => x.platform === platform && x.handle.toLowerCase() === handle.toLowerCase())) out.push({ platform, handle });
  }
  return out;
}

/* ---------- service ---------- */

export function createPosts({ dbPath, store, mentions, auth, history = null, cacheDb = null, fetchImpl = fetch, now = Date.now, log = console }) {
  let db = null;
  let timers = [];
  let syncing = null;
  const status = { lastSync: 0, errors: {} };
  // GA4 reports: kept on disk and shown stale while a fresh one loads.
  const cache = createCache({ db: cacheDb, name: 'posts', staleFor: cacheDb ? 24 * 3_600_000 : 0 });

  function open() {
    if (db) return db;
    mkdirSync(dirname(dbPath), { recursive: true });
    db = new DatabaseSync(dbPath, { timeout: 5000 });
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec(SCHEMA);
    return db;
  }

  async function accounts() {
    return (await store.get()).posts?.accounts || [];
  }

  async function request(url, init = {}, as = 'json') {
    const res = await fetchImpl(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...(init.headers || {}) }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) {
      const err = new Error(res.status === 404 ? 'No such user' : `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return as === 'text' ? res.text() : res.json();
  }

  // Reddit's app share links (/r/<sub>/s/<code>) and redd.it say nothing about the post;
  // they redirect to its real permalink. Best effort: the link as given otherwise.
  async function canonical(url) {
    if (!/(^|\.)reddit\.com\/r\/[^/]+\/s\/\w+|^redd\.it\/\w+/i.test(url.replace(/^https?:\/\//, ''))) return url;
    try {
      const res = await fetchImpl(url, { redirect: 'manual', headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(10_000) });
      const to = res.headers.get('location');
      return to && /\/comments\//.test(to) ? new URL(to, url).href.replace(/\?.*$/, '') : url;
    } catch {
      return url;
    }
  }

  // The words of one post on X. Best effort: null when X doesn't give them.
  async function xWords(url) {
    const post = xPost(url);
    if (!post) return null;
    try {
      const res = await fetchImpl(`https://publish.x.com/oembed?${new URLSearchParams({ omit_script: '1', url: post.url })}`, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(8_000) });
      return res.ok ? parseXEmbed(await res.json()) : null;
    } catch {
      return null;
    }
  }

  // Posts on X still without their words: a few at a time, the ones tried longest ago first.
  async function fillX() {
    const rows = open().prepare("SELECT id, title, permalink FROM posts WHERE platform = 'x' AND hidden = 0 AND COALESCE(text, '') = '' AND created_at >= ? ORDER BY updated_at").all(now() - 60 * DAY)
      .filter((r) => xPost(r.permalink)).slice(0, 5);
    for (const r of rows) {
      const got = await xWords(r.permalink);
      // A title you gave it stays.
      const title = got?.title && r.title === titleFrom(r.permalink) ? got.title : r.title;
      open().prepare("UPDATE posts SET title = ?, text = ?, handle = COALESCE(NULLIF(?, ''), handle), created_at = COALESCE(?, created_at), updated_at = ? WHERE id = ?")
        .run(title, got?.text || '', got?.handle || '', xPostedAt(xPost(r.permalink).number, now()) || null, now(), r.id);
    }
  }

  /* --- what people said under your posts --- */

  const reading = new Map();
  // Asks the place about one post. Best effort, and one at a time per post.
  function look(r) {
    if (!reading.has(r.id)) reading.set(r.id, lookNow(r).catch((err) => log.error('[posts]', err.message)).finally(() => reading.delete(r.id)));
    return reading.get(r.id);
  }
  async function lookNow(r) {
    const read = talkReader(r);
    let got = null;
    try {
      got = read && await read((url, init) => request(url, init), { redditToken: async () => mentions.redditToken() });
    } catch { /* it's asked again later */ }
    if (!db) return; // stopped meanwhile
    db.prepare('INSERT OR REPLACE INTO post_checks (post_id, at) VALUES (?, ?)').run(r.id, now());
    if (got) {
      const named = r.title && r.title !== titleFrom(r.permalink);
      db.prepare("UPDATE posts SET title = ?, text = COALESCE(NULLIF(text, ''), ?), handle = COALESCE(NULLIF(handle, ''), ?), points = ?, comments = ?, created_at = ? WHERE id = ?")
        .run(named ? r.title : got.title || titleOf(got.text) || r.title, got.text.slice(0, 1000), got.by, got.points, got.comments, r.manual && got.at <= now() ? got.at : r.created_at, r.id);
      const keep = db.prepare('INSERT OR REPLACE INTO post_comments (post_id, id, by, text, at) VALUES (?, ?, ?, ?, ?)');
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM post_comments WHERE post_id = ?').run(r.id);
        for (const c of got.said) keep.run(r.id, c.id, c.by, c.text, c.at);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }
    await count(r.id);
  }

  // Keeps today's numbers of a post when they're other ones than last time.
  async function count(id) {
    const r = open().prepare('SELECT * FROM posts WHERE id = ?').get(id);
    if (!r) return;
    const { came } = await whose(r);
    if (!db) return;
    const last = db.prepare('SELECT * FROM post_counts WHERE post_id = ? ORDER BY at DESC LIMIT 1').get(id);
    if (last && ['points', 'comments'].every((k) => last[k] === r[k]) && last.came === came) return;
    db.prepare('INSERT OR REPLACE INTO post_counts (post_id, at, points, comments, came) VALUES (?, ?, ?, ?, ?)').run(id, now(), r.points, r.comments, came);
  }

  // The posts whose turn it is, a few at a time, one after the other.
  async function lookAround() {
    const rows = open().prepare(`SELECT p.*, COALESCE(c.at, 0) AS looked FROM posts p LEFT JOIN post_checks c ON c.post_id = p.id
      WHERE p.hidden = 0 AND p.created_at >= ? ORDER BY looked`).all(now() - LOOK.at(-1)[0]);
    for (const r of rows.filter((x) => now() - x.looked >= lookEvery(now() - x.created_at)).slice(0, LOOKS)) await look(r);
  }

  // Whose post it is, and who came from there in its first days.
  async function whose(r) {
    const products = (await store.get()).products || [];
    const sites = await store.sites();
    const product = products.find((p) => p.id === matchProduct({ title: r.title, text: r.text, link: r.link, product: r.product }, products, sites));
    const siteId = product ? product.siteId : r.product?.startsWith('site:') ? r.product.slice(5) : '';
    const site = sites.find((x) => x.id === siteId);
    const family = familyOf(r);
    let came = null;
    if (site && !site.demo && family) {
      try { came = storedVisits(site.id, family, Array.from({ length: WINDOW_DAYS }, (_, i) => isoDay(r.created_at + i * DAY))); } catch (err) { log.error('[posts]', err.message); }
    }
    return { product, site, came };
  }

  const placeOf = (r) => ({ place: r.platform === 'other' ? hostOf(r.permalink) : PLATFORMS[r.platform]?.label || r.platform, logo: BRAND_MARKS[r.platform === 'ph' ? 'producthunt' : r.platform] ? (r.platform === 'ph' ? 'producthunt' : r.platform) : '' });
  const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
  async function saidUnder(r) {
    const mine = [r.handle, ...(await accounts()).filter((a) => a.platform === r.platform).map((a) => a.handle)];
    return open().prepare('SELECT id, by, text, at FROM post_comments WHERE post_id = ? ORDER BY at DESC').all(r.id).map((c) => ({ ...c, you: mine.some((m) => same(m, c.by)) }));
  }

  // Your posts something happened to since then: who said what under them, and what they gained. The newest first.
  async function news(since) {
    const rows = open().prepare(`SELECT * FROM posts WHERE hidden = 0 AND created_at >= ? AND (
        id IN (SELECT post_id FROM post_comments WHERE at >= ?) OR id IN (SELECT post_id FROM post_counts WHERE at >= ?))`).all(now() - 60 * DAY, since, since);
    const out = [];
    for (const r of rows) {
      const said = (await saidUnder(r)).filter((c) => !c.you && c.at >= since);
      const counts = open().prepare('SELECT * FROM post_counts WHERE post_id = ? ORDER BY at').all(r.id);
      const last = counts.at(-1);
      const before = counts.findLast((c) => c.at < since) || counts[0];
      const more = (key, none) => (last && last[key] !== null && (before[key] ?? none) !== null ? Math.max(0, last[key] - (before[key] ?? none)) : 0);
      // Likes it had when it was added aren't new. Visits weren't known yet, so they are.
      const got = { likes: more('points', null), came: more('came', 0), comments: said.length || more('comments', null) };
      if (!got.likes && !got.came && !got.comments) continue;
      const { product, site } = await whose(r);
      out.push({ id: r.id, platform: r.platform, url: r.permalink || '', ...placeOf(r), title: r.title || '', text: r.text || '', product: product?.id || '', site: site?.id || '', said, ...got, at: Math.max(said[0]?.at || 0, got.likes || got.came || !said.length ? last?.at || 0 : 0) });
    }
    return out.sort((a, b) => b.at - a.at);
  }

  const fetchers = {
    async reddit(handle) {
      const token = await mentions.redditToken().catch(() => '');
      if (!token) {
        const xml = await request(`https://www.reddit.com/user/${encodeURIComponent(handle)}/submitted.rss?limit=100`, {}, 'text').catch((err) => {
          if (err.status === 429 || err.status === 403) throw new Error('Reddit’s public feed is busy; it retries in 6 hours. A Reddit app (Settings → Mentions) syncs reliably and adds upvotes.');
          throw err;
        });
        return parseRedditRss(xml, handle);
      }
      const json = await request(`https://oauth.reddit.com/user/${encodeURIComponent(handle)}/submitted?limit=100&sort=new&raw_json=1`, { headers: { Authorization: `Bearer ${token}` } });
      return parseRedditSubmitted(json, handle);
    },
    async hn(handle) {
      return parseHnStories(await request(`https://hn.algolia.com/api/v1/search_by_date?tags=story,author_${encodeURIComponent(handle)}&hitsPerPage=200`), handle);
    },
    async devto(handle) {
      return parseDevto(await request(`https://dev.to/api/articles?username=${encodeURIComponent(handle)}&per_page=100`), handle);
    },
    async medium(handle) {
      return parseMediumRss(await request(`https://medium.com/feed/@${encodeURIComponent(handle)}`, {}, 'text'), handle);
    },
    async ph(handle) {
      const { ph } = await mentions.credentials();
      if (!ph.token) throw new Error('Add a Product Hunt token in Settings → Mentions first.');
      const query = 'query($u: String!) { user(username: $u) { madePosts(first: 50) { edges { node { id name tagline url website votesCount commentsCount createdAt featuredAt } } } } }';
      const json = await request('https://api.producthunt.com/v2/api/graphql', {
        method: 'POST',
        headers: { Authorization: `Bearer ${ph.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables: { u: handle } }),
      });
      if (json.errors?.length) throw new Error(json.errors[0].message);
      return parsePhMadePosts(json, handle);
    },
    async bluesky(handle) {
      return parseBlueskyFeed(await request(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(handle)}&limit=100&filter=posts_no_replies`), handle);
    },
    async mastodon(handle) {
      const [user, host] = handle.split('@');
      const account = await request(`https://${host}/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`);
      return parseMastodonStatuses(await request(`https://${host}/api/v1/accounts/${encodeURIComponent(account.id)}/statuses?limit=40&exclude_replies=true&exclude_reblogs=true`), handle);
    },
    async lobsters(handle) {
      return parseLobsters(await request(`https://lobste.rs/~${encodeURIComponent(handle)}/stories.json`), handle);
    },
  };

  function drop(id) {
    for (const [table, key] of [['posts', 'id'], ['post_comments', 'post_id'], ['post_counts', 'post_id'], ['post_checks', 'post_id']]) open().prepare(`DELETE FROM ${table} WHERE ${key} = ?`).run(id);
  }

  function save(items) {
    const t = now();
    const upsert = open().prepare(`INSERT INTO posts (id, platform, handle, title, text, permalink, link, community, points, comments, created_at, manual, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      ON CONFLICT(id) DO UPDATE SET title = excluded.title, text = excluded.text, points = COALESCE(excluded.points, posts.points), comments = COALESCE(excluded.comments, posts.comments), updated_at = excluded.updated_at`);
    // A post you added by hand that now arrives from sync: keep the synced row,
    // carry over the product you gave it, drop the hand-made copy.
    const manual = new Map(open().prepare('SELECT id, permalink, product FROM posts WHERE manual = 1').all().map((r) => [postKey(r.permalink), r]));
    let added = 0;
    for (const p of items) {
      if (!Number.isFinite(p.createdAt)) continue;
      const exists = open().prepare('SELECT 1 FROM posts WHERE id = ?').get(p.id);
      const copy = manual.get(postKey(p.permalink));
      if (!exists && !copy) added += 1;
      upsert.run(p.id, p.platform, p.handle, p.title, p.text, p.permalink, p.link, p.community, p.points, p.comments, p.createdAt, t);
      if (copy) {
        drop(copy.id);
        if (copy.product) open().prepare('UPDATE posts SET product = COALESCE(product, ?) WHERE id = ?').run(copy.product, p.id);
        manual.delete(postKey(p.permalink));
      }
    }
    return added;
  }

  async function sync() {
    if (syncing) return syncing;
    syncing = (async () => {
      const result = { added: {}, errors: {} };
      for (const { platform, handle } of (await accounts()).filter((a) => PLATFORMS[a.platform]?.fetch)) {
        const key = `${platform}:${handle}`;
        try {
          result.added[key] = save(await fetchers[platform](handle));
          delete status.errors[key];
        } catch (err) {
          result.errors[key] = status.errors[key] = err.message;
        }
      }
      await fillX().catch((err) => log.error('[posts]', err.message));
      status.lastSync = now();
      cache.clear();
      return result;
    })();
    try {
      return await syncing;
    } finally {
      syncing = null;
    }
  }

  // The saved usernames alone, for a form: no posts, no traffic.
  async function accountState() {
    const list = await accounts();
    return {
      accounts: list,
      platforms: Object.entries(PLATFORMS).filter(([, p]) => p.handle).map(([key, p]) => ({ key, label: p.label, fetch: p.fetch })),
      errors: Object.fromEntries(list.map((a) => [a.platform, status.errors[`${a.platform}:${a.handle}`]]).filter(([, e]) => e)),
    };
  }

  async function saveAccounts(input) {
    const list = normalizeAccounts(input);
    await store.update((s) => {
      s.posts = { ...(s.posts || {}), accounts: list };
    });
    sync().catch(() => {});
    return { accounts: list };
  }

  // Your own pages: a link to one is something you did there, not a post elsewhere.
  async function isMine(url) {
    const host = hostOf(url);
    const own = [...(await store.sites()).map((s) => s.host), ...((await store.get()).products || []).flatMap((p) => (p.domains || []).map((d) => d.name))]
      .map((h) => String(h || '').toLowerCase().replace(/^www\./, '')).filter(Boolean);
    return own.some((h) => host === h || host.endsWith(`.${h}`));
  }

  async function addManual(input = {}) {
    const url = String(input.url || '').trim();
    const platform = platformOf(url);
    if (!platform) throw new ValidationError('Paste the post’s full URL.');
    const date = String(input.date || '').trim() || isoDay(now());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValidationError('Pick the date it was posted.');
    const num = (v) => (v === '' || v === undefined || v === null ? null : Math.max(0, Math.round(Number(v)) || 0));
    // Added from one site's calendar: file it under that site's product so it shows there.
    const site = String(input.site || '');
    const product = String(input.product || '') || (site && ((await store.get()).products || []).find((p) => p.siteId === site)?.id) || (site && `site:${site}`) || '';
    const permalink = await canonical(url);
    const named = String(input.title || '').trim().slice(0, 200);
    const key = postKey(permalink);
    // Already synced: bring it back if hidden and file it, rather than add a copy.
    const synced = open().prepare('SELECT id, permalink FROM posts WHERE manual = 0 AND platform = ?').all(platform).find((r) => postKey(r.permalink) === key);
    if (synced) {
      open().prepare('UPDATE posts SET hidden = 0, product = COALESCE(?, product) WHERE id = ?').run(product || null, synced.id);
      cache.clear();
      return { id: synced.id, platform, existing: true };
    }
    const id = `manual:${key}`;
    // A post on X says when it was posted, and its words when you gave none.
    const onX = platform === 'x' ? xPost(permalink) : null;
    const words = onX && !named ? await xWords(permalink) : null;
    const title = named || words?.title || titleFrom(permalink);
    const at = (onX && xPostedAt(onX.number, now())) || Date.parse(`${date}T12:00:00Z`);
    open().prepare(`INSERT OR REPLACE INTO posts (id, platform, handle, title, text, permalink, link, community, points, comments, created_at, product, manual, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 1, ?)`)
      .run(id, platform, words?.handle || '', title, words?.text || '', permalink, String(input.link || '').trim(), num(input.points), num(input.comments), at, product || null, now());
    // Its words, likes and comments, when the place gives them soon enough. Otherwise a little later.
    await soon(look(open().prepare('SELECT * FROM posts WHERE id = ?').get(id)));
    cache.clear();
    return { id, platform };
  }

  function setProduct(id, product) {
    open().prepare('UPDATE posts SET product = ? WHERE id = ?').run(product || null, id);
    cache.clear();
    return { ok: true };
  }

  function hide(id) {
    const row = open().prepare('SELECT manual FROM posts WHERE id = ?').get(id);
    if (row?.manual) drop(id);
    else open().prepare('UPDATE posts SET hidden = 1 WHERE id = ?').run(id);
    cache.clear();
    return { ok: true };
  }

  // GA4 sessions per day per source family (+ per utm_campaign) for one site.
  async function siteDaily(site, start, end) {
    // The report's rows are what's cached (plain, so they keep on disk); the maps are built from them.
    const rows = await cache.wrap(`ga:${site.id}:${start}:${end}`, 15 * 60_000, false, async () => {
      const report = await runReport({
        token: await auth.token(),
        propertyId: site.propertyId,
        body: {
          dateRanges: [{ startDate: start, endDate: end }],
          dimensions: [{ name: 'date' }, { name: 'sessionSource' }, { name: 'sessionCampaignName' }],
          metrics: [{ name: 'sessions' }],
          dimensionFilter: hostFilter(site.host, { includeSubdomains: site.includeSubdomains }),
          limit: 10000,
        },
      });
      return report.rows.map((r) => ({ date: r.date, sessionSource: r.sessionSource, sessionCampaignName: r.sessionCampaignName, sessions: r.sessions }));
    });
    const byFamily = new Map();
    const campaigns = new Map();
    const sources = new Map();
    for (const r of rows) {
      const day = `${r.date.slice(0, 4)}-${r.date.slice(4, 6)}-${r.date.slice(6, 8)}`;
      const key = `${day}|${sourceFamily(r.sessionSource)}`;
      const n = Number(r.sessions) || 0;
      byFamily.set(key, (byFamily.get(key) || 0) + n);
      const c = String(r.sessionCampaignName || '').toLowerCase();
      // GA4 fills the campaign with labels like (organic) or (ai-assistant) when there's no utm tag.
      if (c && !/^\(.*\)$/.test(c)) {
        campaigns.set(c, (campaigns.get(c) || 0) + n);
        sources.set(c, new Set([...(sources.get(c) || []), sourceFamily(r.sessionSource)]));
      }
    }
    return { byFamily, campaigns, sources };
  }

  async function overview({ rangeKey = '90d', product = '', platform = '' } = {}) {
    const range = historyRange(rangeKey, now());
    const from = Date.parse(`${range.start}T00:00:00Z`);
    const to = Date.parse(`${range.end}T00:00:00Z`) + DAY;
    const saved = await store.get();
    const products = saved.products || [];
    const sites = await store.sites();
    const rows = open().prepare('SELECT * FROM posts WHERE hidden = 0 AND created_at >= ? AND created_at < ? ORDER BY created_at DESC').all(from, to);
    let items = rows.map((r) => {
      const post = { id: r.id, platform: r.platform, handle: r.handle, title: r.title, text: r.text, permalink: r.permalink, link: r.link, community: r.community, points: r.points, comments: r.comments, createdAt: r.created_at, manual: Boolean(r.manual), assigned: Boolean(r.product), product: r.product || '' };
      return { ...post, product: matchProduct(post, products, sites) };
    });

    // Traffic, per product site; a GA4 failure blanks sessions, never the list.
    // Tagged links show up as campaigns whether or not a post was logged for them.
    const errors = { ...status.errors };
    const withTraffic = [];
    const campaigns = [];
    for (const p of products) {
      const site = sites.find((s) => s.id === p.siteId && !s.demo && s.propertyId);
      if (!site) continue;
      const mine = items.filter((i) => i.product === p.id);
      try {
        const end = isoDay(Math.min(Date.parse(`${range.end}T00:00:00Z`), now()));
        const daily = await siteDaily(site, range.start, end);
        withTraffic.push(...attribute(mine, daily));
        for (const [name, sessions] of daily.campaigns) {
          const post = mine.find((i) => utmCampaign(i.link, i.permalink).toLowerCase() === name);
          campaigns.push({ campaign: name, product: p.id, sessions, sources: [...(daily.sources?.get(name) || [])], post: post ? { id: post.id, title: post.title, permalink: post.permalink } : null });
        }
      } catch (err) {
        if (mine.length) errors[`ga4:${p.id}`] = err.message;
      }
    }
    const traffic = new Map(withTraffic.map((p) => [p.id, p]));
    items = items.map((i) => traffic.get(i.id) || { ...i, sessions: null, attribution: '' });
    const filtered = items.filter((i) => (!product || i.product === product) && (!platform || i.platform === platform));

    const sum = (list, key) => list.reduce((a, b) => a + (b[key] || 0), 0);
    const byPlatform = Object.keys(PLATFORMS).map((key) => {
      const list = filtered.filter((i) => i.platform === key);
      return { key, label: PLATFORMS[key].label, posts: list.length, points: sum(list, 'points'), comments: sum(list, 'comments'), sessions: sum(list, 'sessions') };
    }).filter((p) => p.posts);
    const { ph } = await mentions.credentials();
    const redditApp = Boolean(await mentions.redditToken().catch(() => ''));
    return {
      range,
      accounts: await accounts(),
      platforms: Object.entries(PLATFORMS).map(([key, p]) => ({
        key, label: p.label, fetch: p.fetch, handle: p.handle || '',
        ready: key === 'ph' ? Boolean(ph.token) : p.fetch,
        ...(key === 'reddit' ? { scores: redditApp } : {}),
        utmSource: UTM_SOURCES[key] || '',
      })),
      products: products.map((p) => {
        const site = sites.find((s) => s.id === p.siteId && !s.demo);
        return { id: p.id, label: p.label, url: site?.host ? `https://${site.host}/` : '' };
      }),
      campaigns: campaigns.filter((c) => !product || c.product === product).sort((a, b) => b.sessions - a.sessions).slice(0, 100),
      totals: { posts: filtered.length, points: sum(filtered, 'points'), comments: sum(filtered, 'comments'), sessions: sum(filtered, 'sessions') },
      byPlatform,
      items: filtered.slice(0, 500),
      lastSync: status.lastSync,
      syncing: Boolean(syncing),
      errors,
    };
  }

  // One post and what it did on your site: the platform's daily referrer sessions
  // around it against the two weeks before, and the pages, sources and
  // engagement of the visits in its window (its utm_campaign when tagged).
  async function detail(id) {
    const r = open().prepare('SELECT * FROM posts WHERE id = ?').get(id);
    if (!r) throw new ValidationError('That post isn’t in Kauzl any more.');
    const saved = await store.get();
    const products = saved.products || [];
    const sites = await store.sites();
    const toPost = (x) => ({ id: x.id, platform: x.platform, handle: x.handle, title: x.title, text: x.text, permalink: x.permalink, link: x.link, community: x.community, points: x.points, comments: x.comments, createdAt: x.created_at, manual: Boolean(x.manual), hidden: Boolean(x.hidden), assigned: Boolean(x.product), product: x.product || '' });
    const post = toPost(r);
    post.product = matchProduct(post, products, sites);
    const product = products.find((p) => p.id === post.product);
    const site = product && sites.find((s) => s.id === product.siteId && !s.demo && s.propertyId);
    const family = familyOf(post);
    const campaign = utmCampaign(post.link, post.permalink);
    const out = {
      post,
      platform: { key: post.platform, label: PLATFORMS[post.platform]?.label || post.platform, family },
      product: product ? { id: product.id, label: product.label } : null,
      site: site ? { id: site.id, label: site.label } : null,
      products: products.map((p) => ({ id: p.id, label: p.label })),
      campaign,
      windowDays: WINDOW_DAYS,
      sessions: null, attribution: '', usual: null, series: [], landing: [], sources: [], window: null, error: '',
    };
    if (!site) return out;

    const day = isoDay(post.createdAt);
    const today = isoDay(now());
    const start = isoDay(post.createdAt - 14 * DAY);
    const end = [isoDay(post.createdAt + 7 * DAY), today].sort()[0];
    const windowEnd = [isoDay(post.createdAt + (WINDOW_DAYS - 1) * DAY), today].sort()[0];
    let daily;
    try {
      daily = await siteDaily(site, start, end);
    } catch (err) {
      out.error = err.message;
      out.authError = err.kind === 'auth';
      // Google unreachable: the calendar's stored sessions by source per day
      // still give the trend; campaigns, pages and engagement need Google.
      try {
        const rows = history ? await history.breakdown(site, 'source', start, end) : [];
        if (!rows.length) return out;
        const byFamily = new Map();
        for (const r of rows) byFamily.set(`${r.date}|${sourceFamily(r.key)}`, (byFamily.get(`${r.date}|${sourceFamily(r.key)}`) || 0) + (Number(r.value) || 0));
        daily = { byFamily, campaigns: null };
        out.stored = true;
      } catch {
        return out;
      }
    }
    // Split with this platform's other posts for the product, as the list does.
    const near = open().prepare('SELECT * FROM posts WHERE hidden = 0 AND platform = ? AND created_at >= ? AND created_at < ?')
      .all(post.platform, post.createdAt - WINDOW_DAYS * DAY, post.createdAt + WINDOW_DAYS * DAY).map(toPost)
      .map((p) => ({ ...p, product: matchProduct(p, products, sites) })).filter((p) => p.product === post.product && p.id !== post.id);
    const mine = attribute([post, ...near], daily)[0];
    out.sessions = mine.sessions;
    out.attribution = mine.attribution;
    for (let t = Date.parse(`${start}T00:00:00Z`); isoDay(t) <= end; t += DAY) {
      const d = isoDay(t);
      out.series.push({ date: d, sessions: family ? daily.byFamily.get(`${d}|${family}`) || 0 : 0 });
    }
    const before = out.series.filter((p) => p.date < day).map((p) => p.sessions).sort((a, b) => a - b);
    out.usual = before.length ? before[Math.floor(before.length / 2)] : null;
    if (out.stored) return out;
    try {
      const report = await cache.wrap(`land:${site.id}:${day}:${windowEnd}`, 15 * 60_000, false, async () => (await runReport({
        token: await auth.token(),
        propertyId: site.propertyId,
        body: {
          dateRanges: [{ startDate: day, endDate: windowEnd }],
          dimensions: [{ name: 'sessionSource' }, { name: 'sessionCampaignName' }, { name: 'landingPage' }],
          metrics: [{ name: 'sessions' }, { name: 'engagedSessions' }, { name: 'newUsers' }, { name: 'keyEvents' }],
          dimensionFilter: hostFilter(site.host, { includeSubdomains: site.includeSubdomains }),
          limit: 10000,
        },
      })).rows);
      const rows = report.filter((x) => (campaign ? String(x.sessionCampaignName || '').toLowerCase() === campaign.toLowerCase() : family && sourceFamily(x.sessionSource) === family));
      const group = (key) => [...rows.reduce((m, x) => {
        const g = m.get(x[key]) || { label: x[key] || '(not set)', sessions: 0, engaged: 0, newUsers: 0, keyEvents: 0 };
        g.sessions += Number(x.sessions) || 0;
        g.engaged += Number(x.engagedSessions) || 0;
        g.newUsers += Number(x.newUsers) || 0;
        g.keyEvents += Number(x.keyEvents) || 0;
        return m.set(x[key], g);
      }, new Map()).values()].sort((a, b) => b.sessions - a.sessions);
      out.landing = group('landingPage').slice(0, 15);
      out.sources = group('sessionSource').slice(0, 8);
      const total = (k) => out.sources.reduce((a, g) => a + g[k], 0);
      out.window = { start: day, end: windowEnd, sessions: total('sessions'), engaged: total('engaged'), newUsers: total('newUsers'), keyEvents: total('keyEvents') };
    } catch (err) {
      out.error = err.message;
      out.authError = err.kind === 'auth';
    }
    return out;
  }

  // Visits from one place on some days, as the calendar has them stored. Asks nobody, so a day
  // that isn't stored yet isn't known: null when none is.
  function storedVisits(siteId, family, days) {
    const path = history?.status?.().path;
    if (!path || !existsSync(path)) return null;
    const db = new DatabaseSync(path, { readOnly: true, timeout: 3000 });
    try {
      const span = [siteId, days[0], days.at(-1)];
      if (!db.prepare("SELECT 1 FROM breakdown_days WHERE site = ? AND dim = 'source' AND date BETWEEN ? AND ? LIMIT 1").get(...span)) return null;
      return Math.round(db.prepare("SELECT key, value FROM breakdown WHERE site = ? AND dim = 'source' AND date BETWEEN ? AND ?").all(...span)
        .reduce((sum, r) => sum + (sourceFamily(r.key) === family ? Number(r.value) || 0 : 0), 0));
    } finally {
      db.close();
    }
  }

  const soon = (work) => Promise.race([work, new Promise((done) => { setTimeout(done, 4_000).unref?.(); })]);

  // One post to read, on the phone: its words, its numbers, what people said, and who came from there in its first days.
  async function glance(id) {
    const get = () => open().prepare('SELECT * FROM posts WHERE id = ?').get(id);
    let r = get();
    if (!r) throw new ValidationError('That post isn’t in Kauzl any more.');
    const reads = Boolean(talkReader(r));
    if (reads && now() - (open().prepare('SELECT at FROM post_checks WHERE post_id = ?').get(id)?.at || 0) > FRESH) {
      await soon(look(r));
      r = get() || r;
    }
    const { product, site, came } = await whose(r);
    return {
      id: r.id, platform: r.platform, ...placeOf(r), handle: r.handle || '', title: r.title || '', text: r.text || '', date: isoDay(r.created_at),
      points: r.points, comments: r.comments, url: r.permalink || '', product: product?.label || site?.label || '', came, reads, said: await saidUnder(r),
    };
  }

  // Your posts as chart markers, under the product they belong to.
  async function annotations({ from, to, scopes }) {
    const saved = await store.get();
    const products = saved.products || [];
    const sites = await store.sites();
    const start = from ? Date.parse(`${from}T00:00:00Z`) : 0;
    const end = to ? Date.parse(`${to}T00:00:00Z`) + DAY : now() + DAY;
    return open().prepare('SELECT * FROM posts WHERE hidden = 0 AND created_at >= ? AND created_at < ?').all(start, end).flatMap((r) => {
      const post = { title: r.title, text: r.text, link: r.link, product: r.product };
      const p = products.find((x) => x.id === matchProduct(post, products, sites));
      const productScopes = p ? [p.siteId && `site:${p.siteId}`, ...p.repos.map((x) => `repo:${x}`), ...p.extensionIds.map((x) => `ext:${x}`)].filter(Boolean) : r.product?.startsWith('site:') ? [r.product] : [];
      const scope = scopes?.length ? productScopes.find((s) => scopes.includes(s)) : productScopes[0];
      if (scopes?.length && !scope) return [];
      return [{
        id: `post:${r.id}`,
        date: isoDay(r.created_at),
        at: r.created_at,
        label: `Your ${r.platform === 'other' ? hostOf(r.permalink) : PLATFORMS[r.platform]?.label || r.platform} post: ${r.title}`,
        kind: 'post',
        source: 'posts',
        url: r.permalink,
        ...(scope ? { scope } : {}),
      }];
    });
  }

  // Your synced posts on one platform since a time, newest first (Reddit cycles match drafts against these).
  function recent({ platform = '', since = 0 } = {}) {
    return open().prepare('SELECT * FROM posts WHERE hidden = 0 AND platform = ? AND created_at >= ? ORDER BY created_at DESC').all(platform, since)
      .map((r) => ({ id: r.id, title: r.title || '', text: r.text || '', permalink: r.permalink || '', link: r.link || '', community: r.community || '', points: r.points, comments: r.comments, createdAt: r.created_at }));
  }

  return {
    sync,
    overview,
    recent,
    detail,
    glance,
    news,
    lookAround,
    annotations,
    saveAccounts,
    accountState,
    addManual,
    isMine,
    setProduct,
    hide,
    start() {
      if (timers.length) return;
      const safe = () => sync().catch((err) => log.error('[posts]', err.message));
      timers.push(setTimeout(safe, 60_000));
      timers.push(setInterval(safe, 6 * 60 * 60_000));
      const around = () => lookAround().catch((err) => log.error('[posts]', err.message));
      timers.push(setTimeout(around, 90_000));
      timers.push(setInterval(around, 15 * 60_000));
      for (const timer of timers) timer.unref?.();
    },
    stop() {
      timers.forEach((timer) => clearInterval(timer));
      timers = [];
      db?.close();
      db = null;
    },
  };
}

// One box on the Timeline: a link to anywhere else becomes a post (so its visits
// are attributed). Words, your own pages and code are notes, with their link.
export async function addToTimeline({ posts, annotations }, input = {}) {
  const url = String(input.url || '').trim();
  const text = String(input.text || '').trim();
  const site = String(input.site || '').trim();
  const date = String(input.date || '').trim();
  const platform = url ? platformOf(url) : '';
  if (platform && (platform !== 'other' || !(/^(github|gitlab)\.com$/.test(hostOf(url)) || (await posts.isMine(url))))) {
    const post = await posts.addManual({ url, title: text, date, site });
    return { kind: 'post', platform: post.platform, id: post.id };
  }
  const label = text || (url ? url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : '');
  const note = await annotations.addNote({ date, label, url, body: input.body, scope: site ? `site:${site}` : '' });
  return { kind: 'note', id: note.id };
}

export function postRoutes({ posts, annotations = null }) {
  return [
    ...(annotations ? [['POST', /^\/api\/timeline$/, async ({ body }) => addToTimeline({ posts, annotations }, body)]] : []),
    ['GET', /^\/api\/posts$/, async ({ query }) => posts.overview({ rangeKey: query.get('range') || '90d', product: query.get('product') || '', platform: query.get('platform') || '' })],
    ['GET', /^\/api\/posts\/item$/, async ({ query }) => posts.detail(query.get('id') || '')],
    ['GET', /^\/api\/phone\/post$/, async ({ query }) => posts.glance(query.get('id') || '')],
    ['POST', /^\/api\/posts\/sync$/, async () => posts.sync()],
    ['POST', /^\/api\/posts\/accounts$/, async ({ body }) => posts.saveAccounts(body.accounts || [])],
    ['POST', /^\/api\/posts\/manual$/, async ({ body }) => posts.addManual(body)],
    ['POST', /^\/api\/posts\/product$/, async ({ body }) => posts.setProduct(String(body.id || ''), String(body.product || ''))],
    ['POST', /^\/api\/posts\/hide$/, async ({ body }) => posts.hide(String(body.id || ''))],
  ];
}
