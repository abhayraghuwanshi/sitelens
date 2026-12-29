// Finds an app or browser extension by its name, so nobody has to go and copy a store link.
// The App Store and Firefox Add-ons have public search APIs. The Chrome Web Store has only its
// search page, read here the way cws.mjs reads a listing. Edge has neither: paste its link.

import { baseDomain } from '../shared/sitelens/site.js';
import { fetchStoreListing, parseExtensionInput, STORES, UA } from './cws.mjs';

const EACH = 6; // from one store
const MOST = 12;
const WAIT = 8000;

const words = (html) => html.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

// Apple's answer → rows. `country` goes with the link: an app can be sold in one country only.
export function parseAppStoreSearch(j, country = 'us') {
  return (Array.isArray(j?.results) ? j.results : []).filter((a) => a.trackId && a.trackName)
    .map((a) => ({ id: `ios-${a.trackId}`, store: 'appstore', name: String(a.trackName), by: String(a.sellerName || a.artistName || ''), icon: a.artworkUrl100 || a.artworkUrl60 || '', link: STORES.appstore.url(`ios-${a.trackId}`, country) }));
}

export function parseFirefoxSearch(j) {
  return (Array.isArray(j?.results) ? j.results : []).filter((a) => a.id && a.slug).map((a) => {
    const name = typeof a.name === 'string' ? a.name : a.name?.['en-US'] || Object.values(a.name || {}).find(Boolean) || a.slug;
    return { id: `firefox-${a.id}`, store: 'firefox', name: String(name), by: a.authors?.[0]?.name || '', icon: a.icon_url || '', link: STORES.firefox.url(a.slug) };
  });
}

export function parseChromeSearch(html) {
  return String(html).split('data-item-id="').slice(1).map((part) => {
    const id = /^([a-p]{32})"/.exec(part)?.[1];
    const name = words(/<h2[^>]*>([\s\S]*?)<\/h2>/.exec(part)?.[1] || '');
    if (!id || !name) return null;
    // The small square picture is the icon; the wide one before it is a banner.
    const icon = /src="(https:\/\/lh3\.googleusercontent\.com\/[^"]+=s\d+)"/.exec(part)?.[1] || '';
    const by = words(/<\/h2>[\s\S]{0,40}?<p[^>]*>(?:<svg[\s\S]*?<\/svg>)?\s*<span[^>]*>([^<]*)<\/span>/.exec(part)?.[1] || '');
    return { id, store: 'chrome', name, by, icon, link: STORES.chrome.url(id) };
  }).filter(Boolean);
}

// Names that start with what was typed come first, then names that hold it, each store in turn. The
// stores also send names that only sound alike: those are left out once one really matches, and
// always for a website, whose owner's own apps come first.
const plain = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export function rank(lists, q, host = '') {
  const said = host ? baseDomain(host).split('.')[0] : q;
  const want = plain(said);
  const each = said.split(/\s+/).map(plain).filter(Boolean);
  const near = ({ name, by }) => {
    const n = plain(name);
    if ((host && hostIn(by) === host.replace(/^www\./, '')) || n === want) return 0;
    return n.startsWith(want) ? 1 : each.every((w) => n.includes(w)) ? 2 : 3;
  };
  const all = lists.flatMap((list) => list.slice(0, EACH).map((x, at) => ({ x, at, near: near(x) })));
  const real = all.some((r) => r.near < 3) || host;
  const seen = new Set();
  return all.filter((r) => !real || r.near < 3).sort((a, b) => a.near - b.near || a.at - b.at)
    .map(({ x }) => x).filter((x) => !seen.has(x.id) && seen.add(x.id)).slice(0, MOST);
}

// A website, typed or pasted: "cool-desk.com", "https://www.cool-desk.com/pricing".
export function hostIn(text) {
  const t = String(text || '').trim().toLowerCase();
  const host = t.replace(/^https?:\/\//, '').replace(/[/?#:].*$/, '');
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host) && host.length <= 253 ? host : '';
}
const STORE_LINK = /(?:apps|itunes|testflight)\.apple\.com|addons\.mozilla\.org|microsoftedge\.microsoft\.com|chromewebstore\.google\.com|chrome\.google\.com\/webstore|^[a-p]{32}$/i;

export function createStoreSearch({ cache, fetchImpl = fetch }) {
  async function ask(url, what, as = 'json') {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(WAIT) });
    if (!res.ok) throw new Error(`${what} returned HTTP ${res.status}.`);
    return res[as]();
  }
  const apple = async (q, country) => parseAppStoreSearch(await ask(`https://itunes.apple.com/search?${new URLSearchParams({ term: q, entity: 'software', limit: EACH, country })}`, 'The App Store'), country);
  const STORE = {
    appstore: async (q, country) => { const here = await apple(q, country); return here.length || country === 'us' ? here : apple(q, 'us'); },
    chrome: async (q) => parseChromeSearch(await ask(`https://chromewebstore.google.com/search/${encodeURIComponent(q)}?hl=en`, 'The Chrome Web Store', 'text')),
    firefox: async (q) => parseFirefoxSearch(await ask(`https://addons.mozilla.org/api/v5/addons/search/?${new URLSearchParams({ q, page_size: EACH, type: 'extension' })}`, 'Firefox Add-ons')),
  };

  async function byName(q, country, host) {
    const names = Object.keys(STORE);
    const got = await Promise.allSettled(names.map((s) => cache.wrap(`find:${s}:${country}:${q.toLowerCase()}`, 60 * 60_000, false, () => STORE[s](q, country))));
    return { apps: rank(got.map((g) => g.value || []), q, host), missed: names.filter((_, i) => got[i].status === 'rejected').map((s) => STORES[s].label) };
  }

  async function byLink(text) {
    const { store, ref, country } = parseExtensionInput(text);
    const found = await fetchStoreListing(store, ref, fetchImpl, { country });
    const id = store === 'firefox' ? `firefox-${found.amoId}` : store === 'appstore' ? `ios-${ref}` : ref;
    return { apps: [{ id, store, name: found.title || id, by: '', icon: found.icon, link: STORES[store].url(store === 'firefox' ? ref : id, country) }], missed: [] };
  }

  // What's typed → apps to add, the stores that didn't answer, and the website it may be.
  return async function find(text, { country = 'us' } = {}) {
    const q = String(text || '').trim().slice(0, 300);
    if (STORE_LINK.test(q)) return { ...(await byLink(q)), host: '' };
    const host = hostIn(q);
    if (host && /^https?:|\//.test(q)) return { apps: [], missed: [], host };
    if (q.length < 2) return { apps: [], missed: [], host: '' };
    return { ...(await byName(q.slice(0, 80), /^[a-z]{2}$/.test(country) ? country : 'us', host)), host };
  };
}
