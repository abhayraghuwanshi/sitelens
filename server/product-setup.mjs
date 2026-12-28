// Product setup: the provider choices behind each journey stage, and saving a
// product together with the hosting links its deploy feed needs. Firebase and
// Vercel links stay keyed by site (that's how their syncs store history), so a
// product's hosts are written through to them on save.

import { REGISTRARS, HOSTING } from './products.mjs';
import { ValidationError } from './store.mjs';

// RDAP registrar names → REGISTRARS keys.
export function registrarKey(name = '') {
  const n = String(name).toLowerCase();
  if (/hostinger/.test(n)) return 'hostinger';
  if (/cloudflare/.test(n)) return 'cloudflare';
  if (/godaddy|wild west/.test(n)) return 'godaddy';
  if (/namecheap/.test(n)) return 'namecheap';
  if (/porkbun/.test(n)) return 'porkbun';
  if (/squarespace|google/.test(n)) return 'squarespace';
  return n ? 'other' : '';
}

// Best guess at who serves a host from its DNS answers. A guess, shown as one.
export function guessHosting(dns) {
  if (!dns) return '';
  const cname = (dns.cname || []).join(' ');
  const a = dns.a || [];
  if (/vercel-dns\.com|vercel\.app/.test(cname) || a.includes('76.76.21.21')) return 'vercel';
  if (/netlify/.test(cname) || a.includes('75.2.60.5')) return 'netlify';
  if (/github\.io/.test(cname) || a.some((ip) => /^185\.199\.1(08|09|10|11)\.153$/.test(ip))) return 'github-pages';
  if (/pages\.dev/.test(cname)) return 'cloudflare-pages';
  if (/\.fly\.dev\.?(\s|$)/.test(cname)) return 'fly';
  if (/web\.app|firebaseapp\.com|hosted\.app/.test(cname) || a.some((ip) => /^35\.219\.200\.|^199\.36\.158\.100$/.test(ip))) return 'firebase';
  return '';
}

export function createProductSetup({ products, store, firebase, vercel, netlify = null, fly = null, journey, mentions, outcomes = null }) {
  // A deploy source's picker: connected or not, its list, and which item each site uses.
  async function hostList(source, list, pick = (m) => m.app) {
    if (!source) return { connected: false, items: [], matches: {} };
    const status = await source.status().catch(() => ({ tokenSource: '' }));
    if (!status.tokenSource) return { connected: false, items: [], matches: {} };
    try {
      const items = await list();
      const matched = await source.matches(await store.sites());
      return { connected: true, items, matches: Object.fromEntries(Object.entries(matched).map(([siteId, m]) => [siteId, pick(m) || ''])) };
    } catch (err) {
      return { connected: true, items: [], matches: {}, error: err.message };
    }
  }

  async function options() {
    const base = await products.options();
    const [fb, vc, mention] = await Promise.all([
      firebase.status().catch(() => ({ links: [] })),
      vercel.status().catch(() => ({ tokenSource: '' })),
      mentions.overview({ rangeKey: '7d' }).then((o) => o.sources).catch(() => ({})),
    ]);
    // Netlify sites and Fly.io apps, when connected, to pick from like Vercel projects.
    const [netlifyState, flyState] = await Promise.all([
      hostList(netlify, async () => (await netlify.sites()).map((x) => ({ id: x.id, name: x.name, domain: x.customDomain || x.url.replace(/^https?:\/\//, '') })), (m) => m.siteId),
      hostList(fly, async () => (await fly.apps()).map((a) => ({ id: a.name, name: a.name, domain: a.domains[0] || a.hostname }))),
    ]);
    let vercelProjects = [];
    let vercelError = '';
    let vercelMatches = {};
    if (vc.tokenSource) {
      try {
        vercelProjects = (await vercel.projects()).map((p) => ({ id: p.id, name: p.name, domains: p.domains || [] }));
        vercelMatches = await vercel.matches(await store.sites());
      } catch (err) {
        vercelError = err.message;
      }
    }
    return {
      ...base,
      registrars: Object.entries(REGISTRARS).map(([key, r]) => ({ key, ...r })),
      hosting: Object.entries(HOSTING).map(([key, h]) => ({ key, ...h })),
      firebase: { links: fb.links.map((l) => ({ siteId: l.siteId, project: l.project, service: l.service, location: l.location })) },
      vercel: {
        connected: Boolean(vc.tokenSource),
        error: vercelError,
        projects: vercelProjects,
        matches: Object.fromEntries(Object.entries(vercelMatches).map(([siteId, m]) => [siteId, m.projectId || ''])),
      },
      netlify: netlifyState,
      fly: flyState,
      community: {
        hn: { ready: true },
        reddit: { ready: Boolean(mention.reddit?.ready) },
        ph: { ready: Boolean(mention.ph?.ready) },
      },
    };
  }

  // What a domain says about itself: registrar, DNS host, likely hosting, SSL.
  async function detect(host, { fresh = false } = {}) {
    const name = String(host || '').trim().toLowerCase();
    if (!/^[a-z0-9.-]{4,253}$/.test(name)) throw new ValidationError('Type a domain like example.com.');
    const info = await journey.domainInfo(name, fresh);
    return {
      name,
      registrar: registrarKey(info.rdap?.registrar),
      registrarName: info.rdap?.registrar || '',
      expires: info.rdap?.expires || null,
      dnsHost: info.dnsHost,
      hosting: guessHosting(info.dns),
      resolves: Boolean(info.dns && (info.dns.a.length || info.dns.aaaa.length || info.dns.cname.length)),
      ssl: info.tls ? { validTo: info.tls.validTo, issuer: info.tls.issuer, trusted: info.tls.trusted } : null,
      errors: { rdap: info.rdapError, dns: info.dnsError, tls: info.tlsError },
    };
  }

  // Saves the product, then points the site at the backend, project or app picked on each of its hosts.
  // `hostsBefore`: the hosts the form opened with. One that's gone since is unlinked; one the
  // form never showed is left alone.
  async function save(input) {
    const product = await products.save(input);
    const { siteId, hosts = [] } = product;
    const linked = [];
    const unlinked = [];
    if (siteId) {
      const matchers = { vercel: [vercel, 'projectId'], netlify: [netlify, 'siteId'], fly: [fly, 'app'] };
      for (const h of hosts) {
        if (h.firebase) {
          const current = (await firebase.status()).links.find((l) => l.siteId === siteId);
          // Linking the same backend again would wipe the site's log history.
          if (current && current.project === h.firebase.project && current.service === h.firebase.service) continue;
          await firebase.setLink(siteId, h.firebase);
          linked.push('firebase');
        }
        const [source, field] = matchers[h.provider] || [];
        if (source && h[h.provider]) {
          await source.setMatch(siteId, h[h.provider][field]);
          linked.push(h.provider);
        }
      }
      for (const was of Array.isArray(input.hostsBefore) ? input.hostsBefore : []) {
        const key = was?.provider;
        const kept = hosts.find((h) => h.provider === key);
        if (key === 'firebase' && was.firebase && !kept) {
          await firebase.setLink(siteId, null);
          unlinked.push(key);
        } else if (Object.hasOwn(matchers, key) && matchers[key][0] && was[key] && !kept?.[key]) {
          await matchers[key][0].setMatch(siteId, '');
          unlinked.push(key);
        }
      }
    }
    journey.clear?.(product.id);
    outcomes?.clear(product.id);
    return { ...product, linked, unlinked };
  }

  return { options, detect, save };
}

export function productSetupRoutes({ setup }) {
  return [
    ['GET', /^\/api\/products\/setup$/, async () => setup.options()],
    ['GET', /^\/api\/products\/detect$/, async ({ query }) => setup.detect(query.get('host'), { fresh: query.has('fresh') })],
    ['POST', /^\/api\/products\/setup$/, async ({ body }) => setup.save(body)],
  ];
}
