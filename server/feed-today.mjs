// "Today so far" on the web's Home, as on the phone's (phone-home.mjs): each site's visits, then what was
// counted today. Without a usual: a part of a day beside whole ones looks like a drop.
import { changeHandles } from './handles.mjs';
import { resultWords } from './phone-home-results.mjs';
import { num, some } from './phone-home-words.mjs';

// Pure. sites: [{ product, days }], items: the feed's. → rows: { id, title, sub, value, via, link, item }.
// `item`: the post a row tells, which isn't shown again below. Money keeps its own post.
export function todaySoFar({ sites, items, today, own = false }) {
  const visits = sites.map(({ product, days }) => ({ product, v: days.find((d) => d.date === today)?.sessions || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v)
    .map(({ product, v }) => ({ id: `today:${product.key}`, title: own ? 'Visits' : product.label, sub: '', value: own ? num(v) : some(v, 'visit'), via: changeHandles('Visits'), link: `#/site/${product.site}/traffic`, item: '' }));
  const results = items.filter((x) => x.date === today && x.kind === 'result' && !x.entries.some((e) => e.currency)).flatMap((x) => x.entries.map((e) => {
    const { title } = resultWords(e, { name: x.product.label, own });
    return { id: `${x.id}:${e.label}`, title, sub: own || title.includes(x.product.label) ? '' : x.product.label, value: '', via: e.via || [], link: '', item: x.id };
  }));
  return [...visits, ...results];
}
