// At most `max` pieces of work at once for each key; the rest wait their turn. For services that
// refuse, or time out, what's sent past their limit. Per process, so on the hosted server it also
// covers several people reading the same account.
export function createLanes(max) {
  const lanes = new Map(); // key → { active, waiting: [resolve] }
  return async function inLane(key, work) {
    let lane = lanes.get(key);
    if (!lane) lanes.set(key, (lane = { active: 0, waiting: [] }));
    // A finished one hands its place straight to the next in line.
    if (lane.active >= max) await new Promise((resolve) => lane.waiting.push(resolve));
    else lane.active += 1;
    try {
      return await work();
    } finally {
      const next = lane.waiting.shift();
      if (next) next();
      else {
        lane.active -= 1;
        if (!lane.active) lanes.delete(key);
      }
    }
  };
}
