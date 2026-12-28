// Which GitHub repos Home shows as open source. Each public repo has a switch in
// Account → GitHub; until it's touched, your own public repos with a star are on.
import { ValidationError } from './store.mjs';

export function showsOnHome(repo, choices = {}, login = '') {
  if (repo.visibility !== 'public') return false; // private, or GitHub hasn't said yet
  if (typeof choices[repo.name] === 'boolean') return choices[repo.name];
  return !repo.fork && !repo.archived && repo.stars > 0 && Boolean(login) && repo.name.split('/')[0].toLowerCase() === login.toLowerCase();
}

// `known`: the names of the repos that are synced.
export async function setHomeRepo(store, { name, on }, known) {
  if (typeof on !== 'boolean') throw new ValidationError('Say whether to show this repo or not.');
  if (!known.includes(name)) throw new ValidationError('That repo isn’t synced from GitHub.');
  await store.update((s) => ({ ...s, homeRepos: { ...s.homeRepos, [name]: on } }));
  return { name, on };
}
