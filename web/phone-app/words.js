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
export const gap = (v) => `${v > 0 ? '+' : '−'}${Math.abs(v).toLocaleString('en-US')}`;
export const ago = (min) => (min < 1 ? 'Now' : `${min} min`);
