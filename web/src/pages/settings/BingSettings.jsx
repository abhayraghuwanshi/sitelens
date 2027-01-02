import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, CHANGED, SecretField, SiteMatches } from './ConnectionKit.jsx';
import { useSignIns } from '../../docs/docs.jsx';

export function BingSettings() {
  const status = useAsync(() => api.get('/bing/status'), []);
  const can = useSignIns();
  const s = status.data || { sites: [], matches: [] };
  const signedIn = s.source === 'oauth';

  async function saveKey(key) {
    const r = await api.post('/bing/key', { key });
    status.reload();
    return key ? `Saved. ${r.sites.length} site${r.sites.length === 1 ? '' : 's'} in your Bing account.` : 'Removed.';
  }

  async function match(siteId, siteUrl) {
    await api.post('/bing/match', { siteId, siteUrl });
    status.reload();
  }

  return (
    <>
      <Access keyed={Boolean(s.source) && !signedIn} error={s.error}
        signIn={can && (can.bing || signedIn ? {
          to: 'bing', name: 'Bing', on: signedIn, onDisconnect: () => saveKey('').then(() => dispatchEvent(new Event(CHANGED))),
          title: signedIn ? 'You’re signed in' : 'Sign in with Bing Webmaster Tools',
          sub: signedIn ? `${s.sites.length} site${s.sites.length === 1 ? '' : 's'} in your Bing account.` : 'No key to copy.',
        } : null)}>
        <SecretField label="Bing Webmaster API key" placeholder="Paste the key from API access" source={signedIn ? '' : s.source || ''} envName="BING_WEBMASTER_KEY"
          onSave={saveKey} onRemove={() => saveKey('')} />
      </Access>

      {s.source && s.matches.length > 0 && (
        <SiteMatches service="Bing" rows={s.matches.map((m) => ({ ...m, id: m.siteId, value: m.siteUrl }))}
          options={s.sites.map((b) => ({ value: b.url, label: `${b.url}${b.verified ? '' : ' (not verified)'}` }))} onPick={match} />
      )}
    </>
  );
}
