// GitHub in Settings: connect it, add a project from a repo, and say which repos an app is made of.
import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { reposFor } from './connections.js';
import { forget, useData } from './data.js';
import { Glyph, ICON } from './looks.jsx';
import { Fail, Mark, Page, Row, Wait } from './SettingsParts.jsx';
import { stars } from './setup.js';
import { SignIn, useReturn } from './SignIn.jsx';
import { HOSTED } from './states.jsx';

const LIST = '/phone/repos';
const MANY = 12; // more than this get a field to narrow them down

// `here.key`: ticking the repos of an app you have, else picking one to add.
export function GitHub({ setup, reload, go, back, here, swapKey }) {
  useReturn(reload);
  const github = setup.data?.github;
  const app = setup.data?.apps.find((a) => a.key === here.key);
  return (
    <Page title={app ? `${app.name} on GitHub` : 'GitHub'} icon={app ? null : <Mark name="github" big />} back={back}>
      {!github ? <Wait of={setup} what="your connection" /> : github.connected ? <Repos github={github} app={app} go={go} reload={reload} swapKey={swapKey} /> : <Connect github={github} />}
    </Page>
  );
}

function Connect({ github }) {
  return (
    <>
      <p>{github.again ? 'GitHub signed you out. Connect it again and your numbers carry on.' : 'See your stars, releases and issues, and what each release did to your numbers.'}</p>
      <p class="note">You choose which repos Kauzl can see.</p>
      {github.signIn ? <SignIn to="github" label="Continue with GitHub" after="GitHub asks which repos Kauzl may see." />
        : <p class="note">{HOSTED ? 'Connect GitHub on the web, in Connections.' : 'Open Kauzl on your computer, go to Connections, and add a GitHub token.'}</p>}
    </>
  );
}

function Repos({ github, app, go, reload, swapKey }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [reading, setReading] = useState(false);
  const list = useData(LIST, { every: reading ? 3000 : 0 });
  if (list.data && list.data.syncing !== reading) setReading(list.data.syncing);
  const all = list.data?.repos || [];
  const shown = (app ? reposFor(app, all) : all).filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()));
  const again = async () => {
    setError('');
    try { await api.post(`${LIST}/look`); forget(LIST); list.retry(); } catch (err) { setError(err.message); }
  };
  useReturn(again); // back from choosing repos on GitHub
  const turn = async (repo, on) => {
    if (busy) return;
    setBusy(repo);
    setError('');
    try { const { key } = await api.post(LIST, { key: app.key, repo, on }); forget(LIST); swapKey(key); reload(); } catch (err) { setError(err.message); }
    setBusy('');
  };
  const sub = (r) => [r.used.length ? `Used by ${r.used.join(', ')}` : r.about, r.private ? 'Private' : stars(r.stars)].filter(Boolean).join(', ');
  return (
    <>
      {!app && github.login && <><p class="note">Connected as</p><p class="who">{github.login}</p></>}
      <h2>{app ? 'Which repos is it made of?' : 'Pick one to add as a project'}</h2>
      {all.length > MANY && <input class="set-input" type="search" aria-label="Find a repo" placeholder="Find a repo" autocapitalize="off" autocorrect="off" spellcheck={false} value={q} onInput={(e) => setQ(e.currentTarget.value)} />}
      <Fail say={error || list.data?.error} />
      {!list.data ? <Wait of={list} what="your repos" /> : all.length ? (
        <ul>{shown.map((r) => {
          const on = app?.repos.includes(r.name);
          if (app) return <Row key={r.name} name={r.name.split('/')[1]} sub={sub({ ...r, used: r.used.filter((n) => n !== app.name) })} aria-pressed={on} disabled={busy === r.name} end={<Glyph d={on ? ICON.tick : ICON.plus} size={20} width={on ? 2.4 : 2} />} onClick={() => turn(r.name, !on)} />;
          return <Row key={r.name} name={r.name.split('/')[1]} sub={sub(r)} disabled={r.used.length > 0} end={r.used.length ? <small class="set-have">Added</small> : <Glyph d={ICON.plus} size={20} width={2} />} onClick={() => go('new', { thing: { repo: r.name, name: r.name.split('/')[1], about: r.about } })} />;
        })}</ul>
      ) : <p class="note" role="status">{list.data.syncing ? 'Getting your repos from GitHub' : 'Kauzl can’t see any repos yet. Choose some on GitHub.'}</p>}
      {all.length > 0 && !shown.length && <p class="note">No repo is called that.</p>}
      {list.data?.syncing && all.length > 0 && <p class="note" role="status">Looking for more</p>}
      {list.data?.choose && <a class="wide" href={list.data.choose} target="_blank" rel="noopener">Choose repos on GitHub</a>}
      {list.data && !list.data.syncing && <button type="button" class="more" onClick={again}>Look again</button>}
    </>
  );
}
