import { useState } from 'preact/hooks';
import { formatNumber, formatRelative } from '@shared/format.js';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Loading, ErrorState } from '../../components/ui.jsx';
import { Access, SecretField, Section, SeveralPicked, SiteMatches } from './ConnectionKit.jsx';

// Fly.io: a token, then each app with the site it serves, its machines, edge
// traffic and recent releases. Releases show on the matched site's Timeline.
export function FlySettings() {
  const status = useAsync(() => api.get('/fly/status'), []);
  const s = status.data || {};
  const connected = Boolean(s.tokenSource);

  async function saveToken(token) {
    const r = await api.post('/fly/token', { token });
    status.reload();
    return token ? `Saved${r.login ? `. Signed in as ${r.login}` : ''}.` : 'Removed the saved token.';
  }

  return (
    <>
      <Access keyed={connected} keySub="Fly has no sign-in for other apps, so it takes a read-only token." error={s.lastError}>
        <SecretField label="Fly.io token" placeholder="FlyV1 fm2_…" source={s.tokenSource || ''} envName="FLY_API_TOKEN" onSave={saveToken} onRemove={() => saveToken('')} />
      </Access>

      {connected && <FlyApps />}
    </>
  );
}

function FlyApps() {
  const list = useAsync((o) => api.get(`/fly/apps${o?.fresh ? '?fresh=1' : ''}`), []);
  if (list.error) return <Section title="Your apps"><ErrorState error={list.error} onRetry={list.reload} /></Section>;
  if (!list.data) return <Section title="Your apps"><Loading height={160} /></Section>;
  const { apps, sites } = list.data;
  const siteFor = (app) => sites.find((x) => x.apps.includes(app));

  async function match(siteId, app) {
    await api.post('/fly/match', { siteId, app });
    list.reload();
  }

  return (
    <>
      <SiteMatches service="Fly" title="Your sites on Fly" none="Not on Fly" onPick={match}
        rows={sites.map((x) => ({ ...x, value: x.app, end: x.apps.length > 1 && <SeveralPicked names={x.apps} site={x.id} /> }))}
        options={apps.map((a) => ({ value: a.name, label: a.name }))} />

      <Section title={`Apps (${apps.length})`} actions={<button class="btn ghost" type="button" onClick={() => list.reload({ fresh: true })}>Refresh</button>}>
        {apps.length ? (
          <div class="ag-rows">
            {apps.map((a) => <FlyApp key={a.name} app={a} site={siteFor(a.name)} />)}
          </div>
        ) : <p class="muted m-0">This token sees no apps. A token made for one org only sees that org’s apps.</p>}
      </Section>
    </>
  );
}

const STATE_TONE = { deployed: 'on', running: 'on', started: 'on', suspended: 'off', stopped: 'off', pending: 'warn', failed: 'warn' };

function FlyApp({ app, site }) {
  const [open, setOpen] = useState(false);
  const tone = STATE_TONE[app.status] || (app.deployed ? 'on' : 'off');
  return (
    <div class="ag-row">
      <div class="ag-row-head">
        <span class="brand-tile"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" fill={tone === 'on' ? 'var(--good-ink)' : 'var(--text-3)'} /></svg></span>
        <span class="ag-row-name">
          <b>{app.name}</b>
          <span class="small muted">
            {app.domains[0] || app.hostname}{app.release ? ` · v${app.release.version} ${formatRelative(app.release.created)}` : ''}{site ? ` · ${site.label}` : ''}
          </span>
        </span>
        <span class={`cx-pill ${tone}`}><span class={`dot${tone === 'on' ? ' on' : ''}`} />{app.status || (app.deployed ? 'deployed' : 'not deployed')}</span>
        <button class="btn ghost" type="button" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : 'Details'}</button>
      </div>
      {open && <div class="ag-row-body"><FlyAppDetail name={app.name} /></div>}
    </div>
  );
}

function FlyAppDetail({ name }) {
  const d = useAsync(() => api.get(`/fly/apps/${name}`), [name]);
  if (d.error) return <ErrorState error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Loading height={120} />;
  const { traffic: t, machines, releases } = d.data;
  const num = (v) => (v === null || v === undefined ? '—' : formatNumber(v));
  const max = Math.max(1, ...(t.days || []).map((x) => x.requests));
  return (
    <div class="fly-detail">
      {t.error ? <p class="small text-bad m-0">Metrics: {t.error}</p> : (
        <div class="fly-kpis">
          <div><span class="small muted">Requests, 24h</span><b>{num(t.requests)}</b></div>
          <div><span class="small muted">5xx errors, 24h</span><b class={t.errors ? 'text-bad' : ''}>{num(t.errors)}</b></div>
          <div><span class="small muted">Response time p95</span><b>{t.p95ms === null ? '—' : `${formatNumber(t.p95ms)} ms`}</b></div>
        </div>
      )}
      {!t.error && t.days?.length > 0 && (
        <div class="fly-days" aria-label="Requests per day">
          {t.days.map((x) => (
            <div key={x.date} title={`${x.date}: ${formatNumber(x.requests)} requests`}>
              <span style={{ height: `${Math.max(2, (x.requests / max) * 100)}%` }} />
              <small class="muted">{x.date.slice(5)}</small>
            </div>
          ))}
        </div>
      )}
      <div>
        <h4 class="ag-group-h">Machines</h4>
        {machines.error ? <p class="small text-bad m-0">{machines.error}</p> : machines.length ? (
          <div class="row gap-6 wrap">
            {machines.map((m) => <span key={m.id} class={`chip${m.state === 'started' ? ' good' : ''}`}>{m.region} · {m.state}</span>)}
          </div>
        ) : <p class="small muted m-0">No machines.</p>}
      </div>
      <div>
        <h4 class="ag-group-h">Recent releases</h4>
        {releases.error ? <p class="small text-bad m-0">{releases.error}</p> : releases.length ? (
          <ul class="fly-releases">
            {releases.slice(0, 6).map((r) => (
              <li key={r.version}>
                <b>v{r.version}</b>
                <span class="small muted">{formatRelative(r.created)}{r.by ? ` · ${r.by}` : ''}{r.description ? ` · ${r.description}` : ''}</span>
                <span class={`small ${/fail/.test(r.status) ? 'text-bad' : 'muted'}`}>{r.status}</span>
              </li>
            ))}
          </ul>
        ) : <p class="small muted m-0">No releases yet.</p>}
      </div>
      <a class="small" href={`https://fly.io/apps/${name}`} target="_blank" rel="noreferrer">Open in Fly ↗</a>
    </div>
  );
}
