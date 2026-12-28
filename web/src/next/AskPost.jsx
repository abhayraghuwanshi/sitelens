import { useEffect, useRef, useState } from 'preact/hooks';
import { fromText, ideasOf, postText } from '@shared/news.js';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';

// "Ask AI" on a post in the feed: a short chat about that post, in the side panel. Claude reads the
// same numbers and answers; it's the phone app's Ask (server/claude-analyst.mjs → ask).
// The panel's key is the post's id, "2026-12-28:ship:site:abc", so a reload finds it again.
const seen = new Map();
export const remember = (item) => { seen.set(item.id, item); };
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const dayOf = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

async function find(id) {
  if (seen.has(id)) return seen.get(id);
  const of = id.split(':').slice(2).join(':');
  const { items } = await api.get(`/feed${/^(site|product):/.test(of) ? `?of=${encodeURIComponent(of)}` : ''}`);
  return items.find((x) => x.id === id) || null;
}

export function AskPost({ id }) {
  const got = useAsync(() => Promise.all([find(id), api.get('/claude/status')]), [id]);
  const [said, setSaid] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const open = useRef(true);
  const end = useRef(null);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  useEffect(() => { if (said.length) end.current?.scrollIntoView({ block: 'nearest' }); }, [said]);
  if (got.error) return <ErrorState error={got.error} onRetry={got.reload} />;
  if (!got.data) return <Loading height={160} />;
  const [item, status] = got.data;
  if (!item) return <p class="muted">That post isn’t in the feed any more.</p>;
  const { product, kind, entries, date } = item;
  const news = postText(kind, entries);

  const send = async (words) => {
    const q = words.trim();
    if (!q || busy) return;
    const before = said.filter((x) => x.a);
    setText('');
    setBusy(true);
    setSaid([...said, { q }]);
    let out;
    try {
      const asked = await api.post('/phone/ask', { site: product.site || 'all', question: q, about: `${product.label}, ${date}, from ${fromText(entries) || 'Kauzl'}: ${news}`, said: before.map((x) => ({ q: x.q, a: x.a })) });
      for (let miss = 0; ;) {
        await wait(1500);
        if (!open.current) return;
        // One lost request doesn't lose the answer.
        try { out = await api.get(`/phone/ask?id=${asked.id}`); miss = 0; } catch (err) { miss += 1; if (miss > 4) throw err; continue; }
        if (out.state !== 'working') break;
      }
    } catch (err) { out = { error: err.message || 'That didn’t work. Try again.' }; }
    if (!open.current) return;
    setSaid((list) => list.map((x, i) => (i === list.length - 1 ? { q, a: out.answer, error: out.error } : x)));
    setBusy(false);
  };
  const ideas = ideasOf(kind).filter((q) => !said.some((x) => x.q === q));
  return (
    <div class="nx-ask">
      <p class="nx-ask-post"><small>{product.label} {fromText(entries)} · {dayOf(date)}</small>{news}</p>
      {!status.source ? (
        <p class="m-0">Ask AI uses Claude to read your numbers. Add your Claude API key to turn it on. Each question then costs a little on that key. <a href="#/account?tab=integrations">Add a key</a></p>
      ) : <>
        <div class="nx-ask-talk" role="log">
          {said.map((x, i) => <div key={i}><p class="q">{x.q}</p>{x.a ? <p class="a">{x.a}</p> : x.error ? <p class="a nx-error" role="alert">{x.error}</p> : <p class="a muted" role="status">Reading your numbers…</p>}</div>)}
        </div>
        {!busy && ideas.length > 0 && <div class="nx-ask-ideas">{ideas.map((q) => <button key={q} type="button" class="nx-chip" onClick={() => send(q)}>{q}</button>)}</div>}
        <form ref={end} class="nx-ask-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <input class="input" type="text" autocomplete="off" aria-label="Your question" placeholder="Ask about this" maxLength={500} value={text} onInput={(e) => setText(e.currentTarget.value)} />
          <button type="submit" class="btn primary" disabled={!text.trim() || busy}>Ask</button>
        </form>
      </>}
    </div>
  );
}
