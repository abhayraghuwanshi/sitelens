// Google Analytics in Settings: connect it, then pick the website to add. Kauzl only reads.
import { useEffect, useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { forget, useData } from './data.js';
import { Glyph, ICON } from './looks.jsx';
import { Page, Row, Wait } from './SettingsParts.jsx';
import { visits } from './setup.js';
import { HOSTED } from './states.jsx';

const LIST = '/phone/analytics';
const bare = (host) => host.replace(/^www\./, '');

// `here.site`: connecting a site that's already here, else picking one to add.
export function Google({ setup, reload, go, back, here }) {
  // Google's sign-in is in the browser: what it changed shows when you come back.
  useEffect(() => {
    const seen = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  const google = setup.data?.google;
  return (
    <Page title="Google Analytics" back={back}>
      {!google ? <Wait of={setup} what="your connection" /> : google.connected ? <Properties google={google} go={go} site={here.site} to={here.to} /> : <Connect google={google} reload={reload} />}
    </Page>
  );
}

function Connect({ google, reload }) {
  const me = useData(HOSTED ? '/me' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const useKey = async (e) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try { await api.post('/auth/service-account', { key: await file.text() }); reload(); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  if (HOSTED && !me.data) return <Wait of={me} what="your connection" />;
  const signIn = google.signIn && (HOSTED ? me.data.email && '/login/google?connect=1' : '/auth/google');
  return (
    <>
      <p>{google.again ? 'Google signed you out. Connect it again and your numbers carry on.' : 'See who visits your websites, where they come from and what they read.'}</p>
      <p class="note">Kauzl can only read your numbers. It can’t change anything in Google.</p>
      {signIn && <a class="main set-save" href={signIn} target="_blank" rel="noopener">Continue with Google</a>}
      {signIn && HOSTED && <p class="note">This opens your browser. Choose {me.data.email}, then come back here.</p>}
      <h2>{signIn ? 'Google won’t let you in?' : 'Connect with a key file'}</h2>
      <p class="note">{signIn ? 'Google still limits who can sign in this way. A key file works for everyone.' : 'A key file lets Kauzl read your numbers without your password.'} You make one in Google Cloud. <a href="/#/docs?d=google" target="_blank" rel="noopener">See how, step by step</a></p>
      <label class={busy ? 'wide set-file busy' : 'wide set-file'}>{busy ? 'Checking' : 'Choose key file'}<input type="file" accept="application/json,.json" onChange={useKey} disabled={busy} /></label>
      {error && <p class="note bad" role="alert">{error}</p>}
    </>
  );
}

function Properties({ google, go, site, to }) {
  const list = useData(LIST);
  const [copied, setCopied] = useState(false);
  const key = google.mode === 'service';
  const again = async () => { forget(LIST); await api.get(`${LIST}?fresh=1`).catch(() => {}); list.retry(); };
  const copy = () => navigator.clipboard?.writeText(google.email).then(() => setCopied(true), () => {});
  const all = list.data?.properties || [];
  return (
    <>
      {google.email && <><p class="note">{key ? 'Reads what you share with' : 'Connected as'}</p><p class="who">{google.email}</p></>}
      {key && <><p class="note">In Google Analytics, open Admin, then Property access management, and add this address as a Viewer.</p><button type="button" class="wide" onClick={copy}>{copied ? 'Copied' : 'Copy address'}</button></>}
      <h2>{site ? 'Which one counts this website?' : 'Pick one to add'}</h2>
      {!list.data ? <Wait of={list} what="your websites" /> : all.length ? <ul>{all.map((p) => <Row key={p.id} name={p.name} sub={p.used.length ? `Used by ${p.used.join(', ')}` : p.account} onClick={() => go('websites', { property: p, site, to })} />)}</ul>
        : <p class="note">{key ? 'Nothing is shared with this address yet.' : 'This Google account has no Google Analytics websites.'}</p>}
      {list.data && <button type="button" class="more" onClick={again}>Look again</button>}
    </>
  );
}

// The websites one property counts. Usually there is one.
export function Websites({ here: { property, to }, app, go, swap, back, done, setup }) {
  const list = useData(`${LIST}?${new URLSearchParams({ property: property.id })}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = list.data?.websites || [];
  const mine = app && all.find((w) => bare(w.host) === bare(app.host));
  const have = new Set((setup.data?.apps || []).map((a) => bare(a.host)));
  const thing = (w) => ({ to, thing: { host: w.host, name: bare(w.host), property: property.id } });
  // Only one, as usual: straight on to adding it.
  const only = !app && setup.data && all.length === 1 && !have.has(bare(all[0].host)) ? all[0] : null;
  useEffect(() => { if (only) swap('new', thing(only)); }, [only?.host]);
  const connect = async () => {
    setBusy(true);
    setError('');
    try { done(await api.post(LIST, { site: app.site, property: property.id, host: mine?.host || '' })); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Page title={property.name} back={back}>
      {!list.data || only ? <Wait of={list} what="its websites" /> : app ? (
        <>
          {mine ? <p>It counts {app.host}. {visits(mine.visits)}.</p>
            : <><p>It has no visits to {app.host}.</p>{all.length > 0 && <p class="note">It counts {all.slice(0, 3).map((w) => w.host).join(', ')}. Another one may be the right one.</p>}</>}
          {error && <p class="note bad" role="alert">{error}</p>}
          <button type="button" class={mine ? 'main set-save' : 'wide'} disabled={busy} onClick={connect}>{busy ? 'Connecting' : mine ? 'Connect' : 'Connect it anyway'}</button>
        </>
      ) : all.length ? (
        <>
          <h2>Websites it counts</h2>
          <ul>{all.map((w) => { const in_ = have.has(bare(w.host)); return <Row key={w.host} name={w.host} sub={visits(w.visits)} disabled={in_} end={in_ ? <small class="set-have">Added</small> : <Glyph d={ICON.plus} size={20} width={2} />} onClick={() => go('new', thing(w))} />; })}</ul>
        </>
      ) : <p>There’s no website in this one. It may count an app instead.</p>}
    </Page>
  );
}
