import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limitFigure, shares } from '../server/limits.mjs';

const today = '2026-12-05';
const host = (more) => ({ part: 'memory', what: 'memory', among: 1, value: 96, of: 100, share: 0.965, detail: '930 MB of 965 MB on Fly.io, for at least half an hour. Give it more.', subject: { type: 'host', id: 'fly:web' }, ...more });
const db = (part, more) => ({ part, what: part, value: 80, of: 100, share: 0.8, detail: '80 of 100 on Upstash.', subject: { type: 'database', id: 'd1' }, ...more });

test('a limit’s line is each saved day’s share, up to what it is now', () => {
  const saved = { fly: { usage: { web: { '2026-12-01': { memory: 9, memoryTotal: 10 }, '2026-12-03': { memory: 5, memoryTotal: 10 }, '2026-12-04': { memory: 8, memoryTotal: 10 } } } } };
  assert.deepEqual(shares({ w: host(), saved, today }), [0.5, 0.8, 0.965], 'it starts after the day nobody read');
  assert.deepEqual(limitFigure({ w: host(), saved, today, mark: 0.8 }), { label: 'Memory used', value: '96%', note: '930 MB of 965 MB', days: [50, 80, 96.5], mark: 80 });
  assert.deepEqual(shares({ w: host(), saved: {}, today }), [0.965]);
  assert.deepEqual(shares({ w: host({ part: 'disk', among: 2 }), saved: { fly: { usage: { web: { '2026-12-04': { disk: 5, diskTotal: 10 } } } } }, today }), [0.965], 'two disks are saved as one sum');
});

test('a database’s storage is compared with its limit, and commands add up over the month', () => {
  const saved = { databases: { d1: { days: { '2026-11-30': { size: 40, commands: 9 }, '2026-12-01': { size: 50, commands: 20 }, '2026-12-02': { size: 60, commands: 10 }, '2026-12-03': { size: 70, commands: 10 }, '2026-12-04': { size: 75, commands: 20 }, '2026-12-05': { commands: 20 } } } } };
  assert.deepEqual(shares({ w: db('size'), saved, today }), [0.4, 0.5, 0.6, 0.7, 0.75, 0.8]);
  assert.deepEqual(shares({ w: db('commands'), saved, today }), [0.2, 0.3, 0.4, 0.6, 0.8], 'from the first of the month');
  assert.deepEqual(shares({ w: db('connections'), saved, today }), [0.8]);
});
