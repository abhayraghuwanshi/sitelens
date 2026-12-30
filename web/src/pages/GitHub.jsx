// GitHub: every repo, or the one in ?repo=. ?site= keeps to that product's repos.
import { Repo, Repos } from '../next/RepoStory.jsx';

export function GitHub({ range, params, sync }) {
  const repo = params.get('repo');
  const site = params.get('site') || '';
  return repo ? <Repo key={repo} name={repo} range={range} site={site} sync={sync} /> : <Repos key={site} range={range} site={site} sync={sync} />;
}
