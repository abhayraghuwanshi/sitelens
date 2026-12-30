// The numbers on the phone's Home: visits at the top, each site against its usual, searches and money.
import { addDays } from './calendar.mjs';
import { isSame } from './phone.mjs';
import { usualOf } from './phone-trend.mjs';
import { dayName, inWords, line, localDay, num, onDay, openHome, openNumber, sentences, some, times } from './phone-home-words.mjs';

const LINE = 28;
export const LINE_BACK = 90; // how far back the line at the top can be scrolled
const sum = (list) => list.reduce((a, b) => a + b, 0);
const range = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));

// Days after the last time Google (or whoever counts the visits) answered are unknown, not zero, and so are those before a site's first visit.
export function siteDays({ got, heard = null, today }) {
  const yesterday = addDays(today, -1);
  const until = (at, back) => { const d = at ? addDays(localDay(at), -back) : yesterday; return d < yesterday ? d : yesterday; };
  const read = (field, last) => {
    const known = got.days.filter((d) => d.date <= last && Number.isFinite(d[field])).map((d) => ({ date: d.date, v: d[field] }));
    const start = known.find((d) => d.v > 0)?.date;
    return known.filter((d) => !start || d.date >= start);
  };
  return { visits: read('sessions', until(heard?.ga_at, 1)), search: read('clicks', until(heard?.sc_at, 2)), signIn: /sign in/i.test(heard?.error || ''), days: got.days, currency: got.currency || '' };
}

const at = (days, date) => days.find((d) => d.date === date)?.v ?? null;
export const lastCounted = (sites) => sites.map((s) => s.visits.at(-1)?.date || '').sort().at(-1) || '';

function onlineText(sites, uptime) {
  const states = sites.filter((s) => s.host && !s.demo).map((s) => ({ host: s.host, state: uptime.get(s.site)?.state }));
  const down = states.filter((s) => s.state === 'down').map((s) => s.host);
  if (down.length) return down.map((host) => `${host} is down.`).join(' ');
  if (!states.length || states.length < sites.length || states.some((s) => s.state !== 'up')) return '';
  return states.length === 1 ? 'It’s online.' : states.length === 2 ? 'Both are online.' : `All ${inWords(states.length)} are online.`;
}

// sites: [{ key, label, site, host, measured, visits, … }]. Null when no visits are counted anywhere.
export function topOf(sites, { today, uptime, own }) {
  const measured = sites.filter((s) => s.measured);
  const day = lastCounted(measured);
  if (!day) return null;
  // The same sites on every day of the line, so one that reports late doesn't look like a drop.
  const counted = measured.filter((s) => at(s.visits, day) !== null);
  const total = (date) => { const known = counted.map((s) => at(s.visits, date)).filter((v) => v !== null); return known.length ? sum(known) : null; };
  const value = total(day);
  const n = measured.length;
  const yesterday = addDays(today, -1);
  const where = own ? '' : n === 1 ? `, to ${measured[0].label}` : counted.length === n ? `, to your ${inWords(n)} sites` : `, to ${inWords(counted.length)} of your ${inWords(n)} sites`;
  const counters = [...new Set(measured.map((s) => s.from || 'Google'))];
  const who = counters.length === 1 ? counters[0] : '';
  const since = dayName(day, today);
  const late = measured.some((s) => s.signIn) ? 'Google needs you to sign in again.' : day === yesterday ? ''
    : day < addDays(today, -3) ? (who ? `${who} has sent nothing since ${since}.` : `Nothing has come in since ${since}.`)
      : who ? `${who} hasn’t counted yesterday yet.` : 'Yesterday isn’t counted yet.';
  // Older days to scroll back to, from the first one anybody was counted on.
  const older = range(addDays(day, 1 - LINE_BACK), LINE_BACK - LINE).map(total);
  const first = older.findIndex((v) => v !== null);
  return {
    value, label: value === 1 ? 'visit' : 'visits', text: `${onDay(day, today)}${where}.`, more: sentences(late, onlineText(sites, uptime)), late: Boolean(late),
    days: range(addDays(day, 1 - LINE), LINE).map(total), before: first < 0 ? [] : older.slice(first), day, name: 'Last 28 days', open: openNumber(own ? measured[0].site : 'all', 'visits'),
  };
}

function against(days, date, value) {
  const usual = usualOf(days)(date);
  if (usual === null) return '';
  if (isSame(value - usual, usual)) return 'As usual';
  return value > usual ? 'More than usual' : 'Fewer than usual';
}

export function sitesList(sites, { today }) {
  const day = lastCounted(sites.filter((s) => s.measured));
  if (sites.length < 2 || !day) return null;
  const rows = sites.map((s) => ({ s, v: at(s.visits, day) })).sort((a, b) => (b.v ?? -1) - (a.v ?? -1)).map(({ s, v }) => line({
    id: s.key, title: s.label, open: s.measured ? openNumber(s.site, 'visits') : openHome(s.key),
    ...(!s.measured ? { sub: 'Visits aren’t counted here' } : v === null ? { sub: 'Not counted yet' } : v === 0 ? { sub: 'Nobody was counted', value: 'None' } : { sub: against(s.visits, day, v), value: some(v, 'visit') }),
  }));
  return { type: 'list', id: 'sites', title: `Your sites, ${dayName(day, today)}`, rows };
}

// The site most often opened from a search on the last day that is fully counted.
export function searchRow(sites, { today, own }) {
  const best = sites.map((s) => ({ s, last: s.search.at(-1) })).filter((x) => x.last?.v > 0 && x.last.date >= addDays(today, -3)).sort((a, b) => b.last.v - a.last.v)[0];
  if (!best) return null;
  const { s, last } = best;
  const usual = usualOf(s.search)(last.date);
  const when = dayName(last.date, today);
  return line({
    id: `search:${s.site}`, title: `${own ? 'Opened' : `${s.label} was opened`} from search ${times(last.v)}`,
    sub: `${when.charAt(0).toUpperCase()}${when.slice(1)}${usual === null ? '' : usual < 1 ? '. Usually less than one' : `. Usually about ${num(Math.round(usual))}`}`, open: openNumber(s.site, 'search'),
  });
}

/* --- money --- */

const money = (v, currency) => (currency ? new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: v < 100 && v % 1 ? 2 : 0 }).format(v) : num(v));

function adItem(sites, { field, title, today, own }) {
  const from = addDays(today, -LINE);
  const paid = sites.map((s) => ({ currency: s.currency, v: sum(s.days.filter((d) => d.date >= from && d.date < today).map((d) => d[field] || 0)) })).filter((x) => x.v > 0);
  // Two currencies don't add up.
  if (!paid.length || new Set(paid.map((x) => x.currency)).size > 1) return null;
  return { id: field, title, value: money(sum(paid.map((x) => x.v)), paid[0].currency), text: 'in the last 28 days.', open: openNumber(own ? sites[0].site : 'all', field) };
}

// The fullest Fly disk, from the readings saved once a day: the only limit whose size is saved with them.
export function fullestDisk(usage, today) {
  const disks = Object.entries(usage || {}).map(([app, days]) => {
    const day = Object.keys(days).filter((d) => d >= addDays(today, -2) && days[d].diskTotal > 0 && Number.isFinite(days[d].disk)).sort().at(-1);
    return day && { app, share: days[day].disk / days[day].diskTotal };
  }).filter(Boolean).sort((a, b) => b.share - a.share);
  return disks[0] || null;
}

export function moneyPair(sites, { today, own, usage = null, warned = false }) {
  const disk = own || warned ? null : fullestDisk(usage, today);
  const items = [
    adItem(sites, { field: 'spent', title: 'You paid for ads', today, own }), adItem(sites, { field: 'earned', title: 'Ads paid you', today, own }),
    disk && disk.share < 0.8 ? { id: 'disk', title: 'Used at Fly.io', value: `${Math.floor(disk.share * 100)}%`, text: `of the space ${disk.app} has.`, open: null } : null,
  ].filter(Boolean).slice(0, 2);
  return items.length ? { type: 'pair', id: 'money', items } : null;
}
