// A post Claude wrote (server/claude-post.mjs keeps it), read the same way on the web and the phone:
// its labels, its numbers and its text.
import { moneyText } from './money.js';

// What a label is called and its colour (next.css .nx-pill). Any other short label is plain.
export const LABELS = [
  ['Good news', 'up'], ['Heads up', 'warn'], ['Problem', 'down'], ['Idea', 'idea'], ['Question', 'idea'],
  ['Summary', ''], ['Experiment', ''], ['Users', ''], ['Search', ''], ['Content', ''], ['Launch', ''], ['Money', ''], ['Product', ''], ['Note', ''],
];
const KNOWN = new Map(LABELS.map(([text, tone]) => [text.toLowerCase(), { text, tone }]));
export const labelOf = (label) => KNOWN.get(String(label).toLowerCase()) || { text: String(label), tone: '' };
export const labelsOf = (entry) => (entry.labels?.length ? entry.labels : ['Note']).map(labelOf);
// The colour of its graphs.
export const toneOfLabels = (entry) => labelsOf(entry).find((l) => ['up', 'warn', 'down'].includes(l.tone))?.tone || '';

/* --- its numbers --- */

const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
// A number in its unit. What Claude wrote as words ("6 of 16") stays as it is.
export const inUnit = (v, unit = '') => (typeof v !== 'number' ? String(v) : unit === '%' ? `${num(v)}%` : /^[A-Z]{3}$/.test(unit) ? moneyText(v, unit) : num(v));

// "Was 84 before, up 99%"
export function wasText({ value, was, unit }) {
  if (was === undefined || was === null) return '';
  const said = `Was ${inUnit(was, unit)} before`;
  if (typeof was !== 'number' || typeof value !== 'number' || unit === '%' || !(was > 0)) return said;
  const by = Math.round((value / was - 1) * 100);
  return by ? `${said}, ${by > 0 ? 'up' : 'down'} ${num(Math.abs(by))}%` : `${said}, about the same`;
}

// For NumberCard (components/PostCards.jsx).
export const claudeFigures = (figures = []) => figures.map((f) => ({
  value: inUnit(f.value, f.unit), label: f.label, note: [wasText(f), f.note].filter(Boolean).join('. '), days: f.days, usual: f.usual, ...(/^[A-Z]{3}$/.test(f.unit || '') ? { currency: f.unit } : {}),
}));

/* --- its text: light Markdown --- */

const BULLET = /^\s*[-•*]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const RULE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

// Blank lines split paragraphs. "- " and "1. " lines are lists, "#" lines are headings, and so is a short line
// right above a list. Lines of | cells | with a |---| under the first are a table.
// → [{ type: 'p' | 'h', text } | { type: 'ul' | 'ol', items } | { type: 'table', head, rows }]
export function textBlocks(text) {
  const blocks = [];
  let para = [];
  const flush = (beforeList = false) => {
    const end = para.at(-1) || '';
    const names = end && end.length <= 90 && !/[.!?]$/.test(end) && (beforeList || (para.length === 1 && /:$/.test(end)));
    if (names) para.pop();
    if (para.length) blocks.push({ type: 'p', text: para.join('\n') });
    if (names) blocks.push({ type: 'h', text: end.replace(/:$/, '') });
    para = [];
  };
  const lines = String(text || '').trim().split('\n').map((l) => l.trimEnd());
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const last = blocks.at(-1);
    const list = BULLET.test(line) ? 'ul' : NUMBERED.test(line) ? 'ol' : '';
    if (!line.trim()) flush();
    else if (line.includes('|') && lines[i + 1]?.includes('-') && RULE.test(lines[i + 1])) {
      flush(true);
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|'); i++) rows.push(head.map((_, c) => cells(lines[i])[c] || ''));
      i -= 1;
      blocks.push({ type: 'table', head, rows });
    } else if (list) {
      const item = line.replace(list === 'ul' ? BULLET : NUMBERED, '');
      if (!para.length && last?.type === list) last.items.push(item);
      else { flush(true); blocks.push({ type: list, items: [item] }); }
    } else if (/^#{1,6}\s+/.test(line)) {
      flush();
      blocks.push({ type: 'h', text: line.replace(/^#{1,6}\s+/, '') });
    } else if (/^\s{2,}\S/.test(line) && last?.items && !para.length) last.items.push(`${last.items.pop()} ${line.trim()}`); // a wrapped item
    else para.push(line);
  }
  flush();
  return blocks;
}

// A line's parts: [{ is: '' | 'b' | 'em' | 'code' | 'a', text, href }]. Only web addresses are links, and
// pictures aren't drawn: the text may repeat what a stranger wrote.
export function inline(text) {
  return String(text).split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*\s](?:[^*]*[^*\s])?\*)/).filter(Boolean).map((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return { is: 'b', text: part.slice(2, -2) };
    if (/^`[^`]+`$/.test(part)) return { is: 'code', text: part.slice(1, -1) };
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
    if (link) return { is: 'a', text: link[1], href: link[2] };
    if (/^\*[^*]+\*$/.test(part)) return { is: 'em', text: part.slice(1, -1) };
    return { is: '', text: part };
  });
}
const bare = (text) => inline(text).map((p) => p.text).join('');

// The text without its marks, on one line per block: for a card, a tooltip or a question.
export const plainBlocks = (blocks) => blocks.map((b) => (b.items ? b.items.map((x) => `• ${bare(x)}`).join('\n') : b.type === 'table' ? b.rows.map((r) => r.map(bare).join(', ')).join('\n') : bare(b.text))).join('\n');
export const plainText = (text) => plainBlocks(textBlocks(text));

// How the text starts, for the feed: whole blocks while they fit, and a long list's first lines.
// → { blocks, more } where `more` says there is something left to read.
const ITEMS = 4;
export function leadOf(text, room = 320) {
  const all = textBlocks(text);
  const out = [];
  let left = room;
  let more = false;
  for (const b of all) {
    const size = b.items ? b.items.slice(0, ITEMS).join('').length : b.type === 'table' ? 200 : b.text.length;
    if (out.length && size > left) { more = true; break; }
    if (b.items?.length > ITEMS) { out.push({ ...b, items: b.items.slice(0, ITEMS) }); more = true; break; }
    out.push(b);
    left -= size;
  }
  // A heading with nothing under it says nothing.
  while (out.at(-1)?.type === 'h') { out.pop(); more = true; }
  return { blocks: out, more };
}
