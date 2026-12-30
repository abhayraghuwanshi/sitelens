import { useEffect } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';

// Counting a table's rows per day, in the database's own SQL.
const DAY_OF = { postgres: (c) => `${c}::date`, mysql: (c) => `DATE(${c})`, sqlite: (c) => `date(${c})` };
export const dialect = (kinds, ds) => (ds?.kind === 'mysql' ? 'mysql' : kinds[ds?.kind]?.placeholders === 'postgres' ? 'postgres' : 'sqlite');
export const quote = (name, kind) => name.split('.').map((part) => (/^[a-z_][a-z0-9_]*$/.test(part) ? part : kind === 'mysql' ? `\`${part}\`` : `"${part}"`)).join('.');
export function countSql(kind, table, column) {
  const c = quote(column, kind);
  return `SELECT ${DAY_OF[kind](c)} AS day,\n       count(*) AS value\nFROM ${quote(table, kind)}\nWHERE ${c} >= {{start}} AND ${c} < {{end}}\nGROUP BY 1`;
}

// The starting query. Signed in to Supabase, a table is written with its schema.
export const exampleFor = (kinds, ds) => countSql(dialect(kinds, ds), ds?.kind === 'supabase' ? 'public.signups' : 'signups', 'created_at');

// Columns that hold a day: by type, or by name where dates are kept as text (SQLite).
const isDate = (c) => /date|time/.test(c.type) || (/text|char/.test(c.type) && /(_at|date|day|time)$/i.test(c.name));
export const datesOf = (table) => table.columns.filter(isDate).sort((a, b) => /^created/i.test(b.name) - /^created/i.test(a.name));

// A query beside its database's tables. Picking a table writes the query for you;
// writing your own always works. `ds` is the database, or null for an older setup.
export function SqlQuery({ ds, kinds, sql, onSql, rows = 8, inline = false }) {
  const tables = useAsync(() => (ds ? api.get(`/data-sources/${ds.id}/tables`) : Promise.resolve(null)), [ds?.id]);
  const all = tables.data?.tables || [];
  const dated = all.filter((t) => datesOf(t).length);
  const kind = dialect(kinds, ds);
  // What the query counts, when it's one of ours.
  const picked = dated.flatMap((t) => datesOf(t).map((c) => ({ table: t, column: c.name }))).find((x) => countSql(kind, x.table.name, x.column) === sql);
  const pick = (table, column) => onSql(countSql(kind, table.name, column || datesOf(table)[0].name));

  // The example names a table you may not have: start from one you do, and in
  // Supabase from the people who signed up.
  useEffect(() => {
    if (dated.length && !picked && sql === exampleFor(kinds, ds)) pick(dated.find((t) => t.name === 'auth.users') || dated[0]);
  }, [tables.data]);

  return (
    <div class="stack gap-12">
      {dated.length > 0 && (
        <div class="settings-grid">
          <label class="field">Count the rows in
            <select value={picked?.table.name || ''} onChange={(e) => { const t = dated.find((x) => x.name === e.currentTarget.value); if (t) pick(t); }}>
              {!picked && <option value="">My own query</option>}
              {dated.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
            </select>
          </label>
          {picked && (
            <label class="field">Each one’s day
              <select value={picked.column} onChange={(e) => pick(picked.table, e.currentTarget.value)}>
                {datesOf(picked.table).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      <div class="ds-editor">
        <label class="field ds-query">Query
          <textarea rows={rows} class="mono" spellcheck={false} value={sql} onInput={(e) => onSql(e.currentTarget.value)} />
          <small>
            Return one row per day: <code>day</code> and <code>value</code>.
            {' '}<code>{'{{start}}'}</code> and <code>{'{{end}}'}</code> are the dates to read (end not included). If your dates are numbers, use <code>{'{{start_ms}}'}</code> or <code>{'{{start_s}}'}</code>.
          </small>
        </label>
        <Tables tables={tables} none={!ds && (inline ? 'Not listed for older setups.' : 'Pick a database.')} />
      </div>
    </div>
  );
}

// A database's tables, each opening to its columns. `tables` is the loading list; `none` says why there's no list.
export function Tables({ tables, none = '' }) {
  const all = tables.data?.tables || [];
  return (
    <aside class="ds-tables" aria-label="Tables">
      <h3 class="nx-label-sm">Tables</h3>
      {none ? <p class="small muted m-0">{none}</p>
        : tables.error ? <p class="small text-bad m-0">{tables.error.message}</p>
          : !tables.data ? <p class="small muted m-0">Loading…</p>
            : !all.length ? <p class="small muted m-0">No tables found.</p>
              : (
                <ul class="ds-table-list">
                  {all.map((t) => (
                    <li key={t.name}>
                      <details>
                        <summary class="mono">{t.name}</summary>
                        <ul>{t.columns.map((c) => <li key={c.name} class="mono small"><span>{c.name}</span> <span class="muted">{c.type}</span></li>)}</ul>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
    </aside>
  );
}
