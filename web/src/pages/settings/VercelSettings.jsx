import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { ErrorState, Loading } from '../../components/ui.jsx';
import { Access, SecretField, Section } from './ConnectionKit.jsx';
import { useSignIns } from '../../docs/docs.jsx';
import { HostProjects } from './HostProjects.jsx';

export function VercelSettings() {
  const status = useAsync(() => api.get('/vercel/status'), []);
  const can = useSignIns();
  const [teamId, setTeamId] = useState(null);
  const s = status.data || {};
  const signedIn = s.tokenSource === 'oauth';
  const hasToken = Boolean(s.tokenSource) && !signedIn;
  const team = teamId ?? s.teamId ?? '';

  async function saveToken(token) {
    const r = await api.post('/vercel/token', { token, teamId: team });
    status.reload();
    return r.login ? `Saved. Signed in as ${r.login}.` : 'Saved.';
  }
  async function remove() {
    await api.post('/vercel/token', { token: '', teamId: '' });
    setTeamId(null);
    status.reload();
    return 'Removed the saved token.';
  }

  const teamField = (
    <label class="field m-0">Team ID <span class="muted small">(optional)</span>
      <input class="mono" placeholder="team_…" value={team} onInput={(e) => setTeamId(e.currentTarget.value)} />
      <small>Leave empty to use your default team.</small>
    </label>
  );

  return (
    <>
      <Access keyed={hasToken} keyName="an access token" keySub="It shows visits and charges too. Vercel doesn’t share those with a sign-in." error={s.lastError}
        signIn={can && (can.vercel || signedIn ? {
          to: 'vercel', name: 'Vercel', on: signedIn, onDisconnect: remove,
          title: signedIn ? `You’re signed in${s.login ? ` as ${s.login}` : ''}` : hasToken ? 'Or sign in with Vercel' : 'Sign in with Vercel',
          sub: signedIn ? 'Shows your deploys.' : hasToken ? 'Replaces your saved token, and shows deploys only.' : 'No token to copy. Shows your deploys.',
        } : null)}>
        <SecretField label="Vercel access token" placeholder="Paste the token" source={hasToken ? s.tokenSource : ''} envName="VERCEL_TOKEN"
          extra={teamField} onSave={saveToken} onRemove={remove} />
      </Access>

      {s.tokenSource && <VercelProjects key={s.tokenSource + s.teamId} />}
    </>
  );
}

function VercelProjects() {
  const list = useAsync((o) => api.get(`/vercel/projects${o?.fresh ? '?fresh=1' : ''}`), []);
  if (!list.data) return <Section title="Your projects on Vercel">{list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : <Loading height={160} />}</Section>;
  return <HostProjects title="Your projects on Vercel" projects={list.data.yours} onRefresh={() => list.reload({ fresh: true })} />;
}
