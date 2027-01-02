// The phone app's Connections: every service that needs one key or one sign-in, as the same
// shape, so one screen does them all. Each service's own module does the talking.
//
//   GET  /api/phone/connections          each service, whether it's connected, and your databases
//   GET  /api/phone/connections/<key>    one: your websites, and what each one is there; `more`: projects there that
//                                        aren't in Kauzl yet; `apps`: the same for a store, and `looking` while it's asked
//   POST /api/phone/connections/<key>    { values }: checks the key with the service, then saves it
//   POST /api/phone/connections/<key>/off
//   POST /api/phone/connections/<key>/match   { site, id }: '' is "not there". { site, ids } where a website can have several (`many`)
//   POST /api/phone/databases            { platform, kind, name, config, secret, sites }: read once, then saved.
//                                        kind 'supabase' is a project picked after signing in (supabase.mjs)
//   POST /api/phone/databases/remove     { id }
//   GET  /api/phone/accounts             your usernames elsewhere, and which of those Kauzl can read
//   POST /api/phone/accounts             { platform, handle }: '' takes it out

import { placed } from './host-links.mjs';
import { pagesHosts } from './cloudflare-pages.mjs';
import { netlifyHosts } from './netlify.mjs';
import { PROVIDERS } from './payment-providers.mjs';
import { PLATFORMS as PLACES } from './posts.mjs';
import { ValidationError } from './store.mjs';
import { vercelHosts } from './vercel.mjs';

const text = (v) => String(v ?? '').trim();
const POSTHOG = { us: 'https://us.posthog.com', eu: 'https://eu.posthog.com' };

// status → { source, who, error }, where source is '' (off), 'env' (set on the server) or how it was saved.
// choices → what a website can be there, with its addresses in `hosts` where a new one can be added from it; picked → site id → { ids, hand }.
function servicesOf({ store, env, vercel, netlify, pages, fly, plausible, posthog, cloudflare, bing, appStore, payments }) {
  const bySite = (found, ids) => Object.fromEntries(Object.entries(found).map(([id, m]) => [id, { ids: ids(m).filter(Boolean), hand: Boolean(m.manual) }]));
  const said = (s) => ({ source: s.tokenSource ?? s.keySource ?? s.source ?? '', who: s.login || '', error: s.lastError || s.error || '' });
  return {
    vercel: {
      name: 'Vercel', needs: ['token'],
      status: async () => said(await vercel.status()),
      save: (v) => vercel.saveToken(v.token, v.team), off: () => vercel.saveToken('', ''),
      choices: async (o) => (await vercel.projects(o)).map((p) => ({ id: p.id, name: p.name, hosts: vercelHosts(p) })),
      picked: async (sites) => bySite(await vercel.matches(sites), (m) => m.projectIds || []),
      match: (site, id) => vercel.setMatch(site, id ? [id] : []),
    },
    netlify: {
      name: 'Netlify', needs: ['token'],
      status: async () => said(await netlify.status()),
      save: (v) => netlify.saveToken(v.token), off: () => netlify.saveToken(''),
      choices: async (o) => (await netlify.sites(o)).map((s) => ({ id: s.id, name: s.name, hosts: netlifyHosts(s) })),
      picked: async (sites) => bySite(await netlify.matches(sites), (m) => m.siteIds || []),
      match: (site, id) => netlify.setMatch(site, id ? [id] : []),
    },
    cloudflarepages: {
      name: 'Cloudflare Pages', needs: ['token'],
      status: async () => said(await pages.status()),
      save: (v) => pages.saveToken(v.token), off: () => pages.saveToken(''),
      choices: async (o) => (await pages.projects(o)).map((p) => ({ id: p.id, name: p.name, hosts: pagesHosts(p) })),
      picked: async (sites) => bySite(await pages.matches(sites), (m) => m.projects || []),
      match: (site, id) => pages.setMatch(site, id ? [id] : []),
    },
    fly: {
      name: 'Fly.io', needs: ['token'],
      status: async () => said(await fly.status()),
      save: (v) => fly.saveToken(v.token), off: () => fly.saveToken(''),
      choices: async (o) => (await fly.apps(o)).map((a) => ({ id: a.name, name: a.name })),
      picked: async (sites) => bySite(await fly.matches(sites), (m) => m.apps || []),
      match: (site, id) => fly.setMatch(site, id ? [id] : []),
    },
    appstore: {
      name: 'App Store Connect', needs: ['key', 'keyId', 'issuerId', 'vendor'],
      status: async () => said(await appStore.status()),
      save: (v) => appStore.connect(v), off: () => appStore.disconnect(),
      apps: async () => { await appStore.freshen(); const s = await appStore.status(); return { apps: s.found, have: s.apps, looking: s.syncing }; },
    },
    bing: {
      name: 'Bing', needs: ['token'],
      // Its own status asks Bing for every site; the list only needs to know if there's a key.
      status: async () => { const s = (await store.get()).sources || {}; return { source: s.bingApiKey ? 'settings' : s.bingOAuth?.refreshToken ? 'oauth' : env.BING_WEBMASTER_KEY ? 'env' : '', who: '', error: '' }; },
      save: (v) => bing.saveKey(v.token), off: () => bing.saveKey(''),
      page: async () => {
        const s = await bing.status();
        if (s.error && !s.sites.length) throw new Error(s.error);
        return { choices: s.sites.map((x) => ({ id: x.url, name: x.url })), picked: Object.fromEntries(s.matches.map((m) => [m.siteId, { ids: [m.siteUrl].filter(Boolean), hand: m.manual }])) };
      },
      match: (site, id) => bing.setMatch(site, id), always: true, // it can't be told "not there"
    },
    plausible: {
      name: 'Plausible', needs: ['token'],
      status: async () => said(await plausible.status()),
      save: (v) => plausible.save({ key: v.token }), off: () => plausible.save({ key: '' }),
      choices: async (o) => (await plausible.sites(o)).map((s) => ({ id: s.domain, name: s.domain })),
      picked: async (sites) => bySite(await plausible.matches(sites), (m) => [m.siteId]),
      match: (site, id) => plausible.setMatch(site, id), always: true,
    },
    posthog: {
      name: 'PostHog', needs: ['token', 'project'],
      status: async () => { const s = await posthog.status(); return { ...said(s), source: s.projectId ? s.keySource : '' }; },
      save: (v) => posthog.save({ key: v.token, projectId: v.project, baseUrl: POSTHOG[v.region] || POSTHOG.us }), off: () => posthog.save({ key: '' }),
      choices: async (o) => (await posthog.sites(o)).map((s) => ({ id: s.host, name: s.host })),
      picked: async (sites) => bySite(await posthog.matches(sites), (m) => [m.siteId]),
      match: (site, id) => posthog.setMatch(site, id), always: true,
    },
    cloudflare: {
      name: 'Cloudflare', needs: ['token'],
      status: async () => said(await cloudflare.status()),
      save: (v) => cloudflare.save({ token: v.token }), off: () => cloudflare.save({ token: '' }),
      choices: async (o) => (await cloudflare.sites(o)).map((s) => ({ id: s.id, name: s.name })),
      picked: async (sites) => bySite(await cloudflare.matches(sites), (m) => [m.siteId]),
      match: (site, id) => cloudflare.setMatch(site, id),
    },
    // What each website sells there, in place of which project it is.
    ...Object.fromEntries(Object.entries(PROVIDERS).map(([key, p]) => [key, {
      name: p.name, needs: ['token'],
      status: async () => said(await payments.status(key)),
      save: (v) => payments.connect(key, v.token), off: () => payments.disconnect(key),
      page: () => payments.page(key),
      match: (site, ids) => payments.setMatch(key, site, ids), many: true,
    }])),
  };
}

export function createPhoneConnect({ store, connect, metrics, posts, env = {}, services = null, ...modules }) {
  const all = services || servicesOf({ store, env, ...modules });
  const own = async () => (await store.sites()).filter((s) => !s.demo);
  const the = (key) => { if (!Object.hasOwn(all, key)) throw new ValidationError('There’s no connection called that.'); return all[key]; };
  // Its error is part of the answer: a service that's down mustn't hide the others.
  const state = async (key) => {
    const s = await all[key].status().catch((err) => ({ source: '', who: '', error: err.message }));
    return { key, name: all[key].name, on: Boolean(s.source), fixed: s.source === 'env', who: s.who, error: s.source ? s.error : '', tap: Boolean(connect.available(key)) };
  };

  async function list() {
    const [services_, m] = await Promise.all([Promise.all(Object.keys(all).map(state)), metrics.status()]);
    return {
      services: services_,
      databases: m.dataSources.map((d) => ({ id: d.id, name: d.name, platform: d.platform, kind: m.platforms.find((p) => p.key === d.platform)?.label || d.kind, where: d.where, sites: d.siteIds })),
      platforms: m.platforms.map((p) => ({ key: p.key, name: p.label, note: p.note, tap: Boolean(connect.available(p.key)), help: p.help, fields: m.kinds[p.kind].fields, secret: m.kinds[p.kind].secret })),
    };
  }

  async function one(key, fresh = false) {
    const it = the(key);
    const now = await state(key);
    if (!now.on || (!it.choices && !it.page)) return { ...now, sites: null, choices: [], ...(now.on && it.apps ? await it.apps() : {}) };
    const sites = await own();
    let found;
    try {
      found = it.page ? await it.page() : { choices: await it.choices({ fresh }), picked: await it.picked(sites) };
    } catch (err) {
      return { ...now, error: err.message, sites: null, choices: [] };
    }
    const named = (id) => found.choices.find((c) => c.id === id)?.name || id;
    const usedBy = Object.fromEntries(Object.entries(found.picked).map(([id, m]) => [id, m.ids]));
    const more = placed(found.choices, sites, usedBy, (c) => c.hosts || []).filter((c) => c.host && !c.sites.length).map(({ id, name, host }) => ({ id, name, host }));
    return { ...now, always: Boolean(it.always), many: Boolean(it.many), looking: Boolean(found.looking), made: found.made || null, choices: found.choices.map(({ id, name }) => ({ id, name })), more, sites: sites.map((s) => ({ id: s.id, name: s.label || s.host, ids: found.picked[s.id]?.ids || [], as: (found.picked[s.id]?.ids || []).map(named) })) };
  }

  async function save(key, given = {}) {
    const it = the(key);
    const values = Object.fromEntries(Object.entries(given && typeof given === 'object' ? given : {}).map(([k, v]) => [k, text(v)]));
    // A blank key would mean "take it out" to the service's own module.
    if (it.needs.some((k) => !values[k])) throw new ValidationError('Fill in everything first.');
    await it.save(values);
    return one(key, true);
  }

  async function match(key, { site, id = '', ids = [id] } = {}) {
    const it = the(key);
    if (!it.match || !(await own()).some((s) => s.id === site)) throw new ValidationError('That website was removed.');
    const now = await one(key);
    const wanted = [ids].flat().map(text).filter(Boolean);
    if (wanted.length ? wanted.some((x) => !now.choices.some((c) => c.id === x)) || (wanted.length > 1 && !it.many) : it.always) throw new ValidationError(`Pick one ${it.name} has.`);
    await it.match(site, it.many ? wanted : wanted[0] || '');
    return one(key);
  }

  // Read once before it's kept, so "connected" is never only a guess.
  async function addDatabase({ platform, kind, name, config, secret, sites } = {}) {
    const it = (await metrics.status()).platforms.find((p) => p.key === platform);
    if (!it) throw new ValidationError('Pick a kind of database.');
    const input = { platform, kind, name: text(name) || it.label, config, secret, siteIds: Array.isArray(sites) ? sites : [] };
    const { tables } = await metrics.testDataSource(input);
    const { id } = await metrics.saveDataSource(input);
    return { id, tables: Array.isArray(tables) ? tables.length : null };
  }

  // The ones people asked for come first; the ones Kauzl reads by itself say so.
  async function accounts() {
    const { accounts: have, platforms, errors } = await posts.accountState();
    return { places: platforms.map((p) => ({ ...p, handle: have.find((a) => a.platform === p.key)?.handle || '', hint: PLACES[p.key].handle, error: errors[p.key] || '' })) };
  }
  // Another account on the same place, added on the web, stays.
  async function setAccount({ platform, handle } = {}) {
    if (!PLACES[platform]?.handle) throw new ValidationError('Pick where this username is from.');
    const { accounts: have } = await posts.accountState();
    const at = have.findIndex((a) => a.platform === platform);
    const next = have.filter((_, i) => i !== at);
    if (text(handle)) next.splice(at < 0 ? next.length : at, 0, { platform, handle: text(handle) });
    await posts.saveAccounts(next);
    return accounts();
  }

  return { accounts, setAccount, list, one, save, match, addDatabase, off: async (key) => { await the(key).off(); return one(key); }, removeDatabase: async (id) => metrics.removeDataSource(text(id)) };
}

export function phoneConnectRoutes({ phoneConnect: c }) {
  const KEY = '([a-z]+)';
  const at = (end) => new RegExp(`^/api/phone/connections/${KEY}${end}$`);
  return [
    ['GET', /^\/api\/phone\/connections$/, async () => c.list()],
    ['GET', at(''), async ({ match, query }) => c.one(match[1], query.has('fresh'))],
    ['POST', at(''), async ({ match, body }) => c.save(match[1], body?.values)],
    ['POST', at('/off'), async ({ match }) => c.off(match[1])],
    ['POST', at('/match'), async ({ match, body }) => c.match(match[1], body || {})],
    ['GET', /^\/api\/phone\/accounts$/, async () => c.accounts()],
    ['POST', /^\/api\/phone\/accounts$/, async ({ body }) => c.setAccount(body || {})],
    ['POST', /^\/api\/phone\/databases$/, async ({ body }) => c.addDatabase(body || {})],
    ['POST', /^\/api\/phone\/databases\/remove$/, async ({ body }) => c.removeDatabase(body?.id)],
  ];
}
