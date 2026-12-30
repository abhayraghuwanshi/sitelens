// What Claude can put in a post (add_comment and edit_comment in mcp.mjs), kept with the notes in
// annotations.mjs, and those posts for the feed (feed.mjs).
//   labels   up to 4 short words: "Good news", "Search" (shared/sitelens/claude-post.js has the known ones)
//   figures  up to 4 numbers, each with what it was before and the days up to it
//   people   a crowd: how many, and how many of them stand out
//   list     up to 12 named values, best first
import { localDay } from './alerts.mjs';
import { crowd, eachText, fullDay, sentences } from './phone-home-words.mjs';
import { labelOf } from '../shared/sitelens/claude-post.js';
import { ValidationError } from './store.mjs';

const wrong = (message) => { throw new ValidationError(message); };
const text = (v, most) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, most);
const list = (v, name, most) => (!Array.isArray(v) ? wrong(`${name} must be a list.`) : v.length > most ? wrong(`Use at most ${most} ${name}.`) : v);
const given = (v) => v !== undefined && v !== null && v !== '';

// A number, or a few words like "6 of 16".
function amount(v, what) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return typeof v === 'string' && v.trim() ? text(v, 24) : wrong(`${what} needs a value: a number, or a few words like "6 of 16".`);
}

function figure(f) {
  const label = text(f?.label, 60) || wrong('Each figure needs a label, like "Visits".');
  const unit = text(f.unit, 3);
  if (unit && unit !== '%' && !/^[A-Z]{3}$/.test(unit)) wrong('A figure’s unit is "%" or a currency code like USD.');
  const days = given(f.days) ? list(f.days, 'days', 90) : [];
  if (days.length === 1 || days.some((d) => typeof d !== 'number' || !Number.isFinite(d) || d < 0)) wrong('A figure’s days are 2 to 90 numbers of 0 or more, oldest first.');
  if (given(f.usual) && !(Number.isFinite(f.usual) && f.usual >= 0)) wrong('A figure’s usual is a number.');
  return {
    label, value: amount(f.value, `"${label}"`), ...(given(f.was) ? { was: amount(f.was, `"${label}" before`) } : {}), ...(unit ? { unit } : {}),
    ...(text(f.note, 80) ? { note: text(f.note, 80) } : {}), ...(days.length ? { days } : {}), ...(given(f.usual) ? { usual: f.usual } : {}),
  };
}

function crowdOf(p) {
  const { count, highlight = 0 } = p;
  if (!Number.isInteger(count) || count < 1) wrong('People needs a count of 1 or more.');
  if (!Number.isInteger(highlight) || highlight < 0 || highlight > count) wrong('People’s highlight is a whole number, no more than the count.');
  return { count, highlight, caption: text(p.caption, 160) || wrong('People needs a caption: who one figure is, and who the ones in yellow are.') };
}

function named(l) {
  const rows = list(l.rows, 'rows', 12).map((r) => {
    const name = text(r?.name, 80) || wrong('Each row of the list needs a name.');
    return { name, value: amount(r.value, `"${name}"`), ...(given(r.was) ? { was: amount(r.was, `"${name}" before`) } : {}) };
  });
  const unit = text(l.unit, 3);
  if (unit && unit !== '%' && !/^[A-Z]{3}$/.test(unit)) wrong('A list’s unit is "%" or a currency code like USD.');
  return { title: text(l.title, 80), rows, ...(unit ? { unit } : {}) };
}

// The parts that were given, checked. One given as empty comes back undefined, so an edit takes it away.
export function postParts(input) {
  const out = {};
  if (input.labels !== undefined) {
    const labels = [...new Map(list(input.labels || [], 'labels', 4).map((l) => labelOf(text(l, 24)).text).filter(Boolean).map((l) => [l.toLowerCase(), l])).values()];
    out.labels = labels.length ? labels : undefined;
  }
  if (input.figures !== undefined) out.figures = input.figures?.length ? list(input.figures, 'figures', 4).map(figure) : undefined;
  if (input.people !== undefined) out.people = input.people ? crowdOf(input.people) : undefined;
  if (input.list !== undefined) out.list = input.list?.rows?.length ? named(input.list) : undefined;
  return out;
}

const picture = (p) => {
  const art = p ? crowd(p.count, { fresh: p.highlight }) : null;
  return art ? { art, say: sentences(p.caption, eachText(art)) } : {};
};

// All of a post, to read in the phone's sheet (web/phone-app/ThingSheet.jsx).
export function claudeThing({ text: title, body = '', labels = [], figures = [], list: rows = null, people, about, art, say }, product = '') {
  return { title, sub: ['Claude', product, fullDay(about)].filter(Boolean).join(', '), post: { body, labels, figures, list: rows, about, ...(people ? picture(people) : { art, say }) } };
}

// Pure. Each of Claude's notes is a post of its own, on the day it was written (or last edited), not the
// day it is about: an analysis of last week is news today.
//   productOf(note) → the product it is for, or null to leave it out
export function claudePosts(notes, { from, to, productOf }) {
  return notes.filter((n) => n.author === 'claude').flatMap((n) => {
    const at = Date.parse(n.updatedAt || n.createdAt || `${n.date}T12:00:00`);
    const day = [localDay(at), to].sort()[0];
    const product = day >= from ? productOf(n) : null;
    if (!product) return [];
    return [{
      id: `${day}:claude:${product.key}:${n.id}`, date: day, at, kind: 'claude', product, ...picture(n.people),
      entries: [{ type: 'claude', note: n.id, text: n.label, body: n.body || '', labels: n.labels || [], figures: n.figures || [], list: n.list || null, about: n.date, edited: Boolean(n.updatedAt), url: '', source: '', via: ['claude'] }],
    }];
  });
}
