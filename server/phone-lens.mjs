// The tabs under a number on the phone: the same visits or searches, looked at
// another way (where from, which page, which country…).
//
//   GET /api/phone/lens?site=&metric=visits|search&by=&from=&to=&back=
//   GET /api/phone/row?site=&by=&key=&days=&to=   one row of a list, day by day, on each site
//
// Visits come from the Calendar's stored breakdowns. Searches are asked of
// Search Console for the whole span at once: that is the only way to get the
// spot on Google, and adding up stored days would miss the rarer searches.
//
// UTM links (by=link) always cover the last 12 months, whatever days are picked:
// they are where you look up a link you shared a while ago.

import { campaignKey, cleanPair } from '../shared/traffic-source.js';
import { hostPageFilter, querySearchAnalytics } from '../shared/sitelens/gsc.js';
import { addDays, demoDay } from './calendar.mjs';
import { createCache } from './cache.mjs';
import { isTagged } from './campaigns.mjs';
import { runReport } from './ga-limit.mjs';
import { sourceFamily } from './journey.mjs';
import { createLinks, LINKS_BACK } from './links.mjs';
import { placeOf } from './phone.mjs';
import { usualOf } from './phone-trend.mjs';
import { ValidationError } from './store.mjs';

export const VISIT_LENSES = ['source', 'page', 'country', 'device', 'browser', 'link'];
export const SEARCH_LENSES = ['query', 'page', 'country', 'device'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP = 50;
const KEEP_LINKS = 200;
const HALF_HOUR = 30 * 60_000;

// Search Console names countries with three letters; names need two.
const ISO3 = 'abw:AW afg:AF ago:AO aia:AI ala:AX alb:AL and:AD are:AE arg:AR arm:AM asm:AS atg:AG aus:AU aut:AT aze:AZ bdi:BI bel:BE ben:BJ bes:BQ bfa:BF bgd:BD bgr:BG bhr:BH bhs:BS bih:BA blm:BL blr:BY blz:BZ bmu:BM bol:BO bra:BR brb:BB brn:BN btn:BT bwa:BW caf:CF can:CA che:CH chl:CL chn:CN civ:CI cmr:CM cod:CD cog:CG cok:CK col:CO com:KM cpv:CV cri:CR cub:CU cuw:CW cym:KY cyp:CY cze:CZ deu:DE dji:DJ dma:DM dnk:DK dom:DO dza:DZ ecu:EC egy:EG eri:ER esp:ES est:EE eth:ET fin:FI fji:FJ flk:FK fra:FR fro:FO fsm:FM gab:GA gbr:GB geo:GE ggy:GG gha:GH gib:GI gin:GN glp:GP gmb:GM gnb:GW gnq:GQ grc:GR grd:GD grl:GL gtm:GT guf:GF gum:GU guy:GY hkg:HK hnd:HN hrv:HR hti:HT hun:HU idn:ID imn:IM ind:IN irl:IE irn:IR irq:IQ isl:IS isr:IL ita:IT jam:JM jey:JE jor:JO jpn:JP kaz:KZ ken:KE kgz:KG khm:KH kir:KI kna:KN kor:KR kwt:KW lao:LA lbn:LB lbr:LR lby:LY lca:LC lie:LI lka:LK lso:LS ltu:LT lux:LU lva:LV mac:MO maf:MF mar:MA mco:MC mda:MD mdg:MG mdv:MV mex:MX mhl:MH mkd:MK mli:ML mlt:MT mmr:MM mne:ME mng:MN mnp:MP moz:MZ mrt:MR msr:MS mtq:MQ mus:MU mwi:MW mys:MY myt:YT nam:NA ncl:NC ner:NE nga:NG nic:NI niu:NU nld:NL nor:NO npl:NP nru:NR nzl:NZ omn:OM pak:PK pan:PA per:PE phl:PH plw:PW png:PG pol:PL pri:PR prk:KP prt:PT pry:PY pse:PS pyf:PF qat:QA reu:RE rou:RO rus:RU rwa:RW sau:SA sdn:SD sen:SN sgp:SG shn:SH slb:SB sle:SL slv:SV smr:SM som:SO spm:PM srb:RS ssd:SS stp:ST sur:SR svk:SK svn:SI swe:SE swz:SZ sxm:SX syc:SC syr:SY tca:TC tcd:TD tgo:TG tha:TH tjk:TJ tkm:TM tls:TL ton:TO tto:TT tun:TN tur:TR tuv:TV twn:TW tza:TZ uga:UG ukr:UA ury:UY usa:US uzb:UZ vct:VC ven:VE vgb:VG vir:VI vnm:VN vut:VU wlf:WF wsm:WS xkk:XK yem:YE zaf:ZA zmb:ZM zwe:ZW';
const TWO = new Map(ISO3.split(' ').map((x) => x.split(':')));
const names = new Intl.DisplayNames('en', { type: 'region' });
export function countryName(code) {
  const two = TWO.get(String(code).toLowerCase());
  return two ? names.of(two) : 'Unknown';
}

const DEVICE = { mobile: 'Phone', desktop: 'Computer', tablet: 'Tablet', 'smart tv': 'TV' };

// "/blog/how-to-press-leaves" → "How to press leaves", with the path as the small line.
export function pageName(value) {
  let path = String(value || '');
  try { if (/^https?:/.test(path)) path = new URL(path).pathname; } catch { /* keep it as it came */ }
  path = path.split(/[?#]/)[0];
  if (path === '/') return { name: 'Home page', path: '/' };
  if (!path.startsWith('/')) return { name: 'Unknown page', path: '' };
  let last = path.replace(/\/+$/, '').split('/').at(-1);
  try { last = decodeURIComponent(last); } catch { /* a stray % */ }
  const words = last.replace(/\.(html?|php)$/i, '').replace(/[-_]+/g, ' ').trim();
  return { name: words ? words[0].toUpperCase() + words.slice(1) : path, path };
}

// Adds up rows with the same key; the spot is weighted by how often each was shown.
export function mergeSearch(lists, keyOf = (k) => k) {
  const out = new Map();
  for (const rows of lists) for (const r of rows) {
    const key = keyOf(r.key);
    const at = out.get(key) || { clicks: 0, impressions: 0, weighted: 0 };
    at.clicks += r.clicks;
    at.impressions += r.impressions;
    at.weighted += r.position * r.impressions;
    out.set(key, at);
  }
  return new Map([...out].map(([key, v]) => [key, { clicks: v.clicks, impressions: v.impressions, spot: v.impressions ? Math.round(v.weighted / v.impressions) : 0 }]));
}

const pathOf = (url) => { try { return new URL(url).pathname; } catch { return url; } };
const asRows = (rows) => rows.map((r) => ({ key: r.key ?? r.keys?.[0] ?? '', clicks: r.clicks || 0, impressions: r.impressions || 0, position: r.position || 0 }));

// What the sample site shows.
const DEMO_LINKS = [['launch-week', 'producthunt', 'referral', 212, 41], ['why-local-first', 'reddit', 'social', 148, 23], ['december-news', 'newsletter', 'email', 96, 9], ['show-hn', 'news.ycombinator.com', 'referral', 61, 120]];

// GA4 rows per day → one row per utm_campaign, with where it was shared and when it last brought someone.
export function tagged(rows) {
  const by = new Map();
  for (const r of rows) {
    const visits = Number(r.sessions) || 0;
    if (!visits || !isTagged(r.sessionCampaignName)) continue;
    const key = campaignKey(r.sessionCampaignName);
    const at = by.get(key) || { name: String(r.sessionCampaignName).trim(), n: 0, last: '', from: new Map() };
    const source = sourceFamily(cleanPair(r.sessionSource, r.sessionMedium).source);
    at.n += visits;
    at.from.set(source, (at.from.get(source) || 0) + visits);
    if (r.date > at.last) at.last = r.date;
    by.set(key, at);
  }
  return [...by.values()].map(({ from, last, ...x }) => ({
    ...x, last: `${last.slice(0, 4)}-${last.slice(4, 6)}-${last.slice(6, 8)}`,
    from: [...from].sort((a, b) => b[1] - a[1]).map(([name]) => name),
  }));
}

export function createPhoneLens({ calendar, store, auth, report = runReport, search = querySearchAnalytics, cache = createCache(), links = createLinks({ store, auth, report, cache }) }) {
  async function sitesFor(site) {
    const all = await store.sites();
    if (site === 'all') return all.some((s) => !s.demo) ? all.filter((s) => !s.demo) : all;
    const one = all.find((s) => s.id === site);
    if (!one) throw new ValidationError('Unknown site.');
    return [one];
  }

  function searchRows(site, by, from, to) {
    if (site.demo) {
      if (by !== 'query') return [];
      const rows = [];
      for (let d = from; d <= to; d = addDays(d, 1)) demoDay(site.id, d).queries.forEach((q, i) => rows.push({ key: q.query, clicks: q.clicks, impressions: q.clicks * 12, position: i + 2 }));
      return rows;
    }
    return cache.wrap(`${site.id}:${site.searchSite}:${site.host}:${Boolean(site.includeSubdomains)}:${by}:${from}:${to}`, HALF_HOUR, false, async () => {
      const filter = hostPageFilter(site.searchSite, site.host, { includeSubdomains: site.includeSubdomains });
      return asRows(await search({
        token: await auth.token(),
        siteUrl: site.searchSite,
        body: { startDate: from, endDate: to, dimensions: [by], rowLimit: 500, ...(filter ? { dimensionFilterGroups: [{ groupType: 'and', filters: [filter] }] } : {}) },
      }));
    });
  }

  async function bySearch(site, by, from, to, back) {
    const list = (await sitesFor(site)).filter((s) => s.demo || s.searchSite);
    const got = await Promise.all(list.map(async (s) => {
      try {
        // Only a search has a spot to compare with the span before.
        const [now, before] = await Promise.all([searchRows(s, by, from, to), by === 'query' ? searchRows(s, by, addDays(from, -back), addDays(to, -back)) : []]);
        return { s, now, before };
      } catch (err) { return { s, error: err }; }
    }));
    const ok = got.filter((g) => !g.error);
    const errors = got.filter((g) => g.error).map((g) => g.s.label);
    if (!ok.length && errors.length) throw got[0].error;
    const many = list.length > 1;
    // The same path on two sites is two pages. A search or a country is the same everywhere.
    const label = (g) => (k) => (by === 'page' ? `${many ? g.s.label : ''}\n${pathOf(k)}` : by === 'query' ? k : String(k).toLowerCase());
    const add = (which) => mergeSearch(ok.map((g) => { const f = label(g); return g[which].map((r) => ({ ...r, key: f(r.key) })); }));
    const now = add('now');
    const before = add('before');
    const all = [...now].sort((a, b) => b[1].clicks - a[1].clicks || b[1].impressions - a[1].impressions);
    // Searches nobody clicked only show when there is nothing better.
    const clicked = all.filter(([, v]) => v.clicks);
    const rows = (clicked.length ? clicked : by === 'query' ? all : []).slice(0, KEEP).map(([key, v]) => {
      const row = { n: v.clicks };
      if (by === 'query') return { ...row, name: key, spot: v.spot, spotWas: before.get(key)?.spot || 0 };
      if (by === 'page') { const [where, path] = key.split('\n'); const p = pageName(path); return { ...row, name: p.name, hint: [where, p.path].filter(Boolean).join(', ') }; }
      return { ...row, name: by === 'country' ? countryName(key) : DEVICE[key] || key };
    });
    return { rows, errors };
  }

  // One day's rows, each with what it usually brings on that weekday: its share of the
  // 4 weeks before, of a usual day. Too new to say, and there is no usual.
  async function oneDay(site, by, date) {
    const res = await calendar.breakdown({ site, by, from: addDays(date, -28), to: date, daily: true, limit: 200 });
    const all = (list) => list.reduce((a, b) => a + (b || 0), 0);
    const usual = usualOf(res.dates.map((d, i) => ({ date: d, v: all(res.rows.map((r) => r.days[i])) })))(date);
    const before = all(res.rows.map((r) => all(r.days.slice(0, -1))));
    const rows = res.rows.map((r) => ({ key: r.key, value: r.days.at(-1), ...(usual && before ? { usual: Math.round((all(r.days.slice(0, -1)) / before) * usual) } : {}) }));
    return { ...res, rows: rows.sort((a, b) => b.value - a.value).slice(0, KEEP) };
  }

  async function byVisit(site, by, from, to, back) {
    const res = from === to ? await oneDay(site, by, to) : await calendar.breakdown({ site, by, from, to, back, limit: KEEP });
    const list = await sitesFor(site);
    const many = list.length > 1;
    if (!res.rows.length && res.errors?.length) throw new Error(res.errors[0].message);
    const rows = res.rows.filter((r) => r.value > 0).map((r) => {
      const blank = !r.key || /^\(?(not set|other)\)?$/i.test(r.key);
      // `key` opens the row's own days; an unknown one has none to show.
      const row = { n: r.value, ...(r.usual === undefined ? {} : { usual: r.usual }), ...(blank ? {} : { key: r.key }) };
      if (by === 'source') return { ...row, name: blank ? 'Unknown' : r.key, place: placeOf(r.key) };
      if (by === 'device') return { ...row, name: DEVICE[String(r.key).toLowerCase()] || (blank ? 'Unknown' : r.key) };
      if (by !== 'page') return { ...row, name: blank ? 'Unknown' : r.key };
      const s = many && list.find((x) => r.key.startsWith(`${x.label} `));
      const path = s ? r.key.slice(s.label.length + 1) : r.key;
      const p = pageName(path);
      return { ...row, ...(blank ? {} : { key: path, site: (s || list[0]).id }), name: p.name, hint: [s && s.label, p.path].filter(Boolean).join(', ') };
    });
    return { rows, errors: (res.errors || []).map((e) => e.site) };
  }

  async function byLink(site, to) {
    const list = (await sitesFor(site)).filter((s) => s.demo || s.propertyId);
    const from = addDays(to, -LINKS_BACK);
    const got = await Promise.all(list.map(async (s) => {
      try {
        const rows = s.demo
          ? DEMO_LINKS.map(([c, source, medium, sessions, ago]) => ({ date: addDays(to, -ago).replaceAll('-', ''), sessionCampaignName: c, sessionSource: source, sessionMedium: medium, sessions }))
          : await links.rows(s, to);
        return { s, links: tagged(rows) };
      } catch (err) { return { s, error: err }; }
    }));
    const errors = got.filter((g) => g.error);
    if (errors.length && errors.length === got.length) throw errors[0].error;
    const rows = got.filter((g) => !g.error).flatMap(({ s, links: found }) => found.map((l) => ({
      n: l.n, name: l.name, site: s.id, product: s.label, place: placeOf(l.from[0]), last: l.last,
      hint: [list.length > 1 && s.label, l.from.slice(0, 2).join(' and ')].filter(Boolean).join(', '),
    }))).sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, KEEP_LINKS);
    return { rows, errors: errors.map((g) => g.s.label) };
  }

  async function lens({ site = 'all', metric = 'visits', by = '', from = '', to = '', back = '' } = {}) {
    if (!(metric === 'search' ? SEARCH_LENSES : metric === 'visits' ? VISIT_LENSES : []).includes(by)) throw new ValidationError('Unknown view.');
    if (!DATE.test(from) || !DATE.test(to) || from > to) throw new ValidationError('Pass from and to as YYYY-MM-DD.');
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (!(days <= 366)) throw new ValidationError('That is more than a year.');
    if (by === 'link') return { site, metric, by, from: addDays(to, -LINKS_BACK), to, ...(await byLink(site, to)) };
    const shift = Math.max(days, Math.min(366, Number(back) || 0));
    return { site, metric, by, from, to, ...(await (metric === 'search' ? bySearch : byVisit)(site, by, from, to, shift)) };
  }

  // One row day by day. A page is on one site; a source or a country can be on all of them.
  async function row({ site = 'all', by = '', key = '', to = '', days = '28' } = {}) {
    if (!VISIT_LENSES.includes(by) || by === 'link' || !key) throw new ValidationError('Unknown row.');
    if (!DATE.test(to) || !['28', '90'].includes(String(days))) throw new ValidationError('Pass to as YYYY-MM-DD, and 28 or 90 days.');
    const from = addDays(to, -(Number(days) - 1));
    const asked = await sitesFor(by === 'page' ? site : 'all');
    const counted = await Promise.all(asked.map((s) => calendar.counts(s)));
    const list = asked.filter((s, i) => counted[i]);
    const got = await Promise.all(list.map((s) => calendar.breakdown({ site: s.id, by, key, from, to, daily: true, limit: 1 })
      .then((r) => ({ id: s.id, name: s.label || s.host, days: r.rows[0]?.days || r.dates.map(() => 0) })).catch(() => null)));
    const sites = got.filter(Boolean);
    if (!sites.length) throw new Error('No site answered.');
    return { by, key, from, to, sites, errors: list.filter((s) => !sites.some((g) => g.id === s.id)).map((s) => s.label) };
  }
  return { lens, row };
}
