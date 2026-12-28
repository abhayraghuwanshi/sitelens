// What a store listing is, from its ID alone: an App Store app is `ios-<Apple ID>`,
// anything else is a browser extension (see server/cws.mjs).
export const isApp = (id) => /^ios-\d+$/.test(String(id || ''));

// What installs of these listings are called: a site can have an app, an extension, or both.
export function installsLabel(ids = []) {
  const apps = ids.filter(isApp).length;
  if (!apps) return 'Extension installs';
  return apps === ids.length ? 'App Store downloads' : 'Store installs';
}
