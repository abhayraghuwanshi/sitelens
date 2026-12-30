import { useEffect, useState } from 'preact/hooks';
import { usePersistent } from '../hooks.js';
import { Page } from '../next/Page.jsx';
import { pushPanel } from '../next/Panel.jsx';
import { Icon } from '../components/icons.jsx';
import { DOCS, DOC_GROUPS, docOf } from '@shared/docs.js';
import { DocBody, DocMark, GuideBody } from './docs.jsx';

// #/docs lists every guide; #/docs?d=<key> opens one beside the list.
export function DocsPage({ params }) {
  const doc = docOf(params.get('d')) || docOf('how');
  const setup = doc.group !== 'Start here' && doc.key !== 'mcp';
  return (
    <Page title="Docs" sub="How Kauzl works, how to connect each source, and how your data is kept safe">
      <div class="docs">
        <nav class="docs-nav" aria-label="Guides">
          {DOC_GROUPS.map((g) => (
            <section key={g}>
              <h2 class="nx-label-sm">{g}</h2>
              {DOCS.filter((d) => d.group === g).map((d) => (
                <a key={d.key} href={`#/docs?d=${d.key}`} class={d === doc ? 'on' : ''} aria-current={d === doc ? 'page' : undefined}><DocMark doc={d} /><span>{d.title}</span></a>
              ))}
            </section>
          ))}
        </nav>
        <article class="docs-main card card-plain" aria-label={doc.title}>
          <header><h2>{doc.title}</h2>
            {(setup || doc.key === 'mcp') && <a class="btn" href={doc.key === 'mcp' ? '#/account?tab=mcp' : `#/account?i=${doc.key}`}>Open this connection</a>}
          </header>
          <DocBody doc={doc} />
        </article>
      </div>
    </Page>
  );
}

function useWide(query) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const set = () => setOn(m.matches);
    m.addEventListener('change', set);
    return () => m.removeEventListener('change', set);
  }, [query]);
  return on;
}

// A connection with its guide beside it, so the steps stay in view while you fetch a key.
// With no room for two columns, the guide opens in the side panel instead.
export function WithGuide({ guide, back, connected = false, children }) {
  const doc = docOf(guide);
  const wide = useWide('(min-width: 1040px)');
  const [open, setOpen] = usePersistent('guide-open', true);
  const beside = Boolean(doc) && wide && open;
  return (
    <div class={`cx-with${beside ? ' beside' : ''}`}>
      <div class="cx-page">
        <div class="cx-top">
          {back || <span />}
          {doc && !beside && (wide
            ? <button type="button" class="btn ghost" onClick={() => setOpen(true)}><Icon name="panelRight" size={14} /> Show the guide</button>
            : <a class="btn ghost" href={pushPanel({ kind: 'doc', key: doc.key })}>{connected ? 'Guide' : 'How to connect'}</a>)}
        </div>
        {children}
      </div>
      {beside && (
        <aside class="cx-guide card card-plain" aria-label={`Guide: ${doc.title}`}>
          <header>
            <h2>{connected ? 'Guide' : 'How to connect'}</h2>
            <a class="nx-icon-btn" href={`#/docs?d=${doc.key}`} aria-label="Open in Docs" title="Open in Docs"><Icon name="external" size={13} /></a>
            <button type="button" class="nx-icon-btn" aria-label="Hide the guide" title="Hide the guide" onClick={() => setOpen(false)}><Icon name="x" size={14} /></button>
          </header>
          <GuideBody key={`${doc.key}${connected}`} doc={doc} connected={connected} />
        </aside>
      )}
    </div>
  );
}
