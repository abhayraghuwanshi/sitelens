import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertHandles, changeHandles, eventHandles, goalHandles, linkHandles } from '../server/handles.mjs';
import { buildFeed } from '../server/feed.mjs';
import { newsRow } from '../server/phone-news.mjs';
import { BRAND_NAMES } from '../shared/brand-marks.js';
import { fromText } from '../shared/sitelens/news.js';

test('news is named after the service it came from', () => {
  const of = (e) => eventHandles(e).join();
  assert.equal(of({ kind: 'deploy', source: 'vercel', url: 'https://my-app.vercel.app' }), 'vercel');
  assert.equal(of({ kind: 'release', source: 'github' }), 'github');
  assert.equal(of({ kind: 'extension', source: 'cws', url: 'https://apps.apple.com/us/app/id1' }), 'appstore');
  assert.equal(of({ kind: 'extension', source: 'cws', url: 'https://chromewebstore.google.com/detail/x' }), 'chromewebstore');
  assert.equal(of({ kind: 'post', url: 'https://www.reddit.com/r/x/comments/1' }), 'reddit');
  assert.equal(of({ kind: 'mention', url: 'https://news.ycombinator.com/item?id=1' }), 'hackernews');
  assert.equal(of({ kind: 'post', label: 'Your Reddit post: Why: I moved' }), 'reddit');
  assert.equal(of({ kind: 'mention', label: 'Show HN: a dashboard' }), 'hackernews');
  assert.equal(of({ kind: 'ad', label: 'Google Ads: Brand · $5 over 2 days' }), 'googleads');
  assert.equal(of({ kind: 'note' }), 'you');
  assert.equal(of({ kind: 'claude' }), 'claude');
  // Where it was deployed isn't known, so it isn't made up.
  assert.equal(of({ kind: 'deploy', source: 'other', label: 'Deploy: docs' }), '');
  assert.equal(of({ kind: 'deploy', url: 'https://myshop.com' }), '');
});

test('a link is named after the place its visits came from', () => {
  assert.deepEqual(['newsletter', 'reddit.com', 'old.reddit.com', 't.co', 'Hacker News', 'l.facebook.com', 'blog.shop.co.uk', '(not set)', ''].map((x) => linkHandles(x)[0]),
    ['newsletter', 'reddit', 'reddit', 'x', 'hackernews', 'facebook', 'shop', 'googleanalytics', 'googleanalytics']);
});

test('goals, changes and alerts are named after who counts them', () => {
  assert.deepEqual(goalHandles({ source: 'event', label: 'Sign-ups' }), ['googleanalytics']);
  assert.deepEqual(goalHandles({ source: 'installs', label: 'App Store downloads' }, ['chrome', 'appstore']), ['appstore']);
  assert.deepEqual(goalHandles({ source: 'installs', label: 'Installs' }, ['chrome', 'edge', 'chrome', undefined]), ['chromewebstore', 'edgeaddons']);
  assert.deepEqual(changeHandles('Search clicks'), ['googlesearch']);
  assert.deepEqual(alertHandles({ subject: { type: 'database' }, detail: '86 of 100 on Upstash.' }), ['upstash']);
  assert.deepEqual(alertHandles({ subject: { type: 'site' } }), ['kauzl']);
});

test('one post names each place once, on the web and the phone', () => {
  const shop = { key: 'site:s1', label: 'Shop', site: 's1' };
  const deploy = (source, n) => ({ date: '2026-12-28', kind: 'deploy', label: `Deploy v${n}`, source, scope: 'site:s1' });
  const [item] = buildFeed({ events: [deploy('vercel', 1), deploy('fly', 2), deploy('vercel', 3)], ownerOf: () => shop });
  assert.equal(fromText(item.entries, BRAND_NAMES), 'Vercel, Fly.io');
  assert.equal(newsRow(item).from, 'Vercel, Fly.io');
  assert.equal(fromText([{ text: 'x' }], BRAND_NAMES), '');
  // Google's search and its ads by name, one place said once, and a place Kauzl has no logo for as it is.
  assert.equal(fromText([{ via: ['googleanalytics', 'googlesearch'] }, { via: ['googleanalytics', 'newsletter'] }], BRAND_NAMES), 'Google Analytics, Google Search, Newsletter');
});

test('the sample site’s deploys and releases have a name too', () => {
  assert.deepEqual(eventHandles({ kind: 'deploy', source: 'demo', label: 'Deploy: x' }), ['vercel']);
  assert.deepEqual(eventHandles({ kind: 'release', source: 'demo', label: 'app v1' }), ['github']);
});
