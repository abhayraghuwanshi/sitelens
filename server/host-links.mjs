// Which of a host's projects a site uses: Vercel projects, Netlify sites, Cloudflare Pages projects or Fly.io apps.
// A site can use several from one account, such as a website and an API.

// What a host calls its projects, as saved on a product: `many` is the list, `one` how a single pick used to be saved.
export const HOST_LINKS = {
  vercel: { many: 'projectIds', one: 'projectId' },
  netlify: { many: 'siteIds', one: 'siteId' },
  fly: { many: 'apps', one: 'app' },
  'cloudflare-pages': { many: 'projects', one: 'project' },
};

// A Cloudflare Pages project has no id of its own to ask with: "account/name".
export const PAGES_PROJECT = /^[a-f0-9]{32}\/[a-z0-9][a-z0-9-]{0,62}$/;

const bareHost = (h) => String(h || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '').replace(/^www\./, '');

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

// The account's projects, each with the address people visit and the Kauzl sites it's in: the ones that
// use it, and any with one of its addresses. A project in none, with an address, can be added.
// `usedBy` is site id → the project ids it uses; `hostsOf` gives a project's addresses, its own domain first.
export function placed(projects, sites, usedBy, hostsOf) {
  return projects.map((p) => {
    const hosts = hostsOf(p);
    return {
      id: p.id, name: p.name, host: hosts[0] || '',
      sites: sites.filter((s) => usedBy[s.id]?.includes(p.id) || hosts.some((h) => bareHost(h) === bareHost(s.host))).map((s) => ({ id: s.id, label: s.label || s.host })),
    };
  }).sort((a, b) => Boolean(b.host) - Boolean(a.host));
}
