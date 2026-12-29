import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { ErrorState, Loading } from '../../components/ui.jsx';
import { Icon } from '../../components/icons.jsx';
import { SignInRow } from './ConnectionKit.jsx';

// Sign in to Supabase and pick a project, in place of a connection string. `list` is /api/supabase.
// `mine`: the database being edited, whose own project stays pickable.
export function SupabaseProjects({ list, picked, mine, onPick }) {
  const [error, setError] = useState(null);
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading height={80} />;
  const { orgs } = list.data;
  if (!orgs.length) return <SignInRow to="supabase" name="Supabase" title="Sign in to Supabase" sub="Choose an organization there, then pick a project here. No database password, and Kauzl can only read." />;

  const off = async (org) => {
    setError(null);
    try { await api.post('/supabase/off', { org }); list.reload(); } catch (err) { setError(err); }
  };
  const state = (p) => (p.added && p.added !== mine ? 'Already added' : p.paused ? 'Paused in Supabase' : '');
  return (
    <div class="stack">
      {orgs.map((org) => (
        <div key={org.id} class="stack gap-6" role="group" aria-label={`Projects in ${org.name}`}>
          <div class="row"><b class="small">{org.name}</b><button class="btn ghost" type="button" onClick={() => off(org.id)}>Disconnect</button></div>
          {org.error ? <p class="small text-bad m-0">{org.error}</p> : !org.projects.length ? <p class="small muted m-0">No projects in this organization.</p> : (
            <div class="provider-grid">
              {org.projects.map((p) => {
                const on = picked === p.ref;
                return (
                  <button key={p.ref} type="button" class={`provider${on ? ' on' : ''}`} aria-pressed={on} disabled={Boolean(p.added) && p.added !== mine} onClick={() => onPick(p, org)}>
                    <span class="provider-b"><b>{p.name}</b>{state(p) && <small>{state(p)}</small>}</span>
                    {on && <span class="provider-check"><Icon name="check" size={14} /></span>}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
      {error && <p class="small text-bad m-0" role="alert">{error.message}</p>}
      {list.data.available && <p class="small m-0"><a href="/auth/supabase">{orgs.some((o) => o.error) ? 'Connect Supabase again' : 'Add another organization'}</a></p>}
    </div>
  );
}
