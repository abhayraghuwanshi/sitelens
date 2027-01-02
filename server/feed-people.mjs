// The people in the web's feed, the ones the phone's Home has (phone-home-*.mjs), in the same words: who gave
// a star this week, your post with what was said under it, and a crowd for a number that counts people.
import { coins } from '../shared/sitelens/money.js';
import { addDays } from './calendar.mjs';
import { goalHandles } from './handles.mjs';
import { gitCard, postNews } from './phone-home-activity.mjs';
import { resultWords } from './phone-home-results.mjs';
import { crowd, eachText, localDay, sentences, thing } from './phone-home-words.mjs';

const WEEK = 7;
const POSTS = 2; // posts with something new under them
const isStar = (e) => e.source === 'github' && /\bstars?\b/i.test(e.label || '');

// One post for the feed. `product` is null for what isn't about one: `name` says whose it is then.
const newsOf = (card, { product = null, date, source, via, link = '', url = '' }) => ({
  id: card.id, date, product, name: product ? '' : card.product, when: card.when, title: card.title, text: card.text, quote: card.quote,
  under: card.under.map(({ id, title, sub }) => ({ id, title, sub })), art: card.art, source, via, link, url,
});

// Pure. git: { stars, starred } of the last 7 days (weekStars), posts: posts.news() with `of`, the product each is
// for. → { items, news }: what a post in `news` tells isn't told again in the items.
export function withPeople(items, { git = {}, posts = [], own = false, today }) {
  const from = addDays(today, 1 - WEEK);
  const stars = gitCard({ stars: git.stars, starred: git.starred }, { own, today });
  const again = posts.slice(0, POSTS);
  const told = new Set(again.map((p) => p.event || `post:${p.id}`));
  const repeats = (x, e) => (e.event && told.has(e.event)) || (stars && x.date >= from && isStar(e));
  // The post is GitHub's own, so its words needn't say where.
  return {
    news: [
      ...again.map((p) => newsOf(postNews(p, { today }), { product: p.of, date: localDay(p.at), source: 'social', via: p.via, url: p.url })),
      ...(stars ? [newsOf({ ...stars.card, text: stars.card.text.replace(/^On GitHub(\. ?|, f)/, (x) => (x.endsWith('f') ? 'F' : '')) }, { date: today, source: 'github', via: goalHandles({ source: 'stars' }), link: git.sample ? '' : '#/github' })] : []),
    ],
    items: items.map((x) => ({ ...x, entries: x.entries.filter((e) => !repeats(x, e)) })).filter((x) => x.entries.length)
      .map((x) => (x.date < from ? x : x.kind === 'result' ? { ...x, ...counted(x, own) } : x.kind === 'ship' ? { ...x, ...cameTo(x) } : billed(x))),
  };
}

// Who came on the day of a product's newest deploy, or the parcel that didn't arrive.
function cameTo({ entries, after }) {
  if (entries.some((e) => e.type !== 'deploy')) return {};
  if (entries.every((e) => /^Failed /.test(e.text))) return { art: thing('parcel') };
  const art = after?.label === 'visits' && crowd(after.value);
  return art ? { art, say: art.each > 1 ? `Each figure stands for about ${art.each} visits.` : '' } : {};
}

// A bill, in coins.
const billed = (x) => (x.entries.length === 1 && x.entries[0].type === 'bill' ? { ...x, ...coins(x.entries[0].amount, x.entries[0].of) } : x);

// A day's first number that counts people, as those people. The new ones are in yellow.
function counted({ product, entries }, own) {
  if (entries.every((e) => e.currency)) return coins(entries[0].value, entries[0].currency) || {};
  for (const e of entries) {
    const { count, fresh, title } = isStar(e) ? {} : resultWords(e, { name: product.label, own });
    const art = count && crowd(e.value, { fresh: fresh ? e.value : 0 });
    if (art) return { art, say: sentences(entries.length > 1 && `${title}.`, eachText(art)) };
  }
  return {};
}
