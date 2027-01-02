import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, CHANGED, SecretField, SiteMatches } from './ConnectionKit.jsx';
import { useSignIns } from '../../docs/docs.jsx';

const DEFAULT_BASE = 'https://plausible.io';

// Plausible: a sign-in, or a Stats API key and, for self-hosted installs, the server URL. Each
// Kauzl site is matched to a Plausible site_id by domain; a hand-picked one wins.
export function PlausibleSettings() {
  const status = useAsync(() => api.get('/plausible/status'), []);
  const list = useAsync(() => api.get('/plausible/sites').catch(() => null), []);
  const can = useSignIns();
  const s = status.data || {};
  const signedIn = s.keySource === 'oauth';
  const connected = Boolean(s.keySource);
  const [failed, setFailed] = useState('');
  const [baseUrl, setBaseUrl] = useState(null);
  const base = baseUrl ?? s.baseUrl ?? DEFAULT_BASE;

  async function saveKey(key) {
    const r = await api.post('/plausible/settings', { key, baseUrl: base });
    status.reload();
    list.reload();
    return key
      ? `Saved${r.sites === undefined ? '' : ` · ${r.sites} site${r.sites === 1 ? '' : 's'} in Plausible`}.`
      : 'Removed the saved key.';
  }
  async function remove() {
    await api.post('/plausible/settings', { key: '', baseUrl: base });
    setBaseUrl(null);
    status.reload();
    list.reload();
    return 'Removed the saved key.';
  }
  async function disconnect() {
    setFailed('');
    try {
      await remove();
      window.dispatchEvent(new Event(CHANGED));
    } catch (err) {
      setFailed(err.message);
    }
  }
  async function match(siteId, plausibleSite) {
    await api.post('/plausible/match', { siteId, plausibleSite });
    list.reload();
  }

  const baseField = (
    <label class="field m-0">Plausible URL
      <input class="mono" placeholder={DEFAULT_BASE} value={base} onInput={(e) => setBaseUrl(e.currentTarget.value)} />
      <small>Leave as {DEFAULT_BASE}, or use your self-hosted Plausible’s address.</small>
    </label>
  );

  return (
    <>
      <Access keyed={connected && !signedIn} keySub="For your own Plausible server, or if you’d rather not sign in." error={failed || s.lastError}
        signIn={can && (can.plausible || signedIn ? {
          to: 'plausible', name: 'Plausible', on: signedIn, onDisconnect: disconnect,
          title: signedIn ? 'You’re signed in' : 'Sign in with Plausible',
          sub: signedIn ? 'Connect again to pick another team.' : 'No key to copy, on any plan. Plausible asks which team Kauzl may read.',
        } : null)}>
        <SecretField label="Plausible Stats API key" placeholder="Paste the key" source={signedIn ? '' : s.keySource || ''} envName="PLAUSIBLE_API_KEY"
          extra={baseField} onSave={saveKey} onRemove={remove} />
      </Access>

      {connected && list.data && (
        <SiteMatches service="Plausible" rows={list.data.matches.map((m) => ({ ...m, value: m.siteId }))}
          options={list.data.sites.map((x) => ({ value: x.domain, label: x.domain }))} onPick={match} />
      )}
    </>
  );
}
