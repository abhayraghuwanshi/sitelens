// Every other service Kauzl reads from: the list, one of them, and which of your websites is which there.
import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { asked, GROUPS, keyIdOf, madeSaid, ready, SERVICES, stateOf, tapped, thereAs } from './connections.js';
import { forget, useData } from './data.js';
import { Databases } from './Databases.jsx';
import { Glyph, ICON } from './looks.jsx';
import { AppIcon, Fail, Field, Mark, Page, Row, Wait } from './SettingsParts.jsx';
import { useComeBack } from './shown.js';
import { SignIn, useReturn } from './SignIn.jsx';

const LIST = '/phone/connections';

export function Connections({ go, back }) {
  const list = useData(LIST);
  const again = () => { forget(LIST); list.retry(); };
  useReturn(again);
  const by = Object.fromEntries((list.data?.services || []).map((s) => [s.key, s]));
  return (
    <Page title="More connections" back={back}>
      <p class="note">All of these are optional. Kauzl only reads from them.</p>
      {!list.data ? <Wait of={list} what="your connections" /> : (
        <>
          {GROUPS.map((group) => (
            <>
              <h2>{group}</h2>
              <ul>{Object.entries(SERVICES).filter(([key, s]) => s.group === group && by[key]).map(([key, s]) => <Row key={key} icon={<Mark name={key} />} name={by[key].name} sub={stateOf(by[key], s.about)} onClick={() => go('connection', { service: key })} />)}</ul>
            </>
          ))}
          <Databases list={list.data} go={go} />
        </>
      )}
    </Page>
  );
}

export function Connection({ here: { service }, go, back, changed }) {
  const path = `${LIST}/${service}`;
  const [now, setNow] = useState(null); // the answer to the last change
  const [looking, setLooking] = useState(false);
  const load = useData(path, { every: looking ? 3000 : 0 });
  // While it's looking for your apps, each new answer replaces the one from connecting it.
  const it = now && !(now.looking && load.data?.on) ? now : load.data;
  if (it && Boolean(it.looking) !== looking) setLooking(!looking);
  const say = SERVICES[service];
  const again = () => { forget(path); forget(LIST); setNow(null); load.retry(); };
  useReturn(again);
  useComeBack(() => setNow(null)); // changed one step in
  const learned = (data) => { forget(path); forget(LIST); setNow(data); changed(''); };
  return (
    <Page title={it?.name || ''} icon={<Mark name={service} big />} back={back}>
      {!it ? <Wait of={load} what="this connection" /> : it.on ? <On it={it} say={say} go={go} learned={learned} again={again} /> : <Off it={it} say={say} learned={learned} />}
    </Page>
  );
}

function Off({ it, say, learned }) {
  const tap = it.tap && say.signIn;
  const [byKey, setByKey] = useState(!tap);
  return (
    <>
      <p>{say.gives}</p>
      <p class="note">Kauzl only reads. It can’t change anything there.</p>
      <Fail say={it.error} />
      {tap && <SignIn to={it.key} label={say.signIn} after={say.after} />}
      {byKey ? <><h2>{tap ? 'With a key' : 'How to connect it'}</h2><Key it={it} say={say} learned={learned} /></>
        : <button type="button" class="more" onClick={() => setByKey(true)}>Use a key instead</button>}
    </>
  );
}

function Key({ it, say, learned }) {
  const { intro, steps, href, open, fields } = say.key;
  const [values, setValues] = useState(() => Object.fromEntries(fields.filter((f) => f.pick).map((f) => [f.key, f.pick[0][0]])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key, value, file) => setValues((v) => ({ ...v, [key]: value, ...(file ? { [`${key}Name`]: file, keyId: keyIdOf(file) } : {}) }));
  const save = async (e) => {
    e.preventDefault();
    if (busy || !ready(fields, values)) return;
    setBusy(true);
    setError('');
    try { learned(await api.post(`${LIST}/${it.key}`, { values })); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <form onSubmit={save} autocomplete="off">
      {intro && <p class="note">{intro}</p>}
      {steps.length > 0 && <ol class="set-steps">{steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {href && <a class="wide" href={href} target="_blank" rel="noopener">{open}</a>}
      {asked(fields, values).map((f) => <Field key={f.key} f={f} value={values[f.key] || ''} file={values[`${f.key}Name`]} set={(v, file) => set(f.key, v, file)} />)}
      <Fail say={error} />
      <button type="submit" class="main set-save" disabled={busy || !ready(fields, values)}>{busy ? 'Checking' : 'Connect'}</button>
    </form>
  );
}

function On({ it, say, go, learned, again }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const off = async () => {
    setBusy(true);
    setError('');
    try { learned(await api.post(`${LIST}/${it.key}/off`)); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <>
      <p class="set-done" role="status"><b>Connected.</b> {it.who ? `As ${it.who}.` : it.have ? 'Its numbers come in the day after.' : madeSaid(it.made)}</p>
      {it.looking && !it.apps && <p class="note" role="status">Reading your payments. This can take a minute.</p>}
      {it.error && <><Fail say={it.error} /><button type="button" class="wide" onClick={again}>Try again</button></>}
      {it.apps && <Apps it={it} say={say} go={go} />}
      {it.sites && (
        <>
          <h2>{say.there?.title || 'Your websites there'}</h2>
          {it.sites.length ? it.choices.length ? <ul>{it.sites.map((s) => <Row key={s.id} name={s.name} sub={thereAs(s, say.there?.none)} onClick={() => go('there', { service: it.key, site: s.id })} />)}</ul>
            : <p class="note">{say.none || `${it.name} has no websites for this account yet.`}</p>
            : <p class="note">{say.there ? 'Add a website to Kauzl, and its money shows beside its visits. Until then it’s on Home.' : 'Add a website to Kauzl first, and it’s matched here by its address.'}</p>}
          {it.sites.length > 0 && it.choices.length > 0 && <p class="note">{say.there?.note || 'Kauzl matched these by address. Tap one that’s wrong.'}</p>}
        </>
      )}
      {it.more?.length > 0 && (
        <>
          <h2>Not in Kauzl yet</h2>
          <ul>{it.more.map((p) => <Row key={p.id} name={p.name} sub={p.host} aria-label={`Add ${p.name}, ${p.host}`} end={<Glyph d={ICON.plus} size={20} width={2} />} onClick={() => go('new', { thing: { host: p.host, name: p.name } })} />)}</ul>
        </>
      )}
      <Fail say={error} />
      {it.fixed ? <p class="note">This key is set on the server Kauzl runs on, so it’s changed there.</p> : sure ? (
        <div class="set-sure" role="group" aria-label={`Disconnect ${it.name}`}>
          <p><b>Disconnect {it.name}?</b> Kauzl stops reading from it. You can connect it again any time.</p>
          <button type="button" class="wide" onClick={() => setSure(false)}>Keep it</button>
          <button type="button" class="wide bad" disabled={busy} onClick={off}>{busy ? 'Disconnecting' : 'Disconnect'}</button>
        </div>
      ) : <button type="button" class="wide bad set-drop" onClick={() => setSure(true)}>Disconnect</button>}
    </>
  );
}

// The apps in your account there, ready to add.
function Apps({ it, say, go }) {
  if (!it.apps.length) return it.looking ? <p class="note" role="status">Looking for your apps. This can take a minute.</p> : !it.have && <p class="note">{say.none}</p>;
  return (
    <>
      <h2>Not in Kauzl yet</h2>
      <ul>{it.apps.map((a) => <Row key={a.id} icon={<AppIcon app={a} />} name={a.name} aria-label={`Add ${a.name}`} end={<Glyph d={ICON.plus} size={20} width={2} />} onClick={() => go('new', { thing: { ...a, store: 'App Store' } })} />)}</ul>
      {it.looking && <p class="note" role="status">Looking for more</p>}
    </>
  );
}

// Which one over there is this website.
export function There({ here: { service, site }, back, changed }) {
  const path = `${LIST}/${service}`;
  const load = useData(path);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [now, setNow] = useState(null); // after a tap, where it can be several
  const many = load.data?.many;
  const { there } = SERVICES[service];
  const mine = (now || load.data)?.sites?.find((s) => s.id === site);
  const pick = async (id) => {
    if (busy) return;
    setBusy(id || 'none');
    setError('');
    try {
      const got = await api.post(`${path}/match`, many ? { site, ids: tapped(mine.ids, id) } : { site, id });
      forget(path);
      changed('');
      if (many) setNow(got); else back();
    } catch (err) { setError(err.message); }
    setBusy('');
  };
  const tick = (on) => (on ? <Glyph d={ICON.tick} size={20} width={2.2} /> : <span />);
  return (
    <Page title={mine?.name || ''} back={back}>
      {!mine ? <Wait of={load} what="your websites" /> : (
        <>
          <h2>{there?.ask || `Which one is it in ${load.data.name}?`}</h2>
          {many && load.data.choices.length > 2 && <p class="note">Pick as many as you like.</p>}
          <Fail say={error} />
          <ul>
            {load.data.choices.map((c) => <Row key={c.id} name={c.name} aria-pressed={mine.ids.includes(c.id)} disabled={Boolean(busy)} end={tick(mine.ids.includes(c.id))} onClick={() => pick(c.id)} />)}
            {!load.data.always && <Row name={there?.none || 'None of these'} aria-pressed={!mine.ids.length} disabled={Boolean(busy)} end={tick(!mine.ids.length)} onClick={() => pick('')} />}
          </ul>
        </>
      )}
    </Page>
  );
}
