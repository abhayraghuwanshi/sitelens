// Where a site is hosted (Vercel, Netlify, Cloudflare Pages, Fly.io, Firebase App Hosting), as one shape:
// which hosts serve it, every production deploy, and the traffic the host itself counted.
// Each host's own module does the talking; this only lines them up for one site.

import { historyRange } from './github.mjs';
import { EngineError } from './engines.mjs';
import { KEPT, deployUrl } from './cloudflare-pages.mjs';

const DAY = 86_400_000;
const TTL = 10 * 60_000;
const NAMES = { vercel: 'Vercel', netlify: 'Netlify', 'cloudflare-pages': 'Cloudflare Pages', fly: 'Fly.io', firebase: 'Firebase App Hosting' };
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const startOf = (day) => Date.parse(`${day}T00:00:00Z`);
const FLY_OK = /^(complete|succeeded|successful)$/;
const FLY_FAILED = /^(failed|interrupted|errored)$/;

export function createHosting({ store, vercel, netlify, pages = null, fly, firebase, env = process.env, now = Date.now }) {
  const connected = async (host) => Boolean((await host.status()).tokenSource);
  const found = new Map(); // site id → { at, sig, hosts }

  // What decides the answer: the saved keys and links. A change looks again at once.
  const sigOf = (site, s) => JSON.stringify([site.host, s.sources?.vercelToken, s.sources?.netlifyToken, s.sources?.flyToken, s.sources?.cloudflarePagesToken, s.sources?.vercelOAuth?.installationId, s.vercel, s.netlify, s.cloudflarePages, s.fly, s.firebase?.links?.[site.id], env.VERCEL_TOKEN, env.NETLIFY_TOKEN, env.FLY_API_TOKEN]);

  // The hosts that serve a site. One that couldn't be asked is in `errors`, so it isn't mistaken for "not there".
  async function look(site) {
    if (!site || site.demo) return { hosts: [], errors: [] };
    const saved = await store.get();
    const hit = found.get(site.id);
    const sig = sigOf(site, saved);
    if (hit?.sig === sig && now() - hit.at < TTL) return hit.value;
    const errors = [];
    const ask = async (key, fn) => {
      try {
        return await fn();
      } catch (err) {
        errors.push({ key, name: NAMES[key], message: err.message });
        return null;
      }
    };
    const hosts = (await Promise.all([
      ask('vercel', async () => {
        if (!(await connected(vercel))) return null;
        const ids = (await vercel.matches([site]))[site.id]?.projectIds || [];
        const all = ids.length ? await vercel.projects() : [];
        const deploysOnly = (await vercel.status()).tokenSource === 'oauth';
        return ids.map((id) => all.find((x) => x.id === id)).filter(Boolean)
          .map((p) => ({ key: 'vercel', id: p.id, project: p.name, analytics: Boolean(p.webAnalytics?.enabled), deploysOnly }));
      }),
      ask('netlify', async () => {
        if (!(await connected(netlify))) return null;
        const ids = (await netlify.matches([site]))[site.id]?.siteIds || [];
        const all = ids.length ? await netlify.sites() : [];
        return ids.map((id) => all.find((x) => x.id === id)).filter(Boolean).map((p) => ({ key: 'netlify', id: p.id, project: p.name, account: p.account }));
      }),
      ask('cloudflare-pages', async () => {
        if (!pages || !(await connected(pages))) return null;
        const ids = (await pages.matches([site]))[site.id]?.projects || [];
        const all = ids.length ? await pages.projects() : [];
        return ids.map((id) => all.find((x) => x.id === id)).filter(Boolean).map((p) => ({ key: 'cloudflare-pages', id: p.id, project: p.name }));
      }),
      ask('fly', async () => {
        if (!(await connected(fly))) return null;
        const ids = (await fly.matches([site]))[site.id]?.apps || [];
        const all = ids.length ? await fly.apps() : [];
        return ids.map((id) => all.find((x) => x.name === id)).filter(Boolean).map((p) => ({ key: 'fly', id: p.name, project: p.name, org: p.org }));
      }),
      ask('firebase', async () => {
        const link = saved.firebase?.links?.[site.id];
        return link ? { key: 'firebase', id: link.service, project: link.service, console: `https://console.firebase.google.com/project/${link.project}/apphosting` } : null;
      }),
    ])).flat().filter(Boolean).map((h) => ({ ...h, name: NAMES[h.key] }));
    const value = { hosts, errors };
    // A host that couldn't be asked is asked again next time.
    if (!errors.length) found.set(site.id, { at: now(), sig, value });
    return value;
  }

  // Production deploys between two days, newest first: { list: [{ id, at, date, label, url, ok }], from }.
  // `from` is the first day the host still knows about: before it, there's nothing to count.
  async function deploysOf(host, site, from, to) {
    const since = startOf(from);
    const until = startOf(to) + DAY - 1;
    const inside = (d) => d.at >= since && d.at <= until;
    const kept = (all, limit) => (all.length >= limit ? isoDay(Math.min(...all.map((d) => d.created)) + DAY) : '');
    if (host.key === 'vercel') {
      const list = [];
      let end = until;
      let first = '';
      for (let page = 0; page < 5; page += 1) {
        const batch = await vercel.deployments(host.id, { limit: 100, target: 'production', since, until: end });
        list.push(...batch);
        first = kept(batch, 100);
        if (!first) break;
        end = Math.min(...batch.map((d) => d.created)) - 1;
      }
      return { from: first > from ? first : from, list: list.filter((d) => d.state === 'READY' || d.state === 'ERROR').map((d) => ({
        id: d.id, at: d.created, label: d.commit || d.sha || d.id.slice(-6), url: d.inspectUrl || `https://${d.url}`, ok: d.state === 'READY' })) };
    }
    if (host.key === 'netlify') {
      const all = await netlify.deploys(host.id);
      const first = kept(all, 100);
      return { from: first > from ? first : from, list: all.filter((d) => d.context === 'production' && ['ready', 'error', 'failed'].includes(d.state))
        .map((d) => ({ id: d.id, at: d.created, label: d.commit || d.id.slice(-6), url: `https://app.netlify.com/sites/${encodeURIComponent(host.project)}/deploys/${encodeURIComponent(d.id)}`, ok: d.state === 'ready' })).filter(inside) };
    }
    if (host.key === 'cloudflare-pages') {
      const all = await pages.deploys(host.id);
      const first = kept(all, KEPT);
      return { from: first > from ? first : from, list: all.filter((d) => d.state === 'ready' || d.state === 'failed')
        .map((d) => ({ id: d.id, at: d.created, label: d.commit || d.sha || d.id.slice(0, 8), url: deployUrl(host.id, d.id), ok: d.state === 'ready' })).filter(inside) };
    }
    if (host.key === 'fly') {
      const all = await fly.releases(host.id);
      const first = kept(all, 50);
      return { from: first > from ? first : from, list: all.filter((r) => FLY_OK.test(r.status) || FLY_FAILED.test(r.status))
        .map((r) => ({ id: `v${r.version}`, at: r.created, label: r.description || `Version ${r.version}`, url: `https://fly.io/apps/${host.id}/releases`, ok: FLY_OK.test(r.status) })).filter(inside) };
    }
    const link = (await firebase.status()).links.find((l) => l.siteId === site.id);
    const first = link?.dataStart ? isoDay(link.dataStart) : to;
    const list = await firebase.annotations({ from, to, scopes: [`site:${site.id}`] });
    return { from: first > from ? first : from, list: list.map((d) => ({ id: d.id, at: startOf(d.date), label: d.label.replace(/^Deploy: /, ''), url: d.url, ok: true })) };
  }

  // What the host itself counted, as { numbers, lists, note }. A number with `days` (one value a day,
  // null for a day the host can't tell) can be charted.
  async function trafficOf(host, site, range) {
    if (host.key === 'vercel') {
      if (host.deploysOnly) return { numbers: [], lists: [], note: '' }; // costOf says why
      if (!host.analytics) return { numbers: [], lists: [], note: 'Turn on Web Analytics for this project in Vercel to see its visitors here.' };
      const a = await vercel.analytics(host.id, range.key);
      return {
        numbers: [{ key: 'visitors', label: 'Visitors', value: a.totals.visitors, days: a.series.visitors }, { key: 'views', label: 'Page views', value: a.totals.pageviews, days: a.series.pageviews }],
        lists: [
          { key: 'pages', label: 'Pages', rows: (a.pages || []).map((r) => ({ name: r.path, value: r.views })) },
          { key: 'sources', label: 'Sources', rows: (a.referrers || []).filter((r) => r.host).map((r) => ({ name: r.host, value: r.views })) },
        ],
        note: a.dataStart > range.start ? `Your Vercel plan keeps visitors from ${a.dataStart}.` : '',
      };
    }
    if (host.key === 'fly') {
      // Each day's use is extra: without it the last day's traffic still shows.
      const [t, use] = await Promise.all([fly.traffic(host.id, host.org), useOf(host)]);
      const days = (key) => range.dates.map((d) => use.days.get(d)?.[key] ?? null);
      const last = (key) => [...use.days.values()].findLast((d) => Number.isFinite(d[key]))?.[key] ?? null;
      const size = (key, label, note) => (last(key) === null ? [] : [{ key, label, value: last(key), unit: 'bytes', of: last(`${key}Total`), meta: note, days: days(key) }]);
      return {
        numbers: [
          { key: 'requests', label: 'Requests', value: t.requests, meta: `last 24 hours${t.errors ? ` · ${t.errors} failed` : ''}`, days: days('requests') },
          { key: 'speed', label: 'Slowest 5%', value: t.p95ms, unit: 'ms', meta: 'last 24 hours' },
          ...size('memory', 'Memory', 'most today'),
          ...size('disk', 'Disk', ''),
        ],
        lists: [],
        note: use.error ? `Couldn’t read memory and disk: ${use.error}` : '',
      };
    }
    if (host.key === 'firebase') {
      const o = await firebase.overview(site.id, range.key);
      return {
        numbers: [
          { key: 'people', label: 'Pages opened by people', value: o.totals.human, days: o.series.human },
          { key: 'ai', label: 'Pages read by AI bots', value: o.totals.ai, days: o.series.ai },
          { key: 'errors', label: 'Failed requests', value: o.totals.errors5xx, days: o.series.errors5xx },
          { key: 'speed', label: 'Slowest 5%', value: o.totals.p95, unit: 'ms' },
        ],
        lists: [
          { key: 'pages', label: 'Pages', rows: (o.humanPaths || []).map((r) => ({ name: r.path, value: r.hits })) },
          { key: 'sources', label: 'Sources', rows: (o.referrers || []).map((r) => ({ name: r.host, value: r.hits })) },
        ],
        note: o.syncError || '',
      };
    }
    return { numbers: [], lists: [], note: '' };
  }

  const useOf = async (host) => {
    try {
      return { days: await fly.usage(host.id, host.org), error: '' };
    } catch (err) {
      return { days: new Map(), error: err.message };
    }
  };

  // The answer, or the error itself: a cost that can't be read is a note, not a broken page.
  const attempt = async (fn) => {
    try {
      return await fn();
    } catch (err) {
      return err;
    }
  };

  // What a host costs, as far as it says: { amount, currency, kind, parts, days, note, url }.
  // kind 'estimate' is 30 days at list price, 'charged' is what was billed in the period, and
  // 'none' means the host doesn't share it. amount is null when it can't be told.
  async function costOf(host, range) {
    const none = (note, url = '') => ({ amount: null, currency: 'USD', kind: 'none', parts: [], days: null, note, url });
    if (host.key === 'fly') {
      const url = `https://fly.io/apps/${host.id}`;
      const c = await attempt(() => fly.cost(host.id));
      if (c instanceof Error) return none(`Couldn’t work out the cost: ${c.message}`, url);
      const note = c.unpriced.length ? `Fly doesn’t list a price for ${c.unpriced.join(' and ')}, so there’s no total.`
        : `The cost is an estimate: what’s running now, for 30 days at Fly’s list prices. Data transfer isn’t in it${c.stopped ? `, and neither ${c.stopped === 1 ? 'is a stopped machine' : `are ${c.stopped} stopped machines`}` : ''}.`;
      return { amount: c.amount, currency: c.currency, kind: 'estimate', parts: c.parts, days: null, note, url };
    }
    if (host.key === 'vercel') {
      const url = 'https://vercel.com/dashboard/usage';
      // Vercel has no permission for visits that a sign-in could ask for, and charges need a paid plan's.
      if (host.deploysOnly) return none('Signing in to Vercel shows deploys. To see visits and charges too, use an access token instead: Account → Connections → Vercel.', url);
      const c = await attempt(() => vercel.charges(host.id, range.key));
      if (c instanceof Error) return none(`Vercel didn’t share this project’s charges: ${c.message}`, url);
      if (!c.any) return none('Vercel has no charges on record for this period. That’s usual on its free plan.', url);
      if (!c.tagged) return none('Vercel’s charges don’t say which project they’re for.', url);
      return { amount: c.amount, currency: c.currency, kind: 'charged', parts: c.parts, days: range.dates.map((d) => c.days.get(d) || 0), note: 'The cost is what Vercel charged for this project. A plan’s own fee may not be in it.', url };
    }
    if (host.key === 'netlify') return none('Netlify doesn’t share what a site costs. Your bill is in Netlify.', 'https://app.netlify.com');
    if (host.key === 'cloudflare-pages') return none('Cloudflare doesn’t share what a site costs. Your bill is in Cloudflare.', 'https://dash.cloudflare.com/?to=/:account/billing');
    return none('Google doesn’t share what one app costs. Your bill is in Google Cloud.', 'https://console.cloud.google.com/billing');
  }

  // Everything about one host of a site, for its page.
  async function pageOf(host, site, range) {
    const problems = [];
    const read = async (fn) => {
      try {
        return await fn();
      } catch (err) {
        problems.push(err.message);
        return null;
      }
    };
    const [deploys, traffic, cost, plan] = await Promise.all([
      read(() => deploysOf(host, site, range.start, range.end)),
      read(() => trafficOf(host, site, range)),
      costOf(host, range),
      host.key === 'netlify' ? attempt(() => netlify.plan(host.account)).then((p) => (p instanceof Error ? '' : p)) : '',
    ]);
    const good = deploys?.list.filter((d) => d.ok) || [];
    const perDay = new Map();
    for (const d of good) perDay.set(isoDay(d.at), (perDay.get(isoDay(d.at)) || 0) + 1);
    return {
      item: `${host.key}:${host.id}`, key: host.key, name: host.name, project: host.project, plan, console: host.console || '', problems, cost, traffic,
      site: { id: site.id, label: site.label || site.host || site.id },
      deploys: deploys && {
        count: good.length, failed: deploys.list.length - good.length, from: deploys.from, latest: deploys.list.slice(0, 10),
        days: range.dates.map((d) => (d < deploys.from ? null : perDay.get(d) || 0)),
        failedDays: range.dates.map((d) => (d < deploys.from ? null : deploys.list.filter((x) => !x.ok && isoDay(x.at) === d).length)),
      },
    };
  }

  return {
    // Does this site have a host? From what's already known; an unknown site is looked up for next time.
    known(site) {
      if (site.demo) return false;
      const hit = found.get(site.id);
      if (!hit || now() - hit.at > TTL) look(site).catch(() => {});
      return Boolean(hit?.value.hosts.length);
    },
    look,
    // What each host of these sites costs, when it says; one that serves two sites is once.
    async costs(sites) {
      const range = historyRange('28d', now());
      const hosts = new Map();
      for (const site of sites) for (const h of (await look(site)).hosts) if (!hosts.has(`${h.key}:${h.id}`)) hosts.set(`${h.key}:${h.id}`, { ...h, siteId: site.id });
      return (await Promise.all([...hosts.values()].map(async (h) => ({ ...h, cost: await costOf(h, range) })))).filter((h) => h.cost.amount > 0);
    },
    async overview(site, rangeKey) {
      const range = historyRange(rangeKey, now());
      const { hosts, errors } = await look(site);
      return { range, errors, hosts: await Promise.all(hosts.map((host) => pageOf(host, site, range))) };
    },
    // Every site's hosts. A project that serves two sites is listed once, under the first.
    async all(rangeKey) {
      const range = historyRange(rangeKey, now());
      const errors = new Map();
      const jobs = new Map();
      for (const site of await store.sites()) {
        const got = await look(site);
        for (const e of got.errors) errors.set(e.key, e);
        for (const host of got.hosts) if (!jobs.has(`${host.key}:${host.id}`)) jobs.set(`${host.key}:${host.id}`, [host, site]);
      }
      return { range, errors: [...errors.values()], hosts: await Promise.all([...jobs.values()].map(([host, site]) => pageOf(host, site, range))) };
    },
    // Every linked Fly app for the alerts: how full its disk and memory are. The other hosts don't say.
    // An app that couldn't be read has `error` instead.
    async check() {
      if (!(await connected(fly))) return [];
      const jobs = new Map();
      for (const site of await store.sites()) {
        const got = await look(site);
        const failed = got.errors.find((e) => e.key === 'fly');
        if (failed) throw new EngineError(failed.message);
        for (const host of got.hosts) if (host.key === 'fly' && !jobs.has(host.id)) jobs.set(host.id, [host, site]);
      }
      return Promise.all([...jobs.values()].map(async ([host, site]) => {
        const app = { id: `fly:${host.id}`, name: host.project, platform: host.name, siteId: site.id, url: `https://fly.io/apps/${host.id}`, use: [], error: '' };
        const room = await attempt(() => fly.room(host.id, host.org));
        if (room instanceof Error) return { ...app, error: room.message };
        return { ...app, use: ['disk', 'memory'].filter((key) => room[key]).map((key) => ({ key, ...room[key] })) };
      }));
    },
    // Fly forgets each day after about two weeks, so it's read twice a day whether or not anyone looks.
    start() {
      const run = async () => {
        if (!(await connected(fly))) return;
        for (const site of await store.sites()) for (const host of (await look(site)).hosts) if (host.key === 'fly') await useOf(host);
      };
      const quietly = () => run().catch(() => {});
      quietly();
      const timer = setInterval(quietly, DAY / 2);
      timer.unref();
      return () => clearInterval(timer);
    },
    // Successful production deploys a day, for a "deploys" goal: { days: Map(date → n), from }. Null when the site has no host.
    async deployDays(site, from, to) {
      const { hosts, errors } = await look(site);
      if (!hosts.length) {
        if (errors.length) throw new EngineError(`${errors[0].name}: ${errors[0].message}`);
        return null;
      }
      const all = await Promise.all(hosts.map((h) => deploysOf(h, site, from, to)));
      const days = new Map();
      for (const d of all.flatMap((x) => x.list)) if (d.ok) days.set(isoDay(d.at), (days.get(isoDay(d.at)) || 0) + 1);
      return { days, from: all.map((x) => x.from).sort().at(-1) };
    },
  };
}

export function hostingRoutes({ hosting, siteOr404 }) {
  return [
    ['GET', /^\/api\/hosting$/, async ({ query }) => hosting.all(query.get('range') || '28d')],
    ['GET', /^\/api\/hosting\/([\w-]+)$/, async ({ match, query }) => hosting.overview(await siteOr404(match[1]), query.get('range') || '28d')],
  ];
}
