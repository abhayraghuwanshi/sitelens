import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';

// The chat at the foot of the side panel, about whatever is open in it. Claude reads the same
// numbers and answers; it's the phone app's Ask (server/claude-analyst.mjs → ask).
// `about`: what's on the screen, in a line. `ideas`: questions to start with.
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

export function Chat({ site = '', about, ideas = [] }) {
  const status = useAsync(() => api.get('/claude/status'), []);
  const [said, setSaid] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const open = useRef(true);
  const end = useRef(null);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  useEffect(() => { if (said.length) end.current?.scrollIntoView({ block: 'end' }); }, [said]);
  if (!status.data) return null;
  if (!status.data.source) return <p class="nx-ask-dock small">To ask about this, <a href="#/account?tab=integrations">add your Claude API key</a>. Each question costs a little on that key.</p>;

  const send = async (words) => {
    const q = words.trim();
    if (!q || busy) return;
    const before = said.filter((x) => x.a);
    setText('');
    setBusy(true);
    setSaid([...said, { q }]);
    let out;
    try {
      const asked = await api.post('/phone/ask', { site: site || 'all', question: q, about, said: before.map((x) => ({ q: x.q, a: x.a })) });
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
  const left = ideas.filter((q) => !said.some((x) => x.q === q));
  return (
    <>
      {said.length > 0 && (
        <div class="nx-ask-talk" role="log">
          {said.map((x, i) => <div key={i}><p class="q">{x.q}</p>{x.a ? <p class="a">{x.a}</p> : x.error ? <p class="a nx-error" role="alert">{x.error}</p> : <p class="a muted" role="status">Reading your numbers…</p>}</div>)}
          <i ref={end} />
        </div>
      )}
      <div class="nx-ask-dock">
        {!busy && left.length > 0 && <div class="nx-ask-ideas">{left.map((q) => <button key={q} type="button" class="nx-chip" onClick={() => send(q)}>{q}</button>)}</div>}
        <form class="nx-ask-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <input class="input" type="text" autocomplete="off" aria-label="Your question" placeholder="Ask about this" maxLength={500} value={text} onInput={(e) => setText(e.currentTarget.value)} />
          <button type="submit" class="btn primary" disabled={!text.trim() || busy}>Ask</button>
        </form>
      </div>
    </>
  );
}
