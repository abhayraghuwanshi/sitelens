// The words and pictures the phone's Home is made of (phone-home.mjs): days, counts, a card and a row.
import { aroundText } from '../shared/sitelens/news.js';
import { addDays, weekdayName } from './calendar.mjs';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const MINUTE = 60_000;

export const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
export const inWords = (n) => WORDS[n] || num(n);
export const some = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const people = (n) => some(n, 'person', 'people');
export const newPeople = (n) => some(n, 'new person', 'new people');
export const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${num(n)} times`);
export const big = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const listed = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] || '');

export const localDay = (at) => new Date(at).toLocaleDateString('en-CA');
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const fullDay = (date) => `${weekdayName(date)} ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
// 'today', 'yesterday', '24 December', and the year when it's another one.
export function dayName(date, today) {
  if (date === today) return 'today';
  if (date === addDays(today, -1)) return 'yesterday';
  return `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;
}
export const onDay = (date, today) => { const name = dayName(date, today); return /^\d/.test(name) ? `on ${name}` : name; };

// How long something lasted. No clock times: the hosted server doesn't know the reader's time zone.
export function lasting(ms) {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 90) return some(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 36 ? `about ${some(hours, 'hour')}` : `about ${some(Math.round(hours / 24), 'day')}`;
}

// The first words, cut between two of them.
export function firstWords(text, most = 90) {
  const said = String(text || '').replace(/\s+/g, ' ').trim();
  return said.length <= most ? said : `${said.slice(0, most + 1).replace(/\s+\S*$/, '').slice(0, most).replace(/[\s,.;:…]+$/, '')}…`;
}

export const usually = (n) => (n < 1 ? 'less than one a day' : `about ${num(n >= 10 ? Math.round(n) : n)} a day`);
// What went out around a day, without the word "deploy".
export const plainTie = (around) => { const said = aroundText(around).replace(/\ba deploy\b/g, 'an update').replace(/\bdeploys\b/g, 'updates'); return said && `${said}.`; };

/* --- pictures: one figure is one counted person --- */

const MOST = 60;
// Past 60, one figure stands for 10, 100… people, and the card's words say so (`eachText`).
export function crowd(n, { fresh = 0, pose = '' } = {}) {
  let each = 1;
  while (n / each > MOST) each *= 10;
  const figures = Math.round(n / each);
  return { kind: 'people', n: figures, fresh: Math.min(figures, Math.round(fresh / each)), pose, each };
}
export const eachText = (art) => (art?.each > 1 ? `Each figure stands for about ${num(art.each)} people.` : '');
export const thing = (name, extra = {}) => ({ kind: 'thing', thing: name, n: 1, fill: 0, dark: false, ...extra });

/* --- the contract's shapes --- */

// `product`: { key, label, site, host, demo }, as the feed names them.
export function post({ product = {}, name = product.label || '', ...rest }) {
  return {
    type: 'post', id: '', need: false, key: product.key || '', product: name, site: product.site || '', host: (product.site && product.host) || '', demo: Boolean(product.demo),
    logo: '', when: '', title: '', text: '', quote: '', under: [], size: 'small', art: null, open: null, act: null, ask: null, later: false, ...rest,
  };
}
export const line = (row) => ({ id: '', title: '', sub: '', value: '', need: false, open: null, ...row });
export const sentences = (...parts) => parts.filter(Boolean).join(' ');

const HOME = /^(site|product|repo):/;
export const openHome = (key, own) => (!own && HOME.test(key || '') ? { of: key } : null);
export const openUrl = (url) => (/^https?:\/\//i.test(url || '') ? { url } : null);
// What stays inside the app: a post you made, an issue or pull request with its comments, and
// anything else with what is known about it (`url` is its one way out).
export const openPost = (id) => (id ? { post: id } : null);
export const openItem = ({ repo, number, text = '', title = text, by = '' }) => (repo && number ? { item: { repo, number, title, by } } : null);
export const openThing = (thing) => ({ thing: { sub: '', text: '', rows: [], url: '', place: '', ...thing } });
// A repo without a product is part of everybody's.
export const openStars = ({ site, key = '' }) => openNumber(site || (key.startsWith('product:') ? key : 'all'), 'stars');
export const openNumber = (site, metric) => (site && metric ? { number: { site, metric } } : null);
