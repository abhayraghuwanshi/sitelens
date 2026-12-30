// The numbers anybody can see: how many people use an app or extension, its ratings, and the stars on
// GitHub. They need no sign-in, so a product has them from the day it's added. Each is a running
// total, not something that starts at zero every day.
import { addDays } from './calendar.mjs';
import { githubRepoSeries, githubStarDays, githubStatus } from './github.mjs';
import { showsOnHome } from './home-repos.mjs';

export const RUNNING = { 'store:users': ['person uses it', 'people use it'], 'store:ratings': ['rating', 'ratings'], stars: ['star', 'stars'] };
export const isRunning = (metric) => Object.hasOwn(RUNNING, metric);
const FIELD = { 'store:users': 'users', 'store:ratings': 'ratings' };

const between = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };
// Several together only where every one of them is known, or adding one would look like growth.
const together = (lists, n) => Array.from({ length: n }, (_, i) => (lists.length && lists.every((l) => l[i] !== null) ? lists.reduce((a, l) => a + l[i], 0) : null));

// A listing's number on each day: the last one the store gave, and nothing before the first.
export function listingDays({ history = [] }, field, dates) {
  const known = history.filter((p) => Number.isFinite(p[field]));
  return dates.map((d) => known.findLast((p) => p.date <= d)?.[field] ?? null);
}

// The number to follow for these listings: people using them where a store says, else ratings.
export function listingMetric(listings) {
  const has = (field) => listings.some((x) => x.history?.some((p) => p[field] > 0));
  return has('users') ? 'store:users' : has('ratings') ? 'store:ratings' : '';
}

export function createPhonePublic({ store, calendar, githubDbPath = () => null }) {
  async function listings(site) {
    const [{ extIds }, { extensions = [] }] = await Promise.all([calendar.scope(site), store.get()]);
    return extIds ? extensions.filter((x) => extIds.includes(x.id)) : extensions;
  }

  async function repos(site) {
    const path = githubDbPath();
    if (!path) return [];
    const { repos: mine } = await calendar.scope(site);
    if (mine) return mine;
    const { products = [], homeRepos } = await store.get();
    const day = new Date().toLocaleDateString('en-CA');
    const { login } = githubStatus(path);
    const shown = githubRepoSeries(path, null, { start: day, end: day, dates: [day] }).filter((r) => showsOnHome(r, homeRepos, login)).map((r) => r.name);
    return [...new Set([...products.flatMap((p) => p.repos || []), ...shown])];
  }

  const starred = async (site, dates) => {
    const names = await repos(site);
    const got = names.length ? githubStarDays(githubDbPath(), names, dates) : { repos: [], people: [] };
    return { ...got, repos: got.repos.filter((r) => r.stars > 0) };
  };

  // Which of them a view has: [{ id, name }].
  async function numbers(site) {
    const day = new Date().toLocaleDateString('en-CA');
    const [apps, stars] = await Promise.all([listings(site), starred(site, [day]).catch(() => ({ repos: [] }))]);
    const metric = listingMetric(apps);
    return [...(metric ? [{ id: metric, name: metric === 'store:users' ? 'In use' : 'Ratings' }] : []), ...(stars.repos.length ? [{ id: 'stars', name: 'Stars' }] : [])];
  }

  // The same shape as phone.daily, plus who gave the stars.
  async function daily(site, metric, from, to) {
    const dates = between(from, to);
    const answer = (values, more = {}) => ({ summary: 'latest', running: true, days: dates.map((date, i) => ({ date, v: values[i] })), errors: [], ...more });
    if (metric === 'stars') {
      const got = await starred(site, dates);
      return answer(together(got.repos.map((r) => r.days), dates.length), { people: got.people, repos: got.repos.map(({ name, stars }) => ({ name, stars })) });
    }
    const field = FIELD[metric];
    const apps = (await listings(site)).filter((x) => x.history?.some((p) => Number.isFinite(p[field])));
    return answer(together(apps.map((x) => listingDays(x, field, dates)), dates.length));
  }
  return { numbers, daily };
}
