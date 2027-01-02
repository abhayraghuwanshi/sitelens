import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAnnotations } from '../server/annotations.mjs';
import { claudePosts, postParts } from '../server/claude-post.mjs';
import { buildFeed } from '../server/feed.mjs';
import { bitsOf, happened } from '../server/phone-home-news.mjs';
import { createStore } from '../server/store.mjs';
import { claudeFigures, inline, labelsOf, leadOf, plainText, textBlocks, wasText } from '../shared/sitelens/claude-post.js';

const shop = { key: 'site:s1', label: 'Shop', site: 's1' };
const written = (extra) => ({ id: 'note-1', date: '2026-12-20', kind: 'claude', author: 'claude', label: 'Bing brought twice the visits', body: 'It works.', scope: 'site:s1', createdAt: '2026-12-28T12:00:00.000Z', ...extra });
const posts = (notes, to = '2026-12-28') => claudePosts(notes, { from: '2026-12-01', to, productOf: () => shop });

test('a post by Claude is news on the day it was written, first and on its own', () => {
  const deploy = { id: 'd', date: '2026-12-28', kind: 'deploy', label: 'Deploy v1', scope: 'site:s1' };
  const events = [deploy, { ...written(), scope: 'site:s1' }];
  const items = buildFeed({ written: posts([written(), written({ id: 'note-2', createdAt: '2026-12-28T13:00:00.000Z' }), { id: 'mine', date: '2026-12-28', label: 'Mine' }]), events, ownerOf: () => shop });
  assert.deepEqual(items.map((x) => [x.date, x.kind, x.entries.length]), [['2026-12-28', 'claude', 1], ['2026-12-28', 'claude', 1], ['2026-12-28', 'ship', 1]]);
  assert.deepEqual([items[0].entries[0].note, items[0].entries[0].about, items[0].id], ['note-2', '2026-12-20', '2026-12-28:claude:site:s1:note-2']);
});

test('an edited post is news again, and one from before the feed starts is not in it', () => {
  const [again] = posts([written({ createdAt: '2026-11-02T12:00:00.000Z', updatedAt: '2026-12-27T12:00:00.000Z' })]);
  assert.deepEqual([again.date, again.entries[0].edited], ['2026-12-27', true]);
  assert.equal(posts([written({ createdAt: '2026-11-02T12:00:00.000Z' })]).length, 0);
});

test('labels, figures, people and a list are checked and tidied', () => {
  const got = postParts({
    labels: ['good news', 'Good News', ' Reddit '],
    figures: [{ label: 'Visits', value: 167, was: 84, days: [1, 2, 3], junk: 1 }, { label: 'Came back', value: '6 of 16' }],
    people: { count: 16, highlight: 6, caption: 'Six came back.' },
    list: { title: 'Searches', rows: [{ name: 'window manager', value: 24 }] },
  });
  assert.deepEqual(got.labels, ['Good news', 'Reddit']);
  assert.deepEqual(got.figures, [{ label: 'Visits', value: 167, was: 84, days: [1, 2, 3] }, { label: 'Came back', value: '6 of 16' }]);
  assert.deepEqual([got.people.highlight, got.list.rows[0].value], [6, 24]);
  assert.deepEqual(postParts({}), {});
  assert.deepEqual(postParts({ labels: [], people: null }), { labels: undefined, people: undefined });
  for (const [bad, why] of [
    [{ labels: ['a', 'b', 'c', 'd', 'e'] }, /at most 4 labels/], [{ labels: 'Good news' }, /must be a list/],
    [{ figures: [{ value: 3 }] }, /needs a label/], [{ figures: [{ label: 'Visits' }] }, /needs a value/],
    [{ figures: [{ label: 'Visits', value: 3, days: [1, 'two'] }] }, /days are/], [{ figures: [{ label: 'Visits', value: 3, unit: 'km' }] }, /unit/],
    [{ people: { count: 3, highlight: 4, caption: 'x' } }, /no more than the count/], [{ people: { count: 3 } }, /caption/],
    [{ list: { rows: [{ value: 1 }] } }, /needs a name/],
  ]) assert.throws(() => postParts(bad), why);
});

test('Claude edits only its own posts, and only what it gives', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'claude-post-'));
  try {
    const notes = createAnnotations({ store: createStore(dir), log: {} });
    const mine = await notes.addNote({ date: '2026-12-20', label: 'Mine' });
    const its = await notes.addNote({ date: '2026-12-20', label: 'Up', body: 'Why', author: 'claude', labels: ['Idea'], people: { count: 2, caption: 'Two people' } });
    const next = await notes.editPost(its.id, { figures: [{ label: 'Visits', value: 3 }], people: null });
    assert.deepEqual([next.label, next.body, next.labels, next.figures.length, next.people, Boolean(next.updatedAt)], ['Up', 'Why', ['Idea'], 1, undefined, true]);
    await assert.rejects(notes.editPost(mine.id, { label: 'Hacked' }), /own posts/);
    await assert.rejects(notes.editPost(its.id, {}), /what to change/);
    await assert.rejects(notes.editPost(its.id, { label: ' ' }), /title/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('labels have their colour, and a post without any is a note', () => {
  assert.deepEqual(labelsOf({ labels: ['heads up', 'Reddit'] }), [{ text: 'Heads up', tone: 'warn' }, { text: 'Reddit', tone: '' }]);
  assert.deepEqual(labelsOf({}).map((l) => l.text), ['Note']);
});

test('numbers say what they were', () => {
  assert.equal(wasText({ value: 167, was: 84 }), 'Was 84 before, up 99%');
  assert.equal(wasText({ value: 5, was: 5 }), 'Was 5 before, about the same');
  assert.equal(wasText({ value: 5, was: 0 }), 'Was 0 before');
  assert.equal(wasText({ value: 5 }), '');
  assert.deepEqual(claudeFigures([{ label: 'Click rate', value: 4.25, unit: '%', note: '28 days' }]).map((f) => [f.value, f.note]), [['4.3%', '28 days']]);
});

test('light Markdown: headings, lists, tables, links, and nothing else', () => {
  const text = 'It grew.\n\nWhere from\n- **Bing**: 40\n- [HN](https://x.test/a)\n\n| Page | Visits |\n|---|---|\n| /a | 3 |\n\n## Next\n1. Post again';
  assert.deepEqual(textBlocks(text).map((b) => [b.type, b.items?.length ?? b.rows?.length ?? b.text]), [['p', 'It grew.'], ['h', 'Where from'], ['ul', 2], ['table', 1], ['h', 'Next'], ['ol', 1]]);
  assert.deepEqual(textBlocks('All quiet.\nWhat I checked:\n- Visits').map((b) => [b.type, b.text]), [['p', 'All quiet.'], ['h', 'What I checked'], ['ul', undefined]]);
  assert.deepEqual(inline('a **b** `c` *d*').map((p) => p.is), ['', 'b', '', 'code', '', 'em']);
  assert.deepEqual(inline('[go](https://x.test)')[0], { is: 'a', text: 'go', href: 'https://x.test' });
  assert.equal(inline('[go](javascript:alert(1))')[0].is, '');
  assert.deepEqual(inline('2 * 3 * 4').map((p) => p.is), ['']);
  assert.equal(plainText('## Hi\n- **a** [b](https://x.test)'), 'Hi\n• a b');
});

test('the feed shows how a long post starts, and says there is more', () => {
  assert.deepEqual(leadOf('Short.'), { blocks: [{ type: 'p', text: 'Short.' }], more: false });
  const long = leadOf(`Start.\n\n## Why\n${'word '.repeat(100)}`);
  assert.deepEqual([long.blocks.map((b) => b.text), long.more], [['Start.'], true]);
  assert.deepEqual([leadOf('- a\n- b\n- c\n- d\n- e').blocks[0].items.length, leadOf('- a\n- b\n- c\n- d\n- e').more], [4, true]);
});

test('on the phone it is a card with its labels and numbers, and opens in the app', () => {
  const bits = bitsOf(posts([written({ labels: ['Good news'], figures: [{ label: 'Visits', value: 167, was: 84 }] })]));
  const [card] = happened({ bits, day: '2026-12-27', ctx: { today: '2026-12-28', own: '' } }).cards;
  assert.deepEqual([card.title, card.labels, card.when, card.product, card.under[0].value, card.text], ['Bing brought twice the visits', ['Good news'], 'Shop, today', 'Claude', '167', 'It works.']);
  assert.equal(card.open.thing.post.figures[0].was, 84);
  assert.equal(happened({ bits, day: '2026-12-30', ctx: { today: '2026-12-31', own: '' } }).cards.length, 0);
});
