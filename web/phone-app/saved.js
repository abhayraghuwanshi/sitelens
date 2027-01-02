// The last numbers and feed, kept on the phone (IndexedDB), so the app opens with them and the
// server is only for newer ones. The page says whose they are (a tag from the server, a new one
// for each account), and anything of someone else's is deleted before it's ever shown.
const DB = 'kauzl-phone';
const MOST = 60; // answers kept, newest first
const DAYS = 14; // an older one says too little to show
const SLOW = 600; // iPhone sometimes never answers: open without them

export const keeps = (path) => /^\/phone(\?|\/(?!live\b|ask\b|setup\b|find\b|analytics\b|repos\b|connections\b|accounts\b))/.test(path);
const who = () => document.querySelector('meta[name=kauzl-data]')?.content || '';

let opened = null;
let off = false; // signed out: nothing more is written
const done = (req) => new Promise((yes, no) => { req.onsuccess = () => yes(req.result); req.onerror = () => no(req.error); });
function db() {
  opened ||= new Promise((yes, no) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('answers', { keyPath: 'path' });
    req.onsuccess = () => { req.result.onversionchange = () => { req.result.close(); opened = null; }; yes(req.result); };
    req.onerror = () => no(req.error);
  });
  return opened;
}
const answers = async (mode) => (await db()).transaction('answers', mode).objectStore('answers');

// Which of the saved ones to show, and which to delete.
export function sort(rows, me, now = Date.now()) {
  const mine = rows.filter((r) => me && r.who === me && now - r.at < DAYS * 86_400_000).sort((a, b) => b.at - a.at).slice(0, MOST);
  const stay = new Set(mine);
  return { mine, drop: rows.filter((r) => !stay.has(r)).map((r) => r.path) };
}

// The page may be gone before the delete is through, so this says to finish it on the next opening.
function left(set) {
  try {
    if (set === true) localStorage.setItem('kauzl-phone-left', '1');
    if (set === false) localStorage.removeItem('kauzl-phone-left');
    return localStorage.getItem('kauzl-phone-left') === '1';
  } catch { return false; }
}

// Private windows may refuse storage; the app works without it.
export async function restore() {
  const read = async () => {
    if (left()) { await done((await answers('readwrite')).clear()); left(false); return []; }
    const { mine, drop } = sort(await done((await answers('readonly')).getAll()), who());
    if (drop.length) { const all = await answers('readwrite'); for (const path of drop) all.delete(path); }
    return mine;
  };
  return Promise.race([read().catch(() => []), new Promise((yes) => { setTimeout(yes, SLOW, []); })]);
}
export function save(path, data, at) {
  const me = who();
  if (!me || off || !keeps(path)) return;
  answers('readwrite').then((all) => { if (!off) all.put({ path, data, at, who: me }); }).catch(() => {});
}
export const drop = (path) => { if (keeps(path)) answers('readwrite').then((all) => all.delete(path)).catch(() => {}); };
export async function clear() {
  off = true;
  left(true);
  await Promise.race([answers('readwrite').then((all) => done(all.clear())).then(() => left(false)).catch(() => {}), new Promise((yes) => { setTimeout(yes, SLOW); })]);
}
