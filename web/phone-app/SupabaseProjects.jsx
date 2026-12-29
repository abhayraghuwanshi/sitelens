// Signing in to Supabase and picking a project, in place of a connection string.
import { useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { forget, useData } from './data.js';
import { Fail, Row, Wait } from './SettingsParts.jsx';
import { SignIn, useReturn } from './SignIn.jsx';

const LIST = '/supabase';

export function SupabaseProjects({ pick }) {
  const list = useData(LIST);
  const [error, setError] = useState('');
  const again = () => { forget(LIST); list.retry(); };
  useReturn(again);
  if (!list.data) return <Wait of={list} what="your projects" />;
  const { orgs } = list.data;
  if (!orgs.length) {
    return (
      <>
        <p class="note">Kauzl can only read. It never sees your database password.</p>
        <SignIn to="supabase" label="Sign in to Supabase" after="Choose the organization your project is in." />
      </>
    );
  }
  const off = async (org) => {
    setError('');
    try { await api.post('/supabase/off', { org }); again(); } catch (err) { setError(err.message); }
  };
  const lost = orgs.some((o) => o.error);
  return (
    <>
      {orgs.map((org) => (
        <section key={org.id} aria-label={org.name}>
          <h2>{org.name}</h2>
          {org.error ? <p class="note bad">{org.error}</p> : !org.projects.length ? <p class="note">No projects in this organization.</p>
            : <ul>{org.projects.map((p) => <Row key={p.ref} name={p.name} sub={p.added ? 'Already added' : p.paused ? 'Paused in Supabase' : ''} disabled={Boolean(p.added) || p.paused} end={(p.added || p.paused) && <span />} onClick={() => pick({ ref: p.ref, name: p.name, org: org.id, orgName: org.name })} />)}</ul>}
          <button type="button" class="more" onClick={() => off(org.id)}>Disconnect {org.name}</button>
        </section>
      ))}
      <Fail say={error} />
      <h2>{lost ? 'Connect it again' : 'In another organization?'}</h2>
      <SignIn to="supabase" label="Sign in to Supabase" after="Choose the organization your project is in." />
    </>
  );
}
