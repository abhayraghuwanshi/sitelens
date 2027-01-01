import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clockIn, inZone, localDay, localHour } from '../server/day.mjs';
import { createCalendar } from '../server/calendar.mjs';
import { createFeed } from '../server/feed.mjs';
import { localDay as serverDay } from '../server/alerts.mjs';
import { detached } from '../server/cache.mjs';

const at = Date.parse('2027-01-01T20:00:00Z'); // 1:30 at night in India, noon in Los Angeles

test('the day is the reader’s, also in what a request leaves running', async () => {
  assert.deepEqual([inZone('Asia/Kolkata', () => localDay(at)), inZone('America/Los_Angeles', () => localDay(at))], ['2027-01-02', '2027-01-01']);
  assert.deepEqual([inZone('Asia/Kolkata', () => localHour(at)), inZone('America/Los_Angeles', () => localHour(at))], [1.5, 12]);
  assert.equal(inZone('Asia/Kolkata', () => localHour(Date.parse('2027-01-01T18:30:00Z'))), 0, 'midnight is 0, not 24');
  assert.equal(await inZone('Asia/Kolkata', () => detached(async () => { await null; return localDay(at); })), '2027-01-02');
});

test('without a zone, or with one nobody knows, it is the server’s day', () => {
  for (const zone of [undefined, '', 'Mars/Base', 'x'.repeat(5000), '../etc', 'Asia/Kolkata\n']) assert.equal(inZone(zone, () => localDay(at)), serverDay(at), String(zone).slice(0, 20));
  assert.equal(localDay(at), serverDay(at));
});

test('a site’s day runs on its own clock: not begun, going on, or over', () => {
  const on = (zone, today) => inZone('Asia/Kolkata', () => clockIn(zone, today, at));
  assert.deepEqual([on('America/Los_Angeles', '2027-01-02'), on('America/Los_Angeles', '2027-01-01'), on('Asia/Tokyo', '2027-01-01')], [0, 12, 24]);
  assert.deepEqual([on('', '2027-01-02'), on('Mars/Base', '2027-01-02')], [1.5, 1.5], 'no zone: the reader’s');
});

test('the feed and its visits are about the reader’s day', async () => {
  const site = { id: 'demo', label: 'Demo', host: 'example.com', demo: true };
  const store = { sites: async () => [site], site: async () => site, get: async () => ({}) };
  const none = async () => ({ goals: [], rows: [] });
  const feed = createFeed({ store, products: { list: async () => [] }, extensions: { list: async () => [] }, calendar: createCalendar({ store, history: {}, annotations: { list: async () => [] }, now: () => at }), outcomes: { claims: async () => new Map(), goalDays: none, productDays: none }, today: () => localDay(at) });
  const today = async (zone) => { const got = await inZone(zone, () => feed.get({ of: 'site:demo' })); return [got.today, got.soFar.length]; };
  assert.deepEqual([await today('Asia/Kolkata'), await today('America/Los_Angeles')], [['2027-01-02', 1], ['2027-01-01', 1]]);
});
