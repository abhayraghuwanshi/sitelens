import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboutDay, actOf, askAbout, goes, handleOf, homePath, keepLater, leaveFor, lineOf, plainWords, readLater, readLine, sortCards, tidy, wordsOf } from '../web/phone-app/home.js';

test('Home asks for everything, a site by its id, or a product or repo by its key', () => {
  assert.equal(homePath(), '/phone/home');
  assert.equal(homePath('site:a1'), '/phone/home?site=a1');
  assert.equal(new URL(homePath('repo:me/kit'), 'http://x').searchParams.get('of'), 'repo:me/kit');
  assert.equal(new URL(homePath('product:lab'), 'http://x').searchParams.get('of'), 'product:lab');
});

test('a tap goes somewhere real, or it isn’t one', () => {
  assert.deepEqual(goes({ number: { site: 'a', metric: 'visits' } }), { number: { site: 'a', metric: 'visits' } });
  assert.deepEqual(goes({ link: { name: 'dock' } }), { link: { name: 'dock' } });
  assert.deepEqual(goes({ limit: { app: 'Vercel' } }), { limit: { app: 'Vercel' } });
  // What can be read here is read here, though it has an address too.
  assert.deepEqual(goes({ post: 'manual:a', url: 'https://x.com/me/status/1' }), { post: 'manual:a' });
  assert.deepEqual(goes({ item: { repo: 'me/app', number: 12 }, url: 'https://github.com/me/app/pull/12' }), { item: { repo: 'me/app', number: 12 } });
  assert.deepEqual(goes({ thing: { title: 'Version 2' } }), { thing: { title: 'Version 2' } });
  assert.deepEqual(goes({ url: 'https://github.com/me' }), { url: 'https://github.com/me' });
  assert.equal(goes({ url: 'javascript:alert(1)' }), null);
  assert.deepEqual(goes({ of: 'site:a' }), { of: 'site:a' });
  assert.equal(goes({ of: 'site:a' }, 'site:a'), null); // already there
  assert.equal(goes(null), null);
  assert.equal(goes({}), null);
});

test('a post is its words, and the button says where it goes', () => {
  assert.deepEqual(wordsOf({ title: 'Shop is out', text: 'Shop is out\n\nTry it' }), { big: 'Shop is out\n\nTry it', rest: '' });
  assert.deepEqual(wordsOf({ title: 'Shop is out and…', text: 'Shop is out and about, everyone' }), { big: 'Shop is out and about, everyone', rest: '' });
  assert.deepEqual(wordsOf({ title: 'I built Shop', text: 'It sells socks.' }), { big: 'I built Shop', rest: 'It sells socks.' });
  assert.deepEqual(wordsOf({ title: 'x.com/me/status/1', text: '' }), { big: 'x.com/me/status/1', rest: '' });
  assert.deepEqual(['X', 'App Store', 'Chrome Web Store', 'example.com', ''].map(leaveFor), ['Open on X', 'Open the App Store', 'Open the Chrome Web Store', 'Open on example.com', 'Open it']);
  assert.deepEqual([['x', 'me'], ['reddit', 'me'], ['hn', 'me'], ['x', '']].map(([platform, handle]) => handleOf({ platform, handle })), ['@me', 'u/me', 'me', '']);
});

test('a button that leaves to answer says where', () => {
  assert.equal(actOf({ label: 'Answer' }, { url: 'https://github.com/me/app/issues/2' }), 'Answer on GitHub');
  assert.equal(actOf({ label: 'Answer' }, { item: { number: 2 } }), 'Answer');
  assert.equal(actOf({ label: 'Open the site' }, { url: 'https://shop.example' }), 'Open the site');
});

test('GitHub text is read as plain words', () => {
  assert.equal(plainWords('<!-- template -->\r\n## Why\n\nThe **cart** _forgets_ `my_long_name` and [this page](https://a.b).\n\n\n\n- [x] one\n* two\n> said\n\n---\n![shot](https://a.b/c.png)\n```js\nconst a = 2 * 3 * 4;\n```\n<details><summary>More</summary>a < b</details>'),
    'Why\n\nThe cart forgets my_long_name and this page.\n\n• one\n• two\nsaid\n\nconst a = 2 * 3 * 4;\n\nMore\na < b');
  assert.equal(plainWords('snake_case_name and 2*3*4 stay'), 'snake_case_name and 2*3*4 stay');
  assert.equal(plainWords(undefined), '');
});

test('Later hides a card until the next day, and yesterday’s are forgotten', () => {
  const cards = [{ id: 'a', later: true }, { id: 'b', later: false }];
  const off = { a: '2026-12-29', b: '2026-12-29' };
  assert.deepEqual(sortCards(cards, off, '2026-12-29'), { shown: [cards[1]], put: [cards[0]] });
  assert.deepEqual(sortCards(cards, off, '2026-12-30').shown, cards);
  assert.deepEqual(tidy({ a: '2026-12-28', b: '2026-12-29' }, '2026-12-29'), { b: '2026-12-29' });
  assert.deepEqual(tidy(null, '2026-12-29'), {});
});

test('Later is kept on the phone, and works without storage', (t) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => (before ? Object.defineProperty(globalThis, 'localStorage', before) : delete globalThis.localStorage));
  const box = new Map();
  const put = (value) => Object.defineProperty(globalThis, 'localStorage', { value, configurable: true, writable: true });
  put({ getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) });
  keepLater({ a: '2026-12-29' });
  assert.deepEqual([readLater('2026-12-29'), readLater('2026-12-30')], [{ a: '2026-12-29' }, {}]);
  put({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } });
  assert.deepEqual([keepLater({ a: 'x' }), readLater('x')], [{ a: 'x' }, {}]);
});

test('a missing day is a gap in the line, never a 0, and the dot is on the last known day', () => {
  const line = lineOf([4, 2, null, 8, 4, null], 100, 40);
  assert.equal(line.path.match(/M/g).length, 2);
  assert.deepEqual(line.dot, [80, 20]);
  assert.ok(line.path.includes('C')); // smooth
  assert.equal(lineOf([null, 3, null], 100, 40), null);
  assert.equal(readLine([1, null], 'Last 2 days'), 'Last 2 days: 1, not known');
});

test('the line scrolls back a day at a time, and never past what is known', () => {
  const days = [9, 1, 2, 3, 4, 5, 6];
  const at = (back) => lineOf(days, 100, 40, { span: 3, back });
  assert.deepEqual([at(0).at, at(0).more, at(0).dot], [6, true, [100, 0]]);
  assert.deepEqual([at(2).at, at(1.4).at, at(1.6).at], [4, 5, 4]); // the nearest day
  assert.deepEqual([at(4).at, at(4).more], [2, false]);
  // Halfway between two days the dot stays at the end, and nothing leaps out of the box or jumps.
  assert.equal(at(1.5).dot[0], 100);
  for (let back = 0; back <= 4; back += 0.05) {
    const [now, next] = [at(back), at(Math.min(4, back + 0.05))];
    assert.ok(now.dot[1] >= -0.01 && now.dot[1] <= 40);
    assert.ok(Math.abs(now.dot[1] - next.dot[1]) < 3, `a jump at ${back}`);
  }
  assert.ok(at(-0.5).dot[0] < 100); // pulled past the newest day, it gives a little
});

test('Ask hears about the day on screen, in whole facts that fit', () => {
  const post = (i) => ({ type: 'post', product: 'Shop', when: 'yesterday', title: `Thing number ${i} happened` });
  const day = { date: 'Tuesday 29 December', top: { value: 47, label: 'visits', text: 'yesterday, to your four sites.' } };
  const list = { type: 'list', title: 'Sites', rows: [{ title: 'Shop', value: '28 visits', sub: '' }] };
  const pair = { type: 'pair', items: [{ title: 'You pay', value: '$9', text: 'a month.' }] };
  assert.equal(aboutDay(day, [post(1), list, pair]), 'Home on Tuesday 29 December, all products. 47 visits yesterday, to your four sites. Shop, yesterday: Thing number 1 happened. Shop, 28 visits. You pay: $9 a month.');
  const long = aboutDay({ ...day, top: null }, Array.from({ length: 30 }, (_, i) => post(i)), 'Shop');
  assert.ok(long.length <= 300 && long.endsWith('happened.') && long.includes('December, Shop.'));
  assert.deepEqual(askAbout({ product: 'Shop', site: 'a', ask: { label: 'Why?', about: 'It broke.' } }), { kind: 'other', name: 'Shop', site: 'a', about: 'It broke.', ideas: ['Why?', 'What should I do next?'] });
});
