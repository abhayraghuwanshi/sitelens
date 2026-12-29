// Numbers in words people use. No percentages anywhere.
export function say(v, { money = false, currency = '' } = {}) {
  if (v === null || v === undefined) return '–';
  if (money) {
    const digits = Math.abs(v) < 100 && v % 1 ? 2 : 0;
    try {
      if (currency) return new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
    } catch { /* an unknown currency code: show the plain amount */ }
    return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  return Math.abs(v) >= 1_000_000 ? compact(v) : Math.round(v).toLocaleString('en-US');
}
export const compact = (v) => new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
// The same for the graph's scale, where there is little room: 1,500 but 12K.
export function short(v, { money = false, currency = '' } = {}) {
  if (Math.abs(v) < 10_000) return say(v, { money, currency });
  try {
    if (money && currency) return new Intl.NumberFormat('en-US', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(v);
  } catch { /* an unknown currency code: show the plain amount */ }
  return compact(v);
}
export const gap = (v) => `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('en-US')}`;
export const ago = (min) => (min < 1 ? 'Now' : `${min} min`);
// When saved numbers are from: "6:40 pm", "yesterday, 6:40 pm", "24 Dec".
export function since(at, now = Date.now()) {
  const d = new Date(at);
  const midnight = (t) => { const x = new Date(t); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s?([AP])M$/, (_, x) => ` ${x.toLowerCase()}m`);
  return days < 1 ? time : days === 1 ? `yesterday, ${time}` : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
// A spot on Google: 1st, 2nd, 3rd, 11th.
export function nth(n) {
  const end = n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
  return `${n}${end}`;
}
// "3 Nov", with the year only when it isn't this one.
export const lastOn = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: 'numeric' }) });
