// Stores: what's going on with each app and extension you follow (server/store-story.mjs writes it).
import { useState } from 'preact/hooks';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { NumberCard } from '../components/PostCards.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Icon } from '../components/icons.jsx';
import { useAnnotations } from '../components/Annotations.jsx';
import { dayLabel } from '../day.js';
import { Ask, Cards, Days, Glance, Lead, Part, Ranked, Released, Story } from './Story.jsx';
import { useName } from './trail.js';

const LOGO = { chrome: 'extensions', edge: 'edge', firefox: 'firefox', appstore: 'appstore' };
const AppIcon = ({ s }) => (s.icon ? <img class="st-icon" src={s.icon} alt="" width="28" height="28" /> : <BrandIcon name={LOGO[s.store]} small />);

// Every one of them, the most people first.
export function Stores({ extensions, range, href, canAdd }) {
  const people = (s) => s.head.art?.n * (s.head.art?.each || 1) || 0;
  const list = extensions.map((e) => e.story).sort((a, b) => a.head.byRating - b.head.byRating || people(b) - people(a));
  return (
    <>
      {canAdd && <div class="st-top"><a class="btn" href="#/extensions?add=appstore"><Icon name="plus" size={14} /> Add an app or extension</a></div>}
      <Cards>
        {list.map((s) => {
          const [newest] = s.versions;
          return <Glance key={s.id} href={href(s.id)} icon={<AppIcon s={s} />} name={s.name} place={s.place} title={s.head.title} text={s.head.text} art={s.head.art} say={s.head.say}
            foot={[s.rating?.art && s.rating.title, newest && `Version ${newest.version} came out ${/^\d/.test(newest.when) ? 'on ' : ''}${newest.when.replace(/^[TY]/, (c) => c.toLowerCase())}`, s.ask?.act].filter(Boolean).join(' · ')} />;
        })}
      </Cards>
    </>
  );
}

export function StoreStory({ ext, range, login, onChange, onRemoved }) {
  const data = useAsync((o) => api.get(`/extensions/${ext.id}/story${qs({ range: range.key, fresh: o?.fresh })}`), [ext.id, range.key]);
  const notes = useAnnotations([`ext:${ext.id}`], range.dates);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [said, setSaid] = useState('');
  // What's public is known already; the rest comes in when its store has answered.
  const s = data.data?.story || ext.story;
  const labels = range.dates.map(dayLabel);
  useName(s.name);

  async function act(kind, fn, after = () => { onChange(); data.reload(); }) {
    setBusy(kind); setError(null); setSaid('');
    try { const got = await fn(); if (kind === 'import') setSaid(`${got.points} numbers came in.`); after(); } catch (err) { setError(err); } finally { setBusy(''); }
  }
  const remove = () => { if (confirm(`Stop following ${s.name}? The days Kauzl has kept for it are deleted.`)) act('remove', () => api.del(`/extensions/${ext.id}`), onRemoved); };
  async function importFile(file) {
    if (!file) return;
    if (file.size > 4_000_000) { setError({ message: 'That file is larger than 4 MB. Export a shorter date range.' }); return; }
    const csv = await file.text();
    act('import', () => api.post(`/extensions/${ext.id}/import`, { filename: file.name, csv }));
  }
  // From the developer dashboard's file, when one was brought in.
  const own = Object.entries(ext.imports).map(([label, values]) => {
    const known = values.filter(Number.isFinite);
    return known.length ? { label, value: known.at(-1).toLocaleString('en-US'), days: known } : null;
  }).filter(Boolean);

  return (
    <Story aside={<>
      {s.from.map((f) => <Ranked key={f.key} title={f.title} rows={f.rows} />)}
      <section class="st-box st-do" aria-label={`${s.name} in the store`}>
        {s.out && <p>{s.out}</p>}
        <a href={s.url} target="_blank" rel="noreferrer">See it in the store ↗</a>
        <button type="button" disabled={Boolean(busy)} onClick={() => act('refresh', () => api.post(`/extensions/${ext.id}/refresh`))}>{busy === 'refresh' ? 'Checking…' : 'Check the store now'}</button>
        {ext.store !== 'appstore' && (
          <label title="Exact installs and uninstalls, from your developer dashboard: your item, then Stats">
            {busy === 'import' ? 'Bringing it in…' : `Bring in a file from your ${s.place} dashboard`}
            <input type="file" accept=".csv,text/csv" class="sr-only" onChange={(e) => { importFile(e.currentTarget.files[0]); e.currentTarget.value = ''; }} />
          </label>
        )}
        {ext.store === 'chrome' && login?.email && !s.ask && <button type="button" onClick={() => act('out', () => api.post('/auth/installs/signout'))}>Sign out {login.email}</button>}
        <button type="button" class="text-bad" disabled={Boolean(busy)} onClick={remove}>Stop following it</button>
        {said && <p role="status">{said}</p>}
      </section>
    </>}>
      <Lead icon={<AppIcon s={s} />} name={s.name} place={s.place} title={s.head.title} text={s.head.text} art={s.head.art} say={s.head.say}>
        {s.graph && <Days label={s.graph.label} days={s.graph.days} whole={s.graph.whole} dates={range.dates} labels={labels} marks={notes.annotations} />}
        {s.wait && <p class="muted">{s.wait}</p>}
      </Lead>
      {error && <ErrorState error={error} />}
      {data.error ? <ErrorState error={data.error} onRetry={data.reload} /> : !data.data && <Loading height={90} />}
      {s.ask && data.data && <Ask {...s.ask} act={s.ask.again ? 'Check again' : s.ask.act} onAct={() => data.reload({ fresh: 1 })} />}
      {s.came && <Part title={s.came.title} text={s.came.text}>{s.came.days && <Days named={false} label="Installs each day" days={s.came.days} dates={range.dates} labels={labels} marks={notes.annotations} />}</Part>}
      {s.money && <Part {...s.money} />}
      {s.rating && <Part {...s.rating} />}
      <Released versions={s.versions} text={s.updates} />
      {own.length > 0 && <Part title="From your developer dashboard" text={ext.lastImport ? 'As it was when you brought the file in.' : ''}><NumberCard figures={own} day={dayLabel(range.end)} /></Part>}
    </Story>
  );
}
