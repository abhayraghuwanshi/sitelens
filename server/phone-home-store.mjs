// What anybody can see about an app: when it first came out, how many people use it, what they think
// of it, and its newest version. On Home the week it's added, on its own Home, and when there's no
// other news, so a product never starts out empty.
import { daysBetween, crowd, dayName, eachText, inWords, num, onDay, openNumber, openStars, people, post, sentences, some } from './phone-home-words.mjs';
import { listingMetric } from './phone-public.mjs';
import { firstVersion, isoDay, STORES } from './cws.mjs';

const NEW = 7; // days after it's added that an app shows itself
const FRESH = 3;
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
  const card = (id, rest, tells = []) => ({ tells, card: post({ id: `app:${x.id}:${id}`, product, ...rest }) });
  const number = openNumber(product.site || product.key, listingMetric([x]));
  const out = [];
  if (x.released) out.push(card('first', { when: longAgo(x.released, today), title: `${name} first came out ${onDay(x.released, today)}`, text: sentences(`It’s been ${onStore(x)} since then.`, versions.length > 1 && begin && `${newest.version} is the newest of ${versions.length} versions.`), open: sheet(x, name, today) }, [`cws-${x.id}-first`]));
  if (last.users > 0) {
    const art = crowd(last.users);
    out.push(card('users', { when: 'now', title: last.usersPlus ? `More than ${people(last.users)} use ${name}` : `${people(last.users)} ${last.users === 1 ? 'uses' : 'use'} ${name}`, text: sentences(`That’s what it says ${onStore(x)}.`, eachText(art)), size: 'big', art, open: number }));
  }
  if (newest && newest !== begin) out.push(card('version', { when: dayName(newest.date, today), title: `Version ${newest.version} came out ${onDay(newest.date, today)}`, text: newest.notes ? '' : `It’s the newest one ${onStore(x)}.`, quote: newest.notes.length > 160 ? `${newest.notes.slice(0, 160).replace(/\s+\S*$/, '')}…` : newest.notes.replace(/\s+/g, ' '), open: sheet(x, name, today) }, [`cws-${x.id}-${newest.version}`]));
  if (last.ratings > 0 && Number.isFinite(last.rating)) {
    const art = crowd(last.ratings, { pose: 'star' });
    out.push(card('ratings', { when: 'now', title: `${people(last.ratings)} gave ${name} ${num(last.rating)} out of 5`, text: sentences(`Those are its ratings ${onStore(x)}.`, eachText(art)), art, open: number }));
  }
  return out;
}

export function starTotalCard(repos, { product, name }) {
  const mine = repos.filter((r) => r.stars > 0);
  if (!mine.length) return null;
  const n = mine.reduce((a, r) => a + r.stars, 0);
  const art = crowd(n, { pose: 'star' });
  const one = mine.length === 1;
  return { tells: [], card: post({ id: `stars:${product.key}`, product, logo: 'github', when: 'now', title: one ? `${people(n)} gave ${name} a star` : `${name} has ${some(n, 'star')}`, text: sentences('On GitHub.', one ? eachText(art) : art.each > 1 && `Each figure stands for about ${num(art.each)} stars.`), art, open: openStars(product) }) };
}

// apps: [{ product, listings, repos }]. `room`: how many cards there's place for. An app you just
// added has the most to say; the others say one thing each, products before loose repos.
export function storeCards(apps, { today, own, empty, starred, room }) {
  const all = apps.flatMap(({ product, listings, repos }) => {
    const fresh = listings.some((x) => x.history?.[0] && daysBetween(x.history[0].date, today) < NEW);
    if (!own && !empty && !fresh) return [];
    const cards = listings.flatMap((x) => listingCards(x, { product, name: listings.length > 1 ? `${product.label} (${storeOf(x).label})` : product.label, today }));
    const stars = starred ? null : starTotalCard(repos || [], { product, name: product.label });
    const list = [...cards, ...(stars ? [stars] : [])].slice(0, own ? room : fresh ? FRESH : 1);
    return list.length ? [{ list, turn: fresh ? 0 : product.key.startsWith('repo:') ? 2 : 1 }] : [];
  });
  // One of each app before the second of any.
  const out = [];
  for (const turn of [0, 1, 2]) for (let i = 0; i < room; i += 1) for (const x of all) if (x.turn === turn && x.list[i]) out.push(x.list[i]);
  return out.slice(0, room);
}

export const domainCard = (date, { product, today }) => post({ id: `domain:${product.key}`, product, when: longAgo(date, today), title: `${product.host} is ${age(date, today)}`, text: `Its name was registered ${onDay(date, today)}.` });
function age(date, today) {
  const days = daysBetween(date, today);
  return days < 1 ? 'new today' : days < 60 ? `${some(days, 'day')} old` : days < 730 ? `${Math.round(days / 30.44)} months old` : `${Math.round(days / 365.25)} years old`;
}
