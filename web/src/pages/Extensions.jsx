import { useState } from 'preact/hooks';
import { formatNumber, formatPercent } from '@shared/format.js';
import { countryName } from '@shared/site.js';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Card, Loading, ErrorState, Segmented, Empty } from '../components/ui.jsx';
import { Bento } from '../components/Bento.jsx';
import { ProductPage } from '../components/ProductPage.jsx';
import { isApp } from '../../../shared/stores.js';
import { Icon } from '../components/icons.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { dayLabel } from './GitHub.jsx';
import { useAnnotations } from '../components/Annotations.jsx';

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
  if (params?.has('add') && !scoped) return <AddListing store={params.get('add')} onAdded={() => { reload(); location.hash = '#/extensions'; }} />;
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
    const View = isApp(one.id) ? AppPage : ExtensionPage;
    const all = scoped && extensions.length > 1 ? `#/site/${scoped}/extensions` : '#/extensions';
    return (
      <>
        <View key={one.id} ext={one} range={data.data.range} login={data.data.login} onChange={reload} onRemoved={() => { reload(); location.hash = all; }} />
        {!item && <p class="note"><a href={all}>All stores</a></p>}
      </>
    );
  }

  return (
    <>
      {extensions.length === 0 ? (
        <Empty title="Track an app or extension">
          Paste its link from the App Store, Chrome Web Store, Edge Add-ons or Firefox Add-ons. Kauzl reads the listing every day and keeps the history, which the stores don’t show.
          <br /><a class="btn primary" style={{ marginTop: '12px' }} href="#/extensions?add=appstore">Add one</a>
        </Empty>
      ) : <Listings extensions={extensions} range={data.data.range} href={(id) => `#/${scoped ? `site/${scoped}/` : ''}extensions?item=${id}`} canAdd={!scoped} />}
    </>
  );
}

// Every app and extension at once: the apps, then the browser extensions, in whichever store they are.
function Listings({ extensions, range, href, canAdd }) {
  const tiles = extensions.map((e) => {
    const l = e.latest || {};
    const app = isApp(e.id);
    const people = app ? e.downloads : l.users;
    const rated = l.rating && { label: 'Rating', value: `${l.rating.toFixed(1)} ★`, meta: l.ratings ? `${formatNumber(l.ratings)} ratings` : '' };
    const has = Number.isFinite(people);
    return {
      key: e.id, href: href(e.id), icon: iconOf(e), name: e.label, sub: e.storeLabel,
      main: has ? { value: `${formatNumber(people)}${!app && l.usersPlus ? '+' : ''}`, label: app ? 'new downloads' : 'users', meta: app && Number.isFinite(e.downloadsBefore) ? `was ${formatNumber(e.downloadsBefore)}` : '' }
        : rated ? { value: rated.value, label: 'rating', meta: rated.meta } : undefined,
      chart: app ? e.downloadDays && { label: 'New downloads a day', values: e.downloadDays, dates: range.dates.map(dayLabel), format: formatNumber } : { label: 'Users', values: (e.history || []).map((h) => h.users), dates: (e.history || []).map((h) => dayLabel(h.date)), format: formatNumber },
      facts: [
        has && rated,
        !app && has && e.usersChange !== null && { label: 'Change', value: `${e.usersChange > 0 ? '+' : ''}${formatNumber(e.usersChange)}`, meta: 'this period' },
        !has && { label: app ? 'Downloads' : 'Users', value: '—', meta: app ? 'open to connect them' : 'not shown by the store' },
        (e.version || l.version) && { label: 'Version', value: e.version || l.version, meta: e.updated },
      ].filter(Boolean),
    };
  });
  const add = canAdd && <a class="btn primary" href="#/extensions?add=appstore"><Icon name="plus" size={14} /> Add an app or extension</a>;
  const groups = [['app', tiles.filter((t) => isApp(t.key))], ['extension', tiles.filter((t) => !isApp(t.key))]].filter(([, list]) => list.length);
  const bento = ([one, list], actions) => <Bento key={one} label={list.length === 1 ? one : `${one}s`} tiles={list} actions={actions} />;
  // One of each sit side by side.
  if (groups.length === 2 && tiles.length === 2) return <>{add && <div class="bento-top end">{add}</div>}<div class="bento-pair">{groups.map((g) => bento(g))}</div></>;
  return <>{groups.map((g, i) => bento(g, !i && add))}</>;
}

const LOGO = { chrome: 'extensions', edge: 'edge', firefox: 'firefox', appstore: 'appstore' };
const cash = ({ amount, currency }) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);

const iconOf = (ext) => (ext.icon ? <img src={ext.icon} alt="" width="28" height="28" /> : <BrandIcon name={LOGO[ext.store]} small />);
const aboutListing = (ext) => [ext.storeLabel, ext.version && `v${ext.version}`, ext.updated && `updated ${ext.updated}`].filter(Boolean).join(' · ');
const share = (part, whole) => (whole > 0 ? formatPercent(part / whole, 0) : '');

// The buttons every listing has, and what happened when one was pressed.
function useListing(ext, onChange, onRemoved) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  async function act(kind, fn, after = onChange) {
    setBusy(kind);
    setError(null);
    setNote('');
    try {
      const result = await fn();
      if (kind === 'import') setNote(`Imported ${result.points} data points into ${result.metrics.join(', ')}.`);
      after();
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }
  const buttons = (extra) => (
    <>
      <a class="btn ghost" href={ext.url} target="_blank" rel="noreferrer">Store listing ↗</a>
      <button class="btn ghost" type="button" disabled={Boolean(busy)} onClick={() => act('refresh', () => api.post(`/extensions/${ext.id}/refresh`))}>
        <Icon name="refresh" size={13} /> {busy === 'refresh' ? 'Checking…' : 'Check now'}
      </button>
      {extra}
      <button class="btn ghost danger" type="button" disabled={Boolean(busy)} onClick={() => act('remove', () => api.del(`/extensions/${ext.id}`), onRemoved)}>Remove</button>
    </>
  );
  return { busy, error, setError, note, act, buttons };
}

// The rating is on every listing, always the last number.
const ratingOf = (ext, where = '') => ({
  key: 'rating', label: 'Rating', value: ext.latest?.rating ? `${ext.latest.rating.toFixed(1)} ★` : '—',
  meta: ext.latest?.ratings ? `${formatNumber(ext.latest.ratings)} ratings${where}` : ext.latest?.rating ? '' : 'no ratings yet',
});

// An App Store app: its public listing, and its downloads once there's a key to read them with.
function AppPage({ ext, range, onChange, onRemoved }) {
  const data = useAsync(() => api.get(`/app-store/apps/${ext.id}${qs({ range: range.key })}`), [ext.id, range.key]);
  const notes = useAnnotations([`ext:${ext.id}`], range.dates);
  const it = useListing(ext, () => { onChange(); data.reload(); }, onRemoved);
  const d = data.data;
  const ready = d?.status === 'ready';
  const through = ready && d.through ? `Apple’s newest report is ${dayLabel(d.through)}` : '';
  const main = ready && d.proceeds[0];
  const numbers = [
    ...(ready ? [
      { key: 'downloads', label: 'New downloads', value: formatNumber(d.downloads), change: d.previous === null ? undefined : d.downloads - d.previous, meta: d.previous === null ? '' : 'vs the period before', series: [{ label: 'New downloads', values: d.days }], note: through },
      { key: 'updates', label: 'Updates', value: formatNumber(d.updates), meta: `${formatNumber(d.again)} downloaded again`, series: [{ label: 'Updates', values: d.updateDays }], note: through },
    ] : []),
    ...(main ? [{
      key: 'sales', label: 'Your sales', value: cash(main), meta: d.proceeds.length > 1 ? `and ${d.proceeds.slice(1).map(cash).join(', ')}` : 'after Apple’s share',
      series: [{ label: `Sales in ${main.currency}`, values: d.salesDays }], caption: `Sales in ${main.currency} a day`, note: through, format: (v) => cash({ amount: v, currency: main.currency }),
    }] : []),
    ratingOf(ext, ` · ${countryName(ext.country || 'us')}`),
  ];
  const blocked = data.error ? <ErrorState error={data.error} onRetry={data.reload} />
    : !d ? <Loading height={220} />
    : d.status === 'off' ? (
      <div class="state">
        <h3>See your downloads</h3>
        <p>Apple shares downloads only with a key from App Store Connect. The rating and version above need nothing.</p>
        <a class="btn primary" href="#/settings?i=appstore">Add a key</a>
      </div>
    ) : d.status === 'error' ? (
      <div class="state">
        <h3>Couldn’t read your downloads</h3>
        <p>{d.error}</p>
        <a class="btn" href="#/settings?i=appstore">Check the key</a>
      </div>
    ) : d.status === 'waiting' ? (
      <p class="note" role="status">{d.syncing ? 'Reading the past year from Apple. This takes a minute.' : 'No reports for these days yet. Apple publishes each day’s the day after.'} <button type="button" class="btn ghost" onClick={data.reload}>Check again</button></p>
    ) : null;
  return (
    <ProductPage icon={iconOf(ext)} name={ext.label} sub={aboutListing(ext)} actions={it.buttons()} numbers={numbers}
      dates={range.dates} labels={range.dates.map(dayLabel)} annotations={notes.annotations} blocked={blocked} error={it.error}
      lists={ready ? [{ key: 'countries', label: 'Downloads by country', empty: 'No downloads in this period.', rows: d.countries.map((c) => ({ name: countryName(c.country), value: c.downloads, note: share(c.downloads, d.downloads) })) }] : []}
      foot={ready && d.error ? <>{d.error} <a href="#/settings?i=appstore">Check the key</a></>
        : ready && !d.seen ? 'This app isn’t in the account’s reports. If it has had downloads, the key belongs to another developer account.' : null} />
  );
}

// A browser extension: users and rating from its listing, and (Chrome only) installs and
// listing visits from the GA4 property Chrome Web Store made for it. Google shares that only
// with the people who publish the extension, so a second Google sign-in reads it.
function ExtensionPage({ ext, range, login, onChange, onRemoved }) {
  const chrome = ext.store === 'chrome';
  const listing = useAsync((o) => (chrome ? api.get(`/extensions/${ext.id}/analytics${qs({ range: range.key, fresh: o?.fresh })}`) : null), [ext.id, range.key]);
  const notes = useAnnotations([`ext:${ext.id}`], range.dates);
  const it = useListing(ext, onChange, onRemoved);
  const latest = ext.latest || {};
  const g = listing.data;

  async function importFile(file) {
    if (!file) return;
    if (file.size > 4_000_000) {
      it.setError({ message: 'That file is larger than 4 MB. Export a shorter date range.' });
      return;
    }
    const csv = await file.text();
    it.act('import', () => api.post(`/extensions/${ext.id}/import`, { filename: file.name, csv }));
  }

  // Users per day from the listing snapshots, aligned to the range.
  const byDate = new Map(ext.history.map((p) => [p.date, p.users]));
  const users = range.dates.map((d) => byDate.get(d) ?? null);
  const numbers = [
    {
      key: 'users', label: 'Users', value: Number.isFinite(latest.users) ? `${formatNumber(latest.users)}${latest.usersPlus ? '+' : ''}` : '—',
      change: ext.usersChange ?? undefined, meta: ext.usersChange !== null ? 'this period' : USERS_MEANING[ext.store] || 'per the store',
      series: users.filter(Number.isFinite).length >= 2 ? [{ label: 'Users', values: users }] : undefined, caption: 'Users', note: 'from the listing, once a day', area: false,
    },
    ...(g ? [
      { key: 'installs', label: 'Installs', value: formatNumber(g.totals.installs), meta: `${formatPercent(g.totals.conversion)} of listing visitors`, series: [{ label: 'Installs', values: g.series.installs }], note: 'from the store listing' },
      { key: 'views', label: 'Listing views', value: formatNumber(g.totals.views), meta: `${formatNumber(g.totals.visitors)} visitors`, series: [{ label: 'Listing views', values: g.series.views }, { label: 'Visitors', values: g.series.visitors }] },
    ] : []),
    // From the developer dashboard's CSV, when one was imported.
    ...Object.entries(ext.imports).slice(0, 3).map(([name, values]) => {
      const last = values.findLast((v) => v !== null);
      return { key: `csv:${name}`, label: name, value: last === undefined ? '—' : formatNumber(last), meta: 'latest day, from your CSV', series: [{ label: name, values }] };
    }),
    ratingOf(ext),
  ];
  return (
    <ProductPage icon={iconOf(ext)} name={ext.label} sub={aboutListing(ext)} numbers={numbers}
      actions={it.buttons(
        <label class="btn ghost" style={{ cursor: 'pointer' }}>
          <Icon name="download" size={13} /> {it.busy === 'import' ? 'Importing…' : 'Import CSV'}
          <input type="file" accept=".csv,text/csv" class="sr-only" onChange={(e) => { importFile(e.currentTarget.files[0]); e.currentTarget.value = ''; }} />
        </label>,
      )}
      dates={range.dates} labels={range.dates.map(dayLabel)} annotations={notes.annotations} error={it.error}
      empty="The user history fills in as Kauzl reads the listing once a day. The store only ever shows today’s number."
      aside={!chrome || g ? null : listing.error ? <InstallsOff error={listing.error} login={login} retry={listing.reload} /> : <Loading height={160} />}
      lists={g ? [
        { key: 'countries', label: 'Countries', empty: 'No installs in this period.', rows: g.countries.map((c) => ({ name: countryName(c.country), value: c.installs, note: share(c.installs, g.totals.installs) })) },
        { key: 'sources', label: 'Sources', empty: 'No visitors in this period.', rows: g.sources.map((s) => ({ name: s.source, value: s.installs, note: `${formatNumber(s.visitors)} visitors` })) },
      ] : []}
      foot={it.note || (g ? <>Installs are the ones made on the store page, which is all Chrome Web Store reports.{login?.email && <> Read as {login.email}. <button class="btn ghost" type="button" onClick={() => api.post('/auth/installs/signout').then(onChange)}>Sign out</button></>}</> : null)} />
  );
}

// Why there are no installs, beside the chart.
function InstallsOff({ error, login, retry }) {
  if (['permission', 'installs-auth'].includes(error.kind)) {
    return (
      <div class="state">
        <h3>{login?.broken ? 'Sign in again to see installs' : login?.email ? 'That account can’t see these installs' : 'Sign in to see installs'}</h3>
        <p>{login?.email && !login.broken ? <><b>{login.email}</b> can’t open this extension’s Analytics. Use the Google account that publishes it.</>
          : 'Google shares them only with the account that publishes the extension. Kauzl uses this sign-in for nothing else.'}</p>
        {login?.available ? <a class="btn primary" href="/auth/google?for=installs">Sign in with Google</a>
          : <p class="hint">Google sign-in isn’t set up on this copy of Kauzl.</p>}
      </div>
    );
  }
  if (error.kind === 'needs-listing-ga' || error.kind === 'auth') return <p class="note"><b>Installs:</b> {error.message} {error.hint}</p>;
  return <ErrorState error={error} onRetry={retry} />;
}

// What "users" means on each store's listing.
const USERS_MEANING = { chrome: 'weekly active, per the store', edge: 'active installs, per the store', firefox: 'average daily users, per the store' };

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
