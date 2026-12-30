import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, SecretField, Section } from './ConnectionKit.jsx';

// Claude: answer checks with live web search, in each site's AI search view.
export function AnthropicSettings() {
  const status = useAsync(() => api.get('/ai-search/status'), []);
  const [msg, setMsg] = useState(null);
  const s = status.data || {};

  async function save(body) {
    await api.post('/ai-search/settings', body);
    status.reload();
  }

  async function weekly(on) {
    setMsg(null);
    try {
      await save({ weekly: on });
      setMsg({ ok: true, text: on ? 'Weekly checks on.' : 'Weekly checks off.' });
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    }
  }

  return (
    <>
      <Access keyed={Boolean(s.source)} keySub="You pay Anthropic for each check, from your own account.">
        <SecretField label="Anthropic API key" placeholder="sk-ant-…" source={s.source || ''} envName="ANTHROPIC_API_KEY"
          onSave={async (key) => { await save({ key }); return 'Saved.'; }}
          onRemove={async () => { await save({ key: '' }); return 'Removed the saved key.'; }} />
      </Access>

      {s.source && (
        <Section title="Checks">
          <label class="cx-toggle">
            <input type="checkbox" checked={Boolean(s.weekly)} onChange={(e) => weekly(e.currentTarget.checked)} />
            <span><b>Run weekly</b><span class="small muted">Asks every site’s saved questions once a week{s.model ? <>, with <code>{s.model}</code></> : ''}.</span></span>
          </label>
          {msg && <p class={`small m-0 ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
        </Section>
      )}
    </>
  );
}
