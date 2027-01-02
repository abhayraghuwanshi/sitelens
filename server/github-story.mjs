// What's going on with a repo, told in order: who starred it, took it or looked at it; who asked for
// something and still waits; what you released. The GitHub pages only draw this (RepoStory.jsx).
import { addDays } from './calendar.mjs';
import { WAITING, isBot } from './phone-home-needs.mjs';
import { big, crowd, dayName, daysBetween, listed, num, onDay, people, sentences, some } from './phone-home-words.mjs';
import { UNKNOWN, against, busiest, drawing, most, share, spanOf, sum } from './story-words.mjs';

const dayOf = (at) => String(at || '').slice(0, 10);
const shortOf = (name) => name.split('/')[1] || name;
const PLATFORM = { windows: 'Windows', macos: 'Mac', linux: 'Linux', other: 'Something else' };
const NEWS = ['none', 'starred', 'looked', 'downloads', 'stars']; // the least telling first

/* --- the start: what people did with it --- */

function stars({ short, stars: all, gained, who = [], since, before }, span, { gains, dates, today, notes } = {}) {
  const every = crowd(all, { pose: 'star', fresh: gained });
  const latest = [...new Set(who)].slice(0, 2);
  return {
    kind: 'stars', title: `${some(gained, 'new star')} on ${short} ${since || `in the last ${span}`}`,
    text: sentences(latest.length && gained > 1 ? `${listed(latest)} ${latest.length > 1 ? 'were' : 'was'} the latest.` : latest.length ? `It’s from ${latest[0]}.` : '', against(gained, before?.stars || NaN, `in the ${span} before`) || (all > gained && `That makes ${num(all)}.`), gains && busiest(gains, dates, today, notes)),
    ...drawing(every.fresh ? every : crowd(gained, { pose: 'star', fresh: gained })),
  };
}

const downloads = (f, span, { days, dates, today, notes } = {}) => ({
  kind: 'downloads', title: `${some(f.downloads, 'download')} of ${f.short} in the last ${span}`,
  text: sentences(against(f.downloads, f.before?.downloads || NaN, `in the ${span} before`), days && busiest(days, dates, today, notes), f.downloadsTotal > f.downloads && `${num(f.downloadsTotal)} in all.`),
  ...drawing(crowd(f.downloads), 'downloads'),
});

const looked = (f, span) => ({
  kind: 'looked', title: `${some(f.uniques, 'visit')} to ${f.short} in the last ${span}`,
  text: sentences(against(f.uniques, f.before?.uniques || NaN, `in the ${span} before`), f.cloners > 0 && `${big(people(f.cloners))} copied its code.`),
  ...drawing(crowd(f.uniques), 'visits'),
});

const starred = (f, span) => ({ kind: 'starred', title: `${people(f.stars)} starred ${f.short}`, text: `Nobody new in the last ${span}.`, ...drawing(crowd(f.stars, { pose: 'star' })) });

// The first of these that happened leads; the rest come after it.
function told(f, range, at) {
  const span = spanOf(range);
  return [f.gained > 0 && stars(f, span, at), f.downloads > 0 && downloads(f, span, at), f.uniques > 0 && looked(f, span), !f.gained && f.stars > 0 && starred(f, span)].filter(Boolean);
}
// After the first, what it's about and since when are known.
const brief = (title, short) => title.replace(` of ${short}`, '').replace(` ${short}`, ' it').replace(/ in the last .*/, '');
const nothing = (f, range) => ({ kind: 'none', title: `Nothing new on ${f.short} in the last ${spanOf(range)}`, text: f.about, art: null, say: '' });

/* --- who asked for something --- */

const said = (text) => { const one = String(text || '').replace(/\s+/g, ' ').trim(); return one.length > 140 ? `${one.slice(0, 139).trimEnd()}…` : one; };

const plain = (login) => login.replace(/\[bot\]$/, '');

// An open pull request waits; an open issue does unless you spoke last. Of those, a bot's and the ones
// nobody touched for a month are kept apart (`older`), people's first: they aren't what needs you today.
export function askedFor({ issues, pulls, words, login, today }) {
  const last = new Map(words.map((w) => [`${w.repo}#${w.number}`, w]));
  const rows = [
    ...issues.map((x) => { const w = last.get(`${x.repo}#${x.number}`); return { ...x, kind: 'issue', by: w?.by || x.author, at: dayOf(w?.at || x.created), text: said(w?.text), waits: x.state === 'open' && !(w?.by && w.by === login) }; }),
    ...pulls.map((x) => ({ ...x, kind: 'pull', by: x.author, at: dayOf(x.created), text: '', waits: x.state === 'open' && x.author !== login })),
  ].map(({ kind, repo, number, title, state, reason = '', author, by, at, text, waits }) => ({
    kind, repo, number, title: title || `#${number}`, state, reason, waits, bot: isBot(author) && isBot(by), text, date: at,
    who: sentences(by && by !== author ? `${plain(by)} answered ${onDay(at, today)}` : `${plain(author || 'Someone')} ${kind === 'pull' ? 'sent a change' : 'asked'} ${onDay(at, today)}`),
  })).sort((a, b) => b.date.localeCompare(a.date));
  const waits = rows.filter((r) => r.waits);
  const now = (r) => !r.bot && daysBetween(r.date, today) <= WAITING;
  return { waiting: waits.filter(now), older: olderOf(waits.filter((r) => !now(r))), others: rows.filter((r) => !r.waits) };
}
function olderOf(rows) {
  const [bots, asked] = [rows.filter((r) => r.bot), rows.filter((r) => !r.bot)];
  if (!rows.length) return null;
  const parts = [asked.length && some(asked.length, 'older request'), bots.length && `${some(bots.length, 'update')} from bots`].filter(Boolean);
  return { title: `Also open: ${listed(parts)}`, text: asked.length ? 'Older means from more than a month ago.' : '', rows: [...asked, ...bots] };
}
const waitingTitle = (n) => `${num(n)} ${n === 1 ? 'thing waits' : 'things wait'} for you`;

/* --- a repo in full --- */

function versions(releases, today) {
  return releases.filter((r) => r.published).map((r) => ({
    version: r.tag, date: dayOf(r.published), when: big(dayName(dayOf(r.published), today)), notes: r.name !== r.tag ? r.name : '', early: r.prerelease,
    after: r.downloads > 0 ? `${big(some(r.downloads, 'download'))} so far.` : '',
  }));
}

function lists({ referrers, paths, platforms, repo }) {
  const from = referrers.map((r) => ({ name: r.name, value: r.uniques })).sort((a, b) => b.value - a.value);
  const read = paths.map((p) => ({ name: p.title && p.title !== p.name ? p.title : p.name.replace(`/${repo.name}`, '') || 'The front page', value: p.count }));
  const all = sum(Object.values(platforms));
  const on = Object.entries(platforms).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([key, n]) => ({ name: PLATFORM[key], value: n, note: share(n, all) }));
  return [
    from.length && { key: 'sources', title: most(from, sum(from.map((r) => r.value)), (n) => `They came from ${n}`, (n) => `Most came from ${n}`, (n) => `${n} sent the most`), text: 'GitHub counts the last two weeks.', rows: from },
    read.length && { key: 'pages', title: 'What they opened', text: 'GitHub counts the last two weeks.', rows: read },
    on.length && { key: 'platforms', title: most(on, all, (n) => `All downloads are for ${n}`, (n) => `Most downloads are for ${n}`, (n) => `${n} has the most downloads`), rows: on },
  ].filter(Boolean);
}

const GRAPH = { stars: ['Stars in all', 'stars', true], starred: ['Stars in all', 'stars', true], downloads: ['Downloads each day', 'downloads', false], looked: ['Visits each day', 'uniques', false] };
// GitHub shares two weeks of visitors and only today's stars and downloads, so a line can start late.
const LATE = {
  looked: (on) => `GitHub shares only two weeks of visitors, so they start ${on}.`,
  downloads: (on) => `Kauzl began counting ${on}, so the days start there.`,
};

// x: githubRepo's answer. starDays: its stars on the day before the period and on each of its days. who: the
// latest to star it. before: the same numbers for the period before, or null. words: who spoke last on each issue.
export function repoStory(x, { starDays, who, before = null, words, login, today, notes = [] }) {
  const { repo, range } = x;
  const known = starDays.findIndex(Number.isFinite);
  const gained = known < 0 ? 0 : Math.max(0, starDays.at(-1) - starDays[known]);
  const f = {
    short: shortOf(repo.name), about: repo.description, stars: repo.stars, gained, who: who.map((p) => p.login), since: known > 0 ? `since ${dayName(range.dates[known - 1], today)}` : '',
    downloads: repo.downloads, downloadsTotal: repo.downloadsTotal, uniques: repo.uniques, cloners: sum(repo.series.cloners), before,
  };
  const series = { ...repo.series, stars: starDays.slice(1) };
  const parts = told(f, range, { days: series.downloads, gains: starDays.slice(1).map((n, i) => (Number.isFinite(n) && Number.isFinite(starDays[i]) ? n - starDays[i] : null)), dates: range.dates, today, notes }).map((part) => {
    const [label, key, whole] = GRAPH[part.kind];
    const days = series[key];
    const start = days.findIndex(Number.isFinite);
    const drawn = days.filter(Number.isFinite).length > 2 && (!whole || new Set(days.filter(Number.isFinite)).size > 1);
    return { ...part, text: sentences(part.text, start > 0 && LATE[part.kind]?.(onDay(range.dates[start], today))), graph: drawn ? { label, days, whole } : null };
  });
  const [head = nothing(f, range), ...others] = parts;
  const rest = others.map((p) => ({ ...p, title: brief(p.title, f.short), text: p.text.replace(` ${UNKNOWN}`, '') }));
  const { waiting, older, others: done } = askedFor({ issues: x.issues, pulls: x.pulls, words, login, today });
  return {
    id: repo.name, name: f.short, place: repo.name.split('/')[0], about: repo.description, url: `https://github.com/${repo.name}`,
    head, parts: rest, waiting: waiting.length ? { title: waitingTitle(waiting.length), rows: waiting } : null, older, others: done,
    versions: versions(x.releases, today), from: lists(x), private: repo.visibility === 'private',
    ask: repo.issuesRead === 'blocked' ? { title: 'Kauzl can’t read its issues', text: 'Your GitHub token doesn’t include them. Add “Issues: read” to it.', act: 'Open GitHub settings', href: '#/account?i=github' } : null,
  };
}

/* --- all of them --- */

// overview: githubOverview's answer. starsBy: name → [stars before the period, stars now]. people: the latest stars.
// → { repos: those with news, the most telling first, then those somebody waits in, quiet: the others, waiting, older }
export function repoStories(overview, { starsBy, people: starredBy, words, login, today }) {
  const { range, repos } = overview;
  const { waiting, older } = askedFor({ issues: overview.issues, pulls: overview.pulls, words, login, today });
  const list = repos.map((r) => {
    const [was, now] = starsBy.get(r.name) || [];
    const f = {
      short: shortOf(r.name), about: r.description, stars: r.stars, gained: Number.isFinite(was) && Number.isFinite(now) ? Math.max(0, now - was) : r.starsGained,
      who: starredBy.filter((p) => p.repo === r.name && p.at >= range.start).map((p) => p.login), downloads: r.downloads, downloadsTotal: r.downloadsTotal, uniques: r.uniques,
    };
    const [first = nothing(f, range), ...rest] = told(f, range);
    // A card draws only who is new, so its figures are its number.
    const head = first.kind === 'stars' ? { ...first, ...drawing(crowd(f.gained, { pose: 'star', fresh: f.gained })) } : first;
    const mine = waiting.filter((w) => w.repo === r.name).length;
    return { id: r.name, name: f.short, place: r.name.split('/')[0], stars: r.stars, about: r.description, head, foot: rest.map((p) => brief(p.title, f.short)), waits: mine, rank: NEWS.indexOf(head.kind) };
  }).sort((a, b) => (b.rank > 1) - (a.rank > 1) || b.waits - a.waits || b.rank - a.rank || b.stars - a.stars || a.name.localeCompare(b.name));
  const news = list.filter((r) => r.waits || r.rank > 1);
  return { repos: news.length ? news : list.slice(0, 1), quiet: (news.length ? list.filter((r) => !news.includes(r)) : list.slice(1)).map(({ id, name, stars: n }) => ({ id, name, stars: n })), waiting, older };
}

// The period before this one, to say more or fewer; null when its first day isn't known.
export function periodBefore(range) {
  const dates = range.dates.map((d) => addDays(d, -range.dates.length));
  return { ...range, start: dates[0], end: dates.at(-1), dates };
}
