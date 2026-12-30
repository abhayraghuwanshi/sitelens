import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { useData } from './data.js';
import { useDraft } from './drafts.js';
import { Glyph, ICON } from './looks.jsx';

const IDEAS = {
  search: ['Did I move up or down on Google?', 'Which search should I work on next?', 'Which pages does Google send people to?'],
  live: ['Is this normal for this time of day?', 'What do people do after they arrive?', 'Where do most of my visitors come from?'],
  timeline: ['What worked best lately?', 'What should I post again?', 'Do visits go up when I post?'],
  other: ['Why did this change?', 'What worked best lately?', 'What should I do next?'],
};
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

export const AskButton = ({ onClick }) => <button type="button" class="ask" onClick={onClick}><Glyph d={ICON.ask} size={18} width={1.9} />Ask</button>;

// A chat about what is on screen. Claude reads the same numbers and answers.
export function Ask({ is, topic, site, name, close }) {
  // Keeps its words while it slides away.
  const [about] = useState(topic);
  // The same talk when you come back to it: one for each screen, and for each card.
  const [{ said, text, busy }, change] = useDraft(`ask ${[topic?.kind, topic?.name || name, topic?.site || site, topic?.ideas && topic.about]}`, { said: [], text: '', busy: false });
  const status = useData('/claude/status');
  const talk = useRef(null);
  useEffect(() => { if (said.length) talk.current?.scrollTo({ top: talk.current.scrollHeight, behavior: 'smooth' }); }, [said]);
  const height = useKeyboard();
  const ready = Boolean(status.data?.source);
  const send = async (words) => {
    const q = words.trim();
    if (!q || busy) return;
    const before = said.filter((x) => x.a);
    change({ text: '', busy: true, said: [...said, { q }] });
    let got;
    try {
      const { id } = await api.post('/phone/ask', { site: about?.site || site, question: q, about: about?.about || '', said: before.map((x) => ({ q: x.q, a: x.a })) });
      for (let miss = 0; ;) {
        await wait(1500);
        // One lost request, such as in a lift, doesn't lose the answer.
        try { got = await api.get(`/phone/ask?id=${id}`); miss = 0; } catch (err) { miss += 1; if (miss > 4) throw err; continue; }
        if (got.state !== 'working') break;
      }
    } catch (err) { got = { error: err.message || 'That didn’t work. Try again.' }; }
    change((now) => ({ busy: false, said: now.said.map((x, i) => (i === now.said.length - 1 ? { q, a: got.answer, error: got.error } : x)) }));
  };
  const ideas = (about?.ideas || IDEAS[about?.kind] || IDEAS.other).filter((q) => !said.some((x) => x.q === q));
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label="Ask Kauzl" style={height ? { bottom: 'auto', height: `${height}px` } : undefined}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card chat">
        <header><span><h2>Ask Kauzl</h2><small>About {about?.name || name}</small></span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        <div class="talk" ref={talk} role="log">
          {status.error && <p class="quiet">Couldn’t check if Ask is set up. <button type="button" class="more" onClick={status.retry}>Try again</button></p>}
          {status.data && !ready && (
            <>
              <p class="a">Ask uses Claude to read your numbers. To turn it on, add your Claude API key on the web. Each question then costs a little on that key.</p>
              <a class="wide" href="/#/account?tab=integrations" target="_blank" rel="noopener">Add a key on the web</a>
            </>
          )}
          {said.map((x, i) => <div key={i}><p class="q">{x.q}</p>{x.a ? <p class="a">{x.a}</p> : x.error ? <p class="a bad">{x.error}</p> : <p class="a busy" role="status">Reading your numbers</p>}</div>)}
          {ready && !busy && <div class="ideas">{ideas.map((q) => <button type="button" key={q} onClick={() => send(q)}>{q}</button>)}</div>}
        </div>
        {ready && (
          <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
            <input type="text" autocomplete="off" enterkeyhint="send" aria-label="Your question" placeholder="Ask anything about your sites" value={text} onInput={(e) => change({ text: e.currentTarget.value })} maxLength={500} />
            <button type="submit" class="send" aria-label="Send" disabled={!text.trim() || busy}><Glyph d={ICON.send} size={22} width={2} /></button>
          </form>
        )}
      </div>
    </div>
  );
}

// On an iPhone the keyboard covers fixed things: the height that is left, or 0 when it is closed.
export function useKeyboard() {
  const [height, set] = useState(0);
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return undefined;
    const size = () => set(innerHeight - v.height > 120 ? Math.round(v.height + v.offsetTop) : 0);
    v.addEventListener('resize', size);
    v.addEventListener('scroll', size);
    return () => { v.removeEventListener('resize', size); v.removeEventListener('scroll', size); };
  }, []);
  return height;
}
