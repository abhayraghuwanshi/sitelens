import { useState } from 'preact/hooks';
import { tidyDeploy } from '@shared/deploy.js';
import { BrandIcon as BrandTile } from '../components/BrandIcon.jsx';
import { SiteIcon } from '../components/SiteIcon.jsx';
import { Icon } from '../components/icons.jsx';
import { pushPanel } from './Panel.jsx';
import { GitHubState, ghKey } from './GitHubItem.jsx';
import { linkKey } from './LinkItem.jsx';

// Home's feed (server/feed.mjs): one entry per product, day and kind of news, newest first.
// Each kind has its own shape: results are figures, a change is two weeks of bars, what
// shipped is a line, an issue or pull request has its state, and a mention is quoted.
const KINDS = {
  result: { icon: 'target', group: 'results', hue: 'lilac' },
  link: { icon: 'link', group: 'results', hue: 'lilac' },
  change: { icon: 'trend', group: 'alerts', hue: 'coral' },
  ship: { icon: 'rocket', group: 'shipped', hue: 'blue' },
  issue: { icon: 'github', group: 'github', hue: 'ink' },
  pull: { icon: 'github', group: 'github', hue: 'ink' },
  talk: { icon: 'chat', group: 'talk', hue: 'mint' },
  note: { icon: 'star', group: 'other', hue: 'amber' },
};
const FILTERS = [['all', 'All'], ['results', 'Results'], ['shipped', 'Shipped'], ['github', 'Issues & pull requests'], ['talk', 'Mentions'], ['alerts', 'Alerts']];
// In one column the products come after the feed, so it starts shorter.
const DAYS_AT_ONCE = matchMedia('(max-width: 980px)').matches ? 4 : 7;
const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const plural = (n, one) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
const isAlert = (item) => item.kind === 'change' || item.entries.some((e) => e.alert);

function dayName(date, today) {
  const back = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const as = (o) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  return [back <= 0 ? 'Today' : back === 1 ? 'Yesterday' : as({ weekday: 'long' }), as({ day: 'numeric', month: 'short' })];
}

export function Feed({ feed }) {
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(DAYS_AT_ONCE);
  const items = feed.data?.items || [];
  const inFilter = (item, key) => key === 'all' || (key === 'alerts' ? isAlert(item) : KINDS[item.kind].group === key);
  const tabs = FILTERS.filter(([k]) => k === 'all' || items.some((x) => inFilter(x, k)));
  const picked = items.filter((x) => inFilter(x, filter));
  const days = [...new Set(picked.map((x) => x.date))];
  return (
    <section class="nx-home-sec k-feed" aria-label="What’s new">
      <div class="nx-feed-head">
        <h2 class="nx-label-sm">What’s new</h2>
        {tabs.length > 2 && (
          <div class="nx-feed-tabs" role="group" aria-label="Show">
            {tabs.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} class={filter === k ? 'on' : ''} onClick={() => { setFilter(k); setShown(DAYS_AT_ONCE); }}>{label}</button>)}
          </div>
        )}
      </div>
      {!feed.data ? <p class="muted small m-0">{feed.error ? `Couldn’t load what’s new: ${feed.error.message}` : 'Reading…'}</p>
        : !items.length ? <p class="muted small m-0">Nothing yet. Goals reached, UTM links, deploys, releases, posts, mentions and alerts from all your products show up here.</p>
        : days.slice(0, shown).map((date) => {
          const [name, on] = dayName(date, feed.data.today);
          return (
            <div key={date} class="nx-feed-day">
              <h3>{name} <small>{on}</small></h3>
              <div class="nx-feed-list">{picked.filter((x) => x.date === date).map((x) => <Entry key={x.id} item={x} />)}</div>
            </div>
          );
        })}
      {days.length > shown && <button type="button" class="btn nx-feed-more" onClick={() => setShown(shown + DAYS_AT_ONCE)}>Show earlier</button>}
      {feed.data?.errors?.length > 0 && <p class="muted small m-0">Some of this couldn’t be read just now: {feed.data.errors.join('; ')}</p>}
    </section>
  );
}

function Entry({ item }) {
  const { product, kind, entries, date } = item;
  const alert = entries.find((e) => e.alert);
  const posted = kind === 'talk' && entries.some((e) => e.type === 'post');
  const icon = posted ? 'megaphone' : kind === 'note' && alert ? 'bell' : KINDS[kind].icon;
  const Body = BODY[kind];
  // An issue, pull request or UTM link opens itself; with several, each line is its own link.
  const gh = kind === 'issue' || kind === 'pull';
  const utm = kind === 'link';
  const Row = (gh || utm) && entries.length > 1 ? 'div' : 'a';
  const href = Row === 'div' ? undefined : gh ? pushPanel({ kind: 'gh', key: ghKey(entries[0].repo, entries[0].number) })
    : utm ? pushPanel({ kind: 'link', key: linkKey(product.site, entries[0].name) })
    : alert ? `#/inbox?tab=alerts&open=${encodeURIComponent(alert.alert)}` : pushPanel({ kind: 'day', key: date });
  return (
    <Row class={`nx-fe k-${kind}`} href={href}>
      <span class="nx-fe-who">
        <SiteIcon site={{ id: product.site, label: product.label, host: product.site ? product.host : '', demo: product.demo }} />
        <i class={`${kind === 'change' && entries[0].up ? 'mint' : KINDS[kind].hue}${kind === 'change' && !entries[0].up ? ' down' : ''}`}><Icon name={icon} size={11} /></i>
      </span>
      <span class="nx-fe-main">
        <span class="nx-fe-top"><b>{product.label}</b> {kindName(kind, entries, posted)}{entries.some((e) => e.unread) && <em>New</em>}</span>
        <Body entries={entries} product={product} />
      </span>
    </Row>
  );
}

function kindName(kind, entries, posted) {
  if (kind === 'result') return 'Results';
  if (kind === 'link') return entries.length === 1 ? 'UTM link' : `${entries.length} UTM links`;
  if (kind === 'change') return entries[0].up ? 'Higher than usual' : 'Lower than usual';
  if (kind === 'ship') return entries.every((e) => e.type === 'deploy') ? 'Deployed' : 'Released';
  if (kind === 'issue') return entries.length === 1 ? 'Issue raised' : `${entries.length} issues raised`;
  if (kind === 'pull') return entries.length === 1 ? 'Pull request' : `${entries.length} pull requests`;
  if (kind === 'talk') return posted ? 'You posted' : entries.length === 1 ? 'Mentioned' : `${entries.length} mentions`;
  return entries.some((e) => e.alert) ? 'Alert' : entries.every((e) => e.type === 'ad') ? 'Ad started' : 'Note';
}

function Raised({ entries }) {
  const [all, setAll] = useState(false);
  const Line = entries.length > 1 ? 'a' : 'span';
  return <>
    {entries.slice(0, all ? undefined : 3).map((e) => (
      <Line key={e.number + e.repo} class="nx-fe-pull" href={Line === 'a' ? pushPanel({ kind: 'gh', key: ghKey(e.repo, e.number) }) : undefined}>
        <span><span class="nx-fe-line">{e.text || `#${e.number}`}</span><small>#{e.number}{e.by && ` by ${e.by}`}</small></span><GitHubState item={e} />
      </Line>
    ))}
    {!all && entries.length > 3 && <button type="button" class="nx-fe-all" onClick={() => setAll(true)}>{entries.length - 3} more</button>}
  </>;
}

const usualDay = (n) => (n === null ? 'Its busiest day yet' : n < 1 ? 'Usually less than 1 a day' : `Usually ${num(Math.round(n))} a day`);
function Links({ entries, site }) {
  const [all, setAll] = useState(false);
  const Line = entries.length > 1 ? 'a' : 'span';
  return <>
    {entries.slice(0, all ? undefined : 3).map((e) => (
      <Line key={e.name} class="nx-fe-pull" href={Line === 'a' ? pushPanel({ kind: 'link', key: linkKey(site, e.name) }) : undefined}>
        <span>
          <span class="nx-fe-line">{!e.first ? `${e.name} brought ${plural(e.value, 'visit')}` : e.value === 1 ? `First visit from ${e.name}` : `${e.name} brought its first ${num(e.value)} visits`}</span>
          <small>{e.first ? !/^(\(.*|direct|unknown)$/i.test(e.from) && `From ${e.from}` : usualDay(e.usual)}</small>
        </span>
        {e.days && entries.length === 1 && <Bars days={e.days} up />}
      </Line>
    ))}
    {!all && entries.length > 3 && <button type="button" class="nx-fe-all" onClick={() => setAll(true)}>{entries.length - 3} more</button>}
  </>;
}

const BODY = {
  // What people did, as figures.
  result: ({ entries }) => <span class="nx-fe-figs">{entries.map((e) => <span key={e.label}><b>{num(e.value)}</b>{e.label}</span>)}</span>,
  // Each link's first visits, or its busy day against the two weeks before it.
  link: ({ entries, product }) => <Links entries={entries} site={product.site} />,
  // The day against the two weeks before it.
  change: ({ entries: [first, ...rest] }) => (
    <span class="nx-fe-change">
      <span>
        <span class="nx-fe-line">{first.what} {first.up ? 'rose' : 'fell'} to {num(first.value)}</span>
        <small>Usually {num(first.usual >= 10 ? Math.round(first.usual) : first.usual)} a day{rest.length > 0 && `. ${rest.map((e) => `“${e.what}”`).join(' and ')} ${rest[0].up ? 'rose' : 'fell'} too`}</small>
      </span>
      {first.days && <Bars days={first.days} up={first.up} />}
    </span>
  ),
  ship: ({ entries }) => {
    const deploys = entries.filter((e) => e.type === 'deploy').map((e) => tidyDeploy(e.text));
    const other = entries.filter((e) => e.type !== 'deploy');
    const versions = deploys.map((d) => d.version).filter(Boolean);
    const said = deploys.filter((d) => d.text).map((d) => d.text);
    return <>
      {other.map((e) => <span key={e.text} class="nx-fe-line">{e.text}</span>)}
      {deploys.length === 1 && <span class="nx-fe-line">{said[0] || versions[0]}</span>}
      {deploys.length > 1 && <span class="nx-fe-line">{plural(deploys.length, 'deploy')}</span>}
      {deploys.length > 1 && <small>{said.length ? some(said.reverse()) : versions.length > 1 ? `${versions[0]} to ${versions.at(-1)}` : ''}</small>}
    </>;
  },
  issue: ({ entries }) => <Raised entries={entries} />,
  pull: ({ entries }) => <Raised entries={entries} />,
  talk: ({ entries }) => <>
    {entries.slice(0, 2).map((e) => {
      const [, where, said] = /^(Reddit|Hacker News|Product Hunt|DEV|Lobsters|X|LinkedIn|Bluesky)(?: r\/\S+)?: (.*)$/.exec(e.text) || [, '', e.text];
      const mark = { Reddit: 'reddit', 'Hacker News': 'hn', 'Product Hunt': 'producthunt' }[where];
      return <span key={e.text} class="nx-fe-quote">{mark && <BrandTile name={mark} small />}<span>{said}{where && !mark && <small>{where}</small>}</span></span>;
    })}
    {entries.length > 2 && <small>and {entries.length - 2} more</small>}
  </>,
  note: ({ entries }) => <>
    {entries.slice(0, 2).map((e) => <span key={e.text} class="nx-fe-line">{e.text}</span>)}
    {entries.length === 1 && entries[0].detail && <small>{entries[0].detail}</small>}
    {entries.length > 2 && <small>and {entries.length - 2} more</small>}
  </>,
};
const some = (list) => list.slice(0, 2).join(' · ') + (list.length > 2 ? ` and ${list.length - 2} more` : '');

export function Bars({ days, up }) {
  const top = Math.max(1, ...days);
  return (
    <span class={`nx-fe-bars${up ? ' up' : ''}`} role="img" aria-label={`The last ${days.length} days: ${days.map(num).join(', ')}`}>
      {days.map((v, i) => <i key={i} class={v ? '' : 'none'} style={{ height: `${Math.max(6, Math.round((v / top) * 100))}%` }} />)}
    </span>
  );
}

/* ---------- Beside the feed ---------- */

// Your products, one line each: visits under the name, the main result at the end. Never
// added together. `stories`: site id → its 28-day story, for the visits.
export function Products({ sites, stories, loading, feed }) {
  const known = feed.data?.products || [];
  const rows = [
    ...sites.map((s) => {
      const p = known.find((x) => x.site === s.id);
      const story = stories[s.id];
      const visits = story ? { value: story.value, label: story.metric === 'sessions' ? 'visits' : 'search clicks', previous: story.change === null ? null : story.previous } : null;
      return { key: s.id, site: s, label: p?.label || s.label, note: s.demo ? 'Sample data' : s.shared ? `Shared by ${s.shared.by}` : '', href: `#/site/${s.id}`, visits, result: p?.result, reading: loading && !story };
    }),
    ...known.filter((p) => !p.site).map((p) => ({ key: p.key, site: { label: p.label }, label: p.label, note: 'No website', href: p.href || `#/outcomes/${encodeURIComponent(p.key.replace(/^product:/, ''))}`, result: p.result })),
  ];
  return (
    <section class="nx-home-sec k-sites" aria-label="Your products">
      <h2 class="nx-label-sm">Your products <span class="nx-home-note">last 28 days</span></h2>
      <div class="nx-side-list">
        {rows.map((r) => {
          const main = r.result || r.visits;
          const under = r.note || (r.reading ? 'Reading…' : r.result && r.visits ? `${num(r.visits.value)} ${r.visits.label}` : r.site.host);
          return (
            <a key={r.key} class="nx-side-row" href={r.href}>
              <SiteIcon site={r.site} />
              <span class="nx-side-name"><b>{r.label}</b><small>{under}</small></span>
              {main ? <span class="nx-side-n"><b>{num(main.value)}</b><small>{main.label}{main.previous !== null && main.previous !== undefined && `, was ${num(main.previous)}`}</small></span> : null}
            </a>
          );
        })}
      </div>
    </section>
  );
}

// The public repos you show on Home (Account → GitHub): stars, and what moved in the last 28 days.
export function OpenSource({ feed }) {
  if (!feed.data?.github) return null;
  const repos = feed.data.openSource;
  const top = repos.slice(0, 5);
  const moved = (r) => [r.downloads > 0 && plural(r.downloads, 'download'), r.issuesOpen > 0 && plural(r.issuesOpen, 'open issue'), r.pullsOpen > 0 && plural(r.pullsOpen, 'open pull request')].filter(Boolean).join(' · ') || r.description || r.name.split('/')[0];
  return (
    <section class="nx-home-sec k-open" aria-label="Open source">
      <h2 class="nx-label-sm">Open source <span class="nx-home-note">last 28 days</span></h2>
      <div class="nx-side-list">
        {top.map((r) => (
          <a key={r.name} class="nx-side-row" href={`#/github?repo=${encodeURIComponent(r.name)}`} title={r.name}>
            <BrandTile name="github" title="GitHub" />
            <span class="nx-side-name"><b>{r.short}</b><small>{moved(r)}</small></span>
            <span class="nx-side-n"><b>{num(r.stars)}</b><small>{r.stars === 1 ? 'star' : 'stars'}{r.starsGained > 0 && `, ${num(r.starsGained)} new`}</small></span>
          </a>
        ))}
      </div>
      {!repos.length && <p class="muted small m-0">Pick the public repos you want to follow here.</p>}
      {repos.length > top.length && <a class="nx-home-more" href="#/github">All your repos →</a>}
      <a class="nx-home-more" href="#/account?i=github">Choose repos →</a>
    </section>
  );
}
