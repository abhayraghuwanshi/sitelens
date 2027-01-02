import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, CHANGED, SecretField, Section, SiteMatches } from './ConnectionKit.jsx';
import { useSignIns } from '../../docs/docs.jsx';

// Cloudflare Web Analytics: a sign-in, or an API token. Each Kauzl site is matched to one
// Cloudflare counts by domain; a hand-picked one wins.
export function CloudflareAnalyticsSettings() {
  const status = useAsync(() => api.get('/cloudflare/status'), []);
  const list = useAsync(() => api.get('/cloudflare/sites').catch(() => null), []);
  const can = useSignIns();
  const [failed, setFailed] = useState('');
  const s = status.data || {};
  const signedIn = s.tokenSource === 'oauth';

  async function saveToken(token) {
    const r = await api.post('/cloudflare/settings', { token });
    status.reload();
    list.reload();
    return token ? `Saved · ${r.sites} ${r.sites === 1 ? 'site' : 'sites'} in Cloudflare.` : 'Removed the saved token.';
  }
  async function disconnect() {
    setFailed('');
    try {
      await saveToken('');
      window.dispatchEvent(new Event(CHANGED));
    } catch (err) {
      setFailed(err.message);
    }
  }
  async function match(siteId, site) {
    await api.post('/cloudflare/match', { siteId, site });
    list.reload();
  }

  return (
    <>
      <Access keyed={Boolean(s.tokenSource) && !signedIn} keyName="an API token" keySub="A custom token with two permissions, both Read: Account Analytics and Account Settings." error={failed || s.lastError}
        signIn={can && (can.cloudflare || signedIn ? {
          to: 'cloudflare', name: 'Cloudflare', on: signedIn, onDisconnect: disconnect,
          title: signedIn ? 'You’re signed in' : 'Sign in with Cloudflare',
          sub: signedIn ? 'Connect again to pick another account.' : 'No token to copy. Kauzl can only read your analytics and the list of your sites.',
        } : null)}>
        <SecretField label="Cloudflare API token" placeholder="Paste the token" source={signedIn ? '' : s.tokenSource || ''} envName="CLOUDFLARE_API_TOKEN"
          onSave={saveToken} onRemove={() => saveToken('')} />
      </Access>

      {s.tokenSource && list.data && (list.data.sites.length ? (
        <SiteMatches service="Cloudflare" rows={list.data.matches.map((m) => ({ ...m, value: m.siteId }))}
          options={list.data.sites.map((x) => ({ value: x.id, label: x.name }))} onPick={match} />
      ) : (
        <Section title="Your sites in Cloudflare">
          <p class="muted m-0">Cloudflare isn’t counting visits for any site yet. Open Web Analytics in Cloudflare and add yours.</p>
        </Section>
      ))}
    </>
  );
}
