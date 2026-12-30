import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store.mjs';
import { createCalendar } from '../server/calendar.mjs';
import { createAnnotations, filterAnnotations, githubReleases, extensionVersions, annotationRoutes } from '../server/annotations.mjs';
import { placeAnnotations } from '../web/src/charts/annotations.js';

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'studio-notes-'));
}

function releasesDb(dir) {
  const path = join(dir, 'github.db');
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE repos (id INTEGER PRIMARY KEY, name TEXT, hidden BOOLEAN DEFAULT 0);
    CREATE TABLE releases (repo_id INTEGER, id INTEGER, tag_name TEXT, name TEXT, published_at TEXT, prerelease BOOLEAN DEFAULT 0, draft BOOLEAN DEFAULT 0);
    INSERT INTO repos (id, name) VALUES (1, 'me/app');
    INSERT INTO repos (id, name, hidden) VALUES (2, 'me/secret', 1);
    INSERT INTO releases VALUES (1, 10, 'v1.0.0', 'First', '2026-10-01T12:00:00Z', 0, 0);
    INSERT INTO releases VALUES (1, 11, 'v1.1.0-rc', NULL, '2026-10-10T08:00:00Z', 1, 0);
    INSERT INTO releases VALUES (1, 12, 'v2.0.0', NULL, NULL, 0, 1);
    INSERT INTO releases VALUES (2, 13, 'v9', NULL, '2026-10-05T00:00:00Z', 0, 0);
  `);
  db.close();
  return path;
}

test('githubReleases: published, visible releases in range, scoped to the repo', async () => {
  const dir = await tempDir();
  try {
    const path = releasesDb(dir);
    const all = githubReleases(path);
    assert.deepEqual(all.map((a) => a.label).sort(), ['app v1.0.0', 'app v1.1.0-rc (pre-release)']);
    assert.equal(all[0].scope, 'repo:me/app');
    assert.equal(all[0].kind, 'release');
    assert.match(all.find((a) => a.date === '2026-10-01').url, /releases\/tag\/v1\.0\.0$/);
    assert.equal(githubReleases(path, { from: '2026-10-05', to: '2026-10-31' }).length, 1);
    assert.deepEqual(githubReleases(join(dir, 'missing.db')), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('extensionVersions: marks the first day of each new version, not the baseline', () => {
  const out = extensionVersions([{
    id: 'a'.repeat(32), label: 'Cooldesk',
    history: [{ date: '2026-10-01', version: '1.0' }, { date: '2026-10-02', version: '1.0' }, { date: '2026-10-03', version: '1.1' }, { date: '2026-10-04' }],
  }]);
  assert.equal(out.length, 1);
  assert.deepEqual({ date: out[0].date, label: out[0].label, scope: out[0].scope, kind: out[0].kind },
    { date: '2026-10-03', label: 'Cooldesk v1.1', scope: `ext:${'a'.repeat(32)}`, kind: 'extension' });
});

test('filterAnnotations: range, scope (globals always pass), dedupe and sort', () => {
  const items = [
    { id: '1', date: '2026-10-05', label: 'b', scope: 'site:x' },
    { id: '2', date: '2026-10-02', label: 'global' },
    { id: '3', date: '2026-10-03', label: 'other', scope: 'site:y' },
    { id: '1', date: '2026-10-05', label: 'b', scope: 'site:x' },
    { id: '4', date: '2026-09-01', label: 'old' },
    { id: '5', date: 'bad', label: 'nope' },
  ];
  assert.deepEqual(filterAnnotations(items, { from: '2026-10-01', to: '2026-10-31', scopes: ['site:x'] }).map((a) => a.id), ['2', '1']);
  assert.deepEqual(filterAnnotations(items).map((a) => a.id), ['4', '2', '3', '1']);
});

test('annotations: notes round-trip, custom sources merge, a failing source is skipped', async () => {
  const dir = await tempDir();
  try {
    const store = createStore(dir);
    const annotations = createAnnotations({ store, log: {} });
    annotations.registerSource('vercel', async () => [{ id: 'dep-1', date: '2026-10-04', label: 'Deploy', kind: 'deploy', source: 'vercel', scope: 'site:x' }]);
    annotations.registerSource('broken', async () => { throw new Error('boom'); });

    const [get, post, , del] = annotationRoutes({ annotations });
    const note = await post[2]({ body: { date: '2026-10-03', label: '  Posted on Reddit ', scope: 'site:x' } });
    assert.equal(note.label, 'Posted on Reddit');
    await post[2]({ body: { date: '2026-10-06', label: 'Global note' } });
    await assert.rejects(post[2]({ body: { date: '10/3', label: 'x' } }), /date/);
    await assert.rejects(post[2]({ body: { date: '2026-10-03', label: 'x', scope: 'nope' } }), /Scope/);

    const query = new URLSearchParams({ from: '2026-10-01', to: '2026-10-31', scope: 'site:x' });
    const { annotations: list } = await get[2]({ query });
    assert.deepEqual(list.map((a) => a.label), ['Posted on Reddit', 'Deploy', 'Global note']);
    assert.equal(list[0].kind, 'note');

    const other = await get[2]({ query: new URLSearchParams({ scope: 'site:y' }) });
    assert.deepEqual(other.annotations.map((a) => a.label), ['Global note']);

    await del[2]({ match: [null, note.id] });
    await assert.rejects(del[2]({ match: [null, 'dep-1'] }), /Only notes/);
    assert.equal((await store.get()).annotations.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('annotations: Claude notes keep a body, filter by author, and Claude can delete only its own', async () => {
  const dir = await tempDir();
  try {
    const store = createStore(dir);
    const annotations = createAnnotations({ store, log: {} });
    const mine = await annotations.addNote({ date: '2026-10-14', label: 'Launch day' });
    const claude = await annotations.addNote({ date: '2026-10-14', label: 'HN drove the spike', body: 'Sessions +47%.\n- news.ycombinator.com +612', author: 'claude', via: 'app', model: 'claude-opus-5-5', scope: 'site:x' });
    assert.equal(claude.kind, 'claude');
    assert.equal(claude.via, 'app');
    assert.match(claude.createdAt, /^\d{4}-/);
    assert.equal(mine.author, undefined);
    await assert.rejects(annotations.addNote({ date: '2026-10-14', label: 'x', author: 'robot' }), /Author/);
    await assert.rejects(annotations.addNote({ date: '2026-10-14', label: 'x', author: 'claude', body: 'y'.repeat(4001) }), /under 4000/);

    const all = await annotations.list({ from: '2026-10-01', to: '2026-10-31' });
    assert.deepEqual(all.map((a) => a.kind).sort(), ['claude', 'note']);
    const onlyClaude = await annotations.list({ author: 'claude', scopes: ['site:x'] });
    assert.deepEqual(onlyClaude.map((a) => a.id), [claude.id]);
    assert.deepEqual((await annotations.list({ author: 'claude', scopes: ['site:y'] })).map((a) => a.id), []);

    await assert.rejects(annotations.removeNote(mine.id, { author: 'claude' }), /no longer exists/);
    await annotations.removeNote(claude.id, { author: 'claude' });
    assert.deepEqual((await store.get()).annotations.map((n) => n.id), [mine.id]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('placeAnnotations: groups by matching chart date; hourly charts use the first hour', () => {
  const a = { id: 'a', date: '2026-10-02', label: 'A' };
  const b = { id: 'b', date: '2026-10-02', label: 'B' };
  const c = { id: 'c', date: '2026-12-25', label: 'off chart' };
  assert.deepEqual(placeAnnotations([a, b, c], ['2026-10-01', '2026-10-02']), [{ i: 1, items: [a, b] }]);
  assert.deepEqual(placeAnnotations([a], ['20261002', '20261002']), [{ i: 0, items: [a] }]);
  assert.deepEqual(placeAnnotations([a], []), []);
});

test('addNote: keeps an http(s) link with the note, refuses anything else', async () => {
  const dir = await tempDir();
  try {
    const store = createStore(dir);
    const notes = createAnnotations({ store });
    const note = await notes.addNote({ date: '2026-11-14', label: 'Sent the newsletter', url: 'https://buttondown.com/kauzl/archive/1', scope: 'site:abc' });
    assert.equal(note.url, 'https://buttondown.com/kauzl/archive/1');
    assert.equal((await notes.list({ scopes: ['site:abc'] }))[0].url, note.url);
    await assert.rejects(notes.addNote({ date: '2026-11-14', label: 'x', url: 'javascript:alert(1)' }), /http/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('custom events persist their values and expose site-scoped, case-insensitive event types', async () => {
  const dir = await tempDir();
  try {
    const store = createStore(dir);
    const annotations = createAnnotations({ store });
    const site = await store.saveSite({ id: 'a', label: 'Site A', host: 'a.example' });
    const date = '2026-10-12';
    const add = (eventType, scope, value) => annotations.addNote({ kind: 'custom', label: 'Launch', date, eventType, scope, value });
    const scope = `site:${site.id}`;
    await add('Newsletter', scope);
    await add('newsletter', scope, 0);
    await add('Paid ad', 'site:b', 2.5);
    await assert.rejects(add('Newsletter', 'site:a', -1), /Enter a value/);
    const reopened = createAnnotations({ store: createStore(dir) });
    const events = await reopened.list({ from: date, to: date, scopes: [scope] });
    assert.deepEqual(events.map(({ kind, value }) => [kind, value]), [['custom', 1], ['custom', 0]]);
    const calendar = createCalendar({ store, annotations: reopened, now: () => Date.parse(date + 'T18:00:00Z') });
    const timeline = await calendar.events({ site: site.id, from: date, to: date });
    assert.deepEqual(timeline.customTypes, [{ key: 'newsletter', label: 'Newsletter' }]);
    assert.deepEqual(timeline.events.map(({ eventType, value }) => [eventType, value]), [['Newsletter', 1], ['newsletter', 0]]);
    const later = await calendar.events({ site: site.id, from: '2026-10-11', to: '2026-10-11' });
    assert.deepEqual(later.customTypes, timeline.customTypes);
    assert.deepEqual(later.events, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
