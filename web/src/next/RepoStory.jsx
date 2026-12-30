// GitHub: what's going on with your repos, and with one of them (server/github-story.mjs writes it).
import { useState } from 'preact/hooks';
import { formatRelative } from '@shared/format.js';
import { api, qs } from '../api.js';
import { dayLabel } from '../day.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { useAnnotations } from '../components/Annotations.jsx';
import { GitHubState, ghKey } from './GitHubItem.jsx';
import { pushPanel } from './Panel.jsx';
import { Ask, Cards, Days, Glance, Lead, Part, Ranked, Released, Story } from './Story.jsx';

const Mark = () => <BrandIcon name="github" small />;
const FEW = 5;

// Issues and pull requests, each with who spoke last. A click opens it beside the page.
function Asked({ rows, repo = false }) {
  const [all, setAll] = useState(false);
  const list = all ? rows : rows.slice(0, FEW);
  return (
    <>
      <ul class="st-asks">
        {list.map((r) => (
          <li key={`${r.repo}#${r.number}`}>
            <a href={pushPanel({ kind: 'gh', key: ghKey(r.repo, r.number) })}>
              <b>{r.title}</b>
              {r.text && <q>{r.text}</q>}
              <small>{r.who}{repo && ` · ${r.repo.split('/')[1]}`}</small>
            </a>
            <GitHubState item={r} />
          </li>
        ))}
      </ul>
      {rows.length > list.length && <button type="button" class="link-btn" onClick={() => setAll(true)}>{rows.length - list.length} more</button>}
    </>
  );
}

// What a bot sent or nobody touched for a month: one line until you want it.
function Older({ title, text, rows, repo }) {
  const [open, setOpen] = useState(false);
  return (
    <Part title={title} text={text}>
      {open ? <Asked rows={rows} repo={repo} /> : <button type="button" class="link-btn" onClick={() => setOpen(true)}>Show {rows.length === 1 ? 'it' : 'them'}</button>}
    </Part>
  );
}

// When Kauzl last looked, and looking again.
function Synced({ sync, onSynced }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(0);
  const at = now || sync.lastRun || (sync.data.lastSync ? Date.parse(sync.data.lastSync) : 0);
  async function run() {
    setBusy(true); setError('');
    try { await api.post('/github/sync'); setNow(Date.now()); onSynced(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }
  const failed = error || sync.lastError;
  return (
    <>
      <p>{sync.running || busy ? 'Kauzl is looking at GitHub…' : at ? Date.now() - at < 2 * 3600_000 ? `Kauzl looked ${formatRelative(at)}. It looks every hour.` : `Kauzl last looked ${formatRelative(at)}. It usually looks every hour.` : 'Kauzl hasn’t looked yet.'}</p>
      {failed && <p class="text-bad">{failed}</p>}
      {sync.tokenSource && <button type="button" disabled={busy || sync.running} onClick={run}>Look now</button>}
    </>
  );
}

// `site`: only that product's repos. With one repo, its page is the product's GitHub page.
export function Repos({ range, site, sync }) {
  const data = useAsync(() => api.get(`/github/stories${qs({ range, site })}`), [range, site]);
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading height={360} />;
  const { repos, quiet, waiting, older, scope, blocked } = data.data;
  if (site && repos.length === 1 && !quiet.length) return <Repo name={repos[0].id} range={range} site={site} sync={sync} />;
  const href = (id) => `#/github${qs({ repo: id, site })}`;
  const pick = scope && `#/settings?tab=sites&edit=${scope.siteId}`;
  if (!repos.length) {
    return (
      <div class="state">
        <h3>{scope ? `No repo belongs to ${scope.host || 'this product'} yet` : 'No repos yet'}</h3>
        <p>{scope?.note || (scope ? 'Pick its repos, and their stars, downloads and issues come in here.' : 'Kauzl hasn’t found any on your GitHub account.')}</p>
        {scope ? <><a class="btn primary" href={pick}>Pick its repos</a> <a class="btn ghost" href="#/github">All your repos</a></> : <a class="btn primary" href="#/account?i=github">Check the connection</a>}
      </div>
    );
  }
  return (
    <Story wide aside={<>
      {quiet.length > 0 && <Ranked title={quiet.length === 1 ? 'Nothing new here' : `Nothing new in ${quiet.length} others`} rows={quiet.map((r) => ({ name: r.name, value: r.stars, href: href(r.id) }))} few={8} unit={(n) => `${n.toLocaleString('en-US')} ${n === 1 ? 'star' : 'stars'}`} />}
      <section class="st-box st-do" aria-label="Your repos">
        <Synced sync={sync} onSynced={data.reload} />
        {pick && <><a href={pick}>Pick this product’s repos</a><a href="#/github">All your repos</a></>}
        {blocked.length > 0 && <p>Kauzl can’t read the issues of {blocked.length === 1 ? blocked[0] : `${blocked.length} repos`}. <a href="#/account?i=github">Add “Issues: read” to your token</a></p>}
      </section>
    </>}>
      {waiting.length > 0 && <Part title={`${waiting.length} ${waiting.length === 1 ? 'thing waits' : 'things wait'} for you`}><Asked rows={waiting} repo /></Part>}
      <Cards>
        {repos.map((r) => <Glance key={r.id} href={href(r.id)} icon={<Mark />} name={r.name} place={r.place} title={r.head.title} text={r.head.text} art={r.head.art} say={r.head.say} foot={r.foot.join(' · ')} />)}
      </Cards>
      {older && <Older {...older} repo />}
    </Story>
  );
}

export function Repo({ name, range, site, sync }) {
  const data = useAsync(() => api.get(`/github/story${qs({ name, range })}`), [name, range]);
  const notes = useAnnotations([`repo:${name}`], data.data?.range.dates);
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading height={360} />;
  const { story: s, range: { dates } } = data.data;
  const line = (graph, named = true) => graph && <Days named={named} {...graph} dates={dates} labels={dates.map(dayLabel)} marks={notes.annotations} />;
  return (
    <Story aside={<>
      {s.from.map((f) => <Ranked key={f.key} title={f.title} text={f.text} rows={f.rows} few={6} />)}
      <section class="st-box st-do" aria-label={s.name}>
        <a href={s.url} target="_blank" rel="noreferrer">See it on GitHub ↗</a>
        {site && <a href={`#/settings?tab=sites&edit=${site}`}>Pick this product’s repos</a>}
        {site && <a href="#/github">All your repos</a>}
        <Synced sync={sync} onSynced={data.reload} />
      </section>
    </>}>
      <Lead icon={<Mark />} name={s.name} place={s.private ? `${s.place}, private` : s.place} {...s.head}>{line(s.head.graph)}</Lead>
      {s.waiting && <Part title={s.waiting.title}><Asked rows={s.waiting.rows} /></Part>}
      {s.ask && <Ask {...s.ask} />}
      {s.parts.map(({ graph, ...p }) => <Part key={p.kind} {...p}>{line(graph, false)}</Part>)}
      <Released versions={s.versions} />
      {s.older && <Older key={s.id} {...s.older} />}
      {s.others.length > 0 && <Part title="Answered, merged or closed"><Asked rows={s.others} /></Part>}
    </Story>
  );
}
