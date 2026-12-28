import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { goalValue } from './Inbox.jsx';
import { hrefFor } from './nav.js';

// Your numbers on Home, under your products: today's visits in colour with the day so far,
// then one plain row for each other number, with its small line, and for a goal with a target
// how far along it is. The numbers are the phone app's (server/phone.mjs).
const MOST = 6;
const VIEW = { search: 'search', earned: 'traffic' };
const rangeOf = (id) => (id === 'visits' ? 'today' : '28d');

const num = (d) => (d.money && d.currency
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: d.currency, maximumFractionDigits: 0 }).format(d.value)
  : Math.round(d.value).toLocaleString('en-US'));
// "312 more than the 28 days before" is too long for a widget.
const short = (t) => t.replace(/the 28 days before$/, 'before').replace(/^About the same as before$/, 'Same as before');
const byDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// `site`: only that site's. `skip`: numbers by name that the page already shows.
export function Widgets({ goals, site = null, skip = [] }) {
  const hrefOf = (id) => hrefFor(site?.id || 'all', id.startsWith('goal:') ? 'goals' : VIEW[id] || 'timeline');
  const of = site ? `site=${encodeURIComponent(site.id)}` : '';
  const got = useAsync(async () => {
    const { numbers } = await api.get(`/phone?${of}`);
    // Ad spend isn't a result, and Live is in the left bar.
    const ids = numbers.filter((n) => n.id !== 'live' && n.id !== 'spent').slice(0, MOST);
    const all = await Promise.all(ids.map((n) => api.get(`/phone/number?metric=${encodeURIComponent(n.id)}&range=${rangeOf(n.id)}&${of}`)
      .then((d) => ({ ...n, ...d, id: n.id }), () => null)));
    return all.filter((d) => d && d.value !== null);
  }, [site?.id]);
  // A goal with a target you set comes right after today's visits; one that's behind first.
  const targets = (goals?.data || []).filter((g) => (!site || g.site === site.id) && g.now !== null && g.share !== null && g.status !== 'reached')
    .sort((a, b) => (b.status === 'behind') - (a.status === 'behind')).slice(0, 3);
  const numbers = (got.data || []).filter((d) => !skip.includes(d.name));
  const today = numbers.find((d) => d.id === 'visits');
  const isGoal = (d) => d.id.startsWith('goal:');
  const rest = [...numbers.filter(isGoal), ...numbers.filter((d) => !isGoal(d) && d !== today)].slice(0, MOST - targets.length - (today ? 1 : 0));
  if (got.loading && !got.data) return <section class="nx-home-sec nx-nums" aria-hidden="true"><span class="nx-nums-wait" /></section>;
  if (!numbers.length && !targets.length) return null;
  return (
    <section class="nx-home-sec nx-nums" aria-label="Your numbers">
      {today && (
        <a class="nx-nums-day" href={hrefOf(today.id)}>
          <span><b>{num(today)}</b> {today.value === 1 ? 'visit' : 'visits'} today</span>
          {today.line?.points?.some((p) => p.v > 0) && <Spark line={today.line} />}
          <small>{today.sentence?.text || 'So far today'}</small>
        </a>
      )}
      {(targets.length > 0 || rest.length > 0) && (
        <div class="nx-nums-rows">
          {targets.map((g) => <GoalRow key={`${g.site}${g.path}`} g={g} />)}
          {rest.map((d) => (
            <a key={d.id} class="nx-mynum" href={hrefOf(d.id)}>
              <span class="nx-num-name"><b>{d.id === 'search' ? 'Search clicks' : d.name}</b><small class={d.sentence?.tone === 'good' || d.sentence?.tone === 'bad' ? d.sentence.tone : ''}>{short(d.sentence?.text || '') || 'last 28 days'}</small></span>
              <Spark line={d.line} />
              <b class="nx-num-n">{num(d)}</b>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

function GoalRow({ g }) {
  return (
    <a class="nx-mynum goal" href={`#/site/${g.site}/pages?article=${encodeURIComponent(g.path)}`} title={g.title}>
      <span class="nx-num-name"><b>{g.goal}</b><small class={g.status === 'behind' ? 'bad' : ''}>{g.status === 'behind' ? 'Behind' : 'On track'}, by {byDate(g.checkBy)}</small></span>
      <b class="nx-num-n">{goalValue(g, g.now)}<small> {g.metric === 'position' ? 'aiming for' : 'of'} {goalValue(g, g.to)}</small></b>
      <span class="nx-num-bar"><i style={{ width: `${Math.round(Math.min(1, Math.max(0, g.share)) * 100)}%` }} /></span>
    </a>
  );
}

function Spark({ line }) {
  const pts = line?.points || [];
  if (pts.length < 3) return <span class="nx-num-line" />;
  const top = Math.max(1, ...pts.map((p) => p.v));
  // A few things on a few days (deploys, releases) are counts, not a trend: a line through
  // them only draws spikes, so each day gets a bar and an empty day a small mark.
  if (pts.some((p) => p.v > 0) && pts.filter((p) => !p.v).length >= pts.length / 2) {
    const slot = 100 / pts.length;
    return (
      <svg class="nx-num-line" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
        {pts.map((p, i) => {
          const h = p.v > 0 ? Math.max(5, (p.v / top) * 26) : 1.5;
          return <rect key={p.at} x={(i * slot + slot * 0.15).toFixed(2)} y={(28 - h).toFixed(2)} width={(slot * 0.7).toFixed(2)} height={h.toFixed(2)} fill="currentColor" opacity={p.v > 0 ? 1 : 0.3} />;
        })}
      </svg>
    );
  }
  const xy = pts.map((p) => `${((p.at / (line.max || 1)) * 100).toFixed(1)},${(26 - (p.v / top) * 24).toFixed(1)}`);
  return (
    <svg class="nx-num-line" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={xy.join(' ')} fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}
