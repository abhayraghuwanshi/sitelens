// The apps in your App Store Connect account, found in Apple's own reports (app-store.mjs reads
// them), so nobody has to look up a store link. An app is there once somebody has downloaded it.
//
// Saved as `appStore.found`: { <app id>: { name, country, icon, off } }. The country is where most
// of its downloads came from, so its listing is sure to be there. `off`: not on sale any more.

const APPS = new Set(['downloads', 'again', 'updates']); // purchases are named after what was bought

export const LOOK_DAYS = 60; // the first look back; after that only the newest days
export const NEW_DAYS = 4;

// Rows → { <app id>: { name, units: { us: 3 } } }, added to what earlier days had.
export function noteApps(rows, seen = {}) {
  for (const r of rows) {
    if (!APPS.has(r.kind) || !/^\d{5,12}$/.test(r.app)) continue;
    const it = (seen[r.app] ||= { name: '', units: {} });
    if (r.title) it.name = r.title;
    const country = r.country.toLowerCase();
    if (/^[a-z]{2}$/.test(country)) it.units[country] = (it.units[country] || 0) + Math.max(0, r.units);
  }
  return seen;
}

// Once the store has named an app, that name stays.
export function mergeFound(old = {}, seen = {}) {
  const out = { ...old };
  for (const [id, { name, units }] of Object.entries(seen)) {
    const top = Object.entries(units).sort((a, b) => b[1] - a[1])[0]?.[0];
    out[id] = { ...old[id], name: (old[id]?.off === false && old[id].name) || name || old[id]?.name || '', country: old[id]?.country || top || 'us' };
  }
  return out;
}

// Each app's name and icon as its store page has them. One country is one question. An app whose
// country didn't answer is left as it was, and asked about next time.
export async function withListings(found, ids, fetchImpl) {
  const out = { ...found };
  const by = {};
  for (const id of ids) (by[found[id].country] ||= []).push(id);
  await Promise.all(Object.entries(by).map(async ([country, list]) => {
    try {
      const res = await fetchImpl(new URL(`https://itunes.apple.com/lookup?${new URLSearchParams({ id: list.join(','), country })}`), { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return;
      const { results } = await res.json();
      if (!Array.isArray(results)) return;
      for (const id of list) {
        const it = results.find((r) => String(r.trackId) === id);
        out[id] = it ? { ...found[id], name: String(it.trackName || found[id].name), icon: String(it.artworkUrl100 || ''), off: false } : { ...found[id], icon: '', off: true };
      }
    } catch { /* the store didn't answer: the names from the report do for now */ }
  }));
  return out;
}

// What can still be added, with the link that adds it.
export const notAdded = (found, have) => Object.entries(found || {}).filter(([id, a]) => !have.has(id) && !a.off)
  .map(([id, a]) => ({ id: `ios-${id}`, name: a.name || `App ${id}`, icon: a.icon || '', link: `https://apps.apple.com/${a.country}/app/id${id}` }))
  .sort((a, b) => a.name.localeCompare(b.name));
