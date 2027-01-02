// What Settings says about an app, and small rules for adding one.

// "cool-desk.com, Chrome Web Store"
export const partsOf = (app) => [app.host, ...new Set(app.stores.map((s) => s.store)), app.repos.length ? 'GitHub' : ''].filter(Boolean).join(', ');

export const iconOfApp = (app) => app.stores.find((s) => s.icon)?.icon || '';

// The App Store to look in: this phone's country. Apple's own list has no "en" or "419" stores.
export function country(languages = navigator.languages || [navigator.language]) {
  for (const l of languages) { const region = /[-_]([a-z]{2})\b/i.exec(l || '')?.[1]; if (region) return region.toLowerCase(); }
  return 'us';
}

const plain = (text) => String(text || '').toLowerCase().replace(/^www\./, '').replace(/\.[a-z.]+$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
// Which of your apps this one is a part of, when the names give it away: "New Tab by Cooldesk" and
// cool-desk.com. A website can only join an app that has none.
export const canJoin = (apps, thing) => (thing.host ? apps.filter((a) => !a.site) : apps);
export function belongsTo(apps, thing) {
  const it = plain(thing.host || thing.name);
  const by = plain(thing.by);
  const hit = canJoin(apps, thing).filter((a) => [plain(a.name), plain(a.host)].some((n) => n.length > 3 && (it.includes(n) || n === by || (thing.host && n.includes(it)))));
  return hit.length === 1 ? hit[0].key : '';
}

// What comes next, once it's added.
export function nextOf(app, downloads) {
  if (app.property) return 'Its visits are on their way. The first ones can take a few minutes.';
  if (app.site) return 'Connect Google Analytics to see who visits.';
  if (downloads && app.stores.some((s) => s.store === 'App Store')) return 'Its downloads are on their way. A year of them takes a minute or two.';
  if (app.stores.some((s) => s.store === 'App Store')) return 'Kauzl checks its rating every day. Downloads need a key from App Store Connect, which you add in Settings, under More connections.';
  if (!app.stores.length && app.repos.length) return 'Its stars and releases show up here as they happen.';
  return 'Kauzl checks its users and rating every day.';
}

// What removing an app takes with it.
export const lostWith = (app) => (app.site || app.stores.length ? 'The numbers Kauzl saved for it are deleted for good. Google and the stores keep theirs.' : 'It leaves your list. Nothing changes on GitHub.');

export const stars = (n) => (n ? `${n.toLocaleString('en-US')} ${n === 1 ? 'star' : 'stars'}` : '');
export const visits = (n) => (n ? `${n.toLocaleString('en-US')} ${n === 1 ? 'visit' : 'visits'} in 28 days` : 'No visits counted yet');
