import { formatNumber, formatDate } from '@shared/format.js';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Card, Empty, Loading, ErrorState } from '../components/ui.jsx';
import { BrandIcon } from '../components/BrandIcon.jsx';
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
        <p>Link its Vercel, Netlify, Fly.io or Firebase project to see its deploys and cost here.</p>
        <a class="btn" href={settings(site)}>Link a host</a> <a class="btn ghost" href="#/hosting">All hosting</a>
      </div>
    ) : <Empty title="No hosting yet">Link a site’s Vercel, Netlify, Fly.io or Firebase project in the site’s settings, and it shows here.</Empty>;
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
  return <>{failed}<Projects hosts={hosts} sites={!site} href={(h) => `#/${site ? `site/${site}/` : ''}hosting?item=${encodeURIComponent(h.item)}`} /></>;
}

// Every project, one line each. Each opens its own page.
function Projects({ hosts, sites, href }) {
  return (
    <Card title="Projects" flush>
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Name</th><th class="num">Deploys</th><th class="num">Cost</th></tr></thead>
          <tbody>
            {hosts.map((h) => (
              <tr key={h.item} class="clickable" onClick={() => { location.hash = href(h).slice(1); }}>
                <td class="cell-path"><span class="pp-name"><BrandIcon name={h.key} small /><span><a href={href(h)}><b>{h.project}</b></a><span class="t">{[h.name, h.plan, sites && h.site.label].filter(Boolean).join(' · ')}</span></span></span></td>
                <td class="num">{h.deploys ? formatNumber(h.deploys.count) : <span class="muted">—</span>}</td>
                <td class="num">{h.cost.amount === null ? <span class="muted">Not shared</span> : <>{cash(h.cost.currency)(h.cost.amount)} <span class="muted small">{WHEN[h.cost.kind]}</span></>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function HostPage({ host, range, settings }) {
  const { deploys, traffic, cost } = host;
  const money = cash(cost.currency);
  const numbers = [
    cost.amount !== null && { key: 'cost', label: 'Cost', value: money(cost.amount), meta: WHEN[cost.kind], series: cost.days && [{ label: 'Cost', values: cost.days }], format: money },
    ...(traffic?.numbers || []).map((n) => ({
      key: n.key, label: n.label, value: show(n), meta: [n.of && `of ${size(n.of / MB)}`, n.meta].filter(Boolean).join(' · '),
      series: n.days && [{ label: n.label, values: n.unit === 'bytes' ? n.days.map((v) => (v === null ? null : v / MB)) : n.days }],
      ...(n.unit === 'bytes' ? { format: size, caption: n.key === 'memory' ? 'Most memory in use each day' : 'Disk in use', area: false } : {}),
    })),
    deploys && { key: 'deploys', label: 'Deploys', value: formatNumber(deploys.count), meta: deploys.failed ? `${formatNumber(deploys.failed)} failed` : 'this period', series: [{ label: 'Deploys', values: deploys.days }] },
  ].filter(Boolean);
  const lists = [
    ...(cost.parts.length ? [{ key: 'cost', label: cost.kind === 'estimate' ? 'Cost a month' : 'Cost by service', rows: cost.parts.map((p) => ({ name: p.name, value: p.amount, note: p.note })), format: money, empty: '' }] : []),
    ...(traffic?.lists || []).filter((l) => l.rows.length).map((l) => ({ ...l, empty: '' })),
  ];
  const notes = [cost.note, traffic?.note].filter(Boolean);
  return (
    <ProductPage icon={<BrandIcon name={host.key} small />} name={host.project} sub={[host.name, host.plan].filter(Boolean).join(' · ')}
      actions={<>{(host.console || cost.url) && <a class="btn ghost" href={host.console || cost.url} target="_blank" rel="noreferrer">Open {host.key === 'firebase' ? 'Firebase' : host.name} ↗</a>}<a class="btn ghost" href={settings}>Change hosts</a></>}
      numbers={numbers} dates={range.dates} labels={range.dates.map(dayLabel)} lists={lists}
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
