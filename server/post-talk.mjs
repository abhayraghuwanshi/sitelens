// What people said under one post of yours, and how many liked it, from the pages each place shows
// to anybody. X, Instagram, LinkedIn and TikTok give neither to other apps, so those answer null.

const MOST = 40; // the newest comments kept
const LONG = 600;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', mdash: '—', ndash: '–', hellip: '…' };
export const plain = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, n, hex, name) => (name ? NAMED[name.toLowerCase()] ?? all : String.fromCodePoint(n ? Number(n) : parseInt(hex, 16))));
const words = (html) => plain(String(html || '').replace(/\s*\n\s*/g, ' ').replace(/<br\s*\/?>|<\/(p|li|div|blockquote|pre|h\d)>|<p>/gi, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').replace(/ *\n\s*/g, '\n').trim();
const cut = (text) => (text.length > LONG ? `${text.slice(0, LONG).replace(/\s+\S*$/, '')}…` : text);
const whole = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

// One comment, or nothing when it was taken away.
const one = (id, by, text, at) => {
  const time = typeof at === 'number' ? at : Date.parse(at);
  return id && by && text && Number.isFinite(time) ? [{ id: String(id), by, text: cut(text), at: time }] : [];
};
const newest = (said) => said.sort((a, b) => b.at - a.at).slice(0, MOST);
// Comments under comments, as one list.
const deep = (list, read, under) => (list || []).flatMap((x) => [...read(x), ...deep(under(x), read, under)]);

/* --- each place's answer → { points, comments, by, title, text, at, said } --- */

export function hnTalk(json) {
  const said = deep(json.children, (c) => one(c.id, c.author, words(c.text), c.created_at), (c) => c.children);
  return { points: whole(json.points), comments: said.length, by: json.author || '', title: json.title || '', text: words(json.text), at: Date.parse(json.created_at), said: newest(said) };
}

export function devtoTalk(article, comments) {
  const said = deep(comments, (c) => one(c.id_code, c.user?.username, words(c.body_html), c.created_at), (c) => c.children);
  return { points: whole(article.public_reactions_count), comments: whole(article.comments_count), by: article.user?.username || '', title: article.title || '', text: '', at: Date.parse(article.published_at), said: newest(said) };
}

export function blueskyTalk({ thread }) {
  const { post } = thread;
  const said = deep(thread.replies, ({ post: p }) => (p ? one(p.uri, p.author?.handle, String(p.record?.text || '').trim(), p.record?.createdAt || p.indexedAt) : []), (r) => r.replies);
  return { points: whole(post.likeCount) + whole(post.repostCount), comments: whole(post.replyCount), by: post.author?.handle || '', title: '', text: String(post.record?.text || '').trim(), at: Date.parse(post.record?.createdAt), said: newest(said) };
}

export function mastodonTalk(status, context, host) {
  const full = (a) => (a?.acct ? (a.acct.includes('@') ? a.acct : `${a.acct}@${host}`) : '');
  const said = (context?.descendants || []).flatMap((s) => one(s.id, full(s.account), words(s.content), s.created_at));
  return { points: whole(status.favourites_count) + whole(status.reblogs_count), comments: whole(status.replies_count), by: full(status.account), title: '', text: words(status.content), at: Date.parse(status.created_at), said: newest(said) };
}

export function lobstersTalk(json) {
  const said = (json.comments || []).filter((c) => !c.is_deleted && !c.is_moderated).flatMap((c) => one(c.short_id, c.commenting_user, words(c.comment), c.created_at));
  return { points: whole(json.score), comments: whole(json.comment_count), by: json.submitter_user || '', title: json.title || '', text: '', at: Date.parse(json.created_at), said: newest(said) };
}

const BOTS = /^(AutoModerator|\[deleted\])$/i;
export function redditTalk([posts, comments]) {
  const p = posts?.data?.children?.[0]?.data || {};
  const under = (c) => c.data?.replies?.data?.children;
  const said = deep(comments?.data?.children, (c) => (c.kind === 't1' && !BOTS.test(c.data.author) ? one(c.data.id, c.data.author, String(c.data.body || '').trim(), c.data.created_utc * 1000) : []), under);
  return { points: whole(p.score), comments: whole(p.num_comments), by: p.author || '', title: p.title || '', text: String(p.selftext || '').trim(), at: p.created_utc * 1000, said: newest(said) };
}

/* --- which page to ask for --- */

const pathOf = (url) => { try { return new URL(url); } catch { return null; } };
const HOST = /^(?=.*[a-z])[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

const ASK = {
  hn(u) {
    const id = /^\d+$/.test(u.searchParams.get('id') || '') && u.searchParams.get('id');
    return id && (async (get) => hnTalk(await get(`https://hn.algolia.com/api/v1/items/${id}`)));
  },
  devto(u) {
    const [, by, slug] = /^\/([\w-]+)\/([\w-]+)\/?$/.exec(u.pathname) || [];
    return slug && (async (get) => {
      const article = await get(`https://dev.to/api/articles/${by}/${slug}`);
      return devtoTalk(article, await get(`https://dev.to/api/comments?a_id=${Number(article.id)}`));
    });
  },
  bluesky(u) {
    const [, by, key] = /^\/profile\/([\w.:-]+)\/post\/(\w+)\/?$/.exec(u.pathname) || [];
    return key && (async (get) => blueskyTalk(await get(`https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?${new URLSearchParams({ uri: `at://${by}/app.bsky.feed.post/${key}`, depth: '4', parentHeight: '0' })}`)));
  },
  mastodon(u) {
    const [, id] = /^\/@[\w.@-]+\/(\d+)\/?$/.exec(u.pathname) || [];
    return id && HOST.test(u.host) && (async (get) => {
      const at = `https://${u.host}/api/v1/statuses/${id}`;
      return mastodonTalk(await get(at, { redirect: 'error' }), await get(`${at}/context`, { redirect: 'error' }), u.host);
    });
  },
  lobsters(u) {
    const [, id] = /^\/s\/(\w+)/.exec(u.pathname) || [];
    return id && (async (get) => lobstersTalk(await get(`https://lobste.rs/s/${id}.json`)));
  },
  // Only with Reddit connected: it turns everybody else away.
  reddit(u) {
    const [, id] = /\/comments\/([a-z0-9]+)/i.exec(u.pathname) || [];
    return id && (async (get, { redditToken }) => {
      const token = await redditToken().catch(() => '');
      return token ? redditTalk(await get(`https://oauth.reddit.com/comments/${id}?limit=100&sort=new&raw_json=1`, { headers: { Authorization: `Bearer ${token}` } })) : null;
    });
  },
};

// The reader of one post, or null where nobody can read it: (get, { redditToken }) → what's above, or null.
export function talkReader({ platform, permalink }) {
  const u = pathOf(permalink);
  return (u && /^https?:$/.test(u.protocol) && Object.hasOwn(ASK, platform) && ASK[platform](u)) || null;
}
