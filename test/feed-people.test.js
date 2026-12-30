import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withPeople } from '../server/feed-people.mjs';

const today = '2026-12-30';
const shop = { key: 'site:s1', label: 'Shop', site: 's1', host: 'shop.test' };
const result = (date, ...entries) => ({ id: `${date}:result`, date, kind: 'result', product: shop, entries });
const post = { id: 'manual:hn:1', platform: 'hn', url: 'https://news.ycombinator.com/item?id=1', via: ['hackernews'], place: 'Hacker News', logo: 'hn', title: 'Show HN: Shop', text: '', said: [{ id: '1', by: 'mira', text: 'Nice.' }, { id: '2', by: 'kenji', text: 'Does it sync?' }], comments: 2, likes: 0, came: 0, at: Date.parse(`${today}T12:00:00`), of: shop };

test('this week’s stars are one post with who gave them, and aren’t told again day by day', () => {
  const git = { stars: [{ repo: 'me/shop', name: 'Shop', n: 3 }], starred: [{ repo: 'me/shop', login: 'ana', at: today, name: 'Shop' }] };
  const items = [result('2026-12-29', { label: 'Stars', value: 2, source: 'github' }, { label: 'Sign-ups', value: 4, source: 'web' }), result('2026-12-10', { label: 'Stars', value: 1, source: 'github' })];
  const got = withPeople(items, { git, today });
  assert.deepEqual(got.news.map((x) => [x.id, x.product, x.name, x.title, x.text, x.art.n, x.art.pose, x.link, x.under[0].title]), [['stars', null, 'GitHub', '3 people gave you a star', 'For Shop.', 3, 'star', '#/github', 'ana']]);
  assert.deepEqual(got.items.map((x) => x.entries.map((e) => e.label)), [['Sign-ups'], ['Stars']]);
});

test('your post with new comments is on top once, with who wrote what under it', () => {
  const talk = { id: 't', date: '2026-12-27', kind: 'talk', product: shop, entries: [{ type: 'post', text: 'Your Hacker News post: Show HN: Shop', event: 'post:manual:hn:1' }] };
  const got = withPeople([talk], { posts: [post], today });
  assert.deepEqual(got.items, []);
  const [x] = got.news;
  assert.deepEqual([x.product.key, x.title, x.quote, x.source, x.url, x.under.map((r) => r.title)], ['site:s1', '2 new comments on your post', 'Show HN: Shop', 'social', post.url, ['mira', 'kenji']]);
});

test('a number that counts people is drawn as them for a week, the new ones in yellow; downloads and old days aren’t', () => {
  const got = withPeople([
    result('2026-12-29', { label: 'Sign-ups', value: 4, source: 'web' }),
    result('2026-12-28', { label: 'Downloads', value: 9, source: 'github' }),
    result('2026-12-01', { label: 'Sign-ups', value: 4, source: 'web' }),
  ], { today }).items;
  assert.deepEqual(got.map((x) => x.art && [x.art.n, x.art.fresh]), [[4, 4], undefined, undefined]);
  // Past 60 a figure is more than one person, and the post says so.
  const [many] = withPeople([result('2026-12-29', { label: 'Sign-ups', value: 240, source: 'web' })], { today }).items;
  assert.deepEqual([many.art.n, many.say], [24, 'Each figure stands for about 10 people.']);
});

test('with nobody new nothing changes', () => assert.deepEqual(withPeople([result('2026-12-29', { label: 'Downloads', value: 9, source: 'github' })], { today }), { news: [], items: [result('2026-12-29', { label: 'Downloads', value: 9, source: 'github' })] }));
