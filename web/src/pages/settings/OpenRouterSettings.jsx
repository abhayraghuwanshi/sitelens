import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, CHANGED, SecretField, Section } from './ConnectionKit.jsx';

// OpenRouter: one sign-in, or a key, for the answer checks in ChatGPT, Gemini, Perplexity and
// Grok, each with its provider's own web search. Claude keeps its own page.
export function OpenRouterSettings() {
  const status = useAsync(() => api.get('/ai-search/status'), []);
  const [models, setModels] = useState({});
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const s = status.data || {};
  const signedIn = s.openrouter === 'oauth';
  const engines = (s.engines || []).filter((e) => e.via === 'openrouter');

  async function save(body, done) {
    setBusy(true);
    setMsg(null);
    try {
      await api.post('/ai-search/settings', body);
      if (done) setMsg({ ok: true, text: done });
      status.reload();
    } catch (err) {
      setMsg({ ok: false, text: err.message });
      throw err;
    } finally {
      setBusy(false);
    }
  }

  const disconnect = () => save({ openrouterKey: '' }).then(() => window.dispatchEvent(new Event(CHANGED)), () => {});

  return (
    <>
      <Access keyed={Boolean(s.openrouter) && !signedIn}
        signIn={{
          to: 'openrouter', name: 'OpenRouter', on: signedIn, onDisconnect: disconnect,
          title: signedIn ? 'You’re signed in' : 'Sign in with OpenRouter',
          sub: signedIn ? 'Questions are paid from your OpenRouter credits.' : 'No key to copy, and you can set a spending limit there. Questions are paid from your credits.',
        }}>
        <SecretField label="OpenRouter API key" placeholder="sk-or-…" source={signedIn ? '' : s.openrouter || ''} envName="OPENROUTER_API_KEY"
          onSave={async (openrouterKey) => { await save({ openrouterKey }); return 'Saved.'; }}
          onRemove={async () => { await save({ openrouterKey: '' }); return 'Removed the saved key.'; }} />
      </Access>

      {engines.length > 0 && (
        <Section title="Assistants" sub="Each uses the newest model OpenRouter lists for it, unless you pin one.">
          <div class="cx-list">
            {engines.map((e) => (
              <div key={e.key} class="cx-list-row">
                <label class="cx-toggle m-0">
                  <input type="checkbox" checked={e.on} disabled={busy} onChange={(ev) => save({ engines: { [e.key]: ev.currentTarget.checked } }, `${e.label} ${ev.currentTarget.checked ? 'on' : 'off'}.`).catch(() => {})} />
                  <span><b>{e.label}</b><span class="small muted">{e.custom ? 'Pinned model' : e.model ? 'Newest model' : 'Connect OpenRouter to see its model'}</span></span>
                </label>
                <form class="row gap-6" onSubmit={(ev) => { ev.preventDefault(); save({ models: { [e.key]: models[e.key] ?? '' } }, models[e.key] ? `${e.label} uses ${models[e.key]}.` : `${e.label} uses the newest model.`).catch(() => {}); }}>
                  <input type="text" class="mono" style={{ width: '260px' }} placeholder={e.model || 'model id'} value={models[e.key] ?? (e.custom ? e.model : '')}
                    onInput={(ev) => setModels({ ...models, [e.key]: ev.currentTarget.value })} aria-label={`${e.label} model`} />
                  <button class="btn ghost" type="submit" disabled={busy}>Pin</button>
                </form>
              </div>
            ))}
          </div>
          {msg && <p class={`small m-0 ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
        </Section>
      )}
    </>
  );
}
