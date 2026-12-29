const COLUMNS = [2, 3];
const rich = (t) => t.facts.length + (t.chart || t.share !== undefined ? 1 : 0) + (t.main ? 1 : 0);

// The tiles with the most in them are wider, just as many as leaves no gap in the last row.
export function layout(tiles) {
  const most = [...tiles].sort((a, b) => rich(b) - rich(a));
  const wide = new Map(COLUMNS.map((n) => [n, new Set(most.slice(0, (n - (tiles.length % n)) % n))]));
  if (tiles.length === 1) return [{ tile: tiles[0], wide: ['all'] }];
  const [first, last] = [...wide.get(3)];
  // What needs you comes first; two wide ones go at both ends, where they fill their rows.
  const rest = tiles.filter((t) => !last || (t !== first && t !== last)).sort((a, b) => Boolean(b.status) - Boolean(a.status));
  return (last ? [first, ...rest, last] : rest).map((tile) => ({ tile, wide: COLUMNS.filter((n) => wide.get(n).has(tile)) }));
}
