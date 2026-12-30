// What needs you on the phone's Home, most urgent first: a site that is down, something full, a person
// waiting for an answer, an update that didn't go live. Each is { who, card, sub }: `who` comes first
// in the last line of the screen, `sub` is its small line when it's a row.
import { tidyDeploy } from '../shared/sitelens/deploy.js';
import { BRAND_NAMES } from '../shared/brand-marks.js';
import { brandOf, fromText } from '../shared/sitelens/news.js';
import { addDays } from './calendar.mjs';
import { dayName, daysBetween, firstWords, lasting, line, localDay, onDay, openHome, openItem, openUrl, post, sentences, some, thing } from './phone-home-words.mjs';

const WAITING = 30; // days; after that it's no longer urgent, but still not answered
const FORGOTTEN = 365;
const FAILED = 7;

export function downNeeds(sites, uptime) {
  return sites.filter((s) => uptime.get(s.site)?.state === 'down').map((s) => {
    const up = uptime.get(s.site);
    const text = up.for === null ? 'It hasn’t answered for more than a day.' : `It hasn’t answered for ${lasting(up.for)}.`;
    return { who: s.host, sub: text, card: post({
      id: `down:${s.site}`, product: s, need: true, when: 'now', size: 'big', title: `${s.host} is down`, text, art: thing('house', { dark: true }),
      act: { label: 'Open the site', open: { url: `https://${s.host}` } },
      ask: { label: 'What went wrong?', about: `${s.host} is down: ${up.misses} checks in a row got no good answer. ${text}` },
    }) };
  });
}

// The object LimitSheet takes, as /api/phone/news gives it.
const limitOf = ({ id, product, app, source, title, detail, figure, full, url, via }) => ({
  id, key: product.key, product: product.label, site: product.site || '', host: product.host || '', demo: Boolean(product.demo), from: fromText([{ via }], BRAND_NAMES), logo: brandOf([{ via }]), app, source, title, detail, figure, full, url,
});

export function limitNeeds(warnings) {
  return [...warnings].sort((a, b) => Boolean(b.full) - Boolean(a.full)).map((w) => {
    const f = w.figure;
    const text = f ? `${f.label}: ${f.value}${f.note ? `, ${f.note.replace(/\.$/, '')}` : ''}.` : w.detail || '';
    const limit = limitOf(w);
    return { who: w.app, sub: text, card: post({
      id: `limit:${w.id}`, product: w.product, need: true, logo: limit.logo, when: 'now', size: 'big', title: `${w.app} is ${w.full ? 'full' : 'nearly full'}`, text,
      art: thing('drum', { fill: Math.min(1, (parseFloat(f?.value) || (w.full ? 100 : 80)) / 100) }),
      act: { label: 'Take a look', open: { limit } }, ask: { label: 'What should I do?', about: `${w.app}, for ${w.product.label}: ${w.title}. ${w.detail || ''}`.trim() },
    }) };
  });
}

/* --- people waiting for an answer --- */

const BOT = /\[bot\]$|(^|[-_])bot$|^(dependabot|renovate|github-actions|codecov|vercel|netlify)$/i;
export const isBot = (login) => BOT.test(login || '');

// Open issues where somebody else spoke last, oldest first. `login`: you; without it nobody can be told
// apart from you. `ownerOf(repo)` → the product it belongs to, or null.
export function waitingPeople({ login = '', issues = [] }, { ownerOf, today }) {
  const me = login.toLowerCase();
  if (!me) return [];
  return issues.filter((x) => x.by && x.at && x.by.toLowerCase() !== me && !isBot(x.by))
    .map((x) => ({ ...x, product: ownerOf(x.repo), date: localDay(x.at), url: `https://github.com/${x.repo}/issues/${x.number}` }))
    .filter((x) => x.product && daysBetween(x.date, today) <= FORGOTTEN)
    .map((x) => ({ ...x, days: Math.max(0, daysBetween(x.date, today)) }))
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function questionNeeds(waiting, today) {
  return waiting.filter((x) => x.days <= WAITING).map((x) => {
    const said = x.text && firstWords(x.text);
    return { who: x.by, repo: x.repo, number: x.number, sub: `${x.product.label}: “${x.title}”`, card: post({
      id: `issue:${x.repo}:${x.number}`, product: x.product, need: true, logo: 'github', when: dayName(x.date, today), size: 'big',
      title: x.days ? `${x.by} has waited ${some(x.days, 'day')}` : `${x.by} is waiting for you`,
      text: 'They wrote on GitHub and nobody has answered yet.', quote: said || x.title,
      art: { kind: 'people', n: 1, fresh: 0, pose: 'up', each: 1 },
      open: openItem({ ...x, by: x.author }), act: { label: 'Answer', open: { url: x.url } },
      ask: { label: 'What went wrong?', about: `An open question on GitHub for ${x.product.label} (${x.repo} number ${x.number}): “${x.title}”, opened by ${x.author || 'somebody'}. ${x.by} wrote last, ${onDay(x.date, today)}${said ? `: “${x.text}”` : ''}. Nobody has answered since.` },
      later: true,
    }) };
  });
}

// Waiting for more than a month: for a quiet minute, the latest first.
export const oldQuestions = (waiting, today) => waiting.filter((x) => x.days > WAITING).reverse()
  .map((x) => ({ repo: x.repo, number: x.number, row: line({ id: `issue:${x.repo}:${x.number}`, title: `${x.by} never got an answer`, sub: `${x.product.label}, ${dayName(x.date, today)}`, open: openItem({ ...x, by: x.author }) }) }));

/* --- an update that didn't go live --- */

const failed = (e) => /^Failed /.test(e.text || '');
// Which came last on the same day isn't always known; then it isn't called failed.
const later = (a, b) => a.date > b.date || (a.date === b.date && (!a.at || !b.at || a.at > b.at));

export function failedNeeds(items, { today, own }) {
  const by = new Map();
  for (const x of items) if (x.kind === 'ship') for (const e of x.entries) if (e.type === 'deploy') by.set(x.product.key, [...(by.get(x.product.key) || []), { ...e, date: x.date, item: x.id, product: x.product }]);
  return [...by.values()].flatMap((all) => {
    const bad = all.filter(failed).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0))[0];
    if (!bad || bad.date < addDays(today, -FAILED) || all.some((e) => !failed(e) && later(e, bad))) return [];
    const { product } = bad;
    const text = sentences(`It failed ${onDay(bad.date, today)}, and nothing has gone live since.`);
    const open = openUrl(bad.url) || openHome(product.key, own);
    return [{ who: own ? 'the update' : `the update to ${product.label}`, item: bad.item, sub: text, card: post({
      id: `failed:${product.key}:${bad.date}`, product, need: true, logo: brandOf([bad]), when: dayName(bad.date, today), size: 'big',
      title: own ? 'The last update didn’t go live' : `The last update to ${product.label} didn’t go live`, text, quote: firstWords(tidyDeploy(bad.text).text), art: thing('parcel'),
      act: open && { label: 'Take a look', open }, ask: { label: 'What went wrong?', about: `The newest update to ${product.label} failed ${onDay(bad.date, today)}: “${bad.text}”. Nothing has gone live since.` },
    }) }];
  });
}

// The first is a card, the rest are rows under it.
export function needCards(needs) {
  const [first, ...rest] = needs;
  if (!first) return [];
  const rows = rest.map(({ card, sub }) => line({ id: card.id, title: card.title, sub, need: true, open: card.act?.open || null }));
  return [first.card, ...(rows.length ? [{ type: 'list', id: 'needs', title: 'This needs you too', rows }] : [])];
}
