import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Loading, ErrorState } from '../../components/ui.jsx';
import { Access, SecretField, Section, SeveralPicked, SiteMatches } from './ConnectionKit.jsx';
import { HostProjects } from './HostProjects.jsx';

// Cloudflare Pages: an API token, then which project each site is. Production deploys, the failed
// ones too, show in the matched site's Trends and on its Hosting page.
export function CloudflarePagesSettings() {
  const status = useAsync(() => api.get('/cloudflare-pages/status'), []);
  const s = status.data || {};

  async function saveToken(token) {
    const r = await api.post('/cloudflare-pages/token', { token });
    status.reload();
    return token ? `Saved. ${r.projects === 1 ? '1 project' : `${r.projects} projects`} found.` : 'Removed the saved token.';
  }

  return (
    <>
      <Access keyed={Boolean(s.tokenSource)} keySub="Make a custom token with two permissions, both Read: Cloudflare Pages and Account Settings." error={s.lastError}>
        <SecretField label="Cloudflare API token" placeholder="Paste your API token" source={s.tokenSource || ''} onSave={saveToken} onRemove={() => saveToken('')} />
      </Access>
      {s.tokenSource && <PagesProjects />}
    </>
  );
}

function PagesProjects() {
  const list = useAsync((o) => api.get(`/cloudflare-pages/projects${o?.fresh ? '?fresh=1' : ''}`), []);
  const title = 'Your sites on Cloudflare Pages';
  if (list.error) return <Section title={title}><ErrorState error={list.error} onRetry={list.reload} /></Section>;
  if (!list.data) return <Section title={title}><Loading height={160} /></Section>;
  const { projects, sites, yours } = list.data;
  const others = yours.filter((p) => p.host && !p.sites.length);
  return (
    <>
      <SiteMatches service="Cloudflare Pages" title={title} none="Not on Cloudflare Pages"
        onPick={async (site, project) => { await api.post('/cloudflare-pages/match', { site, project }); list.reload(); }}
        actions={<button class="btn ghost" type="button" onClick={() => list.reload({ fresh: true })}>Refresh</button>}
        rows={sites.map((x) => ({ ...x, value: x.project, end: x.projects.length > 1 && <SeveralPicked names={x.projects.map((id) => projects.find((p) => p.id === id)?.name || id)} site={x.id} /> }))}
        options={projects.map((p) => ({ value: p.id, label: `${p.name}${p.host ? ` · ${p.host}` : ''}` }))} />
      {others.length > 0 && <HostProjects title="Not in Kauzl yet" projects={others} />}
    </>
  );
}
