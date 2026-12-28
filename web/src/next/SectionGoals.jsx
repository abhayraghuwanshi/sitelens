import { useState } from 'preact/hooks';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Icon } from '../components/icons.jsx';
import { installsLabel, isApp } from '../../../shared/stores.js';

// What each section of a site can be measured by.
const CAN = {
  github: { needs: 'repos', list: [['stars', 'New stars', 'GitHub stars'], ['downloads', 'Downloads', 'App downloads'], ['pulls', 'Pull requests', 'Pull requests raised']] },
  extensions: { needs: 'store', list: [['installs', 'Installs']] },
  hosting: { needs: 'hosted', list: [['deploys', 'Deploys', 'Deploys']] },
};
const MOST = 12; // a site's file holds this many

// On GitHub, Stores and Hosting: pick which of its numbers are goals, right there.
export function SectionGoals({ site, view }) {
  const can = CAN[view];
  const products = useAsync(() => (can ? api.get('/products') : null), [view]);
  const product = products.data?.products.find((p) => p.siteId === site.id);
  const store = Boolean(product?.extensionIds?.length);
  const repos = Boolean(product?.repos?.length);
  const config = useAsync(() => (can ? api.get(`/sites/${site.id}/config`) : null), [site.id, view]);
  const info = useAsync(() => (can && products.data ? api.get(`/outcomes/goals${qs({ site: site.id, store: store ? '1' : '', repos: repos ? '1' : '' })}`) : null), [site.id, view, Boolean(products.data), store, repos]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  if (!can || !products.data || !config.data || (!info.data && !info.error)) return null;

  const ready = { store, repos, hosted: info.data ? info.data.hosted : site.sections?.hosting }[can.needs];
  if (!ready) {
    return can.needs === 'repos'
      ? <p class="note sg"><a href={`#/account?tab=sites&edit=${encodeURIComponent(site.id)}&part=code`}>Link these repos to the site</a> to use their numbers as goals.</p>
      : null;
  }
  // With no goals of its own the site is measured by the ones Kauzl found; keep those when the first is added.
  const own = config.data.config?.goals || [];
  const goals = own.length ? own : info.data?.suggested || [];
  const isGoal = (source) => goals.some((g) => g.source === source && g.role !== 'step');
  // A file in the repo is changed on the goals screen, which asks where to save.
  // So is the first goal when Google can't be read: there's no telling which ones Kauzl found.
  const onScreen = config.data.source?.type === 'repo' || (!own.length && Boolean(info.error));
  const edit = `#/site/${site.id}/goals?edit=1`;

  async function toggle(source, label) {
    setBusy(source);
    setError('');
    const rest = goals.filter((g) => g.source !== source);
    try {
      await api.post(`/sites/${site.id}/config/goals`, { goals: isGoal(source) ? rest : [...rest, { source, label, role: 'outcome' }], to: 'kauzl' });
      await config.reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <div class="sg" role="group" aria-label="Goals">
      <span class="sg-head"><Icon name="target" size={14} /> Goals</span>
      {can.list.map(([source, name, label]) => {
        const on = isGoal(source);
        if (source === 'installs' && product.extensionIds.every(isApp)) name = 'Downloads';
        if (onScreen) return <a key={source} class={`chip${on ? ' accent' : ''}`} href={edit}>{on ? <Icon name="check" size={12} /> : '+'} {name}</a>;
        // Taking away the last one would bring Kauzl's own guesses back, so that's done where you can see them all.
        const last = on && goals.length === 1;
        return last ? <a key={source} class="chip accent" href={edit}><Icon name="check" size={12} /> {name}</a> : (
          <button key={source} type="button" class={`chip${on ? ' accent' : ''}`} aria-pressed={on} disabled={Boolean(busy) || (!on && goals.length >= MOST)}
            title={on ? 'Counts as a goal. Press to stop.' : 'Count this as a goal'} onClick={() => toggle(source, label || installsLabel(product.extensionIds))}>
            {on ? <Icon name="check" size={12} /> : '+'} {name}
          </button>
        );
      })}
      <a class="sg-all" href={`#/site/${site.id}/timeline?by=goal`}>See goals</a>
      {error && <span class="text-bad small" role="alert">{error}</span>}
    </div>
  );
}
