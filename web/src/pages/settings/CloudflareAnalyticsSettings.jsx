import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { CHANGED, Section, Gets, Facts, SecretField, SignInRow } from './ConnectionKit.jsx';

// Cloudflare Web Analytics: a sign-in, or an API token. Each Kauzl site is matched to one
// Cloudflare counts by domain; a hand-picked one wins.
export function CloudflareAnalyticsSettings() {
  const status = useAsync(() => api.get('/cloudflare/status'), []);
  const list = useAsync(() => api.get('/cloudflare/sites').catch(() => null), []);
  const connect = useAsync(() => api.get('/connect').catch(() => ({})), []);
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
      <Section title="What you get">
        <Gets items={[
          'Visits and page views for each day, in Home and Trends, for a site without Google Analytics',
          'Where people came from, the pages they landed on, and their country, device and browser',
          'Traffic alerts',
        ]} />
      </Section>

      {(connect.data?.cloudflare || signedIn) && (
        <Section title="Account">
          <SignInRow to="cloudflare" name="Cloudflare" on={signedIn} onDisconnect={disconnect}
            title={signedIn ? 'Connected to Cloudflare' : 'Sign in with Cloudflare'} sub={signedIn ? 'Connect again to pick another account.' : 'The quickest way: no token to copy. Kauzl can only read your analytics and the list of your sites.'} />
          {failed && <p class="small text-bad m-0">{failed}</p>}
        </Section>
      )}

      <Section title={signedIn ? 'Or use a token instead' : 'API token'} sub={signedIn ? '' : 'A custom token with two permissions, both Read: Account Analytics and Account Settings.'}>
        <SecretField label="Cloudflare API token" placeholder="Paste the token" source={signedIn ? '' : s.tokenSource || ''} envName="CLOUDFLARE_API_TOKEN"
          onSave={saveToken} onRemove={() => saveToken('')} />
        {s.lastError && <p class="small text-bad m-0">{s.lastError}</p>}
      </Section>

      {s.tokenSource && list.data && (
        <Section title="Your sites in Cloudflare" sub="Matched by domain, ignoring www. Pick the Cloudflare site by hand if it guessed wrong.">
          {!list.data.sites.length ? <p class="muted m-0">Cloudflare isn’t counting visits for any site yet. Open Web Analytics in Cloudflare and add yours.</p>
            : list.data.matches.length ? (
              <div class="cx-list">
                {list.data.matches.map((m) => (
                  <div key={m.id} class="cx-list-row">
                    <span class="cx-list-name">
                      <b>{m.label}</b>
                      <span class="small muted">{m.host || 'no address'}{m.manual ? ' · picked by hand' : m.siteId ? ' · matched by domain' : ''}</span>
                    </span>
                    <select value={m.siteId} aria-label={`Cloudflare site for ${m.label}`} onChange={(e) => match(m.id, e.currentTarget.value)}>
                      <option value="">Not in Cloudflare</option>
                      {list.data.sites.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            ) : <p class="muted m-0">Add a site in Settings → Sites &amp; products first.</p>}
        </Section>
      )}

      <Section title="Good to know">
        <Facts items={[
          { label: 'History', value: 'Cloudflare keeps about six months. Kauzl keeps the days it has read for longer.' },
          { label: 'Numbers', value: 'Cloudflare estimates them, so small ones come in tens. It counts visits, not people.' },
        ]} />
      </Section>
    </>
  );
}
