import { useEffect, useState } from 'preact/hooks';
import { formatRelative } from '@shared/format.js';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { dayLabel } from '../../day.js';
import { Loading, ErrorState } from '../../components/ui.jsx';
import { Access, CHANGED, Facts, SecretField, Section } from './ConnectionKit.jsx';

const AGAIN = 3000; // how often to ask while payments are being read

// Stripe, Dodo Payments, Polar or Paddle: a read-only key, what came in lately, and what each site sells.
export function PaymentSettings({ service, label, placeholder }) {
  const page = useAsync(() => api.get(`/payments/${service}`), [service]);
  const s = page.data;
  useEffect(() => {
    if (!s?.syncing) return undefined;
    const id = setTimeout(page.reload, AGAIN);
    return () => clearTimeout(id);
  }, [s]);
  // The page's header says it too: first that it's reading, then that it's done.
  useEffect(() => { if (s?.syncedAt) dispatchEvent(new Event(CHANGED)); }, [s?.syncedAt]);

  async function saveKey(token) {
    await api.post(`/payments/${service}/key`, { token });
    page.reload();
    return token ? 'Saved. Kauzl is reading your payments now.' : 'Removed the key and its numbers.';
  }

  if (page.error) return <ErrorState error={page.error} onRetry={page.reload} />;
  if (!s) return <Loading height={120} />;
  return (
    <>
      <Access keyed={Boolean(s.source)} keySub="Use a key that can only read." error={s.error}>
        <SecretField label={label} placeholder={placeholder} source={s.source} onSave={saveKey} onRemove={() => saveKey('')} />
      </Access>
      {s.looking && <p class="muted m-0" role="status">Reading your payments. This can take a minute.</p>}
      {s.made && (
        <Section title="What came in" sub="What people paid, less refunds. Fees and tax aren’t taken off.">
          <Facts items={[
            { label: 'Last 28 days', value: s.made.join(' · ') || 'No payments' },
            { label: 'Goes back to', value: dayLabel(s.from) },
            { label: 'Last read', value: formatRelative(s.syncedAt) },
          ]} />
        </Section>
      )}
      {s.made && <Sells service={service} page={s} onChange={page.reload} />}
    </>
  );
}

// What each site sells: everything, or the products you pick. One belongs to one site, so no payment counts twice.
function Sells({ service, page, onChange }) {
  const [adding, setAdding] = useState('');
  const [error, setError] = useState('');
  const { choices, sites } = page;
  const nameOf = (id) => choices.find((c) => c.id === id)?.name || id;
  async function save(site, ids) {
    setError('');
    setAdding('');
    try { await api.post(`/payments/${service}/match`, { site, ids }); } catch (err) { setError(err.message); }
    onChange();
  }
  return (
    <Section title="What each site sells" sub="Its money then shows beside its visits. Money on no site is still on Home.">
      {sites.length ? (
        <div class="cx-list">
          {sites.map((s) => {
            const more = !s.ids.includes('all') && s.ids.length > 0 && choices.length - 1 > s.ids.length;
            return (
              <div key={s.id} class="cx-list-row">
                <span class="cx-list-name"><b>{s.label}</b><span class="small muted">{s.host || 'no address'}</span></span>
                <span class="cx-picks">
                  {[...s.ids, ...(!s.ids.length || adding === s.id ? [''] : [])].map((id) => (
                    <select key={id || 'new'} value={id} aria-label={`What ${s.label} sells`} onChange={(e) => { const to = e.currentTarget.value; save(s.id, to === 'all' ? ['all'] : [...new Set(s.ids.length && !id ? [...s.ids, to] : s.ids.length ? s.ids.map((x) => (x === id ? to : x)) : [to])].filter(Boolean)); }}>
                      <option value="">{id ? (s.ids.length > 1 ? 'Take this out' : 'Nothing here') : s.ids.length ? 'Choose one' : 'Nothing here'}</option>
                      {choices.filter((c) => c.id === id || !s.ids.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      {id && !choices.some((c) => c.id === id) && <option value={id}>{nameOf(id)}</option>}
                    </select>
                  ))}
                  {more && adding !== s.id && <button type="button" class="btn ghost" onClick={() => setAdding(s.id)}>Add another</button>}
                </span>
              </div>
            );
          })}
        </div>
      ) : <p class="muted m-0">No sites yet. <a href="#/account?tab=sites&edit=new">Add your first one</a>, and its money shows beside its visits.</p>}
      {error && <p class="small text-bad m-0" role="alert">{error}</p>}
    </Section>
  );
}
