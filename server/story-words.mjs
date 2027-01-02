// The sentences and drawings every story page shares: Stores, GitHub and Databases (*-story.mjs).
import { addDays } from './calendar.mjs';
import { big, listed, num, onDay } from './phone-home-words.mjs';

export const sum = (list) => list.reduce((a, b) => a + (b || 0), 0);
export const spanOf = (range) => (range.key === '1y' ? 'year' : `${range.dates.length} days`);
// What a crowd's figures are: how many `of` each stands for, and which are new when only some are.
export function drawing(art, of = 'people') {
  const some = art?.fresh > 0 && art.fresh < art.n;
  const each = art?.each > 1 ? `Each figure stands for about ${num(art.each)} ${of}.` : '';
  return { art, say: [each, some && 'The yellow ones are new.'].filter(Boolean).join(' ') };
}
export const share = (part, whole) => (whole > 0 ? `${Math.round((100 * part) / whole)}%` : '');

// "That's 12 more than in the 28 days before."
export function against(now, before, when, show = num) {
  if (!Number.isFinite(before)) return '';
  if (now === before) return `That’s the same as ${when}.`;
  return `That’s ${show(Math.abs(now - before))} ${now > before ? 'more' : show === num ? 'fewer' : 'less'} than ${when}.`;
}

// What you put out that day, else the day before, from its notes (annotations.mjs). It says when, never why.
// `own`: the notes are all about the one thing the page is about, so a release is just its version.
function did(note, own) {
  if (note.kind === 'post') return `you posted on ${/^Your (.+?) post:/.exec(note.label)?.[1] || 'the web'}`;
  if (note.kind === 'mention') return `someone wrote about it on ${note.label.split(':')[0]}`;
  if (note.kind === 'note' || note.kind === 'custom') return `you noted “${note.label}”`;
  if (note.kind !== 'release' && note.kind !== 'extension') return '';
  if (note.first) return own ? 'it first came out' : note.label;
  const version = note.version || / v?(\d[\w.-]*)(?: \(pre-release\))?$/.exec(note.label)?.[1];
  return own && version ? `version ${version} came out` : `${note.label} came out`;
}
// Two posts on one day are "you posted on Hacker News and X".
const POSTED = /^(you posted|someone wrote about it) on /;
function allDid(notes, own) {
  const said = [...new Set(notes.map((n) => did(n, own)).filter(Boolean))].slice(0, 2);
  const same = said.length === 2 && POSTED.exec(said[0])?.[0];
  // A name keeps its own spelling.
  return listed(same && said[1].startsWith(same) ? [said[0], said[1].slice(same.length)] : said).replace(/^(you|someone|version|it) /, big);
}
export function around(date, notes, own = true) {
  for (const [day, when] of [[date, 'that day'], [addDays(date, -1), 'the day before']]) {
    const said = allDid(notes.filter((n) => n.date === day), own);
    if (said) return `${said} ${when}.`;
  }
  return UNKNOWN;
}
export const UNKNOWN = 'Kauzl saw no post or release for it around then.';
// Your posts in the week from a day on, which had a part in it too.
export const posted = (date, notes) => { const said = allDid(notes.filter((n) => (n.kind === 'post' || n.kind === 'mention') && n.date >= date && n.date < addDays(date, 7)), true); return said && `${said} that week too.`; };

// The one day that stands out, if one does, and what went out around it when `notes` are given.
export function busiest(days, dates, today, notes = null, own = true, came = 'came') {
  const known = days.filter(Number.isFinite);
  const top = Math.max(0, ...known);
  if (known.length < 7 || top < 3 || top < 2 * (sum(known) / known.length)) return '';
  const at = days.indexOf(top);
  return days.indexOf(top, at + 1) >= 0 ? '' : `${num(top)} ${came} ${onDay(dates[at], today)}, the busiest day.${notes ? ` ${around(dates[at], notes, own)}` : ''}`;
}

// What a ranked list ([{ name, value }], the most first) says in its title.
export const most = (rows, total, all, half, more) => (rows.length === 1 ? all : rows[0].value * 2 > total ? half : more)(rows[0].said || rows[0].name);
