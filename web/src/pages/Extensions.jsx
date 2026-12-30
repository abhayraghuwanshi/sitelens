import { useState } from 'preact/hooks';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Card, Loading, ErrorState, Segmented, Empty } from '../components/ui.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { StoreStory, Stores } from '../next/StoreStory.jsx';
import { finish } from '../next/trail.js';

export function Extensions({ range, params, onChange }) {
  const data = useAsync((o) => api.get(`/extensions${qs({ range, fresh: o?.fresh })}`), [range]);
  // From a site (?site=), only the extensions of that site's product.
  const scoped = params?.get('site') || '';
  const products = useAsync(() => (scoped ? api.get('/products') : null), [scoped]);
  const own = scoped ? products.data?.products.find((p) => p.siteId === scoped)?.extensionIds || [] : null;
  const reload = () => {
    data.reload();
    onChange();
  };

  // Adding is its own view (?add=<store>), not a form under the list.
  if (params?.has('add') && !scoped) return <AddListing store={params.get('add')} onAdded={() => { reload(); finish('#/extensions'); }} />;
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data || (scoped && !products.data && !products.error)) return <Loading height={360} />;
  const extensions = own ? data.data.extensions.filter((e) => own.includes(e.id)) : data.data.extensions;

  if (scoped && !extensions.length) {
    return (
      <div class="state">
        <h3>No app or extension for this site</h3>
        <p>Link the site’s store listing, and its rating and downloads show here.</p>
        <a class="btn" href={`#/settings?tab=sites&edit=${scoped}&part=distribution`}>Link one</a> <a class="btn ghost" href="#/extensions">All stores</a>
      </div>
    );
  }

  // One listing is its own page; several are a list first.
  const item = params?.get('item') || '';
  const one = extensions.find((e) => e.id === item) || (scoped && extensions.length === 1 ? extensions[0] : null);
  if (item && !one) return <Empty title="Not tracked any more">This app or extension was removed. <a href="#/extensions">All stores</a></Empty>;
  if (one) {
    const all = scoped && extensions.length > 1 ? `#/site/${scoped}/extensions` : '#/extensions';
    return (
      <StoreStory key={one.id} ext={one} range={data.data.range} login={data.data.login} onChange={reload} onRemoved={() => { reload(); finish(all); }} />
    );
  }

  return (
    <>
      {extensions.length === 0 ? (
        <Empty title="Track an app or extension">
          Paste its link from the App Store, Chrome Web Store, Edge Add-ons or Firefox Add-ons. Kauzl reads the listing every day and keeps the history, which the stores don’t show.
          <br /><a class="btn primary" style={{ marginTop: '12px' }} href="#/extensions?add=appstore">Add one</a>
        </Empty>
      ) : <Stores extensions={extensions} range={data.data.range} href={(id) => `#/${scoped ? `site/${scoped}/` : ''}extensions?item=${id}`} canAdd={!scoped} />}
    </>
  );
}

const LOGO = { chrome: 'extensions', edge: 'edge', firefox: 'firefox', appstore: 'appstore' };
const ADD_STORES = [
  { key: 'appstore', label: 'App Store', placeholder: 'https://apps.apple.com/us/app/your-app/id123456789' },
  { key: 'chrome', label: 'Chrome Web Store', placeholder: 'https://chromewebstore.google.com/detail/…/ioggffobciopdddacpclplkeodllhjko' },
  { key: 'edge', label: 'Edge Add-ons', placeholder: 'https://microsoftedge.microsoft.com/addons/detail/…/odfafepnkmbhccpbejgmiehpchacaeak' },
  { key: 'firefox', label: 'Firefox Add-ons', placeholder: 'https://addons.mozilla.org/firefox/addon/your-addon/' },
];

function AddListing({ store, onAdded }) {
  const [where, setWhere] = useState(ADD_STORES.some((x) => x.key === store) ? store : 'appstore');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function add(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/extensions', { id: input, store: where });
      setInput('');
      onAdded();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={<span class="row" style={{ gap: '10px', flexWrap: 'nowrap' }}><BrandIcon name={LOGO[where]} small /><span>Add an app or extension</span></span>} actions={<a class="btn ghost" href="#/extensions">Cancel</a>}>
      <form class="stack" onSubmit={add}>
        <Segmented label="Store" value={where} options={ADD_STORES.map(({ key, label }) => ({ key, label }))} onChange={setWhere} />
        <div class="row">
          <input type="text" style={{ flex: '1', minWidth: '260px' }} placeholder={ADD_STORES.find((x) => x.key === where).placeholder}
            value={input} onInput={(e) => setInput(e.currentTarget.value)} aria-label="Store link or ID" />
          <button class="btn primary" type="submit" disabled={busy || !input.trim()}>{busy ? 'Checking listing…' : 'Track'}</button>
        </div>
        <p class="note">
          {where === 'appstore' ? 'Paste the app’s public link. Its rating is the one in that link’s country. An app that’s only on TestFlight has no listing yet.'
            : <>Paste the store link{where === 'firefox' ? '' : ' or the 32-letter ID'}.{where === 'chrome' && <> For exact installs and uninstalls, download the CSV from Developer Dashboard → your item → <b>Stats</b>, then use <b>Import CSV</b> on its page.</>}</>}
        </p>
        {error && <ErrorState error={error} />}
      </form>
    </Card>
  );
}
