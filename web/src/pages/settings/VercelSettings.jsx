import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { ErrorState, Loading } from '../../components/ui.jsx';
import { Section, Gets, Facts, SecretField, SignInRow } from './ConnectionKit.jsx';
import { HostProjects } from './HostProjects.jsx';

export function VercelSettings() {
  const status = useAsync(() => api.get('/vercel/status'), []);
  const connect = useAsync(() => api.get('/connect').catch(() => ({})), []);
  const canConnect = Boolean(connect.data?.vercel);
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
      <Section title="What you get">
        <Gets items={[
          'Production deploys as moments in each site’s Trends',
          'A deploy lined up with the traffic change that followed it',
          'With an access token: visits from Web Analytics, and what each project was charged on paid plans',
        ]} />
      </Section>

      {(canConnect || signedIn) && (
        <Section title="Account">
          <SignInRow to="vercel" name="Vercel" on={signedIn} onDisconnect={remove}
            title={signedIn ? `Connected${s.login ? ` as ${s.login}` : ''}` : 'Sign in with Vercel'}
            sub={signedIn ? 'Shows your deploys.' : s.tokenSource === 'settings' ? 'Replaces your saved token, and shows deploys only.' : 'The quickest way to see your deploys: no token to copy.'} />
        </Section>
      )}

      <Section title={canConnect && !hasToken ? 'Or use a token instead' : 'Access token'} sub="It shows visits and charges too. Vercel doesn’t share those with a sign-in.">
        <SecretField label="Vercel access token" placeholder="Paste the token" source={hasToken ? s.tokenSource : ''} envName="VERCEL_TOKEN"
          extra={teamField} onSave={saveToken} onRemove={remove} />
        {s.lastError && <p class="small text-bad m-0">{s.lastError}</p>}
      </Section>

      {s.tokenSource && <VercelProjects key={s.tokenSource + s.teamId} />}

      {s.tokenSource && (
        <Section title="Signed in">
          <Facts items={[
            { label: 'Signed in as', value: s.login },
            { label: 'Team', value: s.teamId && <span class="mono">{s.teamId}</span> },
          ]} />
        </Section>
      )}
    </>
  );
}

function VercelProjects() {
  const list = useAsync((o) => api.get(`/vercel/projects${o?.fresh ? '?fresh=1' : ''}`), []);
  if (!list.data) return <Section title="Your projects on Vercel">{list.error ? <ErrorState error={list.error} onRetry={list.reload} /> : <Loading height={160} />}</Section>;
  return <HostProjects title="Your projects on Vercel" projects={list.data.yours} onRefresh={() => list.reload({ fresh: true })} />;
}
