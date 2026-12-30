// Your own databases: the ones connected, and adding one.
import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { ready } from './connections.js';
import { forget, useData } from './data.js';
import { useDraft } from './drafts.js';
import { Glyph, ICON } from './looks.jsx';
import { Fail, Field, Mark, Page, Row, Wait } from './SettingsParts.jsx';
import { SupabaseProjects } from './SupabaseProjects.jsx';

const LIST = '/phone/connections';

export function Databases({ list, go }) {
  return (
    <>
      <h2>Databases</h2>
      <ul>
        {list.databases.map((d) => <Row key={d.id} icon={<Mark name={d.platform} />} name={d.name} sub={d.name === d.kind ? 'Connected' : `${d.kind}, connected`} onClick={() => go('database', { db: d.id })} />)}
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

// `project`: picked after signing in, in place of filling in the fields. `byHand`: with the fields after all.
export function DatabaseForm({ here: { platform, project, byHand }, setup, go, back, added }) {
  const list = useData(LIST);
  const it = list.data?.platforms.find((p) => p.key === platform);
  const sites = (setup.data?.apps || []).filter((a) => a.site);
  // Going back doesn't lose what you typed; only the password isn't kept.
  const [draft, change, saved] = useDraft(`database ${platform} ${project?.ref || ''}`, { typed: {}, used: [] });
  const [secret, setSecret] = useState('');
  const { used } = draft;
  const values = { ...draft.typed, _secret: secret };
  const set = (key) => (v) => (key === '_secret' ? setSecret(v) : change((now) => ({ typed: { ...now.typed, [key]: v } })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!it) return <Page title="" back={back}><Wait of={list} what="this kind" /></Page>;
  const signIn = platform === 'supabase' && it.tap && !byHand;
  if (signIn && !project) {
    return (
      <Page title={it.name} icon={<Mark name={platform} big />} back={back}>
        <SupabaseProjects pick={(p) => go('dbform', { platform, project: p })} />
        <button type="button" class="more" onClick={() => go('dbform', { platform, byHand: true })}>Use a connection string instead</button>
      </Page>
    );
  }
  const fields = signIn ? [] : [...it.fields.map((f) => ({ key: f.key, label: f.label, hint: f.placeholder })), ...(it.secret ? [{ key: '_secret', label: it.secret.label, hint: it.secret.placeholder, secret: true }] : [])];
  const save = async (e) => {
    e.preventDefault();
    if (busy || !ready(fields, values)) return;
    setBusy(true);
    setError('');
    const { _name: name, ...typed } = draft.typed;
    const what = signIn ? { kind: 'supabase', name: name || project.name, config: project } : { name, config: typed, secret };
    try { await api.post('/phone/databases', { platform, ...what, sites: used }); forget(LIST); forget('/supabase'); saved(); added(); } catch (err) { setError(err.message.replace(/`/g, '')); setBusy(false); }
  };
  return (
    <Page title={signIn ? project.name : it.name} icon={<Mark name={platform} big />} back={back}>
      <form onSubmit={save} autocomplete="off">
        <p class="note">{signIn ? `From ${project.orgName} on Supabase` : <Said text={it.help} />}</p>
        {fields.map((f) => <Field key={f.key} f={f} value={values[f.key] || ''} set={set(f.key)} />)}
        <Field f={{ key: '_name', label: 'What do you call it?', hint: project?.name || it.name }} value={values._name || ''} set={set('_name')} />
        {sites.length > 0 && (
          <>
            <h2>Which apps use it?</h2>
            <div class="strip set-of">{sites.map((a) => <button type="button" key={a.key} class={used.includes(a.site) ? 'site set-on' : 'site'} aria-pressed={used.includes(a.site)} onClick={() => change({ used: used.includes(a.site) ? used.filter((x) => x !== a.site) : [...used, a.site] })}>{a.name}</button>)}</div>
          </>
        )}
        <Fail say={error} />
        <button type="submit" class="main set-save" disabled={busy || !ready(fields, values)}>{busy ? 'Checking' : 'Connect'}</button>
      </form>
    </Page>
  );
}

export function Database({ here: { db: id }, setup, back, added }) {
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
