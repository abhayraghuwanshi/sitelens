// What anybody can see about an app: when it first came out, how many people use it, what they think
// of it, and its newest version. On Home the week it's added, on its own Home, and when there's no
// other news, so a product never starts out empty. The web's feed has the same news (feedApps).
import { daysBetween, crowd, dayName, eachText, inWords, num, onDay, openNumber, openStars, people, post, sentences, some } from './phone-home-words.mjs';
import { goalHandles } from './handles.mjs';
import { listingMetric } from './phone-public.mjs';
import { firstVersion, isoDay, STORES } from './cws.mjs';

const ROOM = 4; // posts on the web
const NEW = 7; // days after it's added that an app shows itself
const FRESH = 3;
const isNew = (x, today) => Boolean(x.history?.[0]) && daysBetween(x.history[0].date, today) < NEW;
const storeOf = (x) => STORES[x.store] || STORES.chrome;
// The App Store and the Chrome Web Store, but Firefox Add-ons.
const onStore = (x) => { const { label } = storeOf(x); return /store$/i.test(label) ? `on the ${label.replace(/^the /i, '')}` : `on ${label}`; };

// 'today', 'three days ago', 'about 5 months ago', 'about 2 years ago'.
export function longAgo(date, today) {
  const days = daysBetween(date, today);
  if (days < 1) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 60) return `${inWords(days)} days ago`;
  const months = Math.round(days / 30.44);
  return months < 24 ? `about ${inWords(months)} months ago` : `about ${inWords(Math.round(days / 365.25))} years ago`;
}

const versionsOf = (x) => {
  const last = x.history?.at(-1);
  if (x.versions?.length) return x.versions;
  const date = last?.out || isoDay(x.updated);
  return last?.version && date ? [{ version: last.version, date, notes: '' }] : [];
};

// Every version, for the sheet a card opens.
const sheet = (x, name, today) => ({ thing: {
  title: name, place: storeOf(x).label, url: storeOf(x).url(x.id, x.country),
  sub: x.released ? `First came out ${onDay(x.released, today)}` : '', text: '',
  rows: versionsOf(x).map((v) => ({ title: `Version ${v.version}`, sub: [dayName(v.date, today).replace(/^./, (c) => c.toUpperCase()), v.notes].filter(Boolean).join('. ') })),
} });

// One listing's cards, the most telling first. `name`: what its product is called.
export function listingCards(x, { product, name, today }) {
  const last = x.history?.at(-1) || {};
  const versions = versionsOf(x);
  const [newest] = versions;
  const begin = firstVersion(x);
  const card = (id, { figure = null, ...rest }, tells = []) => ({ tells, about: id, listing: x, figure, card: post({ id: `app:${x.id}:${id}`, product, ...rest }) });
  const number = openNumber(product.site || product.key, listingMetric([x]));
  const out = [];
  if (x.released) out.push(card('first', { when: longAgo(x.released, today), title: `${name} first came out ${onDay(x.released, today)}`, text: sentences(`It’s been ${onStore(x)} since then.`, versions.length > 1 && begin && `${newest.version} is the newest of ${versions.length} versions.`), open: sheet(x, name, today) }, [`cws-${x.id}-first`]));
  if (last.users > 0) {
    const art = crowd(last.users);
    out.push(card('users', { when: 'now', title: last.usersPlus ? `More than ${people(last.users)} use ${name}` : `${people(last.users)} ${last.users === 1 ? 'uses' : 'use'} ${name}`, text: sentences(`That’s what it says ${onStore(x)}.`, eachText(art)), size: 'big', art, open: number, figure: { value: `${num(last.users)}${last.usersPlus ? '+' : ''}`, label: last.users === 1 ? 'Person using it' : 'People using it' } }));
  }
  if (newest && newest !== begin) out.push(card('version', { when: dayName(newest.date, today), title: `Version ${newest.version} came out ${onDay(newest.date, today)}`, text: newest.notes ? '' : `It’s the newest one ${onStore(x)}.`, quote: newest.notes.length > 160 ? `${newest.notes.slice(0, 160).replace(/\s+\S*$/, '')}…` : newest.notes.replace(/\s+/g, ' '), open: sheet(x, name, today) }, [`cws-${x.id}-${newest.version}`]));
  if (last.ratings > 0 && Number.isFinite(last.rating)) {
    const art = crowd(last.ratings, { pose: 'star' });
    out.push(card('ratings', { when: 'now', title: `${people(last.ratings)} gave ${name} ${num(last.rating)} out of 5`, text: sentences(`Those are its ratings ${onStore(x)}.`, eachText(art)), art, open: number, figure: { value: num(last.rating), label: `Out of 5, from ${some(last.ratings, 'rating')}` } }));
  }
  return out;
}

export function starTotalCard(repos, { product, name }) {
  const mine = repos.filter((r) => r.stars > 0);
  if (!mine.length) return null;
  const n = mine.reduce((a, r) => a + r.stars, 0);
  const art = crowd(n, { pose: 'star' });
  const one = mine.length === 1;
  return { tells: [], about: 'stars', repos: mine, figure: { value: num(n), label: n === 1 ? 'Star' : 'Stars' }, card: post({ id: `stars:${product.key}`, product, logo: 'github', when: 'now', title: one ? `${people(n)} gave ${name} a star` : `${name} has ${some(n, 'star')}`, text: sentences('On GitHub.', one ? eachText(art) : art.each > 1 && `Each figure stands for about ${num(art.each)} stars.`), art, open: openStars(product) }) };
}

// apps: [{ product, listings, repos }]. `room`: how many cards there's place for. An app you just
// added has the most to say; the others say one thing each, products before loose repos.
// `told`: events that are news already, so no card repeats one.
export function storeCards(apps, { today, own, empty, starred, room, told = new Set() }) {
  const all = apps.flatMap(({ product, listings, repos }) => {
    const fresh = listings.some((x) => isNew(x, today));
    if (!own && !empty && !fresh) return [];
    const cards = listings.flatMap((x) => listingCards(x, { product, name: listings.length > 1 ? `${product.label} (${storeOf(x).label})` : product.label, today }));
    const stars = starred ? null : starTotalCard(repos || [], { product, name: product.label });
    const list = [...cards, ...(stars ? [stars] : [])].filter((x) => !x.tells.some((id) => told.has(id))).slice(0, own ? room : fresh ? FRESH : 1);
    return list.length ? [{ list, turn: fresh ? 0 : product.key.startsWith('repo:') ? 2 : 1 }] : [];
  });
  // One of each app before the second of any.
  const out = [];
  for (const turn of [0, 1, 2]) for (let i = 0; i < room; i += 1) for (const x of all) if (x.turn === turn && x.list[i]) out.push(x.list[i]);
  return out.slice(0, room);
}

// The same for the web's feed (feed.mjs), as posts on the day the app was added: a number, or a line
// with the store's words. One product with news of its own only has them while they're new, or while
// there's room.
export function feedApps(apps, { items, today, own, starred: known = false }) {
  const fresh = apps.some((a) => a.listings.some((x) => isNew(x, today)));
  const told = new Set(items.flatMap((x) => x.entries.map((e) => e.event).filter(Boolean)));
  const starred = known || items.some((x) => x.entries.some((e) => e.source === 'github' && /\bstars?\b/i.test(e.label || '')));
  const cards = storeCards(apps, { today, own, empty: !items.length, starred, told, room: own && !fresh ? Math.max(0, ROOM - items.length) : ROOM });
  const by = new Map(apps.map((a) => [a.product.key, a.product]));
  return cards.map(({ about, listing: x, repos, figure, card }) => ({
    id: card.id, about, product: by.get(card.key), when: card.when, title: card.title, quote: card.quote, figure, art: card.art, say: eachText(card.art),
    date: (x || apps.find((a) => a.product.key === card.key).listings[0])?.history?.[0]?.date || today,
    // Its words, without the ones about the phone's figures.
    text: figure ? '' : card.text,
    source: x ? 'app' : 'github',
    via: x ? goalHandles({ source: 'installs' }, [x.store || 'chrome']) : ['github'],
    link: x ? `#/extensions?item=${encodeURIComponent(x.id)}` : repos.length === 1 ? `#/github?repo=${encodeURIComponent(repos[0].name)}` : '#/github',
    url: x ? storeOf(x).url(x.id, x.country) : repos.length === 1 ? `https://github.com/${repos[0].name}` : '',
  }));
}

export const domainCard = (date, { product, today }) => post({ id: `domain:${product.key}`, product, when: longAgo(date, today), title: `${product.host} is ${age(date, today)}`, text: `Its name was registered ${onDay(date, today)}.` });
function age(date, today) {
  const days = daysBetween(date, today);
  return days < 1 ? 'new today' : days < 60 ? `${some(days, 'day')} old` : days < 730 ? `${Math.round(days / 30.44)} months old` : `${Math.round(days / 365.25)} years old`;
}
