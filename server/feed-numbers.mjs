// The numbers you added yourself (timeline-jobs.mjs) as posts in the feed: one from your database, GitHub or
// a web address. A number that counts what happened ("New sign-ups") is one post, which moves up
// with each day it counts something, and the days far above usual stay as their own. A total ("Open issues")
// is a post when it changed.
import { addDays } from './calendar.mjs';
import { resultDays } from './feed.mjs';

// numbers: [{ id, siteId, label, points: { day: value }, counts, whole, source, via }], where `whole` is the
// last day the number was read after it ended: today's count is still going up. `taken(product, label)`: the
// feed tells that one already, as a goal. Pure. → [{ date, product, entry }]
export function numberPosts(numbers, { productOf, from, to, taken = () => false }) {
  return numbers.flatMap((n) => {
    const product = productOf(n.siteId);
    const dates = Object.keys(n.points || {}).filter((d) => d <= to).sort();
    // Money that came in is told with the rest of it (feed-money.mjs).
    if (!product || !dates.length || (n.currency && n.counts) || taken(product, n.label)) return [];
    const base = { label: n.label, source: n.source, via: n.via, metric: n.id ? `job:${n.id}` : '', ...(n.currency ? { currency: n.currency } : {}) };
    const posts = n.counts ? counted(n, dates) : changed(n, dates);
    return posts.filter((p) => p.date >= from).map(({ date, ...found }) => ({ date, product, entry: { ...base, ...found } }));
  });
}

// A usual day isn't news, and neither is 2 after 1.
const stoodOut = ({ value, usual }) => usual !== undefined && value >= usual * 1.5 && value >= usual + 3;

function counted({ points, whole }, dates) {
  const known = dates.filter((d) => d <= whole);
  const start = known.findIndex((d) => points[d] > 0); // before its first day there was nothing to count with
  if (start < 0) return [];
  const series = new Map(known.slice(start).map((d) => [d, points[d]]));
  return [...series].filter(([, value]) => value > 0).map(([date, value]) => ({ date, value, ...resultDays(series, date) }))
    .filter((day, i, all) => i === all.length - 1 || stoodOut(day));
}

function changed({ points }, dates) {
  // A day it wasn't read is as the day before it.
  const series = new Map();
  for (let d = dates[0], v; d <= dates.at(-1); d = addDays(d, 1)) series.set(d, v = points[d] ?? v);
  return dates.map((date, i) => ({ date, value: points[date], was: i ? points[dates[i - 1]] : null })).filter((p) => p.value !== p.was)
    .map((p) => ({ ...p, total: true, days: resultDays(series, p.date).days }));
}
