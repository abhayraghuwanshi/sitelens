// The numbers up the side of the graph: from 0, in round steps, to just above the highest value.
// At most four steps, so they stay easy to read. Things you count never get half steps.
export function scaleOf(highest, { money = false } = {}) {
  const hi = highest > 0 ? highest : 1;
  const ten = 10 ** Math.floor(Math.log10(hi / 4));
  let step = [1, 2, 2.5, 5, 10, 20].map((n) => n * ten).find((n) => n * 4 >= hi * 0.9999 && (money || Number.isInteger(n))) || 1;
  if (!money) step = Math.max(1, step);
  const n = Math.max(1, Math.ceil(hi / step - 0.0001));
  return Array.from({ length: n + 1 }, (_, i) => +(i * step).toFixed(4));
}
