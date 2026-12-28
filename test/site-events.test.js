import { test } from 'node:test';
import assert from 'node:assert/strict';

// The public pages' own events must be Google tag commands: a plain { event } on the
// dataLayer is only a Tag Manager trigger, and reaches no report without one.
test('a sign-in is sent to GA4 as an event, then the page moves on once', async () => {
  const moved = [];
  globalThis.window = globalThis;
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {} });
  globalThis.document = { body: { dataset: { event: 'login', eventDetail: 'google', then: '/' } }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  globalThis.location = { replace: (to) => moved.push(to), href: 'https://kauzl.com/signed-in', host: 'kauzl.com' };
  const { track } = await import('../tools/assets/site.js');
  const [command, name, params] = globalThis.dataLayer[0];
  assert.equal(Object.prototype.toString.call(globalThis.dataLayer[0]), '[object Arguments]');
  assert.deepEqual([command, name, params.method, params.detail], ['event', 'login', 'google', undefined]);
  params.event_callback();
  params.event_callback();
  assert.deepEqual(moved, ['/']);
  track('tool_result', { detail: 'x' });
  assert.deepEqual([...globalThis.dataLayer[1]].slice(0, 2), ['event', 'tool_result']);
});
