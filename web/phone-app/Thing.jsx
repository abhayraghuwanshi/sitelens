import { Badge, Glyph, ICON } from './looks.jsx';
import { useData } from './data.js';
import { lastOn } from './Look.jsx';
import { Row } from './News.jsx';
import { Rows } from './motion.jsx';
import { say } from './words.js';

// One of your products or open-source repos: how it's doing, what happened lately, and where to go from it.
export function Thing({ is, thing: { kind, it, rows }, graph, goals, show, close }) {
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
          {rows.length ? <Rows className="posts" items={rows} id={(r) => r.id} row={(r) => <Row r={{ ...r, metric: '' }} when={r.on} show={show} />} />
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

// One UTM link: how many it brought, on which days, and from where.
export function LinkSheet({ is, link, graph, close }) {
  const { data, error, retry } = useData(`/phone/link?${new URLSearchParams({ site: link.site, name: link.name })}`);
  const top = Math.max(1, ...(data?.days || []));
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label={link.name}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card goals thing">
        <header><span class="grow"><h2 class="one">{link.name}</h2><small class="one">UTM link to {link.product}</small></span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        <div class="scrolls link-now">
          {error ? <div class="quiet"><p>Couldn’t load this link.</p><button type="button" class="more" onClick={retry}>Try again</button></div>
            : !data ? <div class="wait-short" role="status" aria-label="Loading" /> : (
              <>
                <div class="facts">
                  <p><b>{say(data.total)}</b><small>{data.total === 1 ? 'visit' : 'visits'} since {lastOn(data.first)}</small></p>
                  {data.total > data.best.value && <p><b>{say(data.best.value)}</b><small>on its best day, {lastOn(data.best.date)}</small></p>}
                </div>
                <h3>Last 28 days</h3>
                <div class="link-days" role="img" aria-label={`Visits a day from ${lastOn(data.start)} to today: ${data.days.join(', ')}`}>{data.days.map((n, i) => <i key={i} class={n ? '' : 'none'} style={{ height: `${n ? Math.max(6, Math.round((n / top) * 100)) : 3}%` }} />)}</div>
                <p class="link-ends"><span>{lastOn(data.start)}</span><span>Today</span></p>
                <h3>Where people clicked it</h3>
                <Rows items={data.from} id={(r) => r.name} row={(r) => <><Badge kind={r.place} /><span class="grow one">{r.name}</span><b>{say(r.n)}</b></>} />
              </>
            )}
        </div>
        <div class="thing-to"><button type="button" class="wide main" onClick={() => graph({ site: link.site, metric: 'visits', look: 'link' })}>All your UTM links</button></div>
      </div>
    </div>
  );
}
