// Which of a host's projects a site uses: Vercel projects, Netlify sites or Fly.io apps.
// A site can use several from one account, such as a website and an API.

// What a host calls its projects, as saved on a product: `many` is the list, `one` how a single pick used to be saved.
export const HOST_LINKS = {
  vercel: { many: 'projectIds', one: 'projectId' },
  netlify: { many: 'siteIds', one: 'siteId' },
  fly: { many: 'apps', one: 'app' },
};

// One ID or a list of them, as a list without blanks or repeats.
export const idList = (value) => [...new Set([value ?? []].flat().map((id) => String(id ?? '').trim()).filter(Boolean))];

// { ids, manual } for one site. A hand pick in `map` wins, and an empty one means "not on this host";
// without one, it's the first project that serves the site's address. The project that serves the
// address comes first, since that's the one to compare with the site's own numbers.
export function linksOf(site, all, map, { idOf, serves }) {
  const first = all.find((p) => serves(p));
  if (!Object.hasOwn(map, site.id)) return { ids: first ? [idOf(first)] : [], manual: false };
  const ids = idList(map[site.id]).filter((id) => all.some((p) => idOf(p) === id));
  const main = first && ids.includes(idOf(first)) ? [idOf(first)] : [];
  return { ids: [...new Set([...main, ...ids])], manual: true };
}
