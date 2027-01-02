import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { addDays } from '../server/calendar.mjs';
import { createPhoneHome, phoneHomeRoutes } from '../server/phone-home.mjs';
import { countsNewcomers } from '../server/phone-home-numbers.mjs';
import { failedNeeds, isBot, waitingPeople } from '../server/phone-home-needs.mjs';
import { resultWords } from '../server/phone-home-results.mjs';
import { createUptime, uptimeOf } from '../server/phone-home-uptime.mjs';
import { crowd, firstWords } from '../server/phone-home-words.mjs';
import { openWritable } from '../server/github-sync.mjs';
import { ValidationError } from '../server/store.mjs';

const T = '2026-12-29';
const Y = '2026-12-28';
const NOW = new Date(2026, 11, 29, 9).getTime();
const desk = { key: 'site:s1', label: 'Desk', site: 's1', host: 'desk.com' };
const shop = { key: 'site:s2', label: 'Shop', site: 's2', host: 'shop.com' };
const lab = { key: 'product:lab', label: 'Lab', site: '', host: '' };
const SITES = [{ id: 's1', label: 'Desk', host: 'desk.com', propertyId: '1' }, { id: 's2', label: 'Shop', host: 'shop.com', propertyId: '2' }];
const PRODUCTS = [{ id: 'desk', label: 'Desk', siteId: 's1', repos: ['me/desk'] }, { id: 'lab', label: 'Lab', siteId: '', repos: ['me/lab'] }];

const item = (kind, product, date, ...entries) => ({ id: `${date}:${kind}:${product.key}`, date, kind, product, entries });
const result = (product, date, label, value, source = 'web') => item('result', product, date, { label, value, source });
const deploy = (text, at) => ({ type: 'deploy', text, at, url: 'https://host.test/1', source: 'hosting' });
const upAll = { state: 'up', back: null };

// `visits`: site id → (date) => value. `issues`: rows for GitHub's database.
function make({ items = [], warnings = [], visits = { s1: () => 20, s2: () => 5 }, heard = {}, uptime = async () => new Map([['s1', upAll], ['s2', upAll]]), issues = null, stars = [], ...rest } = {}) {
  const asked = [];
  const feed = { get: async ({ of = '' } = {}) => {
    asked.push(of);
    if (of && !['site:s1', 'site:s2', 'product:lab'].includes(of)) throw new ValidationError('That product was removed or never existed.');
    return { today: T, items: items.filter((x) => !of || x.product.key === of), warnings, openSource: [], errors: [] };
  } };
  const calendar = { metrics: async ({ site, from, to }) => {
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) days.push({ date: d, sessions: visits[site]?.(d) ?? null, clicks: null, spent: null, earned: null });
    return { days, currency: 'USD', errors: [] };
  } };
  const home = createPhoneHome({
    feed, calendar, store: { sites: async () => SITES, get: async () => ({}) }, products: { list: async () => PRODUCTS }, uptime,
    history: { status: () => ({ sites: SITES.map((s) => ({ site: s.id, ga_at: heard[s.id] ?? NOW, sc_at: NOW })) }) },
    githubDbPath: () => (issues || stars.length ? github(issues || [], stars) : null), ...rest,
  });
  return { ...home, asked };
}

// repos: 1 me/desk, 2 me/lab, 3 me/kit (shown on Home, no product), 4 other/thing (not shown)
function github(issues, stars = []) {
  const path = join(mkdtempSync(join(tmpdir(), 'home-')), 'github.db');
  const db = openWritable(path);
  for (const [id, name] of [[1, 'me/desk'], [2, 'me/lab'], [3, 'me/kit'], [4, 'other/thing']]) {
    db.prepare('INSERT INTO repos (id, name, private) VALUES (?, ?, 0)').run(id, name);
    const gained = stars.find(([repo]) => repo === name)?.[1] || 0;
    for (const [date, n] of [['2026-12-10', 5], [T, 5 + gained]]) db.prepare('INSERT INTO repo_stats (repo_id, date, stars) VALUES (?, ?, ?)').run(id, `${date}T00:00:00Z`, n);
  }
  for (const x of issues) db.prepare(`INSERT INTO issues (repo_id, number, title, author, state, comments, created_at, updated_at, last_by, last_at, last_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(x.repo || 1, x.number, x.title || 'It stays black', x.author || 'ana', x.state || 'open', x.comments || 0, `${x.created || '2026-10-31'}T12:00:00Z`, `${T}T00:00:00Z`, x.by ?? null, x.at ? `${x.at}T12:00:00Z` : null, x.text ?? null);
  db.prepare("INSERT INTO sync_meta VALUES ('login', 'me')").run();
  db.close();
  return path;
}

const posts = (got) => got.cards.filter((c) => c.type === 'post');
const titles = (got) => posts(got).map((c) => c.title);
const rows = (got, id) => got.cards.find((c) => c.id === id)?.rows || [];

test('the top says yesterday’s visits, how each site did, and that they’re online only when that’s known', async () => {
  const got = await make({ visits: { s1: (d) => (d === Y ? 60 : 20), s2: (d) => (d === Y ? 0 : 5) } }).home();
  assert.deepEqual([got.date, got.top.value, got.top.label, got.top.text, got.top.more], ['Tuesday 29 December', 60, 'visits', 'yesterday, to your two sites.', 'Both are online.']);
  assert.deepEqual([got.top.days.length, got.top.days[0], got.top.days.at(-1), got.top.open], [28, 25, 60, { number: { site: 'all', metric: 'visits' } }]);
  // Two months more to scroll back through, from the first day anybody was counted.
  assert.deepEqual([got.top.day, got.top.before.length, got.top.before.at(-1)], [Y, 62, 25]);
  assert.equal((await make({ visits: { s1: (d) => (d < '2026-11-20' ? 0 : 3) } }).home({ site: 's1' })).top.before.length, 11);
  const list = got.cards.find((c) => c.id === 'sites');
  assert.equal(list.title, 'Your sites, yesterday');
  assert.deepEqual(list.rows.map((r) => [r.title, r.value, r.sub]), [['Desk', '60 visits', 'More than usual'], ['Shop', 'None', 'Nobody was counted']]);

  assert.equal((await make({ uptime: async () => new Map([['s1', upAll]]) }).home()).top.more, '');
  assert.equal((await make({ uptime: async () => new Map([['s1', upAll], ['s2', { state: 'unsure' }]]) }).home()).top.more, '');
  assert.equal((await make({ uptime: async () => new Map([['s1', upAll], ['s2', { state: 'down', misses: 3, for: 6e5 }]]) }).home()).top.more, 'shop.com is down.');
  assert.equal((await make({ visits: { s1: () => 1 } }).home()).top.label, 'visit');
});

test('days nobody counted are missing, never 0', async () => {
  const back = (n) => NOW - n * 86_400_000;
  const late = await make({ heard: { s1: back(1), s2: back(1) } }).home();
  assert.deepEqual([late.top.text, late.top.more], ['on 27 December, to your two sites.', 'Google hasn’t counted yesterday yet. Both are online.']);
  assert.equal(late.cards.find((c) => c.id === 'sites').title, 'Your sites, 27 December');
  // Weeks late, an old result isn't today's news.
  const old = await make({ heard: { s1: back(30), s2: back(30) }, items: [result(lab, Y, 'Installs', 2, 'app'), result(lab, '2026-12-27', 'Installs', 3, 'app'), result(lab, '2026-12-20', 'Purchases', 4)] }).home();
  assert.deepEqual([old.top.more, titles(old)], ['Google has sent nothing since 28 November. Both are online.', ['2 new people installed Lab']]);
  const one = await make({ heard: { s2: back(3) } }).home();
  assert.deepEqual([one.top.value, one.top.text, one.top.days.at(-2)], [20, 'yesterday, to one of your two sites.', 20]);
  assert.deepEqual(rows(one, 'sites').map((r) => [r.sub, r.value]), [['As usual', '20 visits'], ['Not counted yet', '']]);
  const young = await make({ visits: { s1: (d) => (d < '2026-12-20' ? 0 : 4), s2: () => null } }).home();
  assert.deepEqual([young.top.days[0], young.top.days.at(-1)], [null, 4]);
});

test('what needs you comes in order: down, full, waiting, not live; the first is a card and the rest are rows', async () => {
  const warnings = [{ id: 'w1', product: desk, app: 'desk-db', title: 'Storage 84% used', detail: '4 GB of 5 GB on Neon.', figure: { label: 'Storage used', value: '84%', note: '4 GB of 5 GB', days: [], mark: 80 }, full: false, url: '', via: [] }];
  const setup = {
    warnings, items: [item('ship', shop, Y, deploy('Failed deploy on shop: New prices', 5))], issues: [{ number: 2, by: 'cosi', at: '2026-12-24', comments: 3, text: 'I tried it' }],
    uptime: async () => new Map([['s1', upAll], ['s2', { state: 'down', misses: 3, for: 20 * 60_000 }]]),
  };
  const got = await make(setup).home();
  const [first, too] = got.cards;
  assert.deepEqual([first.title, first.text, first.need, first.act.open], ['shop.com is down', 'It hasn’t answered for 20 minutes.', true, { url: 'https://shop.com' }]);
  assert.equal(too.title, 'This needs you too');
  assert.deepEqual(too.rows.map((r) => r.title), ['desk-db is nearly full', 'cosi has waited 5 days', 'The last update to Shop didn’t go live']);
  assert.ok(too.rows.every((r) => r.need && r.open));
  assert.equal(too.rows[0].open.limit.figure.value, '84%');
  assert.equal(got.end.text, 'Of all this, shop.com comes first.');
  assert.equal(posts(got).filter((c) => c.need).length, 1);
});

test('somebody waits when they spoke last, counted from when they spoke', async () => {
  const text = 'I had the same problem and tried what you say in your post of 13 November, but I couldn’t fix it. Could you help?';
  const [card] = (await make({ issues: [{ number: 2, author: 'elpro', by: 'cosi', at: '2026-12-24', comments: 5, text }] }).home()).cards;
  assert.deepEqual([card.title, card.when, card.text, card.later, card.act], ['cosi has waited 5 days', '24 December', 'They wrote on GitHub and nobody has answered yet.', true, { label: 'Answer', open: { url: 'https://github.com/me/desk/issues/2' } }]);
  assert.match(card.quote, /^I had the same problem .*…$/);
  assert.ok(card.quote.length <= 91);
  assert.match(card.ask.about, /It stays black.*elpro.*cosi/);
  // Opened and never answered: the title is what they said.
  const [asked] = (await make({ issues: [{ number: 3, created: Y }] }).home()).cards;
  assert.deepEqual([asked.title, asked.quote], ['ana has waited 1 day', 'It stays black']);
});

test('nobody is waiting when you, a bot or nobody known spoke last', async () => {
  const at = '2026-12-24';
  const quiet = [{ number: 1, by: 'Me', at, comments: 2 }, { number: 2, by: 'dependabot[bot]', at, comments: 1 }, { number: 3, comments: 4 }, { number: 4, by: '', at: '', comments: 4 }, { number: 5, author: 'me', created: at }, { number: 6, state: 'closed', created: at }, { number: 7, repo: 4, created: at }];
  const got = await make({ issues: quiet }).home();
  assert.ok(got.cards.every((c) => !c.need));
  assert.equal(got.end.text, 'Nothing here needs you.');
  assert.deepEqual(waitingPeople({ login: '', issues: [{ repo: 'me/desk', by: 'ana', at: `${at}T00:00:00Z` }] }, { ownerOf: () => desk, today: T }), [], 'without your name, nobody can be told apart from you');
  assert.deepEqual(['stale-bot', 'renovate', 'talbot'].map(isBot), [true, true, false]);
});

test('a question older than a month is for a quiet minute, oldest waiting first among the new', async () => {
  const got = await make({ issues: [{ number: 1, repo: 3, created: '2026-11-16', author: 'hater' }, { number: 2, created: '2026-12-26' }, { number: 3, created: '2026-12-20', author: 'bo' }] }).home();
  assert.deepEqual([got.cards[0].title, rows(got, 'needs').map((r) => r.title)], ['bo has waited 9 days', ['ana has waited 3 days']]);
  assert.deepEqual(rows(got, 'minute').map((r) => [r.title, r.sub]), [['hater never got an answer', 'kit, 16 November']]);
});

test('an update failed only when nothing went live after it', () => {
  const said = (...items) => failedNeeds(items, { today: T, own: false }).map((x) => x.card.title);
  const bad = deploy('Failed deploy on shop: New prices', 5);
  assert.equal(said(item('ship', shop, Y, bad)).length, 1);
  assert.deepEqual(said(item('ship', shop, T, deploy('Deploy on shop: Fixed', 9)), item('ship', shop, Y, bad)), []);
  assert.deepEqual(said(item('ship', shop, Y, bad, deploy('Deploy on shop: Fixed', 9))), []);
  assert.equal(said(item('ship', shop, Y, deploy('Deploy on shop: Before', 2), bad)).length, 1);
  assert.deepEqual(said(item('ship', shop, Y, bad, deploy('Deploy on shop: Who knows when'))), []);
  assert.deepEqual(said(item('ship', shop, '2026-12-01', bad)), []);
});

test('results are told about people, one or many, and only new people are new', () => {
  const says = (label, value, source = 'web', own = false) => { const w = resultWords({ label, value, source }, { name: 'Desk', own }); return [w.title, w.fresh, w.count]; };
  assert.deepEqual(says('New installs', 1, 'app'), ['1 new person installed Desk', true, true]);
  assert.deepEqual(says('Installs', 6, 'app', true), ['6 new people installed it', true, true]);
  assert.deepEqual(says('New accounts', 2), ['2 new people made an account', true, true]);
  assert.deepEqual(says('Went live', 1), ['1 person went live', false, true]);
  assert.deepEqual(says('Feedback', 3), ['Feedback: 3 people', false, true]);
  // GitHub counts files, not people.
  assert.deepEqual(says('Desktop downloads', 2, 'github'), ['Desk was downloaded twice', false, false]);
});

test('one figure is one person up to 60, and past that the card says how many each stands for', async () => {
  assert.deepEqual(crowd(60, { fresh: 60 }), { kind: 'people', n: 60, fresh: 60, pose: '', each: 1 });
  assert.deepEqual([crowd(61).n, crowd(61).each, crowd(604).n, crowd(604).each], [6, 10, 6, 100]);
  for (const n of [1, 59, 61, 599, 601, 99_999]) assert.ok(crowd(n).n >= 1 && crowd(n).n <= 60, String(n));
  const card = posts(await make({ items: [result(desk, Y, 'Sign-ups', 340)] }).home())[0];
  assert.deepEqual([card.title, card.text, card.art.n, card.art.each], ['340 new people signed up', 'They’re in yellow. Each figure stands for about 10 people.', 34, 10]);
});

test('at most 4 cards and 2 per product, people first, and what’s left is in the rows below', async () => {
  const link = item('link', shop, Y, { name: 'dock', value: 3, first: true, from: 'dock' });
  const items = [
    item('change', shop, Y, { what: 'Visits', up: true, value: 90, usual: 20 }),
    item('result', desk, Y, ...['Purchases', 'Sign-ups', 'Went live'].map((label, i) => ({ label, value: i + 1, source: 'web' }))),
    link, result(shop, Y, 'Sign-ups', 4), result(shop, '2026-12-26', 'Purchases', 1), result(desk, '2026-12-20', 'Sign-ups', 9),
  ];
  const got = await make({ items, stars: [['me/desk', 2], ['me/lab', 1]] }).home();
  assert.deepEqual(titles(got), ['4 new people signed up', '2 new people signed up', '3 people went live', 'You got 3 new stars']);
  assert.equal(posts(got).find((c) => c.id === 'stars').text, 'On GitHub, for Desk and Lab.');
  assert.deepEqual(rows(got, 'minute').map((r) => r.title), ['1 person bought something', '1 person bought something', '3 visits from your link dock', 'A busy day: 90 visits']);
  assert.deepEqual(rows(got, 'minute')[2].open, { link: { name: 'dock', site: 's2', product: 'Shop' } });
  assert.deepEqual(got.earlier.map((d) => [d.name, d.rows.map((r) => r.title)]), [['Sunday 20 December', ['9 new people signed up']]]);
  // Nothing is told twice.
  const ids = [...got.cards.flatMap((c) => [c.id, ...(c.rows || []).map((r) => r.id)]), ...got.earlier.flatMap((d) => d.rows.map((r) => r.id))];
  assert.equal(new Set(ids).size, ids.length);
});

test('stars on one repo are people; a site that is back says how long it was away', async () => {
  const uptime = async () => new Map([['s1', upAll], ['s2', { state: 'up', back: { misses: 6, for: 31 * 60_000 } }]]);
  const got = await make({ stars: [['me/desk', 1]], uptime }).home();
  assert.deepEqual(titles(got), ['Somebody gave you a star', 'shop.com was down. It’s back']);
  assert.equal(posts(got)[1].text, 'It didn’t answer 6 times, over 31 minutes.');
});

test('one product: the same shape, without the sites list and without its name in every title', async () => {
  const { home, asked } = make({ items: [result(desk, Y, 'Installs', 6, 'app'), result(shop, Y, 'Sign-ups', 1)] });
  const got = await home({ site: 's1' });
  assert.deepEqual([got.site, got.of, asked, got.top.text, got.top.more], ['s1', 'site:s1', ['site:s1'], 'yesterday.', 'It’s online.']);
  assert.deepEqual([titles(got), got.cards.some((c) => c.id === 'sites')], [['6 new people installed it'], false]);
  assert.deepEqual(got.products.map((p) => p.key), ['site:s1', 'site:s2', 'product:lab'], 'the owl still lists them all');
  const own = await home({ of: 'product:lab' });
  assert.deepEqual([own.top, own.site], [null, 'all']);
  await assert.rejects(home({ site: 'nope' }), ValidationError);
  await assert.rejects(home({ of: 'repo:me/unknown' }), ValidationError);
});

test('a shown repo has a Home of its own', async () => {
  const pull = { text: 'Fix', repo: 'me/kit', number: 4, by: 'ana', source: 'github' };
  const kit = { key: 'repo:me/kit', label: 'kit', site: '' };
  const { home } = make({ items: [item('pull', kit, Y, pull), result(desk, Y, 'Sign-ups', 1)], issues: [{ number: 1, repo: 3, created: Y }, { number: 2, created: Y }], store: { sites: async () => SITES, get: async () => ({ homeRepos: { 'me/kit': true } }) } });
  const got = await home({ of: 'repo:me/kit' });
  assert.deepEqual([titles(got), rows(got, 'needs')], [['ana has waited 1 day', '5 people gave kit a star'], []]);
  assert.deepEqual(rows(got, 'minute').map((r) => r.title), ['ana suggested a change on GitHub']);
});

test('a quiet day and an empty account still answer', async () => {
  const quiet = await make().home();
  assert.deepEqual([titles(quiet), quiet.end.title, quiet.earlier], [['A quiet day'], 'That’s everything', []]);
  const none = await createPhoneHome({ feed: { get: async () => ({ today: T, items: [], errors: [] }) }, calendar: {}, store: { sites: async () => [] } }).home();
  assert.deepEqual([none.top, titles(none), none.products, none.errors], [null, ['Nothing here yet'], [], []]);
});

test('the sample site’s days leave Home once something is yours', async () => {
  const sample = { id: 'demo', label: 'Demo site', demo: true };
  const item = { ...result(desk, Y, 'Sign-ups', 3), product: { key: 'site:demo', label: 'Demo site', site: 'demo', demo: true } };
  const with_ = (list) => createPhoneHome({ feed: { get: async () => ({ today: T, items: [item], errors: [] }) }, calendar: { metrics: async () => ({ days: [], errors: [] }) }, store: { sites: async () => [sample] }, products: { list: async () => list } }).home();
  assert.match(titles(await with_([])).join(), /signed up/);
  assert.deepEqual(titles(await with_([{ id: 'tabs', label: 'Tabs', siteId: '', extensionIds: ['ios-12345'] }])), ['Nothing here yet']);
});

test('one failing source is named and leaves the rest standing', async () => {
  const fail = (name) => async () => { throw new Error(`${name} broke`); };
  const got = await make({ items: [result(desk, Y, 'Sign-ups', 3)], uptime: fail('checks'), products: { list: fail('list') }, history: { status: () => { throw new Error('history broke'); } } }).home();
  assert.deepEqual(got.errors, ['Products: list broke', 'Visits: history broke', 'Uptime: checks broke']);
  assert.deepEqual([titles(got), got.top.value, got.top.more], [['3 new people signed up'], 25, '']);
  const dark = await make({ feed: { get: fail('feed') }, calendar: { metrics: fail('Google') } }).home();
  assert.deepEqual([dark.top, titles(dark), dark.errors.length], [null, ['Not everything is in yet'], 3]);
});

test('money that moved is a card near the top; what things cost to run is lower down', async () => {
  const money = { title: 'You made $84', when: 'last 7 days', text: '', under: [{ id: 'a', title: 'App Store', sub: 'Tabs', value: '$84', open: null }] };
  const at = async (more) => (await make({ items: [], feed: { get: async () => ({ today: T, items: [], errors: [], money: { ...money, ...more } }) } }).home()).cards.map((c) => c.id);
  assert.deepEqual((await at({})).slice(0, 2), ['today', 'money']);
  const low = await at({ weekly: true });
  assert.deepEqual([low.slice(0, 2), low.includes('money')], [['today', 'quiet'], true]);
});

test('today comes first, as far as it’s counted, and isn’t told again below', async () => {
  const visits = { s1: (d) => (d === T ? 9 : 20), s2: (d) => (d === T ? 0 : 5) };
  const items = [result(desk, T, 'Went live', 3), result(desk, T, 'New stars', 1, 'github'), result(desk, Y, 'Went live', 10), result(lab, T, 'Downloads', 48, 'github')];
  const got = await make({ visits, items }).home();
  assert.deepEqual([got.cards[0].id, got.cards[0].title], ['today', 'Today so far']);
  assert.deepEqual(rows(got, 'today').map((r) => [r.title, r.value, r.sub]), [['Desk', '9 visits', ''], ['3 people went live', '', 'Desk'], ['Lab was downloaded 48 times', '', '']]);
  assert.ok(titles(got).includes('10 people went live'), 'yesterday, a whole day, still has its card');
  assert.ok(!JSON.stringify([rows(got, 'minute'), got.earlier]).includes('48 times'));
  // What needs you is still above it, and a day nobody was counted on yet has no list.
  const down = await make({ visits, uptime: async () => new Map([['s1', upAll], ['s2', { state: 'down', misses: 3, for: 6e5 }]]) }).home();
  assert.deepEqual(down.cards.slice(0, 2).map((c) => c.need || c.id), [true, 'today']);
  assert.equal((await make({ visits: { s1: (d) => (d === T ? 0 : 20), s2: () => null } }).home()).cards.find((c) => c.id === 'today'), undefined);
  assert.deepEqual(rows(await make({ visits }).home({ site: 's1' }), 'today').map((r) => [r.title, r.value]), [['Visits', '9']]);
});

test('a site is up, down or unknown by its newest checks', async () => {
  const at = (minutes, ok, status = ok ? 200 : 500) => ({ at: NOW - minutes * 60_000, ok, status });
  assert.equal(uptimeOf([], NOW).state, 'unknown');
  assert.equal(uptimeOf([at(40, true)], NOW).state, 'unknown', 'an old check says nothing about now');
  assert.equal(uptimeOf([at(7, true), at(2, false)], NOW).state, 'unsure', 'one miss can be a blip');
  assert.deepEqual(uptimeOf([at(12, true), at(7, false), at(2, false)], NOW), { state: 'down', misses: 2, for: 7 * 60_000 });
  assert.equal(uptimeOf([at(3000, false), at(2, false)], NOW).for, null);
  assert.deepEqual(uptimeOf([at(60, false), at(55, false), at(2, true)], NOW).back, { misses: 2, for: 5 * 60_000 });

  const path = join(mkdtempSync(join(tmpdir(), 'home-')), 'vitals.db');
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE checks (host TEXT, at INTEGER, ok INTEGER, status INTEGER)');
  for (const host of ['desk.com', 'shop.com']) for (const m of [7, 2]) db.prepare('INSERT INTO checks VALUES (?, ?, 0, 0)').run(host, NOW - m * 60_000);
  const read = createUptime({ dbPath: () => path, now: () => NOW });
  assert.equal((await read(SITES)).size, 0, 'nothing answering at all is this computer being offline');
  db.prepare("UPDATE checks SET ok = 1, status = 200 WHERE host = 'desk.com'").run();
  db.close();
  assert.deepEqual([...await read(SITES)].map(([id, x]) => [id, x.state]), [['s1', 'up'], ['s2', 'down']]);
  assert.equal((await createUptime({ dbPath: () => '/nowhere/vitals.db' })(SITES)).size, 0);
});

test('a quote ends between two words, and the route passes on what was asked', async () => {
  assert.equal(firstWords('one two three', 8), 'one two…');
  assert.equal(firstWords('short'), 'short');
  const asked = [];
  const [[, path, handler]] = phoneHomeRoutes({ phoneHome: { home: async (o) => asked.push(o) } });
  assert.ok(path.test('/api/phone/home'));
  await handler({ query: new URLSearchParams('site=s1') });
  await handler({ query: new URLSearchParams('of=product:lab') });
  assert.deepEqual(asked, [{ site: 's1', of: undefined }, { site: 'all', of: 'product:lab' }]);
});

test('newcomers your own database counts are told beside the goals, with their own names', async () => {
  const label = (name, summary = 'sum') => ({ label: name, summary });
  assert.deepEqual(['New installs', 'Sign-ups', 'New users'].map((l) => countsNewcomers(label(l))), [true, true, true]);
  assert.deepEqual([label('Daily active installs', 'average'), label('Uninstalls with a reason'), label('New installs', 'latest'), label('Installs'), label('Feature uses')].map(countsNewcomers), [false, false, false, false, false]);

  const asked = [];
  const metrics = {
    list: async () => [{ id: 'n1', siteId: 's1', label: 'New installs', summary: 'sum' }, { id: 'n2', siteId: 's1', label: 'Daily active installs', summary: 'average' }, { id: 'n3', siteId: 's2', label: 'Sign-ups', summary: 'sum' }],
    run: async (m, _, { window }) => { asked.push(m.id); return { dates: window.dates, values: window.dates.map((d) => (d === Y ? 6 : d === T ? 3 : 4)) }; },
  };
  const items = [result(desk, Y, 'Extension installs', 1, 'app'), result(shop, Y, 'Sign-ups', 2)];
  const got = await make({ items, metrics }).home();
  assert.deepEqual(asked, ['n1']); // not the active ones, nor what a goal already tells
  assert.deepEqual(titles(got).slice(0, 3), ['6 new people installed Desk', '2 new people signed up', '1 new person installed the Desk extension']);
  assert.deepEqual([posts(got)[0].text, posts(got)[0].art.fresh, posts(got)[0].open], ['They’re in yellow. Usually it’s about 4 a day.', 6, { number: { site: 's1', metric: 'metric:n1' } }]);
  assert.ok(got.earlier.every((d, i, all) => !i || d.date < all[i - 1].date));
  const own = await make({ items, metrics }).home({ site: 's1' });
  assert.deepEqual(titles(own).slice(0, 2), ['6 new people installed it', '1 new person installed the extension']);

  const down = await make({ items, metrics: { ...metrics, run: async () => { throw new Error('No token'); } } }).home();
  assert.deepEqual([down.errors, titles(down)[1]], [['Desk New installs: No token'], '1 new person installed the Desk extension']);
});
