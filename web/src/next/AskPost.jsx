import { fromText, ideasOf, postText, whatText } from '@shared/news.js';
import { brandNames } from '../components/BrandIcon.jsx';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { Chat } from './Chat.jsx';
import { DayBody } from './DayBody.jsx';

// A post from the feed in the side panel: what it says, how that day went, and a chat about it.
// The panel's key is the post's id, "2026-12-28:ship:site:abc", so a reload finds it again.
const seen = new Map();
export const remember = (item) => { seen.set(item.id, item); };
export const postName = (id) => { const x = seen.get(id); return x ? `${x.product.label}: ${whatText(x.kind, x.entries)}` : 'Post'; };
// Its day on Trends.
export function postDay(id) {
  const [date, , of, site] = id.split(':');
  return of === 'site' && site ? `#/site/${encodeURIComponent(site)}/timeline?day=${date}&month=${date.slice(0, 7)}` : '';
}
const dayOf = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

async function find(id) {
  if (seen.has(id)) return seen.get(id);
  const of = id.split(':').slice(2).join(':');
  const { items } = await api.get(`/feed${/^(site|product):/.test(of) ? `?of=${encodeURIComponent(of)}` : ''}`);
  return items.find((x) => x.id === id) || null;
}

export function AskPost({ id }) {
  const got = useAsync(() => find(id), [id]);
  if (got.error) return <ErrorState error={got.error} onRetry={got.reload} />;
  if (got.loading && !got.data) return <Loading height={160} />;
  const item = got.data;
  if (!item) return <p class="muted">That post isn’t in the feed any more.</p>;
  const { product, kind, entries, date } = item;
  const news = postText(kind, entries);
  // The panel's title already says what kind it is, and the line above where it was posted.
  const said = news.replace(`${whatText(kind, entries)}: `, '').replace(/^Your .+? post: /, '');
  return (
    <>
      <p class="nx-ask-post"><small>{[product.label, fromText(entries, brandNames), dayOf(date)].filter(Boolean).join(' · ')}</small>{said}</p>
      {product.site && <DayBody scope={product.site} site={{ id: product.site }} date={date} chat={false} />}
      <Chat site={product.site} ideas={ideasOf(kind)} about={`${product.label}, ${date}, from ${fromText(entries, brandNames) || 'Kauzl'}: ${news}`} />
    </>
  );
}
