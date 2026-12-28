import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandOf, ideasOf, postText, toneOf } from '../shared/sitelens/news.js';
import { BRAND_MARKS } from '../shared/brand-marks.js';

test('a question about a post says what the post says', () => {
  assert.equal(postText('change', [{ what: 'Visits', up: false, value: 0, usual: 24.4 }]), 'Visits fell to 0, usually 24.4 a day');
  assert.equal(postText('ship', [{ type: 'deploy', text: 'v3' }, { type: 'deploy', text: 'v2' }, { type: 'deploy', text: 'v1' }]), 'Deployed: v3; v2 and 1 more');
  assert.equal(postText('link', [{ name: 'launch', value: 92 }]), 'UTM link launch brought 92 visits');
  for (const kind of ['result', 'link', 'change', 'ship', 'issue', 'pull', 'talk', 'said', 'note']) assert.ok(ideasOf(kind).length > 1, kind);
});

test('each service we name has its logo, and a place without one has none', () => {
  for (const via of ['github', 'vercel', 'fly', 'netlify', 'firebase', 'appstore', 'chromewebstore', 'edgeaddons', 'firefoxaddons', 'reddit', 'hackernews', 'producthunt', 'x', 'linkedin', 'bluesky', 'devto', 'lobsters', 'medium', 'youtube', 'googleanalytics', 'googlesearch', 'googleads', 'redditads', 'supabase', 'upstash', 'claude']) {
    assert.ok(Object.hasOwn(BRAND_MARKS, brandOf([{ via: [via] }])), via);
  }
  assert.ok(!Object.hasOwn(BRAND_MARKS, brandOf([{ via: ['newsletter'] }])));
  assert.equal(brandOf([{ text: 'x' }]), '');
});

test('only an alert, a rise and a fall colour their tag', () => {
  assert.deepEqual([toneOf('note', [{ alert: 'a' }]), toneOf('change', [{ up: true }]), toneOf('change', [{ up: false }]), toneOf('ship', [{}])], ['warn', 'up', 'down', '']);
});
