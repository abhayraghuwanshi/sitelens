import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLinks, linkDetail, linkNews } from '../server/links.mjs';
import { buildFeed } from '../server/feed.mjs';
import { newsDays } from '../server/phone-news.mjs';

const TO = '2026-12-28';
const day = (ago) => new Date(Date.parse(`${TO}T00:00:00Z`) - ago * 86_400_000).toISOString().slice(0, 10);
const row = (ago, name, sessions, source = 'reddit') => ({ date: day(ago).replaceAll('-', ''), sessionCampaignName: name, sessionSource: source, sessionMedium: 'social', sessions: String(sessions) });
const news = (rows, from = day(55)) => linkNews(rows, { from, to: TO }).map((x) => [x.name, x.date, x.value, x.first ? 'first' : x.usual === null ? 'best yet' : Math.round(x.usual)]);

test('a link’s first day is news once, however it’s spelled, and Google’s own labels never are', () => {
  assert.deepEqual(news([row(9, 'Launch_Post', 12), row(8, 'launch-post', 5), row(9, '(organic)', 90, 'google')]), [['Launch_Post', day(9), 12, 'first']]);
  // Already around before the feed starts: not new.
  assert.deepEqual(news([row(200, 'old', 4), row(20, 'old', 5)]), []);
});

test('a busy day is far from usual, and the days right after it aren’t news again', () => {
  const steady = Array.from({ length: 40 }, (_, i) => row(40 - i + 5, 'weekly', 10));
  assert.deepEqual(news([...steady, row(5, 'weekly', 85), row(4, 'weekly', 70)], day(30)), [['weekly', day(5), 85, 10]]);
  // A few visits more is luck, and so is three times next to nothing.
  assert.deepEqual(news([...steady, row(4, 'weekly', 25)], day(30)), []);
  assert.deepEqual(news([row(100, 'quiet', 1), row(3, 'quiet', 9)]), []);
});

test('a newsletter that brings people every Monday is only news when a Monday stands out', () => {
  const mondays = Array.from({ length: 8 }, (_, i) => row(7 * (8 - i), 'weekly', 60 + i));
  assert.deepEqual(news(mondays, day(50)), []);
  assert.deepEqual(news([...mondays, row(0, 'weekly', 150)], day(50)), [['weekly', TO, 150, 9]]);
});

test('your own test click doesn’t hide the launch the next day', () => {
  assert.deepEqual(news([row(4, 'launch', 1), row(3, 'launch', 80)]), [['launch', day(4), 1, 'first'], ['launch', day(3), 80, 'best yet']]);
});

test('one link’s numbers: total, best day, and where it was clicked', () => {
  const d = linkDetail([row(40, 'news', 3), row(2, 'news', 9), row(2, 'news', 4, 'newsletter')], 'News', TO);
  assert.deepEqual([d.total, d.first, d.last, d.best, d.from.map((f) => [f.name, f.n])], [16, day(40), day(2), { date: day(2), value: 13 }, [['Reddit', 12], ['newsletter', 4]]]);
  assert.deepEqual([d.start, d.days.length, d.days.at(-3), d.days.at(-1)], [day(27), 28, 13, 0]);
  assert.equal(linkDetail([], 'x', TO), null);
});

test('links on Home: one row each on the phone, three at most, then the rest', () => {
  const shop = { key: 'site:s1', label: 'Shop', site: 's1' };
  const links = linkNews([row(1, 'a', 1), row(1, 'b', 12), row(1, 'c', 5), row(1, 'd', 3), row(1, 'e', 2, '(direct)')], { from: day(9), to: TO }).map((l) => ({ ...l, product: shop }));
  const items = buildFeed({ links, ownerOf: () => shop });
  assert.deepEqual([items.length, items[0].kind, items[0].entries.map((e) => e.name)], [1, 'link', ['b', 'c', 'd', 'e', 'a']]);
  const [{ rows }] = newsDays({ today: TO, items });
  assert.deepEqual(rows.map((r) => [r.title, r.more, r.link]), [['b brought its first 12 visits', 'from Reddit', 'b'], ['c brought its first 5 visits', 'from Reddit', 'c'], ['d brought its first 3 visits', 'from Reddit', 'd'], ['2 more links with news', '', '']]);
  assert.equal(new Set(rows.map((r) => r.id)).size, 4);
  const [busy] = newsDays({ today: TO, items: buildFeed({ links: [{ date: TO, name: 'z', value: 40, usual: 0.4, from: 'X', days: [], product: shop }], ownerOf: () => shop }) })[0].rows;
  assert.deepEqual([busy.title, busy.more, busy.group], ['z brought 40 visits', 'usually less than 1 a day', 'results']);
});

test('a site without Google Analytics has no link news, and an unknown link says so', async () => {
  const asked = [];
  const links = createLinks({
    store: { sites: async () => [{ id: 'a', label: 'A', host: 'a.com', propertyId: '1' }, { id: 'b', label: 'B', host: 'b.com' }] },
    auth: { token: async () => 't' }, report: async (x) => { asked.push(x); return { rows: [row(1, 'x', 2)] }; }, today: () => TO,
  });
  assert.deepEqual(await links.news({ id: 'b' }, day(9), TO), []);
  assert.deepEqual([(await links.one({ site: 'a', name: 'X' })).total, asked[0].body.dateRanges], [2, [{ startDate: '2025-12-28', endDate: TO }]]);
  await assert.rejects(links.one({ site: 'a', name: 'nope' }), /No visits/);
  await assert.rejects(links.one({ site: 'zzz', name: 'x' }), /Unknown site/);
  assert.equal(asked.length, 1); // read once
});
