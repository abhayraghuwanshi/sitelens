import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodBefore, repoStories, repoStory } from '../server/github-story.mjs';
import { addDays } from '../server/calendar.mjs';

const TODAY = '2026-12-30';
const dates = Array.from({ length: 28 }, (_, i) => addDays('2026-12-03', i));
const range = { key: '28d', start: dates[0], end: TODAY, dates };
const flat = (v) => dates.map(() => v);
const repo = (more = {}) => ({ name: 'me/tidy', description: 'Tidies tabs', stars: 41, starsGained: 0, downloads: 0, downloadsTotal: 0, uniques: 0, issuesRead: 'yes', visibility: 'public', series: { stars: flat(41), downloads: flat(0), uniques: flat(0), cloners: flat(0) }, ...more });
const tell = (more = {}, given = {}) => repoStory({ range, repo: repo(more), issues: [], pulls: [], referrers: [], paths: [], platforms: {}, releases: [], ...given.x }, { starDays: [41, ...flat(41)], who: [], words: [], login: 'me', today: TODAY, ...given });
const issue = (number, more = {}) => ({ repo: 'me/tidy', number, title: `Issue ${number}`, author: 'mira', state: 'open', reason: '', created: '2026-12-20T08:00:00Z', ...more });

test('new stars lead, with who gave them; downloads and visitors follow without saying it all again', () => {
  const s = tell({ downloads: 56, downloadsTotal: 1204, uniques: 12, series: { stars: [], downloads: flat(2), uniques: flat(1), cloners: flat(0) } },
    { starDays: [32, ...dates.map((_, i) => Math.min(41, 32 + i))], who: [{ login: 'ada' }, { login: 'tom' }, { login: 'ines' }], before: { downloads: 40 } });
  assert.equal(s.head.title, '9 new stars on tidy in the last 28 days');
  assert.equal(s.head.text, 'ada and tom were the latest. That makes 41.');
  assert.deepEqual([s.head.art.n, s.head.art.fresh], [41, 9]);
  assert.deepEqual(s.parts.map((p) => p.title), ['56 downloads', '12 visits to it']);
  assert.equal(s.parts[0].text, 'That’s 16 more than in the 28 days before. 1,204 in all.');
});

test('stars known only from part way say since when', () => {
  const s = tell({}, { starDays: [null, ...dates.map((_, i) => (i < 10 ? null : 30 + i))] });
  assert.match(s.head.title, /^17 new stars on tidy since 13 December$/);
});

test('nothing happened: it says so and draws no one', () => {
  const s = tell({ stars: 0 }, { starDays: flat(0) });
  assert.equal(s.head.title, 'Nothing new on tidy in the last 28 days');
  assert.equal(s.head.art, null);
  assert.equal(tell().head.title, '41 people starred tidy');
});

test('an issue waits until you spoke last; a closed one and a merged pull request don’t', () => {
  const x = { issues: [issue(1), issue(2), issue(3, { state: 'closed' })], pulls: [issue(4, { title: 'Add Hindi', author: 'aria', state: 'merged' }), issue(5, { author: 'tom', created: '2026-12-29T08:00:00Z' })] };
  const words = [{ repo: 'me/tidy', number: 1, by: 'me', at: '2026-12-22' }, { repo: 'me/tidy', number: 2, by: 'zoe', at: '2026-12-29T10:00:00Z', text: 'Same\n\nhere' }];
  const s = tell({}, { x, words });
  assert.equal(s.waiting.title, '2 things wait for you');
  assert.deepEqual(s.waiting.rows.map((r) => [r.number, r.who]), [[2, 'zoe answered yesterday'], [5, 'tom sent a change yesterday']]);
  assert.equal(s.waiting.rows[0].text, 'Same here');
  assert.deepEqual(s.others.map((r) => r.number).sort(), [1, 3, 4]);
});

test('of all repos, those that need you come first and the still ones are only listed', () => {
  const r = (name, more) => ({ ...repo(more), name });
  const all = repoStories({ range, repos: [r('me/still', { stars: 3 }), r('me/loved', { stars: 9 }), r('me/asked', { stars: 1 })], issues: [issue(1, { repo: 'me/asked' })], pulls: [] },
    { starsBy: new Map([['me/still', [3, 3]], ['me/loved', [4, 9]], ['me/asked', [1, 1]]]), people: [{ repo: 'me/loved', login: 'ada', at: '2026-12-29' }], words: [], login: 'me', today: TODAY });
  assert.deepEqual(all.repos.map((x) => x.name), ['asked', 'loved']);
  assert.deepEqual(all.quiet, [{ id: 'me/still', name: 'still', stars: 3 }]);
  assert.deepEqual([all.repos[0].waits, all.repos[0].foot], [1, []]);
});

test('the period before is as long and ends the day before', () => {
  const was = periodBefore(range);
  assert.deepEqual([was.start, was.end, was.dates.length], ['2026-11-05', '2026-12-02', 28]);
});
