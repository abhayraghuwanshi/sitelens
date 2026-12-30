import { useEffect, useRef, useState } from 'preact/hooks';
import { formatNumber } from '@shared/format.js';
import { api } from '../api.js';
import { useAsync, usePersistent } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { LineChart } from '../charts/LineChart.jsx';
import { Tables, countSql, datesOf, dialect, quote } from '../pages/settings/SqlQuery.jsx';

// Ask one of your databases anything and see the rows. Starts from a sample made from its own
// tables; a query that gives one number a day can be kept as a job. It only ever reads.

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const PLAIN = /char|text|enum|user-defined/;
const NOT_A_KIND = /(^|_)(id|uuid|email|name|token|hash|key|url|password|phone)s?$|^(id|encrypted_)/i;

// The samples for a table, each a whole query in the database's own SQL.
export function samplesFor(kind, table) {
  const name = quote(table.name, kind);
  const day = datesOf(table)[0]?.name;
  const at = day && quote(day, kind);
  const word = table.columns.find((c) => PLAIN.test(c.type) && !NOT_A_KIND.test(c.name) && !datesOf({ columns: [c] }).length);
  const by = word && quote(word.name, kind);
  return [
    { key: 'latest', label: day ? 'Latest rows' : 'First rows', sql: `SELECT *\nFROM ${name}${at ? `\nORDER BY ${at} DESC` : ''}\nLIMIT 20` },
    { key: 'count', label: 'How many', sql: `SELECT count(*) AS total\nFROM ${name}` },
    ...(day ? [{ key: 'days', label: 'New each day', sql: `${countSql(kind, table.name, day)}\nORDER BY 1 DESC` }] : []),
    ...(word ? [{ key: 'by', label: `By ${word.name.replaceAll('_', ' ')}`, sql: `SELECT ${by},\n       count(*) AS total\nFROM ${name}\nGROUP BY 1\nORDER BY 2 DESC\nLIMIT 20` }] : []),
  ];
}

// The query on its way to New job, kept for this tab only so it isn't in the address.
const SENT = 'kauzl:query-for-job';
const send = (db, sql) => { try { sessionStorage.setItem(SENT, JSON.stringify({ db, sql })); } catch { /* New job starts from its own example */ } };
export function sentQuery(db) {
  try {
    const sent = JSON.parse(sessionStorage.getItem(SENT));
    return sent?.db === db ? sent.sql : '';
  } catch { return ''; }
}

export function RunQuery({ picked, site }) {
  const status = useAsync(() => api.get('/metrics'), []);
  if (status.error) return <ErrorState error={status.error} onRetry={status.reload} />;
  if (!status.data) return <Loading height={360} />;
  const { kinds, dataSources } = status.data;
  const all = dataSources.filter((d) => kinds[d.kind].sql);
  const mine = site ? all.filter((d) => d.siteIds.includes(site)) : all;
  const ds = all.find((d) => d.id === picked) || mine[0] || all[0];
  if (!ds) {
    return (
      <div class="state">
        <h3>No database to ask yet</h3>
        <p>Add Supabase, Neon, Postgres, MySQL, PlanetScale, Turso or Cloudflare D1. Kauzl only ever reads from it.</p>
        <a class="btn primary" href={`#/account?${new URLSearchParams({ i: 'metrics', source: 'new', to: 'page', ...(site ? { site } : {}) })}`}>Add a database</a>
      </div>
    );
  }
  return <Runner key={ds.id} ds={ds} kinds={kinds} site={site || ds.siteIds[0] || ''}
    databases={all} onDatabase={(id) => { location.hash = `#/${site ? `site/${encodeURIComponent(site)}/` : ''}databases?query=${id}`; }} />;
}

function Runner({ ds, kinds, site, databases, onDatabase }) {
  const kind = dialect(kinds, ds);
  const tables = useAsync(() => api.get(`/data-sources/${ds.id}/tables`), [ds.id]);
  const all = tables.data?.tables || [];
  const [tableName, setTable] = useState('');
  const [sql, setSql] = usePersistent(`query:${ds.id}`, '');
  // The one you picked, or the one a sample you came back to reads. Else, in Supabase, the people
  // who signed up; elsewhere, a table with days in it.
  const table = all.find((t) => t.name === tableName) || all.find((t) => samplesFor(kind, t).some((s) => s.sql === sql)) || all.find((t) => t.name === 'auth.users') || all.find((t) => datesOf(t).length) || all[0];
  const samples = table ? samplesFor(kind, table) : [];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null); // with the `sql` it answers
  const running = useRef(null); // stops the query under way
  const stop = () => { running.current?.abort(); running.current = null; setBusy(false); };
  useEffect(() => () => running.current?.abort(), []);

  // A first look has something to run. A query you wrote before comes back instead.
  useEffect(() => { if (!sql && samples.length) setSql(samples[0].sql); }, [tables.data]);

  async function run(query = sql) {
    running.current?.abort();
    const mine = running.current = new AbortController();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post(`/data-sources/${ds.id}/query`, { sql: query }, { signal: mine.signal });
      if (mine === running.current) setResult({ ...r, sql: query });
    } catch (err) {
      if (mine === running.current) { setError(err); setResult(null); }
    } finally {
      if (mine === running.current) stop();
    }
  }
  const start = (sample) => { setTable(table.name); setSql(sample.sql); run(sample.sql); };
  const onKey = (e) => {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    if (!busy && sql.trim()) run();
  };

  return (
    <div class="stack gap-16 rq">
      <div class="settings-grid">
        <label class="field">Database
          <select value={ds.id} onChange={(e) => onDatabase(e.currentTarget.value)}>
            {databases.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
        {table && (
          <label class="field">Table
            <select value={table.name} onChange={(e) => setTable(e.currentTarget.value)}>
              {all.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {samples.length > 0 && (
        <div class="rq-samples" role="group" aria-label={`Sample queries for ${table.name}`}>
          <span class="muted small">Try</span>
          {samples.map((s) => <button key={s.key} type="button" class="btn" aria-pressed={sql === s.sql} disabled={busy} onClick={() => start(s)}>{s.label}</button>)}
        </div>
      )}
      <div class="ds-editor">
        <form class="stack gap-12" onSubmit={(e) => { e.preventDefault(); run(); }}>
          <label class="field ds-query">Query
            <textarea rows={8} class="mono" spellcheck={false} value={sql} placeholder="SELECT …" onInput={(e) => setSql(e.currentTarget.value)} onKeyDown={onKey} />
            <small>Read-only. <code>{'{{start}}'}</code> and <code>{'{{end}}'}</code> stand for the last 28 days. A query is stopped after 20 seconds.</small>
          </label>
          <div class="row gap-8">
            <button type="submit" class="btn primary" disabled={busy || !sql.trim()}><Icon name="play" size={13} /> {busy ? 'Running…' : 'Run'}</button>
            {busy && <button type="button" class="btn" onClick={stop}>Stop</button>}
            <span class="muted small rq-key">{isMac ? '⌘' : 'Ctrl'} + Enter</span>
          </div>
        </form>
        <Tables tables={tables} />
      </div>
      {error && <div role="alert"><p class="m-0 text-bad">{error.message}</p>{error.hint && <p class="note m-0">{error.hint}</p>}</div>}
      {result && <Result result={result} onSave={site && isDaily(result) ? () => {
        send(ds.id, result.sql);
        location.hash = `#/site/${encodeURIComponent(site)}/jobs?${new URLSearchParams({ new: 'sql', db: ds.id, sent: '1' })}`;
      } : null} />}
    </div>
  );
}

const DAY = /^\d{4}-\d{2}-\d{2}/;
const at = (columns, name) => columns.findIndex((c) => c.toLowerCase() === name);
const numeric = (v) => v !== null && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));

// What a job needs: a `day` and a number called `value`.
export function isDaily({ columns, rows }) {
  const d = at(columns, 'day'), v = at(columns, 'value');
  return d >= 0 && v >= 0 && rows.length > 0 && rows.every((r) => DAY.test(r[d]) && numeric(r[v]));
}

const csvCell = (v) => { const s = v === null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Result({ result, onSave }) {
  const { columns, rows, more, ms } = result;
  const [copied, setCopied] = useState(false);
  if (!rows.length) return <p class="muted m-0" role="status">The query works, but found no rows.</p>;
  const copy = async () => {
    await navigator.clipboard.writeText([columns, ...rows].map((r) => r.map(csvCell).join(',')).join('\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const right = columns.map((_, i) => rows.every((r) => r[i] === null || typeof r[i] === 'number'));
  return (
    <section class="stack gap-12" aria-label="Result">
      <div class="cx-section-head">
        <p class="m-0" role="status"><b>{more ? `The first ${formatNumber(rows.length)} rows` : `${formatNumber(rows.length)} ${rows.length === 1 ? 'row' : 'rows'}`}</b> <span class="muted small">in {ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`}</span></p>
        <div class="row gap-6">
          {onSave && <button type="button" class="btn" onClick={onSave}>Save as a daily number</button>}
          <button type="button" class="btn ghost" onClick={copy}>{copied ? 'Copied' : 'Copy as CSV'}</button>
        </div>
      </div>
      {isDaily(result) && rows.length > 2 && <Daily columns={columns} rows={rows} />}
      <div class="card card-plain table-wrap rq-rows">
        <table class="data">
          <thead><tr>{columns.map((c, i) => <th key={c} class={right[i] ? 'num' : ''}>{c}</th>)}</tr></thead>
          <tbody>
            {rows.map((r, n) => (
              <tr key={n}>{r.map((v, i) => <td key={i} class={right[i] ? 'num' : ''} title={typeof v === 'string' && v.length > 40 ? v : undefined}>{v === null ? <span class="muted">empty</span> : String(v)}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// A number a day, as the line a job would draw.
function Daily({ columns, rows }) {
  const d = at(columns, 'day'), v = at(columns, 'value');
  const days = rows.map((r) => [String(r[d]).slice(0, 10), Number(r[v])]).sort((a, b) => a[0].localeCompare(b[0]));
  const dates = days.map(([day]) => day);
  return <LineChart labels={dates.map(shortDay)} dates={dates} series={[{ label: 'Value', values: days.map(([, n]) => n) }]} format={(n, axis) => formatNumber(n, { compact: axis })} height={150} />;
}
