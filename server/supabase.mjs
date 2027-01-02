// Signed in to Supabase (connect.mjs): the projects to pick from in place of a connection string.
// One sign-in covers one organization, so there can be several. A picked project is a saved
// database like any other (data-sources.mjs, kind 'supabase'), read as Supabase's own read-only user.
//
//   GET  /api/supabase       { available, orgs: [{ id, name, error, projects: [{ ref, name, paused, added }] }] }
//   POST /api/supabase/off   { org }

import { EngineError } from './engines.mjs';
import { dropSupabase, supabaseAccessToken } from './connect.mjs';
import { PAUSED, supabaseRef } from './databases.mjs';

const GONE = /^(REMOVED|GOING_DOWN)$/;

export function createSupabase({ store, metrics, connect, env = process.env, fetchImpl = fetch, now = Date.now }) {
  const from = { store, env, fetchImpl, now };

  async function projectsOf(org) {
    const token = await supabaseAccessToken({ ...from, org });
    const res = await fetchImpl('https://api.supabase.com/v1/projects', { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) })
      .catch((err) => { throw new EngineError(`Couldn’t reach Supabase: ${err.message}`, { status: 502 }); });
    if (res.status === 401) throw new EngineError('Supabase needs connecting again.', { status: 409, kind: 'needs-supabase' });
    const data = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(data)) throw new EngineError(`Supabase didn’t list your projects: ${data?.message || `it returned ${res.status}`}`, { status: 502 });
    return data.filter((p) => !GONE.test(p.status));
  }

  async function list() {
    const signedIn = Object.entries((await store.get()).sources?.supabaseOAuth || {});
    const saved = (await metrics.dataSources()).filter((d) => d.platform === 'supabase');
    const added = (ref) => saved.find((d) => (d.config.ref || supabaseRef(d.secret)) === ref)?.id || '';
    return {
      available: connect.available('supabase'),
      // One that needs connecting again mustn't hide the others.
      orgs: await Promise.all(signedIn.map(async ([id, { name }]) => {
        try {
          const projects = await projectsOf(id);
          return { id, name, error: '', projects: projects.map((p) => ({ ref: p.ref || p.id, name: p.name, paused: PAUSED.test(p.status), added: added(p.ref || p.id) })) };
        } catch (err) {
          return { id, name, error: err.message, projects: [] };
        }
      })),
    };
  }

  async function off(org) {
    const id = String(org || '');
    const used = (await metrics.dataSources()).filter((d) => d.kind === 'supabase' && d.config.org === id);
    if (used.length) throw new EngineError(`${used.map((d) => `“${d.name}”`).join(', ')} ${used.length === 1 ? 'is' : 'are'} read with this sign-in. Remove ${used.length === 1 ? 'it' : 'them'} first.`, { status: 409, kind: 'validation' });
    await dropSupabase({ ...from, org: id });
    return list();
  }

  return { list, off };
}

export function supabaseRoutes({ supabase }) {
  return [
    ['GET', /^\/api\/supabase$/, async () => supabase.list()],
    ['POST', /^\/api\/supabase\/off$/, async ({ body }) => supabase.off(body?.org)],
  ];
}
