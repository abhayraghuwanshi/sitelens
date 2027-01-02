import { githubStatus } from './github.mjs';
import { idList } from './host-links.mjs';
import { VISITS_FROM } from './visits.mjs';

// How often each source syncs in the background (the timers in calendar-store,
// bing, github-sync, cws and firebase), so Sources can say when it runs next.
const MIN = 60_000;
export const SYNC_EVERY = { analytics: 30 * MIN, search: 30 * MIN, bing: 12 * 60 * MIN, github: 60 * MIN, extensions: 6 * 60 * MIN, firebase: 30 * MIN };

export function createTimelineSources({ store, history, auth, github, githubSource, firebase, vercel, bing, fly = null, netlify = null, pages = null, payments = null }) {
  return async function automaticJobs(siteId) {
    const site = await store.site(siteId);
    if (!site || site.demo) return [];
    const state = await store.get();
    const products = (state.products || []).filter((product) => product.siteId === siteId);
    const repos = [...new Set(products.flatMap((product) => product.repos || []))];
    const extIds = new Set(products.flatMap((product) => product.extensionIds || []));
    const tracked = (state.extensions || []).filter((extension) => extIds.has(extension.id));
    const edit = `#/account?tab=sites&edit=${encodeURIComponent(siteId)}`;
    const rows = [];
    const signIn = site.propertyId || site.searchSite ? await auth.status() : null;
    const googleState = signIn && (!signIn.connected || signIn.expired || signIn.broken) ? 'Needs Google sign-in' : '';
    const sync = signIn ? history.status().sites.find((row) => row.site === siteId) : null;

    if (site.propertyId) rows.push({
      id: 'analytics', label: 'Google Analytics', output: 'Visits, and the days that were busier or quieter than usual',
      status: googleState || (sync?.error ? 'Sync needs attention' : sync?.ga_at ? 'Synced' : 'Waiting for first sync'),
      lastSync: sync?.ga_at, settings: googleState ? '#/account?i=google' : `${edit}&part=analytics`, timeline: { m: 'sessions' },
    });
    const via = site.propertyId ? null : await history.via?.(site);
    const kept = via && history.status().sites.find((row) => row.site === siteId);
    if (via) rows.push({
      id: via.key, label: VISITS_FROM[via.key], output: 'Visits, and the days that were busier or quieter than usual',
      status: kept?.error ? 'Sync needs attention' : kept?.ga_at ? 'Synced' : 'Waiting for first sync',
      lastSync: kept?.ga_at, settings: `#/account?i=${via.key}`, timeline: { m: 'sessions' },
    });
    if (site.searchSite) rows.push({
      id: 'search', label: 'Google Search Console', output: 'Clicks from Google, and the searches behind them',
      status: googleState || (sync?.sc_at ? 'Synced' : 'Waiting for first sync'),
      lastSync: sync?.sc_at, settings: googleState ? '#/account?i=google' : `${edit}&part=analytics`, timeline: { by: 'query' },
    });

    const bingStatus = await bing?.timelineStatus(site);
    if (bingStatus) rows.push({
      id: 'bing', label: 'Bing Webmaster Tools', output: 'Clicks from Bing, and how often you showed up there',
      status: bingStatus.status, lastReported: bingStatus.lastReported, settings: '#/account?i=bing',
      timeline: bingStatus.siteUrl ? { by: 'query', f: 'bing' } : null,
    });

    const githubConnected = Boolean(githubSource(state.sources));
    if (githubConnected || repos.length) {
      const status = github.status();
      const lastSync = status.lastRun || (github.hasDb() ? githubStatus(github.dbPath).lastSync : null);
      rows.push({
        id: 'github', label: 'GitHub', output: repos.length ? 'Stars, releases, issues and pull requests' : 'Link a repository and its stars, releases and issues come in',
        status: !githubConnected ? 'Needs GitHub connection' : status.running ? 'Syncing' : status.lastError ? 'Sync needs attention' : !repos.length ? 'Link a repository' : lastSync ? 'Synced' : 'Waiting for first sync',
        lastSync: typeof lastSync === 'string' ? Date.parse(lastSync) || null : lastSync, settings: githubConnected ? `${edit}&part=code` : '#/account?i=github', timeline: repos.length ? {} : null,
      });
    }
    if (extIds.size) {
      const lastSync = Math.max(0, ...tracked.map(({ checkedAt }) => checkedAt || 0));
      rows.push({
        id: 'extensions', label: 'Stores', output: 'Installs, new versions, ratings and reviews',
        status: tracked.length < extIds.size ? 'Check linked listings' : lastSync ? 'Synced' : 'Waiting for first sync',
        lastSync, settings: `${edit}&part=distribution`, timeline: {},
      });
    }
    if (state.firebase?.links?.[siteId]) {
      const status = await firebase.status();
      const link = status.links.find((item) => item.siteId === siteId);
      rows.push({
        id: 'firebase', label: 'Firebase App Hosting', output: 'Each deploy, on the day it ships',
        status: link?.error ? 'Sync needs attention' : status.syncing ? 'Syncing' : link?.lastSync ? 'Synced' : 'Waiting for first sync',
        lastSync: link?.lastSync, settings: `${edit}&part=hosting`, timeline: {},
      });
    }
    if (idList(state.vercel?.projectMap?.[siteId]).length) {
      const status = await vercel.status();
      rows.push({
        id: 'vercel', label: 'Vercel', output: 'Each deploy, failed ones too',
        status: !status.tokenSource ? 'Needs Vercel connection' : status.lastError ? 'Connection needs attention' : 'On',
        settings: status.tokenSource ? `${edit}&part=hosting` : '#/account?i=vercel', timeline: {},
      });
    }
    if (fly && (await fly.status()).tokenSource) {
      const matched = await fly.matches([site]).catch(() => ({}));
      if (matched[siteId]?.app) {
        const status = await fly.status();
        rows.push({
          id: 'fly', label: 'Fly.io', output: `Each release of ${matched[siteId].apps.join(' and ')}`,
          status: status.lastError ? 'Connection needs attention' : 'On',
          settings: '#/account?i=fly', timeline: {},
        });
      }
    }
    if (netlify && (await netlify.status()).tokenSource) {
      const matched = await netlify.matches([site]).catch(() => ({}));
      if (matched[siteId]?.siteId) {
        const status = await netlify.status();
        rows.push({
          id: 'netlify', label: 'Netlify', output: 'Each deploy, failed ones too',
          status: status.lastError ? 'Connection needs attention' : 'On',
          settings: '#/account?i=netlify', timeline: {},
        });
      }
    }
    if (pages && (await pages.status()).tokenSource) {
      const matched = await pages.matches([site]).catch(() => ({}));
      if (matched[siteId]?.projects?.length) rows.push({
        id: 'cloudflarepages', label: 'Cloudflare Pages', output: 'Each deploy, failed ones too',
        status: (await pages.status()).lastError ? 'Connection needs attention' : 'On',
        settings: '#/account?i=cloudflarepages', timeline: {},
      });
    }
    for (const p of await payments?.sources(siteId) || []) rows.push({
      id: p.key, label: p.name, output: 'What people paid you each day, less what you gave back',
      status: p.error ? 'Sync needs attention' : p.syncing ? 'Syncing' : 'Synced', lastSync: p.syncedAt,
      settings: `#/account?i=${p.key}`, timeline: { by: 'job' }, every: payments.every,
    });
    // Yours, not one site's: what you post is matched to a product by its link.
    const accounts = state.posts?.accounts || [];
    if (accounts.length) rows.push({
      id: 'posts', brand: accounts[0].platform, label: 'Your accounts', output: 'What you post, and what people say under it',
      status: 'On', settings: `#/site/${encodeURIComponent(siteId)}/traffic?add=accounts`, timeline: null,
    });
    // vercel, fly, netlify, Cloudflare Pages and your accounts have no timer here (every: null).
    return rows.map((row) => ({ ...row, every: row.every ?? SYNC_EVERY[row.id] ?? null }));
  };
}
