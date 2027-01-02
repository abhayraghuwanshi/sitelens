// The web's Trends shows the numbers you left on, and its choices are the phone's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPhone } from '../server/phone.mjs';
import { numberOn, phoneOnly, shownBy } from '../web/src/next/shown.js';

const METRICS = ['sessions', 'users', 'views', 'clicks', 'spent', 'earned'];
const LENSES = ['page', 'source', 'query', 'goal'];

test('a number turned off takes everything it is split by with it', () => {
  const left = (off) => { const s = shownBy(off); return [...METRICS.filter(s.metric), ...LENSES.filter(s.lens)]; };
  assert.deepEqual(left([]), [...METRICS, ...LENSES]);
  assert.deepEqual(left(['search']), ['sessions', 'users', 'views', 'spent', 'earned', 'page', 'source', 'goal']);
  assert.deepEqual(left(['visits']), ['clicks', 'spent', 'earned', 'query', 'goal']);
  assert.deepEqual(left(['live']), [...METRICS, ...LENSES], 'Live isn’t in the web’s Trends');
});

test('goals, database numbers and payments go by the phone’s names, on one site and on all', () => {
  const sites = [{ id: 'a', label: 'Tab Desk' }, { id: 'b', label: 'Notes' }];
  const off = ['goal:Sign-ups', 'metric:m1', 'job:pay-stripe-usd-a'];
  const one = shownBy(off, [sites[0]]).goal;
  assert.deepEqual(['Sign-ups', 'metric:m1', 'job:pay-stripe-usd-a', 'Installs', 'metric:m2', 'event:sign-ups'].map(one), [false, false, false, true, true, true]);
  const all = shownBy(off, sites).goal;
  assert.deepEqual(['Tab Desk Sign-ups', 'Notes Sign-ups', 'Notes metric:m1', 'job:Tab Desk pay-stripe-usd-a', 'Notes Installs'].map(all), [false, false, false, false, true]);
  assert.equal(shownBy(['stars'], sites).goal('Notes New stars'), false);
});

test('the number on screen is known by the phone’s name', () => {
  assert.equal(numberOn({ lens: 'amount', metric: 'users', focus: '' }), 'visits');
  assert.equal(numberOn({ lens: 'query', metric: 'sessions', focus: 'some words' }), 'search');
  assert.equal(numberOn({ lens: 'goal', metric: 'sessions', focus: 'job:x' }), 'job:x');
  assert.equal(numberOn({ lens: 'goal', metric: 'sessions', focus: 'event:talk' }), '');
  assert.deepEqual(['live', 'downloads', 'visits', 'stars', 'goal:x', 'job:x'].filter(phoneOnly), ['live', 'downloads']);
});

test('what is turned off can be read without reading a number', async () => {
  const state = { trendsOff: { a: ['search'] } };
  const list = [{ id: 'a', label: 'A' }];
  const fail = async () => { throw new Error('a number was read'); };
  const app = createPhone({ store: { sites: async () => list, get: async () => state }, calendar: { metrics: fail, breakdown: fail } });
  assert.deepEqual([await app.hidden({ site: 'a' }), await app.hidden()], Array(2).fill({ off: ['search'] }), 'with one site, all is that one');
  list.push({ id: 'b', label: 'B' });
  assert.deepEqual([await app.hidden({ site: 'b' }), await app.hidden()], Array(2).fill({ off: [] }));
  await assert.rejects(app.hidden({ site: 'nope' }), /Unknown site/);
});
