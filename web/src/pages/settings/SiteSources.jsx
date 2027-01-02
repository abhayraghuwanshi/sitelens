import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';

// Analytics sources beyond Google, in "Your site": each one connected once in
// Integrations, then matched to this site here. Matches are keyed by the site's
// id, so a new site's picks are saved right after the site itself (saveSourcePicks).
export const SOURCES = [
  { key: 'plausible', name: 'Plausible', what: 'Visitors, pageviews, bounce rate and goals.', list: (d) => (d.sites || []).map((x) => ({ id: x.domain, name: x.domain })), current: (m) => m.siteId, body: (v) => ({ plausibleSite: v }), ready: (i) => Boolean(i?.source) },
  { key: 'posthog', name: 'PostHog', what: 'Visitors, sessions, top pages and conversions.', list: (d) => (d.sites || []).map((x) => ({ id: x.host, name: x.host })), current: (m) => m.siteId, body: (v) => ({ posthogSite: v }), ready: (i) => Boolean(i?.source && i?.projectId) },
  { key: 'cloudflare', name: 'Cloudflare Web Analytics', what: 'Visits, top pages and referrers.', list: (d) => d.sites || [], current: (m) => m.siteId, body: (v) => ({ site: v }), ready: (i) => Boolean(i?.source) },
];

const bare = (h) => String(h || '').toLowerCase().replace(/^www\./, '');

// Each source's state for this site: connected in Integrations or not, the
// account's sites to pick from, and the value (the user's pick, else this site's
// saved match, else the account's site with this address).
export function useOtherSources(siteId, host, picks) {
  const integrations = useAsync(() => api.get('/integrations').catch(() => ({})), []);
  const lists = useAsync(async () => {
    const info = integrations.data || {};
    const out = {};
    await Promise.all(SOURCES.filter((s) => s.ready(info[s.key])).map(async (s) => {
      out[s.key] = await api.get(`/${s.key}/sites`).catch(() => null);
    }));
    return out;
  }, [integrations.data]);
  if (!integrations.data) return null;
  return SOURCES.map((s) => {
    const ready = s.ready(integrations.data[s.key]);
    const data = lists.data?.[s.key];
    const options = data ? s.list(data) : null;
    const matched = data?.matches?.find((m) => m.id === siteId);
    const guess = options?.find((o) => bare(o.name) === bare(host))?.id || '';
    const value = picks[s.key] ?? (matched ? s.current(matched) || '' : guess);
    return { ...s, ready, loading: !lists.data, options, value };
  });
}

// One source's fields: connect it first if needed, then pick this site's data.
export function OtherSourceFields({ source: s, onPick }) {
  if (!s.ready) return <p class="small muted m-0">Connect {s.name} once, then pick this site’s data here. <a href={`#/account?i=${s.key}`}>Connect {s.name}</a></p>;
  if (s.loading) return <p class="small muted m-0">Asking {s.name} for its sites…</p>;
  if (!s.options) return <p class="small muted m-0">{s.name} didn’t say which sites it has. <a href={`#/account?i=${s.key}`}>Check the connection</a></p>;
  return (
    <label class="field">Site in {s.name}
      <select value={s.value} onChange={(e) => onPick(s.key, e.currentTarget.value)}>
        <option value="">Choose a site…</option>
        {s.value && !s.options.some((o) => o.id === s.value) && <option value={s.value}>{s.value}</option>}
        {s.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
}

// After the site is saved: store each source the user picked or changed, for this site's id.
export async function saveSourcePicks(siteId, picks) {
  for (const s of SOURCES) {
    if (picks[s.key] === undefined) continue;
    await api.post(`/${s.key}/match`, { siteId, ...s.body(picks[s.key]) });
  }
}
