import { useEffect, useState } from 'preact/hooks';
import { curve } from '@shared/graph.js';
import { docUrl, pieces, samplePoints, waysOf } from '@shared/docs.js';
import { api } from '../api.js';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Icon } from '../components/icons.jsx';

// How the guides in shared/sitelens/docs.js are drawn in the app: whole on the Docs page and in
// the side panel, or folded beside a connection (GuideBody), whose page shows the rest itself.

// Which services this Kauzl can sign in to. Asked once; undefined until it has answered.
let asked = null;
const askSignIns = () => (asked ||= api.get('/connect').catch(() => { asked = null; return {}; }));
export function useSignIns() {
  const [can, setCan] = useState();
  useEffect(() => {
    let here = true;
    askSignIns().then((r) => here && setCan(r));
    return () => { here = false; };
  }, []);
  return can;
}

export const DocMark = ({ doc }) => (doc.brand ? <BrandIcon name={doc.brand} /> : <span class="doc-mark"><Icon name={doc.icon} size={15} /></span>);

const Words = ({ text }) => pieces(text).map((p, i) => (p.code ? <code key={i}>{p.text}</code> : p.text));

// items: [{ title, body?, href?, cta? }]
export function Steps({ items }) {
  return (
    <ol class="cx-steps">
      {items.map((s, i) => (
        <li key={i}>
          <span class="cx-step-n">{i + 1}</span>
          <div class="cx-step-body">
            <b>{s.title}</b>
            {s.body && <p class="small muted m-0"><Words text={s.body} /></p>}
          </div>
          {s.href && <a class="btn ghost" href={s.href} target="_blank" rel="noreferrer">{s.cta || 'Open'} ↗</a>}
        </li>
      ))}
    </ol>
  );
}

const W = 260, H = 64;

// One post this connection could make. The numbers are made up, and it says so.
export function SamplePost({ doc }) {
  const { title, text, line } = doc.sample;
  const points = line && samplePoints(line, W, H);
  return (
    <figure class="doc-sample">
      <figcaption>An example from your feed</figcaption>
      <div class="doc-sample-post">
        <DocMark doc={doc} />
        <div><b>{title}</b><p>{text}</p></div>
        {points && (
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            <path class="area" d={`${curve(points)}L${points.at(-1)[0]} ${H}L${points[0][0]} ${H}Z`} />
            <path class="line" d={curve(points)} />
          </svg>
        )}
      </div>
    </figure>
  );
}

export function WhatYouGet({ doc }) {
  return (
    <div class="doc-get">
      <ul class="cx-gets">{doc.gets.map((t) => <li key={t}><Icon name="check" size={13} /><span>{t}</span></li>)}</ul>
      <SamplePost doc={doc} />
    </div>
  );
}

const Said = ({ items }) => <dl class="doc-notes">{items.map((n) => <div key={n.title}><dt>{n.title}</dt><dd><Words text={n.text} /></dd></div>)}</dl>;

export const WhatItSees = ({ doc }) => <Said items={doc.sees} />;

const Code = ({ code }) => (
  <details class="doc-fold">
    <summary><b>{code.title}</b></summary>
    <div><p>{code.text}</p><div class="snippet"><pre><code>{code.value}</code></pre></div></div>
  </details>
);

const Part = ({ title, children }) => <section class="doc-part"><h3>{title}</h3>{children}</section>;

// A whole guide, without its title: whatever holds it (page, side panel) shows that.
export function DocBody({ doc }) {
  const ways = waysOf(doc, useSignIns());
  return (
    <div class="doc">
      <p class="doc-intro">{doc.intro}</p>
      {doc.gets && <Part title="What you get"><WhatYouGet doc={doc} /></Part>}
      {ways.map((w) => (
        <Part key={w.title} title={ways.length > 1 || doc.ways.length > 1 ? w.title : `Connect it ${w.title.toLowerCase()}`}>
          {w.sub && <p class="muted">{w.sub}</p>}
          <Steps items={w.steps} />
        </Part>
      ))}
      {doc.steps && <Steps items={doc.steps} />}
      {doc.code && <Code code={doc.code} />}
      {doc.sees && <Part title="What Kauzl can see"><Said items={doc.sees} /></Part>}
      {doc.fixes && <Part title="If something’s wrong"><Said items={doc.fixes} /></Part>}
      {doc.notes && (doc.steps || !doc.ways ? <Said items={doc.notes} /> : <Part title="Good to know"><Said items={doc.notes} /></Part>)}
      {doc.go && <a class="btn doc-more" href={doc.go.href}>{doc.go.label}</a>}
      {doc.more && <a class="doc-more" href={doc.more.href} target="_blank" rel="noreferrer">{doc.more.label} ↗</a>}
      <a class="doc-more" href={docUrl(doc)} target="_blank" rel="noreferrer">This guide on kauzl.com ↗</a>
    </div>
  );
}

const Fold = ({ title, sub, open = false, children }) => (
  <details class="doc-fold" open={open}>
    <summary><span><b>{title}</b>{sub && <small>{sub}</small>}</span></summary>
    <div>{children}</div>
  </details>
);

// Beside a connection: each way to connect, then answers, folded so all of it fits. Once it's
// connected the steps start closed.
export function GuideBody({ doc, connected = false }) {
  const can = useSignIns();
  if (!can) return null;
  const ways = waysOf(doc, can);
  return (
    <div class="doc">
      {ways.length > 0 && <div class="doc-folds">{ways.map((w, i) => <Fold key={w.title} title={w.title} sub={w.sub} open={!connected && i === 0}><Steps items={w.steps} /></Fold>)}{doc.code && <Code code={doc.code} />}</div>}
      {doc.steps && <><p class="doc-intro">{doc.intro}</p><Steps items={doc.steps} /></>}
      {doc.fixes && <Part title="If something’s wrong"><div class="doc-folds">{doc.fixes.map((n) => <Fold key={n.title} title={n.title}><p><Words text={n.text} /></p></Fold>)}</div></Part>}
      {doc.notes && <Part title="Good to know"><div class="doc-folds">{doc.notes.map((n) => <Fold key={n.title} title={n.title}><p><Words text={n.text} /></p></Fold>)}</div></Part>}
      {doc.more && <a class="doc-more" href={doc.more.href} target="_blank" rel="noreferrer">{doc.more.label} ↗</a>}
      <a class="doc-more" href={docUrl(doc)} target="_blank" rel="noreferrer">Read the whole guide ↗</a>
    </div>
  );
}
