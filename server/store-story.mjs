// What's going on with an app or extension in its store, told in order: how many people came, against
// before; how they got there; what they think of it; what you shipped and what the days after it
// looked like. In the feed's own words and pictures. The Stores page only draws this (StoreStory.jsx).
import { countryName } from '../shared/sitelens/site.js';
import { coins, moneyText } from '../shared/sitelens/money.js';
import { addDays } from './calendar.mjs';
import { isoDay, STORES } from './cws.mjs';
import { big, crowd, dayName, num, onDay, people, sentences, some, times } from './phone-home-words.mjs';
import { against, busiest, drawing, most, posted, share, spanOf, sum } from './story-words.mjs';

const isApp = (x) => x.store === 'appstore';

// What each store means by "users".
const COUNTS = {
  chrome: 'The Chrome Web Store counts everyone who had it on in the past week.',
  edge: 'Edge Add-ons counts everyone who has it installed.',
  firefox: 'Firefox Add-ons counts how many use it on a usual day.',
};

// "the United States", as a sentence has it.
const inWords = (code) => countryName(code).replace(/^(?=United |Netherlands|Philippines|Bahamas|Maldives|Czech Rep|Dominican Rep)/, 'the ');

/* --- the start: how many people --- */

// People who came in the period: downloads of an app, installs of an extension.
function came({ n, verb, before, days, range, name, today, notes, extra = '' }) {
  const span = spanOf(range);
  // A store's last days aren't in yet, and `before` is the same days of the period before.
  const then = range.dates.length <= 7 && days.some((d) => d === null) ? `at this point in the ${span} before` : `in the ${span} before`;
  if (!n) return { title: `Nobody ${verb} ${name} in the last ${span}`, text: sentences(before > 0 && `${big(people(before))} did in the ${span} before.`, extra), art: null, say: '' };
  return {
    title: `${people(n)} ${verb} ${name} in the last ${span}`,
    text: sentences(before === 0 ? `Nobody did in the ${span} before.` : against(n, before, then), busiest(days, range.dates, today, notes, true, `${verb} it`), extra),
    ...drawing(crowd(n)),
  };
}

// People who have it now, as its store says.
function using(x, { range, name, today }) {
  const last = x.history.at(-1);
  const from = [...x.history].reverse().find((p) => p.date < range.start) || x.history.find((p) => p.date >= range.start);
  const moved = from && from !== last && Number.isFinite(from.users);
  const n = last.users;
  return {
    title: last.usersPlus ? `More than ${people(n)} use ${name}` : `${people(n)} ${n === 1 ? 'uses' : 'use'} ${name}`,
    text: sentences(moved ? against(n, from.users, onDay(from.date, today)) : `Kauzl started counting ${onDay(x.history[0].date, today)}, so it can’t say yet if that’s going up.`, COUNTS[x.store || 'chrome']),
    ...drawing(crowd(n)),
  };
}

/* --- what they think --- */

function rated(x, { range, name, today }) {
  const last = x.history?.at(-1);
  if (!(last?.ratings > 0) || !Number.isFinite(last.rating)) return { title: `Nobody has rated ${name} yet`, text: '', art: null, say: '' };
  const from = [...x.history].reverse().find((p) => p.date < range.start && p.ratings >= 0) || x.history[0];
  const more = last.ratings - (from.ratings || 0);
  const was = Number.isFinite(from.rating) && num(from.rating) !== num(last.rating) ? `It was ${num(from.rating)} then.` : '';
  return {
    title: `${num(last.rating)} out of 5 from ${people(last.ratings)}`,
    text: sentences(from !== last && more > 0 && `${big(some(more, 'new rating'))} since ${dayName(from.date, today)}.`, from !== last && was, isApp(x) && `Those are the ratings from ${inWords(x.country || 'us')}.`),
    ...drawing(crowd(last.ratings, { pose: 'star', fresh: from !== last ? Math.max(0, more) : 0 })),
  };
}

/* --- what you shipped --- */

const WEEK = 7;
// The week from a version's day on beside the week before it. It says what happened, not why.
function weekAfter(date, { days, dates, verb, notes }) {
  const at = dates.indexOf(date);
  if (at < WEEK) return '';
  const [before, after] = [days.slice(at - WEEK, at), days.slice(at, at + WEEK)];
  if (after.length < WEEK || ![...before, ...after].every(Number.isFinite)) return '';
  return `${big(people(sum(after)))} ${verb} it in the week after, ${num(sum(before))} in the week before.${notes ? ` ${posted(date, notes)}`.trimEnd() : ''}`;
}

function versionsOf(x) {
  if (x.versions?.length) return x.versions;
  // A store that keeps no list: the versions Kauzl saw go by, and the one that's out.
  const seen = new Map();
  for (const p of x.history || []) if (p.version && !seen.has(p.version)) seen.set(p.version, p.out || (p === x.history[0] ? '' : p.date));
  if (x.version && isoDay(x.updated)) seen.set(x.version, isoDay(x.updated));
  return [...seen].filter(([, date]) => date).map(([version, date]) => ({ version, date, notes: '' })).sort((a, b) => (a.date < b.date ? 1 : -1));
}

const shipped = (x, { today, daily }) => versionsOf(x).map((v) => ({ version: v.version, when: big(dayName(v.date, today)), date: v.date, notes: v.notes || '', after: daily ? weekAfter(v.date, daily) : '' }));

/* --- how they got there --- */

const SOURCE = { '(direct)': 'A link or typed address', '(not set)': 'Not known', google: 'Google', bing: 'Bing', 'chatgpt.com': 'ChatGPT', 't.co': 'X', 'news.ycombinator.com': 'Hacker News', 'github.com': 'GitHub', '(internal)': 'Inside the store', 'chromewebstore.google.com': 'Inside the store' };

function places(countries, total, field) {
  const rows = countries.filter((c) => c[field] > 0).map((c) => ({ name: countryName(c.country), said: inWords(c.country), value: c[field], note: share(c[field], total) }));
  return rows.length ? { key: 'countries', title: most(rows, total, (n) => `All ${field} are from ${n}`, (n) => `Most ${field} are from ${n}`, (n) => `${big(n)} has the most ${field}`), rows: rows.map(({ said, ...r }) => r) } : null;
}

function sources(g) {
  const rows = g.sources.filter((s) => s.installs > 0).map((s) => ({ name: SOURCE[s.source] || s.source, value: s.installs, show: `${num(s.installs)} installed`, note: s.visitors ? `${num(s.visitors)} looked` : '' }));
  const place = (n) => (n === SOURCE['(direct)'] ? 'a link or typed address' : n === 'Inside the store' ? 'the store itself' : n);
  return rows.length ? { key: 'sources', title: most(rows, g.totals.installs, (n) => `All of them came from ${place(n)}`, (n) => `Most came from ${place(n)}`, (n) => `${big(place(n))} brought the most`), rows } : null;
}

// Out of the people who opened the store page, how many took it.
function looked(g) {
  const { visitors, installers } = g.totals;
  if (!visitors) return null;
  const ten = Math.round((10 * installers) / visitors);
  return {
    title: `${people(visitors)} opened its store page`,
    text: !installers ? 'None of them installed it.' : `${big(num(installers))} of them installed it${ten >= 1 && installers < visitors ? `, about ${ten} in 10` : ''}.`,
  };
}

/* --- what Kauzl can't see yet --- */

const DASHBOARD = 'https://chrome.google.com/webstore/devconsole';
function askApp(app) {
  if (app.status === 'off') return { title: 'See how many people download it', text: 'Apple shows that only to you. Connect App Store Connect, and the past year comes in too.', act: 'Connect App Store', href: '#/account?i=appstore' };
  if (app.status === 'error') return { title: 'Kauzl can’t read your downloads', text: app.error, act: 'Check the key', href: '#/account?i=appstore' };
  if (app.status === 'waiting') return { title: app.syncing ? 'Your downloads are coming in' : 'No downloads to show yet', text: app.syncing ? 'Kauzl is reading the past year from Apple. It takes about a minute.' : 'Apple publishes each day’s numbers the day after.', again: true };
  if (app.error) return { title: 'New days have stopped coming in', text: app.error, act: 'Check the key', href: '#/account?i=appstore' };
  if (!app.seen) return { title: 'This app isn’t in your Apple reports', text: 'If people have downloaded it, the key belongs to another developer account.', act: 'Check the key', href: '#/account?i=appstore' };
  return null;
}

// `error`: why the installs couldn't be read. `login`: the Google sign-in that reads them.
export function askInstalls(error, login = {}) {
  const title = 'See who finds and installs it';
  if (error.kind === 'needs-listing-ga') return { title, text: 'Chrome counts it only once you turn that on: open the dashboard, pick your extension, then Store listing, then Google Analytics. It counts from that day on.', act: 'Open the dashboard', href: DASHBOARD };
  if (error.kind === 'permission' || error.kind === 'installs-auth') {
    if (login.email && !login.broken) return { title, text: `${login.email} can’t open this extension’s numbers. Sign in with the Google account that publishes it.`, act: login.available ? 'Sign in with Google' : '', href: '/auth/google?for=installs' };
    return { title: login.broken ? 'Sign in again to see who installs it' : title, text: 'Google shows that only to the account that publishes the extension. Kauzl uses this sign-in for nothing else.', act: login.available ? 'Sign in with Google' : '', href: '/auth/google?for=installs' };
  }
  if (error.kind === 'auth') return { title, text: 'Connect Google first, and the installs come in here.', act: 'Connect Google', href: '#/account?i=google' };
  return { title: 'Kauzl couldn’t read the installs', text: sentences(error.message, error.hint), again: true };
}

/* --- all of it --- */

// x: a saved listing. app: its downloads (app-store.mjs view), for an App Store app. installs: what its
// store page's Analytics says (cws-ga.mjs), or installsError. Without either only what's public is told.
export function storeStory(x, { range, today, app = null, installs = null, installsError = null, login = {}, notes = null }) {
  const store = STORES[x.store] || STORES.chrome;
  const name = x.label || x.title || x.id;
  const last = x.history?.at(-1) || {};
  const at = { range, name, today, notes };
  const ready = app?.status === 'ready';
  const daily = ready ? { days: app.days, dates: range.dates, verb: 'downloaded', notes } : installs ? { days: installs.series.installs, dates: range.dates, verb: 'installed', notes } : null;
  const inUse = last.users > 0;
  const rating = rated(x, at);

  let head;
  if (ready) head = came({ ...at, n: app.downloads, verb: 'downloaded', before: app.previous, days: app.days, extra: app.through && (range.dates.length <= 7 || app.through < addDays(today, -2)) ? `Apple’s numbers go up to ${dayName(app.through, today)}.` : '' });
  else if (inUse) head = using(x, at);
  else if (rating.art) head = { ...rating, title: `${rating.title} who rated ${name}` };
  else head = { title: `${name} is in the ${store.label.replace(/^the /i, '')}`, text: rating.title.replace(name, 'it').replace(/^(.*)$/, '$1.'), art: null, say: '' };
  const byRating = !ready && !inUse;

  // The graph under it: who came each day, or who has it.
  const seen = new Map((x.history || []).map((p) => [p.date, p.users]));
  const days = ready ? app.days : range.dates.map((d) => seen.get(d) ?? null);
  const drawn = (ready || inUse) && days.filter(Number.isFinite).length > 1;
  const graph = drawn ? { label: ready ? 'New downloads each day' : 'People using it', days, whole: !ready } : null;

  const main = ready && app.proceeds[0];
  const money = main && main.amount > 0 ? { title: `${app.proceeds.map((p) => moneyText(p.amount, p.currency)).join(' and ')} came to you`, text: `In the last ${spanOf(range)}, after Apple’s share.`, ...(coins(main.amount, main.currency) || { art: null, say: '' }) } : null;

  const got = installs && inUse ? came({ ...at, name: 'it', n: installs.totals.installers || installs.totals.installs, verb: 'installed', before: null, days: installs.series.installs }) : null;
  return {
    id: x.id, store: x.store || 'chrome', name, icon: x.icon || '', place: store.label, url: store.url(x.id, x.country),
    head: { ...head, byRating }, graph,
    wait: !drawn && inUse && !ready ? 'Kauzl looks once a day, so a line of the days starts here tomorrow.' : '',
    // Who opened its page and took it; how the days went comes after that, once.
    came: installs ? { ...(looked(installs) || got), ...(looked(installs) && got ? { text: sentences(looked(installs).text, got.art && got.text) } : {}), days: got ? installs.series.installs : null } : null,
    from: (ready ? [places(app.countries, app.downloads, 'downloads')] : installs ? [sources(installs), places(installs.countries, installs.totals.installs, 'installs')] : []).filter(Boolean),
    money,
    rating: byRating ? null : rating,
    versions: shipped(x, { today, daily }),
    updates: ready && app.updates > 0 ? `People updated it ${times(app.updates)} in the last ${spanOf(range)}.` : '',
    out: x.released ? `First came out ${onDay(x.released, today)}` : '',
    ask: app ? askApp(app) : installsError ? askInstalls(installsError, login) : null,
  };
}
