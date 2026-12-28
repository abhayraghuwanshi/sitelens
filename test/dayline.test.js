import test from 'node:test';
import assert from 'node:assert/strict';
import { addHours, goalHours, hourText, laneOf, timed, whenIn } from '../web/src/next/dayline.js';
import { demoHours } from '../server/calendar.mjs';

const at = Date.UTC(2026, 11, 16, 20, 30); // 20:30 in London, 02:00 the next day in Delhi

test('a moment lands on the day and hour of the property’s time zone', () => {
  assert.deepEqual(whenIn(at, 'Europe/London'), { date: '2026-12-16', hour: 20.5 });
  assert.deepEqual(whenIn(at, 'Asia/Kolkata'), { date: '2026-12-17', hour: 2 });
  assert.equal(whenIn(undefined, 'UTC'), null);
  assert.ok(whenIn(at, 'Not/AZone')); // unknown zone: the browser's
  assert.equal(hourText(14 + 5 / 60), '14:05');
});

test('events without a time, or on another day there, are not given an hour', () => {
  const events = [{ label: 'late', at }, { label: 'note' }, { label: 'early', at: at - 3_600_000 }];
  const uk = timed(events, '2026-12-16', 'Europe/London');
  assert.deepEqual(uk.at.map((e) => [e.label, e.hour]), [['early', 19.5], ['late', 20.5]]);
  assert.deepEqual(uk.anytime.map((e) => e.label), ['note']);
  assert.equal(timed(events, '2026-12-16', 'Asia/Kolkata').at.length, 0);
});

test('hours add up over sites, and goals count by hour', () => {
  assert.equal(addHours([null, undefined]), null);
  assert.equal(addHours([Array(24).fill(1), null, Array(24).fill(2)])[5], 3);
  const goals = goalHours([{ did: [{ kind: 'goal', ms: at }, { kind: 'page', ms: at }] }, {}], '2026-12-16', 'UTC');
  assert.equal(goals[20], 1);
  assert.equal(goals.reduce((a, b) => a + b), 1);
});

test('close marks go on separate rows', () => {
  assert.deepEqual(laneOf([{ hour: 1 }, { hour: 2 }, { hour: 12 }], { gap: 6, rows: 3 }).map((m) => m.row), [0, 1, 0]);
});

test('the sample site’s hours stop at the current hour', () => {
  const full = demoHours('demo', '2026-12-16');
  const half = demoHours('demo', '2026-12-16', 12);
  assert.equal(full.length, 24);
  assert.deepEqual(half.slice(0, 12), full.slice(0, 12));
  assert.ok(half.slice(12).every((v) => v === 0));
});
