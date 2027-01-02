// Chart annotations: dated markers drawn on every trend chart. They come from
// pluggable sources merged at read time:
//  - notes: written by hand, or by Claude (author 'claude', with a longer
//    body), stored in studio.json `annotations`;
//  - github: releases from .data/github.db (published, non-draft);
//  - cws: Web Store version changes seen in the daily listing snapshots;
//  - anything else via registerSource(name, fn) (e.g. Vercel deploys).
//
// Annotation: { id, date: 'YYYY-MM-DD', label, kind, source, url?, scope?, body?, author?, via?, model?, createdAt?, updatedAt? }
//   (one by Claude can have labels, figures, people and a list too: claude-post.mjs)
//   (a note's url is a link you added with it: a newsletter, a launch page…)
//   kind: 'release' | 'extension' | 'deploy' | 'note' | 'claude' | 'alert'
//   scope: 'site:<id>' | 'repo:<owner/name>' | 'ext:<id>'; no scope = global.

import { firstVersion, isoDay, STORES } from './cws.mjs';
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { ValidationError } from './store.mjs';
import { postParts } from './claude-post.mjs';

export const ANNOTATION_KINDS = ['release', 'extension', 'deploy', 'note', 'claude', 'alert', 'mention', 'post', 'custom'];
export const NOTE_AUTHORS = ['you', 'claude'];
const BODY_MAX = 4000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SCOPE = /^(site|repo|ext):[\w.\-/]{1,120}$/;

export function createAnnotations({ store, githubDbPath = () => null, extensions = null, log = console }) {
  const sources = new Map();

  function registerSource(name, fn) {
    sources.set(name, fn);
  }

  registerSource('notes', async () => ((await store.get()).annotations || []).map((n) => ({ ...n, kind: n.author === 'claude' ? 'claude' : n.kind === 'custom' ? 'custom' : 'note', source: 'notes' })));
  registerSource('github', async ({ from, to }) => githubReleases(githubDbPath(), { from, to }));
  registerSource('cws', async () => extensionVersions(extensions ? await extensions.list() : (await store.get()).extensions || []));

  async function list({ from = '', to = '', scopes = null, author = '' } = {}) {
    if (author) {
      const notes = ((await store.get()).annotations || []).filter((n) => (n.author || 'you') === author)
        .map((n) => ({ ...n, kind: n.author === 'claude' ? 'claude' : n.kind === 'custom' ? 'custom' : 'note', source: 'notes' }));
      return filterAnnotations(notes, { from, to, scopes });
    }
    const results = await Promise.all([...sources].map(async ([name, fn]) => {
      try {
        return (await fn({ from, to, scopes })) || [];
      } catch (err) {
        // One broken source (no github.db, an expired token…) never blanks the rest.
        log.warn?.(`  Annotation source ${name} failed: ${err.message}`);
        return [];
      }
    }));
    return filterAnnotations(results.flat(), { from, to, scopes });
  }

  async function addNote(input = {}) {
    const date = String(input.date || '').trim();
    const label = String(input.label || '').trim().slice(0, 140);
    const scope = String(input.scope || '').trim();
    const author = String(input.author || 'you');
    const body = String(input.body || '').trim();
    const url = String(input.url || '').trim();
    const custom = input.kind === 'custom';
    const eventType = custom ? String(input.eventType || '').trim().replace(/\s+/g, ' ') : '';
    const value = custom && input.value != null && input.value !== '' ? Number(input.value) : 1;
    if (custom && (!eventType || eventType.length > 60 || author !== 'you')) throw new ValidationError('Enter an event type of up to 60 characters.');
    if (custom && (!Number.isFinite(value) || value < 0 || value > 1e12)) throw new ValidationError('Enter a value between 0 and 1 trillion.');
    // The page a note is about (a path on the site), so it shows on that page's timeline.
    const page = String(input.page || '').trim();
    if (page && !/^\/[^\s?#]{0,300}$/.test(page)) throw new ValidationError('A page is a path on the site, like /pricing.');
    if (url && (!/^https?:\/\/\S+$/.test(url) || url.length > 500)) throw new ValidationError('Links must start with http:// or https://.');
    if (!NOTE_AUTHORS.includes(author)) throw new ValidationError(`Author must be one of: ${NOTE_AUTHORS.join(', ')}.`);
    if (body.length > BODY_MAX) throw new ValidationError(`Keep the write-up under ${BODY_MAX} characters.`);
    if (!DATE.test(date) || Number.isNaN(Date.parse(date))) throw new ValidationError('Pick a date (YYYY-MM-DD).');
    if (!label) throw new ValidationError('Write a short note.');
    if (scope && !SCOPE.test(scope)) throw new ValidationError('Scope must look like site:<id>, repo:<owner/name> or ext:<id>.');
    const note = {
      id: `note-${randomUUID().slice(0, 8)}`, date, label, kind: custom ? 'custom' : author === 'claude' ? 'claude' : 'note', source: 'notes',
      ...(custom ? { eventType, value } : {}),
      ...(scope ? { scope } : {}),
      ...(url ? { url } : {}),
      ...(page ? { page } : {}),
      ...(author === 'claude' ? { author, body, via: input.via === 'app' ? 'app' : 'mcp', createdAt: new Date().toISOString(), ...(input.model ? { model: String(input.model).slice(0, 60) } : {}), ...postParts(input) } : body ? { body } : {}),
    };
    await store.update((s) => {
      s.annotations = [...(s.annotations || []), note];
    });
    return note;
  }

  // Claude changes a post of its own: what's given is replaced, the rest stays, and it's news again.
  async function editPost(id, input = {}) {
    const label = String(input.label ?? '').trim().slice(0, 140);
    const date = String(input.date ?? '').trim();
    if (input.label !== undefined && !label) throw new ValidationError('A post needs a title.');
    if (input.date !== undefined && (!DATE.test(date) || Number.isNaN(Date.parse(date)))) throw new ValidationError('Pick a date (YYYY-MM-DD).');
    const body = String(input.body ?? '').trim();
    if (body.length > BODY_MAX) throw new ValidationError(`Keep the write-up under ${BODY_MAX} characters.`);
    const change = { ...(label ? { label } : {}), ...(date ? { date } : {}), ...(input.body !== undefined ? { body } : {}), ...postParts(input) };
    if (!Object.keys(change).length) throw new ValidationError('Say what to change: the title, body, date, labels, figures, people or list.');
    let post = null;
    await store.update((s) => {
      s.annotations = (s.annotations || []).map((n) => (n.id === id && n.author === 'claude' ? (post = { ...n, ...change, updatedAt: new Date().toISOString() }) : n));
    });
    if (!post) throw new ValidationError('Only Claude’s own posts can be edited, and that one doesn’t exist.');
    return post;
  }

  // `author` limits which notes may go, so Claude can only delete its own.
  async function removeNote(id, { author = '' } = {}) {
    let found = false;
    await store.update((s) => {
      const before = (s.annotations || []).length;
      s.annotations = (s.annotations || []).filter((n) => n.id !== id || (author && (n.author || 'you') !== author));
      found = s.annotations.length < before;
    });
    if (!found) throw new ValidationError('Only notes can be deleted, and that one no longer exists.');
  }

  async function customTypes(scopes) {
    const custom = ((await store.get()).annotations || []).filter((item) => item.kind === 'custom' && item.eventType);
    const types = new Map();
    for (const item of filterAnnotations(custom, { scopes })) {
      const key = item.eventType.toLowerCase();
      if (!types.has(key)) types.set(key, item.eventType);
    }
    return [...types].sort((a, b) => a[1].localeCompare(b[1])).map(([key, label]) => ({ key, label }));
  }

  return { list, registerSource, addNote, editPost, removeNote, customTypes };
}

// Keeps annotations inside [from, to] whose scope is one of `scopes` (globals
// always pass). No scopes = everything. Sorted by date, then label.
export function filterAnnotations(items, { from = '', to = '', scopes = null } = {}) {
  const wanted = scopes?.length ? new Set(scopes) : null;
  const seen = new Set();
  return items
    .filter((a) => a && DATE.test(a.date) && a.label)
    .filter((a) => (!from || a.date >= from) && (!to || a.date <= to))
    .filter((a) => !wanted || !a.scope || wanted.has(a.scope))
    .filter((a) => (seen.has(a.id) ? false : seen.add(a.id)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
}

export function githubReleases(path, { from = '', to = '' } = {}) {
  if (!path || !existsSync(path)) return [];
  const db = new DatabaseSync(path, { readOnly: true, timeout: 3000 });
  try {
    const rows = db.prepare(`
      SELECT r.name AS repo, rel.id, rel.tag_name, rel.name, substr(rel.published_at, 1, 10) AS date, rel.prerelease
      FROM releases rel JOIN repos r ON r.id = rel.repo_id
      WHERE rel.draft = 0 AND rel.published_at IS NOT NULL AND r.hidden = 0
        AND substr(rel.published_at, 1, 10) BETWEEN ? AND ?
    `).all(from || '0000-00-00', to || '9999-99-99');
    return rows.map((r) => ({
      id: `gh-${r.repo}-${r.id}`,
      date: r.date,
      label: `${r.repo.split('/').pop()} ${r.tag_name}${r.prerelease ? ' (pre-release)' : ''}`,
      kind: 'release',
      source: 'github',
      url: `https://github.com/${r.repo}/releases/tag/${encodeURIComponent(r.tag_name)}`,
      scope: `repo:${r.repo}`,
    }));
  } finally {
    db.close();
  }
}

// The versions of each listing, on the day each came out where the store says it, else on the first
// day it was seen. The first one seen is a baseline: it's here only when its own day is known.
export function extensionVersions(list) {
  return list.flatMap((ext) => {
    const name = ext.label || ext.title || 'Extension';
    const seen = new Map();
    for (const { version, date, notes } of [...(ext.versions || [])].reverse()) if (version && !seen.has(version)) seen.set(version, { date, notes });
    let prev = null;
    for (const p of ext.history || []) {
      if (!p.version) continue;
      // A store says the day it was updated, and a listing edited later isn't a new version.
      const date = prev === null ? p.out || (p.version === ext.version && isoDay(ext.updated)) : p.version !== prev ? p.date : '';
      if (date && !seen.has(p.version)) seen.set(p.version, { date });
      prev = p.version;
    }
    const event = (id, date, label, more) => ({ id: `cws-${ext.id}-${id}`, date, label, kind: 'extension', source: 'cws', place: (STORES[ext.store] || STORES.chrome).label, url: (STORES[ext.store] || STORES.chrome).url(ext.id, ext.country), scope: `ext:${ext.id}`, ...more });
    const first = firstVersion(ext)?.version;
    return [
      ...(ext.released ? [event('first', ext.released, `${name} first came out`, { first: true })] : []),
      ...[...seen].filter(([version]) => version !== first).map(([version, v]) => event(version, v.date, `${name} v${version}`, { version, ...(v.notes ? { notes: v.notes } : {}) })),
    ];
  });
}

export function annotationRoutes({ annotations }) {
  return [
    ['GET', /^\/api\/annotations$/, async ({ query }) => {
      const scopes = (query.get('scope') || '').split(',').map((s) => s.trim()).filter(Boolean);
      return { annotations: await annotations.list({ from: query.get('from') || '', to: query.get('to') || '', scopes: scopes.length ? scopes : null, author: query.get('author') || '' }) };
    }],
    ['POST', /^\/api\/annotations$/, async ({ body }) => annotations.addNote(body)],
    ['POST', /^\/api\/annotations\/([\w-]+)$/, async ({ match, body }) => annotations.editPost(match[1], body)],
    ['DELETE', /^\/api\/annotations\/([\w-]+)$/, async ({ match, query }) => {
      await annotations.removeNote(match[1], { author: query?.get('author') || '' });
      return { ok: true };
    }],
  ];
}
