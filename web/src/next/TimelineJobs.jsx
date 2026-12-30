import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Page } from './Page.jsx';
import { useBottomSheet } from './sheet.js';
import { GITHUB_METRICS, JobForm, NewJob, jobsPath } from './JobForm.jsx';

const TYPES = { github: 'GitHub', api: 'Web address', sql: 'Database query' };
const timelineHref = (site) => site ? `#/site/${encodeURIComponent(site.id)}/timeline` : '#/timeline';

export function TimelineJobs({ site, sites }) {
  const base = timelineHref(site);
  const writable = sites.filter((item) => !item.shared && !item.demo);
  const own = site && !site.shared && !site.demo;
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  if (own && params.has('new')) return <NewJob key={site.id} site={site} params={params} />;
  return (
    <Page title="Jobs" sub={own ? 'What Kauzl collects for this site, and when.' : writable.length ? 'What Kauzl collects for each site, and when. Pick a site:' : 'What Kauzl collects for each site, and when.'}
      back={{ href: base, label: 'Trends' }}
      actions={own && <a class="btn primary" href={`${jobsPath(site)}?new=1`}><Icon name="plus" size={14} /> New job</a>}>
      {own ? <JobManager key={site.id} site={site} base={base} />
        : writable.length ? (
          // Your own sites, one click each (sample and shared sites don't run jobs).
          <div class="nx-pick">
            {writable.map((item) => (
              <a key={item.id} class="nx-pick-row" href={`${jobsPath(item)}${params.has('new') ? '?new=1' : ''}`}>
                <b>{item.label}</b><span class="muted">{item.host}</span>
              </a>
            ))}
          </div>
        ) : (
          <section class="card card-plain stack tl-jobs">
            <p class="m-0">
              {site?.demo ? 'The Demo site is sample data, so it doesn’t run jobs.'
                : site?.shared ? `${site.label} is shared with you to view, so its jobs are set up by ${site.shared.by}.`
                : 'Jobs run for your own sites, and you haven’t added one yet.'}
              {' '}Add your site and Kauzl starts collecting its visits, searches and releases.
            </p>
            <div class="row"><a class="btn primary" href="#/account?tab=sites&edit=new"><Icon name="plus" size={14} /> Add a site</a></div>
          </section>
        )}
    </Page>
  );
}

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

// "5 min", "3 h", "2 days"; for "… ago" and "in …".
function span(ms) {
  const m = Math.max(1, Math.round(Math.abs(ms) / MIN));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  return `${d} day${d === 1 ? '' : 's'}`;
}
const ago = (at, now) => (now - at < MIN ? 'just now' : `${span(now - at)} ago`);
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fullTime = (at) => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function every(ms) {
  if (!ms) return 'When you open Trends';
  if (ms >= DAY) return ms === DAY ? 'Daily' : `Every ${span(ms)}`;
  return ms % (60 * MIN) === 0 ? (ms === 60 * MIN ? 'Hourly' : `Every ${ms / (60 * MIN)} h`) : `Every ${ms / MIN} min`;
}

// A status the user has to act on, and what Kauzl is doing otherwise.
const needsYou = (status) => /attention|^Needs|^Check|^Link a/.test(status || '');

// One row's cells, the same for both kinds: state, schedule, last run, next run.
function runCells({ state, schedule, last, next, now }) {
  return (
    <>
      <td class="tl-sched-when">{schedule}</td>
      <td class="tl-sched-last">
        <span class={`tl-run ${state}`}><span class={`nx-dot${state === 'ok' ? ' on' : state === 'bad' ? ' bad' : ''}`} aria-hidden="true" />
          {last.at ? <span title={fullTime(last.at)}>{last.label} {ago(last.at, now)}</span> : <span>{last.label}</span>}
        </span>
      </td>
      <td class="tl-sched-next">{next}</td>
    </>
  );
}

function nextRun({ lastAt, everyMs, now, paused, running }) {
  if (running) return <span class="tl-run run">Running…</span>;
  if (paused) return <span class="muted">Paused</span>;
  if (!everyMs) return <span class="muted">—</span>;
  if (!lastAt) return <span class="muted">—</span>;
  const at = lastAt + everyMs;
  return at <= now ? 'Due now' : <span title={fullTime(at)}>in {span(at - now)}</span>;
}

function JobManager({ site, base }) {
  const url = `/sites/${site.id}/timeline-jobs`;
  const data = useAsync(() => api.get(url), [url]);
  const [running, setRunning] = useState({});
  const [error, setError] = useState(null);

  // A job that's running (a new one starts by itself) shows its result when it's done.
  const waiting = data.data?.jobs.some((job) => job.running);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(data.reload, 1500);
    return () => clearTimeout(timer);
  }, [data.data]);

  async function act(job, remove = false) {
    if (remove && !confirm(`Remove “${job.label}” and its saved values?`)) return;
    setError(null);
    setRunning((current) => ({ ...current, [job.id]: true }));
    try {
      if (remove) await api.del(`${url}/${job.id}`);
      else await api.post(`${url}/${job.id}/run`, {});
      data.reload();
    } catch (err) {
      setError(err);
    } finally {
      setRunning((current) => ({ ...current, [job.id]: false }));
    }
  }

  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading height={240} />;
  const now = Date.now();
  const auto = (data.data.automatic || []).map((job) => autoRow(job, now));
  const own = data.data.jobs.map((job) => ownRow(job, now, running[job.id]));
  const openKey = new URLSearchParams(location.hash.split('?')[1] || '').get('job');
  const open = [...auto, ...own].find((row) => row.key === openKey);
  const jobsHref = jobsPath(site);
  const href = (key) => `${jobsHref}?job=${encodeURIComponent(key)}`;
  const go = (key) => { location.hash = href(key); };

  return (
    <div class="stack tl-jobs">
      {error && <ErrorState error={error} />}

      <div class="card tl-sched-wrap">
        <table class="data tl-sched">
          <thead>
            <tr><th>Job</th><th>Schedule</th><th>Last run</th><th>Next run</th><th><span class="sr-only">Open</span></th></tr>
          </thead>
          <tbody>
            <tr class="tl-sched-group"><th colSpan={5} scope="colgroup">
              <span>Built in · from your connections</span>
              <a class="todo-link" href={`#/account?tab=sites&edit=${encodeURIComponent(site.id)}`}>Manage connections →</a>
            </th></tr>
            {auto.length ? auto.map((row) => <SchedRow key={row.key} row={row} href={href(row.key)} onOpen={() => go(row.key)} selected={row.key === openKey} now={now} />)
              : <tr><td colSpan={5} class="muted">Connect a data source and its sync shows up here.</td></tr>}
            <tr class="tl-sched-group"><th colSpan={5} scope="colgroup"><span>Your jobs</span></th></tr>
            {own.length ? own.map((row) => <SchedRow key={row.key} row={row} href={href(row.key)} onOpen={() => go(row.key)} selected={row.key === openKey} now={now} />)
              : <tr><td colSpan={5} class="muted">None yet. A job saves one number a day from GitHub, your database or a web address, and shows it in Trends.</td></tr>}
          </tbody>
        </table>
      </div>

      {open && (
        <JobPanel row={open} close={jobsHref} now={now}>
          {open.custom ? (
            <OwnJobPanel job={open.job} row={open} site={site} url={url} base={base} lists={data.data} busy={open.running}
              onRun={() => act(open.job)} onRemove={async () => { await act(open.job, true); location.hash = jobsHref; }}
              onSaved={data.reload} />
          ) : <AutoJobPanel job={open.job} base={base} />}
        </JobPanel>
      )}
    </div>
  );
}

// A built-in sync, as one scheduler row.
function autoRow(job, now) {
  const bad = needsYou(job.status);
  return {
    key: `auto:${job.id}`, job, custom: false, brand: job.id, label: job.label, sub: job.output,
    state: bad ? 'bad' : job.lastSync || job.lastReported ? 'ok' : 'wait',
    schedule: every(job.every),
    last: bad ? { label: job.status } : job.lastSync ? { label: 'Synced', at: job.lastSync }
      : job.lastReported ? { label: `Data to ${shortDay(job.lastReported)}` } : { label: job.every ? 'Not run yet' : job.status },
    next: nextRun({ lastAt: job.lastSync, everyMs: job.every, now, paused: bad, running: job.status === 'Syncing' }),
    running: job.status === 'Syncing',
  };
}

// A job you made, as one scheduler row.
function ownRow(job, now, clicked) {
  const busy = Boolean(clicked || job.running);
  const failed = Boolean(job.error);
  return {
    key: `job:${job.id}`, job, custom: true, brand: job.type, label: job.label, error: job.error,
    sub: [job.type === 'github' ? GITHUB_METRICS[job.githubMetric || 'releases'] : TYPES[job.type], job.repo].filter(Boolean).join(' · '),
    state: failed ? 'bad' : job.lastSuccess ? 'ok' : 'wait',
    schedule: job.schedule === 'daily' ? 'Daily' : 'On demand',
    last: job.lastRun ? { label: failed ? 'Failed' : 'Succeeded', at: job.lastRun } : { label: 'Never run' },
    next: nextRun({ lastAt: job.lastRun, everyMs: job.schedule === 'daily' ? DAY : 0, now, running: busy }),
    running: busy,
  };
}

// The whole row opens the job; the name is the link, for keyboards and new tabs.
function SchedRow({ row, href, onOpen, selected, now }) {
  return (
    <tr class={`clickable${selected ? ' selected' : ''}`} onClick={(e) => { if (!e.target.closest('a')) onOpen(); }}>
      <td class="tl-sched-job"><div class="tl-sched-id">
        <BrandIcon name={row.brand} />
        <div>
          <a class="tl-sched-name" href={href}>{row.label}</a>
          <small>{row.sub}</small>
          {row.error && <small class="bad">{row.error}</small>}
        </div>
      </div></td>
      {runCells({ ...row, now })}
      <td class="tl-sched-go" aria-hidden="true"><Icon name="chevron" size={14} /></td>
    </tr>
  );
}

// One side panel for the clicked job, like the app's day and page panels; a sheet on phones.
function JobPanel({ row, close, now, children }) {
  const box = useRef(null);
  useBottomSheet(box, () => { location.hash = close; });
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') location.hash = close; };
    addEventListener('keydown', onKey);
    box.current?.focus();
    return () => removeEventListener('keydown', onKey);
  }, [row.key]);
  return (
    <div class="nx-drawer-wrap">
      <a class="nx-drawer-scrim" href={close} aria-label="Close the panel" tabIndex={-1} />
      <aside ref={box} tabIndex={-1} class="nx-drawer sp" role="dialog" aria-modal="true" aria-label={row.label}>
        <span class="nx-grab nx-drawer-grab" aria-hidden="true" />
        <header class="sp-h">
          <div class="sp-bar">
            <nav class="sp-trail" aria-label="Kind"><span class="sp-kind">{row.custom ? 'Your job' : 'Built-in sync'}</span></nav>
            <a class="nx-icon-btn" href={close} aria-label="Close"><Icon name="x" size={14} /></a>
          </div>
          <div class="tl-jp-id">
            <BrandIcon name={row.brand} large />
            <div>
              <h2 class="sp-title">{row.label}</h2>
              {row.sub && <p class="muted small m-0">{row.sub}</p>}
            </div>
          </div>
        </header>
        <div class="nx-drawer-body tl-jp">
          <dl class="tl-jp-facts">
            <dt>Schedule</dt><dd>{row.schedule}</dd>
            <dt>Last run</dt><dd><span class={`tl-run ${row.state}`}><span class={`nx-dot${row.state === 'ok' ? ' on' : row.state === 'bad' ? ' bad' : ''}`} aria-hidden="true" />
              {row.last.at ? `${row.last.label} ${ago(row.last.at, now)} · ${fullTime(row.last.at)}` : row.last.label}</span></dd>
            <dt>Next run</dt><dd>{row.next}</dd>
          </dl>
          {row.error && <p class="bad small m-0" role="status">{row.error}</p>}
          {children}
        </div>
      </aside>
    </div>
  );
}

function AutoJobPanel({ job, base }) {
  const timeline = job.timeline && (Object.keys(job.timeline).length ? `${base}?${new URLSearchParams(job.timeline)}` : base);
  const bad = needsYou(job.status);
  return (
    <>
      <div class="row gap-8">
        {timeline && <a class="btn primary" href={timeline}>See in Trends</a>}
        <a class="btn" href={job.settings}>{bad ? 'Fix the connection' : 'Connection settings'}</a>
      </div>
      <p class="note m-0">Kauzl runs this sync for you on the schedule above. What it collects is set in the connection’s settings.</p>
    </>
  );
}

function OwnJobPanel({ job, row, site, url, base, lists, busy, onRun, onRemove, onSaved }) {
  const releases = job.type === 'github' && (!job.githubMetric || job.githubMetric === 'releases');
  const [saved, setSaved] = useState(false);
  return (
    <>
      <div class="row gap-8">
        <button type="button" class="btn primary" disabled={busy} onClick={onRun}>{busy ? 'Running…' : 'Run now'}</button>
        {job.lastSuccess && <a class="btn" href={releases ? base : `${base}?by=job&f=${encodeURIComponent(job.id)}`}>See in Trends</a>}
      </div>
      <section class="tl-jp-config" aria-labelledby="tl-jp-config">
        <h3 id="tl-jp-config" class="nx-label-sm">Configure</h3>
        <JobForm key={`${job.id}:${job.updatedAt || ''}`} type={job.type} site={site} url={url} lists={lists} job={job}
          onSaved={() => { setSaved(true); onSaved(); }} onChange={() => setSaved(false)} />
        {saved && <p class="good small m-0" role="status">Saved.</p>}
      </section>
      <section class="tl-jp-danger">
        <button type="button" class="btn ghost danger" disabled={busy} onClick={onRemove}>Remove job</button>
        <span class="muted small">Its values leave Trends too.</span>
      </section>
    </>
  );
}
