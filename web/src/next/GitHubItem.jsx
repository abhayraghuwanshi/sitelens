import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Loading, ErrorState } from '../components/ui.jsx';
import { ideasOf } from '@shared/news.js';
import { Chat } from './Chat.jsx';
import { Markdown } from '../components/Markdown.jsx';

// One GitHub issue or pull request in the side panel: what was asked, and what people said.
// Its key is "owner/repo#12".
export const ghKey = (repo, number) => `${repo}#${number}`;
export function ghOf(key) {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(key);
  return m ? { repo: m[1], number: Number(m[2]), name: `${m[1].split('/')[1]} #${m[2]}`, url: `https://github.com/${m[1]}/issues/${m[2]}` } : null;
}

export function stateName({ state, reason }) {
  if (state === 'closed' && reason === 'not_planned') return 'Not planned';
  if (state === 'closed' && reason === 'duplicate') return 'Duplicate';
  return { open: 'Open', merged: 'Merged', closed: 'Closed' }[state] || state;
}
export const GitHubState = ({ item }) => <i class={`nx-fe-state ${item.state}`}>{stateName(item)}</i>;

const on = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function GitHubItem({ id, site = null }) {
  const at = ghOf(id);
  const d = useAsync(() => (at ? api.get(`/github/item${qs({ repo: at.repo, number: at.number })}`) : Promise.resolve(null)), [id]);
  if (!at) return <p class="muted">That isn’t a GitHub issue or pull request.</p>;
  if (d.error) return <ErrorState error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Loading height={200} />;
  const x = d.data;
  return (
    <div class="gi">
      <header class="gi-head">
        <h3>{x.title}</h3>
        <p><GitHubState item={x} /> <span>{x.type === 'pull' ? 'Pull request' : 'Issue'}{x.by && ` by ${x.by}`}, {on(x.created)}{x.closed && `. ${stateName(x)} ${on(x.closed)}`}</span></p>
        {x.labels.length > 0 && <p class="gi-labels">{x.labels.map((l) => <span key={l} class="chip">{l}</span>)}</p>}
        {x.files > 0 && <p class="muted small m-0">{x.files} {x.files === 1 ? 'file' : 'files'} changed, {x.added.toLocaleString()} lines added, {x.removed.toLocaleString()} removed</p>}
      </header>
      {x.text ? <Markdown text={x.text} base={`https://github.com/${x.repo}/`} /> : <p class="muted m-0">No description.</p>}
      <section class="gi-said" aria-label="Comments">
        <h3 class="nx-label-sm">{x.comments.length ? `Comments ${x.comments.length + x.moreComments}` : 'No comments yet'}</h3>
        {x.comments.map((c) => (
          <article key={c.id}>
            <p class="gi-by"><b>{c.by || 'Someone'}</b> <span>{on(c.at)}</span></p>
            <Markdown text={c.text} base={`https://github.com/${x.repo}/`} />
          </article>
        ))}
        {x.moreComments > 0 && <p class="muted small m-0">{x.moreComments} more on GitHub.</p>}
      </section>
      <a class="btn gi-go" href={x.url} target="_blank" rel="noreferrer">{x.type === 'pull' ? 'Review on GitHub ↗' : 'Reply on GitHub ↗'}</a>
      <Chat site={site?.id} ideas={ideasOf(x.type === 'pull' ? 'pull' : 'issue')} about={`GitHub ${x.type === 'pull' ? 'pull request' : 'issue'} ${at.repo}#${at.number}, ${stateName(x).toLowerCase()}: ${x.title}`} />
    </div>
  );
}
