// Who counts a website's visits when it has no Google Analytics: the first of Plausible, PostHog and
// Cloudflare that is connected and knows the site. calendar-store.mjs keeps what they say, like Google's.
//
// Each service answers with `matches([site])`, `days(id, from, to)` → [{ date, sessions, users, views }]
// (users null when it doesn't count people) and `by(id, dim, from, to)` → [{ date, key, value }], where
// dim is source, page, country, device or browser and value is visits. Days without visits can be left out.

const bareHost = (h) => String(h || '').trim().toLowerCase().replace(/^www\./, '');

export const VISITS_FROM = { plausible: 'Plausible', posthog: 'PostHog', cloudflare: 'Cloudflare' };

export function createVisits(services) {
  // → { key, id }, or null when nobody counts it. `last` is what it was before: a service that doesn't
  // answer right now is still the one that counts, and PostHog only names sites somebody visited this month.
  async function of(site, last = null) {
    let failed = null;
    for (const key of Object.keys(VISITS_FROM)) {
      if (!services[key]) continue;
      const { keySource, projectId } = await services[key].status();
      if (!keySource || projectId === '') continue;
      const project = projectId ? { project: projectId } : {};
      try {
        const match = (await services[key].matches([site]))[site.id];
        if (match?.siteId) return { key, id: match.siteId, ...project };
        if (key === 'posthog' && !match?.manual && last?.key === key && last.project === projectId && last.id === bareHost(site.host)) return last;
      } catch (err) {
        if (last?.key === key) return last;
        failed ||= err;
      }
    }
    if (failed) throw failed;
    return null;
  }

  return { of, days: (via, from, to) => services[via.key].days(via.id, from, to), by: (via, dim, from, to) => services[via.key].by(via.id, dim, from, to) };
}
