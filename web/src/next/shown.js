// Which numbers the web's Trends shows. The choices are the phone's (server/phone.mjs, trendsOff): the same
// numbers under the phone's ids, so what you turn off in one is off in the other.
import { goalName } from '../../../shared/goal-name.js';

// People and page views come with visits, and so do the pages and sources the visits are split by.
const METRIC = { sessions: 'visits', users: 'visits', views: 'visits', clicks: 'search', spent: 'spent', earned: 'earned' };
const LENS = { page: 'visits', source: 'visits', query: 'search' };

// The phone's id of one of Goals' rows. A custom event is a mark you made yourself: only the web has those.
function idOf(key, sites) {
  if (key.startsWith('event:')) return '';
  if (key.startsWith('job:')) return `job:${goalName(key.slice(4), sites)}`;
  const name = goalName(key, sites);
  return name.startsWith('metric:') ? name : `goal:${name}`;
}

// `off`: the ids turned off. `sites`: the ones in view.
export function shownBy(off = [], sites = []) {
  const gone = new Set(off);
  // The phone has all the stars there are in place of the new ones of a day.
  if (gone.has('stars')) gone.add('goal:New stars');
  return {
    metric: (key) => !gone.has(METRIC[key]),
    lens: (key) => !gone.has(LENS[key]),
    goal: (key) => !gone.has(idOf(key, sites)),
  };
}

// The number on screen, as the phone calls it: turned off, Trends goes to another.
export function numberOn({ lens, metric, focus }, sites = []) {
  if (lens === 'amount') return METRIC[metric];
  return LENS[lens] || (focus ? idOf(focus, sites) : '');
}

// A number only the phone's Trends has.
export const phoneOnly = (id) => id !== 'stars' && !/^(goal|job|metric):/.test(id) && !Object.values(METRIC).includes(id);
