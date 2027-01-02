import { formatNumber, formatDate } from '@shared/format.js';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { useName } from './trail.js';
import { Card, Empty, Loading, ErrorState } from '../components/ui.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
import { Bento } from '../components/Bento.jsx';
import { ProductPage } from '../components/ProductPage.jsx';

const dayLabel = (iso) => formatDate(iso.replaceAll('-', ''));
const cash = (currency) => (amount) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
const speed = (ms) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
const MB = 1024 * 1024;
const size = (mb) => (mb >= 1024 ? `${Number((mb / 1024).toFixed(1))} GB` : `${Math.round(mb)} MB`);
const FORMAT = { ms: speed, bytes: (v) => size(v / MB) };
const show = (n) => (Number.isFinite(n.value) ? (FORMAT[n.unit] || formatNumber)(n.value) : '—');
const WHEN = { estimate: 'a month, estimated', charged: 'charged this period' };

// Where sites are hosted. Each project has the same page as an app or a repo: what it costs,
// what the host counted, and what went live. From a site, only that site's hosts.
export function Hosting({ range, params }) {
  const site = params.get('site') || '';
  const data = useAsync(() => api.get(`/hosting${site ? `/${site}` : ''}${qs({ range })}`), [site, range]);
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Loading height={360} />;
  const { hosts, errors } = data.data;
  const settings = (id) => `#/account?tab=sites&edit=${encodeURIComponent(id)}&part=hosting`;
  const failed = errors.map((e) => <p key={e.key} class="note text-bad">Couldn’t check {e.name}: {e.message}</p>);

  if (!hosts.length) {
    if (errors.length) return failed;
    return site ? (
      <div class="state">
        <h3>No host linked to this site</h3>
        <p>Link its Vercel, Netlify, Cloudflare Pages, Fly.io or Firebase project to see its deploys and cost here.</p>
        <a class="btn" href={settings(site)}>Link a host</a> <a class="btn ghost" href="#/hosting">All hosting</a>
      </div>
    ) : <Empty title="No hosting yet">Link a site’s Vercel, Netlify, Cloudflare Pages, Fly.io or Firebase project in the site’s settings, and it shows here.</Empty>;
  }

  const item = params.get('item') || '';
  const one = hosts.find((h) => h.item === item) || (site && hosts.length === 1 ? hosts[0] : null);
  if (item && !one) return <Empty title="Not linked any more">No site uses this project now. <a href="#/hosting">All hosting</a></Empty>;
  if (one) {
    return (
      <>
        {failed}
        <HostPage key={one.item} host={one} range={data.data.range} settings={settings(one.site.id)} />
        {!item && <p class="note"><a href="#/hosting">All hosting</a></p>}
      </>
    );
  }
  return <>{failed}<Projects hosts={hosts} range={data.data.range} sites={!site} href={(h) => `#/${site ? `site/${site}/` : ''}hosting?item=${encodeURIComponent(h.item)}`} /></>;
}

// What every host reports, first and in the same order wherever a host is shown, so two of them
// can be compared. What only one kind of host counts comes after.
function common({ cost, deploys }) {
  const money = cash(cost.currency);
  const last = deploys?.latest.find((d) => d.ok);
  const none = { value: '—', meta: 'not shared' };
  return [
    { key: 'cost', label: 'Cost', ...(cost.amount === null ? none : { value: money(cost.amount), meta: WHEN[cost.kind] }), days: cost.days, format: money },
    { key: 'deploys', label: 'Deploys', ...(deploys ? { value: formatNumber(deploys.count), meta: 'this period' } : none), days: deploys?.days },
    { key: 'failed', label: 'Failed deploys', ...(deploys ? { value: formatNumber(deploys.failed), meta: 'this period' } : none), days: deploys?.failedDays },
    { key: 'last', label: 'Last deploy', ...(deploys ? { value: last ? dayLabel(new Date(last.at).toISOString().slice(0, 10)) : '—', meta: last ? '' : 'none this period' } : none) },
  ];
}

// Every project at once: the same numbers and the same graph on each, drawn to one scale.
const NEAR = 0.8; // the share the alerts warn at, unless changed
function Projects({ hosts, range, sites, href }) {
  const top = Math.max(1, ...hosts.flatMap((h) => h.deploys?.days || []).filter(Number.isFinite));
  const tiles = hosts.map((h) => {
    const [cost, ...rest] = common(h);
    const counted = h.traffic?.numbers || [];
    const near = counted.filter((n) => n.of && n.value / n.of >= NEAR).sort((a, b) => b.value / b.of - a.value / a.of)[0];
    return {
      key: h.item, href: href(h), icon: <BrandIcon name={h.key} />, name: h.project, sub: [h.name, h.plan].filter(Boolean).join(' · '),
      status: near ? { text: `${near.label} ${Math.floor((near.value / near.of) * 100)}% used`, full: near.value / near.of >= 0.98 } : h.problems.length ? { text: 'Not all read' } : null,
      main: { value: cost.value, label: h.cost.amount === null ? 'cost not shared' : cost.meta },
      chart: h.deploys && { label: 'Deploys a day', values: h.deploys.days, dates: range.dates.map(dayLabel), format: (v) => `${formatNumber(v)} deploy${v === 1 ? '' : 's'}`, top },
      say: h.problems[0] || '',
      facts: [
        ...rest.map(({ label, value, meta, key }) => ({ label, value, meta, warn: key === 'failed' && h.deploys?.failed > 0 })),
        ...counted.map((n) => ({ label: n.label, value: show(n), meta: [n.of && `of ${size(n.of / MB)}`, n.meta].filter(Boolean).join(' · '), warn: n.of && n.value / n.of >= NEAR })),
      ],
      tags: sites ? [h.site.label] : [],
    };
  });
  return <Bento label={hosts.length === 1 ? 'project' : 'projects'} tiles={tiles} />;
}

function HostPage({ host, range, settings }) {
  useName(host.project);
  const { deploys, traffic, cost } = host;
  const money = cash(cost.currency);
  const numbers = [
    ...common(host).map(({ days, ...n }) => ({ ...n, series: days && [{ label: n.label, values: days }] })),
    ...(traffic?.numbers || []).map((n) => ({
      key: n.key, label: n.label, value: show(n), meta: [n.of && `of ${size(n.of / MB)}`, n.meta].filter(Boolean).join(' · '),
      series: n.days && [{ label: n.label, values: n.unit === 'bytes' ? n.days.map((v) => (v === null ? null : v / MB)) : n.days }],
      ...(n.unit === 'bytes' ? { format: size, caption: n.key === 'memory' ? 'Most memory in use each day' : 'Disk in use', area: false } : {}),
    })),
  ];
  const lists = [
    ...(cost.parts.length ? [{ key: 'cost', label: cost.kind === 'estimate' ? 'Cost a month' : 'Cost by service', rows: cost.parts.map((p) => ({ name: p.name, value: p.amount, note: p.note })), format: money, empty: '' }] : []),
    ...(traffic?.lists || []).filter((l) => l.rows.length).map((l) => ({ ...l, empty: '' })),
  ];
  const notes = [cost.note, traffic?.note].filter(Boolean);
  return (
    <ProductPage icon={<BrandIcon name={host.key} small />} name={host.project} sub={[host.name, host.plan].filter(Boolean).join(' · ')}
      actions={<>{(host.console || cost.url) && <a class="btn ghost" href={host.console || cost.url} target="_blank" rel="noreferrer">Open {host.key === 'firebase' ? 'Firebase' : host.name} ↗</a>}<a class="btn ghost" href={settings}>Change hosts</a></>}
      first="deploys" numbers={numbers} dates={range.dates} labels={range.dates.map(dayLabel)} lists={lists}
      foot={(notes.length > 0 || host.problems.length > 0) && <>{host.problems.map((p) => <p key={p} class="text-bad m-0">{p}</p>)}{notes.map((n) => <p key={n} class="m-0">{n}</p>)}</>}>
      {deploys && (
        <Card title="Latest deploys" flush={deploys.latest.length > 0}>
          {deploys.latest.length ? (
            <div class="table-wrap">
              <table class="data">
                <thead><tr><th>What went live</th><th>Day</th><th>Status</th></tr></thead>
                <tbody>
                  {deploys.latest.map((d) => (
                    <tr key={d.id}>
                      <td class="cell-path"><a href={d.url} target="_blank" rel="noreferrer">{d.label}</a></td>
                      <td class="small">{dayLabel(new Date(d.at).toISOString().slice(0, 10))}</td>
                      <td class={`small${d.ok ? '' : ' text-bad'}`}>{d.ok ? 'Live' : 'Failed'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p class="note m-0">Nothing went live in this period.</p>}
        </Card>
      )}
    </ProductPage>
  );
}
