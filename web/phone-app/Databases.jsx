// Your own databases: the ones connected, and adding one.
import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { ready } from './connections.js';
import { forget, useData } from './data.js';
import { Glyph, ICON } from './looks.jsx';
import { Fail, Field, Mark, Page, Row, Wait } from './SettingsParts.jsx';
import { SupabaseProjects } from './SupabaseProjects.jsx';

const LIST = '/phone/connections';

export function Databases({ list, go }) {
  return (
    <>
      <h2>Databases</h2>
      <ul>
        {list.databases.map((d) => <Row key={d.id} icon={<Mark name={d.platform} />} name={d.name} sub={d.name === d.kind ? 'Connected' : `${d.kind}, connected`} onClick={() => go('database', { id: d.id })} />)}
        <Row icon={<span class="set-mark"><Glyph d={ICON.plus} size={20} width={2} /></span>} name="Add a database" sub="Its size and limits, watched for you" onClick={() => go('newdb')} />
      </ul>
    </>
  );
}

// Help that has a command in it, `like this`.
const Said = ({ text }) => text.split('`').map((t, i) => (i % 2 ? <code key={i}>{t}</code> : t));

export function NewDatabase({ go, back }) {
  const list = useData(LIST);
  return (
    <Page title="Add a database" back={back}>
      <p class="note">Kauzl only reads. A user or key that can only read is best.</p>
      {!list.data ? <Wait of={list} what="the kinds" /> : <ul>{list.data.platforms.map((p) => <Row key={p.key} icon={<Mark name={p.key} />} name={p.name} sub={p.note} onClick={() => go('dbform', { platform: p.key })} />)}</ul>}
    </Page>
  );
}

export function DatabaseForm({ here: { platform }, setup, back, added }) {
  const list = useData(LIST);
  const it = list.data?.platforms.find((p) => p.key === platform);
  const sites = (setup.data?.apps || []).filter((a) => a.site);
  const [values, setValues] = useState({});
  const [used, setUsed] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [project, setProject] = useState(null); // picked after signing in, in place of filling in the fields
  const [byHand, setByHand] = useState(false);
  if (!it) return <Page title="" back={back}><Wait of={list} what="this kind" /></Page>;
  const signIn = platform === 'supabase' && it.tap && !byHand;
  if (signIn && !project) {
    return (
      <Page title={it.name} icon={<Mark name={platform} big />} back={back}>
        <SupabaseProjects pick={(p) => { scrollTo(0, 0); setProject(p); }} />
        <button type="button" class="more" onClick={() => { scrollTo(0, 0); setByHand(true); }}>Use a connection string instead</button>
      </Page>
    );
  }
  const fields = signIn ? [] : [...it.fields.map((f) => ({ key: f.key, label: f.label, hint: f.placeholder })), ...(it.secret ? [{ key: '_secret', label: it.secret.label, hint: it.secret.placeholder, secret: true }] : [])];
  const save = async (e) => {
    e.preventDefault();
    if (busy || !ready(fields, values)) return;
    setBusy(true);
    setError('');
    const { _secret: secret, _name: name, ...typed } = values;
    const what = signIn ? { kind: 'supabase', name: name || project.name, config: project } : { name, config: typed, secret };
    try { await api.post('/phone/databases', { platform, ...what, sites: used }); forget(LIST); forget('/supabase'); added(); } catch (err) { setError(err.message.replace(/`/g, '')); setBusy(false); }
  };
  return (
    <Page title={signIn ? project.name : it.name} icon={<Mark name={platform} big />} back={signIn ? () => setProject(null) : byHand ? () => setByHand(false) : back}>
      <form onSubmit={save} autocomplete="off">
        <p class="note">{signIn ? `From ${project.orgName} on Supabase` : <Said text={it.help} />}</p>
        {fields.map((f) => <Field key={f.key} f={f} value={values[f.key] || ''} set={(v) => setValues((o) => ({ ...o, [f.key]: v }))} />)}
        <Field f={{ key: '_name', label: 'What do you call it?', hint: project?.name || it.name }} value={values._name || ''} set={(v) => setValues((o) => ({ ...o, _name: v }))} />
        {sites.length > 0 && (
          <>
            <h2>Which apps use it?</h2>
            <div class="strip set-of">{sites.map((a) => <button type="button" key={a.key} class={used.includes(a.site) ? 'site set-on' : 'site'} aria-pressed={used.includes(a.site)} onClick={() => setUsed(used.includes(a.site) ? used.filter((x) => x !== a.site) : [...used, a.site])}>{a.name}</button>)}</div>
          </>
        )}
        <Fail say={error} />
        <button type="submit" class="main set-save" disabled={busy || !ready(fields, values)}>{busy ? 'Checking' : 'Connect'}</button>
      </form>
    </Page>
  );
}

export function Database({ here: { id }, setup, back, added }) {
  const list = useData(LIST);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const it = list.data?.databases.find((d) => d.id === id);
  if (!it) return <Page title="" back={back}><Wait of={list} what="this database" /></Page>;
  const names = (setup.data?.apps || []).filter((a) => it.sites.includes(a.site)).map((a) => a.name);
  const drop = async () => {
    setBusy(true);
    setError('');
    try { await api.post('/phone/databases/remove', { id }); forget(LIST); forget('/supabase'); added(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Page title={it.name} icon={<Mark name={it.platform} big />} back={back}>
      <p class="note">{it.kind}{it.where ? `, ${it.where}` : ''}</p>
      <p class="note">{names.length ? `Used by ${names.join(', ')}` : 'Not linked to an app'}</p>
      <Fail say={error} />
      {sure ? (
        <div class="set-sure" role="group" aria-label={`Remove ${it.name}`}>
          <p><b>Remove {it.name}?</b> Kauzl stops reading it. Nothing in the database changes.</p>
          <button type="button" class="wide" onClick={() => setSure(false)}>Keep it</button>
          <button type="button" class="wide bad" disabled={busy} onClick={drop}>{busy ? 'Removing' : 'Remove'}</button>
        </div>
      ) : <button type="button" class="wide bad set-drop" onClick={() => setSure(true)}>Remove</button>}
    </Page>
  );
}
