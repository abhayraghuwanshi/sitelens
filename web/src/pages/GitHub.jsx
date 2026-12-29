import { useMemo, useState } from 'preact/hooks';
import { formatNumber, formatDate, formatRelative } from '@shared/format.js';
import { api, qs } from '../api.js';
import { useAsync, usePersistent, navigate } from '../hooks.js';
import { Card, KpiStrip, Loading, ErrorState, Segmented } from '../components/ui.jsx';
import { LineChart, Sparkline } from '../charts/LineChart.jsx';
import { Icon } from '../components/icons.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { ProductPage } from '../components/ProductPage.jsx';
import { pushPanel } from '../next/Panel.jsx';
import { GitHubState, ghKey } from '../next/GitHubItem.jsx';
import { useAnnotations } from '../components/Annotations.jsx';

const METRICS = [
  { key: 'views', label: 'Views' },
  { key: 'clones', label: 'Clones' },
  { key: 'downloads', label: 'Downloads' },
  { key: 'stars', label: 'Stars' },
  { key: 'issues', label: 'Issues' },
  { key: 'pulls', label: 'Pull requests' },
];

const COLUMNS = [
  { key: 'stars', label: 'Stars' },
  { key: 'views', label: 'Views' },
  { key: 'uniques', label: 'Visitors' },
  { key: 'clones', label: 'Clones' },
  { key: 'downloads', label: 'Downloads' },
  { key: 'issuesOpen', label: 'Open issues' },
  { key: 'pulls', label: 'Pull requests' },
];

const PLATFORM_LABEL = { windows: 'Windows', macos: 'macOS', linux: 'Linux', other: 'Other / source' };

export const dayLabel = (iso) => formatDate(iso.replaceAll('-', ''));

export function GitHub({ range, params, sync, onSynced }) {
  const repo = params.get('repo');
  // ?site= limits the list to that site's repos; without it, every synced repo.
  const site = params.get('site') || '';
  // Re-mount views after a sync so they refetch.
  const stamp = sync.lastRun || 0;
  return (
    <>
      <SyncBar sync={sync} onSynced={onSynced} />
      {repo ? <RepoDetail key={`${repo}:${stamp}`} name={repo} range={range} site={site} /> : <GitHubOverview key={`${site}:${stamp}`} range={range} site={site} />}
    </>
  );
}

function SyncBar({ sync, onSynced }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!sync.tokenSource) return null;
  const lastSync = sync.lastRun || (sync.data.lastSync ? Date.parse(sync.data.lastSync) : 0);
  async function run() {
    setBusy(true);
    setError('');
    try {
      await api.post('/github/sync');
      onSynced();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div class="meta-line items-center">
      <span><Icon name="github" size={13} /> {sync.login || sync.data.login ? `@${sync.login || sync.data.login}` : 'GitHub token'} · syncs hourly while Kauzl runs</span>
      <span>{sync.running || busy ? 'Syncing…' : lastSync ? `last sync ${formatRelative(lastSync)}` : 'not synced yet'}</span>
      {sync.rateRemaining !== null && <span>{formatNumber(sync.rateRemaining)} API calls left this hour</span>}
      {(error || sync.lastError) && <span class="text-bad">{error || sync.lastError}</span>}
      <button class="btn ghost" type="button" disabled={busy || sync.running} onClick={run}><Icon name="refresh" size={13} /> Sync now</button>
    </div>
  );
}

function GitHubOverview({ range, site }) {
  const data = useAsync((o) => api.get(`/github/overview${qs({ range, site, fresh: o?.fresh })}`), [range, site]);
  const notes = useAnnotations(null, data.data?.range.dates);
  const [metric, setMetric] = useState('views');
  const [filter, setFilter] = useState('');
  const [showQuiet, setShowQuiet] = usePersistent('gh:quiet', false);
  const [sort, setSort] = useState({ key: 'views', desc: true });

  const repos = data.data?.repos || [];
  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return repos
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .filter((r) => showQuiet || q || r.views || r.clones || r.downloads || r.starsGained || r.pulls || r.issuesOpen)
      .sort((a, b) => (sort.desc ? b[sort.key] - a[sort.key] : a[sort.key] - b[sort.key]) || a.name.localeCompare(b.name));
  }, [repos, filter, showQuiet, sort]);

  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <><Loading height={92} /><Loading height={300} /></>;

  if (site && repos.length === 1) return <RepoDetail name={repos[0].name} range={range} site={site} single />;

  const { totals, series } = data.data;
  const labels = data.data.range.dates.map(dayLabel);
  const quiet = repos.length - repos.filter((r) => r.views || r.clones || r.downloads || r.starsGained || r.pulls || r.issuesOpen).length;
  const scope = data.data.scope;
  const open = (name) => navigate(`/github${qs({ repo: name, site })}`);

  return (
    <>
      {scope && (
        <div class="meta-line">
          <span>
            {scope.repos.length
              ? `Repos for ${scope.host || 'this site'}: picked in its settings, linked in a product, or with it as their homepage`
              : `No GitHub repo is linked to ${scope.host || 'this site'}. Pick its repos in Settings → Sites & products, or set a repo’s homepage to the site.`}
          </span>
          {scope.note && <span class="text-bad">{scope.note}</span>}
          <a href={`#/settings?tab=sites&edit=${scope.siteId}`}>Pick repos</a>
          <a href="#/github">Show all repos</a>
        </div>
      )}
      <KpiStrip
        items={[
          { label: 'Stars', value: formatNumber(totals.stars), meta: totals.starsGained ? `+${formatNumber(totals.starsGained)} this period` : 'no new stars' },
          { label: 'Views', value: formatNumber(totals.views), meta: `${formatNumber(totals.uniques)} visitors (sum of daily uniques)` },
          { label: 'Clones', value: formatNumber(totals.clones) },
          { label: 'Release downloads', value: formatNumber(totals.downloads), meta: `${formatNumber(totals.downloadsTotal)} all time` },
          issuesKpi(totals),
          pullsKpi(totals),
          { label: 'Forks', value: formatNumber(totals.forks) },
        ]}
      />
      <Card title={`${METRICS.find((m) => m.key === metric).label} ${scope ? `across ${scope.host || 'this site'}’s repos` : 'across all repos'}`}
        sub={`Last data ${data.data.lastSync || '—'}`}
        actions={<Segmented label="Metric" value={metric} options={METRICS} onChange={setMetric} />}>
        <LineChart labels={labels} series={[{ label: METRICS.find((m) => m.key === metric).label, values: series[metric].map((v) => v ?? NaN) }]}
          format={(v, axis) => formatNumber(v, { compact: axis })} height={240} area={metric !== 'stars'}
          annotations={notes.annotations.filter((a) => a.kind === 'release' || !a.scope)} dates={data.data.range.dates} />
        <Since since={data.data.since} start={data.data.range.start} metric={metric} />
        {metric === 'downloads' && <p class="note">Daily downloads are the change between daily snapshots of each repo’s release total; a day without a snapshot rolls into the next one.</p>}
      </Card>
      <Issues list={data.data.issues} open={totals.issuesOpen} blocked={data.data.issuesBlocked} showRepo />
      <Pulls list={data.data.pulls} showRepo />
      <Card title="Repositories" sub={`${rows.length} shown`} flush
        actions={
          <div class="row">
            <label class="check"><input type="checkbox" checked={showQuiet} onChange={(e) => setShowQuiet(e.currentTarget.checked)} /> Show {quiet} quiet {quiet === 1 ? 'repo' : 'repos'}</label>
            <input type="search" placeholder="Filter repos" value={filter} onInput={(e) => setFilter(e.currentTarget.value)} aria-label="Filter repos" />
          </div>
        }>
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>Repository</th>
                <th>Views / day</th>
                {COLUMNS.map((c) => (
                  <th class="num" key={c.key} aria-sort={sort.key === c.key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" onClick={() => setSort({ key: c.key, desc: sort.key === c.key ? !sort.desc : true })}>
                      {c.label} {sort.key === c.key ? (sort.desc ? '↓' : '↑') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} class="clickable" tabIndex={0} onClick={() => open(r.name)}
                  onKeyDown={(e) => e.key === 'Enter' && open(r.name)}>
                  <td class="cell-path">
                    <b>{r.name.split('/')[1]}</b> <span class="muted small">{r.name.split('/')[0]}</span>
                    {r.fork && <span class="chip" style={{ marginLeft: '6px' }}>fork</span>}
                    {r.archived && <span class="chip" style={{ marginLeft: '6px' }}>archived</span>}
                    {r.description && <span class="t">{r.description}</span>}
                  </td>
                  <td><Sparkline values={r.spark} width={90} height={22} /></td>
                  <td class="num">{formatNumber(r.stars)}{r.starsGained > 0 && <span class="delta up" style={{ marginLeft: '4px' }}>+{r.starsGained}</span>}</td>
                  <td class="num">{formatNumber(r.views)}</td>
                  <td class="num">{formatNumber(r.uniques)}</td>
                  <td class="num">{formatNumber(r.clones)}</td>
                  <td class="num">{r.downloads ? formatNumber(r.downloads) : <span class="muted">—</span>}</td>
                  <td class="num">{r.issuesOpen ? formatNumber(r.issuesOpen) : <span class="muted">—</span>}</td>
                  <td class="num">{r.pulls ? formatNumber(r.pulls) : <span class="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && <p class="muted inset">No repos with activity in this range. Tick “Show quiet repos” to list everything.</p>}
        </div>
      </Card>
    </>
  );
}

const pullsKpi = (t) => ({ label: 'Pull requests', value: formatNumber(t.pulls), meta: `${formatNumber(t.pullsMerged)} merged · ${formatNumber(t.pullsOpen)} open now` });
const issuesKpi = (t) => ({ label: 'Issues raised', value: formatNumber(t.issues), meta: `${formatNumber(t.issuesClosed)} closed · ${formatNumber(t.issuesOpen)} open now` });
const openItem = (x) => pushPanel({ kind: 'gh', key: ghKey(x.repo, x.number) });

function Issues({ list, open, blocked = [], showRepo = false }) {
  const [all, setAll] = useState(false);
  if (!list?.length && !blocked.length) return null;
  const shown = all ? list : list.slice(0, 10);
  return (
    <Card title="Issues" sub={open ? `${formatNumber(open)} open` : 'None open'} flush>
      {shown.length > 0 && (
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Issue</th><th>Raised by</th><th>Raised</th><th class="num">Comments</th><th>Status</th></tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={`${x.repo}#${x.number}`}>
                  <td class="cell-path"><a href={openItem(x)}>{x.title || `#${x.number}`}</a>{(showRepo || x.labels.length > 0) && <span class="t">{[showRepo && x.repo.split('/')[1], ...x.labels].filter(Boolean).join(' · ')}</span>}</td>
                  <td class="small">{x.author || '—'}</td>
                  <td class="small">{dayLabel(x.created.slice(0, 10))}</td>
                  <td class="num">{x.comments || <span class="muted">—</span>}</td>
                  <td><GitHubState item={x} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {list.length > shown.length && <div class="inset"><button type="button" class="btn" onClick={() => setAll(true)}>Show {list.length - shown.length} more</button></div>}
      {blocked.length > 0 && <p class="muted small inset m-0">Kauzl can’t read issues in {blocked.length === 1 ? blocked[0] : `${blocked.length} repos`}: your GitHub token doesn’t include them. Add “Issues: read” to it.</p>}
    </Card>
  );
}

function Pulls({ list, showRepo = false }) {
  if (!list?.length) return null;
  return (
    <Card title="Latest pull requests" flush>
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Pull request</th><th>Raised by</th><th>Raised</th><th>Status</th></tr></thead>
          <tbody>
            {list.map((p) => (
              <tr key={`${p.repo}#${p.number}`}>
                <td class="cell-path"><a href={openItem(p)}>{p.title || `#${p.number}`}</a>{showRepo && <span class="t">{p.repo.split('/')[1]}</span>}</td>
                <td class="small">{p.author || '—'}</td>
                <td class="small">{dayLabel(p.created.slice(0, 10))}</td>
                <td><GitHubState item={p} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// `single`: the site has just this repo, so its page is the site's GitHub section.
// Where a graph starts and why, while the days on screen go back further than what's known.
function Since({ since, start, metric = '' }) {
  const on = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const late = (iso) => iso && iso > start;
  const traffic = (!metric || metric === 'views' || metric === 'clones') && late(since.traffic);
  const from = metric === 'stars' ? since.stars : metric === 'downloads' ? since.downloads : metric ? '' : since.downloads || since.stars;
  if (!traffic && !late(from)) return null;
  return (
    <p class="note">
      {traffic && <>GitHub only shares the last 14 days of views and clones, so they start on {on(since.traffic)}. </>}
      {late(from) && (metric === 'stars' ? <>Kauzl began counting stars on {on(from)}, so the graph starts there. </>
        : <>GitHub shares only the total number of downloads, not each day’s, so {metric ? 'the daily graph starts' : 'daily downloads and stars start'} on {on(from)}, when Kauzl began counting. </>)}
      It grows every day from here.
      {traffic && <> Older numbers can come from <a href="#/settings?i=github">an old ghstats database</a>.</>}
    </p>
  );
}

function RepoDetail({ name, range, site, single = false }) {
  const data = useAsync(() => api.get(`/github/repo${qs({ name, range })}`), [name, range]);
  const notes = useAnnotations([`repo:${name}`], data.data?.range.dates);

  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <><Loading height={92} /><Loading height={300} /></>;

  const { repo, referrers, paths, releases, platforms } = data.data;
  const labels = data.data.range.dates.map(dayLabel);
  const platformRows = Object.entries(platforms).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const [owner, short] = repo.name.split('/');
  const s = repo.series;
  const numbers = [
    { key: 'stars', label: 'Stars', value: formatNumber(repo.stars), change: repo.starsGained || undefined, meta: `${repo.starsGained ? 'this period · ' : ''}${formatNumber(repo.forks)} ${repo.forks === 1 ? 'fork' : 'forks'}`, series: [{ label: 'Stars', values: s.stars }], caption: 'Stars in all', area: false },
    { key: 'downloads', label: 'Downloads', value: formatNumber(repo.downloads), meta: `${formatNumber(repo.downloadsTotal)} all time`, series: [{ label: 'Downloads', values: s.downloads }] },
    { key: 'views', label: 'Views', value: formatNumber(repo.views), meta: `${formatNumber(repo.uniques)} visitors`, series: [{ label: 'Views', values: s.views }, { label: 'Visitors', values: s.uniques }] },
    { key: 'clones', label: 'Clones', value: formatNumber(repo.clones), series: [{ label: 'Clones', values: s.clones }, { label: 'People cloning', values: s.cloners }] },
    { key: 'issues', ...issuesKpi(repo), series: [{ label: 'Issues raised', values: s.issues }] },
    { key: 'pulls', ...pullsKpi(repo), series: [{ label: 'Pull requests raised', values: s.pulls }] },
  ];

  return (
    <>
      <ProductPage icon={<BrandIcon name="github" small />} name={short} sub={[owner, repo.description].filter(Boolean).join(' · ')}
        actions={<><a class="btn ghost" href={`https://github.com/${repo.name}`} target="_blank" rel="noreferrer">Open on GitHub ↗</a>{single && <a class="btn ghost" href={`#/settings?tab=sites&edit=${site}`}>Pick repos</a>}</>}
        numbers={numbers} dates={data.data.range.dates} labels={labels} annotations={notes.annotations}
        lists={[
          { key: 'sources', label: 'Sources', empty: 'No visitors from other sites in this period.', rows: referrers.map((r) => ({ name: r.name, value: r.count, note: `${formatNumber(r.uniques)} visitors` })) },
          { key: 'pages', label: 'Pages', empty: 'No pages viewed in this period.', rows: paths.map((r) => ({ name: r.title && r.title !== r.name ? r.title : r.name.replace(`/${repo.name}`, '') || '/', value: r.count })) },
          ...(platformRows.length ? [{ key: 'platforms', label: 'Platforms', empty: '', rows: platformRows.map(([key, n]) => ({ name: PLATFORM_LABEL[key], value: n })), note: 'Release downloads of all time, guessed from file names.' }] : []),
        ]} />
      <Since since={repo.since} start={data.data.range.start} />
      {single && <p class="note"><a href="#/github">All repos</a></p>}
      <Issues list={data.data.issues} open={repo.issuesOpen} blocked={repo.issuesRead === 'blocked' ? [repo.name] : []} />
      <Pulls list={data.data.pulls} />
      {releases.length > 0 && (
        <Card title="Releases" sub={`${releases.length} published`} flush>
          <div class="table-wrap result-scroll">
            <table class="data">
              <thead><tr><th>Release</th><th>Published</th><th>Assets</th><th class="num">Downloads</th></tr></thead>
              <tbody>
                {releases.map((r) => (
                  <tr key={r.tag}>
                    <td><b>{r.tag}</b>{r.prerelease && <span class="chip" style={{ marginLeft: '6px' }}>pre-release</span>}{r.name !== r.tag && <div class="muted small">{r.name}</div>}</td>
                    <td class="small">{r.published ? new Date(r.published).toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</td>
                    <td class="small">
                      {r.assets.slice().sort((a, b) => b.downloads - a.downloads).slice(0, 4).map((a) => (
                        <div key={a.name} class="mono" title={a.name}>{a.name.length > 46 ? `${a.name.slice(0, 45)}…` : a.name} <span class="muted">· {formatNumber(a.downloads)}</span></div>
                      ))}
                      {r.assets.length > 4 && <span class="muted">+{r.assets.length - 4} more</span>}
                    </td>
                    <td class="num">{formatNumber(r.downloads)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
