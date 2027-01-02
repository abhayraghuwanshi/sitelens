// The numbers up the side of a graph. Plain JS (no JSX) so node tests can import it.

// Even steps from just under the least to just over the most; null when it isn't far from zero.
export function fitted(values) {
  if (!values.length) return null;
  const [low, high] = [Math.min(...values), Math.max(...values)];
  if (low <= 0 || high - low > high / 2) return null;
  const least = values.every(Number.isInteger) ? 1 : high / 1000;
  const step = Math.max(least, niceMax((high - low || high / 10) / 3));
  const whole = least === 1 ? Math.ceil(step) : step;
  const min = Math.max(0, Math.floor(low / whole) * whole);
  const count = Math.max(2, Math.ceil((high - min) / whole));
  return { min, max: min + count * whole, ticks: Array.from({ length: count + 1 }, (_, i) => min + i * whole) };
}

export function niceMax(value) {
  if (value <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(value)));
  const f = value / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}
