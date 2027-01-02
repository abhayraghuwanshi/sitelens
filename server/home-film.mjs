// The 30-second film under the home page's first words (server/home.mjs): what Kauzl
// does, told with the same made-up products as the sample feed below it. Silent until
// someone turns the sound on, and it makes sense without it.
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';

// Each address carries its file's fingerprint, so browsers can keep it for good.
const FILES = new Map([['/film/kauzl.mp4', 'video/mp4'], ['/film/kauzl.jpg', 'image/jpeg']].map(([path, type]) => {
  const file = new URL(`.${path}`, import.meta.url);
  const bytes = readFileSync(file);
  return [path, { file, type, size: bytes.length, v: createHash('sha256').update(bytes).digest('hex').slice(0, 12) }];
}));
const address = (path) => `${path}?v=${FILES.get(path).v}`;

// Nothing but the poster is fetched until the script plays it, and with no script the controls still work.
export const HOME_FILM = `<video class="film" src="${address('/film/kauzl.mp4')}" poster="${address('/film/kauzl.jpg')}" width="1600" height="900" preload="none" controls muted loop playsinline aria-label="A 30-second film about Kauzl. Four products send updates from 16 places. Kauzl puts them in one feed: what happened, why, and who needs you."></video>`;

export const FILM_CSS = `
.film { display: block; width: 100%; height: auto; aspect-ratio: 16 / 9; margin-top: 36px; border-radius: 14px; background: var(--ink); }
@media (max-width: 540px) { .film { margin-top: 28px; border-radius: 10px; } }
`;

// Plays while it's on screen. Not for people who asked for less motion or less data, and
// not again once someone has paused it.
export const FILM_JS = `
const film = document.querySelector('.film');
if (film && !matchMedia('(prefers-reduced-motion: reduce)').matches && !navigator.connection?.saveData) {
  let ours = false;
  let stopped = false;
  film.addEventListener('pause', () => { if (!ours) stopped = true; ours = false; });
  film.addEventListener('play', () => { stopped = false; });
  new IntersectionObserver(([{ isIntersecting }]) => {
    if (isIntersecting && !stopped) film.play().catch(() => {});
    else if (!isIntersecting && !film.paused) { ours = true; film.pause(); }
  }, { threshold: .35 }).observe(film);
}
`;

// Answers for the film and its poster; false for any other path. Safari plays a video only
// from a server that can send part of it.
export function serveFilm(req, res, path) {
  const found = FILES.get(path);
  if (!found) return false;
  const { file, type, size } = found;
  if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return true; }
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable' };
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '') || [];
  const part = Boolean(from || to);
  // "-500" is the last 500 bytes.
  const start = from ? Number(from) : to ? Math.max(0, size - Number(to)) : 0;
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (part && start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return true; }
  if (part) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  res.writeHead(part ? 206 : 200, { ...headers, 'Content-Length': end - start + 1 });
  if (req.method === 'HEAD') { res.end(); return true; }
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
  return true;
}
