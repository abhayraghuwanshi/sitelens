import { formatNumber, formatDate } from '@shared/format.js';
import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Card, KpiStrip, Loading, ErrorState } from '../components/ui.jsx';
import { LineChart } from '../charts/LineChart.jsx';

const dayLabel = (iso) => formatDate(iso.replaceAll('-', ''));
const show = (n) => (n.value === null || n.value === undefined ? '—' : n.unit === 'ms' ? (n.value >= 1000 ? `${(n.value / 1000).toFixed(1)} s` : `${Math.round(n.value)} ms`) : formatNumber(n.value));

// A site's host: what went live, and the traffic the host counted itself.
export function Hosting({ range, params }) {
  const site = params.get('site');
  const data = useAsync(() => api.get(`/hosting/${site}${qs({ range })}`), [site, range]);
  const settings = `#/account?tab=sites&edit=${encodeURIComponent(site)}&part=hosting`;
  if (data.error) return <ErrorState error={data.error} onRetry={data.reload} />;
  if (!data.data) return <><Loading height={92} /><Loading height={300} /></>;
  const { hosts, errors } = data.data;
  return (
    <>
      {errors.map((e) => <p key={e.key} class="note text-bad">Couldn’t check {e.name}: {e.message}</p>)}
      {!hosts.length && !errors.length && (
        <div class="state">
          <h3>No host linked to this site</h3>
          <p>Link its Vercel, Netlify, Fly.io or Firebase project to see its deploys here.</p>
          <a class="btn" href={settings}>Link a host</a>
        </div>
      )}
      {hosts.map((h) => <Host key={h.key} host={h} days={data.data.range.days} />)}
      {hosts.length > 0 && <p class="note"><a href={settings}>Change this site’s host</a></p>}
    </>
  );
}

function Host({ host, days }) {
  const { deploys, traffic } = host;
  const chart = traffic?.chart;
  const items = [
    deploys && { label: 'Deploys', value: formatNumber(deploys.count), meta: deploys.failed ? `${formatNumber(deploys.failed)} failed` : `last ${days} days` },
    ...(traffic?.numbers || []).map((n) => ({ label: n.label, value: show(n), meta: n.meta || '' })),
  ].filter(Boolean);
  return (
    <Card title={host.name} sub={host.project}>
      {items.length > 0 && <KpiStrip items={items} />}
      {host.problems.map((p) => <p key={p} class="note text-bad">{p}</p>)}
      {chart && (
        <>
          <h3 class="host-h">{chart.title}</h3>
          <LineChart labels={chart.dates.map(dayLabel)} series={[{ label: chart.title, values: chart.values }]} format={(v, axis) => formatNumber(v, { compact: axis })} height={200} area dates={chart.dates} />
        </>
      )}
      {traffic?.note && <p class="note">{traffic.note}</p>}
      {deploys && (
        <>
          <h3 class="host-h">Latest deploys</h3>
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
          ) : <p class="note">Nothing went live in this period.</p>}
        </>
      )}
    </Card>
  );
}
