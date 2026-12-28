import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { goalValue } from './Inbox.jsx';

// The widgets at the top of Home: the Mac and iPhone widgets' design ("Kauzl iPhone home
// and widgets") with this account's numbers. One number each, how it's doing, and either
// a bar towards its goal or a small line. The numbers are the phone app's (server/phone.mjs).
const MOST = 6;
const HUES = { visits: 'blue', search: 'ink', earned: 'mint' };
const HREF = { visits: '#/timeline', search: '#/search', earned: '#/traffic' };
const rangeOf = (id) => (id === 'visits' ? 'today' : '28d');

const num = (d) => (d.money && d.currency
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: d.currency, maximumFractionDigits: 0 }).format(d.value)
  : Math.round(d.value).toLocaleString('en-US'));
// "312 more than the 28 days before" is too long for a widget.
const short = (t) => t.replace(/the 28 days before$/, 'before').replace(/^About the same as before$/, 'Same as before');
const byDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function Widgets({ goals }) {
  const got = useAsync(async () => {
    const { numbers } = await api.get('/phone');
    // Ad spend isn't a result, and Live is in the left bar.
    const ids = numbers.filter((n) => n.id !== 'live' && n.id !== 'spent').slice(0, MOST);
    const all = await Promise.all(ids.map((n) => api.get(`/phone/number?metric=${encodeURIComponent(n.id)}&range=${rangeOf(n.id)}`)
      .then((d) => ({ ...n, ...d, id: n.id }), () => null)));
    return all.filter((d) => d && d.value !== null);
  }, []);
  // A goal with a target you set comes right after today's visits; one that's behind first.
  const targets = (goals?.data || []).filter((g) => g.now !== null && g.share !== null && g.status !== 'reached')
    .sort((a, b) => (b.status === 'behind') - (a.status === 'behind')).slice(0, 3);
  const numbers = got.data || [];
  const tiles = [
    ...numbers.filter((d) => d.id === 'visits').map((d) => <NumberWidget key={d.id} d={d} />),
    ...targets.map((g) => <GoalWidget key={`${g.site}${g.path}`} g={g} />),
    ...numbers.filter((d) => d.id.startsWith('goal:')).map((d) => <NumberWidget key={d.id} d={d} />),
    ...numbers.filter((d) => d.id !== 'visits' && !d.id.startsWith('goal:')).map((d) => <NumberWidget key={d.id} d={d} />),
  ].slice(0, MOST);
  if (got.loading && !got.data) return <div class="nx-wid" aria-hidden="true">{[0, 1].map((i) => <span key={i} class="nx-wid-t wait" />)}</div>;
  if (!tiles.length) return null;
  return <section class="nx-wid" aria-label="Your numbers">{tiles}</section>;
}

function NumberWidget({ d }) {
  const goal = d.id.startsWith('goal:');
  return (
    <a class={`nx-wid-t ${goal ? 'lilac' : HUES[d.id] || 'blue'}`} href={goal ? '#/goals' : HREF[d.id] || '#/timeline'}>
      <span class="nx-wid-l">{d.id === 'search' ? 'Search clicks' : d.name}</span>
      <b>{num(d)}</b>
      <span class="nx-wid-s">{d.range === 'today' ? 'today' : 'last 28 days'}</span>
      <Spark line={d.line} />
      <span class="nx-wid-f">{short(d.sentence?.text || '')}</span>
    </a>
  );
}

function GoalWidget({ g }) {
  return (
    <a class="nx-wid-t coral" href={`#/site/${g.site}/pages?article=${encodeURIComponent(g.path)}`} title={g.title}>
      <span class="nx-wid-l">{g.goal}</span>
      <b>{goalValue(g, g.now)}</b>
      <span class="nx-wid-s">{g.metric === 'position' ? 'aiming for' : 'of'} {goalValue(g, g.to)}</span>
      <span class="nx-wid-bar"><i style={{ width: `${Math.round(Math.min(1, Math.max(0, g.share)) * 100)}%` }} /></span>
      <span class="nx-wid-f">{g.status === 'behind' ? 'Behind' : 'On track'} · by {byDate(g.checkBy)}</span>
    </a>
  );
}

function Spark({ line }) {
  const pts = line?.points || [];
  if (pts.length < 3) return <span class="nx-wid-line" />;
  const top = Math.max(1, ...pts.map((p) => p.v));
  // A few things on a few days (deploys, releases) are counts, not a trend: a line through
  // them only draws spikes, so each day gets a bar and an empty day a small mark.
  if (pts.some((p) => p.v > 0) && pts.filter((p) => !p.v).length >= pts.length / 2) {
    const slot = 100 / pts.length;
    return (
      <svg class="nx-wid-line" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        {pts.map((p, i) => {
          const h = p.v > 0 ? Math.max(5, (p.v / top) * 26) : 1.5;
          return <rect key={p.at} x={(i * slot + slot * 0.15).toFixed(2)} y={(28 - h).toFixed(2)} width={(slot * 0.7).toFixed(2)} height={h.toFixed(2)} fill="currentColor" opacity={p.v > 0 ? 1 : 0.3} />;
        })}
      </svg>
    );
  }
  const xy = pts.map((p) => `${((p.at / (line.max || 1)) * 100).toFixed(1)},${(26 - (p.v / top) * 24).toFixed(1)}`);
  return (
    <svg class="nx-wid-line" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={xy.join(' ')} fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}
