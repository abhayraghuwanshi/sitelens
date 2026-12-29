// What is close to a limit, as the card in its post: how much is used, in percent, and the line of
// the days up to it. The days are the readings already saved, one a day; nobody is asked for more.

const DAY = 86_400_000;
const DAYS = 14;
const dayBefore = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY).toISOString().slice(0, 10);
const big = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Counted from the start of the month, so a day's total is today's less what came after it.
const MONTHLY = ['commands'];

// The share of the limit on each day up to `today`, ending with what it is now. It starts after the
// last day nobody read.
export function shares({ w, saved, today }) {
  const [host, id] = w.subject.type === 'host' ? w.subject.id.split(':') : [];
  // Several disks are saved as one sum, which says nothing about the fullest of them.
  if (host && w.part === 'disk' && w.among > 1) return [w.share];
  const days = (host ? saved.fly?.usage?.[id] : saved.databases?.[w.subject.id]?.days) || {};
  const out = [w.share];
  let left = w.value;
  for (let n = 1; n < DAYS; n += 1) {
    const day = dayBefore(today, n);
    let share;
    if (MONTHLY.includes(w.part)) {
      if (day.slice(0, 7) !== today.slice(0, 7)) break;
      left -= days[dayBefore(today, n - 1)]?.[w.part] ?? NaN;
      share = left / w.of;
    } else share = days[day]?.[w.part] / (host ? days[day]?.[`${w.part}Total`] : w.of);
    if (!Number.isFinite(share) || share < 0) break;
    out.unshift(share);
  }
  return out;
}

// `mark`: from which share it's worth a warning, the dashed line.
export function limitFigure({ w, saved, today, mark }) {
  const [amount] = w.detail.split(' on ');
  return { label: `${big(w.what)} used`, value: `${Math.floor(w.share * 100)}%`, note: amount, days: shares({ w, saved, today }).map((s) => Math.round(s * 1000) / 10), mark: Math.round(mark * 100) };
}
