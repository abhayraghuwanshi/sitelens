// What happened, for the phone's Home: the feed's items (feed.mjs) told about people, as cards, as the
// small rows under "If you have a minute", and as the plain rows of earlier days.
import { claudeFigures, inUnit, labelsOf, leadOf, plainBlocks, wasText } from '../shared/sitelens/claude-post.js';
import { coins } from '../shared/sitelens/money.js';
import { brandOf, isFrom } from '../shared/sitelens/news.js';
import { BRAND_NAMES } from '../shared/brand-marks.js';
import { tidyDeploy } from '../shared/sitelens/deploy.js';
import { addDays } from './calendar.mjs';
import { claudeThing } from './claude-post.mjs';
import { gitCard, postNews } from './phone-home-activity.mjs';
import { newsRow } from './phone-news.mjs';
import { resultWords } from './phone-home-results.mjs';
import { big, crowd, dayName, eachText, firstWords, fullDay, inWords, lasting, line, listed, num, openHome, openItem, openNumber, openPost, openStars, openThing, openUrl, plainTie, post, sentences, some, times, usually } from './phone-home-words.mjs';

const CARDS = 4;
const PER_PRODUCT = 2;
const POSTS = 2; // posts with something new under them
const ROWS = 4;
const BY_CLAUDE = 2; // of Claude's posts, from today and yesterday; one when your own post has news
const NUMBERS = 4; // rows of numbers in one of them
const EARLIER = 14;
const RECENT = 2; // days back a card may be about
const MINUTE = 3; // days back a small row may be about

const isStar = (b) => b.kind === 'result' && b.entries[0].source === 'github' && /\bstars?\b/i.test(b.entries[0].label);
const isDownload = (b) => b.kind === 'result' && b.entries[0].source === 'github' && /\bdownloads?\b/i.test(b.entries[0].label);
const goalOf = (b) => (b.kind === 'result' ? `${b.product.key}:${b.entries[0].label}` : b.id);
const live = (e) => !/^Failed /.test(e.text || '');

// One thing each: a product's sign-ups and installs of one day are two, and so are two links or two questions.
export const bitsOf = (items) => items.flatMap((x) => (['result', 'link', 'issue'].includes(x.kind)
  ? x.entries.map((e, i) => ({ ...x, id: `${x.id}:${e.label || e.name || e.number || i}`, item: x.id, entries: [e] }))
  : [{ ...x, item: x.id }]));

const where = (e) => BRAND_NAMES[brandOf([e])] || '';
const cleanTalk = (b) => newsRow(b).title;
const onWeb = (url) => openUrl(url)?.url || '';
const postOf = (e) => (/^post:/.test(e.event || '') ? e.event.slice(5) : '');

/* --- one row, the same words wherever it stands --- */

function told(b, { own, login = '' }) {
  const [e] = b.entries;
  const n = b.entries.length;
  const { label } = b.product;
  const base = newsRow(b);
  if (b.kind === 'result') return { title: isStar(b) ? some(e.value, 'new star') : resultWords(e, { name: label, own }).title, open: isStar(b) ? openStars(b.product) : b.product.demo && !e.metric ? null : openNumber(base.site, e.metric || base.metric) };
  if (b.kind === 'link') return { title: `${some(e.value, 'visit')} from your link ${e.name}`, open: base.site ? { link: { name: e.name, site: base.site, product: label } } : null };
  if (b.kind === 'change') return { title: changeTitle(b, own), more: `${e.up ? 'More' : 'Fewer'} than usual`, open: openNumber(base.site, base.metric) };
  if (b.kind === 'ship') {
    const went = b.entries.filter(live);
    const out = went.filter((x) => x.type !== 'deploy').length;
    if (!went.length) return { title: own ? 'An update didn’t go live' : `An update to ${label} didn’t go live`, open: openUrl(base.url) };
    const more = went.length === 1 ? firstWords(tidyDeploy(went[0].text).text) : '';
    if (out) {
      const it = went.find((x) => x.type !== 'deploy');
      const title = it.first ? `${own ? 'It' : label} first came out` : own ? 'A new version came out' : `A new version of ${label} came out`;
      return { title, more: it.first ? '' : more, open: openThing({ title: tidyDeploy(it.text).text || it.text, sub: big(fullDay(b.date)), text: it.notes || '', url: onWeb(it.url), place: it.place || where(it) }) };
    }
    return { title: `${own ? 'Updated' : `${label} was updated`}${went.length > 1 ? ` ${times(went.length)}` : ''}`, more };
  }
  const you = Boolean(login) && e.by?.toLowerCase() === login.toLowerCase();
  if (b.kind === 'issue') return { title: `${you ? 'You' : e.by || 'Somebody'} wrote on GitHub`, more: e.text && `“${firstWords(e.text)}”`, open: openItem(e) };
  if (b.kind === 'pull') return { title: n > 1 ? `${num(n)} changes were suggested on GitHub` : `${you ? 'You' : e.by || 'Somebody'} suggested a change on GitHub`, more: n > 1 ? '' : e.text && `“${firstWords(e.text)}”`, open: n > 1 ? openThing({ title: `${num(n)} changes were suggested`, sub: `${b.entries[0].repo}, ${fullDay(b.date)}`, rows: b.entries.map((x) => ({ title: x.text || `Number ${x.number}`, sub: x.by || '' })), url: onWeb(base.url), place: 'GitHub' }) : openItem(e) };
  if (b.kind === 'talk') {
    const place = where(e);
    const mine = e.type === 'post';
    return { title: `${mine ? 'You posted' : 'Somebody mentioned you'}${place ? ` on ${place}` : ''}${n > 1 ? `, and ${inWords(n - 1)} more` : ''}`, more: `“${firstWords(cleanTalk(b))}”`, open: (mine && openPost(postOf(e))) || openThing({ title: firstWords(cleanTalk(b), 160), sub: [place, fullDay(b.date)].filter(Boolean).join(', '), url: onWeb(base.url), place }) };
  }
  if (b.kind === 'claude') return { title: e.text, more: 'By Claude', open: openThing(claudeThing({ ...e, art: b.art, say: b.say }, own ? '' : label)) };
  return { title: base.title, more: base.more, open: openUrl(e.url) };
}

function changeTitle(b, own) {
  const [e] = b.entries;
  if (e.what === 'Visits' || e.what === 'Visitors') return `A ${e.up ? 'busy' : 'quiet'} day: ${some(e.value, e.what === 'Visits' ? 'visit' : 'visitor')}`;
  if (e.what === 'Search clicks') return `${own ? 'Opened' : `${b.product.label} was opened`} from search ${times(e.value)}`;
  return `${e.what}: ${num(e.value)}`;
}

// `day`: say which day it was, where no heading does.
function rowOf(b, ctx, { day = false } = {}) {
  const { title, more = '', open = null } = told(b, ctx);
  const whose = [ctx.own || title.includes(b.product.label) ? '' : b.product.label, day ? dayName(b.date, ctx.today) : ''].filter(Boolean).join(', ');
  return line({ id: b.id, title, sub: big([whose, more].filter(Boolean).join('. ')), open: open || openHome(b.product.key, ctx.own) });
}

/* --- the cards --- */

// rank: the most human first. { rank, date, key, used: the bits it tells, card }
function resultCard(b, ctx) {
  const [e] = b.entries;
  const { title, count, fresh } = resultWords(e, { name: b.product.label, own: ctx.own });
  const paid = e.currency ? coins(e.value, e.currency) : null;
  const art = count ? crowd(e.value, { fresh: fresh ? e.value : 0 }) : paid?.art || null;
  const text = sentences(paid?.say, fresh && (e.value === 1 ? 'They’re the one in yellow.' : 'They’re in yellow.'), eachText(art), count && Number.isFinite(e.usual) && `Usually it’s ${usually(e.usual)}.`);
  return { rank: fresh ? 0 : count ? 1 : 6, card: post({ id: b.id, product: b.product, when: dayName(b.date, ctx.today), title, text, size: count ? 'big' : 'small', art, open: told(b, ctx).open }) };
}

function linkCard(b, ctx) {
  const [e] = b.entries;
  const { title, open } = told(b, ctx);
  const text = e.first ? 'The first time anybody came through it.' : Number.isFinite(e.usual) ? `Usually it’s ${usually(e.usual)}.` : 'Its busiest day yet.';
  return { rank: 4, card: post({ id: b.id, product: b.product, logo: brandOf(b.entries), when: dayName(b.date, ctx.today), title, text, open }) };
}

function mentionCard(b, ctx) {
  const said = { ...b, entries: b.entries.filter((e) => e.type === 'mention') };
  const { title, open } = told(said, ctx);
  return { rank: 3, card: post({ id: b.id, product: b.product, logo: brandOf(said.entries), when: dayName(b.date, ctx.today), title, quote: firstWords(cleanTalk(said)), art: said.entries.length === 1 ? crowd(1) : null, open }) };
}

// Your own post, in its own words, the day it's added and the two after.
function postCard(b, ctx) {
  const { title, open } = told(b, ctx);
  return { rank: 3, card: post({ id: b.id, product: b.product, logo: brandOf(b.entries), when: dayName(b.date, ctx.today), title, quote: firstWords(cleanTalk(b), 160), open }) };
}
const talkCard = (b, ctx) => (b.entries.some((e) => e.type === 'mention') ? mentionCard : postCard)(b, ctx);

function changeCard(b, ctx) {
  const [e] = b.entries;
  const { title, open } = told(b, ctx);
  return { rank: 5, card: post({ id: b.id, product: b.product, when: dayName(b.date, ctx.today), title, text: sentences(`${e.up ? 'More' : 'Fewer'} than usual, which is ${usually(e.usual)}.`, plainTie(b.around)), open }) };
}

// What Claude wrote: its labels, its numbers as rows and how the text starts. All of it opens here.
function claudeCard(b, ctx) {
  const [e] = b.entries;
  const { title, open } = told(b, ctx);
  const numbers = [
    ...claudeFigures(e.figures).map((f) => ({ title: f.label, value: f.value, sub: f.note })),
    ...(e.list?.rows || []).map((r) => ({ title: r.name, value: inUnit(r.value, e.list.unit), sub: wasText({ ...r, unit: e.list.unit }) })),
  ].slice(0, NUMBERS);
  const [first] = leadOf(e.body).blocks;
  return { rank: -1, card: post({
    id: b.id, name: 'Claude', logo: 'claude', site: b.product.site || '', when: [ctx.own ? '' : b.product.label, dayName(b.date, ctx.today)].filter(Boolean).join(', '), labels: labelsOf(e).map((l) => l.text), title, open, art: b.art || null,
    text: b.say || (first ? firstWords(plainBlocks([first]), 200) : ''), under: numbers.map((r, i) => line({ id: `${b.id}:${i}`, ...r })),
    ask: { label: 'What should I do?', about: `${b.product.label}, a post by Claude: ${e.text}. ${firstWords(plainBlocks(leadOf(e.body).blocks), 160)}` },
  }) };
}

export function backCards(sites, uptime, { own }) {
  return sites.filter((s) => uptime.get(s.site)?.back).map((s) => {
    const { back } = uptime.get(s.site);
    return { rank: 4, date: '9999', key: s.key, used: [], card: post({ id: `back:${s.site}`, product: s, when: 'today', title: `${s.host} was down. It’s back`, text: `It didn’t answer ${times(back.misses)}, over ${lasting(back.for)}.`, open: openHome(s.key, own) || { url: `https://${s.host}` } }) };
  });
}

const MAKE = { result: resultCard, link: linkCard, change: changeCard, talk: talkCard };

// → { cards, used, goals (whose day is on a card) }: at most 4, and at most 2 about one product unless this is that product's Home.
// `day`: the last whole day that was counted, which results are told from.
export function happened({ bits, day, git = {}, posts = [], back = [], ctx }) {
  const { today, own } = ctx;
  const yesterday = addDays(today, -1);
  const onGit = gitCard(git, ctx);
  const gitBits = onGit ? bits.filter((b) => b.date > addDays(today, -7) && ((isStar(b) && onGit.id === 'stars') || (isDownload(b) && onGit.downloads) || (b.kind === 'pull' && b.entries.every((e) => onGit.pulls.has(`${e.repo}#${e.number}`))))) : [];
  // A post with something new under it is that same post, on top again.
  const again = posts.slice(0, POSTS).map((p) => ({ rank: p.comments ? -2 : -1, date: '9999', n: p.at, key: p.of?.key || '', used: bits.filter((b) => b.kind === 'talk' && b.entries.every((e) => postOf(e) === p.id)).map((b) => b.id), card: postNews(p, ctx) }));
  const alreadyTold = new Set(again.flatMap((x) => x.used));
  const from = [day || yesterday, addDays(today, -RECENT)].sort().at(-1);
  // Each goal's newest day only; the bits come newest first.
  const goals = new Set();
  const results = bits.filter((b) => b.kind === 'result' && !isStar(b) && !(onGit?.downloads && isDownload(b)) && b.date >= from && b.date <= yesterday && !goals.has(goalOf(b)) && goals.add(goalOf(b)));
  // A result far from its usual is told once, as the result.
  const same = (b) => results.filter((r) => r.date === b.date && r.product.key === b.product.key && r.entries[0].label === b.entries[0].what);
  const twice = new Set(bits.filter((b) => b.kind === 'change' && same(b).length).map((b) => b.id));
  const others = bits.filter((b) => ['link', 'change', 'talk'].includes(b.kind) && !twice.has(b.id) && !alreadyTold.has(b.id) && b.date >= addDays(today, -RECENT) && (b.kind !== 'talk' || b.entries.some((e) => e.type === 'mention' || e.type === 'post')));
  const byClaude = bits.filter((b) => b.kind === 'claude' && b.date >= yesterday).slice(0, BY_CLAUDE - Math.min(1, again.length));
  const found = [
    ...again,
    ...byClaude.map((b) => ({ ...claudeCard(b, ctx), date: b.date, key: '', n: b.at, used: [b.id] })),
    ...[...results, ...others].map((b) => ({ ...MAKE[b.kind](b, ctx), date: b.date, key: b.product.key, n: b.entries[0].value || 0, used: [b.id] })),
    ...(onGit ? [{ rank: onGit.id === 'stars' ? 2 : 3, date: today, key: '', used: gitBits.map((b) => b.id), card: onGit.card }] : []), ...back,
  ].sort((a, b) => a.rank - b.rank || b.date.localeCompare(a.date) || (b.n || 0) - (a.n || 0));
  const picked = [];
  for (const x of found) {
    if (picked.length === CARDS) break;
    // Results leave room for one other thing.
    if (x.rank >= 0 && x.rank < 2 && picked.filter((p) => p.rank >= 0 && p.rank < 2).length === CARDS - 1) continue;
    if (own || !x.key || picked.filter((p) => p.key === x.key).length < PER_PRODUCT) picked.push(x);
  }
  const used = new Set([...picked.flatMap((x) => x.used), ...twice]);
  return { cards: picked.map((x) => x.card), used, goals: new Set(bits.filter((b) => used.has(b.id)).map(goalOf)) };
}

/* --- the rows --- */

// What was counted today, while the day is still going: a list, without a usual, because a part of a
// day beside whole ones looks like a drop. → { rows, used, goals }. Stars have their own card.
export function todayRows(bits, ctx) {
  const now = bits.filter((b) => b.kind === 'result' && b.date === ctx.today && !isStar(b));
  return { rows: now.map((b) => rowOf(b, ctx)), used: new Set(now.map((b) => b.id)), goals: now.map(goalOf) };
}

const SMALL = [['claude', 1], ['result', 2], ['link', 1], ['ship', 1], ['talk', 1], ['issue', 1], ['pull', 1], ['change', 1]];

// → { rows, used }. `first`: rows from elsewhere that go on top (old questions, searches). A goal is
// here once, and not at all when a card has just told its latest day (`goals`).
export function minuteRows({ bits, first = [], goals = new Set(), ctx }) {
  const seen = new Set(goals);
  const recent = bits.filter((b) => b.date >= addDays(ctx.today, -MINUTE) && !seen.has(goalOf(b)) && seen.add(goalOf(b)));
  const picked = SMALL.flatMap(([kind, most]) => recent.filter((b) => b.kind === kind).slice(0, most)).slice(0, Math.max(0, ROWS - first.length));
  return { rows: [...first.slice(0, ROWS), ...picked.map((b) => rowOf(b, ctx, { day: true }))], used: new Set(picked.map((b) => b.id)) };
}

export function earlierDays(bits, ctx) {
  const days = [];
  for (const b of bits) {
    if (days.at(-1)?.date !== b.date) {
      if (days.length === EARLIER) break;
      days.push({ date: b.date, name: fullDay(b.date), rows: [] });
    }
    days.at(-1).rows.push(rowOf(b, ctx));
  }
  return days;
}

// A repo without a product has no feed of its own: its part of everything.
export const ofRepo = (items, key) => items.flatMap((x) => {
  if (x.product.key === key) return [x];
  const entries = x.entries.filter((e) => e.repo === key.slice(5) && isFrom(e, 'github'));
  return entries.length ? [{ ...x, entries }] : [];
});
