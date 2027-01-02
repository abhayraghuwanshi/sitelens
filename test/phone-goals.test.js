import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownIn, switchesOf, turned } from '../web/phone-app/trends.js';
import { add, choices, nameOf, pageOf, remove, results } from '../web/phone-app/goals.js';

const step = { source: 'event', match: 'sign_up', label: 'Clicked sign up', role: 'step' };
const stars = { source: 'stars', label: 'GitHub stars', role: 'outcome', value: 2 };

test('offers what a site tracks and does not count yet, likely results first', () => {
  const list = choices({ goals: [stars], repos: true, events: [{ name: 'open_menu', users: 90 }, { name: 'sign_up', users: 4 }], suggested: [{ source: 'event', match: 'sign_up', role: 'outcome' }] });
  assert.deepEqual(list.map((c) => c.label), ['App downloads', 'Pull requests', 'Sign-ups', 'Open menu']);
  assert.equal(list[2].people, 4);
  assert.deepEqual(choices({ goals: [], hosted: true }).map((c) => c.source), ['deploys'], 'deploys only where a host is linked');
});

test('a step can be picked as a result, and is not counted twice; other goals are left as they are', () => {
  const next = add([step, stars], { source: 'event', match: 'sign_up', label: 'Sign-ups', people: 4 });
  assert.deepEqual(next, [stars, { source: 'event', match: 'sign_up', label: 'Sign-ups', role: 'outcome' }]);
  assert.deepEqual(remove(next, next[1]), [stars]);
  assert.deepEqual(results([step, stars]), [stars]);
});

test('names and pages read as people write them', () => {
  assert.equal(nameOf('go_live'), 'Go live');
  assert.equal(pageOf('https://www.site.com/pricing'), '/pricing');
  assert.equal(pageOf('pricing'), '/pricing');
  assert.equal(pageOf('  '), '');
  assert.equal(pageOf('two words'), '');
});

test('the switches: goals in the list above stay there, and the last one on can’t go', () => {
  const menu = { numbers: [], choices: [{ id: 'visits', name: 'Visits', on: true }, { id: 'search', name: 'Search', on: true }, { id: 'goal:Sign-ups', name: 'Sign-ups', on: true }] };
  assert.deepEqual(switchesOf(menu, ['Sign-ups']).map((n) => n.id), ['visits', 'search']);
  assert.equal(switchesOf(menu).length, 3, 'all sites has no goals of its own, so they are switches there');
  const less = turned(turned(menu, 'search', false), 'goal:Sign-ups', false);
  assert.deepEqual(less.numbers.map((n) => n.id), ['visits']);
  assert.deepEqual(switchesOf(less, ['Sign-ups']).map((n) => [n.id, n.on, n.last]), [['visits', true, true], ['search', false, false], ['goal:Sign-ups', false, false]]);
  assert.deepEqual(turned(less, 'search', true).numbers.map((n) => n.id), ['visits', 'search']);
  assert.deepEqual(switchesOf(null), []);
});

test('a card that opens a number Trends has turned off still shows that one', () => {
  const menu = { choices: [{ id: 'visits', on: true }, { id: 'search', on: false }] };
  assert.deepEqual([shownIn(menu).length, shownIn(menu, 'search').length], [1, 2]);
  assert.deepEqual(shownIn({ numbers: [{ id: 'visits' }] }, 'search'), [{ id: 'visits' }], 'an answer saved before there were switches');
});
