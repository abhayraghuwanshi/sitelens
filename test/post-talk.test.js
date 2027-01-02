import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPosts } from '../server/posts.mjs';
import { createStore } from '../server/store.mjs';
import { blueskyTalk, devtoTalk, hnTalk, lobstersTalk, mastodonTalk, redditTalk, talkReader } from '../server/post-talk.mjs';
import { gitCard, postNews } from '../server/phone-home-activity.mjs';

const HOUR = 3_600_000;
const iso = (at) => new Date(at).toISOString();

test('each place’s answer: likes, comments under comments, the newest first', () => {
  const hn = hnTalk({ author: 'maker', title: 'Kit', points: 9, created_at: '2026-05-01T10:00:00Z', children: [
    { id: 1, author: 'ana', text: 'Nice &#x27;kit&#x27;<p>Does it sync?', created_at: '2026-05-01T11:00:00Z', children: [{ id: 2, author: 'maker', text: 'Yes', created_at: '2026-05-01T12:00:00Z', children: [] }] },
    { id: 3, author: null, text: null, created_at: '2026-05-01T13:00:00Z', children: [] },
  ] });
  assert.deepEqual([hn.points, hn.comments, hn.by, hn.said.map((c) => [c.by, c.text])], [9, 2, 'maker', [['maker', 'Yes'], ['ana', 'Nice \'kit\'\nDoes it sync?']]]);
  const dev = devtoTalk({ public_reactions_count: 4, comments_count: 1, title: 'Kit', user: { username: 'maker' }, published_at: '2026-05-01T10:00:00Z' }, [{ id_code: 'a', user: { username: 'ben' }, body_html: '<p>Good <b>one</b></p>', created_at: '2026-05-01T11:00:00Z', children: [] }]);
  assert.deepEqual([dev.points, dev.said[0].text], [4, 'Good one']);
  const sky = blueskyTalk({ thread: { post: { author: { handle: 'me.example' }, likeCount: 2, repostCount: 1, replyCount: 1, record: { text: 'Kit is out', createdAt: '2026-05-01T10:00:00Z' } }, replies: [{ post: { uri: 'at://x/1', author: { handle: 'ana.example' }, record: { text: 'Wow', createdAt: '2026-05-01T11:00:00Z' } } }, { blocked: true }] } });
  assert.deepEqual([sky.points, sky.text, sky.said.length], [3, 'Kit is out', 1]);
  const masto = mastodonTalk({ favourites_count: 1, reblogs_count: 1, replies_count: 1, account: { acct: 'me' }, content: '<p>Kit</p>', created_at: '2026-05-01T10:00:00Z' }, { descendants: [{ id: '5', account: { acct: 'ana@other.example' }, content: '<p>Hi</p>', created_at: '2026-05-01T11:00:00Z' }] }, 'social.example');
  assert.deepEqual([masto.by, masto.said[0].by], ['me@social.example', 'ana@other.example']);
  assert.equal(lobstersTalk({ score: 3, comment_count: 2, submitter_user: 'me', created_at: '2026-05-01T10:00:00Z', comments: [{ short_id: 'a', commenting_user: 'ana', comment: '<p>Ok</p>', created_at: '2026-05-01T11:00:00Z' }, { short_id: 'b', is_deleted: true }] }).said.length, 1);
  const red = redditTalk([{ data: { children: [{ data: { score: 7, num_comments: 2, author: 'me', title: 'Kit', created_utc: 1 } }] } }, { data: { children: [{ kind: 't1', data: { id: 'a', author: 'AutoModerator', body: 'Rules', created_utc: 2 } }, { kind: 't1', data: { id: 'b', author: 'ana', body: 'Cool', created_utc: 3, replies: '' } }, { kind: 'more', data: {} }] } }]);
  assert.deepEqual([red.points, red.said.map((c) => c.by)], [7, ['ana']]);
});

test('only addresses of a post are read, and only where a place shows them', () => {
  const reads = (platform, permalink) => Boolean(talkReader({ platform, permalink }));
  assert.ok(reads('hn', 'https://news.ycombinator.com/item?id=12'));
  assert.ok(reads('bluesky', 'https://bsky.app/profile/me.example/post/3abc'));
  assert.ok(reads('mastodon', 'https://mastodon.social/@me/123'));
  for (const [p, u] of [['x', 'https://x.com/me/status/1'], ['linkedin', 'https://www.linkedin.com/posts/me'], ['hn', 'https://news.ycombinator.com/user?id=me'], ['mastodon', 'https://127.0.0.1/@me/123'], ['mastodon', 'https://localhost/@me/123'], ['mastodon', 'https://mastodon.social:8080/@me/123'], ['devto', 'https://dev.to/me'], ['other', ''], ['constructor', 'https://a.example/b']]) assert.equal(reads(p, u), false, `${p} ${u}`);
});

test('a post is looked at by itself, and what’s new under it is told once it’s there', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'talk-'));
  try {
    const store = createStore(dir);
    await store.update((s) => { s.products = [{ id: 'kit', label: 'Kit', siteId: '', repos: [], extensionIds: [] }]; });
    let at = Date.now();
    const posted = at - 5 * 24 * HOUR;
    const page = { author: 'maker', title: 'Kit is out', points: 30, created_at: iso(posted), children: [{ id: 1, author: 'old', text: 'First', created_at: iso(posted + HOUR), children: [] }] };
    let asked = 0;
    const fetchImpl = async (url) => { assert.match(url, /^https:\/\/hn\.algolia\.com\/api\/v1\/items\/77$/); asked += 1; return new Response(JSON.stringify(page)); };
    const posts = createPosts({ dbPath: join(dir, 'posts.db'), store, mentions: {}, auth: {}, fetchImpl, now: () => at, log: { error() {} } });
    const { id } = await posts.addManual({ url: 'https://news.ycombinator.com/item?id=77', product: 'kit' });
    const g = await posts.glance(id);
    assert.deepEqual([g.title, g.handle, g.points, g.comments, g.said.length, asked], ['Kit is out', 'maker', 30, 1, 1, 1]);
    // What it had when it was added isn't news, and it isn't asked for again right away.
    assert.deepEqual(await posts.news(at - 24 * HOUR), []);
    await posts.lookAround();
    assert.equal(asked, 1);

    at += 3 * HOUR;
    page.points = 34;
    page.children.push({ id: 2, author: 'ana', text: 'Does it sync?', created_at: iso(at - HOUR), children: [{ id: 3, author: 'maker', text: 'It does', created_at: iso(at - 60_000), children: [] }] });
    await posts.lookAround();
    assert.equal(asked, 2);
    const [n, ...more] = await posts.news(at - 24 * HOUR);
    assert.equal(more.length, 0);
    assert.deepEqual([n.id, n.product, n.likes, n.comments, n.said.map((c) => c.by)], [id, 'kit', 4, 1, ['ana']]); // your own answer isn't news
    assert.deepEqual((await posts.glance(id)).said.map((c) => [c.by, c.you]), [['maker', true], ['ana', false], ['old', false]]);

    // Removed: nothing of it stays.
    posts.hide(id);
    assert.deepEqual(await posts.news(0), []);
    posts.stop();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the post’s card: its own words, and who wrote what under it', () => {
  const p = { id: 'a', platform: 'hn', place: 'Hacker News', logo: 'hn', title: 'Kit is out', text: '', at: new Date(2026, 4, 2, 12).getTime(), likes: 4, came: 0, comments: 5, said: ['ana', 'ben', 'cy', 'di', 'ed'].map((by, i) => ({ id: String(i), by, text: 'Hello' })), of: { key: 'product:kit', label: 'Kit' } };
  const c = postNews(p, { today: '2026-05-02' });
  assert.deepEqual([c.title, c.quote, c.when, c.product, c.open], ['5 new comments on your post', 'Kit is out', 'today', 'Kit', { post: 'a' }]);
  assert.deepEqual(c.under.map((r) => r.title), ['ana', 'ben', 'cy', 'Two more comments', 'And 4 points']);
  assert.equal(postNews({ ...p, comments: 1, said: p.said.slice(0, 1) }, { today: '2026-05-02' }).title, 'ana wrote under your post');
  assert.deepEqual([postNews({ ...p, comments: 0, said: [], came: 12 }, { today: '2026-05-02' })].map((x) => [x.title, x.under.map((r) => r.title)]), [['Your post got 4 points', ['And 12 visits']]]);
  assert.equal(postNews({ ...p, likes: 0, comments: 0, said: [], came: 12 }, { today: '2026-05-02' }).title, 'Your post got 12 visits');
});

test('GitHub’s card: who gave stars, who raised pull requests, and the downloads', () => {
  const ctx = { today: '2026-05-02' };
  const git = {
    stars: [{ repo: 'me/kit', name: 'Kit', n: 5 }], starred: ['ana', 'ben', 'cy', 'di'].map((login) => ({ repo: 'me/kit', name: 'Kit', login, at: '2026-05-01' })),
    pulls: [{ repo: 'me/kit', name: 'Kit', number: 4, title: 'Add dark mode', author: 'ana', state: 'merged', date: '2026-05-02' }],
    downloads: [{ repo: 'me/kit', name: 'Kit', n: 38, all: 1204 }], releases: [{ repo: 'me/kit', tag: 'v1.2', n: 300 }],
  };
  const { card, pulls } = gitCard(git, ctx);
  assert.deepEqual(card.under.map((r) => [r.title, r.sub]), [['ana, ben and cy', 'And 2 more gave you a star'], ['ana', 'Raised “Add dark mode”, today. Merged'], ['38 downloads', '1,204 in all']]);
  assert.deepEqual([card.title, [...pulls], card.under[1].open.item.number, card.under[2].open.thing.rows], ['5 people gave you a star', ['me/kit#4'], 4, [{ title: 'v1.2', sub: '300 downloads in all' }]]);
  assert.equal(gitCard({ stars: [{ repo: 'me/kit', name: 'Kit', n: 1 }], starred: git.starred.slice(0, 1) }, ctx).card.under[0].sub, 'Gave Kit a star, yesterday');
  assert.equal(gitCard({ ...git, stars: [] }, ctx).card.title, 'ana raised a pull request');
  assert.equal(gitCard({ downloads: git.downloads }, ctx).card.title, '38 downloads');
  assert.equal(gitCard({ downloads: [{ repo: 'me/kit', name: 'Kit', n: 0, all: 9 }] }, ctx), null);
});
