// Alerts & daily digest: compares each source's latest day with its trailing
// window, keeps a deduped feed in studio.json, and delivers new alerts (and a
// once-a-day digest) to the in-app feed, a macOS notification and an optional
// Slack/Discord-compatible webhook.
//
// Local sources (GitHub db, Web Store snapshots) are checked every hour; GA4 and
// Search Console are checked once a day after `digestHour`, to stay well inside
// the Data API quota.

import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { runReport } from './ga-limit.mjs';
import { hostFilter } from '../shared/sitelens/reports.js';
import { isApp } from '../shared/stores.js';
import { limitFigure } from './limits.mjs';
import { alertHandles } from './handles.mjs';
import { ValidationError } from './store.mjs';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const MAX_ALERTS = 300;
const MAX_DIGESTS = 14;

export const DEFAULT_RULES = Object.freeze({
  traffic: { enabled: true, pct: 0.5, minVolume: 20, z: 2 },
  search: { enabled: true, pct: 0.5, minVolume: 10, z: 2 },
  installs: { enabled: true, pct: 1, minVolume: 3, z: 2 },
  extUsers: { enabled: true, pct: 0.05, minDrop: 3 },
  rating: { enabled: true, minDrop: 0.1 },
  stars: { enabled: true, minGain: 3, multiple: 3 },
  issues: { enabled: true, minNew: 1 },
  mentions: { enabled: true, minPoints: 0 },
  // `full`: how much of a limit is used before it's worth a warning.
  databases: { enabled: true, full: 0.8 },
  hosting: { enabled: true, full: 0.8 },
  // Thresholds live on each goal in the site's .sitelens.yml.
  goals: { enabled: true },
});

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  digestHour: 9,
  desktop: true,
  webhookUrl: '',
  includeDemo: false,
  rules: DEFAULT_RULES,
});

export const RULE_LABELS = {
  traffic: 'Sessions & users (GA4, Plausible or PostHog)',
  search: 'Search Console clicks',
  installs: 'Web Store listing installs',
  extUsers: 'Extension users drop',
  rating: 'Store rating drop',
  stars: 'GitHub stars spike',
  issues: 'New GitHub issues',
  mentions: 'New mentions (HN, Reddit, Product Hunt)',
  goals: 'Goals marked alert: in .sitelens.yml',
  databases: 'Databases nearly full, paused or not answering',
  hosting: 'Fly.io disk or memory nearly full',
};

/* ---------- Pure helpers (unit-tested) ---------- */

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function stdev(xs) {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1));
}

// Latest value vs its trailing window. Fires when the change against the last
// 7 days' average passes `pct`, the bigger side has at least `minVolume`, and
// (when the 28-day window varies at all) the z-score passes `z`.
export function detectAnomaly(value, history, rule) {
  const window28 = history.slice(-28);
  const window7 = history.slice(-7);
  if (window7.length < 3) return null;
  const avg7 = mean(window7);
  const avg28 = mean(window28);
  const sd = stdev(window28);
  if (Math.max(value, avg7) < rule.minVolume) return null;
  const change = avg7 ? (value - avg7) / avg7 : value > 0 ? Infinity : 0;
  if (Math.abs(change) < rule.pct) return null;
  const z = sd ? (value - avg28) / sd : null;
  if (z !== null && Math.abs(z) < rule.z) return null;
  return { direction: value > avg7 ? 'up' : 'down', value, avg7, avg28, change, z };
}

// Drop of the latest point against the best of the previous `lookback` points.
export function detectDrop(latest, previous, { pct = 0, minDrop = 0 }) {
  const values = previous.filter((v) => typeof v === 'number');
  if (typeof latest !== 'number' || !values.length) return null;
  const peak = Math.max(...values);
  const drop = peak - latest;
  if (drop < minDrop || drop <= 0) return null;
  if (pct && peak > 0 && drop / peak < pct) return null;
  return { peak, latest, drop, change: peak ? -drop / peak : 0 };
}

// Stars gained since yesterday vs the average daily gain over the window.
export function detectStarSpike(series, rule) {
  if (series.length < 2) return null;
  const gains = series.slice(1).map((v, i) => Math.max(0, v - series[i]));
  const gain = gains.at(-1);
  const avg = mean(gains.slice(0, -1).slice(-28));
  if (gain < rule.minGain || gain < rule.multiple * avg) return null;
  return { gain, avg, total: series.at(-1) };
}

// Daily series with gaps filled; GA4 omits zero rows.
export function denseSeries(rows, dates, field) {
  const byDate = new Map(rows.map((r) => [normDate(r.date), Number(r[field]) || 0]));
  return dates.map((d) => byDate.get(d) || 0);
}

export function normDate(raw) {
  const d = String(raw || '').replace(/\D/g, '').slice(0, 8);
  return d.length === 8 ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : '';
}

export function localDay(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// The `count` local days ending `endOffset` days before `ms` (oldest first).
export function lastDays(ms, count, endOffset = 1) {
  return Array.from({ length: count }, (_, i) => localDay(ms - (endOffset + count - 1 - i) * DAY));
}

export function normalizeSettings(input = {}) {
  const base = { ...DEFAULT_SETTINGS, ...input };
  const hour = Math.round(Number(base.digestHour));
  const webhookUrl = String(base.webhookUrl || '').trim();
  if (webhookUrl && !/^https:\/\/[^\s/]+\/\S*$/.test(webhookUrl)) throw new ValidationError('The webhook URL must start with https://.');
  const rules = {};
  for (const [key, defaults] of Object.entries(DEFAULT_RULES)) {
    const given = input.rules?.[key] || {};
    rules[key] = {};
    for (const [field, value] of Object.entries(defaults)) {
      if (field === 'enabled') rules[key].enabled = given.enabled === undefined ? value : Boolean(given.enabled);
      else rules[key][field] = Number.isFinite(Number(given[field])) && given[field] !== '' && given[field] !== null ? Math.max(0, Number(given[field])) : value;
    }
  }
  return {
    enabled: Boolean(base.enabled),
    digestHour: Number.isFinite(hour) ? Math.min(23, Math.max(0, hour)) : DEFAULT_SETTINGS.digestHour,
    desktop: Boolean(base.desktop),
    webhookUrl,
    includeDemo: Boolean(base.includeDemo),
    rules,
  };
}

// Adds only alerts whose key hasn't fired before; newest first, capped.
export function mergeAlerts(existing, candidates, cap = MAX_ALERTS) {
  const seen = new Set(existing.map((a) => a.key));
  const fresh = [];
  for (const c of candidates) {
    if (seen.has(c.key)) continue;
    seen.add(c.key);
    fresh.push(c);
  }
  return { fresh, all: [...fresh, ...existing].slice(0, cap) };
}

const pct = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%` : 'new');
const num = (v) => (Number.isInteger(v) ? v.toLocaleString('en-US') : Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 }));

export function digestText(digest) {
  const lines = [`Kauzl digest · ${digest.day}`];
  for (const s of digest.sites) {
    if (s.error) lines.push(`• ${s.label}: ${s.error}`);
    else lines.push(`• ${s.label}: ${num(s.sessions)} sessions (${pct(s.sessionsChange)} vs 7d), ${num(s.users)} users${s.clicks !== undefined ? `, ${num(s.clicks)} search clicks (${s.clicksDay})` : ''}`);
  }
  for (const e of digest.extensions) {
    // An App Store app has no user count.
    const facts = isApp(e.id) ? [e.installs !== undefined && `${num(e.installs)} App Store downloads`, e.rating && `${e.rating}★`]
      : [`${e.users === null ? '—' : num(e.users)} users`, e.rating && `${e.rating}★`, e.installs !== undefined && `${num(e.installs)} listing installs`];
    if (facts.some(Boolean)) lines.push(`• ${e.label}: ${facts.filter(Boolean).join(', ')}`);
  }
  if (digest.mentions) lines.push(`• Mentions: ${num(digest.mentions.count)} new${digest.mentions.top ? ` (top: ${digest.mentions.top})` : ''}`);
  if (digest.github) lines.push(`• GitHub: +${num(digest.github.stars)} stars, ${num(digest.github.views)} repo views${digest.github.top ? ` (top: ${digest.github.top})` : ''}`);
  lines.push(digest.alerts.length ? `${digest.alerts.length} alert${digest.alerts.length === 1 ? '' : 's'}: ${digest.alerts.map((a) => a.title).join('; ')}` : 'No alerts.');
  return lines.join('\n');
}

/* ---------- Desktop notifications ---------- */

// What a desktop notification says, in macOS's three parts: the title names
// what it's about, the subtitle what happened, the body the detail. Several
// items go one per line, never run together on one.
const clip = (text, n) => (text.length > n ? `${text.slice(0, n - 1).trimEnd()}…` : text);
const dayName = (day) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });

export function alertNotice(fresh) {
  if (fresh.length === 1) {
    const [a] = fresh;
    const label = a.subject?.label || '';
    // "New Tab by Cooldesk: users down 3 (-6%)" → title the label, subtitle the rest.
    const what = label && a.title.startsWith(`${label}: `) ? a.title.slice(label.length + 2) : a.title;
    return { title: label && what !== a.title ? label : 'Kauzl alert', subtitle: clip(what, 90), body: a.detail || '' };
  }
  const lines = fresh.slice(0, 3).map((a) => `• ${clip(a.title, 70)}`);
  if (fresh.length > 3) lines.push(`and ${fresh.length - 3} more in Alerts`);
  return { title: 'Kauzl', subtitle: `${fresh.length} new alerts`, body: lines.join('\n') };
}

export function digestNotice(digest) {
  const lines = [];
  for (const s of digest.sites) {
    if (s.error) lines.push(`${s.label}: couldn’t read`);
    else lines.push(`${s.label}: ${num(s.sessions)} visits${Number.isFinite(s.sessionsChange) ? ` (${pct(s.sessionsChange)})` : ''}`);
  }
  for (const e of digest.extensions) {
    if (e.users !== null) lines.push(`${e.label}: ${num(e.users)} users`);
    else if (isApp(e.id) && e.installs !== undefined) lines.push(`${e.label}: ${num(e.installs)} App Store downloads`);
  }
  const shown = lines.slice(0, 3);
  if (lines.length > 3) shown.push(`and ${lines.length - 3} more`);
  const alerts = digest.alerts.length;
  return {
    title: 'Kauzl daily digest',
    subtitle: `${dayName(digest.day)}${alerts ? ` · ${alerts} alert${alerts === 1 ? '' : 's'}` : ''}`,
    body: shown.join('\n') || 'No traffic to report.',
  };
}

/* ---------- Delivery ---------- */

// argv keeps the text out of the AppleScript source, so nothing needs escaping.
// macOS shows the title and subtitle on one line each and about two lines of body.
export function desktopNotify(title, body, { subtitle = '', exec = execFile, platform = process.platform } = {}) {
  if (platform !== 'darwin') return Promise.resolve({ ok: false, error: 'Desktop notifications need macOS.' });
  const script = 'on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv) subtitle (item 3 of argv)\nend run';
  return new Promise((resolve) => {
    exec('osascript', ['-e', script, String(title).slice(0, 120), String(body).slice(0, 400), String(subtitle).slice(0, 120)], { timeout: 10_000 }, (err) =>
      resolve(err ? { ok: false, error: err.message } : { ok: true }));
  });
}

// `text` for Slack, `content` for Discord; each ignores the other's field.
export async function postWebhook(url, text, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, content: text.slice(0, 1900), username: 'Kauzl' }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? { ok: true } : { ok: false, error: `Webhook answered ${res.status}.` };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/* ---------- The service ---------- */

export function createAlerts({
  store,
  engines,
  github,
  extensions,
  auth,
  listingProperty = null,
  appStore = null,
  mentions = null,
  siteConfig = null,
  plausible = null,
  posthog = null,
  cloudflare = null,
  cloudflareAnalytics = null,
  databases = null,
  hosting = null,
  fetchImpl = fetch,
  now = () => Date.now(),
  notify = null,
  report = runReport,
  log = console,
}) {
  const deliver = notify || {
    desktop: (title, body, opts) => desktopNotify(title, body, opts),
    webhook: (url, text) => postWebhook(url, text, fetchImpl),
  };
  let running = null;

  async function settings() {
    return normalizeSettings((await store.get()).alertSettings || {});
  }

  /* --- checks; each returns { alerts, digest } for one source --- */

  // Daily users reaching each goal, one GA4 report for the events and one per page.
  async function goalSeries(site, goals, dates) {
    const token = await auth.token();
    const host = hostFilter(site.host, { includeSubdomains: site.includeSubdomains });
    const ask = async (dimensions, filter) => (await report({
      token,
      propertyId: site.propertyId,
      body: {
        dateRanges: [{ startDate: dates[0], endDate: dates.at(-1) }],
        dimensions,
        metrics: [{ name: 'totalUsers' }],
        dimensionFilter: { andGroup: { expressions: [host, filter] } },
        limit: 5000,
      },
    })).rows || [];
    const names = goals.filter((g) => g.source === 'event').map((g) => g.match);
    const byEvent = names.length ? await ask([{ name: 'date' }, { name: 'eventName' }], { filter: { fieldName: 'eventName', inListFilter: { values: names } } }) : [];
    return Promise.all(goals.map(async (g) => denseSeries(
      g.source === 'event'
        ? byEvent.filter((r) => r.eventName === g.match)
        : await ask([{ name: 'date' }], { filter: { fieldName: 'pagePath', stringFilter: { matchType: 'BEGINS_WITH', value: g.match } } }),
      dates,
      'totalUsers',
    )));
  }

  async function checkGoals(site, goals, dates, day, t) {
    const product = ((await store.get()).products || []).find((p) => p.siteId === site.id);
    const series = await goalSeries(site, goals, dates);
    const alerts = [];
    goals.forEach((g, i) => {
      const { when, pct: threshold, min } = g.alert;
      const hit = detectAnomaly(series[i].at(-1), series[i].slice(0, -1), { pct: threshold, minVolume: min, z: 0 });
      if (!hit || (when === 'drop' && hit.direction !== 'down') || (when === 'spike' && hit.direction !== 'up')) return;
      alerts.push(alert(t, {
        key: `goal:${site.id}:${g.id}:${day}`, rule: 'goals', direction: hit.direction,
        subject: { type: 'site', id: site.id, label: site.label },
        link: product ? `#/outcomes/${product.id}` : `#/site/${site.id}/overview`,
        title: `${site.label}: ${g.label} ${hit.direction === 'up' ? 'jumped' : 'dropped'} ${pct(hit.change)}`,
        detail: `${num(hit.value)} users reached it on ${day} vs ${num(Math.round(hit.avg7 * 10) / 10)}/day over the previous 7 days. Watched because .sitelens.yml marks it alert.`,
        value: hit.value, baseline: hit.avg7, change: hit.change,
      }));
    });
    return alerts;
  }

  async function checkSites(cfg, t, day) {
    const out = { alerts: [], digest: [], errors: [] };
    const sites = (await store.sites()).filter((s) => cfg.includeDemo || !s.demo);
    const dates = lastDays(t, 29);
    for (const site of sites) {
      const row = { id: site.id, label: site.label };
      // The site's .sitelens.yml can tune or switch off its traffic and search rules.
      const own = await siteConfig?.applied(site);
      const rules = {
        traffic: { ...cfg.rules.traffic, ...own?.alerts?.traffic },
        search: { ...cfg.rules.search, ...own?.alerts?.search },
      };
      try {
        // GA4 when the site has a property; otherwise Plausible, then PostHog, if connected.
        let traffic = null;
        if (site.demo || site.propertyId) {
          const [p] = await engines.portfolio([site], '90d');
          if (p.error) throw new Error(p.error);
          traffic = {
            source: 'ga4',
            sessions: denseSeries(p.trend || [], dates, 'sessions'),
            users: denseSeries(p.trend || [], dates, 'activeUsers'),
          };
        } else if (plausible) {
          const pa = await plausible.analyticsForSite(site, '90d').catch((err) => {
            if (err.kind === 'needs-plausible' || err.kind === 'plausible-unmatched') return null;
            throw err;
          });
          if (pa) {
            traffic = {
              source: 'plausible',
              sessions: (pa.series.visits || []).slice(-dates.length),
              users: (pa.series.visitors || []).slice(-dates.length),
            };
          }
        }
        // No GA4 and no Plausible match: fall back to PostHog, if connected.
        if (!traffic && !site.demo && !site.propertyId && posthog) {
          const ph = await posthog.analyticsForSite(site, '90d').catch((err) => {
            if (err.kind === 'needs-posthog' || err.kind === 'posthog-unmatched') return null;
            throw err;
          });
          if (ph) {
            traffic = {
              source: 'posthog',
              sessions: (ph.series.sessions || ph.series.visits || []).slice(-dates.length),
              users: (ph.series.visitors || []).slice(-dates.length),
            };
          }
        }
        // No GA4/Plausible/PostHog match: fall back to Cloudflare Web Analytics, if connected.
        const cf = cloudflare || cloudflareAnalytics;
        if (!traffic && !site.demo && !site.propertyId && cf) {
          const ca = await cf.analyticsForSite(site, '90d').catch((err) => {
            if (err?.kind === 'needs-cloudflare' || err?.kind === 'cloudflare-unmatched' || String(err?.kind || '').includes('cloudflare')) return null;
            throw err;
          });
          if (ca) {
            traffic = {
              source: 'cloudflare',
              sessions: (ca.series?.visits || ca.series?.pageviews || ca.series?.uniqueVisits || []).slice(-dates.length),
              users: (ca.series?.visitors || ca.series?.uniqueVisits || []).slice(-dates.length),
            };
          }
        }
        if (traffic) {
          const { sessions, users } = traffic;
          Object.assign(row, { sessions: sessions.at(-1), users: users.at(-1), sessionsChange: change(sessions), source: traffic.source });
          if (rules.traffic.enabled) {
            for (const [metric, series] of [['sessions', sessions], ['users', users]]) {
              const hit = detectAnomaly(series.at(-1), series.slice(0, -1), rules.traffic);
              if (hit) out.alerts.push(alert(t, {
                key: `traffic:${site.id}:${metric}:${day}`, rule: 'traffic', direction: hit.direction,
                subject: { type: 'site', id: site.id, label: site.label }, link: `#/site/${site.id}/overview`,
                title: `${site.label}: ${metric} ${hit.direction === 'up' ? 'spiked' : 'dropped'} ${pct(hit.change)}`,
                detail: `${num(hit.value)} ${metric} on ${day} vs ${num(Math.round(hit.avg7))}/day over the previous 7 days${hit.z === null ? '' : ` (z ${hit.z.toFixed(1)})`}.`,
                value: hit.value, baseline: hit.avg7, change: hit.change,
              }));
            }
          }
        }
        if (site.searchSite) {
          const search = await engines.search(site, '28d');
          // Search Console lags 2–3 days: judge its latest complete day.
          const trend = (search.trend || []).filter((r) => normDate(r.date) < localDay(t));
          const clicks = trend.map((r) => Number(r.clicks) || 0);
          const lastDate = normDate(trend.at(-1)?.date);
          if (lastDate) Object.assign(row, { clicks: clicks.at(-1), clicksDay: lastDate });
          const hit = rules.search.enabled && clicks.length ? detectAnomaly(clicks.at(-1), clicks.slice(0, -1), rules.search) : null;
          if (hit) out.alerts.push(alert(t, {
            key: `search:${site.id}:clicks:${lastDate}`, rule: 'search', direction: hit.direction,
            subject: { type: 'site', id: site.id, label: site.label }, link: `#/site/${site.id}/search`,
            title: `${site.label}: search clicks ${hit.direction === 'up' ? 'up' : 'down'} ${pct(hit.change)}`,
            detail: `${num(hit.value)} clicks on ${lastDate} vs ${num(Math.round(hit.avg7))}/day over the previous 7 days.`,
            value: hit.value, baseline: hit.avg7, change: hit.change,
          }));
        }
      } catch (err) {
        row.error = err.message;
        out.errors.push(`${site.label}: ${err.message}`);
      }
      const watched = (own?.goals || []).filter((g) => g.alert);
      if (cfg.rules.goals.enabled && watched.length && !site.demo && site.propertyId) {
        try {
          out.alerts.push(...await checkGoals(site, watched, dates, day, t));
        } catch (err) {
          out.errors.push(`${site.label} goals: ${err.message}`);
        }
      }
      if (row.error || row.sessions !== undefined || row.clicks !== undefined) out.digest.push(row);
    }
    return out;
  }

  async function checkExtensions(cfg, t, { daily }) {
    const out = { alerts: [], digest: [], errors: [] };
    for (const ext of await extensions.list()) {
      const label = ext.title || ext.label || ext.id;
      const history = ext.history || [];
      const latest = history.at(-1);
      const row = { id: ext.id, label, users: latest?.users ?? null, rating: latest?.rating ?? null };
      const subject = { type: 'extension', id: ext.id, label };
      if (latest && cfg.rules.extUsers.enabled) {
        const hit = detectDrop(latest.users, history.slice(-8, -1).map((p) => p.users), cfg.rules.extUsers);
        if (hit) out.alerts.push(alert(t, {
          key: `extUsers:${ext.id}:${latest.date}`, rule: 'extUsers', direction: 'down', subject, link: `#/extensions?item=${ext.id}`,
          title: `${label}: users down ${hit.drop} (${pct(hit.change)})`,
          detail: `${num(hit.latest)} users on the listing, down from ${num(hit.peak)} in the past week.`,
          value: hit.latest, baseline: hit.peak, change: hit.change,
        }));
      }
      const prevRating = history.slice(0, -1).reverse().find((p) => typeof p.rating === 'number')?.rating;
      if (latest && cfg.rules.rating.enabled && typeof latest.rating === 'number' && typeof prevRating === 'number' && prevRating - latest.rating >= cfg.rules.rating.minDrop) {
        out.alerts.push(alert(t, {
          key: `rating:${ext.id}:${latest.date}`, rule: 'rating', direction: 'down', subject, link: `#/extensions?item=${ext.id}`,
          title: `${label}: rating fell to ${latest.rating}★`,
          detail: `Was ${prevRating}★${latest.ratings ? `; ${latest.ratings} ratings now` : ''}. A new low review is the usual cause.`,
          value: latest.rating, baseline: prevRating, change: (latest.rating - prevRating) / prevRating,
        }));
      }
      if (daily && isApp(ext.id) && appStore && cfg.rules.installs.enabled) {
        try {
          // The last day Apple has reported, against the four weeks before it.
          const dates = lastDays(t, 32);
          const days = await appStore.installDays(ext.id, dates);
          const at = days.findLastIndex(Number.isFinite);
          const before = days.slice(Math.max(0, at - 28), Math.max(0, at)).filter(Number.isFinite);
          if (at >= 0 && before.length >= 7) {
            row.installs = days[at];
            const hit = detectAnomaly(days[at], before, cfg.rules.installs);
            if (hit) out.alerts.push(alert(t, {
              key: `installs:${ext.id}:${dates[at]}`, rule: 'installs', direction: hit.direction, subject, link: `#/extensions?item=${ext.id}`,
              title: `${label}: App Store downloads ${hit.direction === 'up' ? 'spiked' : 'dropped'} ${pct(hit.change)}`,
              detail: `${num(hit.value)} downloads on ${dates[at]} vs ${hit.avg7.toFixed(1)}/day over the previous 7 days.`,
              value: hit.value, baseline: hit.avg7, change: hit.change,
            }));
          }
        } catch (err) {
          // Without a key there are no download alerts.
          if (err.kind !== 'needs-app-store') out.errors.push(`${label} downloads: ${err.message}`);
        }
      }
      if (daily && !isApp(ext.id) && listingProperty && cfg.rules.installs.enabled) {
        try {
          const dates = lastDays(t, 29);
          const propertyId = await listingProperty(ext.id);
          const res = await report({
            token: await auth.installsToken(),
            propertyId,
            body: {
              dateRanges: [{ startDate: dates[0], endDate: dates.at(-1) }],
              dimensions: [{ name: 'date' }],
              metrics: [{ name: 'eventCount' }],
              dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { matchType: 'EXACT', value: 'install' } } },
              limit: 100,
            },
          });
          const installs = denseSeries(res.rows || [], dates, 'eventCount');
          row.installs = installs.at(-1);
          const hit = detectAnomaly(installs.at(-1), installs.slice(0, -1), cfg.rules.installs);
          if (hit) out.alerts.push(alert(t, {
            key: `installs:${ext.id}:${dates.at(-1)}`, rule: 'installs', direction: hit.direction, subject, link: `#/extensions?item=${ext.id}`,
            title: `${label}: listing installs ${hit.direction === 'up' ? 'spiked' : 'dropped'} ${pct(hit.change)}`,
            detail: `${num(hit.value)} installs from the listing on ${dates.at(-1)} vs ${hit.avg7.toFixed(1)}/day over the previous 7 days.`,
            value: hit.value, baseline: hit.avg7, change: hit.change,
          }));
        } catch (err) {
          // Extensions without a listing property simply have no install alerts.
          if (err.kind !== 'needs-listing-ga') out.errors.push(`${label} installs: ${err.message}`);
        }
      }
      out.digest.push(row);
    }
    return out;
  }

  function checkGitHub(cfg, t, state) {
    const out = { alerts: [], digest: null, errors: [], issues: { ...(state.issues || {}) } };
    if (!github?.hasDb?.()) return out;
    let rows;
    const db = new DatabaseSync(github.dbPath, { readOnly: true });
    try {
      const since = new Date(t - 120 * DAY).toISOString().slice(0, 10);
      rows = db.prepare(`SELECT r.name, s.date, s.stars, s.issues, s.views_count AS views FROM repo_stats s
        JOIN repos r ON r.id = s.repo_id WHERE r.hidden = 0 AND r.archived = 0 AND s.date >= ? ORDER BY s.date`).all(since);
    } finally {
      db.close();
    }
    const today = new Date(t).toISOString().slice(0, 10);
    const yesterday = new Date(t - DAY).toISOString().slice(0, 10);
    const days = Array.from({ length: 30 }, (_, i) => new Date(t - (29 - i) * DAY).toISOString().slice(0, 10));
    const byRepo = new Map();
    for (const r of rows) {
      if (!byRepo.has(r.name)) byRepo.set(r.name, []);
      byRepo.get(r.name).push(r);
    }
    const digest = { stars: 0, views: 0, top: '' };
    let topViews = 0;
    for (const [name, list] of byRepo) {
      // ghstats stores 0 for "not recorded"; carry the last known value forward.
      const byDay = new Map(list.map((r) => [r.date.slice(0, 10), r]));
      let stars = 0;
      let issues = 0;
      for (const r of list) {
        if (r.date.slice(0, 10) >= days[0]) break;
        if (r.stars) stars = r.stars;
        if (r.issues) issues = r.issues;
      }
      const starSeries = days.map((d) => {
        const r = byDay.get(d);
        if (r?.stars) stars = r.stars;
        if (r?.issues) issues = r.issues;
        return stars;
      });
      // A repo first seen today has no baseline yet, so it adds nothing.
      const gained = starSeries.at(-2) ? Math.max(0, starSeries.at(-1) - starSeries.at(-2)) : 0;
      digest.stars += gained;
      const views = Number(byDay.get(yesterday)?.views) || 0;
      digest.views += views;
      if (views > topViews) [topViews, digest.top] = [views, name];
      if (cfg.rules.stars.enabled && starSeries.at(-1) > 0) {
        const hit = detectStarSpike(starSeries.filter((v, i) => v > 0 || i === starSeries.length - 1), cfg.rules.stars);
        if (hit) out.alerts.push(alert(t, {
          key: `stars:${name}:${today}`, rule: 'stars', direction: 'up',
          subject: { type: 'repo', id: name, label: name }, link: `#/github?repo=${encodeURIComponent(name)}`,
          title: `${name}: +${hit.gain} stars today`,
          detail: `Now ${num(hit.total)} stars; the usual pace is ${hit.avg.toFixed(1)}/day. Check referrers for where they came from.`,
          value: hit.gain, baseline: hit.avg, change: hit.avg ? (hit.gain - hit.avg) / hit.avg : Infinity,
        }));
      }
      const seen = out.issues[name];
      if (cfg.rules.issues.enabled && typeof seen === 'number' && issues - seen >= Math.max(1, cfg.rules.issues.minNew)) {
        out.alerts.push(alert(t, {
          key: `issues:${name}:${issues}:${today}`, rule: 'issues', direction: 'up',
          subject: { type: 'repo', id: name, label: name }, link: `https://github.com/${name}/issues`,
          title: `${name}: ${issues - seen} new open issue${issues - seen === 1 ? '' : 's'}`,
          detail: `${issues} open issues and pull requests now, ${seen} at the last check.`,
          value: issues, baseline: seen, change: seen ? (issues - seen) / seen : Infinity,
        }));
      }
      if (issues) out.issues[name] = issues;
    }
    out.digest = byRepo.size ? digest : null;
    return out;
  }

  // New HN/Reddit/Product Hunt mentions since the last run (first seen, not backfill).
  async function checkMentions(cfg, t, state) {
    const out = { alerts: [], digest: null, errors: [] };
    if (!mentions) return out;
    const since = state.lastRun?.at || t - HOUR;
    const rule = cfg.rules.mentions;
    if (rule.enabled) {
      for (const m of await mentions.newSince(since)) {
        if (m.kind !== 'comment' && m.points < rule.minPoints) continue;
        const where = { hn: 'Hacker News', reddit: m.community || 'Reddit', ph: 'Product Hunt' }[m.source];
        out.alerts.push(alert(t, {
          key: `mention:${m.id}`, rule: 'mentions', direction: 'up',
          subject: { type: 'mention', id: m.term, label: m.term }, link: m.permalink,
          title: `Mentioned on ${where}: ${m.title}`,
          detail: `${m.kind === 'comment' ? 'A comment' : `${m.points} points, ${m.comments} comments`}${m.author ? ` · by ${m.author}` : ''} · matched “${m.term}”.`,
          value: m.points, baseline: 0, change: Infinity,
        }));
      }
    }
    const recent = await mentions.newSince(t - DAY);
    if (recent.length) {
      const top = [...recent].sort((a, b) => b.points - a.points)[0];
      out.digest = { count: recent.length, top: top.title, link: top.permalink };
    }
    return out;
  }

  // A database close to a limit, or one that stopped answering. A limit warns once at the
  // rule's share and once when it's reached, each month; trouble once each time it starts.
  async function checkDatabases(cfg, t) {
    const out = { alerts: [], errors: [] };
    const rule = cfg.rules.databases;
    if (!databases || !rule.enabled) return out;
    for (const db of await databases.check()) {
      const base = { rule: 'databases', direction: 'down', subject: { type: 'database', id: db.id, label: db.name }, siteId: db.siteId, link: `#/databases?item=${db.id}` };
      const { key: state, since, times = 1, message } = db.state;
      // One missed answer can be a blip, and one that never worked is still being set up.
      const trouble = { paused: 'is paused', spent: 'has used up its commands', ...(db.seen && times > 1 ? { down: 'isn’t answering', locked: 'won’t let Kauzl in' } : {}) }[state];
      if (trouble) out.alerts.push(alert(t, { ...base, key: `db:${db.id}:${state}:${since}`, title: `${db.name} ${trouble}`, detail: message || `${db.platform} stopped answering.`, value: null, baseline: null, change: null }));
      for (const u of db.use) {
        const share = u.value / u.of;
        if (share < rule.full) continue;
        const reached = share >= 1;
        const show = (v) => (u.unit === 'bytes' ? sizeText(v) : num(v));
        out.alerts.push(alert(t, { ...base, direction: 'up',
          part: u.key, key: `db:${db.id}:${u.key}:${reached ? 'full' : 'near'}:${localDay(t).slice(0, 7)}`,
          what: u.label, title: `${db.name}: ${u.label.toLowerCase()} ${reached ? 'limit reached' : `${Math.floor(share * 100)}% used`}`,
          detail: `${show(u.value)} of ${show(u.of)} on ${db.platform}.`,
          value: u.value, baseline: u.of, change: null, share }));
      }
    }
    return out;
  }

  // A Fly app running out of disk or memory: warns once at the rule's share and once when it's full, each month.
  async function checkHosting(cfg, t) {
    const out = { alerts: [], errors: [], missed: [] };
    const rule = cfg.rules.hosting;
    if (!hosting || !rule.enabled) return out;
    for (const app of await hosting.check()) {
      if (app.error) {
        out.errors.push(`${app.name}: ${app.error}`);
        out.missed.push(app.id);
        continue;
      }
      for (const u of app.use) {
        const share = u.value / u.of;
        if (share < rule.full) continue;
        const { full, say, todo } = ROOM[u.key];
        const reached = share >= full;
        out.alerts.push(alert(t, { rule: 'hosting', direction: 'up', subject: { type: 'host', id: app.id, label: app.name }, siteId: app.siteId, link: `#/hosting?item=${encodeURIComponent(app.id)}`, url: app.url,
          part: u.key, key: `host:${app.id}:${u.key}:${reached ? 'full' : 'near'}:${localDay(t).slice(0, 7)}`,
          what: u.key, among: u.among, title: `${app.name}: ${u.key} ${reached ? 'is full' : `${Math.floor(share * 100)}% used`}`,
          detail: `${sizeText(u.value)} of ${sizeText(u.of)} on ${app.platform}${u.among > 1 ? `, the fullest of ${u.among}` : ''}${say}. ${todo}`,
          value: u.value, baseline: u.of, change: null, share, full: reached }));
      }
    }
    return out;
  }

  // What is close to a limit right now, for the top of Home until it's fixed. A source that couldn't
  // be read keeps what it last said, for a day.
  function openNow(state, checked, t) {
    const old = (state.warnings || []).filter((w) => t - w.seen < DAY);
    return Object.entries(checked).flatMap(([rule, got]) => {
      const before = old.filter((w) => w.rule === rule);
      if (!got) return before;
      return [...got.alerts.filter((a) => a.share).map(({ key, title, detail, subject, siteId, link, url = '', share, full = share >= 1, part, what, among, value, baseline }) => ({ key, rule, part, what, among, value, of: baseline, title, detail, subject, siteId, link, url, share, full, seen: t })),
        ...before.filter((w) => got.missed?.includes(w.subject.id))];
    });
  }

  /* --- orchestration --- */

  async function run({ daily = false, digest = false, deliverNew = true } = {}) {
    if (running) return running;
    running = (async () => {
      const t = now();
      const cfg = await settings();
      const state = (await store.get()).alertState || {};
      const day = localDay(t - DAY);
      const errors = [];
      const candidates = [];
      const capture = async (name, fn) => {
        try {
          const r = await fn();
          candidates.push(...r.alerts);
          errors.push(...r.errors);
          return r;
        } catch (err) {
          errors.push(`${name}: ${err.message}`);
          return null;
        }
      };

      const gh = await capture('GitHub', () => checkGitHub(cfg, t, state));
      const ext = await capture('Extensions', () => checkExtensions(cfg, t, { daily }));
      const talk = await capture('Mentions', () => checkMentions(cfg, t, state));
      const [dbs, hosts] = [await capture('Databases', () => checkDatabases(cfg, t)), await capture('Hosting', () => checkHosting(cfg, t))];
      const sites = daily ? await capture('Sites', () => checkSites(cfg, t, day)) : null;

      let fresh = [];
      let built = null;
      await store.update((s) => {
        const merged = mergeAlerts(s.alerts || [], candidates);
        fresh = merged.fresh;
        s.alerts = merged.all;
        s.alertState = {
          ...(s.alertState || {}),
          issues: gh?.issues || s.alertState?.issues || {},
          lastRun: { at: t, daily, fired: fresh.length, errors },
          warnings: openNow(s.alertState || {}, { databases: dbs, hosting: hosts }, t),
          ...(daily ? { lastDaily: localDay(t) } : {}),
        };
        if (digest) {
          const since = t - DAY;
          built = {
            day,
            at: t,
            sites: sites?.digest || [],
            extensions: ext?.digest || [],
            github: gh?.digest || null,
            mentions: talk?.digest || null,
            alerts: s.alerts.filter((a) => a.at >= since).map(({ id, title, rule, direction, link }) => ({ id, title, rule, direction, link })),
            errors,
          };
          built.text = digestText(built);
          s.alertDigests = [built, ...(s.alertDigests || []).filter((d) => d.day !== day)].slice(0, MAX_DIGESTS);
          s.alertState.lastDigest = localDay(t);
        }
      });

      const delivery = deliverNew && cfg.enabled ? await send(cfg, fresh, built) : {};
      return { at: t, daily, fired: fresh, errors, digest: built, delivery };
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  }

  async function send(cfg, fresh, digest) {
    const result = {};
    const parts = [];
    if (fresh.length) {
      const n = alertNotice(fresh);
      if (cfg.desktop) result.desktop = await deliver.desktop(n.title, n.body, { subtitle: n.subtitle });
      parts.push(fresh.map((a) => `⚠️ ${a.title} — ${a.detail}`).join('\n'));
    }
    if (digest) {
      const n = digestNotice(digest);
      if (cfg.desktop) result.digestDesktop = await deliver.desktop(n.title, n.body, { subtitle: n.subtitle });
      parts.push(digest.text);
    }
    if (cfg.webhookUrl && parts.length) result.webhook = await deliver.webhook(cfg.webhookUrl, parts.join('\n\n'));
    return result;
  }

  // Hourly: local sources; once a day after digestHour: GA4/GSC + the digest.
  async function tick() {
    const cfg = await settings();
    if (!cfg.enabled) return null;
    const t = now();
    const state = (await store.get()).alertState || {};
    const due = new Date(t).getHours() >= cfg.digestHour && state.lastDaily !== localDay(t);
    return run({ daily: due, digest: due });
  }

  // Saved alerts, without mentions of a name that turned out to be an everyday word.
  async function shown(s) {
    const skip = mentions?.ignored ? await mentions.ignored() : new Set();
    return (s.alerts || []).filter((a) => a.rule !== 'mentions' || !skip.has(a.subject?.id));
  }

  return {
    run,
    tick,
    settings,
    async saveSettings(input) {
      const cfg = normalizeSettings(input);
      await store.update((s) => {
        s.alertSettings = cfg;
      });
      return cfg;
    },
    // `site`: only alerts about that site, its product's repos or its extensions.
    async feed({ limit = 200, site = '' } = {}) {
      const s = await store.get();
      const all = tagSites(await shown(s), s.products || []);
      const mine = site ? all.filter((a) => a.site === site) : all;
      return {
        alerts: mine.slice(0, limit).map((a) => (NEEDS_A_LOOK.has(a.rule) ? { ...a, from: alertHandles(a)[0] } : a)),
        unread: mine.filter((a) => !a.read).length,
        digest: s.alertDigests?.[0] || null,
        digests: (s.alertDigests || []).map(({ day, at }) => ({ day, at })),
        lastRun: s.alertState?.lastRun || null,
        settings: normalizeSettings(s.alertSettings || {}),
        labels: RULE_LABELS,
      };
    },
    // What is close to a limit as of the last check, the fullest first, each with its alert's id and
    // its numbers for a card.
    async warnings() {
      const s = await store.get();
      const cfg = normalizeSettings(s.alertSettings || {});
      if (!cfg.enabled) return [];
      return (s.alertState?.warnings || []).filter((w) => cfg.rules[w.rule]?.enabled && w.share >= cfg.rules[w.rule].full)
        .map((w) => ({ ...w, id: (s.alerts || []).find((a) => a.key === w.key)?.id || '',
          ...(w.what ? { figure: limitFigure({ w, saved: s, today: new Date(now()).toISOString().slice(0, 10), mark: cfg.rules[w.rule].full }) } : {}) }))
        .sort((a, b) => b.share - a.share);
    },
    // Unread count overall and per site, for the sidebar and the phone badge.
    // Repeats of one rule on one subject count once, as the Inbox lists them.
    async unread() {
      const s = await store.get();
      const bySite = {};
      const seen = new Set();
      let unread = 0;
      for (const a of tagSites(await shown(s), s.products || [])) {
        if (a.read) continue;
        const key = `${a.rule}:${a.subject?.type}:${a.subject?.id}:${a.site}:${a.part || ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        unread++;
        if (a.site) bySite[a.site] = (bySite[a.site] || 0) + 1;
      }
      return { unread, bySite };
    },
    async markRead({ ids = null, all = false, site = '' } = {}) {
      const set = new Set(ids || []);
      let changed = 0;
      await store.update((s) => {
        const sites = new Map(tagSites(s.alerts || [], s.products || []).map((a) => [a.id, a.site]));
        for (const a of s.alerts || []) {
          if (!a.read && ((all && (!site || sites.get(a.id) === site)) || set.has(a.id))) {
            a.read = true;
            changed++;
          }
        }
      });
      return { changed };
    },
    async test() {
      const cfg = await settings();
      const text = 'Test notification from Kauzl — alerts will arrive like this.';
      return {
        desktop: cfg.desktop ? await deliver.desktop('Kauzl', 'Alerts arrive like this: what it’s about, what happened, then the detail.', { subtitle: 'Test notification' }) : { ok: false, error: 'Desktop notifications are off.' },
        webhook: cfg.webhookUrl ? await deliver.webhook(cfg.webhookUrl, text) : { ok: false, error: 'No webhook URL set.' },
      };
    },
    start() {
      const go = () => this.tick().catch((err) => log.warn?.(`  Alerts: ${err.message}`));
      const first = setTimeout(go, 30_000);
      const timer = setInterval(go, HOUR);
      first.unref();
      timer.unref();
      return () => {
        clearTimeout(first);
        clearInterval(timer);
      };
    },
  };
}

const NEEDS_A_LOOK = new Set(['databases', 'hosting']); // news from a service, not a number that moved
// `full`: from here an app is as good as out of it. A machine is stopped before its memory reads 100%.
const ROOM = {
  disk: { full: 0.98, say: '', todo: 'Make its volume bigger, or delete files it doesn’t need.' },
  memory: { full: 0.95, say: ', for at least half an hour', todo: 'Give its machine more memory, or find what uses so much.' },
};
const sizeText = (bytes) => (bytes >= 1024 ** 3 ? `${Number((bytes / 1024 ** 3).toFixed(1))} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);

function change(series) {
  const avg = mean(series.slice(-8, -1));
  return avg ? (series.at(-1) - avg) / avg : null;
}

// Which site an alert belongs to: its own site, or the site of the product that
// lists the repo or extension. Mentions and unlinked repos stay workspace-wide ('').
export function tagSites(alerts, products) {
  const owner = new Map();
  for (const p of products) {
    if (!p.siteId) continue;
    for (const r of p.repos || []) owner.set(`repo:${r.toLowerCase()}`, p.siteId);
    for (const e of p.extensionIds || []) owner.set(`extension:${e}`, p.siteId);
  }
  return alerts.map((a) => {
    const sub = a.subject || {};
    const site = sub.type === 'site' ? sub.id : owner.get(`${sub.type}:${sub.type === 'repo' ? String(sub.id).toLowerCase() : sub.id}`) || a.siteId || '';
    return { ...a, site };
  });
}

function alert(t, fields) {
  return { id: `${t.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, at: t, read: false, ...fields };
}

export function alertRoutes(alerts) {
  return [
    ['GET', /^\/api\/alerts$/, async ({ query }) => alerts.feed({ limit: Number(query.get('limit')) || 200, site: query.get('site') || '' })],
    ['GET', /^\/api\/alerts\/unread$/, async () => alerts.unread()],
    ['POST', /^\/api\/alerts\/read$/, async ({ body }) => alerts.markRead({ ids: Array.isArray(body.ids) ? body.ids.map(String) : null, all: Boolean(body.all), site: String(body.site || '') })],
    ['GET', /^\/api\/alerts\/settings$/, async () => alerts.settings()],
    ['POST', /^\/api\/alerts\/settings$/, async ({ body }) => alerts.saveSettings(body)],
    ['POST', /^\/api\/alerts\/run$/, async ({ body }) => alerts.run({ daily: body.daily !== false, digest: Boolean(body.digest) })],
    ['POST', /^\/api\/alerts\/test$/, async () => alerts.test()],
  ];
}
