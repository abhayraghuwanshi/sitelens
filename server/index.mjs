// Kauzl server: JSON API + the built web app, bound to 127.0.0.1.

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSiteIcons } from './site-icon.mjs';
import { createStore, publicSite, ValidationError, normalizeLeaveOut } from './store.mjs';
import { createAuth, AuthError } from './auth.mjs';
import { createBigQuery, BigQueryError } from './bigquery.mjs';
import { createEngines, EngineError } from './engines.mjs';
import { listAccountSummaries, listDataStreams, GaApiError } from '../shared/sitelens/ga4.js';
import { listSearchSites } from '../shared/sitelens/gsc.js';
import { githubLastWords, githubOverview, githubRepo, githubRepoList, githubRepoSeries, githubStarDays, githubStatus, HISTORY_RANGES, historyRange, SourceError } from './github.mjs';
import { periodBefore, repoStories, repoStory } from './github-story.mjs';
import { createExtensionTracker, extensionView, STORES } from './cws.mjs';
import { storeStory } from './store-story.mjs';
import { listingAnalytics, listingInstallDays, findListingProperty, listProperties } from './cws-ga.mjs';
import { createAppStore, appStoreRoutes } from './app-store.mjs';
import { isApp } from '../shared/stores.js';
import { createCache, openCacheDb, requestContext } from './cache.mjs';
import { inZone, localDay } from './day.mjs';
import { createGitHubSync } from './github-sync.mjs';
import { createTimelineJobs, timelineJobRoutes } from './timeline-jobs.mjs';
import { createTimelineSources } from './timeline-sources.mjs';
import { fetchDemand, demoDemand, defaultGroups, normalizeGroups } from './search-demand.mjs';
import { fetchTopics, demoTopics } from './search-topics.mjs';
import { fetchDayTrends, fetchQueryTrend, fetchPageSearches } from './day-trends.mjs';
import { createAnnotations, annotationRoutes } from './annotations.mjs';
import { detectMcpClients } from './mcp-clients.mjs';
import { TOOLS as MCP_TOOLS, PROMPTS as MCP_PROMPTS } from './mcp.mjs';
import { createFunnelSuggest, funnelSuggestRoutes, linkedRepos, siteRepos } from './funnel-suggest.mjs';
import { createArticles, articleRoutes } from './articles.mjs';
import { createArticleEditor, articleEditorRoutes } from './article-editor.mjs';
import { productRoutes, createProducts } from './products.mjs';
import { createJourney, journeyRoutes } from './journey.mjs';
import { createOutcomes, outcomeRoutes } from './outcomes.mjs';
import { createHosting, hostingRoutes } from './hosting.mjs';
import { createCampaigns, createAdSpend, createAdDays, campaignRoutes } from './campaigns.mjs';
import { createProductSetup, productSetupRoutes } from './product-setup.mjs';
import { createPosts, postRoutes } from './posts.mjs';
import { createBing, bingRoutes } from './bing.mjs';
import { createVitals, vitalsRoutes } from './vitals.mjs';
import { createAlerts, alertRoutes } from './alerts.mjs';
import { createVercel, vercelRoutes } from './vercel.mjs';
import { createCloudflareAnalytics, cloudflareRoutes } from './cloudflare-analytics.mjs';
import { createPlausible, plausibleRoutes } from './plausible.mjs';
import { createPostHog, posthogRoutes } from './posthog.mjs';
import { createFly, flyRoutes } from './fly.mjs';
import { createNetlify, netlifyRoutes } from './netlify.mjs';
import { cloudflarePagesRoutes, createCloudflarePages } from './cloudflare-pages.mjs';
import { createPayments, paymentRoutes } from './payments.mjs';
import { createMentions, mentionRoutes } from './mentions.mjs';
import { createFirebase, firebaseRoutes } from './firebase.mjs';
import { createAiSearch, aiSearchRoutes, ENGINES, ENGINE_ON } from './ai-search.mjs';
import { addDays, createCalendar, calendarRoutes } from './calendar.mjs';
import { storyRoutes, createStory } from './story.mjs';
import { createTodos, todoRoutes } from './todos.mjs';
import { createTodoContext } from './todo-context.mjs';
import { nextStepRoutes } from './next-steps.mjs';
import { createSearchHub, searchHubRoutes } from './search-hub.mjs';
import { createSiteHealth, siteHealthRoutes } from './site-health.mjs';
import { createPageReview, pageReviewRoutes } from './page-review.mjs';
import { createPageEvents, pageEventRoutes } from './page-events.mjs';
import { createDiagnose, diagnoseRoutes } from './diagnose.mjs';
import { createRedditCycles, redditCycleRoutes } from './reddit-cycles.mjs';
import { createPageJourney, pageJourneyRoutes } from './page-journey.mjs';
import { createCalendarStore } from './calendar-store.mjs';
import { createFeed, feedRoutes } from './feed.mjs';
import { createCosts } from './feed-money.mjs';
import { createLinks, linkRoutes } from './links.mjs';
import { setHomeRepo, showsOnHome } from './home-repos.mjs';
import { createPhone, phoneRoutes } from './phone.mjs';
import { createPhoneLens } from './phone-lens.mjs';
import { createVisits } from './visits.mjs';
import { createPhoneTrend, phoneTrendRoutes } from './phone-trend.mjs';
import { createPhoneNews, phoneNewsRoutes } from './phone-news.mjs';
import { createPhonePublic } from './phone-public.mjs';
import { createPhoneHome, phoneHomeRoutes } from './phone-home.mjs';
import { createUptime } from './phone-home-uptime.mjs';
import { createPhoneConnect, phoneConnectRoutes } from './phone-connect.mjs';
import { createPhoneSetup, phoneSetupRoutes } from './phone-setup.mjs';
import { createStoreSearch } from './store-search.mjs';
import { createPhoneDoor, phoneCode, phoneKey, phoneLinks } from './phone-door.mjs';
import { createAnalyst, analystRoutes } from './claude-analyst.mjs';
import { createCustomMetrics, customMetricRoutes } from './custom-metrics.mjs';
import { createDatabases, databaseRoutes } from './databases.mjs';
import { createSupabase, supabaseRoutes } from './supabase.mjs';
import { CAN_LINK, createConnect, githubAccessToken } from './connect.mjs';
import { createSiteConfig, siteConfigRoutes, searchGroups } from './site-config.mjs';

// How old a stored Google answer may be and still show while a fresh one loads.
const STALE_FOR = 24 * 3_600_000;
const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const DIST = join(ROOT, 'web/dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const LINKING = new RegExp(`^/auth/(${CAN_LINK.join('|')})(/callback)?$`);

export function createApp({ store = createStore(), port = 4318, env = process.env, fetchImpl = fetch } = {}) {
  const auth = createAuth({ store, port, env, fetchImpl });
  const bigquery = createBigQuery({ getToken: () => auth.token(), fetchImpl });
  // Google answers kept on disk, so a restart (or a stale entry) answers at once.
  const cacheDb = openCacheDb(join(store.dir, 'cache.db'));
  const dataTag = createHash('sha256').update(`kauzl-phone:${resolve(store.dir)}`).digest('hex').slice(0, 24);
  const engines = createEngines({ auth, bigquery, cacheDb });
  const appUrl = env.STUDIO_APP_URL || '/';
  // Hosted (server/hosted.mjs): one app per signed-in user behind a gateway,
  // answering to the public host, with the desktop-only routes switched off.
  const hosted = env.STUDIO_HOSTED === '1';
  const hosts = ['127.0.0.1', 'localhost', '[::1]', ...(env.STUDIO_HOST ? [env.STUDIO_HOST] : [])];
  const extensions = createExtensionTracker({ store, fetchImpl });
  const appStore = createAppStore({ store, fetchImpl });
  const siteIcons = createSiteIcons({ fetchImpl });
  const sourceCache = createCache({ db: cacheDb, name: 'sources', staleFor: STALE_FOR });

  // The GA4 property Chrome Web Store created for this extension: a saved link,
  // else auto-detected (Google names it after the extension ID) and saved.
  async function listingProperty(id) {
    const ext = (await extensions.list()).find((e) => e.id === id);
    if (!ext) throw new SourceError('Unknown extension.', { kind: 'notfound' });
    if (ext.gaPropertyId) return ext.gaPropertyId;
    const token = await auth.installsToken();
    const { mode, email = '', installs } = await auth.status();
    const properties = await sourceCache.wrap(`ga:properties:${installs?.email || email}`, 30 * 60_000, false, () => listProperties(token));
    const match = findListingProperty(properties, id);
    if (!match) {
      // A service account is never on that property, so it can't tell whether there is one.
      if (mode === 'service' && !installs) throw new SourceError('Google only shares this extension’s installs with your own account.', { kind: 'permission' });
      throw new SourceError('No GA4 property for this extension’s store listing.', {
        kind: 'needs-listing-ga',
        hint: 'Turn it on in the Chrome Web Store Developer Dashboard → your item → Store listing → Google Analytics. Google creates a property named after the extension ID; data starts from that day.',
      });
    }
    await store.update((s) => {
      const e = (s.extensions || []).find((x) => x.id === id);
      if (e) e.gaPropertyId = match.id;
    });
    return match.id;
  }

  async function listingNumbers(id, range, fresh) {
    const propertyId = await listingProperty(id);
    return sourceCache.wrap(`listing:${propertyId}:${range.key}:${range.end}`, 10 * 60_000, fresh, async () =>
      ({ range, ...(await listingAnalytics({ token: await auth.installsToken(), propertyId, range })) }));
  }

  // Installs per day of one listing: App Store downloads from Apple's reports (null
  // where a day isn't in yet), an extension's from its store-listing property.
  async function installDays(id, dates) {
    if (isApp(id)) return appStore.installDays(id, dates);
    const propertyId = await listingProperty(id);
    return listingInstallDays({ token: await auth.installsToken(), propertyId, range: { start: dates[0], end: dates.at(-1), dates } });
  }

  // GitHub stats are Studio's own: a token (Settings, "Connect GitHub", else
  // GITHUB_TOKEN in .env) synced hourly into .data/github.db.
  let githubRefresh = null;
  async function githubToken() {
    const { sources } = await store.get();
    if (sources?.githubToken) return sources.githubToken;
    if (sources?.githubOAuth) {
      githubRefresh ||= githubAccessToken({ store, env, fetchImpl }).finally(() => {
        githubRefresh = null;
      });
      return githubRefresh;
    }
    return env.GITHUB_TOKEN || '';
  }
  const githubSource = (sources) => (sources?.githubToken ? 'settings' : sources?.githubOAuth ? 'oauth' : env.GITHUB_TOKEN ? 'env' : '');
  const vercel = createVercel({ store, env, cacheDb, fetchImpl });
  const plausible = createPlausible({ store, env, cacheDb, fetchImpl });
  const posthog = createPostHog({ store, env, cacheDb, fetchImpl });
  const cloudflareAnalytics = createCloudflareAnalytics({ store, env, cacheDb, fetchImpl });
  const fly = createFly({ store, env, cacheDb, fetchImpl });
  const netlify = createNetlify({ store, env, cacheDb, fetchImpl });
  const pages = createCloudflarePages({ store, cacheDb, fetchImpl });
  const payments = createPayments({ store, fetchImpl });
  // Which repos belong to a site: the same rule Articles and Funnels use (picked
  // for its product, its Vercel project's repo, or homepage set to the site). Cached so the tab stays quick; a changed link list misses.
  const siteRepoCache = new Map(); // site id → { at, linked, value }
  async function siteRepoScope(site) {
    const linked = await linkedRepos({ store, site, vercel });
    const hit = siteRepoCache.get(site.id);
    if (hit && hit.linked === linked.join() && Date.now() - hit.at < 10 * 60_000) return hit.value;
    const token = await githubToken();
    let value;
    if (!token) value = { siteId: site.id, host: site.host || '', repos: linked, note: linked.length ? '' : 'Add a GitHub token in Settings → GitHub to find this site’s repos.' };
    else {
      try {
        value = { siteId: site.id, host: site.host || '', repos: (await siteRepos({ store, site, token, vercel, fetchImpl })).map((r) => r.name), note: '' };
      } catch (err) {
        return { siteId: site.id, host: site.host || '', repos: linked, note: `Couldn’t list your GitHub repos: ${err.message}` };
      }
    }
    siteRepoCache.set(site.id, { at: Date.now(), linked: linked.join(), value });
    return value;
  }
  // From what's saved or already looked up, so the first screen never waits on GitHub.
  function siteSections(site, products, saved) {
    const own = products.filter((p) => p.siteId === site.id);
    // Repos matched by their homepage are looked up behind the scenes, for the next load.
    if (!site.demo && !siteRepoCache.has(site.id)) siteRepoScope(site).catch(() => {});
    return {
      github: own.some((p) => p.repos?.length) || Boolean(siteRepoCache.get(site.id)?.value.repos.length),
      extensions: own.some((p) => p.extensionIds?.length),
      hosting: hosting.known(site),
      databases: databases.known(site, saved),
    };
  }
  const github = createGitHubSync({ dbPath: join(store.dir, 'github.db'), getToken: githubToken, fetchImpl });
  const funnelSuggest = createFunnelSuggest({ store, engines, getToken: githubToken, vercel, fetchImpl });
  const articles = createArticles({ auth, store, getToken: githubToken, vercel, cacheDb, fetchImpl });
  const annotations = createAnnotations({ store, githubDbPath: () => (github.hasDb() ? github.dbPath : null), extensions });
  // What each site's product put out in a period and the day before: its posts, its repos' releases, its apps' versions.
  async function putOut(siteIds, range) {
    const products = (await store.get()).products || [];
    return new Map(await Promise.all(siteIds.map(async (id) => {
      const own = products.filter((p) => p.siteId === id);
      const scopes = [`site:${id}`, ...own.flatMap((p) => [...(p.repos || []).map((r) => `repo:${r}`), ...(p.extensionIds || []).map((e) => `ext:${e}`)])];
      return [id, await annotations.list({ from: addDays(range.start, -1), to: range.end, scopes })];
    })));
  }
  const editor = createArticleEditor({ auth, store, articles, annotations, getToken: githubToken, env, fetchImpl });
  const vitals = createVitals({ dbPath: join(store.dir, 'vitals.db'), store, env, getToken: () => auth.token(), bigquery, fetchImpl, deployedAt: () => newestDeploys() });
  const siteConfig = createSiteConfig({ dir: join(store.dir, 'config'), cacheDb, repos: async (site) => (await siteRepoScope(site)).repos, getToken: githubToken, fetchImpl });
  const mentions = createMentions({ dbPath: join(store.dir, 'mentions.db'), store, env, siteConfig, fetchImpl });
  const alerts = createAlerts({ store, engines, github, extensions, auth, listingProperty, appStore, mentions, siteConfig, plausible, posthog, cloudflare: cloudflareAnalytics, databases: { check: () => databases.check() }, hosting: { check: () => hosting.check() }, fetchImpl });
  annotations.registerSource('vercel', (q) => vercel.annotations(q));
  annotations.registerSource('fly', (q) => fly.annotations(q));
  annotations.registerSource('netlify', (q) => netlify.annotations(q));
  annotations.registerSource('cloudflarepages', (q) => pages.annotations(q));
  annotations.registerSource('mentions', (q) => mentions.annotations(q));
  const firebase = createFirebase({ dbPath: join(store.dir, 'firebase.db'), store, getToken: () => auth.token(), bigquery, fetchImpl });
  annotations.registerSource('firebase', (q) => firebase.annotations(q));
  const products = createProducts({ store, auth, extensions, listingProperty, appStore, githubDb });
  const bing = createBing({ dbPath: join(store.dir, 'bing.db'), store, env, fetchImpl });
  const searchHub = createSearchHub({ engines, bing, auth, fetchImpl });
  const journey = createJourney({ store, products, vitals, firebase, mentions, annotations, auth, bing, fetchImpl });
  const hosting = createHosting({ store, vercel, netlify, pages, fly, firebase, env });
  const outcomes = createOutcomes({ store, products, auth, listingProperty, installDays, hosting, githubDbPath: () => (github.hasDb() ? github.dbPath : null), siteConfig, cacheDb });
  const campaigns = createCampaigns({ auth, siteConfig, store });
  const adDays = createAdDays({ auth, store });
  const adSpend = createAdSpend({ store, onChange: (site) => { campaigns.forget(site); adDays.forget(site); } });
  // Setting a page's next goal moves its to-do on (todos is created below).
  const pageReview = createPageReview({ articles, bing, store, outcomes, cacheDb, onGoalSet: (e) => todos.carryGoal(e) });
  const siteHealth = createSiteHealth({ pageReview, hub: searchHub, vitals });
  const pageJourney = createPageJourney({ engines, outcomes, store, auth, cacheDb });
  const setup = createProductSetup({ products, store, firebase, vercel, netlify, fly, pages, journey, mentions, outcomes });
  const history = createCalendarStore({ dbPath: join(store.dir, 'calendar.db'), store, auth, visits: createVisits({ plausible, posthog, cloudflare: cloudflareAnalytics }) });
  const posts = createPosts({ dbPath: join(store.dir, 'posts.db'), store, mentions, auth, history, cacheDb, fetchImpl });
  annotations.registerSource('posts', (q) => posts.annotations(q));
  const aiSearch = createAiSearch({ dbPath: join(store.dir, 'ai-search.db'), store, auth, firebase, siteConfig, env });
  // Hosted, the analyst's calls to this app stay in-process: over the network
  // they would reach the gateway, which knows no session for them.
  const analyst = createAnalyst({ store, annotations, baseUrl: `http://127.0.0.1:${port}`, env, fetchImpl: hosted ? (url, init) => selfFetch(handle, url, init) : fetchImpl });
  // Reddit posts planned by Claude, posted by you, measured in Reddit and GA4.
  const redditCycles = createRedditCycles({ dbPath: join(store.dir, 'reddit-cycles.db'), store, auth, mentions, posts, baseUrl: `http://127.0.0.1:${port}`, env, fetchImpl, mcpFetch: hosted ? (url, init) => selfFetch(handle, url, init) : fetchImpl });
  const customMetrics = createCustomMetrics({ store, siteConfig, env, fetchImpl, hosted });
  const databases = createDatabases({ store, metrics: customMetrics, env, fetchImpl, hosted });
  const automaticJobs = createTimelineSources({ store, history, auth, github, githubSource, firebase, vercel, bing, fly, plausible, netlify, pages, payments });
  const timelineJobs = createTimelineJobs({ store, github, metrics: customMetrics, automaticJobs, fetchImpl,
    // Your repos to pick from, the site's own first.
    repos: async (siteId) => {
      const all = github.hasDb() ? githubRepoList(github.dbPath).map((r) => r.name) : [];
      const own = (await siteRepoScope(await store.site(siteId))).repos.filter((name) => all.includes(name));
      return [...own, ...all.filter((name) => !own.includes(name))];
    } });
  // What people paid you counts like the numbers you add yourself.
  const moneyAnd = (own, paid) => async (of) => (await Promise.all([own(of), paid(of)])).flat();
  const ownNumbers = moneyAnd(timelineJobs.forFeed, payments.numbers);
  // Where to add or remove repos on GitHub.
  const githubReposUrl = () => (connect.available('github') ? `https://github.com/apps/${encodeURIComponent(env.GITHUB_APP_SLUG)}/installations/new` : '');
  const connect = createConnect({ store, env, fetchImpl, baseUrl: env.STUDIO_HOST ? `https://${env.STUDIO_HOST}` : `http://127.0.0.1:${port}` });
  const supabase = createSupabase({ store, metrics: customMetrics, connect, env, fetchImpl });
  const calendar = createCalendar({ store, ignoredMentions: mentions.ignored, history, annotations, extensions, githubDbPath: () => (github.hasDb() ? github.dbPath : null), adDays, goalDays: outcomes.goalDays, customMetrics, citationDays: aiSearch.citationDays, jobSeries: moneyAnd(timelineJobs.series, payments.series), bingDays: bing.timelineDays });
  // Calendar days are local, so the story's "today" is too.
  const phone = createPhone({ calendar, history, engines, store, customMetrics, numbers: ownNumbers, open: createPhonePublic({ store, calendar, githubDbPath: () => (github.hasDb() ? github.dbPath : null) }) });
  const trends = createPhoneTrend({ phone, calendar });
  const links = createLinks({ store, auth, cache: createCache({ db: cacheDb, name: 'links', staleFor: cacheDb ? STALE_FOR : 0 }) });
  // Host → when its newest deploy of the last two days went live.
  async function newestDeploys() {
    const day = (back) => localDay(Date.now() - back * 86_400_000);
    const [{ events }, sites] = await Promise.all([calendar.events({ site: 'all', from: day(2), to: day(0) }), store.sites()]);
    const out = new Map();
    for (const e of events.filter((x) => x.kind === 'deploy' && x.at)) {
      const host = sites.find((s) => `site:${s.id}` === e.scope)?.host?.toLowerCase();
      if (host) out.set(host, Math.max(out.get(host) || 0, e.at));
    }
    return out;
  }
  const feed = createFeed({ sales: appStore.sales, costs: createCosts({ hosting, databases }), numbers: ownNumbers, loose: payments.loose, warnings: () => alerts.warnings(), links, posts, store, products, extensions, calendar, outcomes, githubDbPath: () => (github.hasDb() ? github.dbPath : null) });
  const phoneNews = createPhoneNews({ feed, calendar, store });
  const phoneHome = createPhoneHome({ feed, calendar, store, products, metrics: customMetrics, history, uptime: createUptime({ dbPath: () => vitals.dbPath }), registeredOn: journey.registeredOn, posts, githubDbPath: () => (github.hasDb() ? github.dbPath : null) });
  const phoneSetup = createPhoneSetup({
    store, auth, products, extensions, cache: sourceCache, find: createStoreSearch({ cache: sourceCache, fetchImpl }),
    saved: (id) => engines.clearSite(id),
    removed: (id) => { engines.clearSite(id); history.forget(id); },
    listed: (id) => { if (isApp(id)) appStore.added(); },
    github: {
      source: async () => githubSource((await store.get()).sources),
      available: () => connect.available('github'),
      choose: githubReposUrl,
      status: () => { const s = github.status(); return { ...s, login: s.login || (github.hasDb() ? githubStatus(github.dbPath).login : '') }; },
      repos: () => (github.hasDb() ? githubRepoList(github.dbPath) : []),
      sync: () => github.sync(),
    },
  });
  const phoneConnect = createPhoneConnect({ store, connect, env, metrics: customMetrics, vercel, netlify, pages, fly, plausible, posthog, cloudflare: cloudflareAnalytics, bing, appStore, payments, posts });
  const phoneLens = createPhoneLens({ calendar, store, auth, links });
  const story = createStory({ calendar, today: () => localDay() });
  const todos = createTodos({ store, annotations, context: createTodoContext({ calendar, engines, outcomes, store, today: () => localDay() }) });
  // Diagnose: run a check on one page; each run lands on that page's timeline.
  const diagnose = createDiagnose({ store, editor, vitals, hub: searchHub, fetchImpl });
  // A page's timeline (server/page-events.mjs): its visits, commits, notes and to-dos as one list of events.
  const pageEvents = createPageEvents({ sources: {
    series: async (site, path, from, to) => {
      const b = await calendar.breakdown({ site: site.id, from, to, by: 'page', daily: true, key: path, limit: 200 });
      const row = b.rows?.[0];
      return { series: (b.dates || []).map((date, i) => ({ date, visits: row?.days?.[i] || 0 })) };
    },
    commits: (site, path, since) => editor.commits(site, path, { since }),
    checks: async (site, path, since) => ({ checks: await diagnose.runs(site, { path, since }) }),
    index: (site, path) => searchHub.indexStatus(site, { path }),
    marks: async (site, from, to) => ({ marks: (await calendar.events({ site: site.id, from, to })).events || [] }),
  } });
  function githubDb() {
    if (!github.hasDb()) {
      throw new SourceError('No GitHub data yet.', {
        kind: 'needs-github',
        hint: 'Add a GitHub token in Settings → GitHub; the first sync starts right away and takes about a minute.',
      });
    }
    return github.dbPath;
  }

  // Releases, deploys, posts and mentions for a site from the last 24 hours,
  // newest first (those that know their time; the rest count as today).
  async function recentEvents(site) {
    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    const since = Date.now() - 86_400_000;
    const items = await annotations.list({ from: day(since), to: day(Date.now()), scopes: [`site:${site.id}`] });
    return items
      .filter((a) => a.scope === `site:${site.id}` && (a.at ? a.at >= since : a.date === day(Date.now())))
      .map(({ id, label, kind, url, at, date }) => ({ id, label, kind, url, at: at || null, date }))
      .sort((a, b) => (b.at || 0) - (a.at || 0))
      .slice(0, 6);
  }

  async function siteOr404(id) {
    const site = await store.site(id);
    if (!site) throw new EngineError('Unknown site.', { status: 404, kind: 'notfound' });
    return site;
  }

  const routes = [
    ...annotationRoutes({ annotations }),
    ...timelineJobRoutes({ jobs: timelineJobs, siteOr404 }),
    ...vitalsRoutes({ vitals, store, siteOr404, fetchImpl }),
    ...alertRoutes(alerts),
    ...mentionRoutes({ mentions }),
    ...postRoutes({ posts, annotations }),
    ...bingRoutes({ bing, siteOr404 }),
    ...searchHubRoutes({ hub: searchHub, bing, siteOr404 }),
    ...siteHealthRoutes({ health: siteHealth, siteOr404 }),
    ...pageReviewRoutes({ review: pageReview, siteOr404 }),
    ...pageEventRoutes({ pageEvents, siteOr404 }),
    ...diagnoseRoutes({ diagnose, siteOr404 }),
    ...pageJourneyRoutes({ journey: pageJourney, siteOr404 }),
    ...vercelRoutes({ vercel, store, siteOr404, auth }),
    ...hostingRoutes({ hosting, siteOr404 }),
    ...databaseRoutes({ databases, siteOr404, numbers: timelineJobs.byDatabase, notes: putOut }),
    ...supabaseRoutes({ supabase }),
    ...appStoreRoutes({ appStore }),
    ...plausibleRoutes({ plausible, store, siteOr404, auth }),
    ...posthogRoutes({ posthog, store, siteOr404, auth }),
    ...cloudflareRoutes({ cloudflareAnalytics, store }),
    ...flyRoutes({ fly, store }),
    ...netlifyRoutes({ netlify, store }),
    ...cloudflarePagesRoutes({ pages, store }),
    ...paymentRoutes({ payments }),
    ...firebaseRoutes({ firebase }),
    ...aiSearchRoutes({ aiSearch, siteOr404 }),
    ...analystRoutes({ analyst, siteOr404 }),
    ...funnelSuggestRoutes({ funnelSuggest, siteOr404 }),
    ...articleRoutes({ articles, siteOr404 }),
    ...redditCycleRoutes({ cycles: redditCycles, siteOr404 }),
    ...articleEditorRoutes({ editor, siteOr404 }),
    ...calendarRoutes({ calendar, history }),
    ...feedRoutes({ feed }),
    ...linkRoutes({ links }),
    ...phoneRoutes({ phone, lens: phoneLens, analyst }),
    ...phoneTrendRoutes({ trends }),
    ...phoneNewsRoutes({ phoneNews }),
    ...phoneHomeRoutes({ phoneHome }),
    ...phoneSetupRoutes({ phoneSetup }),
    ...phoneConnectRoutes({ phoneConnect }),
    ...storyRoutes({ story, siteOr404 }),
    ...todoRoutes({ todos }),
    ...nextStepRoutes({ story, engines, outcomes, posts, store, siteOr404 }),
    ...customMetricRoutes({ metrics: customMetrics, siteOr404 }),
    ...siteConfigRoutes({
      siteConfig,
      siteOr404,
      async saveLink(site, link) {
        await store.update((s) => {
          const saved = s.sites.find((x) => x.id === site.id);
          if (!saved) return;
          if (link) saved.configLink = link;
          else delete saved.configLink;
        });
      },
      // What the site really sent, to flag config names that never fire.
      async firedEvents(site) {
        if (site.propertyId) return outcomes.eventNames(site);
        if (site.demo || site.bq) return new Set((await engines.events(site, '28d')).events.map((e) => e.name));
        return null;
      },
      // A starting file: goals Studio guesses from the site's events, and suggested funnels.
      async draftInputs(site) {
        const product = ((await store.get()).products || []).find((p) => p.siteId === site.id);
        const hasStore = Boolean(product?.extensionIds?.length);
        const hasRepos = Boolean(product?.repos?.length);
        const goals = (await outcomes.suggest({ siteId: site.id, hasStore, hasRepos }).catch(() => ({ suggested: [] }))).suggested;
        const funnels = site.demo || site.bq ? (await funnelSuggest.suggest(site, '28d').catch(() => ({ funnels: [] }))).funnels.slice(0, 3) : [];
        // What's set up by hand today: query groups become topics, saved AI
        // questions stay questions, and the product's name is the brand.
        const topics = (site.searchGroups || []).map((g) => ({ name: g.name, match: g.pattern }));
        const asked = await aiSearch.promptsFor(site).catch(() => null);
        const brand = topics.some((t) => /^brand$/i.test(t.name)) ? [] : [...new Set([product?.label, site.label].filter((x) => x && x.length >= 2))];
        return { goals, funnels, guessed: true, search: { brand, competitors: [], topics, ask_ai: asked?.from === 'auto' ? [] : asked?.prompts || [] } };
      },
      // What each section falls back to when the file doesn't set it.
      async studioSetup(site) {
        const product = ((await store.get()).products || []).find((p) => p.siteId === site.id);
        const asked = await aiSearch.promptsFor(site).catch(() => null);
        const rules = (await alerts.settings()).rules;
        const groups = site.searchGroups || [];
        const pct = (r) => (r.enabled ? `±${Math.round(r.pct * 100)}%` : 'off');
        return {
          goals: { from: 'auto', items: ['Guessed from the events the site sends'], edit: `#/site/${site.id}/goals?edit=1` },
          funnels: { from: 'auto', items: ['Suggested from the site’s events and code'], edit: `#/site/${site.id}/funnels` },
          search: {
            from: groups.length || asked?.from === 'settings' ? 'studio' : 'auto',
            items: [
              groups.length ? `Query groups: ${groups.map((g) => g.name).join(', ')}` : 'Query groups: a Brand guess from the site’s name',
              asked?.from === 'settings' ? `${asked.prompts.length} AI question${asked.prompts.length === 1 ? '' : 's'}` : 'AI questions: generic ones from the product’s name',
            ],
            edit: `#/site/${site.id}/demand`,
          },
          alerts: {
            from: 'studio', items: [`Sessions & users: ${pct(rules.traffic)}`, `Search clicks: ${pct(rules.search)}`], edit: '#/alerts?view=settings',
            // The draft file has no alerts, so start from the thresholds used today.
            draft: ['alerts:', ...['traffic', 'search'].map((k) => `  ${k}: ${rules[k].enabled ? `{ pct: ${Math.round(rules[k].pct * 100)}, min: ${rules[k].minVolume} }` : 'off'}`)].join('\n'),
          },
        };
      },
      async onChange(site) {
        for (const p of (await store.get()).products || []) if (p.siteId === site.id) outcomes.clear(p.id);
        // The site's own goals (no product) are cached separately too.
        outcomes.clear(site.id);
      },
    }),
    ['GET', /^\/api\/state$/, async () => {
      const saved = await store.get();
      return {
        hosted,
        name: (await store.get()).profileName || '',
        auth: await auth.status(),
        // sections: what else a site has besides its pages (GitHub repos, a browser extension, a host, a database).
        sites: (await store.sites()).map((site) => ({ ...publicSite(site), sections: siteSections(site, saved.products || [], saved) })),
        ranges: { ...engines.ranges, history: HISTORY_RANGES.map(({ key, label }) => ({ key, label })) },
        sources: {
          github: {
            tokenSource: githubSource((await store.get()).sources),
            ...github.status(),
            data: github.hasDb() ? githubStatus(github.dbPath) : { ok: false },
          },
          extensions: (await extensions.list()).length,
        },
      };
    }],
    // What Home calls you.
    ['POST', /^\/api\/profile$/, async ({ body }) => {
      const name = String(body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      await store.update((s) => ({ ...s, profileName: name }));
      return { name };
    }],
    // One status line per integration for Settings → Integrations.
    ['GET', /^\/api\/integrations$/, async () => {
      const saved = await store.get();
      const src = saved.sources || {};
      const from = (settingsValue, envValue) => (settingsValue ? 'settings' : envValue ? 'env' : '');
      const [firebaseStatus, vercelStatus, plausibleStatus, posthogStatus, vitalsStatus, alertSettings, metricStatus] = await Promise.all([
        firebase.status(), vercel.status(), plausible.status(), posthog.status().catch(() => ({ keySource: '' })), vitals.summary().catch(() => ({ key: { source: '' } })), alerts.settings().catch(() => ({})), customMetrics.status(),
      ]);
      return {
        hosted,
        google: await auth.status(),
        github: { source: githubSource(src), ...github.status(), repos: github.hasDb() ? githubStatus(github.dbPath).repos || 0 : 0 },
        firebase: { links: firebaseStatus.links.length, errors: firebaseStatus.links.filter((l) => l.error).map((l) => l.error) },
        vercel: { source: vercelStatus.tokenSource, login: vercelStatus.login, error: vercelStatus.lastError },
        plausible: { source: plausibleStatus.keySource, baseUrl: plausibleStatus.baseUrl, error: plausibleStatus.lastError },
        posthog: { source: posthogStatus.keySource, projectId: posthogStatus.projectId || '', baseUrl: posthogStatus.baseUrl, error: posthogStatus.lastError || '' },
        cloudflare: await cloudflareAnalytics.status().then((c) => ({ source: c.tokenSource, error: c.lastError || '' })).catch(() => ({ source: '' })),
        fly: await fly.status().then((f) => ({ source: f.tokenSource, login: f.login, orgs: f.orgs.length, error: f.lastError })).catch(() => ({ source: '' })),
        netlify: await netlify.status().then((n) => ({ source: n.tokenSource, login: n.login, error: n.lastError })).catch(() => ({ source: '' })),
        cloudflarePages: await pages.status().then((p) => ({ source: p.tokenSource, error: p.lastError })).catch(() => ({ source: '' })),
        payments: Object.fromEntries(await Promise.all(payments.keys.map(async (key) => [key, await payments.status(key)]))),
        appStore: await appStore.status(),
        // Each tracked extension or app, as its own row on Connections.
        extensions: {
          count: (await extensions.list()).length,
          list: (await extensions.list()).map((e) => ({
            id: e.id, name: e.label || e.title || e.id, store: (STORES[e.store] || STORES.chrome).label, storeKey: STORES[e.store] ? e.store : 'chrome',
            users: e.history?.at(-1)?.users ?? null, rating: e.history?.at(-1)?.rating ?? null, version: e.version || '',
          })),
        },
        reddit: { source: from(src.redditClientId, env.REDDIT_CLIENT_ID) },
        productHunt: { source: from(src.productHuntToken, env.PRODUCTHUNT_TOKEN) },
        pagespeedKey: { source: vitalsStatus.key?.source || '' },
        bing: { source: src.bingApiKey ? 'settings' : src.bingOAuth?.refreshToken ? 'oauth' : from('', env.BING_WEBMASTER_KEY) },
        anthropic: { source: from(src.anthropicKey, env.ANTHROPIC_API_KEY), weekly: Boolean(saved.aiSearch?.weekly) },
        openrouter: {
          source: src.openrouterKey && saved.aiSearch?.openrouterVia === 'oauth' ? 'oauth' : from(src.openrouterKey, env.OPENROUTER_API_KEY),
          on: ENGINES.filter((e) => e.via === 'openrouter' && { ...ENGINE_ON, ...(saved.aiSearch?.engines || {}) }[e.key]).map((e) => e.label),
        },
        customMetrics: {
          count: metricStatus.metrics.length,
          // Each saved database, as its own row on Connections.
          dataSources: metricStatus.dataSources.map((ds) => ({
            id: ds.id, name: ds.name, where: ds.where, secret: ds.secret, platformKey: ds.platform, state: saved.databases?.[ds.id]?.state?.key || '',
            platform: metricStatus.platforms.find((p) => p.key === ds.platform)?.label || ds.kind,
            metrics: metricStatus.metrics.filter((m) => m.source.dataSource === ds.id
              || (ds.kind === 'd1' && m.source.type === 'd1' && m.source.databaseId === ds.config.databaseId)).length,
          })),
          // D1 databases a .sitelens.yml names that have no saved data source yet.
          fromFiles: Object.values(metricStatus.metrics.filter((m) => m.source.type === 'd1'
            && !metricStatus.dataSources.some((ds) => ds.kind === 'd1' && ds.config.databaseId === m.source.databaseId))
            .reduce((acc, m) => {
              const k = m.source.databaseId;
              acc[k] = acc[k] || { accountId: m.source.accountId, databaseId: k, metrics: 0 };
              acc[k].metrics += 1;
              return acc;
            }, {})),
        },
        notifications: { webhook: Boolean(alertSettings.webhookUrl), desktop: Boolean(alertSettings.desktop), enabled: Boolean(alertSettings.enabled) },
      };
    }],
    // What Claude can do over MCP: each tool's name, what it says it does, and whether it changes anything.
    ['GET', /^\/api\/mcp\/tools$/, async () => ({
      tools: MCP_TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, writes: Boolean(t.write) })),
      prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description })),
    })],
    // What an MCP client needs to launch server/mcp.mjs with this install's
    // Node and data folder (in the desktop app, both live inside the bundle).
    ['GET', /^\/api\/mcp\/setup$/, async () => {
      if (hosted) throw new SourceError('MCP setup is for the desktop app.', { kind: 'notfound' });
      const mcpPath = join(ROOT, 'server', 'mcp.mjs');
      return {
        command: stableNode(process.execPath),
        args: ['--no-warnings=ExperimentalWarning', mcpPath],
        env: { STUDIO_DATA_DIR: store.dir, ...(port !== 4318 ? { STUDIO_URL: `http://127.0.0.1:${port}` } : {}) },
        clients: await detectMcpClients({ mcpPath, cwd: ROOT }),
      };
    }],
    ['POST', /^\/api\/github\/token$/, async ({ body }) => {
      const token = String(body.token ?? '').trim();
      if (token) {
        const who = await github.verify(token);
        await store.update((s) => {
          s.sources = { ...(s.sources || {}), githubToken: token };
        });
        github.reset();
        github.sync().catch(() => {});
        return { ok: true, ...who };
      }
      await store.update((s) => {
        if (s.sources) {
          delete s.sources.githubToken;
          delete s.sources.githubOAuth;
        }
      });
      return { ok: true };
    }],
    ['POST', /^\/api\/github\/sync$/, async () => github.sync()],
    ['POST', /^\/api\/github\/import$/, async ({ body }) => {
      // Reads a database file on this machine: never on a shared server.
      if (hosted) throw new SourceError('Importing a local file is only for the desktop app.', { kind: 'notfound' });
      return { imported: github.importFrom(String(body.path || '').trim()) };
    }],

    ['GET', /^\/api\/github\/overview$/, async ({ query }) => {
      const range = query.get('range') || '28d';
      const site = query.get('site') && (await store.sites()).find((s) => s.id === query.get('site'));
      if (!site) {
        const all = githubOverview(githubDb(), range);
        const [{ homeRepos }, { login }] = [await store.get(), githubStatus(github.dbPath)];
        return { ...all, repos: all.repos.map((r) => ({ ...r, home: showsOnHome(r, homeRepos, login) })) };
      }
      const scope = await siteRepoScope(site);
      return { ...githubOverview(githubDb(), range, new Set(scope.repos)), scope };
    }],
    // One issue or pull request with its text and comments: ?repo=me/app&number=12. The phone asks for the same.
    ['GET', /^\/api\/(github|phone)\/item$/, async ({ query }) => {
      const repo = query.get('repo') || '';
      const number = Number(query.get('number'));
      if (!Number.isInteger(number) || number < 1 || !githubOverview(githubDb(), '7d').repos.some((r) => r.name === repo)) throw new ValidationError('That isn’t an issue or pull request in your synced repos.');
      return github.item(repo, number);
    }],
    // Show a repo on Home as open source, or not.
    ['POST', /^\/api\/github\/home$/, async ({ body }) => setHomeRepo(store, { name: String(body?.name || ''), on: body?.on }, githubOverview(githubDb(), '7d').repos.map((r) => r.name))],
    // Each site and the repos that belong to it, for Settings → GitHub.
    ['GET', /^\/api\/github\/sites$/, async () => ({
      sites: await Promise.all((await store.sites()).filter((s) => !s.demo).map(async (site) => {
        const scope = await siteRepoScope(site);
        return { siteId: site.id, label: site.label || site.host, host: site.host || '', repos: scope.repos, note: scope.note };
      })),
    })],
    // Every repo in a sentence, those with news first, and who waits for you. ?site= only that site's.
    ['GET', /^\/api\/github\/stories$/, async ({ query }) => {
      const site = query.get('site') && (await store.sites()).find((s) => s.id === query.get('site'));
      const scope = site ? await siteRepoScope(site) : null;
      const [path, names] = [githubDb(), scope && new Set(scope.repos)];
      const all = githubOverview(path, query.get('range') || '28d', names);
      const { range } = all;
      const stars = githubStarDays(path, names && [...names], [addDays(range.start, -1), range.end]);
      const { login, issues } = githubLastWords(path);
      return { range, scope, blocked: all.issuesBlocked, ...repoStories(all, { starsBy: new Map(stars.repos.map((r) => [r.name, r.days])), people: stars.people, words: issues, login, today: range.end }) };
    }],
    // One repo told in full.
    ['GET', /^\/api\/github\/story$/, async ({ query }) => {
      const path = githubDb();
      const x = githubRepo(path, query.get('name') || '', query.get('range') || '28d');
      const { range, repo } = x;
      const { name } = repo;
      const { repos: [stars], people } = githubStarDays(path, [name], [addDays(range.start, -1), ...range.dates]);
      const { login, issues } = githubLastWords(path);
      const earlier = periodBefore(range);
      const [was] = githubRepoSeries(path, [name], earlier);
      const counted = (since) => since && since <= earlier.start;
      const { repos: [wereStars] } = githubStarDays(path, [name], [addDays(earlier.start, -1), earlier.end]);
      const [first, last] = wereStars.days;
      const notes = await annotations.list({ from: addDays(range.start, -1), to: range.end, scopes: [`repo:${name}`] });
      const before = { ...(Number.isFinite(first) && Number.isFinite(last) ? { stars: Math.max(0, last - first) } : {}), ...(counted(repo.since.downloads) ? { downloads: was.downloads } : {}), ...(counted(repo.since.traffic) ? { uniques: was.uniques } : {}) };
      return { range, story: repoStory(x, { starDays: stars.days, who: people.filter((p) => p.at >= range.start), before, words: issues, login, today: range.end, notes }) };
    }],

    ['GET', /^\/api\/extensions$/, async ({ query }) => {
      const range = historyRange(query.get('range') || '28d');
      const { oauthAvailable, installs = null } = await auth.status();
      // An app's downloads in the period go beside the extensions' users in the list.
      const list = await Promise.all((await extensions.list()).map(async (e) => {
        const app = isApp(e.id) ? await appStore.view(e.id, range) : null;
        return { ...extensionView(e, range), story: storeStory(e, { range, today: range.end, app }) };
      }));
      return { range, extensions: list, login: { available: oauthAvailable, ...installs } };
    }],
    // One listing told in full: its downloads from Apple, or its installs from its store page's Analytics.
    ['GET', /^\/api\/extensions\/([a-p]{32}|firefox-\d{1,12}|ios-\d{5,12})\/story$/, async ({ match, query }) => {
      const range = historyRange(query.get('range') || '28d');
      const ext = (await extensions.list()).find((e) => e.id === match[1]);
      if (!ext) throw new SourceError('Unknown extension.', { kind: 'notfound' });
      const { oauthAvailable, installs: login = null } = await auth.status();
      const notes = await annotations.list({ from: addDays(range.start, -1), to: range.end, scopes: [`ext:${ext.id}`] });
      const more = { range, today: range.end, notes, login: { available: oauthAvailable, ...login } };
      if (isApp(ext.id)) {
        await appStore.freshen();
        more.app = await appStore.view(ext.id, range);
      } else if ((ext.store || 'chrome') === 'chrome') {
        try { more.installs = await listingNumbers(ext.id, range, query.has('fresh')); } catch (err) { more.installsError = { kind: err.kind || '', message: err.message, hint: err.hint || '' }; }
      }
      return { range, story: storeStory(ext, more) };
    }],
    ['POST', /^\/api\/extensions$/, async ({ body }) => { const it = await extensions.add(body.id, body.label, body.store); if (isApp(it.id)) appStore.added(); return it; }],
    ['DELETE', /^\/api\/extensions\/([a-p]{32}|firefox-\d{1,12}|ios-\d{5,12})$/, async ({ match }) => {
      await extensions.remove(match[1]);
      return { ok: true };
    }],
    ['GET', /^\/api\/extensions\/([a-p]{32}|firefox-\d{1,12})\/analytics$/, async ({ match, query }) => {
      const range = historyRange(query.get('range') || '28d');
      return listingNumbers(match[1], range, query.has('fresh'));
    }],
    ['POST', /^\/api\/extensions\/([a-p]{32}|firefox-\d{1,12}|ios-\d{5,12})\/refresh$/, async ({ match }) => extensions.snapshot(match[1])],
    ['POST', /^\/api\/extensions\/([a-p]{32}|firefox-\d{1,12})\/import$/, async ({ match, body }) => extensions.importCsv(match[1], body.filename, body.csv)],

    ['POST', /^\/api\/auth\/token$/, async ({ body }) => auth.usePastedToken(body.token)],
    ['POST', /^\/api\/auth\/service-account$/, async ({ body }) => auth.useServiceAccount(body.key)],
    ['POST', /^\/api\/auth\/installs\/signout$/, async () => {
      await auth.signOutInstalls();
      return { ok: true };
    }],
    ['POST', /^\/api\/auth\/signout$/, async () => {
      await auth.signOut();
      return { ok: true };
    }],

    ['GET', /^\/api\/google\/properties$/, async () => listAccountSummaries({ token: await auth.token() })],
    ['GET', /^\/api\/google\/streams$/, async ({ query }) =>
      listDataStreams({ token: await auth.token(), propertyId: query.get('property') })],
    ['GET', /^\/api\/google\/search-sites$/, async () => listSearchSites({ token: await auth.token() })],
    ['GET', /^\/api\/google\/bq-projects$/, async () => bigquery.listProjects()],
    ['GET', /^\/api\/connect$/, async () => ({
      bing: connect.available('bing'),
      vercel: connect.available('vercel'),
      github: connect.available('github'),
      posthog: connect.available('posthog'),
      plausible: connect.available('plausible'),
      netlify: connect.available('netlify'),
      cloudflare: connect.available('cloudflare'),
      openrouter: connect.available('openrouter'),
      supabase: connect.available('supabase'),
      // Where to add or remove repos once GitHub is connected.
      githubRepos: githubReposUrl(),
    })],
    ['GET', /^\/api\/google\/bq-export$/, async ({ query }) => {
      const property = String(query.get('property') || '');
      if (!/^\d+$/.test(property)) throw new ValidationError('GA4 property IDs are numeric.');
      return bigquery.findExport(property);
    }],
    ['GET', /^\/api\/google\/bq-datasets$/, async ({ query }) => bigquery.listDatasets(query.get('project') || '')],

    ['POST', /^\/api\/sites$/, async ({ body }) => {
      const site = await store.saveSite(body);
      engines.clearSite(site.id);
      return publicSite(site);
    }],
    ['DELETE', /^\/api\/sites\/([\w-]+)$/, async ({ match }) => {
      await store.removeSite(match[1]);
      engines.clearSite(match[1]);
      history.forget(match[1]);
      return { ok: true };
    }],

    // Before productRoutes: /api/products/setup would otherwise match /api/products/:id.
    ...productSetupRoutes({ setup }),
    ...productRoutes({ products }),
    ...journeyRoutes({ journey }),
    ...outcomeRoutes({ outcomes }),
    ...campaignRoutes({ campaigns, adSpend, siteOr404 }),
    ['GET', /^\/api\/portfolio$/, async ({ query }) => engines.portfolio(await store.sites(), query.get('range') || '28d')],

    ['GET', /^\/api\/sites\/([\w-]+)\/dashboard$/, async ({ match, query }) =>
      engines.dashboard(await siteOr404(match[1]), query.get('range') || '28d', { fresh: query.has('fresh') })],
    ['GET', /^\/api\/sites\/([\w-]+)\/live$/, async ({ match }) => engines.live(await siteOr404(match[1]))],
    // Live: one site in detail, with what shipped or was posted in the last day.
    ['GET', /^\/api\/sites\/([\w-]+)\/live\/detail$/, async ({ match }) => {
      const site = await siteOr404(match[1]);
      const [detail, recent] = await Promise.all([engines.liveDetail(site), site.demo ? null : recentEvents(site).catch(() => [])]);
      return { ...detail, recent: recent || detail.recent || [] };
    }],
    // Live, one row per visitor, for sites with the GA4 streaming export in BigQuery.
    ['GET', /^\/api\/sites\/([\w-]+)\/live\/people$/, async ({ match }) => engines.livePeople(await siteOr404(match[1]))],
    // Live: every site's count right now, busiest first. A site that fails says why.
    ['GET', /^\/api\/live$/, async () => {
      const sites = (await store.sites()).filter((s) => s.demo || s.propertyId);
      const rows = await Promise.all(sites.map(async (s) => {
        try {
          const live = await engines.live(s);
          return { id: s.id, label: s.label, host: s.host, now: live.total, top: live.top?.[0]?.title || '' };
        } catch (err) {
          return { id: s.id, label: s.label, host: s.host, now: null, error: err.message };
        }
      }));
      rows.sort((a, b) => (b.now ?? -1) - (a.now ?? -1));
      return { sites: rows, total: rows.reduce((n, r) => n + (r.now || 0), 0), at: Date.now() };
    }],
    ['GET', /^\/api\/sites\/([\w-]+)\/page-trend$/, async ({ match, query }) =>
      engines.pageTrend(await siteOr404(match[1]), query.get('path') || '/', query.get('range') || '28d')],
    ['GET', /^\/api\/sites\/([\w-]+)\/search$/, async ({ match, query }) =>
      engines.search(await siteOr404(match[1]), query.get('range') || '28d', { fresh: query.has('fresh') })],

    ['GET', /^\/api\/sites\/([\w-]+)\/search-demand$/, async ({ match, query }) => {
      const site = await siteOr404(match[1]);
      const rangeKey = query.get('range') || '28d';
      // The site's .sitelens.yml first, then groups saved here, then a Brand guess.
      const fromFile = searchGroups((await siteConfig.applied(site))?.search);
      const groupsFrom = fromFile.length ? 'file' : site.searchGroups ? 'settings' : 'auto';
      const groups = fromFile.length ? fromFile : site.searchGroups || defaultGroups(site);
      const meta = { groupsFrom, defaultGroups: groupsFrom === 'auto' };
      if (site.demo) return { groups: groups, ...demoDemand({ site, rangeKey, groups }), ...meta };
      if (!site.searchSite) throw new EngineError('Pick a Search Console property for this site in Settings.', { kind: 'needs-search' });
      const key = `demand:${site.id}:${rangeKey}:${JSON.stringify(groups)}`;
      const data = await sourceCache.wrap(key, 10 * 60_000, query.has('fresh'), async () =>
        fetchDemand({ token: await auth.token(), site, rangeKey, groups }));
      return { ...data, ...meta };
    }],
    // A day's search trends: up or down because people searched more or less, you ranked differently, or fewer clicked.
    ['GET', /^\/api\/sites\/([\w-]+)\/day-trends$/, async ({ match, query }) => {
      const site = await siteOr404(match[1]);
      const date = query.get('date') || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ValidationError('date must be YYYY-MM-DD.');
      if (site.demo) return { date, verdict: 'The sample site has no Search Console data.', queries: [] };
      if (!site.searchSite) throw new EngineError('Pick a Search Console property for this site in Settings.', { kind: 'needs-search' });
      return sourceCache.wrap(`day-trends:${site.id}:${date}`, 60 * 60_000, query.has('fresh'), async () => fetchDayTrends({ token: await auth.token(), site, date }));
    }],
    // The searches one page is found for on Google, each with 13 weeks of history.
    ['GET', /^\/api\/sites\/([\w-]+)\/page-searches$/, async ({ match, query }) => {
      const site = await siteOr404(match[1]);
      const path = query.get('path') || '/';
      if (site.demo || !site.searchSite) return { path, searches: [] };
      return sourceCache.wrap(`page-searches:${site.id}:${path}`, 60 * 60_000, query.has('fresh'), async () => fetchPageSearches({ token: await auth.token(), site, path }));
    }],
    // One search over 90 days: clicks, impressions and position per day (Google).
    ['GET', /^\/api\/sites\/([\w-]+)\/query-trend$/, async ({ match, query }) => {
      const site = await siteOr404(match[1]);
      const q = String(query.get('q') || '').trim().slice(0, 200);
      if (!q) throw new ValidationError('Give a search: ?q=…');
      if (site.demo || !site.searchSite) return { query: q, days: [] };
      return sourceCache.wrap(`query-trend:${site.id}:${q}`, 60 * 60_000, query.has('fresh'), async () => fetchQueryTrend({ token: await auth.token(), site, query: q }));
    }],
    // How each search topic in the site's .sitelens.yml does in Google.
    ['GET', /^\/api\/sites\/([\w-]+)\/search-topics$/, async ({ match, query }) => {
      const site = await siteOr404(match[1]);
      const rangeKey = query.get('range') || '28d';
      const search = (await siteConfig.applied(site))?.search;
      if (!search?.topics?.length) return { topics: [] };
      if (site.demo) return demoTopics({ site, rangeKey, search });
      if (!site.searchSite) throw new EngineError('Pick a Search Console property for this site in Settings.', { kind: 'needs-search' });
      const key = `topics:${site.id}:${rangeKey}:${JSON.stringify(search)}`;
      return sourceCache.wrap(key, 10 * 60_000, query.has('fresh'), async () => fetchTopics({ token: await auth.token(), site, rangeKey, search }));
    }],
    ['POST', /^\/api\/sites\/([\w-]+)\/search-groups$/, async ({ match, body }) => {
      const site = await siteOr404(match[1]);
      if (searchGroups((await siteConfig.applied(site))?.search).length) {
        throw new EngineError('This site’s query groups come from search: in its .sitelens.yml. Change them there.', { kind: 'validation' });
      }
      const groups = normalizeGroups(body.groups || []);
      if (site.demo) throw new EngineError('The demo site’s groups can’t be saved — try them on your own site.', { kind: 'validation' });
      await store.saveSite({ ...site, searchGroups: groups });
      return { groups };
    }],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/paths$/, async ({ match, query }) =>
      engines.paths(await siteOr404(match[1]), query.get('range'), {
        depth: Number(query.get('depth')) || 4,
        startPath: query.get('start') || '',
        top: Number(query.get('top')) || 12,
      }, flags(query))],
    ['POST', /^\/api\/sites\/([\w-]+)\/warehouse\/funnel$/, async ({ match, body }) =>
      engines.funnel(await siteOr404(match[1]), body.range, body.steps, { fresh: Boolean(body.fresh) })],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/cohorts$/, async ({ match, query }) =>
      engines.cohorts(await siteOr404(match[1]), query.get('range'), flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/sessions$/, async ({ match, query }) =>
      engines.sessions(await siteOr404(match[1]), query.get('range'), {
        path: query.get('path') || '',
        converted: query.get('converted') || '',
        limit: Number(query.get('limit')) || 50,
      }, flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/sessions-summary$/, async ({ match, query }) =>
      engines.sessionsSummary(await siteOr404(match[1]), query.get('range'), {
        path: query.get('path') || '',
        converted: query.get('converted') || '',
        outcome: query.get('outcome') || '',
      }, flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/day-summary$/, async ({ match, query }) =>
      engines.daySummary(await siteOr404(match[1]), query.get('date') || '', (query.get('goals') || '').split(',').filter(Boolean), flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/day-sessions$/, async ({ match, query }) =>
      engines.daySessions(await siteOr404(match[1]), query.get('date') || '', flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/events$/, async ({ match, query }) =>
      engines.events(await siteOr404(match[1]), query.get('range'), flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/journeys$/, async ({ match, query }) =>
      engines.journeys(await siteOr404(match[1]), query.get('range'), {
        steps: (query.get('steps') || '').split(',').filter(Boolean),
        outcome: query.get('outcome') || '',
        min: Number(query.get('min')) || 3,
      }, flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/routes$/, async ({ match, query }) =>
      engines.routes(await siteOr404(match[1]), query.get('range'), {
        outcome: query.get('outcome') || '',
        limit: Number(query.get('limit')) || 40,
      }, flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/segments$/, async ({ match, query }) =>
      engines.segments(await siteOr404(match[1]), query.get('range'), {
        by: query.get('by') || 'source',
        outcome: query.get('outcome') || '',
        steps: (query.get('steps') || '').split(',').filter(Boolean).map((s) => {
          const i = s.indexOf(':');
          const kind = i > 0 ? s.slice(0, i) : 'page';
          return { kind: kind === 'event' ? 'event' : 'page', value: i > 0 ? s.slice(i + 1) : s };
        }),
      }, flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/left-out$/, async ({ match, query }) =>
      engines.leftOut(await siteOr404(match[1]), query.get('range'), flags(query))],
    ['POST', /^\/api\/sites\/([\w-]+)\/leave-out$/, async ({ match, body }) => {
      const site = await siteOr404(match[1]);
      if (site.demo) throw new EngineError('The demo site’s rule can’t be saved — try it on your own site.', { kind: 'validation' });
      const saved = await store.saveSite({ ...site, leaveOut: normalizeLeaveOut(body) });
      engines.clearSite(site.id);
      return { leaveOut: saved.leaveOut };
    }],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/leavers$/, async ({ match, query }) =>
      engines.leavers(await siteOr404(match[1]), query.get('range'), {
        steps: (query.get('steps') || '').split(',').filter(Boolean),
        outcome: query.get('outcome') || '',
      }, flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/event$/, async ({ match, query }) =>
      engines.eventDetail(await siteOr404(match[1]), query.get('range'), query.get('name'), flags(query))],
    ['GET', /^\/api\/sites\/([\w-]+)\/warehouse\/breakdown$/, async ({ match, query }) =>
      engines.breakdown(await siteOr404(match[1]), query.get('range'), query.get('name'), query.get('key'), flags(query))],
    ['POST', /^\/api\/sites\/([\w-]+)\/warehouse\/estimate$/, async ({ match, body }) =>
      engines.estimate(await siteOr404(match[1]), body.range, body.sql)],
    ['POST', /^\/api\/sites\/([\w-]+)\/warehouse\/sql$/, async ({ match, body }) =>
      engines.consoleQuery(await siteOr404(match[1]), body.range, body.sql, { confirmBytes: Number(body.confirmBytes) || 0 })],
    ['POST', /^\/api\/sites\/([\w-]+)\/warehouse\/rollup$/, async ({ match, body }) => {
      const site = await siteOr404(match[1]);
      const result = await engines.rollup(site, body.range || '90d');
      // Never point a site at an empty rollup: every session view would go blank.
      result.linked = Boolean(body.use && result.sessions > 0);
      if (result.linked) await store.saveSite({ ...site, bq: { ...site.bq, sessionsTable: result.table, systemTable: result.table } });
      return result;
    }],
  ];

  async function handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');

    // DNS-rebinding guard: this server only answers to loopback names (and,
    // hosted, its public one).
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!hosts.includes(host)) return send(res, 421, { error: 'Misdirected request' });

    if (url.pathname === '/auth/google') {
      try {
        // ?add=bigquery,logging asks for those permissions too; ?for=installs is the second sign-in.
        res.writeHead(302, { Location: await auth.startUrl(String(url.searchParams.get('add') || '').split(','), { installs: url.searchParams.get('for') === 'installs' }) }).end();
      } catch (err) {
        redirectWithError(res, appUrl, err.message);
      }
      return;
    }
    if (url.pathname === '/auth/callback') {
      try {
        if (url.searchParams.get('error')) throw new AuthError(`Google sign-in was cancelled (${url.searchParams.get('error')}).`);
        const { installs } = await auth.finish({ code: url.searchParams.get('code'), state: url.searchParams.get('state') });
        res.writeHead(302, { Location: installs ? `${appUrl}#/extensions` : `${appUrl}#/settings?connected=1` }).end();
      } catch (err) {
        redirectWithError(res, appUrl, err.message);
      }
      return;
    }

    // "Connect Bing" / "Connect Vercel": out to the provider and back.
    const linking = url.pathname.match(LINKING);
    if (linking) {
      const [, name, callback] = linking;
      try {
        if (!callback) return res.writeHead(302, { Location: await connect.startUrl(name) }).end();
        const result = await connect.finish(name, url.searchParams);
        if (result?.next) return res.writeHead(302, { Location: result.next }).end();
        if (name === 'github') {
          github.reset();
          github.sync().catch(() => {});
        } else ({ bing, vercel, posthog, plausible, netlify, cloudflare: cloudflareAnalytics, supabase: databases })[name]?.reset();
        // Supabase comes back to its list of projects, to pick from.
        res.writeHead(302, { Location: `${appUrl}#/${name === 'supabase' ? 'account?i=metrics&source=new&platform=supabase' : `settings?i=${name}`}` }).end();
      } catch (err) {
        console.error(`[connect ${name}]`, err.message);
        redirectWithError(res, appUrl, err.message);
      }
      return;
    }

    // A site's own icon (server/site-icon.mjs), as an image, for lists of sites.
    const iconMatch = req.method === 'GET' && url.pathname.match(/^\/api\/sites\/([\w-]+)\/icon$/);
    if (iconMatch) {
      const site = await store.site(iconMatch[1]);
      const icon = site && !site.demo && site.host ? await siteIcons.icon(site.host) : null;
      if (!icon) return res.writeHead(404, { 'Cache-Control': 'private, max-age=3600' }).end();
      // An SVG from someone's site must never run as a page on our origin.
      return res.writeHead(200, {
        'Content-Type': icon.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      }).end(icon.body);
    }

    if (url.pathname.startsWith('/api/')) {
      // CSRF guard: state-changing calls need a header a cross-site form cannot send.
      if (req.method !== 'GET' && req.headers['x-studio'] !== '1') return send(res, 403, { error: 'Missing X-Studio header.' });
      const route = routes.find(([method, re]) => method === req.method && re.test(url.pathname));
      if (!route) return send(res, 404, { error: 'Not found' });
      // A response built from stale data says so; the web app then asks again
      // with X-Studio-Wait, which waits for the refreshes already under way.
      const ctx = { wait: req.headers['x-studio-wait'] === '1', stale: false, refreshes: [] };
      try {
        const body = req.method === 'GET' ? {} : await readJson(req);
        const data = await requestContext.run(ctx, () => inZone(req.headers['x-studio-zone'], () => route[2]({ match: url.pathname.match(route[1]), query: url.searchParams, body, req, gone: () => whenGone(res) })));
        return send(res, 200, data ?? {}, ctx.stale ? { 'X-Studio-Stale': '1' } : {});
      } catch (err) {
        return sendError(res, err);
      }
    }

    return serveStatic(url.pathname, res, dataTag);
  }

  return { handle, store, auth, todos, engines, extensions, appStore, github, annotations, vitals, alerts, vercel, plausible, posthog, cloudflareAnalytics, fly, netlify, hosting, databases, mentions, firebase, posts, bing, aiSearch, redditCycles, calendar, history, customMetrics, timelineJobs, payments };
}

// Calls handle() as if over HTTP and returns a fetch Response.
export async function selfFetch(handle, url, { method = 'GET', headers = {}, body } = {}) {
  const u = new URL(url);
  const req = Readable.from(body ? [Buffer.from(body)] : []);
  Object.assign(req, { method, url: u.pathname + u.search, headers: { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])), host: u.host } });
  return new Promise((resolve) => {
    let status = 200;
    let head = {};
    const res = {
      writeHead(code, h = {}) {
        status = code;
        head = h;
        return res;
      },
      end(data = '') {
        resolve(new Response(status === 204 ? null : data, { status, headers: head }));
      },
    };
    handle(req, res);
  });
}

function flags(query) {
  return { fresh: query.has('fresh') };
}

function redirectWithError(res, appUrl, message) {
  res.writeHead(302, { Location: `${appUrl}#/settings?error=${encodeURIComponent(message)}` }).end();
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 5_000_000) throw new EngineError('Request body too large.', { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new EngineError('Body must be JSON.');
  }
}

// Cloudflare, in front of kauzl.com, swaps a 502's body for a page of its own, which hid the
// reason. 424 says the same (something we depend on failed) and gets through.
function send(res, status, data, headers = {}) {
  res.writeHead(status === 502 ? 424 : status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}

// Aborts when whoever asked leaves before the answer, for work worth stopping then.
function whenGone(res) {
  const left = new AbortController();
  res.once?.('close', () => { if (!res.writableEnded) left.abort(); });
  return left.signal;
}

function sendError(res, err) {
  if (err instanceof ValidationError) return send(res, 400, { error: err.message, kind: 'validation' });
  if (err instanceof AuthError) return send(res, 401, { error: err.message, kind: 'auth' });
  if (err instanceof EngineError) return send(res, err.status, { error: err.message, kind: err.kind, hint: err.hint });
  if (err instanceof SourceError) {
    const status = { validation: 400, notfound: 404, auth: 401, permission: 403, 'needs-github': 409, 'needs-listing-ga': 409 }[err.kind] || 502;
    return send(res, status, { error: err.message, kind: err.kind, hint: err.hint });
  }
  if (err instanceof BigQueryError) {
    const status = err.kind === 'auth' ? 401 : err.kind === 'over-cap' ? 409 : err.kind === 'forbidden' ? 400 : 502;
    return send(res, status, { error: err.message, kind: err.kind, hint: err.hint, bytes: err.bytes });
  }
  if (err instanceof GaApiError) {
    const status = err.kind === 'auth' ? 401 : err.kind === 'permission' ? 403 : err.kind === 'quota' ? 429 : 502;
    return send(res, status, { error: err.message, kind: err.kind });
  }
  console.error(err);
  return send(res, 500, { error: 'Unexpected server error. See the terminal for details.', kind: 'server' });
}

async function serveStatic(pathname, res, dataTag = '') {
  // The phone app is its own page: kauzl.com/phone, or 127.0.0.1:4318/phone.
  if (/^\/phone\/?$/.test(pathname)) pathname = '/phone.html';
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, safe);
  if (!file.startsWith(DIST)) return send(res, 400, { error: 'Bad path' });
  try {
    if (!(await stat(file)).isFile()) file = join(DIST, 'index.html');
  } catch {
    file = join(DIST, 'index.html');
  }
  try {
    let data = await readFile(file);
    // Whose numbers the phone may keep and show (web/phone-app/saved.js): a tag that says nothing else.
    if (dataTag && file === join(DIST, 'phone.html')) data = String(data).replace('</head>', `<meta name="kauzl-data" content="${dataTag}"></head>`);
    const immutable = file.includes(`${DIST}/assets/`);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] || 'application/octet-stream',
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  } catch {
    res.writeHead(503, { 'Content-Type': 'text/plain' }).end('Web app not built yet. Run `npm run build` or use `npm run dev`.');
  }
}

// Homebrew's execPath is versioned (…/Cellar/node/26.7.0/bin/node) and vanishes on
// upgrade; prefer the stable bin/node symlink that points at it.
function stableNode(execPath) {
  const cellar = execPath.match(/^(.*)\/Cellar\/node(?:@[\d.]+)?\/[^/]+\/bin\/node$/);
  return cellar && existsSync(join(cellar[1], 'bin', 'node')) ? join(cellar[1], 'bin', 'node') : execPath;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET live in .env (gitignored); real env vars win.
  // The desktop app keeps its .env beside its data, so check STUDIO_DATA_DIR first.
  for (const dir of [process.env.STUDIO_DATA_DIR, ROOT].filter(Boolean)) {
    try {
      process.loadEnvFile(join(dir, '.env'));
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  const port = Number(process.env.PORT) || 4318;
  const app = createApp({ port });
  app.extensions.start();
  app.appStore.start();
  app.payments.start();
  app.github.start();
  app.vitals.start();
  app.alerts.start();
  app.mentions.start();
  app.firebase.start();
  app.hosting.start();
  app.databases.start();
  app.posts.start();
  app.bing.start();
  app.aiSearch.start();
  app.redditCycles.start();
  app.history.start();
  app.timelineJobs.start();
  createServer((req, res) => app.handle(req, res)).listen(port, '127.0.0.1', () => {
    console.log(`\n  Kauzl  →  http://127.0.0.1:${port}\n`);
    if (!app.auth.oauthAvailable) console.log('  Google sign-in disabled (no GOOGLE_CLIENT_ID); paste-a-token works.\n');
  });
  // `npm run phone`: the phone app, for a phone on this Wi-Fi with the private link.
  if (process.env.KAUZL_PHONE === '1') {
    const phonePort = Number(process.env.PHONE_PORT) || port + 1;
    const key = phoneKey(app.store.dir);
    createServer(createPhoneDoor({ handle: app.handle, key, port })).listen(phonePort, '0.0.0.0', () => {
      const [link] = phoneLinks(phonePort, key);
      if (!link) return console.log('  No Wi-Fi found, so a phone can’t connect yet.\n');
      console.log(`  On your phone, on the same Wi-Fi: point the camera at this code.\n\n${phoneCode(link)}\n\n  Or open ${link}\n  Keep it private. Leave this window open while you use the app.\n`);
    });
  }
}
