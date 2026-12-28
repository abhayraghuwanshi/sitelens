// Home's activity row: which days count, how strongly, and the run they make.
// Days are UTC dates (YYYY-MM-DD), the way the server records them.
const DAY = 864e5;
export const dayOf = (t) => new Date(t).toISOString().slice(0, 10);
const back = (d, n) => dayOf(Date.parse(`${d}T00:00:00Z`) - n * DAY);

// What you put out yourself; mentions and alerts happen to you, so they don't count.
const SHIPPED = new Set(['deploy', 'release', 'extension', 'post', 'custom', 'note']);

// Weeks (Monday first) ending with today's, each day { date, opened, shipped, level }.
export function activityWeeks({ days, events = [], today, weeks = 26 }) {
  const opened = new Set(days);
  const shipped = new Map();
  for (const e of events) if (SHIPPED.has(e.kind)) shipped.set(e.date, (shipped.get(e.date) || 0) + 1);
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const first = back(today, weekday + 7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) => Array.from({ length: 7 }, (_, i) => {
    const date = back(first, -(w * 7 + i));
    if (date > today) return null;
    const n = shipped.get(date) || 0;
    return { date, opened: opened.has(date), shipped: n, level: n > 1 ? 3 : n ? 2 : opened.has(date) ? 1 : 0 };
  }));
}

// Days in a row up to today. Today not being active yet doesn't break it.
export function streakOf(weeks) {
  const days = weeks.flat().filter(Boolean);
  if (days.length && !days.at(-1).level) days.pop();
  let now = 0;
  while (now < days.length && days.at(-1 - now).level) now += 1;
  let best = 0;
  let run = 0;
  for (const d of days) { run = d.level ? run + 1 : 0; best = Math.max(best, run); }
  return { now, best, active: weeks.flat().filter((d) => d?.level).length };
}
