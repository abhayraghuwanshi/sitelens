import { useEffect, useRef } from 'preact/hooks';
import { useBottomSheet } from './sheet.js';
import { go } from './trail.js';
import { Icon } from '../components/icons.jsx';
import { PageTimeline } from './PageTimeline.jsx';
import { GitHubItem, ghOf } from './GitHubItem.jsx';
import { LinkItem, linkOf } from './LinkItem.jsx';
import { AskPost, postDay, postName } from './AskPost.jsx';
import { DayBody } from './DayBody.jsx';
import { docOf } from '@shared/docs.js';
import { DocBody } from '../docs/docs.jsx';

// One side panel for the whole app (docs/redesign/prototype.html → places and one panel).
// Only the sidebar changes the place; a post, a day or a page clicked anywhere opens
// here, over the current place, and following one thing to the next pushes onto a trail:
//   ‹ back   Sun 15 Nov › /blog/x   Open ↗   ✕
// "Open ↗" is the only deliberate jump to the item's full place. On phones it's a sheet.
// The trail lives in the address (?panel=day:2026-11-15,page:%2Fblog%2Fx),
// so it can be linked and Back walks it; closing it goes back to the page under it (trail.js).
const KINDS = new Set(['day', 'page', 'doc', 'gh', 'link', 'ask']);
const KIND_LABEL = { day: 'Day', page: 'Page', doc: 'Guide', gh: 'GitHub', link: 'UTM link', ask: 'Post' };
const fmtD = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });

export function parsePanel(value) {
  return String(value || '').split(',').filter(Boolean).map((part) => {
    const i = part.indexOf(':');
    return { kind: part.slice(0, i), key: decodeURIComponent(part.slice(i + 1)) };
  }).filter((x) => KINDS.has(x.kind) && x.key).slice(-8);
}
const encode = (items) => items.map((x) => `${x.kind}:${encodeURIComponent(x.key)}`).join(',');

// The current address with the panel's trail replaced ([] closes it).
export function panelHref(items) {
  const [path, search = ''] = location.hash.replace(/^#/, '').split('?');
  const p = new URLSearchParams(search);
  if (items.length) p.set('panel', encode(items));
  else p.delete('panel');
  const q = p.toString();
  return `#${path || '/'}${q ? `?${q}` : ''}`;
}

// The address that opens an item on top of the trail. An item already on the trail is
// gone back to instead of being added twice.
export function pushPanel(item) {
  const search = location.hash.split('?')[1] || '';
  const items = parsePanel(new URLSearchParams(search).get('panel'));
  const at = items.findIndex((x) => x.kind === item.kind && x.key === item.key);
  return panelHref(at >= 0 ? items.slice(0, at + 1) : [...items, item]);
}

// "#/site/<id>/pages?article=%2Fx" → "/x": an in-app link to a page's view.
export function pageOfLink(link) {
  const m = /^#\/site\/[\w-]+\/pages\?(.*)$/.exec(String(link || ''));
  if (!m) return '';
  const p = new URLSearchParams(m[1]);
  return p.get('edit') ? '' : p.get('article') || p.get('path') || '';
}

export function SidePanel({ site, params }) {
  const items = parsePanel(params.get('panel'));
  const box = useRef(null);
  const top = items.at(-1);
  const close = () => go(panelHref([]));
  useBottomSheet(box, close, { open: Boolean(top) });
  useEffect(() => {
    if (!top) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    addEventListener('keydown', onKey);
    box.current?.focus();
    return () => removeEventListener('keydown', onKey);
  }, [top?.kind, top?.key]);
  if (!top) return null;

  const scope = site?.id || 'all';
  const label = (x) => (x.kind === 'ask' ? postName(x.key) : x.kind === 'link' ? linkOf(x.key)?.name || 'UTM link' : x.kind === 'gh' ? ghOf(x.key)?.name || 'GitHub' : x.kind === 'doc' ? docOf(x.key)?.title || 'Guide' : x.kind === 'day' ? fmtD(x.key) : x.key);
  const full = top.kind === 'gh' ? '' : top.kind === 'ask' ? postDay(top.key) : top.kind === 'link' ? (linkOf(top.key) ? `#/site/${encodeURIComponent(linkOf(top.key).site)}/traffic` : '') : top.kind === 'doc' ? `#/docs?d=${top.key}` : top.kind === 'day' ? (site ? `#/site/${site.id}/timeline?day=${top.key}&month=${top.key.slice(0, 7)}` : `#/timeline?day=${top.key}&month=${top.key.slice(0, 7)}`)
    : site ? `#/site/${site.id}/pages?article=${encodeURIComponent(top.key)}` : '';

  let body;
  if (top.kind === 'doc') body = docOf(top.key) ? <DocBody doc={docOf(top.key)} /> : <p class="muted">That guide isn’t there any more.</p>;
  else if (top.kind === 'gh') body = <GitHubItem key={top.key} id={top.key} site={site} />;
  else if (top.kind === 'ask') body = <AskPost key={top.key} id={top.key} />;
  else if (top.kind === 'link') body = <LinkItem key={top.key} id={top.key} />;
  else if (top.kind === 'day') body = <DayBody scope={scope} site={site} date={top.key} />;
  else body = site ? <PageTimeline key={top.key} site={site} path={top.key} /> : <p class="muted">Pick a site to open its pages.</p>;

  return (
    <div class="nx-drawer-wrap">
      <a class="nx-drawer-scrim" href={panelHref([])} aria-label="Close the panel" tabIndex={-1} />
      <aside ref={box} tabIndex={-1} class={`nx-drawer sp${top.kind === 'page' ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={label(top)}>
        <span class="nx-grab nx-drawer-grab" aria-hidden="true" />
        <header class="sp-h">
          <div class="sp-bar">
            {items.length > 1 && <a class="nx-icon-btn" href={panelHref(items.slice(0, -1))} aria-label={`Back to ${label(items.at(-2))}`}><Icon name="chevron" size={14} class="flip" /></a>}
            <nav class="sp-trail" aria-label="Where you came from">
              {items.slice(0, -1).map((x, i) => <span key={i}><a href={panelHref(items.slice(0, i + 1))}>{label(x)}</a><i aria-hidden="true">›</i></span>)}
              <span class="sp-kind">{KIND_LABEL[top.kind]}</span>
            </nav>
            {full && <a class="btn sp-open" href={full}>Open <Icon name="external" size={11} /></a>}
            <a class="nx-icon-btn" href={panelHref([])} aria-label="Close"><Icon name="x" size={14} /></a>
          </div>
          <h2 class="sp-title" aria-current="page">{label(top)}</h2>
        </header>
        <div class="nx-drawer-body">{body}</div>
      </aside>
    </div>
  );
}
