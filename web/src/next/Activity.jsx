import { api } from '../api.js';
import { useAsync } from '../hooks.js';
import { activityWeeks, dayOf, streakOf } from './streak.js';

// Used where the server keeps no days (your own copy, or no sign-in): this browser remembers them.
export function localDays() {
  const today = dayOf(Date.now());
  let days = [];
  try {
    days = JSON.parse(localStorage.getItem('studio:active-days') || '[]');
    if (!days.includes(today)) localStorage.setItem('studio:active-days', JSON.stringify(days = [...days, today].slice(-371)));
  } catch { days = [today]; }
  return { today, days };
}

// Your days in Kauzl as GitHub draws them: light when you looked in, darker when you shipped.
export function Activity({ sites }) {
  const seen = useAsync(() => api.get('/active-days').catch(localDays), []);
  const today = seen.data?.today;
  const shipped = useAsync(() => (today ? api.get(`/calendar/events?site=all&from=${dayOf(Date.parse(today) - 188 * 864e5)}&to=${today}`).catch(() => null) : null), [today]);
  if (!today) return null;
  const real = sites.some((s) => !s.demo);
  const weeks = activityWeeks({ days: seen.data.days, today, events: (shipped.data?.events || []).filter((e) => !real || e.source !== 'demo') });
  const { now, best, active } = streakOf(weeks);
  const say = (d) => `${new Date(`${d.date}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}: ${d.shipped ? `shipped ${d.shipped}` : d.opened ? 'checked in' : 'nothing'}`;
  return (
    <section class="nx-home-sec k-activity" aria-label="Your activity">
      <h2 class="nx-label-sm">Your activity <span class="nx-home-note">last 6 months</span></h2>
      <div class="nx-act">
        <div class="nx-act-n">
          <b>{now}</b><span>day{now === 1 ? '' : 's'} in a row</span>
          <small>Best {best} · {active} active day{active === 1 ? '' : 's'}</small>
        </div>
        <div class="nx-act-map">
          <div class="nx-act-grid" role="img" aria-label={`${active} active days in the last 6 months, ${now} in a row now`}>
            {weeks.flat().map((d, i) => (d ? <i key={d.date} class={`l${d.level}`} title={say(d)} /> : <i key={i} class="later" />))}
          </div>
          <p class="nx-act-key"><i class="l1" />Checked in <i class="l2" />Shipped something <i class="l3" />Shipped more</p>
        </div>
      </div>
    </section>
  );
}
