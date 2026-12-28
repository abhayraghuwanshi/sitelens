import { useRef, useState } from 'preact/hooks';
import { api } from '../api.js';
import { Icon } from '../components/icons.jsx';

// The line above Home's feed: say what you did today and it's a note on that product's day, so
// the feed and the charts both show it. It's one line until you're in it.
// `site`: already picked, on that site's Home.
export function Composer({ sites = [], site: fixed = null, onAdded }) {
  const [text, setText] = useState('');
  const [site, setSite] = useState(fixed?.id || '');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const box = useRef(null);
  const own = sites.filter((s) => !s.demo && !s.shared);
  const shut = () => { setOpen(false); setError(''); box.current?.blur(); };
  const post = async (e) => {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const now = new Date();
      const date = new Date(now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
      await api.post('/annotations', { label: text.trim().replace(/\s+/g, ' '), date, scope: site ? `site:${site}` : '' });
      setText('');
      shut();
      await onAdded?.();
    } catch (err) { setError(err.message); }
    setBusy(false);
  };
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.isComposing) post(e);
    if (e.key === 'Escape') { setText(''); shut(); }
  };
  return (
    <form class={`nx-compose${open ? ' open' : ''}`} onSubmit={post} onFocusIn={() => setOpen(true)}
      onFocusOut={(e) => { if (!text.trim() && !e.currentTarget.contains(e.relatedTarget)) shut(); }}>
      <label class="nx-compose-line">
        <Icon name="plus" size={16} />
        <input ref={box} type="text" autocomplete="off" aria-label="What did you do today?" placeholder="What did you do today?" maxLength={140} value={text} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={onKey} />
      </label>
      {open && (
        <div class="nx-compose-row">
          {!fixed && own.length > 0 && <select class="input" aria-label="Which product" value={site} onChange={(e) => setSite(e.currentTarget.value)}>
            <option value="">All products</option>
            {own.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>}
          <small>{text.length > 100 ? `${140 - text.length} left` : 'Shows on today, here and in Trends'}</small>
          <button type="submit" class="btn primary" disabled={!text.trim() || busy}>{busy ? 'Adding…' : 'Add'}</button>
        </div>
      )}
      {error && <p class="nx-error small m-0" role="alert">{error}</p>}
    </form>
  );
}
