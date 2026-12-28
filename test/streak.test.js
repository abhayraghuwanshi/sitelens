import test from 'node:test';
import assert from 'node:assert/strict';
import { activityWeeks, streakOf } from '../web/src/next/streak.js';

const today = '2026-12-28'; // a Monday

test('activity weeks start on Monday, end with today and leave later days out', () => {
  const weeks = activityWeeks({ days: [today], today, weeks: 2 });
  assert.equal(weeks[0][0].date, '2026-12-21');
  assert.equal(weeks[1][0].date, today);
  assert.equal(weeks[1][1], null);
});

test('shipping is stronger than opening, and mentions or alerts are not activity', () => {
  const events = [{ date: '2026-12-22', kind: 'deploy' }, { date: '2026-12-23', kind: 'post' }, { date: '2026-12-23', kind: 'release' }, { date: '2026-12-24', kind: 'mention' }, { date: '2026-12-25', kind: 'alert' }];
  const [week] = activityWeeks({ days: ['2026-12-21'], events, today, weeks: 2 });
  assert.deepEqual(week.map((d) => d.level), [1, 2, 3, 0, 0, 0, 0]);
});

test('a streak survives today not being active yet, but not a missed day', () => {
  const run = (days) => streakOf(activityWeeks({ days, today, weeks: 2 }));
  assert.deepEqual(run(['2026-12-26', '2026-12-27']), { now: 2, best: 2, active: 2 });
  assert.deepEqual(run(['2026-12-26', '2026-12-27', today]), { now: 3, best: 3, active: 3 });
  assert.deepEqual(run(['2026-12-22', '2026-12-23', '2026-12-26']), { now: 0, best: 2, active: 3 });
});
