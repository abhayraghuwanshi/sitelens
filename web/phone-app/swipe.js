// The decisions behind a sideways swipe. pager.js moves the page.

// This close to the left side a swipe goes back, where there is something to go back to.
export const EDGE = 24;

// What a touch turned out to be: 'x' for sideways, 'y' for scrolling, '' while it is too early to say.
export function direction(dx, dy) {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return '';
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

// The finger's speed over its last moment. `trail`: [time, x] of its last moves.
export function speed(trail, now) {
  const last = trail.at(-1);
  const first = trail.find(([at]) => now - at < 100) || last;
  return last[0] > first[0] ? (last[1] - first[1]) / (last[0] - first[0]) : 0;
}

// Where a let-go page lands: 1 for the next tab, -1 for the one before, 0 to fall back.
// `v` is the finger's speed at the end, in pixels per millisecond.
export function landing({ dx, v, width }) {
  const way = dx < 0 ? 1 : -1;
  if (Math.abs(v) > 0.25) return Math.sign(v) === Math.sign(dx) && Math.abs(dx) > 12 ? way : 0;
  return Math.abs(dx) > width * 0.28 ? way : 0;
}
