// One day by the hour (DayLine.jsx): which hour a moment belongs to, and
// which marks need a row of their own.

const sum = (list) => list.reduce((a, b) => a + (b || 0), 0);

// A moment's day and hour (14.5 = 14:30) in a time zone; the browser's when none is known.
export function whenIn(ms, timeZone) {
  if (!Number.isFinite(ms)) return null;
  const read = (tz) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(ms).map((p) => [p.type, p.value]));
  let p;
  try { p = read(timeZone); } catch { p = read(''); }
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) + Number(p.minute) / 60 };
}

export const hourText = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60 + 1e-6)).padStart(2, '0')}`;

// Hours added up over the sites that have them; null when none do.
export function addHours(lists) {
  const known = lists.filter((l) => l?.length);
  return known.length ? Array.from({ length: 24 }, (_, h) => sum(known.map((l) => l[h]))) : null;
}

// What happened that day, split into moments with a known hour and the rest.
export function timed(events, date, timeZone) {
  const at = [];
  const anytime = [];
  for (const e of events) {
    const w = e.at ? whenIn(Number(e.at), timeZone) : null;
    if (w?.date === date) at.push({ ...e, hour: w.hour });
    else anytime.push(e);
  }
  return { at: at.sort((a, b) => a.hour - b.hour), anytime };
}

// Goals reached per hour, from each visitor's own events.
export function goalHours(people, date, timeZone) {
  const out = Array(24).fill(0);
  for (const p of people || []) {
    for (const d of p.did || []) {
      const w = d.kind === 'goal' ? whenIn(d.ms, timeZone) : null;
      if (w?.date === date) out[Math.floor(w.hour)] += 1;
    }
  }
  return out;
}

// Marks closer than `gap` hours go on separate rows, up to `rows`, so their names don't collide.
export function laneOf(marks, { gap = 6, rows = 3 } = {}) {
  const ends = [];
  return marks.map((m) => {
    let row = ends.findIndex((end) => m.hour >= end);
    if (row < 0) row = ends.length < rows ? ends.length : rows - 1;
    ends[row] = m.hour + gap;
    return { ...m, row };
  });
}
