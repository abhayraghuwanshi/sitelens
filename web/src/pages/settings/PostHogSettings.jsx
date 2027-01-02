import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, SiteMatches } from './ConnectionKit.jsx';
import { useSignIns } from '../../docs/docs.jsx';

const DEFAULT_BASE = 'https://us.posthog.com';
const EU_BASE = 'https://eu.posthog.com';

// PostHog: a personal API key, the project_id and (for EU / self-hosted) the
// base URL. Each Kauzl site is matched to a PostHog site by the `$host` on
// `$pageview` events, ignoring www; a hand-picked one wins. Built with ConnectionKit.
export function PostHogSettings() {
  const status = useAsync(() => api.get('/posthog/status'), []);
  const list = useAsync(() => api.get('/posthog/sites').catch(() => null), []);
  const can = useSignIns();
  const s = status.data || {};
  const signedIn = s.keySource === 'oauth';
  const connected = Boolean(s.keySource) && Boolean(s.projectId);
  const [baseUrl, setBaseUrl] = useState(null);
  const [projectId, setProjectId] = useState(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const base = baseUrl ?? s.baseUrl ?? DEFAULT_BASE;
  const project = projectId ?? s.projectId ?? '';

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.post('/posthog/settings', { ...(key.trim() ? { key } : {}), projectId: project, baseUrl: base });
      setKey('');
      setMsg({ ok: true, text: 'Saved.' });
      status.reload();
      list.reload();
    } catch (err) {
      setMsg({ ok: false, text: `${err.message}${err.hint ? ` ${err.hint}` : ''}` });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setMsg(null);
    try {
      await api.post('/posthog/settings', { key: '', projectId: project, baseUrl: base });
      setKey('');
      setMsg({ ok: true, text: 'Disconnected.' });
      status.reload();
      list.reload();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function match(siteId, posthogSite) {
    await api.post('/posthog/match', { siteId, posthogSite });
    list.reload();
  }

  return (
    <>
      <Access keyed={Boolean(s.keySource) && !signedIn} keySub="For your own PostHog server, or if you’d rather not sign in." error={s.lastError}
        signIn={can && (can.posthog || signedIn ? {
          to: 'posthog', name: 'PostHog', on: signedIn, onDisconnect: remove,
          title: signedIn ? 'You’re signed in' : 'Sign in with PostHog',
          sub: signedIn ? `Reading project ${s.projectId}. Connect again to pick another one.` : 'No key to copy. PostHog asks which project Kauzl may read.',
        } : null)}>
        <form class="cx-key-form" onSubmit={save}>
          <label class="field m-0">PostHog base URL
            <input class="mono" placeholder={DEFAULT_BASE} value={base} onInput={(e) => setBaseUrl(e.currentTarget.value)} />
            <small>{DEFAULT_BASE} (US), {EU_BASE} (EU), or your self-hosted PostHog address.</small>
          </label>
          <label class="field m-0">Personal API Key
            <input type="password" class="mono" autocomplete="off" spellcheck={false} placeholder={s.keySource && !signedIn ? '•••••••••••• (saved)' : 'phx_…'} value={key} onInput={(e) => setKey(e.currentTarget.value)} />
            <small>{s.keySource === 'env' ? <>From <code>POSTHOG_API_KEY</code> in .env</> : s.keySource ? 'A key is saved. Leave blank to keep it.' : <>Or set <code>POSTHOG_API_KEY</code> in <code>.env</code>.</>}</small>
          </label>
          <label class="field m-0">Project ID
            <input class="mono" inputmode="numeric" placeholder="12345" value={project} onInput={(e) => setProjectId(e.currentTarget.value)} />
            <small>{s.projectSource === 'env' ? <>From <code>POSTHOG_PROJECT_ID</code> in .env</> : <>Or set <code>POSTHOG_PROJECT_ID</code> in <code>.env</code>.</>}</small>
          </label>
          <div class="row gap-6">
            <button class="btn primary" type="submit" disabled={busy || !project.trim() || (!key.trim() && (!s.keySource || signedIn))}>{busy ? 'Checking…' : 'Save'}</button>
            {s.keySource === 'settings' && <button class="btn ghost danger" type="button" disabled={busy} onClick={remove}>Remove</button>}
          </div>
        </form>
        {msg && <p class={`small m-0 ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
      </Access>

      {connected && list.data && (
        <SiteMatches service="PostHog" sub="Matched by the address in your page views. Pick one by hand if it guessed wrong."
          rows={list.data.matches.map((m) => ({ ...m, value: m.siteId }))} options={list.data.sites.map((x) => ({ value: x.host, label: x.host }))} onPick={match} />
      )}
    </>
  );
}
