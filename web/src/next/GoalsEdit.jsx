import { useState } from 'preact/hooks';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { Loading, ErrorState } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { GoalsEditor } from '../pages/settings/Goals.jsx';

// A site's goals, on their own screen (Goals → Edit goals). They live in one place, the
// site's .sitelens.yml: a site without one starts empty, and saving makes Kauzl's own copy.
export function GoalsEdit({ site, done }) {
  const setup = useAsync(() => api.get('/products/setup'), []);
  const config = useAsync(() => api.get(`/sites/${site.id}/config`), [site.id]);
  const failed = setup.error || config.error;
  if (failed) return <ErrorState error={failed} onRetry={() => { setup.reload(); config.reload(); }} />;
  if (!setup.data || !config.data) return <Loading height={240} />;
  const product = setup.data.products.find((p) => p.siteId === site.id);
  return <FileGoalsEdit site={site} initial={config.data.config?.goals || []} file={config.data} product={product} done={done} />;
}

// The goals in the site's .sitelens.yml, as the same form. Saving rewrites just the file's
// goals: part (each goal keeps its comment). By default it goes into Kauzl's own copy of the
// file, which applies right away; a file read from GitHub can instead get a pull request.
function FileGoalsEdit({ site, initial, file, product, done }) {
  const [goals, setGoals] = useState(initial);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState(null);
  const [pr, setPr] = useState(null);
  const inRepo = file.source?.type === 'repo';
  const where = inRepo ? `${file.source.repo}/${file.source.path}` : '';
  const yamlHref = `#/account?tab=sites&edit=${encodeURIComponent(site.id)}&part=config`;

  async function save(to) {
    setSaving(to);
    setError(null);
    try {
      const out = await api.post(`/sites/${site.id}/config/goals`, { goals, to });
      if (out.saved === 'pr') setPr(out);
      else done({ saved: true });
    } catch (err) {
      setError(err);
    } finally {
      setSaving('');
    }
  }

  if (pr) {
    return (
      <section class="card card-plain stack gap-10">
        <p class="m-0"><Icon name="target" size={14} /> Opened <a href={pr.url} target="_blank" rel="noreferrer">pull request #{pr.number}</a> on {pr.repo}. The new goals count once it’s merged.</p>
        <div class="row"><button class="btn primary" type="button" onClick={done}>Back to Goals</button></div>
      </section>
    );
  }
  return (
    <form class="stack nx-goals-edit" onSubmit={(e) => { e.preventDefault(); save('kauzl'); }}>
      <p class="note m-0">
        {inRepo
          ? <>These goals come from <code>{where}</code>. Saving keeps them in Kauzl and they count right away; Kauzl uses its own copy of the file from then on. To change the repo instead, open a pull request.</>
          : 'These goals are kept in Kauzl. Saving applies them right away.'}
        {' '}<a href={yamlHref}>Edit as YAML</a>
      </p>
      <section class="card card-plain">
        <GoalsEditor goals={goals} onChange={setGoals} siteId={site.id}
          hasStore={product?.extensionIds?.length > 0 || goals.some((g) => g.source === 'installs')}
          hasRepos={product?.repos?.length > 0 || goals.some((g) => ['downloads', 'stars', 'pulls'].includes(g.source))} />
      </section>
      {error && <ErrorState error={error} />}
      <div class="row">
        <button class="btn primary" type="submit" disabled={Boolean(saving)}>{saving === 'kauzl' ? 'Saving…' : 'Save goals'}</button>
        {inRepo && <button class="btn" type="button" disabled={Boolean(saving)} onClick={() => save('repo')}>{saving === 'repo' ? 'Opening…' : 'Open pull request instead'}</button>}
        <button class="btn ghost" type="button" onClick={done}>Cancel</button>
      </div>
    </form>
  );
}
