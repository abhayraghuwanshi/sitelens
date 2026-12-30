import { useState } from 'preact/hooks';
import { formatNumber } from '@shared/format.js';
import { CURRENCIES } from '@shared/money.js';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { Card, ErrorState, Loading } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { LineChart } from '../charts/LineChart.jsx';
import { SqlQuery, exampleFor } from '../pages/settings/SqlQuery.jsx';
import { notYet, placeHref } from './feed-sources.js';
import { sentQuery } from './RunQuery.jsx';
import { Page } from './Page.jsx';

export const GITHUB_METRICS = { views: 'Repository views', pulls: 'Open pull requests', issues: 'Open issues', releases: 'Releases' };
const SOURCES = [
  { key: 'github', label: 'GitHub', fact: 'Views, open issues or pull requests' },
  { key: 'sql', label: 'Your database', fact: 'Sign-ups, orders or money that came in' },
  { key: 'api', label: 'A web address', fact: 'One number from a JSON reply' },
];
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export const jobsPath = (site) => `#/site/${encodeURIComponent(site.id)}/jobs`;

// Add to your feed, on its own page: a place you use, or a number of your own (where it comes from, a try, then
// a name). What was picked is in the address, so Back works and adding a database can return here.
export function NewJob({ site, params }) {
  const back = jobsPath(site);
  const url = `/sites/${site.id}/timeline-jobs`;
  const data = useAsync(() => api.get(url), [url]);
  const type = SOURCES.some((s) => s.key === params.get('new')) ? params.get('new') : '';
  if (data.error) return <Page title="Add to your feed" back={{ href: back, label: 'Sources' }}><ErrorState error={data.error} onRetry={data.reload} /></Page>;
  const places = data.data ? notYet(data.data.automatic || []) : [];
  const numbers = (
    <div class="provider-grid" role="group" aria-label="Where the number comes from">
      {SOURCES.map((s) => (
        <a key={s.key} class={`provider${s.key === type ? ' on' : ''}`} aria-current={s.key === type ? 'true' : undefined} href={`${back}?new=${s.key}`}>
          <BrandIcon name={s.key} title={s.label} />
          <span class="tl-add-b"><b>{s.label}</b><small>{s.fact}</small></span>
        </a>
      ))}
    </div>
  );
  if (type) return (
    <Page title="Add a number of your own" sub="Kauzl reads it once a day. It becomes a post in your feed and a line in Trends." back={{ href: `${back}?new=1`, label: 'Add to your feed' }}>
      <div class="stack gap-16 tl-newjob">
        {numbers}
        {!data.data ? <Loading height={240} /> : (
          <Card>
            <JobForm key={type} type={type} site={site} url={url} lists={data.data} db={params.get('db')} query={params.has('sent') ? sentQuery(params.get('db')) : ''}
              onCancel={() => { location.hash = back; }} onSaved={(job) => { location.hash = `${back}?job=${encodeURIComponent(`job:${job.id}`)}`; }} />
          </Card>
        )}
      </div>
    </Page>
  );
  return (
    <Page title="Add to your feed" sub={`Pick what you want to hear about ${site.label}.`} back={{ href: back, label: 'Sources' }}>
      <div class="stack tl-jobs tl-newjob">
        {!data.data ? <Loading height={240} /> : places.length > 0 && (
          <section class="tl-add-sec" aria-labelledby="add-place">
            <h2 id="add-place" class="nx-h2">A place you use</h2>
            <ul class="tl-src-list">
              {places.map((p) => (
                <li key={p.id}>
                  <a class="tl-src" href={placeHref(p, site, 'jobs')}>
                    <BrandIcon name={p.brand || p.id} title={p.label} />
                    <span class="tl-src-b"><b>{p.label}</b><small>{p.fact}</small></span>
                    <span class="tl-src-go">Connect →</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section class="tl-add-sec" aria-labelledby="add-number">
          <h2 id="add-number" class="nx-h2">A number of your own</h2>
          {numbers}
        </section>
      </div>
    </Page>
  );
}

// "signups" from "… FROM public.signups WHERE …"
const tableIn = (sql) => /\bfrom\s+([\w."`]+)/i.exec(sql)?.[1].split('.').pop().replace(/["`]/g, '') || '';
function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

// A new number, or a saved one's settings (`job`). `lists` has the repos and saved queries to pick from.
export function JobForm({ type, site, url, lists, job = null, db = '', query = '', onSaved, onCancel, onChange }) {
  const [form, setForm] = useState(() => ({
    type, label: job?.label || '', schedule: job?.schedule || 'daily',
    githubMetric: job ? job.githubMetric || 'releases' : 'views', repo: job?.repo || lists.repos[0] || '',
    url: job?.url || '', path: job?.path || '', token: '', clearToken: false,
    metricId: job?.metricId || '', dataSource: job?.dataSource || db || '', sql: job?.sql || query, summary: job?.summary || 'sum', feed: job?.feed !== false, currency: job?.currency || '',
  }));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [tried, setTried] = useState(null);
  // `same` keeps the last try on screen: the change isn't about where the number comes from.
  const set = (patch, same = false) => {
    setForm((f) => ({ ...f, ...patch }));
    if (!same) { setTried(null); setError(null); }
    onChange?.();
  };
  // Fills a blank form; not a change someone made.
  const start = (fill) => setForm((f) => ({ ...f, ...fill(f) }));
  const field = (key, same) => (e) => set({ [key]: e.currentTarget.type === 'checkbox' ? e.currentTarget.checked : e.currentTarget.value }, same);
  const releases = type === 'github' && form.githubMetric === 'releases';
  const name = type === 'github' ? `${GITHUB_METRICS[form.githubMetric]} · ${form.repo.split('/').pop()}`
    : type === 'api' ? [form.path.split('.').pop(), hostOf(form.url)].filter(Boolean).join(' · ') || 'Number from a web address'
      : lists.metrics.find((m) => m.id === form.metricId)?.label || (tableIn(form.sql) ? `New ${tableIn(form.sql)}` : 'Number from your database');
  // The same as the server's: a day's count, or a total that stands until it changes.
  const counts = type === 'sql' ? (form.metricId ? job?.counts !== false : form.summary === 'sum') : type === 'github' && form.githubMetric === 'views';
  const body = () => ({ ...form, label: form.label.trim() || name.slice(0, 80) });

  async function act(what) {
    setBusy(what);
    setError(null);
    try {
      if (what === 'try') setTried(await api.post(`${url}/try`, { ...body(), id: job?.id }));
      else onSaved(await api.post(job ? `${url}/${job.id}` : url, { ...body(), run: true }));
    } catch (err) {
      if (what === 'try') setTried(null);
      setError(err);
    } finally {
      setBusy('');
    }
  }

  const ready = type === 'github' ? releases || form.repo : type === 'api' ? form.url : form.metricId || (form.dataSource && form.sql);
  return (
    <form class="stack gap-16" noValidate onSubmit={(e) => { e.preventDefault(); act('save'); }}>
      {type === 'github' && <GitHubFields form={form} set={set} field={field} repos={lists.repos} releases={releases} />}
      {type === 'api' && <ApiFields form={form} field={field} job={job} />}
      {type === 'sql' && <SqlFields form={form} set={set} start={start} field={field} site={site} saved={lists.metrics} />}

      {ready && !releases && (
        <div class="stack gap-12">
          <div class="row"><button type="button" class="btn" disabled={Boolean(busy)} onClick={() => act('try')}>{busy === 'try' ? 'Trying…' : 'Try it'}</button></div>
          {tried && <Tried result={tried} type={type} onField={(f) => { set({ path: f.path }); setTried({ points: { [new Date().toISOString().slice(0, 10)]: f.value } }); }} />}
        </div>
      )}
      {error && <JobError error={error} />}

      {ready && (
        <>
          <div class="settings-grid">
            <label class="field">Name<input value={form.label} maxLength={80} placeholder={name} onInput={field('label', true)} /></label>
            <label class="field">Kauzl reads it
              <select value={form.schedule} onChange={field('schedule', true)}>
                <option value="daily">Every day</option>
                <option value="manual">Only when I ask</option>
              </select>
            </label>
            {type !== 'github' && (
              <label class="field">What it is
                <select value={form.currency} onChange={field('currency', true)}>
                  <option value="">A count</option>
                  {CURRENCIES.map(([code, label]) => <option key={code} value={code}>Money, in {label}</option>)}
                </select>
              </label>
            )}
          </div>
          {!releases && (
            <label class="tl-check"><input type="checkbox" checked={form.feed} onChange={field('feed', true)} />
              <span>Post it in my feed <span class="muted">· {counts && form.currency ? 'in the week’s money, and the days that stood out' : counts ? 'its latest day, and the days that stood out' : 'only when it changes'}</span></span>
            </label>
          )}
          <div class="row gap-8">
            <button type="submit" class={`btn${job ? '' : ' primary'}`} disabled={Boolean(busy)}>{busy === 'save' ? 'Saving…' : job ? 'Save changes' : 'Add it'}</button>
            {onCancel && <button type="button" class="btn ghost" onClick={onCancel} disabled={Boolean(busy)}>Cancel</button>}
          </div>
        </>
      )}
      {job && <p class="muted small m-0">Changing where the number comes from starts it over.</p>}
    </form>
  );
}

function JobError({ error }) {
  return (
    <div role="alert">
      <p class="small m-0 text-bad">{error.message}</p>
      {error.hint && <p class="note m-0">{error.hint}</p>}
    </div>
  );
}

const OTHER = '+';
function GitHubFields({ form, set, field, repos, releases }) {
  const [typing, setTyping] = useState(Boolean(form.repo) && !repos.includes(form.repo));
  if (!repos.length && !typing && !releases) {
    return (
      <div class="stack gap-12">
        <p class="m-0">Connect GitHub and your repositories show up here.</p>
        <div class="row gap-8">
          <a class="btn primary" href="#/account?i=github">Connect GitHub</a>
        </div>
      </div>
    );
  }
  return (
    <div class="settings-grid">
      <label class="field">What to save
        <select value={form.githubMetric} onChange={field('githubMetric')}>
          {/* Releases already come in by themselves; only an older job still has them. */}
          {Object.entries(GITHUB_METRICS).filter(([key]) => key !== 'releases' || releases).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        {form.githubMetric === 'views' && <small>Works for repositories you can push to.</small>}
      </label>
      {!releases && (
        <label class="field">Repository
          <select value={typing ? OTHER : form.repo} onChange={(e) => { const other = e.currentTarget.value === OTHER; setTyping(other); set({ repo: other ? '' : e.currentTarget.value }); }}>
            {repos.map((r) => <option key={r} value={r}>{r}</option>)}
            <option value={OTHER}>Another one…</option>
          </select>
          {typing && <input value={form.repo} maxLength={150} placeholder="owner/name" aria-label="Another repository" onInput={field('repo')} />}
        </label>
      )}
    </div>
  );
}

function ApiFields({ form, field, job }) {
  return (
    <>
      <label class="field">Address
        <input type="url" class="mono" value={form.url} onInput={field('url')} placeholder="https://example.com/stats.json" />
        <small>A public https address that replies with JSON.</small>
      </label>
      <div class="settings-grid">
        <label class="field">Which number
          <input class="mono" value={form.path} onInput={field('path')} placeholder="totals.visits" />
          <small>Not sure? Leave it blank and press Try it to see the numbers in the reply.</small>
        </label>
        <label class="field"><span class="field-label">Key <span class="muted">· optional</span></span>
          <input value={form.token} type="password" autoComplete="off" maxLength={4096} onInput={field('token')}
            placeholder={job?.authenticated && !form.clearToken ? 'Saved · leave blank to keep it' : ''} disabled={form.clearToken} />
          <small>Sent as a bearer token. Never shown again.</small>
        </label>
      </div>
      {job?.authenticated && <label class="tl-check"><input type="checkbox" checked={form.clearToken} onChange={field('clearToken')} /> Remove the saved key</label>}
    </>
  );
}

function SqlFields({ form, set, start, field, site, saved }) {
  const status = useAsync(async () => {
    const all = await api.get('/metrics');
    const dbs = all.dataSources.filter((d) => all.kinds[d.kind].sql);
    // Start from a database, with a query in its own SQL; one that's there stays.
    start((f) => {
      const ds = dbs.find((d) => d.id === f.dataSource) || dbs[0];
      return ds && !f.sql && !f.metricId ? { dataSource: ds.id, sql: exampleFor(all.kinds, ds) } : {};
    });
    return { ...all, dbs };
  }, []);
  if (status.error) return <ErrorState error={status.error} onRetry={status.reload} />;
  if (!status.data) return <Loading height={240} />;
  const { dbs, kinds } = status.data;
  const add = `#/account?${new URLSearchParams({ i: 'metrics', source: 'new', site: site.id, timeline: 'jobs' })}`;
  const ds = dbs.find((d) => d.id === form.dataSource);
  const pickDb = (e) => {
    const id = e.currentTarget.value;
    if (id === '+') { location.hash = add; return; }
    // A query you haven't touched changes to the new database's SQL.
    const next = dbs.find((d) => d.id === id);
    set({ dataSource: id, sql: exampleFor(kinds, next) });
  };
  if (!dbs.length && !saved.length) {
    return (
      <div class="stack gap-12">
        <p class="m-0">Add your database first. Kauzl only ever reads from it, and brings you back here.</p>
        <div class="row"><a class="btn primary" href={add}><Icon name="plus" size={14} /> Add a database</a></div>
      </div>
    );
  }
  return (
    <>
      <div class="settings-grid">
        {saved.length > 0 && (
          <label class="field">Query
            <select value={form.metricId} onChange={(e) => {
              const metricId = e.currentTarget.value;
              const first = ds || dbs[0];
              set({ metricId, ...(!metricId && !form.sql && first ? { dataSource: first.id, sql: exampleFor(kinds, first) } : {}) });
            }}>
              <option value="">A new one</option>
              {saved.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            <small>Or one you’ve already saved.</small>
          </label>
        )}
        {!form.metricId && dbs.length > 0 && (
          <label class="field">Database
            <select value={form.dataSource} onChange={pickDb}>
              {dbs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="+">Add another…</option>
            </select>
          </label>
        )}
      </div>
      {!form.metricId && (dbs.length
        ? (
          <>
            <SqlQuery ds={ds} kinds={kinds} sql={form.sql} onSql={(sql) => set({ sql })} />
            <div class="settings-grid">
              <label class="field">On days with no rows
                <select value={form.summary === 'sum' ? 'sum' : 'latest'} onChange={field('summary')}>
                  <option value="sum">Save 0</option>
                  <option value="latest">Save nothing</option>
                </select>
              </label>
            </div>
          </>
        )
        : <div class="row"><a class="btn" href={add}><Icon name="plus" size={14} /> Add a database</a></div>)}
    </>
  );
}

// What a try found: the number, a line when there are days to draw, or the
// numbers in a reply to pick from.
function Tried({ result, type, onField }) {
  if (result.fields) {
    return (
      <div class="stack gap-8" role="status">
        <p class="small m-0">It replied. Which number do you want?</p>
        <div class="row gap-6 wrap">
          {result.fields.map((f) => <button key={f.path} type="button" class="chip" onClick={() => onField(f)}><span class="mono">{f.path}</span> <b>{formatNumber(f.value)}</b></button>)}
        </div>
      </div>
    );
  }
  const dates = Object.keys(result.points).sort();
  if (!dates.length || result.rows === 0) {
    return <p class="small muted m-0" role="status">{type === 'sql' ? 'The query works, but found nothing in the last 28 days.' : 'It works, but there are no numbers yet.'}</p>;
  }
  const values = dates.map((d) => result.points[d]);
  const last = dates.length - 1;
  return (
    <div class="stack gap-8" role="status">
      <p class="small m-0 text-good"><Icon name="check" size={13} /> It works. {day(dates[last])}: <b>{formatNumber(values[last])}</b>{last > 0 ? `, and ${last} ${last === 1 ? 'day' : 'days'} before it` : ''}</p>
      {last > 1 && <LineChart labels={dates.map(day)} dates={dates} series={[{ label: 'Value', values }]} format={(v, axis) => formatNumber(v, { compact: axis })} height={140} />}
    </div>
  );
}
