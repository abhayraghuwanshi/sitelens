import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Loading, ErrorState } from '../../components/ui.jsx';
import { BrandIcon } from '../../components/BrandIcon.jsx';
import { Access, CHANGED, SecretField, Section, SeveralPicked, SiteMatches } from './ConnectionKit.jsx';
import { useSignIns } from '../../docs/docs.jsx';
import { HostProjects } from './HostProjects.jsx';

// Netlify: a personal access token, then each site it hosts. Production deploys
// — including the failed ones — show on the matched site's Timeline.

export function NetlifySettings() {
  const status = useAsync(() => api.get('/netlify/status'), []);
  const can = useSignIns();
  const signedIn = status.data?.tokenSource === 'oauth';
  const s = status.data || {};
  const connected = Boolean(s.tokenSource);

  async function saveToken(token) {
    const r = await api.post('/netlify/token', { token });
    status.reload();
    return token ? `Saved${r.login ? `. Signed in as ${r.login}` : ''}.` : 'Removed the saved token.';
  }

  return (
    <>
      <Access keyed={connected && !signedIn} keyName="an access token" keySub="A personal access token, if you’d rather not sign in." error={s.lastError}
        signIn={can && (can.netlify || signedIn ? {
          to: 'netlify', name: 'Netlify', on: signedIn, onDisconnect: () => saveToken('').then(() => dispatchEvent(new Event(CHANGED))),
          title: signedIn ? `You’re signed in${s.login ? ` as ${s.login}` : ''}` : 'Sign in with Netlify',
          sub: signedIn ? 'Shows your production deploys.' : 'No token to copy.',
        } : null)}>
        <SecretField label="Netlify token" placeholder="Paste your personal access token" source={signedIn ? '' : s.tokenSource || ''} envName="NETLIFY_TOKEN" onSave={saveToken} onRemove={() => saveToken('')} />
      </Access>

      {connected && <NetlifySites />}
    </>
  );
}

function NetlifySites() {
  const list = useAsync((o) => api.get(`/netlify/sites${o?.fresh ? '?fresh=1' : ''}`), []);
  if (list.error) return <Section title="Your sites on Netlify"><ErrorState error={list.error} onRetry={list.reload} /></Section>;
  if (!list.data) return <Section title="Your sites on Netlify"><Loading height={160} /></Section>;
  const { netlifySites, sites, yours } = list.data;
  const others = yours.filter((p) => p.host && !p.sites.length);
  const matched = sites.flatMap((x) => x.siteIds.map((siteId) => ({ ...x, siteId })));

  async function match(siteId, netlifySiteId) {
    await api.post('/netlify/match', { siteId, netlifySiteId });
    list.reload();
  }

  return (
    <>
      <SiteMatches service="Netlify" title="Your sites on Netlify" none="Not on Netlify" onPick={match}
        actions={<button class="btn ghost" type="button" onClick={() => list.reload({ fresh: true })}>Refresh</button>}
        rows={sites.map((x) => ({
          ...x, value: x.siteId,
          end: x.siteIds.length > 1 && <SeveralPicked names={x.siteIds.map((id) => netlifySites.find((n) => n.id === id)?.name || id)} site={x.id} />,
        }))}
        options={netlifySites.map((n) => ({ value: n.id, label: `${n.name}${n.customDomain || n.netlifyDomain ? ` · ${n.customDomain || n.netlifyDomain}` : ''}` }))} />

      {others.length > 0 && <HostProjects title="Not in Kauzl yet" projects={others} />}

      <Section title={`Matched sites (${matched.length})`}>
        {matched.length ? (
          <div class="ag-rows">
            {matched.map((x) => {
              const n = netlifySites.find((site) => site.id === x.siteId);
              return (
                <div key={`${x.id}:${x.siteId}`} class="ag-row">
                  <div class="ag-row-head">
                    <span class="brand-tile"><BrandIcon name="netlify" /></span>
                    <span class="ag-row-name"><b>{n?.name || x.siteId}</b><span class="small muted">{n?.customDomain || n?.netlifyDomain || x.host} · {x.label}</span></span>
                    <a class="small" href={`https://app.netlify.com/sites/${encodeURIComponent(n?.name || x.siteId)}/deploys`} target="_blank" rel="noreferrer">Open in Netlify ↗</a>
                  </div>
                  <div class="ag-row-body"><SiteDeploys siteId={x.siteId} /></div>
                </div>
              );
            })}
          </div>
        ) : <p class="muted m-0">None of your sites matched a Netlify site. Pick one above.</p>}
      </Section>
    </>
  );
}

// The last few production deploys Netlify has for one site, failures included.
function SiteDeploys({ siteId }) {
  const d = useAsync(() => api.get(`/netlify/sites/${siteId}/deploys`), [siteId]);
  if (d.error) return <p class="small text-bad m-0">Couldn’t read deploys: {d.error.message}</p>;
  if (!d.data) return <Loading height={80} />;
  const rows = (d.data.deploys || [])
    .filter((x) => x.context === 'production' && (x.state === 'ready' || x.state === 'failed' || x.state === 'error'))
    .slice(0, 5);
  if (!rows.length) return <p class="small muted m-0">No production deploys yet.</p>;
  return (
    <div class="cx-list">
      {rows.map((x) => (
        <div key={x.id} class="cx-list-row">
          <span class="cx-list-name"><b>{x.commit || `Deploy ${x.id.slice(0, 7)}`}</b><span class="small muted">{new Date(x.created).toLocaleDateString()} · {x.ref || 'main'}</span></span>
          <span class={`small ${x.state === 'ready' ? 'muted' : 'text-bad'}`}>{x.state === 'ready' ? 'Ready' : 'Failed'}</span>
        </div>
      ))}
    </div>
  );
}
