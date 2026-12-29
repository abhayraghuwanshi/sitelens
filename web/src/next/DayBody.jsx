import { api, qs } from '../api.js';
import { useAsync } from '../hooks.js';
import { Loading, ErrorState } from '../components/ui.jsx';
import { Chat } from './Chat.jsx';
import { pushPanel } from './Panel.jsx';

const fmt = (v) => Math.round(v || 0).toLocaleString('en-US');

// A day, wherever it was clicked: how it went, why, the pages people landed on (each opens
// on the trail), and what happened. The full day, with its comparisons, is "Open ↗".
export function DayBody({ scope, site, date, chat = true }) {
  const d = useAsync(() => api.get(`/calendar/day${qs({ site: scope, date })}`), [scope, date]);
  if (d.error) return <ErrorState error={d.error} onRetry={d.reload} />;
  if (!d.data) return <Loading height={200} />;
  const x = d.data;
  const pages = (x.sites || []).flatMap((s) => (s.pages || []).map((p) => ({ ...p, site: s.id }))).sort((a, b) => b.value - a.value).slice(0, 6);
  return (
    <div class="sp-day">
      <p class={`sp-dhead ${String(x.tone || '').startsWith('up') ? 'good' : String(x.tone || '').startsWith('down') ? 'bad' : ''}`}><b>{x.headline}</b></p>
      {x.lines?.length > 0 && <ul class="sp-lines">{x.lines.map((l, i) => <li key={i}>{l.text}</li>)}</ul>}
      {pages.length > 0 && (
        <section aria-label="Where people landed">
          <h3 class="nx-label-sm">Where people landed</h3>
          <ul class="sp-pages">
            {pages.map((p) => (
              <li key={`${p.site}${p.label}`}>
                {site && p.site === site.id && p.label.startsWith('/') ? <a href={pushPanel({ kind: 'page', key: p.label })}>{p.label}</a> : <span>{p.label}</span>}
                <span class="nx-num">{fmt(p.value)}</span>
                <span class="muted small">{p.expected != null ? `usually ${fmt(p.expected)}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(x.events?.length > 0 || x.alerts?.length > 0) && (
        <section aria-label="What happened">
          <h3 class="nx-label-sm">What happened</h3>
          <ul class="sp-lines">
            {(x.events || []).map((e, i) => <li key={`e${i}`}>{e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.label}</a> : e.label}</li>)}
            {(x.alerts || []).map((a) => <li key={a.id}>{a.title}</li>)}
          </ul>
        </section>
      )}
      {chat && <Chat site={site?.id} ideas={['Why was it like this?', 'What brought people that day?', 'What should I do next?']} about={`${site?.label || 'All sites'} on ${date}: ${x.headline}`} />}
    </div>
  );
}
