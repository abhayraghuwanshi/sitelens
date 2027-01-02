import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { useKeyboard } from './Ask.jsx';
import { forget } from './data.js';
import { useDraft } from './drafts.js';
import { Slide } from './motion.jsx';
import { postPath } from './ThingSheet.jsx';

// Add a post or a note. A link to a known site becomes a post, so its visits can be matched.
export function Add({ is, sites, site, close, done }) {
  const [draft, change, saved] = useDraft('add', { text: '', to: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const height = useKeyboard();
  const { text } = draft;
  const to = [draft.to, site].find((id) => sites.some((s) => s.id === id)) || sites[0]?.id;
  const link = text.match(/https?:\/\/\S+/)?.[0] || '';
  const save = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const d = new Date();
      const got = await api.post('/timeline', { url: link, text: text.replace(link, '').trim(), site: to, date: d.toLocaleDateString('en-CA') });
      forget(postPath(got.id)); // added again: its sheet shows what's true now
      saved();
      done(got);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label="Add something you did" style={height ? { bottom: 'auto', height: `${height}px` } : undefined}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <form class="card" onSubmit={save}>
        <h2>What did you do?</h2>
        <textarea rows="3" value={text} onInput={(e) => change({ text: e.currentTarget.value })} placeholder="Paste a link to your post, or write a note" aria-label="A link or a note" autofocus />
        {sites.length > 1 && <div class="strip"><Slide on={to} />{sites.map((s) => <button type="button" key={s.id} class="site" aria-pressed={to === s.id} onClick={() => change({ to: s.id })}>{s.name}</button>)}</div>}
        {error && <p class="note bad">{error}</p>}
        <button type="submit" class="main" disabled={!text.trim() || busy}>{busy ? 'Adding' : 'Add'}</button>
      </form>
    </div>
  );
}
