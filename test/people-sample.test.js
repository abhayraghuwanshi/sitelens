import { test } from 'node:test';
import assert from 'node:assert/strict';
import { samplePeople, sampleSignUps } from '../server/people-sample.mjs';
import { numberPosts } from '../server/feed-numbers.mjs';
import { withPeople } from '../server/feed-people.mjs';
import { addDays, demoDay, demoEvent } from '../server/calendar.mjs';

const card = { key: 'site:demo', label: 'Demo site', site: 'demo', host: 'example.com', demo: true };
const to = '2026-12-30';
const from = addDays(to, -56);
const last = addDays(to, -1);
const posted = '2026-12-29'; // the sample site's newest post

test('the sample feed has people: who starred it, what they said, who signed up', () => {
  const talk = { id: 'talk', date: posted, kind: 'talk', product: card, entries: [{ type: 'post', text: 'x', event: `demo-demo-${posted}`, via: ['reddit'] }] };
  assert.equal(demoEvent('demo', posted).kind, 'post');
  const [day] = numberPosts([sampleSignUps('demo', { from, last })], { productOf: () => card, from, to }).filter((p) => p.date === last);
  assert.deepEqual([day.entry.value, day.entry.metric], [Math.round(demoDay('demo', last).users * 0.05), '']);
  const { items, news } = withPeople([talk, { id: 'r', date: last, kind: 'result', product: card, entries: [day.entry] }], { ...samplePeople(card, { from, to }), own: true, today: to });
  const [post, stars] = news;
  assert.deepEqual([post.title, post.quote, post.under.length, post.url, post.link], ['3 new comments on your post', 'Why I moved my analytics off the cloud', 4, '', '']);
  assert.match(stars.title, /^\d+ people gave you a star$/);
  assert.deepEqual([stars.link, stars.art.pose, stars.text], ['', 'star', '']);
  // The post isn't told twice, and the day's sign-ups are drawn as people.
  assert.deepEqual(items.map((x) => [x.kind, x.art?.n]), [['result', day.entry.value]]);
});

test('the same day always reads the same, and any day has somebody in it', () => {
  assert.deepEqual(samplePeople(card, { from, to }), samplePeople(card, { from, to }));
  for (let i = 0; i < 120; i += 1) {
    const day = addDays('2027-01-01', i);
    const got = samplePeople(card, { from: addDays(day, -56), to: day });
    assert.ok(got.git.stars[0]?.n > 0, day);
    assert.ok(got.git.starred.every((p) => p.at >= addDays(day, -6) && p.at <= day));
  }
});
