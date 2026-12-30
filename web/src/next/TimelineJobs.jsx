import { useEffect, useRef, useState } from 'preact/hooks';
import { formatNumber } from '@shared/format.js';
import { moneyText } from '@shared/money.js';
import { logosOf } from '@shared/news.js';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Page } from './Page.jsx';
import { hrefFor } from './nav.js';
import { useBottomSheet } from './sheet.js';
import { GITHUB_METRICS, JobForm, NewJob, jobsPath } from './JobForm.jsx';

const timelineHref = (site) => `#/site/${encodeURIComponent(site.id)}/timeline`;

// Sources: what comes into a site's feed. The places that are connected, and the numbers you added yourself
// ("jobs" in the code and the address). What happens behind it, how often and when last, is in the panel.
export function TimelineJobs({ site, sites }) {
  const writable = sites.filter((item) => !item.shared && !item.demo);
  const own = site && !site.shared && !site.demo;
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  if (own && params.has('new')) return <NewJob key={site.id} site={site} params={params} />;
  return (
    <Page title="Sources" sub={own || !writable.length ? 'What shows up in your feed, and where it comes from.' : 'What shows up in your feed, and where it comes from. Pick a site:'}
      back={{ href: hrefFor(own ? site.id : 'all', 'story'), label: 'Home' }}
      actions={own && <a class="btn primary" href={`${jobsPath(site)}?new=1`}><Icon name="plus" size={14} /> Add to your feed</a>}>
      {own ? <JobManager key={site.id} site={site} base={timelineHref(site)} />
        : writable.length ? (
          // Your own sites, one click each (sample and shared sites have nothing to set up).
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
              {site?.demo ? 'The Demo site is sample data, so nothing has to be connected.'
                : site?.shared ? `${site.label} is shared with you to view, so ${site.shared.by} chooses what comes in.`
                : 'You haven’t added a site yet.'}
              {' '}Add your site, then choose what you want to hear about.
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
  if (!ms) return 'Each time you open Kauzl';
  if (ms >= DAY) return ms === DAY ? 'Every day' : `Every ${span(ms)}`;
  return ms % (60 * MIN) === 0 ? (ms === 60 * MIN ? 'Every hour' : `Every ${ms / (60 * MIN)} h`) : `Every ${ms / MIN} min`;
}

// A status the user has to act on, and what Kauzl is doing otherwise.
const needsYou = (status) => /attention|^Needs|^Check|^Link a/.test(status || '');

function nextRun({ lastAt, everyMs, now, paused, running }) {
  if (running) return 'Reading now';
  if (paused) return 'Waits for you';
  if (!everyMs || !lastAt) return null;
  const at = lastAt + everyMs;
  return at <= now ? 'Any moment' : <span title={fullTime(at)}>in {span(at - now)}</span>;
}

function JobManager({ site, base }) {
  const url = `/sites/${site.id}/timeline-jobs`;
  const data = useAsync(() => api.get(url), [url]);
  const [running, setRunning] = useState({});
  const [error, setError] = useState(null);

  // A number that's being read (a new one starts by itself) shows up when it's done.
  const waiting = data.data?.jobs.some((job) => job.running);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(data.reload, 1500);
    return () => clearTimeout(timer);
  }, [data.data]);

  async function act(job, remove = false) {
    if (remove && !confirm(`Remove “${job.label}”? Its posts and saved days go too.`)) return;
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

  // What needs you comes first.
  const rows = [...auto, ...own].sort((a, b) => (b.state === 'bad') - (a.state === 'bad'));

  return (
    <div class="stack tl-jobs">
      {error && <ErrorState error={error} />}
      {rows.length ? (
        <ul class="tl-src-list">
          {rows.map((row) => <li key={row.key}><SourceRow row={row} href={href(row.key)} selected={row.key === openKey} now={now} /></li>)}
        </ul>
      ) : (
        <section class="card card-plain stack">
          <p class="m-0">Nothing comes in yet. Connect a place you already use, or add a number of your own.</p>
        </section>
      )}

      {open && (
        <JobPanel row={open} close={jobsHref} now={now}>
          {open.custom ? (
            <OwnJobPanel job={open.job} row={open} site={site} url={url} base={base} lists={data.data} busy={open.running}
              onRun={() => act(open.job)} onRemove={async () => { await act(open.job, true); location.hash = jobsHref; }}
              onSaved={data.reload} />
          ) : <AutoJobPanel job={open.job} brand={open.brand} site={site} base={base} />}
        </JobPanel>
      )}
    </div>
  );
}

// A connected place, as one row.
function autoRow(job, now) {
  const bad = needsYou(job.status);
  return {
    key: `auto:${job.id}`, job, custom: false, brand: job.brand || job.id, label: job.label, sub: job.output,
    state: bad ? 'bad' : job.lastSync || job.lastReported || job.status === 'On' ? 'ok' : 'wait',
    schedule: every(job.every),
    last: bad ? { label: job.status } : job.lastSync ? { at: job.lastSync }
      : job.lastReported ? { label: `Up to ${shortDay(job.lastReported)}` } : { label: job.every ? 'Coming soon' : job.status },
    next: nextRun({ lastAt: job.lastSync, everyMs: job.every, now, paused: bad, running: job.status === 'Syncing' }),
    running: job.status === 'Syncing',
  };
}

const FROM = { sql: 'From your database', api: 'From a web address' };

// A number you added, as one row: what it was last.
function ownRow(job, now, clicked) {
  const busy = Boolean(clicked || job.running);
  const failed = Boolean(job.error);
  const from = job.type === 'github' ? `${GITHUB_METRICS[job.githubMetric || 'releases']}${job.repo ? ` of ${job.repo}` : ''}` : FROM[job.type];
  return {
    key: `job:${job.id}`, job, custom: true, brand: job.brand || job.type, label: job.label, error: job.error,
    sub: [from, job.latest && `${job.currency ? moneyText(job.latest.value, job.currency) : formatNumber(job.latest.value)} on ${shortDay(job.latest.date)}`, job.feed === false && 'only in Trends'].filter(Boolean).join(' · '),
    state: failed ? 'bad' : job.lastSuccess ? 'ok' : 'wait',
    schedule: job.schedule === 'daily' ? 'Every day' : 'Only when you ask',
    last: failed ? { label: 'Couldn’t read it' } : job.lastRun ? { at: job.lastRun } : { label: busy ? 'Reading…' : 'Not read yet' },
    next: nextRun({ lastAt: job.lastRun, everyMs: job.schedule === 'daily' ? DAY : 0, now, running: busy }),
    running: busy,
  };
}

const When = ({ row, now }) => (
  <span class={`tl-run ${row.state}`}><span class={`nx-dot${row.state === 'ok' ? ' on' : row.state === 'bad' ? ' bad' : ''}`} aria-hidden="true" />
    {row.last.at ? <span title={fullTime(row.last.at)}>{ago(row.last.at, now)}</span> : <span>{row.last.label}</span>}
  </span>
);

function SourceRow({ row, href, selected, now }) {
  return (
    <a class={`tl-src${selected ? ' selected' : ''}`} href={href}>
      <BrandIcon name={row.brand} />
      <span class="tl-src-b"><b>{row.label}</b><small>{row.sub}</small>{row.error && <small class="bad">{row.error}</small>}</span>
      <When row={row} now={now} />
      <Icon name="chevron" size={14} />
    </a>
  );
}

// One side panel for the clicked source, like the app's day and page panels; a sheet on phones.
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
            <nav class="sp-trail" aria-label="Kind"><span class="sp-kind">{row.custom ? 'Your number' : 'Connected'}</span></nav>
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
            <dt>Last came in</dt><dd><When row={row} now={now} /></dd>
            <dt>Kauzl looks</dt><dd>{row.schedule}</dd>
            {row.next && <><dt>Next time</dt><dd>{row.next}</dd></>}
          </dl>
          {row.error && <p class="bad small m-0" role="status">{row.error}</p>}
          {children}
        </div>
      </aside>
    </div>
  );
}

// Its posts are the feed with only this place in it. The feed has the stores each by their own logo.
const postsOf = (site, brand) => `${hrefFor(site.id, 'story')}${brand === 'search' ? '?show=google' : ['extensions', 'plausible', 'posthog', 'cloudflare'].includes(brand) ? '' : `?show=${logosOf([brand])[0]}`}`;

function AutoJobPanel({ job, brand, site, base }) {
  const timeline = job.timeline && (Object.keys(job.timeline).length ? `${base}?${new URLSearchParams(job.timeline)}` : base);
  const bad = needsYou(job.status);
  return (
    <div class="row gap-8">
      {bad ? <a class="btn primary" href={job.settings}>Fix the connection</a> : <a class="btn primary" href={postsOf(site, brand)}>See it in your feed</a>}
      {timeline && <a class="btn" href={timeline}>See in Trends</a>}
      {!bad && <a class="btn" href={job.settings}>Settings</a>}
    </div>
  );
}

function OwnJobPanel({ job, row, site, url, base, lists, busy, onRun, onRemove, onSaved }) {
  const releases = job.type === 'github' && (!job.githubMetric || job.githubMetric === 'releases');
  const [saved, setSaved] = useState(false);
  const inFeed = job.lastSuccess && job.feed !== false;
  return (
    <>
      <div class="row gap-8">
        {inFeed && <a class="btn primary" href={postsOf(site, job.currency ? 'money' : row.brand)}>See it in your feed</a>}
        {job.lastSuccess && <a class="btn" href={releases ? base : `${base}?by=job&f=${encodeURIComponent(job.id)}`}>See in Trends</a>}
        <button type="button" class={`btn${inFeed ? '' : ' primary'}`} disabled={busy} onClick={onRun}>{busy ? 'Reading…' : 'Read it now'}</button>
      </div>
      <section class="tl-jp-config" aria-labelledby="tl-jp-config">
        <h3 id="tl-jp-config" class="nx-label-sm">Change it</h3>
        <JobForm key={`${job.id}:${job.updatedAt || ''}`} type={job.type} site={site} url={url} lists={lists} job={job}
          onSaved={() => { setSaved(true); onSaved(); }} onChange={() => setSaved(false)} />
        {saved && <p class="good small m-0" role="status">Saved.</p>}
      </section>
      <section class="tl-jp-danger">
        <button type="button" class="btn ghost danger" disabled={busy} onClick={onRemove}>Remove it</button>
        <span class="muted small">It leaves your feed and Trends.</span>
      </section>
    </>
  );
}
