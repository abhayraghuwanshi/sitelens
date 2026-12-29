import { Badge, Glyph, ICON } from './looks.jsx';
import { useData } from './data.js';
import { lastOn } from './Look.jsx';
import { Rows } from './motion.jsx';
import { say } from './words.js';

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
