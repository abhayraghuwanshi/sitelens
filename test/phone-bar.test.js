// The bar at the bottom of the phone app, inside Trends: one button for each number.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { iconOf, tabName, tabNames } from '../web/phone-app/trends.js';

const css = ['phone.css', 'trends.css'].map((f) => readFileSync(new URL(`../web/phone-app/${f}`, import.meta.url), 'utf8')).join('\n');
const bar = (...names) => Object.values(tabNames(names.map((name, i) => ({ id: `n${i}`, name }))));

test('a number has a short name of whole words', () => {
  const short = {
    Live: 'Live', Visits: 'Visits', Search: 'Search', 'Ad income': 'Income', 'Ad spend': 'Spend', 'Sign-ups': 'Sign-ups',
    'App Store downloads': 'Downloads', 'Extension installs': 'Installs', 'New stars': 'Stars', 'In use': 'In use', Ratings: 'Ratings',
    'Google Play downloads': 'Downloads', 'Newsletter sign-ups': 'Sign-ups', 'Trial started': 'Trial', 'Add to cart': 'Add', 'copy link': 'Copy link', open_the_menu: 'Open',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(short).map((name) => [name, tabName(name)])), short);
});

test('a long word is cut, without dots', () => {
  for (const name of ['Subscriptions', 'Registrations this week', 'Conversions']) {
    assert.match(tabName(name), /^[A-Z][a-z]{4,7}$/);
    assert.ok(name.startsWith(tabName(name)));
  }
});

test('two numbers in one bar never read the same', () => {
  assert.deepEqual(bar('App Store downloads', 'Desktop downloads'), ['App Store', 'Desktop']);
  assert.deepEqual(bar('Downloads', 'App Store downloads'), ['Downloads', 'App Store']);
  assert.deepEqual(bar('Ad income', 'Income'), ['Ad income', 'Income']);
  assert.deepEqual(bar('Started checkout', 'Started trial'), ['Checkout', 'Trial']);
  assert.deepEqual(bar('Visits', 'Search', 'New installs'), ['Visits', 'Search', 'Installs']);
  for (const names of [['Sign-ups', 'Sign-ups', 'sign-ups'], ['Subscriptions', 'Subscriptions a', 'Subscribers'], ['Desktop', 'App Store downloads', 'Desktop downloads', 'Downloads']]) {
    const got = bar(...names);
    assert.equal(new Set(got.map((n) => n.toLowerCase())).size, names.length, got.join(', '));
    for (const n of got) assert.ok(n.length > 0 && n.length <= 9, n);
  }
});

test('ratings and stars have the star, and a word with "star" in it doesn’t', () => {
  const star = iconOf({ id: 'x', name: 'New stars' });
  assert.equal(iconOf({ id: 'store:ratings', name: 'Ratings' }), star);
  assert.notEqual(iconOf({ id: 'y', name: 'Started checkout' }), star);
});

test('every button is as wide as the others, and nothing is cut off with dots', () => {
  assert.match(css, /\.t-nums button \{[^}]*\bwidth: \d+px/);
  assert.doesNotMatch(css, /\.t-nums button[^{]*\{[^}]*(min-width|max-width|ellipsis)/);
});

test('what scrolls in a sheet shows no scroll bar', () => {
  for (const name of ['talk', 'scrolls', 'view-off', 't-every']) {
    assert.match(css, new RegExp(`\\.${name} \\{[^}]*overflow-y: auto;[^}]*scrollbar-width: none`), name);
    assert.match(css, new RegExp(`\\.${name}::-webkit-scrollbar[^{]*\\{ display: none; \\}`), name);
  }
});

test('a name cut at a comma ends without it', () => {
  assert.deepEqual(bar('Stripe, Tab Desk'), ['Stripe']);
  assert.deepEqual(bar('Stripe, Tab Desk', 'Stripe, Notes App'), ['Tab Desk', 'Notes App']);
});
