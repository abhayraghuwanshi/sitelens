import { curve } from './graph.js';

// Every graph in the feed is this one smooth line: on the home page, the web app and the phone alike.
// Heights are in percent from the bottom. `usual`: a typical day, drawn as a dashed line.
export function feedLine(values, { usual = null, floor = 0, top = null } = {}) {
  const has = Number.isFinite(usual);
  const high = top ?? Math.max(floor + 1, ...values, has ? usual : floor);
  const at = (v) => Math.round((1000 * 100 * (v - floor)) / (high - floor)) / 1000;
  const heights = values.map(at);
  const line = has ? at(usual) : null;
  return {
    path: curve(heights.map((h, i) => [(100 * i) / Math.max(1, values.length - 1), 100 - h])),
    heights,
    last: heights.at(-1),
    usual: line,
    high,
    // The dashed line's number needs room between the top's and the bottom's.
    sayUsual: has && line >= 18 && line <= 82,
  };
}
