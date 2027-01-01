export class ApiError extends Error {
  constructor(message, { status = 0, kind = '', hint = '', bytes = 0 } = {}) {
    super(message);
    this.status = status;
    this.kind = kind;
    this.hint = hint;
    this.bytes = bytes;
  }
}

// Where you are, so the server's "today" is yours and not its own (server/day.mjs). Asked each time: a laptop travels.
const zone = () => { try { return { 'X-Studio-Zone': Intl.DateTimeFormat().resolvedOptions().timeZone || '' }; } catch { return {}; } };

// GETs in flight, so the shell can show that new numbers are on their way.
let pending = 0;
const pendingListeners = new Set();
function addPending(n) {
  pending += n;
  for (const fn of pendingListeners) fn(pending);
}
export function onPending(fn) {
  pendingListeners.add(fn);
  fn(pending);
  return () => pendingListeners.delete(fn);
}

// The server answers from stored data while it fetches newer numbers, and says so (X-Studio-Stale).
// One follow-up per path waits for that fetch. When they're all in, views load again quietly
// (useAsync), from the answers already here: only what isn't is asked for. Asking for the whole
// screen again after each one would keep a small server busy with nothing else.
const KEEP = 5 * 60_000; // how long an answer may be used for that
const AGAIN = 60_000; // a path still stale this soon after isn't followed again
const LATEST = 4000; // what has come in is shown by then, though others are still out
const QUIET = 2000; // how long views take to load again
const answers = new Map(); // path → { text, at }
const following = new Map();
const followed = new Map(); // path → when
const refreshListeners = new Set();
let refreshTimer = 0;
let quietUntil = 0;
export function onRefreshed(fn) {
  refreshListeners.add(fn);
  return () => refreshListeners.delete(fn);
}
function keep(path, text) {
  answers.delete(path);
  answers.set(path, { text, at: Date.now() });
  if (answers.size > 200) answers.delete(answers.keys().next().value);
}
function showFresh() {
  clearTimeout(refreshTimer);
  refreshTimer = 0;
  quietUntil = Date.now() + QUIET;
  for (const fn of refreshListeners) fn();
}
function followUp(path) {
  if (following.has(path) || Date.now() - (followed.get(path) || 0) < AGAIN) return;
  followed.set(path, Date.now());
  following.set(path, fetch(`/api${path}`, { headers: { ...zone(), 'X-Studio-Wait': '1' } })
    .then(async (res) => {
      // Still stale: the refresh failed (offline?); keep what's shown.
      if (!res.ok || res.headers.get('X-Studio-Stale') === '1') return;
      keep(path, await res.text());
      refreshTimer ||= setTimeout(showFresh, LATEST);
    })
    .catch(() => {})
    .finally(() => {
      following.delete(path);
      if (refreshTimer && !following.size) showFresh();
    }));
}

async function request(method, path, body, { signal } = {}) {
  const counted = method === 'GET';
  if (counted && Date.now() < quietUntil) {
    const hit = answers.get(path);
    if (hit && Date.now() - hit.at < KEEP) return JSON.parse(hit.text);
  }
  // A change makes what's here out of date.
  if (!counted) answers.clear();
  if (counted) addPending(1);
  try {
    const res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? zone() : { ...zone(), 'Content-Type': 'application/json', 'X-Studio': '1' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    const text = await res.text().catch(() => '');
    let data = {};
    try { data = JSON.parse(text); } catch { /* not JSON: a proxy's error page */ }
    // Hosted: the session ended; the gateway's sign-in page takes it from here.
    if (res.status === 401 && data.kind === 'login') window.location.assign('/login');
    if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, { status: res.status, ...data });
    if (counted && text) keep(path, text);
    if (counted && res.headers.get('X-Studio-Stale') === '1') followUp(path);
    return data;
  } finally {
    if (counted) addPending(-1);
  }
}

export const api = {
  get: (path) => request('GET', path),
  // What was asked for less than a minute ago, without asking again: for going back to a screen.
  recent: (path) => {
    const hit = answers.get(path);
    return hit && Date.now() - hit.at < AGAIN ? Promise.resolve(JSON.parse(hit.text)) : request('GET', path);
  },
  post: (path, body = {}, options) => request('POST', path, body, options),
  del: (path) => request('DELETE', path, {}),
};

export function qs(params) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && value !== false) search.set(key, value === true ? '1' : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
