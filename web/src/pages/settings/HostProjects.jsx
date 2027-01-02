import { useState } from 'preact/hooks';
import { Section } from './ConnectionKit.jsx';

const FIRST = 12;

// A hosting account's projects: the Kauzl site each one is in, or a button to add it as one.
// `projects` is `yours` in /api/vercel/projects and /api/netlify/sites.
export function HostProjects({ title, projects, onRefresh }) {
  const [all, setAll] = useState(false);
  const shown = all ? projects : projects.slice(0, FIRST);
  return (
    <Section title={title} sub="Add one to see its visits and searches beside its deploys."
      actions={onRefresh && <button class="btn ghost" type="button" onClick={onRefresh}>Refresh</button>}>
      {!projects.length ? <p class="muted m-0">This account has none that Kauzl can see.</p> : (
        <div class="cx-list">
          {shown.map((p) => (
            <div key={p.id} class="cx-list-row">
              <span class="cx-list-name"><b>{p.name}</b><span class="small muted">{p.host || 'No website'}</span></span>
              {p.sites.length ? <span class="row gap-6 small">{p.sites.map((s) => <a key={s.id} href={`#/account?tab=sites&edit=${encodeURIComponent(s.id)}&part=hosting`}>In {s.label}</a>)}</span>
                : p.host && <a class="btn ghost" href={`#/account?${new URLSearchParams({ tab: 'sites', edit: 'new', host: p.host, name: p.name })}`} aria-label={`Add ${p.name}`}>Add</a>}
            </div>
          ))}
        </div>
      )}
      {projects.length > shown.length && <button class="btn ghost self-start" type="button" onClick={() => setAll(true)}>Show all {projects.length}</button>}
    </Section>
  );
}
