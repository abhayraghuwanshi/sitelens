import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, qs } from '../api.js';
import { useAsync, usePersistent, navigate } from '../hooks.js';
import { moneyFormat } from './AdMoney.jsx';
import { Loading, ErrorState } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { ClaudeComments } from '../components/ClaudeComments.jsx';
import { TimelineAdd } from '../pages/Calendar.jsx';
import { TimelineCreate } from './TimelineCreate.jsx';
import { Page, OptionsSheet } from './Page.jsx';
import { numberOn, shownBy } from './shown.js';
import { TrendsShown } from './TrendsShown.jsx';
import { pushPanel } from './Panel.jsx';
import { People, REGION, SOURCE_NAME } from './Live.jsx';
import { DayMap, dayPlaces } from './DayMap.jsx';
import { DayLine } from './DayLine.jsx';
import { addHours, goalHours, hourText, timed, whenIn } from './dayline.js';
import { TimelineTour } from './TimelineTour.jsx';
import { curve, scaleOf } from '@shared/graph.js';
import { HEAT, mix, amountFill, peakFill, shareFill, amountLegendStops, changeTone, toneClass } from './heatmap.js';

// Timeline (docs/redesign → Timeline): every day of a site as a map, with an
// inspector beside it. One bar of controls in the header: the period (a menu,
// with ‹ › to step), what colours the days (the day's amount, or the
// pages / sources / searches behind them), which marks show, and calendar, line or bars.
// The tiles above pick the number. The inspector shows the whole period (what's
// moving, best and worst days, what happened) or the picked day (?day=).
// Everything lives in the address: ?z=day|7d|28d|month|year &end= &month= &m= &by= &f= &v=line|bar &day=
const DAY = 86_400_000;
const tOf = (d) => Date.parse(`${d}T00:00:00Z`);
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addD = (d, n) => iso(tOf(d) + n * DAY);
const fmtD = (d, o) => new Date(tOf(d)).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
const fmt = (v) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('en-US'));
const kfmt = (v) => (v >= 10_000 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : fmt(v));
const pct = (c) => (c === null || !Number.isFinite(c) ? '—' : `${c >= 0 ? '+' : '−'}${Math.round(Math.abs(c) * 100)}%`);
const monthName = (ym, short) => new Date(tOf(`${ym}-01`)).toLocaleDateString('en-GB', { month: short ? 'short' : 'long', year: short ? undefined : 'numeric', timeZone: 'UTC' });
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return iso(Date.UTC(y, m - 1 + n, 1)).slice(0, 7); };

const METRICS = [['sessions', 'Visits'], ['users', 'People'], ['views', 'Page views'], ['clicks', 'Search clicks'], ['spent', 'Ad spend'], ['earned', 'Ad earnings']];
// Money metrics (Traffic → Ad money): shown only for sites with any, in the GA4 currency.
const MONEY = new Set(['spent', 'earned']);
const LENSES = {
  page: { name: 'Landing pages', one: 'page', of: 'sessions', picker: true },
  source: { name: 'Sources', one: 'source', of: 'sessions', picker: true },
  // Google and Bing clicks, and the AI answers that cite the site.
  query: { name: 'Search', one: 'search', of: 'clicks', picker: true },
  // Everything counted as a result: goals, connected metrics, job results and custom events.
  goal: { name: 'Goals', one: 'goal', of: 'sessions', picker: true },
};
// Views that used to have their own menu entry, now inside Search and Goals: links to them still open.
const MOVED = {
  bing: () => ['query', 'bing'], citation: () => ['query', 'ai'], metric: (f) => ['goal', f],
  job: (f) => ['goal', f && `job:${f}`], custom: (f) => ['goal', f && `event:${f}`],
};
export function movedParams(params) {
  const move = MOVED[params.get('by')];
  if (!move) return params;
  const p = new URLSearchParams(params);
  const [by, f] = move(p.get('f') || '');
  p.set('by', by);
  if (f) p.set('f', f); else p.delete('f');
  return p;
}
// Job results and custom events are counted as they happen, so they reach today.
const isLive = (key) => /^(job|event):/.test(key || '');
const ZOOMS = { day: 1, '7d': 7, '28d': 28 };
// Marks: what you did and what happened, by kind.
const KINDS = { deploy: ['rocket', 'Deploys'], release: ['github', 'Releases'], post: ['megaphone', 'Posts'], ad: ['target', 'Ads'], mention: ['chat', 'Mentions'], note: ['star', 'Notes'], custom: ['layers', 'Custom events'], alert: ['bell', 'Alerts'] };
const kindOf = (k) => (k === 'custom' ? 'custom' : k === 'deploy' ? 'deploy' : k === 'release' || k === 'extension' ? 'release' : k === 'post' ? 'post' : k === 'ad' ? 'ad' : k === 'mention' ? 'mention' : 'note');
const CHANGE_RULES = new Set(['traffic', 'search', 'installs', 'goals']);
const BREAKDOWN_REPORTS = {
  page: ['pages', 'View pages'], source: ['traffic', 'View traffic report'],
  query: ['search', 'View search report'],
};

function timelineChange(alert) {
  if (!CHANGE_RULES.has(alert.rule) || !Number.isFinite(alert.value) || !Number.isFinite(alert.baseline)) {
    return { label: alert.title || alert.label, detail: alert.detail };
  }
  return {
    label: (alert.title || alert.label).replace('sessions ', 'visits ').replace(/\s+[+−-]?\d+(?:[.,]\d+)?%$/, ''),
    detail: `${metricNumber(alert.value)} that day · ${metricNumber(alert.baseline)} per day over the previous 7 days`,
  };
}

const COLORS = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)', 'var(--series-7)', 'var(--series-8)'];
const pageName = (p) => (p === '/' ? 'Home page' : p);

function metricAmount(values, summary) {
  const known = values.filter(Number.isFinite);
  if (!known.length) return null;
  if (summary === 'latest') return known.at(-1);
  const total = known.reduce((a, b) => a + b, 0);
  return summary === 'average' ? total / known.length : total;
}

const metricNumber = (value, currency = '') => value == null ? '—' : currency ? moneyFormat(currency)(value) : value.toLocaleString('en-US', { maximumFractionDigits: 1 });

// A usual day: the same weekday over the four weeks before (the median, like the
// server's own baseline, which visits use directly so every sentence agrees).
export function usualOf(map, date, k) {
  if (k === 'sessions' && map.get(date)?.baseline != null) return map.get(date).baseline;
  const vals = [7, 14, 21, 28].map((n) => map.get(addD(date, -n))?.[k]).filter((v) => v !== null && v !== undefined).sort((a, b) => a - b);
  if (!vals.length) return null;
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 ? vals[mid] : (vals[mid - 1] + vals[mid]) / 2;
}

export function Timeline({ site, sites, params: asked }) {
  const [inspectorCollapsed, setInspectorCollapsed] = usePersistent('tl-inspector-collapsed', false);
  const scope = site ? site.id : 'all';
  const today = iso(Date.now());
  const yesterday = addD(today, -1);
  const params = movedParams(asked);
  const last = isLive(params.get('f')) ? today : yesterday;
  const zoom = ['day', '7d', '28d', 'month', 'year'].includes(params.get('z')) ? params.get('z') : 'month';
  // Today can be opened, but it isn't over: periods, totals and comparisons end at `last`.
  const endMax = zoom === 'day' ? today : last;
  const end = params.get('end') && params.get('end') <= endMax ? params.get('end') : last;
  const month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : last.slice(0, 7);
  const focus = params.get('f') || '';
  const asBars = params.get('v') === 'bar' && zoom !== 'day';
  const picked = params.get('day') || '';
  const [marks, setMarks] = usePersistent('tl-marks', Object.keys(KINDS).join(','));
  // Marks introduced after the preference was saved start visible.
  const defaultMarks = ['ad', 'custom'];
  const savedMarks = new Set(marks.split(',').filter(Boolean));
  const layers = Object.keys(KINDS).filter((kind) => savedMarks.has(kind) || (defaultMarks.includes(kind) && !savedMarks.has(`-${kind}`)));
  const [menu, setMenu] = useState('');
  const [adding, setAdding] = useState(false);
  const phone = usePhone();
  // The walk-through: once on a first visit, then from "Tour".
  const [toured, setToured] = usePersistent('tour-timeline', false);
  // ?tour=1 (Home's walk-through link) starts it on arrival.
  const [touring, setTouring] = useState(() => params.has('tour'));
  const endTour = () => { setTouring(false); setToured(true); if (params.has('tour')) go({ tour: '' }); };

  const go = (patch) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v === '' || v === null || v === undefined ? p.delete(k) : p.set(k, v));
    const path = site ? `/site/${site.id}/timeline` : '/timeline';
    navigate(`${path}${p.toString() ? `?${p}` : ''}`);
    if (!phone && patch.day && inspectorCollapsed) setInspectorCollapsed(false);
    setMenu('');
  };

  // The window's days (future days of this month included, drawn empty).
  const days = windowDays(zoom, end, month, last);
  const first = days[0];
  const lastData = days.filter((d) => d <= last).at(-1) || first;
  // The last 7 days read as a list, so today joins them on top.
  const weekToday = zoom === '7d' && end === last && last !== today;
  const through = days.includes(today) || weekToday ? today : lastData;
  const back = zoom === 'year' ? 28 : Math.max(28, days.length);
  // Three days more than shown: a mark's effect is read from the days after it.
  const after = through >= last ? through : [addD(through, 3), last].sort()[0];
  const metrics = useAsync(() => api.get(`/calendar/metrics${qs({ site: scope, from: addD(first, -back), to: after })}`), [scope, first, after]);
  const events = useAsync(() => api.get(`/calendar/events${qs({ site: scope, from: first, to: through })}`), [scope, first, through]);
  // The numbers you turned off (Choose numbers, or the phone's Goals). One a link asks for is there all the same.
  // On a site shared with you those are its owner's choices, so you see them all.
  const turnedOff = useAsync(() => (site?.shared ? { off: [] } : api.get(`/phone/shown${qs({ site: scope })}`)), [scope]);
  const inView = site ? [site] : sites.filter((s) => !s.demo);
  const shows = shownBy(turnedOff.data?.off, inView);
  const [choosing, setChoosing] = useState(false);
  const canChoose = site ? !site.shared : sites.some((s) => !s.shared);
  const hasData = (key) => !MONEY.has(key) || (metrics.data?.days || []).some((d) => d.date >= first && d.date <= through && d[key] != null);
  const totals = METRICS.filter(([key]) => shows.metric(key) && hasData(key));
  const askedMetric = METRICS.some(([k]) => k === params.get('m')) ? params.get('m') : '';
  const askedLens = Object.keys(LENSES).includes(params.get('by')) ? params.get('by') : '';
  // Opens on visits, or on what's left: another total, else your first goal. A day's summary is about the whole day.
  const noTotals = Boolean(turnedOff.data && metrics.data) && !totals.length;
  const lens = askedLens || (noTotals && !askedMetric && zoom !== 'day' ? 'goal' : 'amount');
  const metric = askedMetric || totals[0]?.[0] || 'sessions';
  // Seven days are a line or bars, never a calendar; with a breakdown on, "Each one" draws a line per item.
  const asLine = params.get('v') === 'line' && zoom !== 'day' && (zoom !== '7d' || lens !== 'amount');
  const L = LENSES[lens];
  const hasMetricPicker = Boolean(L?.picker);
  const lead = useAsync(async () => {
    if (!L) return null;
    const get = (by) => api.get(`/calendar/breakdown${qs({ site: scope, from: addD(first, -back), to: through, by, limit: 200, daily: 1 })}`);
    // The extras are optional: a site without Bing, AI checks or jobs just has none.
    const [main, ...extra] = await Promise.all([get(lens), ...({ query: ['bing', 'citation'], goal: ['job'] }[lens] || []).map((by) => get(by).catch(() => ({ rows: [] })))]);
    if (lens === 'query') {
      const bing = extra[0].rows.filter((r) => r.unit === 'clicks');
      const ai = extra[1].rows.filter((r) => r.key === 'own');
      const rows = [
        ...bing.map((r) => ({ ...r, key: bing.length > 1 ? `bing:${r.key}` : 'bing', group: 'Where from' })),
        ...ai.map((r) => ({ ...r, key: 'ai', label: 'AI answers citing you', unit: 'answers', group: 'Where from' })),
        ...main.rows.map((r) => ({ ...r, group: 'Google searches' })),
      ];
      return { ...main, rows };
    }
    if (lens === 'goal') return { ...main, rows: [...main.rows.map((r) => ({ ...r, group: /(^| )metric:/.test(r.key) ? 'Connected metrics' : 'Goals' })), ...extra[0].rows.map((r) => ({ ...r, key: `job:${r.key}`, group: 'Job results' }))] };
    return main;
  }, [scope, first, through, lens]);

  const map = new Map((metrics.data?.days || []).map((d) => [d.date, d]));
  const usual = (d, k = metric) => usualOf(map, d, k);
  const evList = [
    ...(events.data?.events || []).map((e) => ({ date: e.date, kind: kindOf(e.kind), label: e.label, url: e.url })),
    ...(events.data?.alerts || []).map((a) => ({ date: a.date, kind: 'alert', ...timelineChange(a) })),
  ].filter((e) => layers.includes(e.kind));
  const evOn = (d) => evList.filter((e) => e.date === d);

  const customTypes = events.data?.site === scope ? events.data.customTypes || [] : [];
  const customDates = days.filter((date) => date <= last);
  const customTotals = new Map();
  for (const event of events.data?.site === scope ? events.data.events || [] : []) {
    if (event.kind !== 'custom' || !event.eventType) continue;
    const key = event.eventType.toLowerCase();
    if (!customTotals.has(key)) customTotals.set(key, new Map());
    const totals = customTotals.get(key);
    totals.set(event.date, (totals.get(event.date) || 0) + event.value);
  }
  const breakdown = lens === 'goal' && lead.data ? {
    ...lead.data,
    rows: [...lead.data.rows, ...customTypes.map((type) => ({ ...type, key: `event:${type.key}`, group: 'Custom events', days: lead.data.dates.map((date) => (customDates.includes(date) ? customTotals.get(type.key)?.get(date) ?? 0 : null)) }))],
  } : lead.data;

  // Each lens item's value per day, over the window and the days before it.
  const items = (breakdown?.by === lens ? breakdown.rows : []).filter((r) => lens !== 'goal' || r.key === focus || shows.goal(r.key)).map((r, i) => {
    const byDate = new Map(breakdown.dates.map((d, j) => [d, r.days[j]]));
    const inWin = days.filter((d) => d <= last).map((d) => hasMetricPicker ? byDate.get(d) ?? null : byDate.get(d) || 0);
    const before = days.filter((d) => d <= last).map((d) => byDate.get(addD(d, -days.length)) ?? null);
    const total = metricAmount(inWin, r.summary);
    const prev = zoom === 'year' || (!hasMetricPicker && before.some((v) => v === null)) ? null : metricAmount(before, r.summary);
    const since = breakdown.dates.find((d) => byDate.get(d) > 0);
    return { key: r.key, label: r.label || (lens === 'page' ? pageName(r.key) : r.key), summary: r.summary, currency: r.currency, unit: (lens === 'page' || lens === 'source') ? 'visits' : lens === 'query' ? r.unit || 'clicks' : r.unit, group: r.group, color: COLORS[i % COLORS.length], byDate, series: inWin, total, prev, fresh: since && since >= first ? since : null };
  });
  const ofDay = (d) => (L ? map.get(d)?.[L.of] || 0 : 0);
  const share = (it, d) => (ofDay(d) ? (it.byDate.get(d) || 0) / ofDay(d) : 0);
  const baseShare = (it, d) => [7, 14, 21, 28].reduce((a, n) => a + share(it, addD(d, -n)), 0) / 4;
  // A day is named only when something starts: a new item, or one running at 2× its usual share.
  const jumpOn = (d) => {
    const hot = (dd, it) => { const s = share(it, dd); const b = baseShare(it, dd); return s >= 0.08 && b > 0.005 && s / b >= 2 ? s / b : 0; };
    return items
      .filter((it) => it.group !== 'Where from')
      .map((it) => ({ it, isNew: it.fresh === d && share(it, d) >= 0.05, ratio: hot(d, it) }))
      .filter((x) => x.isNew || (x.ratio && !hot(addD(d, -1), x.it)))
      .sort((a, b) => Number(b.isNew) - Number(a.isNew) || b.ratio - a.ratio)[0];
  };
  const focused = items.find((it) => it.key === focus) || (lens === 'goal' && !askedLens ? items[0] : undefined);
  // Sources, landing pages and searches add up to the day's total, so "All" is a real
  // choice for them: the calendar shows the total and names the days one of them takes off;
  // picking one plots it alone. Goals, metrics and the rest don't add up (installs + minutes
  // means nothing), so for those you pick one.
  const canAll = ['page', 'source', 'query'].includes(lens);
  const showAll = canAll && !focused;
  const pickOne = hasMetricPicker && !showAll;
  const allMax = showAll ? Math.max(1, ...days.map((d) => map.get(d)?.[L.of] || 0)) : 1;
  const focusedPeak = hasMetricPicker && focused ? Math.max(1, ...focused.series.map((v) => v || 0)) : 1;
  const max = Math.max(1, ...days.map((d) => map.get(d)?.[metric] || 0));
  const fill = (d) => {
    const row = map.get(d);
    if (!hasMetricPicker && (!row || row[metric] === null)) return '';
    if (showAll) return row?.[L.of] != null ? amountFill(row[L.of], allMax) : '';
    if (focused && hasMetricPicker) return peakFill(focused.byDate.get(d), focusedPeak, focused.color);
    if (focused) return shareFill(share(focused, d), focused.color);
    return lens === 'amount' ? amountFill(row[metric], max) : '';
  };
  const money = moneyFormat(metrics.data?.currency);
  // A metric's value as text: money in the currency, counts as counts (vk: short).
  const vf = (v, k = metric) => (v === null || v === undefined ? '—' : MONEY.has(k) ? money(v) : fmt(v));
  const vk = (v, k = metric) => (MONEY.has(k) && v !== null && v !== undefined ? money(v) : kfmt(v));
  // On a phone the calendar is the screen and one day (the picked one, else yesterday)
  // sits in a sheet docked above the tab bar (DaySheet).
  const phoneDay = picked && picked <= today ? picked : last;
  const selectedDay = phone && zoom !== 'day' ? phoneDay : picked;
  const selectDay = (day) => go({ day: selectedDay === day && (phone || !inspectorCollapsed) ? '' : day });
  const ctx = { map, metric, lens, items, hasMetricPicker: pickOne, usual, fill, evOn, jumpOn, focused, share, last, picked: selectedDay, selectDay, L, phone, go, vf, vk, today, shows };
  const touch = useRef(null);
  // A day picked on a phone stays in sight above the sheet that rose to show it, as Maps
  // keeps a picked place visible above its card.
  useEffect(() => {
    if (!phone || !picked) return undefined;
    const t = setTimeout(() => {
      const cell = document.querySelector('.tl-phone .sel');
      const sheet = document.querySelector('.tl-sheet');
      if (!cell || !sheet) return;
      const top = document.querySelector('.nx-ptop')?.getBoundingClientRect().bottom || 0;
      const r = cell.getBoundingClientRect();
      const below = r.bottom - (sheet.getBoundingClientRect().top - 12);
      const above = top + 12 - r.top;
      if (below > 0) window.scrollBy({ top: below, behavior: 'smooth' });
      else if (above > 0) window.scrollBy({ top: -above, behavior: 'smooth' });
    }, 320);
    return () => clearTimeout(t);
  }, [phone, picked]);
  const swipe = {
    onTouchStart: (e) => { const t = e.touches[0]; touch.current = [t.clientX, t.clientY]; },
    onTouchEnd: (e) => {
      if (!touch.current) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.current[0];
      const dy = t.clientY - touch.current[1];
      touch.current = null;
      if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
      const to = addD(phoneDay, dx < 0 ? 1 : -1);
      if (to <= today) go({ day: to === last ? '' : to });
    },
  };

  // Header controls.
  const periodLabel = zoom === 'day' ? (end === today ? 'Today' : end === yesterday ? 'Yesterday' : fmtD(end, { weekday: 'short', day: 'numeric', month: 'short' }))
    : zoom === 'month' ? (phone ? fmtD(`${month}-01`, { month: 'short', year: 'numeric' }) : monthName(month))
    : zoom === 'year' ? 'Last 12 months'
    : end === last ? `Last ${ZOOMS[zoom]} days` : `${fmtD(first, { day: 'numeric', month: 'short' })} – ${fmtD(end, { day: 'numeric', month: 'short' })}`;
  const step = (dir) => (zoom === 'month' ? go({ month: shiftMonth(month, dir), day: '' }) : go({ end: addD(end, dir * ZOOMS[zoom]), day: '' }));
  const offNext = zoom === 'year' || (zoom === 'month' ? month >= today.slice(0, 7) : end >= endMax);
  const months = Array.from({ length: 6 }, (_, i) => shiftMonth(today.slice(0, 7), -i));
  // Home uses the full day report, independent of a single metric or breakdown.
  const home = zoom === 'day' && lens === 'amount';
  const summaryDate = zoom === 'day' ? end : picked || lastData;
  const showSummary = () => go({ z: 'day', end: summaryDate <= today ? summaryDate : yesterday, day: '', by: '', f: '', m: '', v: '' });
  const showLens = (by, f = '') => go({ by, f, ...(home ? { z: '', month: end.slice(0, 7), day: end } : {}) });
  const byLabel = home ? 'Home' : L?.name || 'All traffic';
  const lensRow = (k) => <MenuItem key={k} on={lens === k} onClick={() => showLens(k)}>{LENSES[k].name}</MenuItem>;
  const lensItems = (
    <>
      {phone && <MenuItem on={home} onClick={showSummary}>Day summary</MenuItem>}
      {(totals.length > 0 || lens === 'amount') && <MenuItem on={!home && lens === 'amount'} onClick={() => showLens('')}>All traffic</MenuItem>}
      {Object.keys(LENSES).filter((k) => k === lens || shows.lens(k)).map(lensRow)}
      {canChoose && <><hr /><button type="button" class="nx-pop-row" role="menuitem" onClick={() => { setMenu(''); setChoosing(true); }}><Icon name="sliders" size={14} />Choose numbers</button></>}
    </>
  );
  const markRows = Object.entries(KINDS).map(([k, [ic, l]]) => {
    const on = layers.includes(k);
    const n = [...(events.data?.events || []).map((e) => kindOf(e.kind)), ...(events.data?.alerts || []).map(() => 'alert')].filter((x) => x === k).length;
    return (
      <button key={k} type="button" class="nx-pop-row" role="menuitemcheckbox" aria-checked={on}
        onClick={() => {
          savedMarks.delete(on ? k : `-${k}`);
          if (!on || defaultMarks.includes(k)) savedMarks.add(on ? `-${k}` : k);
          setMarks([...savedMarks].join(','));
        }}>
        <span class={`tl-cbx${on ? ' on' : ''}`}>{on && <Icon name="check" size={11} />}</span><Icon name={ic} size={14} />{l}<span class="nx-pop-meta">{n}</span>
      </button>
    );
  });
  const ways = zoom !== '7d' ? [['', 'Calendar', 'calendar'], ['line', 'Line', 'chart'], ['bar', 'Bars', 'bars']]
    : lens === 'amount' ? [['', 'Line', 'chart'], ['bar', 'Bars', 'bars']]
    : [['', 'Total', 'chart'], ['line', 'Each one', 'trend'], ['bar', 'Bars', 'bars']];
  const way = asBars ? 'bar' : asLine ? 'line' : '';
  const drawAs = (
    <span class="tl-seg" role="group" aria-label="Draw as">
      {ways.map(([v, name, icon]) => <button key={name} type="button" class={way === v ? 'on' : ''} aria-pressed={way === v} onClick={() => go({ v })}><Icon name={icon} size={15} />{name}</button>)}
    </span>
  );
  const jobsHref = site ? `#/site/${encodeURIComponent(site.id)}/jobs` : '#/jobs';
  const addBtn = !site?.shared && <button type="button" class="nx-icon-btn" data-tour="add" title="Add to Trends" aria-label="Add to Trends" onClick={() => setAdding(true)}><Icon name="plus" size={15} /></button>;
  const pickerLabel = { page: 'landing page', source: 'traffic source', query: 'search', goal: 'goal' }[lens];
  const pickerNames = { page: 'landing pages', source: 'traffic sources', query: 'searches' }[lens] || 'goals';
  const pickerPrompt = { page: 'All landing pages', source: 'All sources', query: 'All searches' }[lens] || 'Choose a goal';
  const groups = [...new Set(items.map((it) => it.group || ''))];
  const allTotal = canAll ? days.filter((d) => d <= last).reduce((a, d) => a + (map.get(d)?.[L.of] || 0), 0) : 0;
  const metricPicker = hasMetricPicker && (
    <select class="tl-pbtn tl-goal-metric" aria-label={`Trends ${pickerLabel}`} value={focused?.key || ''}
      disabled={!items.length} onChange={(e) => go({ f: e.currentTarget.value })}>
      <option value="">{lead.loading ? `Loading ${pickerNames}…` : items.length ? (canAll ? `${pickerPrompt} · ${metricNumber(allTotal)} ${L.of === 'clicks' ? 'clicks' : 'visits'}` : pickerPrompt) : `No ${pickerNames} available`}</option>
      {groups.map((g) => {
        const options = items.filter((it) => (it.group || '') === g).map((item) => {
          const period = item.summary === 'average' ? 'daily average' : item.summary === 'latest' ? 'latest' : 'total';
          const amount = item.total == null ? 'No data' : `${metricNumber(item.total, item.currency)} ${lens !== 'goal' && item.unit ? item.unit : period}`;
          return <option key={item.key} value={item.key}>{item.label} · {amount}</option>;
        });
        return groups.length > 1 ? <optgroup key={g} label={g}>{options}</optgroup> : options;
      })}
    </select>
  );
  const totalsMetrics = METRICS.filter(([key]) => key === metric || totals.some(([k]) => k === key));
  const selectMetric = (key) => go({ m: key === totals[0]?.[0] ? '' : key });
  const timelinePicker = L ? metricPicker : phone ? (
    <select class="tl-pbtn tl-goal-metric" aria-label="Trends metric" value={metric}
      onChange={(e) => selectMetric(e.currentTarget.value)}>
      {totalsMetrics.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  ) : (
    <Menu name="metric" open={menu} setOpen={setMenu} cls="nx-chip tl-metric-trigger" title="What the days show"
      label={<><span>{totalsMetrics.find(([key]) => key === metric)?.[1]}</span><Icon name="chevron" size={13} class="tl-select-chevron" /></>}>
      {totalsMetrics.map(([key, label]) => <MenuItem key={key} on={key === metric} onClick={() => selectMetric(key)}>{label}</MenuItem>)}
    </Menu>
  );
  const pickerSlot = !home && (
    <span class="tl-picker-slot">
      {timelinePicker}
      {timelinePicker && (phone || L) && <Icon name={phone ? 'updown' : 'chevron'} size={phone ? 11 : 13} />}
    </span>
  );
  const report = site && BREAKDOWN_REPORTS[lens];
  const metricSetup = site && !site.demo && !site.shared && focused?.group === 'Connected metrics'
    ? `#/account?${new URLSearchParams({ i: 'metrics', edit: 'new', site: site.id })}`
    : '';
  const reportLink = site && !site.demo && !site.shared && lens === 'query' && focus.startsWith('bing')
    ? <a class="tl-report-link" href="#/account?i=bing">Bing settings <Icon name="chevron" size={11} /></a>
    : metricSetup ? <a class="tl-report-link" href={metricSetup}>Add a connected metric <Icon name="chevron" size={11} /></a>
    : site && lens === 'goal' ? (
      <span class="tl-report-links">
        {!site.demo && !site.shared && <a class="tl-report-link" href={`#/site/${site.id}/goals?edit=1`}><Icon name="target" size={11} /> Edit goals</a>}
        {canChoose && <button type="button" class="tl-report-link" onClick={() => setChoosing(true)}><Icon name="sliders" size={11} /> Choose numbers</button>}
        {site.modes?.warehouse && <a class="tl-report-link" href={`#/site/${site.id}/journeys`}>How people get there <Icon name="chevron" size={11} /></a>}
      </span>
    )
    : report && <a class="tl-report-link" href={`#/site/${site.id}/${report[0]}`}>{report[1]} <Icon name="chevron" size={11} /></a>;
  // The period is the page's heading, on one line with what the days show; a phone has it in its toolbar.
  const arrow = (label, dir, off) => <button type="button" class="nx-icon-btn" aria-label={label} title={label} disabled={off} onClick={() => step(dir)}><Icon name="chevron" size={phone ? 14 : 16} class={dir < 0 ? 'flip' : undefined} /></button>;
  const earlier = arrow('Earlier', -1, zoom === 'year');
  const later = arrow('Later', 1, offNext);
  const periodMenu = (
    <Menu name="period" open={menu} setOpen={setMenu} title={phone ? undefined : 'Pick the period'} label={<>{periodLabel} <Icon name={phone ? 'updown' : 'chevron'} size={phone ? 12 : 16} /></>} cls={phone ? 'tl-pbtn' : 'tl-when-btn'}>
      <MenuItem on={zoom === 'day' && end === today} onClick={() => go({ z: 'day', end: today, day: '' })}>Today so far</MenuItem>
      <MenuItem on={zoom === 'day' && end === yesterday} onClick={() => go({ z: 'day', end: last === today ? yesterday : '', day: '' })}>Yesterday</MenuItem>
      <MenuItem on={zoom === '7d' && end === last} onClick={() => go({ z: '7d', end: '', day: '' })}>Last 7 days</MenuItem>
      <MenuItem on={zoom === '28d' && end === last} onClick={() => go({ z: '28d', end: '', day: '' })}>Last 28 days</MenuItem>
      <hr />
      {months.map((ym) => <MenuItem key={ym} on={zoom === 'month' && month === ym} onClick={() => go({ z: '', month: ym === last.slice(0, 7) ? '' : ym, day: '' })}>{monthName(ym)}</MenuItem>)}
      <hr />
      <MenuItem on={zoom === 'year'} onClick={() => go({ z: 'year', day: '' })}>Last 12 months</MenuItem>
    </Menu>
  );
  // The arrows come first, so they stay put while the month's name changes length.
  const periodCtl = phone ? <div class="tl-period">{earlier}{periodMenu}{later}</div> : (
    <div class="tl-period tl-when">
      <h1 class="sr-only">Trends, {periodLabel}</h1>
      <span class="tl-when-step" role="group" aria-label="Step through time">{earlier}{later}</span>
      {periodMenu}
      {!offNext && <button type="button" class="nx-chip" onClick={() => go({ month: '', end: zoom === 'day' ? today : '', day: '' })}>Today</button>}
    </div>
  );
  const controls = phone ? (
    <div class="tl-ctl" role="group" aria-label="Trends controls">
      <div class="tl-toolbar">
        {periodCtl}
          <span class="tl-bar">
            <span data-tour="opts"><OptionsSheet title="View" label="View options">
              <section class="nx-opts-sec"><h3 class="nx-label-sm">On the days</h3><div class="nx-pop-list">{lensItems}</div></section>
              {zoom !== 'day' && <section class="nx-opts-sec"><h3 class="nx-label-sm">Draw as</h3>{drawAs}</section>}
              <section class="nx-opts-sec"><h3 class="nx-label-sm">Marks on the days</h3><div class="nx-pop-list">{markRows}</div></section>
              <section class="nx-opts-sec"><button type="button" class="nx-pop-row" onClick={() => setTimeout(() => setTouring(true), 300)}><Icon name="sparkles" size={14} />Take the tour</button></section>
            </OptionsSheet></span>
            {addBtn}
          </span>
      </div>
      {pickerSlot}
    </div>
  ) : (
    <div class="tl-acts" role="group" aria-label="Trends view">
      {zoom === 'day' ? <button type="button" class="nx-chip" onClick={() => go({ z: '', month: end.slice(0, 7), day: end, end: '' })}><Icon name="calendar" size={14} /> Back to calendar</button> : <>
        <span class="tl-ctl"><span class="tl-toolbar"><span class="tl-filter-group" data-tour="by">
          <Menu name="by" open={menu} setOpen={setMenu} label={<><span>{byLabel}</span><Icon name="chevron" size={13} class="tl-select-chevron" /></>} cls="nx-chip tl-breakdown" title="What the days show">{lensItems}</Menu>
          {pickerSlot}
        </span></span></span>
        {drawAs}
        <span data-tour="marks"><Menu name="view" open={menu} setOpen={setMenu} label={<>Marks <Icon name="chevron" size={13} class="tl-select-chevron" /></>} cls="nx-chip" title="Which marks show on the days">
          {markRows}
          <hr /><button type="button" class="nx-pop-row" onClick={() => { setMenu(''); setTouring(true); }}><Icon name="sparkles" size={14} />Take the tour</button>
        </Menu></span>
        <button type="button" class="nx-chip" onClick={showSummary} title="One day, hour by hour">Day summary</button>
      </>}
      {addBtn}
      {zoom !== 'day' && (
        <button type="button" class="nx-icon-btn tl-insp-toggle" aria-expanded={!inspectorCollapsed} aria-controls="tl-inspector"
          aria-label={inspectorCollapsed ? 'Show details' : 'Hide details'} title={inspectorCollapsed ? 'Show details' : 'Hide details'}
          onClick={() => setInspectorCollapsed(!inspectorCollapsed)}><Icon name="panelRight" size={16} /></button>
      )}
    </div>
  );

  const addForm = adding && (
    <TimelineCreate scope={scope} sites={sites} date={zoom === 'day' ? end : picked || last} today={today} customTypes={customTypes} jobsHref={jobsHref}
      onClose={() => setAdding(false)} onAdded={(event) => {
        setAdding(false);
        if (event?.kind === 'custom') {
          go({ by: 'goal', f: `event:${event.eventType.toLowerCase()}`, z: '', end: '', month: event.date.slice(0, 7), day: event.date });
        }
        events.reload();
      }} onGoalSaved={(target) => {
        setAdding(false);
        if (scope === 'all') navigate(`/site/${target.id}/timeline?by=goal`);
        else {
          if (lens === 'goal') lead.reload();
          go({ by: 'goal', f: '' });
        }
      }} />
  );

  const chooser = choosing && (
    <TrendsShown scope={scope} label={site ? site.label : 'All sites together'} onClose={() => setChoosing(false)}
      changed={(id, on) => {
        turnedOff.reload();
        // The one on screen was asked for by the address: turned off, it goes from there too.
        if (!on && id === numberOn({ lens, metric, focus: focused?.key }, inView)) go({ by: '', f: '', m: '' });
      }} />
  );

  const loading = !metrics.data || (!turnedOff.data && !turnedOff.error) || (L && lead.data?.by !== lens && !lead.error);
  const err = metrics.error || events.error || lead.error;
  const ready = !loading && !err && zoom !== 'day';
  // First visit: start once the calendar has drawn.
  useEffect(() => {
    if (toured || touring || !ready) return undefined;
    const t = setTimeout(() => setTouring(true), 600);
    return () => clearTimeout(t);
  }, [ready, toured]);
  const tour = touring && ready && <TimelineTour phone={phone} onDone={endTour} />;

  if (phone && zoom !== 'day') {
    return (
      <div class="nx-page tl-phone">
        {addForm}
        {chooser}
        {tour}
        {controls}
        {err ? <ErrorState error={err} onRetry={() => { metrics.reload(); events.reload(); lead.reload?.(); }} />
          : loading ? <Loading height={320} owl label="Reading every day…" />
          : (
            <>
              {reportLink}
              <div class="tl-map card card-plain">
                {asLine || (asBars && zoom !== '7d') ? <GraphView days={days} items={items} ctx={ctx} evList={evList} bars={asBars} />
                  : zoom === 'year' ? <YearGrid days={days} ctx={ctx} />
                  : zoom === '7d' ? <WeekView days={weekToday ? [...days, today] : days} ctx={ctx} bars={asBars} />
                  : <MonthGrid days={days} zoom={zoom} ctx={ctx} />}
                <ScaleKey ctx={ctx} asLine={asLine} asBars={asBars} zoom={zoom} />
              </div>
            </>
          )}
        <DaySheet picked={picked} swipe={swipe}>
          <DayPanel key={phoneDay} site={site} scope={scope} date={phoneDay} ctx={ctx} />
        </DaySheet>
      </div>
    );
  }

  const about = {
    page: 'Where people landed each day. Pick a page to see it alone',
    source: 'Where people came from each day. Pick a source to see it alone',
    query: 'Clicks from search each day. Pick a search to see it alone',
    goal: 'What people did each day. Pick a goal to see its days',
  }[home ? '' : lens] || (phone ? 'How every day went, where people landed, what shipped' : '');
  const sub = !home && focused ? `${LENSES[lens].name}: ${focused.label}, day by day` : about;
  return (
    <Page title="Trends" heading={phone ? null : periodCtl} sub={sub} actions={phone ? controls : null} corner={phone ? null : controls}>
      {tour}
      {addForm}
      {chooser}
      {err ? <ErrorState error={err} onRetry={() => { metrics.reload(); events.reload(); lead.reload?.(); }} />
        : loading ? <Loading height={420} owl label="Reading every day…" />
        : (
          <>
            {reportLink}
            <div class={`tl-split${zoom === 'day' ? ' one' : inspectorCollapsed && !phone ? ' compact' : picked ? ' picked' : ''}`}>
              <div class="tl-map card card-plain">
                {zoom === 'day' ? <DayPanel site={site} scope={scope} date={end} ctx={ctx} inline />
                  : asLine || (asBars && zoom !== '7d') ? <GraphView days={days} items={items} ctx={ctx} evList={evList} bars={asBars} />
                  : <div class="tl-calendar-scroll" role="region" aria-label="Trends calendar" tabIndex={0}>
                    {zoom === 'year' ? <YearGrid days={days} ctx={ctx} />
                      : zoom === '7d' ? <WeekView days={weekToday ? [...days, today] : days} ctx={ctx} bars={asBars} />
                      : <MonthGrid days={days} zoom={zoom} ctx={ctx} />}
                  </div>}
                {zoom !== 'day' && <ScaleKey ctx={ctx} asLine={asLine} asBars={asBars} zoom={zoom} />}
              </div>
              {zoom !== 'day' && !phone && (
                <aside id="tl-inspector" class="tl-insp card card-plain" aria-label="Trends details" hidden={inspectorCollapsed}>
                  {!inspectorCollapsed && (picked ? <DayPanel site={site} scope={scope} date={picked} ctx={ctx} onClose={() => go({ day: '' })} />
                    : <WindowPanel days={days} zoom={zoom} label={periodLabel} items={items} ctx={ctx} evList={evList} />)}
                </aside>
              )}
            </div>
          </>
        )}
    </Page>
  );
}

// The phone's day sheet, docked above the tab bar like Maps' place card: peek (the
// day's headline), half (its numbers) or full (everything). Drag it anywhere, or tap
// the grip to step up; picking a day on the calendar lifts it to half. Swipe sideways
// for the day before or after.
//
// Touch rules (as Maps): a vertical drag moves the sheet, not the page behind it,
// unless the sheet is full and its content can scroll that way: then the content
// scrolls, and once it is back at the top, dragging down lowers the sheet again.
const SNAPS = ['peek', 'half', 'full'];
function DaySheet({ picked, swipe, children }) {
  const [snap, setSnap] = useState('peek');
  const [dragH, setDragH] = useState(null);
  const [, setVp] = useState(0);
  const sheet = useRef(null);
  const body = useRef(null);
  const g = useRef(null); // the gesture in progress
  const tapped = useRef(false);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const sizes = () => {
    const vh = window.visualViewport?.height || window.innerHeight;
    const top = document.querySelector('.nx-ptop')?.getBoundingClientRect().bottom || 60;
    const bar = document.querySelector('.nx-tabbar')?.offsetHeight || 60;
    const full = Math.max(320, vh - top - bar - 8);
    // Peek: the date, the verdict and the day's visits with their comparison (DayCard).
    return { peek: 144, half: Math.min(full, Math.round(vh * 0.52)), full, bar };
  };
  useEffect(() => { if (picked) setSnap((x) => (x === 'peek' ? 'half' : x)); }, [picked]);
  useEffect(() => { if (body.current && snap !== 'full') body.current.scrollTop = 0; }, [snap]);
  // The browser's toolbars come and go as the page scrolls, which changes the room the
  // sheet has: measure again when they do.
  useEffect(() => {
    const on = () => setVp((n) => n + 1);
    const vv = window.visualViewport;
    (vv || window).addEventListener('resize', on);
    return () => (vv || window).removeEventListener('resize', on);
  }, []);
  const z0 = sizes();
  const h = dragH ?? z0[snap];
  // The page leaves room under the calendar for the sheet, so any day can scroll above it.
  useEffect(() => {
    document.documentElement.style.setProperty('--tl-sheet-h', `${z0[snap]}px`);
    return () => document.documentElement.style.removeProperty('--tl-sheet-h');
  }, [snap, z0[snap]]);

  // Touch listeners go on by hand: touchmove must be non-passive to stop the page
  // behind from scrolling while the sheet is dragged.
  useEffect(() => {
    const el = sheet.current;
    if (!el) return undefined;
    const start = (e) => {
      if (e.touches.length !== 1) { g.current = null; return; }
      const t = e.touches[0];
      g.current = { x: t.clientX, y: t.clientY, h: el.getBoundingClientRect().height, mode: null, samples: [[t.clientY, e.timeStamp]] };
    };
    const move = (e) => {
      const st = g.current;
      if (!st) return;
      const t = e.touches[0];
      const dx = t.clientX - st.x;
      const dy = t.clientY - st.y;
      // Decided on the first move: Chrome ignores preventDefault once a scroll has begun,
      // and a cancelled first move would stop the content scrolling for the whole touch.
      if (!st.mode) {
        if (dx === 0 && dy === 0) return;
        if (Math.abs(dx) > Math.abs(dy)) { st.mode = 'side'; return; } // a day swipe
        const b = body.current;
        const inBody = b && b.contains(e.target);
        const atTop = !b || b.scrollTop <= 0;
        const full = snapRef.current === 'full';
        // Full sheet: content scrolls up freely, and down until it reaches the top.
        st.mode = inBody && full && (dy < 0 || !atTop) ? 'scroll' : 'drag';
      }
      if (st.mode !== 'drag') return;
      e.preventDefault();
      const z = sizes();
      const want = st.h - dy;
      // Past either end the sheet gives a little, like a rubber band.
      const hh = want > z.full ? z.full + (want - z.full) * 0.2 : want < z.peek ? z.peek - (z.peek - want) * 0.3 : want;
      st.samples.push([t.clientY, e.timeStamp]);
      if (st.samples.length > 5) st.samples.shift();
      setDragH(hh);
    };
    const end = (e) => {
      const st = g.current;
      g.current = null;
      if (!st || st.mode !== 'drag') return;
      tapped.current = true; // a drag that ends on the grip is not a tap
      setTimeout(() => { tapped.current = false; }, 400);
      const z = sizes();
      const now = el.getBoundingClientRect().height;
      const [y0, t0] = st.samples[0];
      const [y1, t1] = st.samples[st.samples.length - 1];
      const v = (y0 - y1) / Math.max(1, t1 - t0); // px per ms, up is positive
      const cur = snapRef.current;
      let next = SNAPS.reduce((a, k) => (Math.abs(z[k] - now) < Math.abs(z[a] - now) ? k : a), 'peek');
      if (e.type !== 'touchcancel' && Math.abs(v) > 0.4) {
        // A flick goes one step past wherever the sheet now is, in its direction.
        const order = SNAPS.filter((k) => (v > 0 ? z[k] > now : z[k] < now));
        next = order.length ? (v > 0 ? order[0] : order[order.length - 1]) : cur;
      }
      setDragH(null);
      setSnap(next);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, []);

  const step = () => {
    if (tapped.current) return;
    setSnap((x) => SNAPS[(SNAPS.indexOf(x) + 1) % SNAPS.length]);
  };
  return (
    <section ref={sheet} class={`tl-sheet ${snap}${dragH != null ? ' drag' : ''}`} style={`height:${h}px;bottom:${z0.bar}px`} aria-label="The picked day">
      <button type="button" class="tl-sheet-grip" aria-label={snap === 'full' ? 'Lower the day' : 'Raise the day'} onClick={step}><span class="nx-grab" aria-hidden="true" /></button>
      <div class="tl-sheet-body" ref={body} {...swipe}>{children}</div>
    </section>
  );
}

function windowDays(zoom, end, month, last) {
  if (zoom === 'month') {
    const out = [];
    for (let d = `${month}-01`; d.startsWith(month); d = addD(d, 1)) out.push(d);
    return out;
  }
  if (zoom === 'year') {
    const from = `${shiftMonth(last.slice(0, 7), -11)}-01`;
    const out = [];
    for (let d = from; d <= last; d = addD(d, 1)) out.push(d);
    return out;
  }
  const n = ZOOMS[zoom];
  return Array.from({ length: n }, (_, i) => addD(end, -(n - 1 - i)));
}

function usePhone() {
  const q = '(max-width: 820px)';
  const [phone, setPhone] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const l = matchMedia(q);
    const on = () => setPhone(l.matches);
    l.addEventListener('change', on);
    return () => l.removeEventListener('change', on);
  }, []);
  return phone;
}

// A button that opens a small menu under it; a click anywhere else closes it.
function Menu({ name, open, setOpen, label, cls, title, children }) {
  const ref = useRef(null);
  const isOpen = open === name;
  useEffect(() => {
    if (!isOpen) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(''); };
    addEventListener('pointerdown', off);
    return () => removeEventListener('pointerdown', off);
  }, [isOpen]);
  return (
    <span class="tl-menu" ref={ref}>
      <button type="button" class={`${cls}${isOpen ? ' on' : ''}`} title={title} aria-haspopup="menu" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : name)}>{label}</button>
      {isOpen && <div class="tl-pop nx-pop-list" role="menu">{children}</div>}
    </span>
  );
}
function MenuItem({ on, onClick, children }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={on} class={`nx-pop-row${on ? ' on' : ''}`} onClick={onClick}>
      {children}{on && <span class="nx-pop-meta"><Icon name="check" size={13} /></span>}
    </button>
  );
}

// One tile per number: the window's total, against usual days, and its line. Picks the number.
// A small line that reads out on hover: move anywhere over it and the nearest
// day's number shows above it (nothing shows until you hover).
export function Spark({ vals, dates, color = 'var(--accent)', unit = '', cls = '', format = null }) {
  const [i, setI] = useState(-1);
  const ref = useRef(null);
  const n = vals.length;
  if (n < 2) return null;
  const mx = Math.max(1, ...vals.map((v) => v || 0));
  const y = (v) => 22 - ((v || 0) / mx) * 20;
  const path = curve(vals.map((v, j) => [(j / (n - 1)) * 100, y(v)]));
  const move = (e) => {
    const r = ref.current.getBoundingClientRect();
    setI(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  };
  const at = i >= 0 ? i / (n - 1) : 0;
  return (
    <span ref={ref} class={`tl-spark ${cls}`} onMouseMove={move} onMouseLeave={() => setI(-1)}>
      <svg viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true">
        <path d={path} fill="none" stroke={color} stroke-width="1.5" vector-effect="non-scaling-stroke" />
        {i >= 0 && <line x1={at * 100} x2={at * 100} y1="0" y2="24" stroke="var(--text-3)" stroke-width="1" stroke-dasharray="2 2" vector-effect="non-scaling-stroke" />}
      </svg>
      {i >= 0 && <>
        <i class="tl-sdot" style={`left:${at * 100}%;top:${(y(vals[i]) / 24) * 100}%;background:${color}`} />
        <span class={`tl-tip${at > 0.7 ? ' r' : at < 0.3 ? ' l' : ''}`} style={`left:${at * 100}%`}>
          {fmtD(dates[i], { weekday: 'short', day: 'numeric', month: 'short' })} · {vals[i] == null ? 'no data' : <><b>{format ? format(vals[i]) : Number.isInteger(vals[i]) ? fmt(vals[i]) : vals[i].toLocaleString('en-US', { maximumFractionDigits: 1 })}</b>{unit ? ` ${unit}` : ''}</>}
        </span>
      </>}
    </span>
  );
}

function Cell({ d, ctx }) {
  const n = Number(d.slice(8));
  const row = ctx.map.get(d);
  if (d > ctx.last && d === ctx.today) return <TodayCell d={d} ctx={ctx} />;
  if (d > ctx.last) return <div class="tl-day fut" role="gridcell" data-state="future"><span class="tl-dn">{n}</span></div>;
  // A past day with no row is *no data*, distinct from a future day and from a zero.
  if (!row && !isLive(ctx.focused?.key)) {
    return <div class={`tl-day nodata${d === ctx.today ? ' today' : ''}`} role="gridcell" data-state="no-data"><span class="tl-dn">{n}</span><span class="tl-dv muted">—</span></div>;
  }
  let val = null;
  if (ctx.hasMetricPicker) {
    if (ctx.focused) val = <span class="tl-dv">{metricNumber(ctx.focused.byDate.get(d), ctx.focused.currency)}</span>;
  } else if (ctx.focused) {
    const v = ctx.focused.byDate.get(d) || 0;
    val = <span class="tl-dv">{fmt(v)}{!ctx.phone && <small class="muted">{Math.round(ctx.share(ctx.focused, d) * 100)}%</small>}</span>;
  } else if (ctx.L) {
    const j = ctx.jumpOn(d);
    const tot = ctx.L.of ? row?.[ctx.L.of] : null;
    let jv = null;
    if (j) {
      const x = j.ratio >= 10 ? Math.round(j.ratio) : j.ratio.toFixed(1);
      const what = j.isNew ? 'new' : '↑';
      jv = ctx.phone ? <span class="tl-pbar" style={`background:${j.it.color}`} />
        : <span class="tl-jmp" style={`--c:${j.it.color}`} title={`${j.it.key}: ${j.isNew ? 'new this day' : `${x}× its usual share`}`}><b>{ctx.lens === 'page' ? pageName(j.it.key) : j.it.key}</b><small>{what}</small></span>;
    }
    // All: the day's total, and under it whichever one took off that day.
    val = <span class="tl-dall">{tot != null && <span class="tl-dv">{ctx.phone ? kfmt(tot) : fmt(tot)}</span>}{jv}</span>;
  } else {
    const v = row[ctx.metric];
    val = v == null ? <span class="tl-dv muted">—</span>
      : <span class="tl-dv">{ctx.phone ? ctx.vk(v) : ctx.vf(v)}</span>;
  }
  return (
    <button type="button" class={`tl-day${ctx.picked === d ? ' sel' : ''}${(!ctx.hasMetricPicker && !ctx.L && !ctx.focused && row[ctx.metric] == null) ? ' nodata' : ''}`} data-state={(!ctx.hasMetricPicker && !ctx.L && !ctx.focused) ? (row[ctx.metric] == null ? 'no-data' : (row[ctx.metric] === 0 ? 'zero' : 'data')) : undefined} style={ctx.fill(d)} aria-label={fmtD(d, { weekday: 'long', day: 'numeric', month: 'long' })}
      onClick={() => ctx.selectDay(d)}>
      <CellTop d={d} ctx={ctx} />
      {val}
    </button>
  );
}

// A cell's date and the marks on that day.
function CellTop({ d, ctx }) {
  const ev = ctx.evOn(d);
  return (
    <span class="tl-dtop">
      <span class="tl-dn">{Number(d.slice(8))}</span>
      {ev.length > 0 && (ctx.phone
        ? <span class="tl-dots">{ev.slice(0, 3).map((e, i) => <i key={i} class={e.kind === 'alert' ? 'al' : ''} />)}</span>
        : <span class="tl-dev">{ev.slice(0, 3).map((e, i) => <span key={i} class={e.kind === 'alert' ? 'bad' : ''} title={e.label}><Icon name={KINDS[e.kind][0]} size={12} /></span>)}</span>)}
    </span>
  );
}

// Today: its number so far, never shaded or compared, since the day isn't over.
function TodayCell({ d, ctx }) {
  const row = ctx.map.get(d);
  const v = ctx.focused ? ctx.focused.byDate.get(d) : ctx.hasMetricPicker ? null : ctx.L ? row?.[ctx.L.of] : row?.[ctx.metric];
  const text = v == null ? '' : ctx.hasMetricPicker ? metricNumber(v, ctx.focused?.currency) : ctx.L ? fmt(v) : ctx.phone ? ctx.vk(v) : ctx.vf(v);
  return (
    <button type="button" class={`tl-day today${ctx.picked === d ? ' sel' : ''}`} data-state="partial" aria-label={`Today${text ? `, ${text} so far` : ''}`} onClick={() => ctx.selectDay(d)}>
      <CellTop d={d} ctx={ctx} />
      {text ? <span class="tl-dv">{text}{!ctx.phone && <small class="muted">so far</small>}</span> : !ctx.phone && <span class="tl-dv muted">today</span>}
    </button>
  );
}

// How wide the month's longest number is, in digits: every day's is as big as that one fits.
// A comma or a point takes less than half a digit.
function longest(days, ctx) {
  const text = (d) => {
    const row = ctx.map.get(d);
    if (ctx.hasMetricPicker) return metricNumber(ctx.focused?.byDate.get(d), ctx.focused?.currency);
    const v = ctx.focused ? ctx.focused.byDate.get(d) || 0 : ctx.L ? row?.[ctx.L.of] : row?.[ctx.metric];
    return v == null ? '' : ctx.focused ? fmt(v) : ctx.L ? (ctx.phone ? kfmt : fmt)(v) : (ctx.phone ? ctx.vk : ctx.vf)(v);
  };
  return Math.max(2, ...days.map((d) => text(d).replace(/[.,]/g, '').length + text(d).replace(/[^.,]/g, '').length * 0.45));
}

function MonthGrid({ days, ctx }) {
  const lead = (new Date(tOf(days[0])).getUTCDay() + 6) % 7;
  const wd = ctx.phone ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return (
    <div class="tl-cal" role="grid" style={`--ch:${longest(days, ctx)}`}>
      {wd.map((w, i) => <span key={i} class="tl-wdh">{w}</span>)}
      {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} class="tl-day blank" />)}
      {days.map((d) => <Cell key={d} d={d} ctx={ctx} />)}
    </div>
  );
}

// Seven days as a line or bars: a point and its number per day, and under each point that day's
// name, how it compares and what happened. Today joins as a dashed end (or a pale bar), since it isn't over.
function WeekView({ days, ctx, bars = false }) {
  const valueOf = (d) => { const row = ctx.map.get(d); return ctx.focused ? ctx.focused.byDate.get(d) ?? null : ctx.hasMetricPicker ? null : ctx.L?.of ? row?.[ctx.L.of] ?? null : row?.[ctx.metric] ?? null; };
  const vals = days.map(valueOf);
  const n = days.length;
  const top = Math.max(1, ...vals.map((v) => v || 0)) * 1.18;
  const X = (i) => ((i + 0.5) / n) * 100;
  const Y = (v) => 100 - (v / top) * 100;
  const known = vals.map((v, i) => ({ v, i })).filter((p) => p.v != null);
  const done = known.filter((p) => days[p.i] !== ctx.today);
  const live = known.find((p) => days[p.i] === ctx.today);
  // A day with no number breaks the line instead of being drawn over.
  const runs = done.reduce((all, p, k) => { if (!k || done[k - 1].i !== p.i - 1) all.push([]); all.at(-1).push([X(p.i), Y(p.v)]); return all; }, []);
  const path = runs.map(curve).join('');
  const show = (v) => (ctx.hasMetricPicker ? metricNumber(v, ctx.focused?.currency) : ctx.L ? fmt(v) : ctx.vf(v));
  return (
    <div class="tl-week" style={`--n:${n}`}>
      <div class="tl-wplot">
        {!bars && <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={path} vector-effect="non-scaling-stroke" />
          {live && done.at(-1)?.i === live.i - 1 && <path class="live" d={`M${X(done.at(-1).i)},${Y(done.at(-1).v)} L${X(live.i)},${Y(live.v)}`} vector-effect="non-scaling-stroke" />}
        </svg>}
        {bars ? known.map((p) => (
          <span key={p.i} class={`tl-wbar${p === live ? ' live' : ''}${ctx.picked && ctx.picked !== days[p.i] ? ' off' : ''}`} style={`left:${X(p.i)}%;height:${100 - Y(p.v)}%;width:${54 / n}%;${ctx.focused ? `--c:${ctx.focused.color}` : ''}`} aria-hidden="true"><b>{show(p.v)}</b></span>
        )) : known.map((p) => (
          <span key={p.i} class={`tl-wpt${p === live ? ' live' : ''}${p.v < (vals[p.i - 1] ?? -1) && p.v < (vals[p.i + 1] ?? -1) ? ' low' : ''}`} style={`left:${X(p.i)}%;top:${Y(p.v)}%`} aria-hidden="true"><b>{show(p.v)}</b></span>
        ))}
      </div>
      <div class="tl-wdays">
        {days.map((d, i) => {
          const v = vals[i];
          const partial = d === ctx.today;
          const u = ctx.hasMetricPicker || ctx.L || partial ? null : ctx.usual(d);
          const c = v != null && u ? v / u - 1 : null;
          const jump = ctx.L && !ctx.hasMetricPicker && !partial ? ctx.jumpOn(d) : null;
          const ev = ctx.evOn(d);
          return (
            <button key={d} type="button" class={`tl-wcol${ctx.picked === d ? ' sel' : ''}`} aria-label={`${fmtD(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${show(v)}${partial ? ' so far' : ''}`} onClick={() => ctx.selectDay(d)}>
              <b>{partial ? 'Today' : fmtD(d, { weekday: 'short' })}</b>
              <small>{fmtD(d, { day: 'numeric', month: 'short' })}</small>
              <small class={c === null ? '' : toneClass(changeTone(c))}>{partial ? 'so far' : c === null ? '' : pct(c)}</small>
              {jump && <span class="tl-wev"><i style={`background:${jump.it.color}`} /><span>{ctx.lens === 'page' ? pageName(jump.it.key) : jump.it.key}</span></span>}
              {ev.map((e, k) => <span key={k} class={`tl-wev${e.kind === 'alert' ? ' bad' : ''}`} title={e.label}><Icon name={KINDS[e.kind][0]} size={13} /><span>{e.label}</span></span>)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function YearGrid({ days, ctx }) {
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  return (
    <div class="tl-year">
      {months.map((ym) => {
        const ds = days.filter((d) => d.startsWith(ym));
        const known = ds.map((d) => ctx.map.get(d)?.[ctx.L?.of || ctx.metric]).filter((v) => v != null);
        const lead = (new Date(tOf(`${ym}-01`)).getUTCDay() + 6) % 7;
        return (
          <div key={ym} class="tl-mini">
            <span class="tl-mini-h">
              <button type="button" class="todo-link" onClick={() => ctx.go({ z: '', month: ym, day: '' })}>{monthName(ym, true)}</button>
              {/* The same person on two days counts twice, so people get no month total. */}
              {!ctx.hasMetricPicker && !ctx.focused && (ctx.L || ctx.metric !== 'users') && known.length > 0 && <b>{ctx.vk(known.reduce((a, v) => a + v, 0))}</b>}
            </span>
            <div class="tl-mg">
              {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} class="tl-sq b" />)}
              {ds.map((d) => {
                const ev = ctx.evOn(d);
                const v = ctx.focused ? ctx.focused.byDate.get(d) : ctx.hasMetricPicker ? null : ctx.map.get(d)?.[ctx.L?.of || ctx.metric];
                return <button key={d} type="button" class={`tl-sq${ev.some((e) => e.kind === 'alert') ? ' al' : ev.length ? ' ev' : ''}`} style={ctx.fill(d) || 'background:var(--surface-2)'}
                  title={`${fmtD(d, { weekday: 'short', day: 'numeric', month: 'short' })} · ${ctx.hasMetricPicker ? metricNumber(ctx.focused?.byDate.get(d), ctx.focused?.currency) : ctx.vf(ctx.map.get(d)?.[ctx.metric])}${ev.length ? ` · ${ev.map((e) => e.label).join(', ')}` : ''}`}
                  aria-label={d} onClick={() => ctx.go({ z: '', month: ym, day: d })}>{v != null && <small>{ctx.focused || ctx.L ? kfmt(v) : ctx.vk(v)}</small>}</button>;
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The same window as a line or bars, on one scale: each day has its own column, so the
// point, the bar, the marks under it and what you click all line up. A long window is
// drawn by week as a line and by month as bars. With a breakdown on, a line shows the top
// few items; bars show their total until one is picked.
function GraphView({ days, items, ctx, evList, bars = false }) {
  const [hi, setHi] = useState(-1);
  const all = days.filter((d) => d <= ctx.last);
  const long = all.length > 120;
  const months = long && bars;
  const groups = months ? [...new Set(all.map((d) => d.slice(0, 7)))].map((ym) => all.filter((d) => d.startsWith(ym)))
    : long ? Array.from({ length: Math.floor(all.length / 7) }, (_, i) => all.slice(all.length - 7 * (i + 1), all.length - 7 * i)).reverse()
    : all.map((d) => [d]);
  const n = groups.length;
  if (ctx.hasMetricPicker && !ctx.focused) return <p class="nx-empty">{ctx.lens === 'page' ? 'Choose a landing page to plot its visits.' : ctx.lens === 'source' ? 'Choose a source to plot its visits.' : ctx.lens === 'query' ? 'Choose a search to plot its clicks.' : 'Choose a metric to plot its values.'}</p>;
  if (n < 2) return <p class="nx-empty">Not enough days in this window yet.</p>;
  const nameOf = (it) => (ctx.lens === 'page' ? pageName(it.key) : it.label);
  // The same person on two days counts twice, so people get a usual day instead of a sum.
  const perDay = !ctx.L && ctx.metric === 'users' && long;
  const ofGroup = (g, f) => metricAmount(g.map(f), perDay ? 'average' : undefined);
  const itemVals = (it) => groups.map((g) => (ctx.hasMetricPicker ? metricAmount(g.map((d) => it.byDate.get(d)), it.summary) : ofGroup(g, (d) => it.byDate.get(d) || 0)));
  const total = (name, field) => ({ label: name, color: 'var(--accent)', vals: groups.map((g) => ofGroup(g, (d) => ctx.map.get(d)?.[field])), area: true });
  const top = ctx.L && !ctx.focused ? items.slice(0, 5) : [];
  const series = !ctx.L ? [total(`${METRICS.find(([k]) => k === ctx.metric)[1]}${perDay ? ' on a usual day' : ''}`, ctx.metric)]
    : ctx.focused ? [{ label: nameOf(ctx.focused), color: ctx.focused.color, vals: itemVals(ctx.focused), area: true }]
    : bars ? [total(ctx.L.of === 'clicks' ? 'All clicks' : 'All visits', ctx.L.of)]
    : top.map((it) => ({ label: nameOf(it), color: it.color, vals: itemVals(it) }));
  if (!series.some((s) => s.vals.some(Number.isFinite))) {
    return <p class="nx-empty">{ctx.focused?.key === 'ai' ? 'No AI answer checks recorded in this period.' : 'Nothing recorded in this period.'}</p>;
  }
  const money = !ctx.L && MONEY.has(ctx.metric);
  const steps = scaleOf(Math.max(0, ...series.flatMap((s) => s.vals.filter(Number.isFinite))), { money });
  const mx = steps.at(-1);
  const X = (i) => ((i + 0.5) / n) * 100;
  const Y = (v) => 100 - (v / mx) * 100;
  const say = (v) => (ctx.L ? metricNumber(v, ctx.focused?.currency) : ctx.vf(v));
  const short = (v) => (ctx.L ? kfmt(v) : ctx.vk(v)).replace('.0k', 'k');
  // Months are often close together, so their bars keep a decimal: 13.9k, not 14k.
  const onBar = (v) => (!money && !ctx.phone && v >= 10_000 && v < 100_000 ? `${(v / 1000).toFixed(1)}k` : short(v));
  // Days without a number break the line instead of being drawn over.
  const runs = (vals) => vals.reduce((out, v, i) => {
    if (!Number.isFinite(v)) return out;
    if (i && Number.isFinite(vals[i - 1])) out.at(-1).push([X(i) * 6, Y(v) * 2]);
    else out.push([[X(i) * 6, Y(v) * 2]]);
    return out;
  }, []);
  const gi = (d) => groups.findIndex((g) => g.includes(d));
  const marks = evList.map((e) => ({ ...e, i: gi(e.date) })).filter((e) => e.i >= 0);
  // Icons closer than this would pile up, so near ones share one; hovering names them all.
  const spots = [];
  for (const e of [...marks].sort((a, b) => a.i - b.i)) {
    if (spots.length && X(e.i) - X(spots.at(-1).i) < (ctx.phone ? 7 : 3.4)) spots.at(-1).all.push(e);
    else spots.push({ i: e.i, all: [e] });
  }
  const most = months ? n : Math.min(ctx.phone ? 4 : 7, n);
  // Dates the same number of days apart, from the first one.
  const gap = Math.max(1, Math.ceil(n / most));
  const ticks = Array.from({ length: Math.ceil(n / gap) }, (_, i) => i * gap);
  const one = series.length === 1 ? series[0] : null;
  const topAt = one ? one.vals.reduce((a, v, i) => (Number.isFinite(v) && (a < 0 || v > one.vals[a]) ? i : a), -1) : -1;
  const at = ctx.picked && !long ? gi(ctx.picked) : -1;
  // Every bar says its number where there's room; otherwise the highest and the picked one do.
  const roomy = bars && !money && n <= (ctx.phone ? 12 : 31);
  const named = !one || roomy ? [] : [...new Set([at, topAt])].filter((i) => i >= 0 && one.vals[i] > 0 && (i === at || at < 0 || Math.abs(X(i) - X(at)) > (ctx.phone ? 16 : 8)));
  const spanName = (g) => (months ? monthName(g[0].slice(0, 7)) : long ? `Week of ${fmtD(g[0], { day: 'numeric', month: 'short' })}` : fmtD(g[0], { weekday: 'short', day: 'numeric', month: 'short' }));
  const open = (g) => (months ? { z: '', month: g[0].slice(0, 7), day: '' } : long ? { z: '', month: g[0].slice(0, 7), day: g[0] } : { day: g[0] });
  const soFar = (g) => months && g.at(-1) === ctx.last && addD(ctx.last, 1).startsWith(g[0].slice(0, 7));
  const inTip = one && bars && top.length ? [...top].map((it) => ({ label: nameOf(it), v: itemVals(it)[hi] })) : [];
  const near = (i) => (X(i) < 8 ? ' l' : X(i) > 92 ? ' r' : '');
  return (
    <div class={`tl-line${bars ? ' k-bars' : ''}`}>
      <div class="tl-plot" onMouseLeave={() => setHi(-1)}>
        {steps.map((v) => <span key={v} class="tl-ylab" style={`top:${Y(v)}%`}>{short(v)}</span>)}
        {steps.map((v) => <i key={v} class={`tl-rule${v ? '' : ' zero'}`} style={`top:${Y(v)}%`} />)}
        {bars ? (
          <div class={`tl-bars${n > 14 ? ' many' : ''}`} aria-hidden="true">
            {one.vals.map((v, i) => (
              <span key={groups[i][0]} class={`${hi === i || at === i ? 'on' : at >= 0 ? 'off' : ''}${i === topAt ? ' top' : ''}${soFar(groups[i]) ? ' live' : ''}`} style={`--c:${one.color}`}>
                {v > 0 && <i style={`height:${100 - Y(v)}%`}>{roomy && <b>{onBar(v)}</b>}</i>}
              </span>
            ))}
          </div>
        ) : (
          <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
            {one && <defs><linearGradient id="tl-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style={`stop-color:${one.color};stop-opacity:.2`} /><stop offset="1" style={`stop-color:${one.color};stop-opacity:.02`} /></linearGradient></defs>}
            {series.map((s) => runs(s.vals).map((run) => (
              <g key={`${s.label}${run[0][0]}`}>
                {one && run.length > 1 && <path d={`${curve(run)}L${run.at(-1)[0]} 200L${run[0][0]} 200Z`} fill="url(#tl-fade)" />}
                <path d={curve(run)} fill="none" stroke={s.color} stroke-width={one ? 2.5 : 2} stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" />
              </g>
            )))}
          </svg>
        )}
        {/* What happened sits on the line, right above its icon. */}
        {!bars && !long && one && spots.map((x) => Number.isFinite(one.vals[x.i]) && x.i !== hi && x.i !== at && <i key={x.i} class="tl-evdot" style={`left:${X(x.i)}%;top:${Y(one.vals[x.i])}%;--c:${one.color}`} />)}
        {hi < 0 && named.map((i) => <span key={i} class={`tl-peak${near(i)}`} style={`left:${X(i)}%;top:${Y(one.vals[i])}%`}>{say(one.vals[i])}</span>)}
        {!bars && at >= 0 && hi < 0 && series.filter((s) => Number.isFinite(s.vals[at])).map((s) => <i key={s.label} class="tl-sdot" style={`left:${X(at)}%;top:${Y(s.vals[at])}%;background:${s.color}`} />)}
        {hi >= 0 && !bars && <i class="tl-hair" style={`left:${X(hi)}%`} />}
        {hi >= 0 && !bars && series.filter((s) => Number.isFinite(s.vals[hi])).map((s) => <i key={s.label} class="tl-sdot" style={`left:${X(hi)}%;top:${Y(s.vals[hi])}%;background:${s.color}`} />)}
        {hi >= 0 && (
          <div class={`tl-ltip${X(hi) > 60 ? ' r' : ''}`} style={`left:${X(hi)}%`}>
            <b>{spanName(groups[hi])}{soFar(groups[hi]) ? ', so far' : ''}</b>
            {[...series].sort((a, b) => (b.vals[hi] ?? -1) - (a.vals[hi] ?? -1)).map((s) => <span key={s.label}><i style={`background:${s.color}`} /><em>{s.label}</em><b>{say(s.vals[hi])}</b></span>)}
            {inTip.filter((x) => x.v > 0).sort((a, b) => b.v - a.v).map((x) => <span key={x.label}><em>{x.label}</em><b>{say(x.v)}</b></span>)}
            {marks.filter((e) => e.i === hi).slice(0, 4).map((e, k) => <span key={`e${k}`} class="tl-ltip-ev"><Icon name={KINDS[e.kind][0]} size={11} /><em>{e.label}</em></span>)}
          </div>
        )}
        <div class="tl-cols">
          {groups.map((g, i) => (
            <button key={g[0]} type="button" class={at === i ? 'on' : ''} onMouseEnter={() => setHi(i)} onFocus={() => setHi(i)} onBlur={() => setHi(-1)}
              aria-label={`${spanName(g)}${one ? `, ${say(one.vals[i])}` : ''}`} onClick={() => ctx.go(open(g))} />
          ))}
        </div>
      </div>
      <div class="tl-marks">
        {spots.map((x) => <span key={x.i} class={`${x.all.some((e) => e.kind === 'alert') ? 'bad' : ''}${hi === x.i || at === x.i ? ' on' : ''}`} style={`left:${X(x.i)}%`} title={x.all.map((e) => `${fmtD(e.date, { day: 'numeric', month: 'short' })}: ${e.label}`).join('\n')}><Icon name={KINDS[x.all[0].kind][0]} size={13} /></span>)}
      </div>
      <div class="tl-xl">{ticks.map((i) => <span key={i} class={months ? '' : near(i)} style={`left:${X(i)}%`}>{months ? monthName(groups[i][0].slice(0, 7), true).slice(0, ctx.phone ? 1 : 3) : fmtD(groups[i][0], { day: 'numeric', month: 'short' })}</span>)}</div>
      {ctx.L && (
        <div class="tl-legend">
          {items.slice(0, 5).map((it) => (
            <button key={it.key} type="button" class={`tl-lg${ctx.focused?.key === it.key ? ' on' : ctx.focused ? ' off' : ''}`} onClick={() => ctx.go({ f: ctx.focused?.key === it.key ? '' : it.key })}>
              {(!bars || ctx.focused) && <i style={`background:${it.color}`} />}{nameOf(it)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ScaleKey({ ctx, asLine, asBars, zoom }) {
  if ((asLine || asBars) && ctx.hasMetricPicker && !ctx.focused) return null;
  if (zoom === '7d' && !asLine && (!ctx.hasMetricPicker || ctx.focused)) return <p class="tl-scale">{ctx.phone ? 'Tap' : 'Click'} a day to open it.</p>;
  if (asLine || asBars) return <p class="tl-scale">{ctx.phone ? 'Tap' : 'Click'} {zoom === 'year' ? (asBars ? 'a month to open it' : 'a week to open it') : 'a day to open it'}.{asBars && ctx.L && !ctx.focused && ` These are all ${ctx.L.of === 'clicks' ? 'clicks' : 'visits'}; pick a ${ctx.L.one} for its own.`}</p>;
  if (ctx.hasMetricPicker) return <p class="tl-scale">{ctx.focused ? <><b>{ctx.focused.label}</b> per day. Darker days have higher values.</> : ctx.lens === 'page' ? 'Choose a landing page to see its daily visits.' : ctx.lens === 'source' ? 'Choose a source to see its daily visits.' : ctx.lens === 'query' ? 'Choose a search to see its daily clicks.' : 'Choose a goal or metric to see its daily values.'}</p>;
  if (ctx.focused) return <p class="tl-scale"><b>{ctx.focused.key}</b>: its {ctx.L.unit || (ctx.L.of === 'clicks' ? 'clicks' : 'visits')} each day; darker is a bigger share. <button type="button" class="todo-link" onClick={() => ctx.go({ f: '' })}>Stop</button></p>;
  if (ctx.L) return <p class="tl-scale">{ctx.L.of ? `Darker days had more ${ctx.L.of === 'clicks' ? 'clicks' : 'visits'}, from every ${ctx.L.one}. ` : ''}A day is named when something starts: a new {ctx.L.one}, or one rising to 2× its usual share.</p>;
  return <p class="tl-scale">{MONEY.has(ctx.metric) ? 'Less' : 'Fewer'} {amountLegendStops().map((p) => <i key={p} style={mix(HEAT.AMOUNT_COLOR, p)} />)} More</p>;
}

// The whole period: what's moving (with a lens), else the best and worst days; then what happened.
// Visits in the 3 days after a date against the 3 before: null while they aren't in yet,
// undefined when they can't be compared (a day that hasn't loaded is unknown, not zero).
function effectOn(ctx, date) {
  if (addD(date, 3) > ctx.last) return null;
  const s = (sign) => [1, 2, 3].reduce((a, i) => a + (ctx.map.get(addD(date, sign * i))?.sessions ?? NaN), 0);
  const [before, then] = [s(-1), s(1)];
  return before && Number.isFinite(then / before) ? then / before - 1 : undefined;
}

// No day picked: the period in one read. What it came to, the days that stood out and
// why, then what you did in it and what followed.
function WindowPanel({ days, zoom, label, items, ctx, evList }) {
  // With a breakdown on, the total is what that breakdown adds up to.
  const all = Boolean(ctx.L?.of) && !ctx.hasMetricPicker && !ctx.focused;
  const key = all ? ctx.L.of : ctx.metric;
  const ds = days.filter((d) => d <= ctx.last && ctx.map.get(d)?.[key] != null);
  const ml = METRICS.find(([k]) => k === key)[1].toLowerCase();
  const valueOf = (d) => ctx.map.get(d)?.[key];
  const own = !ctx.L && !ctx.hasMetricPicker;
  const total = ds.reduce((a, d) => a + valueOf(d), 0);
  const before = ds.map((d) => valueOf(addD(d, -ds.length)));
  const was = before.reduce((a, v) => a + (v ?? NaN), 0);
  const change = zoom !== 'year' && was > 0 ? total / was - 1 : null;
  const perDay = ds.length ? total / ds.length : 0;
  // The same person on two days counts twice, so people are said per day, not added up.
  const people = key === 'users';

  const latest = [...evList].sort((a, b) => b.date.localeCompare(a.date));
  const alertDays = new Set(evList.filter((e) => e.kind === 'alert').map((e) => e.date));
  const odd = own ? ds.map((d) => {
    const v = valueOf(d);
    const u = ctx.usual(d);
    return { d, v, u, c: u ? v / u - 1 : null };
  }).filter((x) => alertDays.has(x.d) || (x.c !== null && Math.abs(x.c) >= 0.25 && (MONEY.has(ctx.metric) || Math.max(x.v, x.u) >= 10)))
    .sort((a, b) => Number(alertDays.has(b.d)) - Number(alertDays.has(a.d)) || Math.abs(b.c || 0) - Math.abs(a.c || 0)).slice(0, 5)
    .sort((a, b) => b.d.localeCompare(a.d)) : [];
  const told = new Set(odd.map((x) => x.d));
  const alerts = own ? [] : latest.filter((e) => e.kind === 'alert').slice(0, 5);
  const did = latest.filter((e) => e.kind !== 'alert' && !told.has(e.date)).slice(0, 6);
  const short = (d) => fmtD(d, { day: 'numeric', month: 'short' });
  return (
    <div class="tl-in tl-over">
      <div class="tl-in-h"><b>{zoom === 'month' && label === monthName(ctx.last.slice(0, 7)) ? `${label}, up to ${short(ctx.last)}` : label}</b></div>
      {(own || all) && ds.length > 0 && (
        <div class="tl-over-big">
          <p class="m-0"><b>{people ? `~${fmt(perDay)}` : ctx.vf(total, key)}</b> {people ? 'people a day' : ml}</p>
          <p class="m-0">
            {change !== null && <><b class={toneClass(changeTone(change))}>{pct(change)}</b> vs the {ds.length} days before{!people && ' · '}</>}
            {!people && `about ${ctx.vf(MONEY.has(key) ? perDay : Math.round(perDay), key)} a day`}
          </p>
        </div>
      )}
      {ctx.focused && ctx.focused.total != null && (
        <div class="tl-over-big">
          <p class="m-0"><b>{metricNumber(ctx.focused.total, ctx.focused.currency)}</b> {ctx.focused.label}</p>
          <p class="m-0">
            {ctx.focused.summary === 'latest' ? 'the latest value' : ctx.focused.summary === 'average' ? 'on an average day' : ctx.L.of && ctx.focused.unit ? `${ctx.focused.unit} in this period` : 'in this period'}
          </p>
        </div>
      )}
      {own && (
        <div class="tl-sec">
          <h3 class="nx-label-sm">Days that stood out{odd.some((x) => x.c !== null) && <span class="tl-over-key">against a usual day</span>}</h3>
          {odd.length ? odd.map((x) => {
            const why = latest.filter((e) => e.date === x.d);
            return (
              <button key={x.d} type="button" class="tl-odd" onClick={() => ctx.go({ day: x.d })}>
                <span class="tl-odd-d">{fmtD(x.d, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                <b>{ctx.vf(x.v)}</b>
                <span class={x.c === null ? 'muted' : toneClass(changeTone(x.c))}>{x.c === null ? '' : pct(x.c)}</span>
                <span class="tl-odd-why">{why.length ? why.slice(0, 2).map((e, i) => <span key={i}><Icon name={KINDS[e.kind][0]} size={13} /><span>{e.label}</span></span>) : <span class="muted">Nothing marked. Open it to add why.</span>}</span>
              </button>
            );
          }) : <p class="muted small m-0">None: every day was close to a usual one.</p>}
        </div>
      )}
      {alerts.length > 0 && (
        <div class="tl-sec">
          <h3 class="nx-label-sm">Key changes</h3>
          {alerts.map((event, i) => (
            <button key={i} type="button" class="tl-erow tl-change-row" onClick={() => ctx.go({ day: event.date })}>
              <span class="muted">{short(event.date)}</span>
              <Icon name="bell" size={13} />
              <span><b>{event.label}</b>{event.detail && <small class="muted">{event.detail}</small>}</span>
            </button>
          ))}
        </div>
      )}
      {ctx.hasMetricPicker ? null : ctx.L ? (
        <div class="tl-sec">
          <h3 class="nx-label-sm">What’s moving · {ctx.L.name.toLowerCase()}</h3>
          {items.length ? [...items].sort((a, b) => (b.prev ? b.total / b.prev : 99) - (a.prev ? a.total / a.prev : 99)).slice(0, 8).map((it) => {
            const c = it.prev ? it.total / it.prev - 1 : null;
            const t = changeTone(c);
            const tag = it.fresh ? `New ${fmtD(it.fresh, { day: 'numeric', month: 'short' })}` : c === null ? '' : (t === 'up' || t === 'up2') ? 'Rising' : (t === 'down' || t === 'down2') ? 'Falling' : 'Steady';
            const tone = it.fresh || t === 'up' || t === 'up2' ? 'good' : (t === 'down' || t === 'down2') ? 'bad' : 'muted';
            return (
              <button key={it.key} type="button" class={`tl-mrow${ctx.focused?.key === it.key ? ' on' : ''}`} title={ctx.focused?.key === it.key ? 'Showing on the calendar; click again to stop' : 'Show it on the calendar'}
                onClick={() => ctx.go({ f: ctx.focused?.key === it.key ? '' : it.key })}>
                <span class="tl-mn"><i style={`background:${it.color}`} /><span>{it.label}</span></span>
                <Spark vals={it.series} dates={days.filter((d) => d <= ctx.last)} color={it.color} cls="sm" />
                <b>{kfmt(it.total)}</b><span class={tone}>{tag || pct(c)}</span>
              </button>
            );
          }) : <p class="muted small m-0">Nothing recorded for this window.</p>}
          <p class="muted small m-0">Click one to see it on every day.</p>
        </div>
      ) : null}
      {(did.length > 0 || !latest.length) && (
        <div class="tl-sec">
          <h3 class="nx-label-sm">{odd.length ? 'Also happened' : 'What happened'}{did.some((e) => Number.isFinite(e.kind === 'mention' ? NaN : effectOn(ctx, e.date))) && <span class="tl-over-key">visits, 3 days after vs before</span>}</h3>
          {did.length ? did.map((e, i) => {
            const c = e.kind === 'mention' ? undefined : effectOn(ctx, e.date);
            return (
              <button key={i} type="button" class="tl-erow" onClick={() => ctx.go({ day: e.date })}>
                <span class="muted">{short(e.date)}</span>
                <span><Icon name={KINDS[e.kind][0]} size={13} /></span>
                <span class="tl-et">{e.label}</span>
                <span>{c === undefined ? '' : c === null ? <span class="muted" title="The 3 days after it aren’t in yet">too early</span> : <span class={toneClass(changeTone(c))} title="Visits, the 3 days after against the 3 before">{pct(c)}</span>}</span>
              </button>
            );
          }) : <p class="muted small m-0">Nothing marked yet. Add a post, release or note with +.</p>}
        </div>
      )}
      <p class="muted small m-0">{ctx.phone ? 'Tap' : 'Pick'} a day to see it hour by hour.</p>
    </div>
  );
}

// The day's verdict, from the server's tone (the same words as its headline).
const VERDICT = { up2: 'Big day', up: 'Busier than usual', down2: 'Quiet day', down: 'Slower than usual' };
function dayVerdict(data) {
  if (!data || data.sessions == null) return null;
  if (data.partial) return { text: 'So far today', tone: 'is-muted' };
  if (data.tone === 'flat') return { text: `A typical ${data.weekday}`, tone: 'is-muted' };
  const text = VERDICT[data.tone];
  return text ? { text, tone: data.tone.startsWith('up') ? 'is-good' : 'is-bad' } : null;
}
function Verdict({ v }) {
  return v ? <span class={`tl-dc-verdict ${v.tone}`}><i aria-hidden="true" />{v.text}</span> : null;
}
// "31×" for a big jump, else a signed percent, as the headline says it. r: the exact
// ratio when known (the server sends its baseline rounded, which would skew small days).
function changeWord(v, b, r = v / b) {
  if (v == null || b == null || b <= 0 || !Number.isFinite(r)) return null;
  if (r >= 1.95) return `${r >= 10 ? Math.round(r) : Math.round(r * 10) / 10}×`;
  const p = Math.round(Math.abs(r - 1) * 100);
  return p ? `${r > 1 ? '+' : '−'}${p}%` : 'Same';
}
const changeClass = (v, b) => (v == null || !b ? 'muted' : toneClass(changeTone(v / b - 1, { volume: Math.max(v, b) })));
const LENS_TITLE = { page: 'Landing page visits', source: 'Visits from this source', query: 'Search' };

// The day's headline while Search is picked: its clicks, not its visits.
function SearchCard({ clicks, visits, partial, phone }) {
  return (
    <section class={`tl-dc${phone ? ' phone' : ''}`} aria-label="Search that day">
      <div class="tl-dc-tiles" style="--cols:2">
        <div class="tl-dc-tile main"><span>Search clicks</span><span class="tl-dc-val"><b>{clicks == null ? '—' : fmt(clicks)}</b></span></div>
        {visits != null && <div class="tl-dc-tile"><span>All visits{partial ? ' so far' : ''}</span><span class="tl-dc-val"><b>{fmt(visits)}</b></span></div>}
      </div>
      {clicks == null && <p class="muted small m-0">Google hasn’t reported this day yet; it runs 2–3 days late.</p>}
    </section>
  );
}

// The picked day at a glance, as one card: its verdict, visits against a usual (or last)
// same weekday with that weekday's last five weeks drawn small (the usual is their
// median), the other numbers, what moved and the alerts. Desktop: a framed card with the
// verdict and the comparison switch on top. Phone: the sheet is the card, so no frame;
// the verdict rides in the sheet's header beside the date (the peek shows it with the
// visits), the numbers sit in tiles and the switch spans the width under them.
function DayCard({ data, date, ctx }) {
  const [cmp, setCmp] = usePersistent('tl-cmp', 'usual');
  const phone = ctx.phone;
  const week = cmp === 'week' && !data.partial;
  const wd = data.weekday || fmtD(date, { weekday: 'long' });
  const weekAgo = addD(date, -7);
  const row = ctx.map.get(date);
  const vf = ctx.vf || ((x, key) => (MONEY.has(key) && x != null ? x.toLocaleString('en-US', { maximumFractionDigits: 2 }) : fmt(x)));
  const baseOf = (k) => (week ? ctx.map.get(weekAgo)?.[k] ?? null : ctx.usual(date, k));

  const visits = data.sessions;
  const vBase = week ? ctx.map.get(weekAgo)?.sessions ?? null : data.baseline;
  // The day itself is about its visits. The other numbers are there unless you turned them off.
  const tiles = METRICS.filter(([k]) => k !== 'sessions' && (['users', 'views'].includes(k) || !ctx.shows || ctx.shows.metric(k))).map(([k, label]) => {
    const v = row?.[k] ?? null;
    if (v === null) return null;
    const b = data.partial ? ctx.usual(date, k) : baseOf(k);
    if (MONEY.has(k) && !v && !b) return null; // no ad spend that day or usually: nothing to say
    const diff = b == null || data.partial ? null : MONEY.has(k) ? v - b : Math.round(v) - Math.round(b);
    const mag = diff == null ? 0 : MONEY.has(k) ? Math.round(Math.abs(diff) * 100) / 100 : Math.abs(diff);
    if (!v && !b) return { k, label, value: vf(v, k), base: null, change: '', tone: 'muted' }; // none, as usual
    return {
      k, label, value: vf(v, k), base: b == null ? null : vf(b, k),
      change: diff == null ? '' : mag === 0 ? 'Same' : `${diff > 0 ? '+' : '−'}${vf(mag, k)}`,
      tone: diff == null || mag === 0 ? 'muted' : diff > 0 ? 'good' : 'bad',
    };
  }).filter(Boolean);
  const lensItems = ctx.hasMetricPicker && ctx.items?.length > 0 && (!['page', 'source', 'query'].includes(ctx.lens) || ctx.focused)
    ? (ctx.focused ? [ctx.focused] : ctx.items) : [];

  const lines = data.lines || [];
  const pending = lines.filter((l) => l.pending);
  // All sites: one row a site instead of a sentence each.
  const siteRows = lines.some((l) => l.kind === 'site') ? (data.sites || []).filter((s) => s.sessions != null) : [];
  const lag = pending.length === 1 ? pending[0].text : pending.length ? `Search Console hasn’t reported this day yet for ${pending.length} sites; it lags 2–3 days.` : '';
  // The comparison switch: in the card's top row on desktop; a narrow card (CSS) and the
  // phone put it in a row of its own under the numbers instead.
  const seg = !data.partial && visits != null && (
    <span class="tl-seg small tl-dc-seg" role="group" aria-label="Compare with">
      <button type="button" class={!week ? 'on' : ''} aria-pressed={!week} onClick={() => setCmp('usual')}>Usual {phone ? wd : ''}</button>
      <button type="button" class={week ? 'on' : ''} aria-pressed={week} onClick={() => setCmp('week')}>{phone ? `Last ${wd}` : 'Last week'}</button>
    </span>
  );
  const verdict = dayVerdict(data);
  return (
    <section class={`tl-dc${phone ? ' phone' : ''}`} aria-label={`${fmtD(date, { weekday: 'long', day: 'numeric', month: 'long' })} at a glance`}>
      {!phone && (verdict || seg) && <div class="tl-dc-head"><Verdict v={verdict} />{seg}</div>}
      <div class="tl-dc-top">
        {visits == null && <p class="tl-dc-none">{data.headline}</p>}
        {(visits != null || tiles.length > 0) && (
          <div class="tl-dc-tiles" style={`--cols:${Math.min(4, tiles.length + (visits == null ? 0 : 1))}`}>
            {visits != null && <div class="tl-dc-tile main"><span>Visits</span><span class="tl-dc-val"><b>{fmt(visits)}</b></span></div>}
            {tiles.map((t) => (
              <div key={t.k} class="tl-dc-tile">
                <span>{t.label}</span>
                <span class="tl-dc-val"><b>{t.value}</b>{t.change && <span class={t.tone}>{t.change}</span>}</span>
                {t.base != null && <small>{data.partial ? 'full day ~' : week ? `last ${fmtD(weekAgo, { weekday: 'short' })} ` : 'usually '}{t.base}</small>}
              </div>
            ))}
          </div>
        )}
      </div>
      {seg && <div class={`tl-dc-segrow${phone ? '' : ' narrow'}`}>{seg}</div>}
      {lensItems.length > 0 && (
        <div class="tl-dc-zone">
          <h3 class="nx-label-sm">{LENS_TITLE[ctx.lens] || 'Goals and product metrics'}</h3>
          <div class="tl-dc-lens">
            {lensItems.map((item) => (
              <div key={item.key} class="tl-dc-lensrow"><span>{item.label}</span><b>{metricNumber(item.byDate.get(date), item.currency)}{item.unit && <small> {item.unit}</small>}</b></div>
            ))}
          </div>
        </div>
      )}
      {siteRows.length > 0 && (
        <div class="tl-dc-zone">
          <h3 class="nx-label-sm">By site · vs a usual {wd}</h3>
          {siteRows.map((s) => (
            <div key={s.id} class="tl-dc-site"><span>{s.label}</span><b>{fmt(s.sessions)}</b><span class={changeClass(s.sessions, s.baseline)}>{data.partial ? '' : changeWord(s.sessions, s.baseline) || ''}</span></div>
          ))}
        </div>
      )}
      {lag && <p class="tl-dc-foot">{lag}</p>}
    </section>
  );
}

// What happened, as one list: what you did or posted (with its hour), what moved, the
// alerts, then room to add what's missing. No headings inside: each row's mark says its kind.
const LINE_ICON = { source: 'arrows', page: 'pages', search: 'search', github: 'github', extension: 'layers', event: 'calendar', error: 'triangle' };
function WhatHappened({ data, date, scope, ctx, siteLabel, wd, tz, reload, brief = false }) {
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const alerts = data.alerts || [];
  const lines = data.lines || [];
  const siteRows = lines.some((l) => l.kind === 'site') ? (data.sites || []).filter((s) => s.sessions != null) : [];
  // The alert sentence repeats the alerts listed below it.
  // The full day's numbers already show the search clicks, and its Searches tab the top ones.
  const moved = lines.filter((l) => !l.pending && (brief || l.kind !== 'search') && l.kind !== 'site' && l.kind !== 'alert' && !(l.kind === 'event' && l.text.startsWith('That day: ')));
  // Several sites: each line names its site underneath, not in front.
  const owner = (l) => (data.sites || []).find((x) => l.text.startsWith(`${x.label}: `));
  const movedRows = moved.map((l) => {
    const o = siteRows.length ? owner(l) : null;
    const text = o ? l.text.slice(o.label.length + 2) : l.text;
    const note = l.note && text.endsWith(l.note) ? l.note : '';
    return { icon: LINE_ICON[l.kind] || 'arrows', text: note ? text.slice(0, -note.length).trim() : text, note, site: o?.label };
  });
  const ownPrefix = siteLabel ? `${siteLabel}: ` : null;
  const changes = alerts.map((alert) => {
    const c = timelineChange(alert);
    const label = ownPrefix && c.label?.startsWith(ownPrefix) ? c.label.slice(ownPrefix.length).replace(/^./, (x) => x.toUpperCase()) : c.label;
    return { id: alert.id, ...c, label, tone: alert.direction === 'up' ? 'good' : alert.direction === 'down' ? 'bad' : '' };
  });

  const { at, anytime } = timed(data.events || [], date, tz);
  const marks = [...at, ...anytime].map((e) => ({ kind: kindOf(e.kind), hour: e.hour, label: e.label, url: e.url, detail: e.kind === 'custom' ? e.body : '' }));
  const ef = marks.some((m) => m.kind !== 'mention') ? effectOn(ctx, date) : undefined;
  const ch = data.change;
  const odd = !data.partial && ch != null && Math.abs(ch) >= 0.3 && Math.max(data.sessions || 0, data.baseline || 0) >= 10;
  // "Nothing marked" only when the list is empty, or the day was unusual and has no cause yet.
  const asks = !marks.length && (odd || !(movedRows.length || changes.length));
  return (
    <section class="tl-dh" aria-label="What happened">
      {!brief && <h3 class="nx-label-sm">What happened</h3>}
      {marks.map((e, i) => (
        <div key={i} class="tl-dh-mark">
          <span class="tl-dh-ic"><Icon name={KINDS[e.kind][0]} size={14} /></span>
          <span><b>{e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.label}</a> : e.label}</b>{e.detail && <small>{e.detail}</small>}</span>
          <span class="muted">{e.hour == null ? '' : hourText(e.hour)}</span>
        </div>
      ))}
      {ef !== undefined && (
        <p class="tl-effect">{ef === null ? <span class="muted">Too early to judge: the 3 days after aren’t in yet.</span>
          : <>Visits <b class={toneClass(changeTone(ef))}>{pct(ef)}</b> in the 3 days after, against the 3 before.</>}</p>
      )}
      {movedRows.map((l, i) => (
        <div key={`m${i}`} class="tl-dh-mark plain">
          <span class="tl-dh-ic"><Icon name={l.icon} size={14} /></span>
          <span>{l.text}{(l.site || l.note) && <small>{[l.site, l.note].filter(Boolean).join(' · ')}</small>}</span>
        </div>
      ))}
      {changes.map((c) => (
        <div key={c.id} class={`tl-dh-mark plain ${c.tone}`}>
          <span class="tl-dh-ic"><Icon name="bell" size={14} /></span>
          <span>{c.label}{c.detail && <small>{c.detail}</small>}</span>
        </div>
      ))}
      {asks && !adding && (() => {
        // Nothing marked: on an unusual day, ask what caused it; on a quiet one, say what shows here.
        return (
          <div class={`tl-empty${odd ? ' odd' : ''}`}>
            <p class="m-0">
              <b>{odd ? `${ch > 0 ? 'Up' : 'Down'} ${pct(ch).replace(/^[+−]/, '')} on a usual ${wd}, and nothing is marked.` : `Nothing marked ${data.partial ? 'today yet' : 'on this day'}.`}</b>{' '}
              <span class="muted">{odd ? 'If you shipped, posted or changed something, add it: Kauzl then tracks what it did.' : 'Releases, deploys, posts and your notes show here.'}</span>
            </p>
            <span class="tl-chips">
              <button type="button" class={`btn${odd ? ' primary' : ''}`} onClick={() => { setAdding(true); setAsking(false); }}><Icon name="plus" size={12} /> Add what happened</button>
              <button type="button" class={`btn ghost${asking ? ' on' : ''}`} aria-pressed={asking} onClick={() => setAsking(!asking)}><Icon name="sparkles" size={12} /> {odd ? 'Ask Claude why' : 'Ask about this day'}</button>
            </span>
          </div>
        );
      })()}
      <ClaudeComments key={`${scope}:${date}`} siteId={scope} date={date} onChange={reload} bare asking={asking} />
      {adding && <TimelineAdd site={scope} sites={[]} date={date} today={ctx.today} onClose={() => setAdding(false)} onAdded={() => { setAdding(false); reload(); }} />}
      {!adding && !asks && (
        <span class="tl-chips">
          <button type="button" class="nx-chip" onClick={() => { setAdding(true); setAsking(false); }}><Icon name="plus" size={12} /> Add a note</button>
          <button type="button" class={`nx-chip${asking ? ' on' : ''}`} aria-pressed={asking} onClick={() => setAsking(!asking)}><Icon name="sparkles" size={12} /> Ask about this day</button>
        </span>
      )}
    </section>
  );
}

// One day. Everywhere: its numbers, what happened, and the day by the hour. The panel
// beside the calendar then keeps to goals and one list; the full day (`inline`) follows
// the visitors instead: came from → landed on → then did, where they were, who they were.
const DAY_TABS = [['story', 'What happened'], ['source', 'Came from'], ['page', 'Landed on'], ['goals', 'Goals']];
const LENS_TAB = { page: 'page', source: 'source', query: 'source', goal: 'goals' };
let lastTab = 'story';
export function DayPanel({ site, scope, date, ctx, onClose, inline }) {
  const d = useAsync(() => api.get(`/calendar/day${qs({ site: scope, date })}`), [scope, date]);
  const activity = useDayActivity(site, scope, date);
  const [place, setPlace] = useState('');
  // The panel shows one part of the day at a time; the choice stays while stepping through days.
  const [asked, setTab] = useState(LENS_TAB[ctx.lens] || lastTab);
  useEffect(() => { lastTab = asked; }, [asked]);
  // Picking something else in the menu turns the open panel to it too.
  const lensWas = useRef(ctx.lens);
  useEffect(() => {
    if (lensWas.current === ctx.lens) return;
    lensWas.current = ctx.lens;
    setTab(LENS_TAB[ctx.lens] || 'story');
  }, [ctx.lens]);
  const searching = ctx.lens === 'query';
  const tab = asked === 'goals' && scope === 'all' ? 'story' : asked;
  useEffect(() => setPlace(''), [scope, date]);
  const wd = fmtD(date, { weekday: 'long' });
  const prev = addD(date, -1);
  const next = addD(date, 1);
  const loaded = d.data?.date === date ? d.data : null;
  const wide = inline && !ctx.phone;
  const tz = loaded?.sites.find((s) => s.timeZone)?.timeZone || '';
  const hours = loaded && addHours(loaded.sites.map((s) => s.hours));
  const usual = loaded && addHours(loaded.sites.map((s) => s.hoursUsual));
  const clock = whenIn(Date.now(), tz);
  // Where the property's own day has moved on (or not begun), there is no "now" to draw.
  const now = loaded?.partial && clock.date === date ? clock.hour : null;
  const byValue = (list) => [...list].sort((a, b) => b.value - a.value);
  // A day still running can't be held against whole ones.
  const plain = (list) => (loaded.partial ? list.map(({ expected, ...x }) => x) : list);
  const lists = loaded ? {
    page: plain(byValue(merge(loaded.sites, 'pages'))), source: plain(byValue(merge(loaded.sites, 'sources'))), country: plain(byValue(merge(loaded.sites, 'countries'))),
    query: loaded.sites.flatMap((s) => s.search?.queries || []).map((q) => ({ label: q.query, value: q.clicks })),
  } : null;
  const step = (to) => ctx.go(inline && !onClose ? { end: to, day: '' } : { day: to });
  const openFull = () => { ctx.go({ z: 'day', end: date, day: '', by: '', f: '', m: '', v: '' }); scrollTo(0, 0); };
  const card = loaded && (searching && !inline
    ? <SearchCard clicks={ctx.map.get(date)?.clicks ?? null} visits={loaded.sessions} partial={loaded.partial} phone={ctx.phone} />
    : <DayCard data={loaded} date={date} ctx={ctx} />);
  const sources = lists && <Traffic title="Sources" tabs={['source']} lists={lists} scope={scope} date={date} wd={wd} />;
  const searches = lists && <Traffic title="Google searches" tabs={['query']} lists={lists} scope={scope} date={date} wd={wd} />;
  const happened = loaded && <WhatHappened data={loaded} date={date} scope={scope} ctx={ctx} siteLabel={site?.label} wd={wd} tz={tz} reload={d.reload} brief={!inline} />;
  const line = hours && (
    <DayLine hours={hours} usual={usual} goals={goalHours(activity.people, date, tz)} now={now} wd={wd} narrow={!wide}
      marks={timed(loaded.events || [], date, tz).at.map((e) => ({ hour: e.hour, label: e.label, icon: KINDS[kindOf(e.kind)][0] }))} />
  );
  // Needs the same export as the goals, so it waits for them.
  const funnel = inline && activity.summary?.sessions > 0 && <DayFunnel scope={scope} date={date} funnels={activity.funnels} goals={activity.goals} />;
  const people = activity.people;
  const places = lists ? dayPlaces(people, lists.country) : [];
  const byUsers = [...places].sort((a, b) => b.users - a.users);
  const pickedName = place && places.find((p) => (p.code || p.country) === place)?.country;
  const shownPeople = people && place ? people.filter((p) => (REGION_OF(p) || p.country) === place) : people;
  return (
    <div class={`tl-in${wide ? ' tl-full' : ''}`}>
      <div class="tl-in-h">
        {/* The full day's date and arrows are the page's heading already. */}
        {!(inline && !onClose) && <span class="tl-dnav">
          <button type="button" class="nx-icon-btn" aria-label="Day before" onClick={() => step(prev)}><Icon name="chevron" size={14} class="flip" /></button>
          <b>{fmtD(date, inline ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' })}</b>
          <button type="button" class="nx-icon-btn" aria-label="Day after" disabled={next > ctx.today} onClick={() => step(next)}><Icon name="chevron" size={14} /></button>
        </span>}
        {ctx.phone && <Verdict v={dayVerdict(loaded)} />}
        {onClose && <button type="button" class="nx-chip tl-openfull" onClick={openFull}>Full day</button>}
        {onClose && <button type="button" class="nx-icon-btn" aria-label="Back to the whole period" title="Back to the whole period" onClick={onClose}><Icon name="x" size={14} /></button>}
      </div>
      {d.error ? <ErrorState error={d.error} onRetry={d.reload} /> : !loaded ? <Loading height={200} /> : (
        <>
          {inline ? (
            <>
              <div class="tl-full-top">
                {card}
                {happened}
              </div>
              {line}
              <div class="tl-flow">
                <Traffic title="Came from" tabs={['source', 'query', 'trend']} lists={lists} scope={scope} date={date} wd={wd} />
                <Traffic title="Landed on" tabs={['page']} lists={lists} scope={scope} date={date} wd={wd} />
                <DayGoals title="Then did" scope={scope} activity={activity} link={!activity.funnels?.length} />
              </div>
              {funnel}
              {(places.length > 0 || people || activity.visitsError) && (
                <div class={`tl-where${places.length ? '' : ' solo'}`}>
                  {places.length > 0 && (
                    <div class="lv-night tl-daymap">
                      <div class="tl-daymap-head">
                        <span><b>Where they were</b> · {places.length} {places.length === 1 ? 'country' : 'countries'}</span>
                        {people && <small>Click an owl for its visitors</small>}
                      </div>
                      <DayMap places={places} detailed={Boolean(people)} picked={place} onPick={people ? setPlace : undefined} phone={ctx.phone} />
                      {people && <p class="lv-legend m-0">Colour: where most came from · eyes open: most stayed · green dot: a goal reached</p>}
                    </div>
                  )}
                  <section class="tl-who" aria-label="Countries and visitors">
                    <div class="tl-who-in">
                      <h3 class="nx-label-sm">{people ? `Who came · ${pickedName ? `${fmt(shownPeople.length)} from ${pickedName}` : `${fmt(people.length)}${people.length < activity.summary.sessions ? ` of ${fmt(activity.summary.sessions)}` : ''}`}, newest first` : 'Countries'}</h3>
                      {people ? (
                        <>
                          {places.length > 1 && (
                            <div class="tl-chips">
                              {[...new Set([...byUsers.slice(0, 6), ...byUsers.filter((p) => (p.code || p.country) === place)])].map((p) => {
                                const key = p.code || p.country;
                                return <button key={key} type="button" class={`nx-chip${place === key ? ' on' : ''}`} aria-pressed={place === key} onClick={() => setPlace(place === key ? '' : key)}>{p.country} <b>{fmt(p.users)}</b></button>;
                              })}
                            </div>
                          )}
                          <People key={place} day narrow people={shownPeople} head={<></>} />
                        </>
                      ) : (
                        <>
                          {byUsers.map((p) => <div key={p.code || p.country} class="tl-tfrow"><i style={`width:${(p.users / Math.max(1, byUsers[0].users)) * 100}%`} /><span>{p.country}</span><b>{fmt(p.users)}</b></div>)}
                          {activity.visitsError && <p class="muted small m-0">{activity.visitsError.message}</p>}
                        </>
                      )}
                    </div>
                  </section>
                </div>
              )}
            </>
          ) : (
            <>
              {card}
              <div class="tl-daytabs" role="tablist" aria-label="This day">
                {DAY_TABS.filter(([k]) => k !== 'goals' || scope !== 'all').map(([k, name]) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} class={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{name}</button>
                ))}
              </div>
              <div class="tl-daytab" role="tabpanel">
                {tab === 'story' ? <>{line}{happened}</>
                  : tab === 'goals' ? <DayGoals title="Goals" scope={scope} activity={activity} />
                  : tab === 'page' ? <Traffic title="Landing pages" tabs={['page']} lists={lists} scope={scope} date={date} wd={wd} />
                  : searching ? <>{searches}{sources}</> : <>{sources}{lists.query.length > 0 && searches}</>}
              </div>
              {ctx.phone && <button type="button" class="btn tl-fullday" onClick={openFull}>See the full day</button>}
            </>
          )}
        </>
      )}
    </div>
  );
}

// The day's biggest sources, pages, searches or countries. One kind is a plain list; more are tabs.
const TRAFFIC_TABS = { source: 'Sources', page: 'Pages', query: 'Searches', country: 'Countries', trend: 'Trends' };
function Traffic({ title, tabs, first = tabs[0], lists, scope, date, wd }) {
  const [tab, setTab] = useState(first);
  const shown = tabs.filter((k) => (k === 'trend' ? scope !== 'all' : true) && (k !== 'country' || lists.country.length));
  const kind = shown.includes(tab) ? tab : shown[0];
  const list = lists[kind] || [];
  const total = list.reduce((a, x) => a + x.value, 0);
  const name = (x) => (kind === 'page' ? pageName(x.label) : kind === 'source' ? SOURCE_NAME(x.label) : x.label);
  return (
    <section class="tl-tf" aria-label={title}>
      <h3 class="nx-label-sm">{title}</h3>
      {shown.length > 1 && (
        <div class="tl-dtabs" role="tablist" aria-label={title}>
          {shown.map((k) => <button key={k} type="button" role="tab" aria-selected={kind === k} class={kind === k ? 'on' : ''} onClick={() => setTab(k)}>{TRAFFIC_TABS[k]}</button>)}
        </div>
      )}
      {kind === 'trend' ? <DayTrends scope={scope} date={date} wd={wd} /> : list.length ? list.slice(0, 6).map((x) => {
        const gain = x.expected == null ? null : x.value - x.expected;
        const flat = gain !== null && Math.abs(gain) < Math.max(3, x.expected * 0.15);
        const fresh = gain !== null && !x.expected && x.value > 0;
        return (
          <div key={x.label} class="tl-tfrow" title={x.expected == null ? undefined : `${name(x)}: ${fmt(x.value)}, usually ~${fmt(x.expected)}`}>
            <i style={`width:${total ? Math.max(1, (x.value / total) * 100) : 0}%`} />
            <span>{kind === 'page' && scope !== 'all' && x.label.startsWith('/') ? <a href={pushPanel({ kind: 'page', key: x.label })}>{name(x)}</a> : name(x)}</span>
            <b>{fmt(x.value)}</b>
            {gain !== null && <small class={flat ? 'muted' : fresh || gain > 0 ? 'good' : 'bad'}>{fresh ? 'new' : flat ? 'as usual' : `${gain > 0 ? '+' : '−'}${fmt(Math.abs(gain))}`}</small>}
          </div>
        );
      }) : <p class="muted small m-0">{kind === 'query' ? 'Search Console hasn’t reported this day yet, or nothing came from search.' : 'Nothing recorded.'}</p>}
    </section>
  );
}

const REGION_OF = (p) => REGION[p.country] || '';

// Goals, new-vs-returning visits and each visitor for one day, from the site's BigQuery export.
const WAREHOUSE_LINKS = { 'needs-warehouse': '#/settings?tab=sites', auth: '#/settings?i=google' };

function useDayActivity(site, scope, date) {
  const single = scope !== 'all';
  const config = useAsync(() => (single ? api.get(`/sites/${scope}/config`) : null), [scope]);
  const goals = config.data?.config?.goals || [];
  const tracked = goals.filter((g) => (g.source === 'event' || g.source === 'page') && g.match)
    .map((g) => ({ ...g, key: `${g.source}:${g.match}` }));
  const keys = [...new Set(tracked.map((g) => g.key))].join(',');
  const ready = !config.loading;
  const day = useAsync(
    () => (single && ready ? api.get(`/sites/${scope}/warehouse/day-summary${qs({ date, goals: keys })}`) : null),
    [scope, date, ready, keys],
  );
  const summary = day.data?.summary;
  const visits = useAsync(
    () => (single && summary?.sessions ? api.get(`/sites/${scope}/warehouse/day-sessions${qs({ date })}`) : null),
    [scope, date, Boolean(summary?.sessions)],
  );
  return {
    single, goals, tracked, summary, funnels: config.data?.config?.funnels || [], people: visits.data?.people || null, visitsError: visits.error,
    error: config.error || day.error, loading: single && (!ready || day.loading || !summary),
    reload: () => { config.reload(); day.reload(); },
  };
}

// The site's funnel for one day: how many visits got to each step, and where most stopped.
function DayFunnel({ scope, date, funnels, goals }) {
  const [at, setAt] = useState(0);
  const funnel = funnels[at] || funnels[0];
  const run = useAsync(() => (funnel ? api.post(`/sites/${scope}/warehouse/funnel`, { range: date, steps: funnel.steps }) : null), [scope, date, JSON.stringify(funnel?.steps)]);
  if (!funnel) return <section class="tl-tf" aria-label="Funnel"><h3 class="nx-label-sm">Funnel</h3><p class="muted small m-0">No funnel is set up. <a href={`#/site/${scope}/funnels`}>Set one up →</a></p></section>;
  const steps = run.data?.steps || [];
  const name = (s) => goals.find((g) => g.source === s.kind && g.match === s.value)?.label || (s.kind === 'page' ? pageName(s.value) : s.value.replace(/_/g, ' '));
  const drops = steps.map((s, i) => (i ? steps[i - 1].sessions - s.sessions : 0));
  const worst = drops.indexOf(Math.max(...drops));
  return (
    <section class="tl-tf" aria-label="Funnel">
      <h3 class="nx-label-sm">Funnel{funnels.length > 1 ? '' : ` · ${funnel.name}`}</h3>
      {funnels.length > 1 && (
        <div class="tl-dtabs" role="tablist" aria-label="Funnel">
          {funnels.map((f, i) => <button key={f.name} type="button" role="tab" aria-selected={f === funnel} class={f === funnel ? 'on' : ''} onClick={() => setAt(i)}>{f.name}</button>)}
        </div>
      )}
      {run.error ? <ErrorState error={run.error} onRetry={run.reload} /> : run.loading ? <Loading height={90} />
        : !steps[0]?.sessions ? <p class="muted small m-0">Nobody started this funnel that day.</p>
        : steps.map((s, i) => (
          <div key={i} class="tl-tfrow">
            <i style={`width:${Math.max(1, s.rate * 100)}%`} />
            <span>{name(s)}</span><b>{fmt(s.sessions)}</b>
            <small class={i && i === worst && drops[i] > 0 ? 'bad' : 'muted'}>{i ? `${fmt(drops[i])} left` : 'started'}</small>
          </div>
        ))}
      <p class="muted small m-0"><a href={`#/site/${scope}/journeys`}>See the full journey →</a></p>
    </section>
  );
}

// Goals reached and how many visits were returning ones. Sites without the export (or a
// day it hasn't reached) get one quiet line.
function DayGoals({ title, scope, activity, link = true }) {
  const { single, goals, tracked, summary, error } = activity;
  const box = (children) => <section class="tl-tf" aria-label={title}><h3 class="nx-label-sm">{title}</h3>{children}</section>;
  const quiet = (text, link) => box(<p class="muted small m-0">{text}{link}</p>);
  if (!single) return quiet('Pick one site to see its goals.');
  if (error?.kind === 'needs-warehouse') return quiet('Daily goals and returning visits come from the GA4 BigQuery export. ', <a href={WAREHOUSE_LINKS[error.kind]}>Connect it →</a>);
  if (error?.kind === 'no-data') return quiet(error.message);
  if (error?.kind === 'auth') return quiet(`${error.message} `, <a href={WAREHOUSE_LINKS.auth}>Sign in →</a>);
  if (error) return box(<ErrorState error={error} onRetry={activity.reload} />);
  if (activity.loading) return box(<Loading height={54} />);
  if (!summary.sessions) return quiet('Goals arrive with the BigQuery export, usually a day later.');
  const counts = new Map((summary.goals || []).map((g) => [g.key, g]));
  const back = Math.round((summary.returning / summary.sessions) * 100);
  return box(
    <>
      {!goals.length && <p class="muted small m-0">No goals are set up. <a href={`#/site/${scope}/goals?edit=1`}>Set up goals →</a></p>}
      {tracked.map((goal) => (
        <div key={goal.key} class="tl-tfrow goal">
          <span>{goal.label || goal.match}</span><b>{fmt(counts.get(goal.key)?.completions || 0)}</b><small class="muted">{fmt(counts.get(goal.key)?.people || 0)} people</small>
        </div>
      ))}
      {goals.length > tracked.length && <p class="muted small m-0">Store and GitHub goals aren’t counted per day here. <a href={`#/site/${scope}/timeline?by=goal`}>See them in Trends →</a></p>}
      <div class="tl-tfrow goal">
        <span>Came back</span><b>{fmt(summary.returning)}</b><small class="muted">{back}% of visits</small>
      </div>
      {link && <p class="muted small m-0"><a href={`#/site/${scope}/journeys`}>See the full journey →</a></p>}
    </>,
  );
}

// A day's pages or sources across the sites in scope, biggest first.
function merge(sites, key) {
  const out = new Map();
  for (const s of sites || []) {
    for (const x of s[key] || []) {
      const cur = out.get(x.label) || { label: x.label, value: 0 };
      cur.value += x.value;
      if (x.expected != null) cur.expected = (cur.expected ?? 0) + x.expected;
      out.set(x.label, cur);
    }
  }
  return [...out.values()].sort((a, b) => b.value - a.value);
}

// A day's search trends (server/day-trends.mjs): up or down because people searched more
// or less, you ranked differently, or fewer clicked, each search against the same weekday.
const WHY_LABEL = { demand: ['Searched more', 'Searched less'], rank: ['Ranked higher', 'Ranked lower'], ctr: ['Clicked more', 'Clicked less'], new: ['New search', 'New search'], gone: ['Not searched', 'Not searched'] };
function DayTrends({ scope, date, wd }) {
  const t = useAsync(() => api.get(`/sites/${scope}/day-trends${qs({ date })}`), [scope, date]);
  if (t.error) return <p class="muted small m-0">{t.error.message}</p>;
  if (!t.data) return <Loading height={120} />;
  const x = t.data;
  if (x.pending || !x.queries?.length) return <p class="muted small m-0">{x.verdict}</p>;
  const pctOf = (a, b) => (b ? Math.round((a / b - 1) * 100) : null);
  const ip = pctOf(x.total.impressions, x.total.usualImpressions), cp = pctOf(x.total.clicks, x.total.usualClicks);
  const top = x.queries[0]?.query;
  return (
    <div class="tl-trend">
      <p class="m-0"><b>{x.verdict}</b></p>
      <div class="tl-tcells">
        <div><small>People searching</small><b class={ip == null ? '' : ip >= 10 ? 'good' : ip <= -10 ? 'bad' : ''}>{ip == null ? '—' : `${ip > 0 ? '+' : ip < 0 ? '−' : ''}${Math.abs(ip)}%`}</b><span>{fmt(x.total.impressions)} impressions, usually {fmt(x.total.usualImpressions)}</span></div>
        <div><small>Search clicks</small><b class={cp == null ? '' : cp >= 10 ? 'good' : cp <= -10 ? 'bad' : ''}>{cp == null ? '—' : `${cp > 0 ? '+' : cp < 0 ? '−' : ''}${Math.abs(cp)}%`}</b><span>{fmt(x.total.clicks)}, usually {fmt(x.total.usualClicks)}</span></div>
      </div>
      <ul class="tl-tq">
        {x.queries.map((q) => {
          const up = q.why === 'rank' ? (q.day.position ?? 99) < (q.usual.position ?? 99) : q.why === 'demand' ? q.imprGap > 0 : q.clickGap > 0;
          return (
            <li key={q.query}>
              <span class="tl-tqn">“{q.query}”<small>{fmt(q.day.impressions)} searches, usually {fmt(q.usual.impressions)}{q.day.position != null ? ` · #${q.day.position.toFixed(1)}` : ''}{q.usual.position != null && q.why === 'rank' ? ` (was #${q.usual.position.toFixed(1)})` : ''}</small></span>
              <span class={`nx-pill ${q.why === 'new' || (up && q.why !== 'gone') ? 'up' : q.why === 'gone' || !up ? 'down' : ''}`}>{WHY_LABEL[q.why][up ? 0 : 1]}</span>
            </li>
          );
        })}
      </ul>
      <p class="muted small m-0">Against the same {wd} in the {x.weeks} weeks before, from Search Console.{top ? <> <a href={`https://trends.google.com/trends/explore?date=today%203-m&q=${encodeURIComponent(top)}`} target="_blank" rel="noopener noreferrer">“{top}” on Google Trends ↗</a></> : ''}</p>
    </div>
  );
}
