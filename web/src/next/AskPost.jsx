import { fromText, ideasOf, postText, whatText } from '@shared/news.js';
import { brandNames } from '../components/BrandIcon.jsx';
import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { ErrorState, Loading } from '../components/ui.jsx';
import { Chat } from './Chat.jsx';
import { DayBody } from './DayBody.jsx';
import { Labels, PostParts } from '../components/PostParts.jsx';
import { plainText } from '@shared/claude-post.js';

// A post from the feed in the side panel: what it says, how that day went, and a chat about it.
// The panel's key is the post's id, "2026-12-28:ship:site:abc", so a reload finds it again.
const seen = new Map();
export const remember = (item) => { seen.set(item.id, item); };
export const postName = (id) => { const x = seen.get(id); return x ? `${x.product.label}: ${x.kind === 'claude' ? 'Claude' : whatText(x.kind, x.entries)}` : 'Post'; };
// Its day on Trends.
export function postDay(id) {
  const [written, , of, site] = id.split(':');
  const date = seen.get(id)?.entries[0].about || written; // Claude's are about a day of their own
  return of === 'site' && site ? `#/site/${encodeURIComponent(site)}/timeline?day=${date}&month=${date.slice(0, 7)}` : '';
}
const dayOf = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

async function find(id) {
  if (seen.has(id)) return seen.get(id);
  const of = id.split(':').slice(2, 4).join(':'); // one of Claude's has its own id after the product's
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
  if (kind === 'claude') return <Written item={item} />;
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

// All of what Claude wrote, and a chat about it.
function Written({ item: { product, entries: [post], art, say } }) {
  return (
    <>
      <div class="nx-ask-post k-claude">
        <small>{[product.label, dayOf(post.about)].join(' · ')}</small>
        <Labels post={post} />
        <h3 class="nx-fe-title">{post.text}</h3>
        <PostParts post={post} art={art} say={say} day={dayOf(post.about)} date={post.about} />
      </div>
      <Chat site={product.site} ideas={ideasOf('claude')} about={`${product.label}, ${post.about}, a post by Claude: ${post.text}. ${plainText(post.body)}`} />
    </>
  );
}
