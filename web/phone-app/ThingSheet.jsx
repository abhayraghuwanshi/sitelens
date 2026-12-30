import { Glyph, ICON } from './looks.jsx';
import { Labels, PostParts } from '../src/components/PostParts.jsx';
import { useData } from './data.js';
import { goes, handleOf, leaveFor, plainWords, wordsOf } from './home.js';
import { Rows } from './motion.jsx';
import { lastOn, say } from './words.js';

export const postPath = (id) => `/phone/post?${new URLSearchParams({ id })}`;
const itemPath = ({ repo, number }) => `/phone/item?${new URLSearchParams({ repo, number })}`;
const on = (at) => lastOn(new Date(at).toLocaleDateString('en-CA'));

// Something to read here, in the app: a post of yours, a GitHub issue or pull request, or anything
// Home already has the words of. Only the button at the bottom leaves.
export function ThingSheet({ is, open, close }) {
  const { data, error, retry } = useData(open.post ? postPath(open.post) : open.item ? itemPath(open.item) : '');
  const it = open.post ? aPost(data) : open.item ? anItem(open.item, data) : aThing(open.thing);
  const waits = Boolean(open.post || open.item) && !data;
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label={it.title}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card goals thing">
        <header><span class="grow"><h2>{it.title}</h2>{it.sub && <small>{it.sub}</small>}</span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        <div class="scrolls thing-now">
          {error ? <div class="quiet"><p>{open.post ? 'Couldn’t load this post.' : 'Couldn’t load the rest.'}</p><button type="button" class="more" onClick={retry}>Try again</button></div>
            : waits ? <div class="wait-short" role="status" aria-label="Loading" /> : it.body}
        </div>
        {goes({ url: it.url }) && <div class="thing-to"><a class="wide main" draggable={false} href={it.url} target="_blank" rel="noopener">{leaveFor(it.place)}</a></div>}
      </div>
    </div>
  );
}

const CLOSED = new Set(['x', 'instagram', 'linkedin', 'tiktok']);
const LIKES = { reddit: ['upvote', 'upvotes'], ph: ['upvote', 'upvotes'], hn: ['point', 'points'], lobsters: ['point', 'points'] };
const Fact = ({ n, one, many }) => n !== null && <p><b>{say(n)}</b><small>{n === 1 ? one : many}</small></p>;

function aPost(p) {
  if (!p) return { title: 'Your post' };
  const { big, rest } = wordsOf(p);
  const [like, likes] = LIKES[p.platform] || ['like', 'likes'];
  const facts = p.came > 0 || p.points !== null || p.comments !== null;
  return {
    title: `Your post on ${p.place}`, sub: p.product && `For ${p.product}`, place: p.place, url: p.url,
    body: (
      <>
        <p class="words">{big}</p>
        {rest && <p class="text">{rest}</p>}
        <p class="by">{[handleOf(p), lastOn(p.date)].filter(Boolean).join(', ')}</p>
        {facts && (
          <div class="facts">
            {p.came > 0 && <Fact n={p.came} one={`visit from ${p.place} in its first 3 days`} many={`visits from ${p.place} in its first 3 days`} />}
            <Fact n={p.points} one={like} many={likes} />
            <Fact n={p.comments} one="comment" many="comments" />
          </div>
        )}
        {p.said?.length > 0 && <h3>What people said</h3>}
        {p.said?.map((c) => <div class="said" key={c.id}><p><b>{c.you ? 'You' : c.by}</b> <span>{on(c.at)}</span></p><p class="text">{plainWords(c.text)}</p></div>)}
        {CLOSED.has(p.platform) && <p class="none">{p.place} doesn’t show other apps a post’s likes and comments. Visits from it are counted.</p>}
        {p.reads && p.points === null && <p class="none">Its likes and comments couldn’t be read yet.</p>}
        {p.came === 0 && <p class="none">Nobody has come {p.product ? `to ${p.product} ` : ''}from it yet.</p>}
        {p.came === null && <p class="none">No visits from it are counted yet.</p>}
      </>
    ),
  };
}

// Its title is known before the rest is here, and stays if the rest never comes.
function anItem({ repo, number, title, by }, x) {
  const short = `${repo.split('/').at(-1)} #${number}`;
  const kind = x?.type === 'pull' ? 'Pull request' : 'Issue';
  const who = x?.by || by;
  const end = { merged: 'Merged', closed: 'Closed' }[x?.state];
  const text = plainWords(x?.text);
  return {
    title: x?.title || title || short, place: 'GitHub',
    sub: x ? `${kind}${who ? ` by ${who}` : ''}, ${on(x.created)}. ${short}` : [short, who && `by ${who}`].filter(Boolean).join(' '),
    url: x?.url || `https://github.com/${repo}/issues/${number}`,
    body: x && (
      <>
        <p class={text ? 'text' : 'none'}>{text || 'It has a title and nothing more.'}</p>
        {end && <p class="by">{end}{x.closed ? ` ${on(x.closed)}` : ''}</p>}
        {x.comments.length > 0 && <h3>What people said</h3>}
        {x.comments.map((c) => <div class="said" key={c.id}><p><b>{c.by || 'Someone'}</b> <span>{on(c.at)}</span></p><p class="text">{plainWords(c.text)}</p></div>)}
        {x.moreComments > 0 && <p class="none">{say(x.moreComments)} more on GitHub.</p>}
      </>
    ),
  };
}

const aThing = ({ title, sub, text, rows = [], url, place, post }) => ({
  title, sub, url, place,
  body: (
    <>
      {post && <div class="by-claude"><Labels post={post} /><PostParts post={post} art={post.art} say={post.say} day={lastOn(post.about)} date={post.about} /></div>}
      {text && <p class="text">{text}</p>}
      {rows.length > 0 && <Rows items={rows} id={(r) => `${r.title} ${r.sub || ''}`} row={(r) => <span class="grow">{r.title}{r.sub && <small>{r.sub}</small>}</span>} />}
    </>
  ),
});
