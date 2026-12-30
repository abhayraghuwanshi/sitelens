// What's going on in a database, told in order: what's wrong or running out, the people and numbers
// your own queries count in it, how full it is and what it costs. Databases.jsx only draws this.
import { coins, moneyText } from '../shared/sitelens/money.js';
import { countsNewcomers } from './phone-home-numbers.mjs';
import { big, crowd, dayName, num, onDay, sentences, some, thing } from './phone-home-words.mjs';
import { addDays } from './calendar.mjs';
import { UNKNOWN, against, busiest, drawing, spanOf, sum } from './story-words.mjs';

const [KB, MB, GB] = [1024, 1024 ** 2, 1024 ** 3];
const TIGHT = 0.8; // the share the alerts warn at, unless changed
export const size = (b) => (b >= GB ? `${num(b / GB)} GB` : b >= MB ? `${b < 10 * MB ? num(b / MB) : num(Math.round(b / MB))} MB` : b > 0 ? `${Math.max(1, Math.round(b / KB))} KB` : '0 MB');
const show = (n, v = n.value) => (n.unit === 'bytes' ? size(v) : num(v));
const used = (n) => (n?.of ? n.value / n.of : 0);
const percent = (n) => (used(n) > 0 && used(n) < 0.01 ? '1%' : `${Math.floor(used(n) * 100)}%`);
const lower = (label) => (/^.[^a-z]/.test(label) && !/^. /.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));

const TROUBLE = { paused: 'is paused', spent: 'has used up its commands', down: 'isn’t answering', locked: 'won’t let Kauzl in', error: 'couldn’t be checked' };
const LIMIT = { size: 'its space', commands: 'its commands', egress: 'the data it can send out', files: 'its space for files', requests: 'its requests', users: 'its users', active: 'its active users', connections: 'its connections' };
const jar = (n) => ({ art: thing('jar', { fill: Math.min(1, used(n)) }), say: '' });
const line = (label, days, more = {}) => (days?.filter(Number.isFinite).length > 2 ? { label, days, whole: false, ...more } : null);

/* --- how full it is --- */

// "At this pace it's full in about 5 months", once a week of days says there is one.
function pace(n) {
  const known = (n.days || []).map((v, i) => [i, v]).filter(([, v]) => Number.isFinite(v));
  if (!n.of || known.length < 7) return '';
  const [[a, first], [b, last]] = [known[0], known.at(-1)];
  const perDay = (last - first) / (b - a);
  const days = perDay > 0 ? (n.of - n.value) / perDay : Infinity;
  if (days > 730) return '';
  return `At this pace it’s full in about ${days < 14 ? some(Math.max(1, Math.round(days)), 'day') : days < 60 ? some(Math.round(days / 7), 'week') : some(Math.round(days / 30), 'month')}.`;
}

function grew(n, dates, today) {
  const at = (n.days || []).findIndex(Number.isFinite);
  const more = at >= 0 ? n.value - n.days[at] : 0;
  return at >= 0 && Math.abs(more) >= KB && dates[at] !== today ? `That’s ${size(Math.abs(more))} ${more > 0 ? 'more' : 'less'} than ${onDay(dates[at], today)}.` : '';
}

function space(n, name, dates, today) {
  const graph = line('How much it holds', n.days, { whole: true, bytes: true });
  return n.of
    ? { key: 'size', title: `${percent(n)} of the space in ${name} is used`, text: sentences(`${size(n.value)} of ${size(n.of)}.`, grew(n, dates, today), pace(n)), ...jar(n), graph }
    : { key: 'size', title: `${size(n.value)} is stored in ${name}`, text: grew(n, dates, today), art: null, say: '', graph };
}

// A limit it's close to, other than its space.
const tightOne = (n, name) => ({ key: n.key, title: `${percent(n)} of ${LIMIT[n.key] || lower(n.label)} ${/s$/.test(LIMIT[n.key] || '') ? 'are' : 'is'} used in ${name}`, text: `${show(n)} of ${show(n, n.of)}${n.meta ? `, ${n.meta}` : ''}. ${used(n) >= 1 ? 'It may stop working until the limit starts again.' : 'Past that it may stop working.'}`, ...jar(n), graph: line(n.caption, n.days, { bytes: n.unit === 'bytes' }) });

// It lost half of what it held from one day to the next: worth a look, whoever did it.
function shrank(n, name, dates, today) {
  const days = n?.days || [];
  const at = days.findLastIndex((v, i) => i > 0 && days[i - 1] >= 100 * KB && Number.isFinite(v) && v < days[i - 1] / 2);
  return at < 0 ? null : { key: 'shrank', title: `${name} got much smaller ${onDay(dates[at], today)}`, text: `It went from ${size(days[at - 1])} to ${size(days[at])}. If you didn’t clear anything out, check that nothing was deleted.`, art: null, say: '', graph: null };
}

/* --- the people and numbers in it --- */

// The accounts it keeps itself (Supabase).
function accounts(n, name, range, today) {
  const fresh = sum(n.days || []);
  const every = crowd(n.value, { fresh });
  const title = fresh ? `${some(fresh, 'new person', 'new people')} in ${name} in the last ${spanOf(range)}` : `${some(n.value, 'person', 'people')} have an account in ${name}`;
  return { key: 'users', people: true, title: title.replace(/^1 person have/, '1 person has'), text: fresh ? sentences(`That makes ${num(n.value)}.`, busiest(n.days, range.dates, today)) : `Nobody new in the last ${spanOf(range)}.`, ...drawing(every.fresh || !fresh ? every : crowd(fresh, { fresh })), graph: fresh ? line('New people each day', n.days) : null };
}

// A number one of your queries counts (timeline-jobs.mjs): what happened added up, or how it stands.
function counted(job, range, today, notes) {
  const days = range.dates.map((d) => (job.counts && d > job.whole ? null : job.points[d] ?? null));
  const known = days.filter(Number.isFinite);
  if (!known.length) return null;
  const n = job.counts ? sum(known) : known.at(-1);
  // The same days one period earlier, when all of them were counted.
  const past = range.dates.filter((_, i) => days[i] !== null).map((d) => job.points[addDays(d, -range.dates.length)]);
  const before = job.counts && past.every(Number.isFinite) ? sum(past) : NaN;
  const about = notes && (notes.get(job.siteId) || []);
  const isPeople = job.counts && !job.currency && countsNewcomers(job);
  const said = (v) => (job.currency ? moneyText(v, job.currency) : num(v));
  const value = job.currency && job.counts ? `${said(n)} from` : said(n);
  const first = days.findIndex(Number.isFinite);
  const since = first > 0 && job.counts ? `since ${dayName(range.dates[first], today)}` : '';
  return {
    key: `job:${job.id}`, job: job.id, site: job.siteId, people: isPeople, n: job.currency ? 0 : n,
    title: job.counts ? `${value} ${lower(job.label)} ${since || `in the last ${spanOf(range)}`}` : `${value} ${lower(job.label)} right now`,
    text: job.counts ? sentences(against(n, before, `in the ${spanOf(range)} before`, said), !job.currency && busiest(days, range.dates, today, about, false)) : against(n, known[0], onDay(range.dates[first], today), said),
    ...(isPeople && n > 0 ? drawing(crowd(n, { fresh: n })) : (job.currency && coins(n, job.currency)) || { art: null, say: '' }),
    graph: line(`${job.label}${job.counts ? ' each day' : ''}`, days, { whole: !job.counts, ...(job.currency ? { currency: job.currency } : {}) }),
  };
}

function bill(cost, platform, today) {
  if (!cost || !(cost.amount > 0)) return null;
  return { key: 'cost', title: `${moneyText(cost.amount, cost.currency)} ${cost.kind === 'invoice' ? 'went to' : 'to pay'} ${platform}`, text: cost.kind === 'invoice' ? `The invoice of ${dayName(cost.day, today)}.` : 'This month so far.', ...(coins(cost.amount, cost.currency) || { art: null, say: '' }), graph: null };
}

/* --- all of it --- */

// db: a page from databases.mjs. jobs: the numbers read from it. notes: site → what its product put out.
export function databaseStory(db, { jobs = [], range, today, notes = null }) {
  const by = Object.fromEntries(db.numbers.map((n) => [n.key, n]));
  const { name } = db;
  const wrong = TROUBLE[db.state.key];
  const since = wrong && db.state.since ? new Date(db.state.since).toISOString().slice(0, 10) : '';
  const tight = db.numbers.filter((n) => used(n) >= TIGHT).sort((a, b) => used(b) - used(a));
  const mine = [by.users?.value > 0 && accounts(by.users, name, range, today), ...jobs.map((j) => counted(j, range, today, notes))].filter(Boolean).sort((a, b) => b.people - a.people);
  const full = by.size && space(by.size, name, range.dates, today);
  // With room to spare and something better to say, its space is only a line at the side.
  const roomy = full && mine.length > 0 && used(by.size) < .5;
  const parts = [
    wrong && { key: 'wrong', title: `${name} ${wrong}`, text: sentences(db.state.message, since && since !== today && `It’s been so since ${dayName(since, today)}.`), fix: ['locked', 'error', 'down'].includes(db.state.key), art: ['locked', 'error'].includes(db.state.key) ? thing('plug') : thing('drum', { dark: true }), say: '', graph: null },
    ...tight.map((n) => (n.key === 'size' ? full : tightOne(n, name))),
    shrank(by.size, name, range.dates, today),
    ...mine,
    full && !tight.includes(by.size) && !roomy && full,
    bill(db.cost, db.platform, today),
  ].filter(Boolean);
  const [head = { key: 'none', title: `${name} answers`, text: 'It shared no numbers.', art: null, say: '', graph: null }, ...rest] = parts;
  const tables = db.tables.map((t) => ({ name: t.name, value: t.bytes, show: size(t.bytes), note: Number.isFinite(t.rows) ? some(t.rows, 'row') : '' }));
  const others = db.numbers.filter((n) => !['size', 'users', 'tables'].includes(n.key) && !tight.includes(n)).map((n) => ({ name: n.label, value: n.value, show: show(n), note: n.of ? `${percent(n)} of ${show(n, n.of)}` : n.meta || '' }));
  const canAsk = db.key !== 'upstash';
  return {
    id: db.item, brand: db.key, name, place: [db.key === 'sqlite' ? 'A database file' : db.platform, db.plan && `${db.plan} plan`].filter(Boolean).join(', '), wrong: Boolean(wrong), sites: db.sites,
    head, parts: rest.map((p) => ({ ...p, title: p.title.replace(`the space in ${name}`, 'its space').replace(` in ${name}`, p.key === 'size' ? ' in it' : '').replace(/ in the last .*/, ''), text: p.text.replace(` ${UNKNOWN}`, '') })),
    from: [tables.length && { key: 'tables', title: tables.length > 1 ? `${big(tables[0].name)} is its biggest table` : `${big(tables[0].name)} is its only big table`, rows: tables }, others.length && { key: 'others', title: 'What else it says', rows: others }].filter(Boolean),
    notes: [roomy && (by.size.of ? `It uses ${size(by.size.value)} of ${size(by.size.of)}.` : `It holds ${size(by.size.value)}.`), by.tables?.value > 0 && `It has ${some(by.tables.value, 'table')}.`, db.cost?.note, ...db.notes].filter(Boolean),
    canAsk: canAsk && !wrong, askPeople: canAsk && !wrong && !mine.length,
    account: db.canAccount && !db.account ? { act: db.key === 'upstash' ? 'Add your Upstash account key' : 'Add a Supabase access token', text: db.key === 'upstash' ? 'Then this shows the commands used this month and your plan’s limits.' : 'Then this shows the data sent out, invoices and your plan’s limits.' } : null,
  };
}
