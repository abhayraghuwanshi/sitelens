// The picture in a deploy's post: what the site's home page looked like after it.
// The daily speed check (vitals.mjs) gets a screenshot with Google's answer; the desktop one is kept.
//   GET /api/sites/<id>/picture?at=<ms>
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const DAY = 86_400_000;
const MAX = 600 * 1024;

// Google's answer → { type, body, look } or null. `look` tells two different pictures apart.
export function readPicture(json) {
  const data = json?.lighthouseResult?.audits?.['final-screenshot']?.details?.data;
  const [, type, text] = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(typeof data === 'string' ? data : '') || [];
  if (!type || text.length > MAX * 1.4) return null;
  const body = Buffer.from(text, 'base64');
  return body.length ? { type, body, look: createHash('sha1').update(body).digest('hex').slice(0, 12) } : null;
}

// Which picture each day's deploys get. Pure.
//   ships: one product's [{ date, at: [when each deploy went live, where known] }]; pictures: [{ at, look }]
// → Map(date → picture). It's the first one taken after that day's last deploy and before the next
// day's first, so it never shows a page from before the deploy or after a later one. A day that
// looks the same as the one before it has none. The newest always has one, and takes it from a
// day just before it that looks the same.
export function pictureDays(ships, pictures) {
  const taken = [...pictures].sort((a, b) => a.at - b.at);
  const days = [...ships].sort((a, b) => a.date.localeCompare(b.date)).map(({ date, at }) => {
    const known = at.filter(Number.isFinite);
    const end = Date.parse(`${date}T00:00:00Z`) + DAY;
    return known.length === at.length && known.length ? { date, first: Math.min(...known), last: Math.max(...known) } : { date, first: end - DAY, last: end };
  });
  const out = new Map();
  let shown = '';
  let on = '';
  days.forEach(({ date, last }, i) => {
    const until = Math.min(last + 2 * DAY, days[i + 1]?.first ?? Infinity);
    const one = taken.find((p) => p.at >= last && p.at < until);
    if (!one || (one.look === shown && i < days.length - 1)) return;
    if (one.look === shown && Date.parse(date) - Date.parse(on) <= 3 * DAY) out.delete(on);
    shown = one.look;
    on = date;
    out.set(date, one);
  });
  return out;
}

export const pictureUrl = (site, at) => `/api/sites/${encodeURIComponent(site)}/picture?at=${at}`;

// The sample site's two looks, before and after a redesign.
const SAMPLES = ['sample-site-1.jpg', 'sample-site-2.jpg'];
export const samplePictures = (ships) => new Map([...ships].sort((a, b) => b.date.localeCompare(a.date)).map(({ date }, i) => [date, { at: i % 2 ? 1 : 2 }]));
export async function samplePicture(at) {
  const name = SAMPLES[at - 1];
  return name ? { type: 'image/jpeg', body: await readFile(new URL(`./samples/${name}`, import.meta.url)) } : null;
}
