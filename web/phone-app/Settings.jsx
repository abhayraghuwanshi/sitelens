// Settings: your apps, adding one, and everything Kauzl reads from. Each thing opens as its own page,
// with a way back. BigQuery and alerts are set up on the web.
import { useEffect, useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { Connection, Connections, There } from './Connections.jsx';
import { forget, signOut, useData } from './data.js';
import { Database, DatabaseForm, NewDatabase } from './Databases.jsx';
import { GitHub } from './GitHub.jsx';
import { Google, Websites } from './Google.jsx';
import { Glyph, ICON } from './looks.jsx';
import { Slide } from './motion.jsx';
import { AppIcon, Mark, Page, Row, Wait } from './SettingsParts.jsx';
import { belongsTo, canJoin, country, lostWith, nextOf, partsOf, stars } from './setup.js';
import { DESK, HOSTED } from './states.jsx';
import { Username, Usernames } from './Usernames.jsx';

const SETUP = '/phone/setup';
const PAUSE = 400; // typing has stopped

// `first`: the page to open on, 'add' from Home's button. `changed(key)`: numbers may be others now; the key is one that's gone.
export function Settings({ canSet, first, goals, changed }) {
  const [at, setAt] = useState(() => (first && canSet ? [{ page: 'main' }, { page: first }] : [{ page: 'main' }]));
  const setup = useData(canSet ? SETUP : '');
  const here = at.at(-1);
  const go = (page, more) => { scrollTo(0, 0); setAt([...at, { page, ...more }]); };
  const back = () => { scrollTo(0, 0); setAt(at.slice(0, -1)); };
  // This page only led to the next one: Back skips it.
  const swap = (page, more) => setAt([...at.slice(0, -1), { page, ...more }]);
  const reload = () => { forget(SETUP); setup.retry(); };
  const app = setup.data?.apps.find((a) => a.key === here.key);
  const all = { setup, go, swap, back, here, changed };
  // An app gets another key when it gets its first repo.
  const swapKey = (key) => setAt((all_) => all_.map((x) => (x.key === here.key ? { ...x, key } : x)));
  // Back to the list of connections, past the pages that led here.
  const toList = () => { changed(''); scrollTo(0, 0); setAt([{ page: 'main' }, { page: 'connections' }]); };
  // Added or connected: its own page, one step from the list.
  const done = ({ key }) => { reload(); changed(''); scrollTo(0, 0); setAt([{ page: 'main' }, { page: 'app', key, fresh: true }]); };
  const removed = (key) => { reload(); changed(key); scrollTo(0, 0); setAt([{ page: 'main' }]); };
  return (
    <main class="home settings" key={at.length + here.page}>
      {here.page === 'main' && <Main {...all} canSet={canSet} />}
      {here.page === 'add' && <Find {...all} />}
      {here.page === 'new' && <New {...all} apps={setup.data?.apps || []} done={done} />}
      {here.page === 'google' && <Google {...all} reload={reload} />}
      {here.page === 'github' && <GitHub {...all} reload={reload} swapKey={swapKey} />}
      {here.page === 'connections' && <Connections {...all} />}
      {here.page === 'connection' && <Connection {...all} />}
      {here.page === 'there' && <There {...all} />}
      {here.page === 'newdb' && <NewDatabase {...all} />}
      {here.page === 'dbform' && <DatabaseForm {...all} added={toList} />}
      {here.page === 'database' && <Database {...all} added={toList} />}
      {here.page === 'usernames' && <Usernames {...all} />}
      {here.page === 'username' && <Username {...all} />}
      {here.page === 'websites' && <Websites {...all} app={setup.data?.apps.find((a) => a.site && a.site === here.site)} done={done} />}
      {here.page === 'app' && (app ? <One {...all} app={app} goals={goals} removed={removed} /> : <Page title="" back={back}><Wait of={setup} /></Page>)}
    </main>
  );
}

function Main({ setup, go, canSet }) {
  const { data } = setup;
  const google = data?.google;
  const github = data?.github;
  return (
    <>
      <h1 class="set-h1">Settings</h1>
      <section class="sheet">
        {canSet && (
          <>
            <button type="button" class="main set-add" onClick={() => go('add')}><Glyph d={ICON.plus} size={20} width={2.2} />Add an app</button>
            <h2>Your apps</h2>
            {!data ? <Wait of={setup} /> : data.apps.length ? <ul>{data.apps.map((a) => <Row key={a.key} icon={<AppIcon app={a} />} name={a.name} sub={partsOf(a)} onClick={() => go('app', { key: a.key })} />)}</ul>
              : <p class="note">None yet. Add one by its name or its website.</p>}
            <h2>Connections</h2>
            {data && (
              <ul>
                <Row icon={<Mark name="analytics" />} name="Google Analytics" sub={google.connected ? google.email || 'Connected' : google.again ? 'Sign in again' : 'See who visits your websites'} onClick={() => go('google')} />
                <Row icon={<Mark name="github" />} name="GitHub" sub={github.connected ? github.login || 'Connected' : github.again ? 'Connect it again' : 'Your stars, releases and issues'} onClick={() => go('github')} />
                <Row icon={<span class="set-mark"><Glyph d={ICON.plus} size={20} width={2} /></span>} name="More" sub="Visits, search, hosting and databases" onClick={() => go('connections')} />
              </ul>
            )}
            <h2>You on other sites</h2>
            <ul><Row name="Your usernames" sub="X, Instagram, LinkedIn, Reddit and more" onClick={() => go('usernames')} /></ul>
          </>
        )}
        <h2>Account</h2>
        {HOSTED ? <Account /> : <p class="note">This is Kauzl on your own computer, so there’s no account to sign out of.</p>}
        <h2>Everything else</h2>
        {/* target=_blank leaves the iPhone app for the browser, which has its own sign-in. */}
        {HOSTED ? <><p class="note">BigQuery and alerts are set up on the web. You may need to sign in there once.</p><a class="wide" href="/#/account?tab=sites" target="_blank" rel="noopener">Open kauzl.com</a></>
          : <p class="note">{canSet ? 'BigQuery and alerts are set up' : 'To add an app or connect Google, open Kauzl'} {canSet ? `in ${DESK} on your computer.` : 'on your computer.'}</p>}
      </section>
    </>
  );
}

// Type a name, a link or a website; what's found shows as you type.
function Find({ setup, here, back, go: on }) {
  // Opened from an app's own page: what's found is a part of it.
  const go = (page, more) => on(page, { ...more, to: here.to });
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const id = setTimeout(() => setQ(text.trim()), PAUSE); return () => clearTimeout(id); }, [text]);
  const asks = q.length > 1 ? `/phone/find?${new URLSearchParams({ q, country: country() })}` : '';
  const found = useData(asks);
  const { google, github } = setup.data || {};
  const part = setup.data?.apps.find((a) => a.key === here.to);
  const looking = text.trim().length > 1 && (text.trim() !== q || found.waiting);
  const field = (
    <form class="set-find" role="search" onSubmit={(e) => { e.preventDefault(); setQ(text.trim()); e.currentTarget.querySelector('input').blur(); }}>
      <input type="search" enterkeyhint="search" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck={false} autofocus aria-label="App name, website or store link" placeholder="App name, website or link" value={text} onInput={(e) => setText(e.currentTarget.value)} maxLength={300} />
    </form>
  );
  return (
    <Page title={part ? `Add to ${part.name}` : 'Add an app'} back={back} top={field}>
      {asks || looking ? <Found found={found} looking={looking} q={q} go={go} /> : (
        <>
          <p class="note">Search the App Store, the Chrome Web Store and Firefox by name. For Edge, paste the link to your store page.</p>
          <h2>Have a website?</h2>
          <p class="note">Type its address above, or pick it from Google Analytics.</p>
          <ul><Row name={google?.connected ? 'Pick from Google Analytics' : 'Connect Google Analytics'} onClick={() => go('google')} /></ul>
          {!part && <><h2>Is it open source?</h2><ul><Row name={github?.connected ? 'Pick from GitHub' : 'Connect GitHub'} onClick={() => go('github')} /></ul></>}
        </>
      )}
    </Page>
  );
}

function Found({ found, looking, q, go }) {
  const { data, error } = found;
  if (error && !looking) return <><p class="note bad" role="alert">{error.message}</p>{error.status !== 400 && error.status !== 404 && <button type="button" class="wide" onClick={found.retry}>Try again</button>}</>;
  if (!data || error) return <p class="note" role="status">Searching</p>;
  const n = data.apps.length + data.repos.length + (data.site ? 1 : 0);
  const have = <small class="set-have">Added</small>;
  const plus = <Glyph d={ICON.plus} size={20} width={2} />;
  return (
    <div class={looking ? 'set-found old-found' : 'set-found'} aria-busy={looking}>
      <p class="hush" role="status">{looking ? 'Searching' : n ? `${n} found` : 'Nothing found'}</p>
      <ul>
        {data.site && <Row icon={<AppIcon app={{ name: data.site.host, icon: '' }} />} name={data.site.host} sub="Website" disabled={data.site.have} end={data.site.have ? have : plus} onClick={() => go('new', { thing: { host: data.site.host, name: data.site.host } })} />}
        {data.apps.map((a) => <Row key={a.id} icon={<AppIcon app={a} />} name={a.name} sub={a.by ? `${a.store}, ${a.by}` : a.store} disabled={a.have} end={a.have ? have : plus} onClick={() => go('new', { thing: a })} />)}
        {data.repos.map((r) => <Row key={r.name} icon={<Mark name="github" />} name={r.name.split('/')[1]} sub={['GitHub', stars(r.stars)].filter(Boolean).join(', ')} disabled={r.have} end={r.have ? have : plus} onClick={() => go('new', { thing: { repo: r.name, name: r.name.split('/')[1], about: r.about } })} />)}
      </ul>
      {!n && !looking && (data.link ? <><p class="note">Kauzl can’t see this repo yet. Connect GitHub and choose it there.</p><ul><Row icon={<Mark name="github" />} name="Open GitHub" onClick={() => go('github')} /></ul></>
        : <p class="note">Nothing called “{q}” in the stores. Try its full name, or paste the link to its store page.</p>)}
      {data.missed.length > 0 && !looking && <p class="note">{data.missed.join(' and ')} didn’t answer. You can paste the link to your store page instead.</p>}
    </div>
  );
}

// One last look before it's added: what to call it, and which of your apps it belongs to.
function New({ here: { thing, to: from }, apps, back, done }) {
  const others = canJoin(apps, thing);
  const [to, setTo] = useState(() => others.find((a) => a.key === from)?.key || belongsTo(apps, thing));
  const [name, setName] = useState(thing.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try { done(await api.post('/phone/add', { name, to, ...(thing.host ? { site: { host: thing.host, property: thing.property || '' } } : thing.repo ? { repo: thing.repo } : { app: { link: thing.link } }) })); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Page title={thing.name} icon={thing.repo ? <Mark name="github" big /> : <AppIcon app={{ ...thing, icon: thing.icon || '' }} big />} back={back}>
      <form onSubmit={save}>
        <p class="note">{thing.host ? (thing.name === thing.host ? 'Website' : thing.host) : thing.repo ? thing.about || thing.repo : thing.by ? `${thing.store}, ${thing.by}` : thing.store}</p>
        {others.length > 0 && (
          <>
            <h2>Is it part of an app you have?</h2>
            <div class="strip set-of">
              <Slide on={to} />
              {[{ key: '', name: 'No, it’s new' }, ...others].map((a) => <button type="button" key={a.key} class="site" aria-pressed={to === a.key} onClick={() => setTo(a.key)}>{a.name}</button>)}
            </div>
          </>
        )}
        {!to && <><h2 id="set-name">What do you call it?</h2><input class="set-input" type="text" aria-labelledby="set-name" autocomplete="off" value={name} onInput={(e) => setName(e.currentTarget.value)} maxLength={80} /></>}
        {error && <p class="note bad" role="alert">{error}</p>}
        <button type="submit" class="main set-save" disabled={busy || (!to && !name.trim())}>{busy ? 'Adding' : 'Add'}</button>
      </form>
    </Page>
  );
}

// One app: what it's made of, what's connected, and the few things you may change.
function One({ setup, app, here, go, back, goals, removed }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const drop = async () => {
    setBusy(true);
    setError('');
    try { await api.post('/phone/remove', { key: app.key }); removed(app.key); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Page title={app.name} icon={<AppIcon app={app} big />} back={back}>
      {here.fresh && <p class="set-done" role="status"><b>All set.</b> {nextOf(app, setup.data?.downloads)}</p>}
      {app.site && (
        <>
          <h2>Website</h2>
          <p class="note">{app.host}</p>
          <ul>
            <Row name="Google Analytics" sub={app.property ? 'Connected' : 'Not connected'} onClick={() => go('google', { site: app.site })} />
            {app.search && <li class="set-plain"><span class="grow">Google Search<small>Connected</small></span></li>}
            <Row name="Goals" sub="The results that matter to you, like sign-ups" onClick={() => goals({ id: app.site, name: app.name })} />
          </ul>
        </>
      )}
      <h2>In stores</h2>
      {app.stores.length > 0 && <ul>{app.stores.map((s) => <li key={s.id} class="set-plain"><AppIcon app={{ name: s.name, icon: s.icon }} /><span class="grow"><span class="one">{s.name}</span><small>{s.store}</small></span></li>)}</ul>}
      <ul><Row name={app.stores.length ? app.site ? 'Add another store' : 'Add another store or its website' : 'Add its store page'} onClick={() => go('add', { to: app.key })} /></ul>
      <h2>Code</h2>
      <ul><Row icon={<Mark name="github" />} name={app.repos.length ? app.repos.map((r) => r.split('/')[1]).join(', ') : 'GitHub'} sub={app.repos.length ? 'Its stars and releases' : 'Add its stars and releases'} onClick={() => go('github', { key: app.key })} /></ul>
      {error && <p class="note bad" role="alert">{error}</p>}
      {sure ? (
        <div class="set-sure" role="group" aria-label={`Remove ${app.name}`}>
          <p><b>Remove {app.name}?</b> {lostWith(app)}</p>
          <button type="button" class="wide" onClick={() => setSure(false)}>Keep it</button>
          <button type="button" class="wide bad" disabled={busy} onClick={drop}>{busy ? 'Removing' : 'Remove'}</button>
        </div>
      ) : <button type="button" class="wide bad set-drop" onClick={() => setSure(true)}>Remove from Kauzl</button>}
    </Page>
  );
}

function Account() {
  const { data, error, retry } = useData('/me');
  if (error) return <><p class="note bad">Couldn’t load your account.</p><button type="button" class="wide" onClick={retry}>Try again</button></>;
  if (!data) return <p class="note" role="status">Loading</p>;
  // Using Kauzl in this browser without an account: signing out there would delete its data.
  if (!data.email) return <><p class="note">You’re using Kauzl in this browser without an account.</p><a class="wide" href="/login">Sign in</a></>;
  return <><p class="note">Signed in as</p><p class="who">{data.email}</p><p class="note">Your last numbers are kept on this phone so the app opens with them. Signing out removes them.</p><SignOut /></>;
}

function SignOut() {
  const go = async (e) => { e.preventDefault(); const form = e.currentTarget; await signOut(); form.submit(); };
  return <form method="post" action="/logout" onSubmit={go}><button type="submit" class="wide bad">Sign out</button></form>;
}
