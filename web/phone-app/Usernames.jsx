// Who you are on other sites. Kauzl reads your public posts where a site lets it.
import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { forget, useData } from './data.js';
import { useDraft } from './drafts.js';
import { Fail, Mark, Page, Row, Wait } from './SettingsParts.jsx';

const LIST = '/phone/accounts';
const MARK = { ph: 'producthunt' };

export function Usernames({ go, back }) {
  const list = useData(LIST);
  const places = list.data?.places || [];
  const Rows = ({ of }) => <ul>{of.map((p) => <Row key={p.key} icon={<Mark name={MARK[p.key] || p.key} />} name={p.label} sub={p.error ? `${p.handle}: ${p.error}` : p.handle || 'Add your username'} onClick={() => go('username', { place: p.key })} />)}</ul>;
  return (
    <Page title="Your usernames" back={back}>
      {!list.data ? <Wait of={list} what="your usernames" /> : (
        <>
          <h2>Only the username, for now</h2>
          <p class="note">These don’t let an app read your posts from a username alone. To add a post, tap the owl on Home, choose “Add something you did” and paste its link.</p>
          <Rows of={places.filter((p) => !p.fetch)} />
          <h2>Your posts show up by themselves</h2>
          <Rows of={places.filter((p) => p.fetch)} />
        </>
      )}
    </Page>
  );
}

export function Username({ here: { place }, back }) {
  const list = useData(LIST);
  const it = list.data?.places.find((p) => p.key === place);
  const [{ text }, change, saved] = useDraft(`username ${place}`, { text: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!it) return <Page title="" back={back}><Wait of={list} what="your username" /></Page>;
  const value = text ?? it.handle;
  const save = async (handle) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await api.post(LIST, { platform: place, handle }); forget(LIST); saved(); back(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Page title={it.label} icon={<Mark name={MARK[place] || place} big />} back={back}>
      <form onSubmit={(e) => { e.preventDefault(); save(value); }}>
        <h2 id="set-handle">Your username</h2>
        <input class="set-input" type="text" aria-labelledby="set-handle" placeholder={it.hint} autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck={false} value={value} onInput={(e) => change({ text: e.currentTarget.value })} maxLength={200} />
        <p class="note">A link to your profile works too.</p>
        <Fail say={error} />
        <button type="submit" class="main set-save" disabled={busy || !value.trim() || value.trim() === it.handle}>{busy ? 'Saving' : 'Save'}</button>
        {it.handle && <button type="button" class="wide bad" disabled={busy} onClick={() => save('')}>Remove</button>}
      </form>
    </Page>
  );
}
