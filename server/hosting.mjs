// Where a site is hosted (Vercel, Netlify, Fly.io, Firebase App Hosting), as one shape:
// which hosts serve it, every production deploy, and the traffic the host itself counted.
// Each host's own module does the talking; this only lines them up for one site.

import { historyRange } from './github.mjs';
import { EngineError } from './engines.mjs';

const DAY = 86_400_000;
const TTL = 10 * 60_000;
const NAMES = { vercel: 'Vercel', netlify: 'Netlify', fly: 'Fly.io', firebase: 'Firebase App Hosting' };
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const startOf = (day) => Date.parse(`${day}T00:00:00Z`);
const FLY_OK = /^(complete|succeeded|successful)$/;
const FLY_FAILED = /^(failed|interrupted|errored)$/;

export function createHosting({ store, vercel, netlify, fly, firebase, env = process.env, now = Date.now }) {
  const found = new Map(); // site id → { at, sig, hosts }

  // What decides the answer: the saved keys and links. A change looks again at once.
  const sigOf = (site, s) => JSON.stringify([site.host, s.sources?.vercelToken, s.sources?.netlifyToken, s.sources?.flyToken, s.sources?.vercelOAuth, s.vercel, s.netlify, s.fly, s.firebase?.links?.[site.id], env.VERCEL_TOKEN, env.NETLIFY_TOKEN, env.FLY_API_TOKEN]);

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
    const connected = async (host) => Boolean((await host.status()).tokenSource);
    const hosts = (await Promise.all([
      ask('vercel', async () => {
        if (!(await connected(vercel))) return null;
        const id = (await vercel.matches([site]))[site.id]?.projectId;
        const p = id && (await vercel.projects()).find((x) => x.id === id);
        return p ? { key: 'vercel', id, project: p.name, analytics: Boolean(p.webAnalytics?.enabled) } : null;
      }),
      ask('netlify', async () => {
        if (!(await connected(netlify))) return null;
        const id = (await netlify.matches([site]))[site.id]?.siteId;
        const p = id && (await netlify.sites()).find((x) => x.id === id);
        return p ? { key: 'netlify', id, project: p.name } : null;
      }),
      ask('fly', async () => {
        if (!(await connected(fly))) return null;
        const id = (await fly.matches([site]))[site.id]?.app;
        const p = id && (await fly.apps()).find((x) => x.name === id);
        return p ? { key: 'fly', id, project: p.name, org: p.org } : null;
      }),
      ask('firebase', async () => {
        const link = saved.firebase?.links?.[site.id];
        return link ? { key: 'firebase', id: link.service, project: link.service, console: `https://console.firebase.google.com/project/${link.project}/apphosting` } : null;
      }),
    ])).filter(Boolean).map((h) => ({ ...h, name: NAMES[h.key] }));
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

  // What the host itself counted: up to four numbers and one chart. Null where the host counts nothing.
  async function trafficOf(host, site, range) {
    if (host.key === 'vercel') {
      if (!host.analytics) return { numbers: [], chart: null, note: 'Turn on Web Analytics for this project in Vercel to see its visitors here.' };
      const a = await vercel.analytics(host.id, range.key);
      return {
        numbers: [{ label: 'Visitors', value: a.totals.visitors }, { label: 'Page views', value: a.totals.pageviews }],
        chart: { title: 'Visitors a day', dates: a.range.dates, values: a.series.visitors },
        note: a.dataStart > range.start ? `Your Vercel plan keeps visitors from ${a.dataStart}.` : '',
      };
    }
    if (host.key === 'fly') {
      const t = await fly.traffic(host.id, host.org);
      const by = new Map(t.days.map((d) => [d.date, d.requests]));
      return {
        numbers: [{ label: 'Requests', value: t.requests, meta: 'last 24 hours' }, { label: 'Failed requests', value: t.errors, meta: 'last 24 hours' }, { label: 'Slowest 5%', value: t.p95ms, unit: 'ms', meta: 'last 24 hours' }],
        chart: t.days.length ? { title: 'Requests a day', dates: range.dates.slice(-7), values: range.dates.slice(-7).map((d) => by.get(d) ?? null) } : null,
        note: '',
      };
    }
    if (host.key === 'firebase') {
      const o = await firebase.overview(site.id, range.key);
      return {
        numbers: [{ label: 'Pages opened by people', value: o.totals.human }, { label: 'Pages read by AI bots', value: o.totals.ai }, { label: 'Failed requests', value: o.totals.errors5xx }, { label: 'Slowest 5%', value: o.totals.p95, unit: 'ms' }],
        chart: { title: 'Pages opened by people a day', dates: o.range.dates, values: o.series.human },
        note: o.syncError || '',
      };
    }
    return { numbers: [], chart: null, note: '' };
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
    async overview(site, rangeKey) {
      const range = historyRange(rangeKey, now());
      const { hosts, errors } = await look(site);
      return {
        range,
        errors,
        hosts: await Promise.all(hosts.map(async (host) => {
          const problems = [];
          const read = (fn) => fn().catch((err) => { problems.push(err.message); return null; });
          const [deploys, traffic] = await Promise.all([read(() => deploysOf(host, site, range.start, range.end)), read(() => trafficOf(host, site, range))]);
          const good = deploys?.list.filter((d) => d.ok) || [];
          return {
            key: host.key, name: host.name, project: host.project, console: host.console || '', problems,
            deploys: deploys && { count: good.length, failed: deploys.list.length - good.length, from: deploys.from, latest: deploys.list.slice(0, 10) },
            traffic,
          };
        })),
      };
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
    ['GET', /^\/api\/hosting\/([\w-]+)$/, async ({ match, query }) => hosting.overview(await siteOr404(match[1]), query.get('range') || '28d')],
  ];
}
