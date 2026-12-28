// Which way a touch swiped: 1 for the next tab, -1 for the one before, 0 if it wasn't a swipe.
// On the graph a slow drag reads its values, so there only a quick flick counts.
export function swiped({ dx, dy, ms, graph = false }) {
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.8 || ms > (graph ? 280 : 700)) return 0;
  return dx < 0 ? 1 : -1;
}

// Touch handlers for an element whose tabs a sideways swipe moves between.
// `start` is a ref that holds the touch while it lasts.
export function swipeHandlers(start, onSwipe) {
  return {
    onTouchStart: (e) => {
      const t = e.touches[0];
      // Two fingers, the screen's edge (Safari's back), and rows that scroll sideways themselves are not ours.
      const ours = e.touches.length === 1 && t.clientX > 20 && t.clientX < innerWidth - 20 && !e.target.closest('.names, .looks');
      start.current = ours ? { x: t.clientX, y: t.clientY, at: e.timeStamp, graph: Boolean(e.target.closest('.line')) } : null;
    },
    onTouchEnd: (e) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const t = e.changedTouches[0];
      const way = swiped({ dx: t.clientX - s.x, dy: t.clientY - s.y, ms: e.timeStamp - s.at, graph: s.graph });
      if (way) onSwipe(way);
    },
    onTouchCancel: () => { start.current = null; },
  };
}
