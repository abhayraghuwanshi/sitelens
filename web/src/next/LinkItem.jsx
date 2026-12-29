import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Loading, ErrorState } from '../components/ui.jsx';
import { ideasOf } from '@shared/news.js';
import { Chat } from './Chat.jsx';
import { DayLine } from '../components/PostCards.jsx';

// One UTM link in the side panel (server/links.mjs): what it brought, on which days, and from
// where. Its key is "site id|utm_campaign".
export const linkKey = (site, name) => `${site}|${name}`;
export function linkOf(key) {
  const i = key.indexOf('|');
  return i > 0 && key.length > i + 1 ? { site: key.slice(0, i), name: key.slice(i + 1) } : null;
}

const num = (n) => n.toLocaleString('en-US');
const on = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }), timeZone: 'UTC' });

export function LinkItem({ id }) {
  const at = linkOf(id);
  const d = useAsync(() => (at ? api.get(`/link${qs(at)}`) : Promise.resolve(null)), [id]);
  if (!at) return <p class="muted">That isn’t a UTM link.</p>;
  if (d.error) return <ErrorState error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Loading height={200} />;
  const x = d.data;
  return (
    <div class="nx-utm">
      <p class="m-0">{num(x.total)} {x.total === 1 ? 'visit' : 'visits'} to {x.label} since {on(x.first)}.{x.total > x.best.value && ` Its best day was ${on(x.best.date)}, with ${num(x.best.value)}.`}</p>
      <section aria-label="Last 28 days">
        <h3 class="nx-label-sm">Last 28 days</h3>
        <DayLine days={x.days} from={on(x.start)} to="Today" last={new Date(Date.parse(`${x.start}T00:00:00Z`) + (x.days.length - 1) * 86_400_000).toISOString().slice(0, 10)} />
      </section>
      <section aria-label="Where people clicked it">
        <h3 class="nx-label-sm">Where people clicked it</h3>
        <ul class="sp-pages">{x.from.map((f) => <li key={f.name}><span>{f.name}</span><span class="nx-num">{num(f.n)}</span></li>)}</ul>
      </section>
      <Chat site={at.site} ideas={ideasOf('link')} about={`UTM link "${at.name}" to ${x.label}: ${num(x.total)} visits since ${on(x.first)}`} />
    </div>
  );
}
