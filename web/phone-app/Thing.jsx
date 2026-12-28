import { Row } from './News.jsx';
import { Glyph, ICON } from './looks.jsx';
import { Rows } from './motion.jsx';
import { say } from './words.js';

// One of your products or open-source repos: how it's doing, what happened lately, and where to go from it.
export function Thing({ is, thing: { kind, it, rows }, graph, goals, close }) {
  const repo = kind === 'repo';
  const facts = repo
    ? [[it.stars, it.stars === 1 ? 'star' : 'stars'], [it.gained, 'new stars'], [it.downloads, 'downloads'], [it.issues, it.issues === 1 ? 'open issue' : 'open issues'], [it.pulls, it.pulls === 1 ? 'open pull request' : 'open pull requests']].filter(([n], i) => !i || n > 0)
    : it.value === null ? [] : [[it.value, it.label], ...(it.was === null ? [] : [[it.was, 'the 28 days before']])];
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label={it.name}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card goals thing">
        <header><span class="grow"><h2 class="one">{it.name}</h2><small class="one">{repo ? it.full : it.host || 'No website'}</small></span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        <div class="scrolls">
          {repo && it.about && <p class="note">{it.about}</p>}
          {facts.length > 0 && <div class="facts">{facts.map(([n, text]) => <p key={text}><b>{say(n)}</b><small>{text}</small></p>)}</div>}
          <h3>Lately</h3>
          {rows.length ? <Rows className="two" items={rows} id={(r) => r.id} row={(r) => <Row r={{ ...r, metric: '' }} lead={r.on} />} />
            : <p class="note">Nothing in the last 8 weeks.</p>}
        </div>
        <div class="thing-to">
          {repo ? <a class="wide main" href={it.url} target="_blank" rel="noopener" draggable={false}>Open on GitHub</a>
            : it.site ? <button type="button" class="wide main" onClick={() => graph({ site: it.site, metric: it.metric })}>See the graph</button> : null}
          {!repo && goals && <button type="button" class="wide" onClick={goals}>Set goals</button>}
          {!repo && it.host && <a class="wide" href={`https://${it.host}`} target="_blank" rel="noopener" draggable={false}>Open the site</a>}
        </div>
      </div>
    </div>
  );
}
