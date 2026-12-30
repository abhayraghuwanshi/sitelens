// The people in the sample site's feed: who signed up, who gave a star this week, and what was said under its
// newest post. In the shapes the real ones have (timeline-jobs.mjs, phone-home-activity.mjs, posts.mjs), and
// the same on every reading of a day.
import { addDays, demoDay, demoEvent } from './calendar.mjs';

const STARS = ['mira', 'kenji', 'sol', 'ada', 'tomas', 'noor', 'lena', 'idris', 'yuki', 'bruno', 'femi', 'clara'];
const SAID = [
  ['mira', 'I did the same last month. Does it keep the history if I switch computers?'],
  ['tomas', 'The part about owning your data is what convinced me.'],
  ['noor', 'How long did the first import take you?'],
];
const REPO = 'sample/app';

const daysOf = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

// About one in twenty visitors signs up, as its journey says.
const joined = (site, date) => Math.round(demoDay(site, date).users * 0.05);

// A number of its own for feed-numbers.mjs. `last` is the last whole day.
export const sampleSignUps = (site, { from, last }) => ({
  siteId: site, label: 'Sign-ups', counts: true, whole: last, source: 'web', via: ['googleanalytics'], points: Object.fromEntries(daysOf(from, last).map((d) => [d, joined(site, d)])),
});

// This week's stars, and its newest post with what was said since yesterday, for withPeople (feed-people.mjs).
export function samplePeople(card, { from, to }) {
  const site = card.site;
  const starred = daysOf(addDays(to, -6), to).reverse().flatMap((date) => {
    const { sessions, event } = demoDay(site, date);
    const n = (sessions % 3) + (event?.lift > 1 ? 4 : 0);
    return Array.from({ length: n }, (_, i) => ({ date, i: sessions + i }));
  }).map(({ date, i }, k) => ({ repo: REPO, name: card.label, login: STARS[(i + k) % STARS.length], at: date }));
  const posted = daysOf(from, addDays(to, -1)).reverse().find((d) => demoEvent(site, d)?.kind === 'post');
  const text = posted && demoEvent(site, posted).label.replace(/^Your \w+ post: /, '');
  const at = new Date(`${addDays(to, -1)}T18:00:00`).getTime();
  return {
    git: { sample: true, stars: starred.length ? [{ repo: REPO, name: card.label, n: starred.length }] : [], starred },
    posts: posted ? [{
      id: `sample:${posted}`, event: `demo-${site}-${posted}`, platform: 'reddit', logo: 'reddit', place: 'Reddit', via: ['reddit'], url: '', title: text, text: '', of: card, at,
      comments: SAID.length, likes: 20 + (demoDay(site, posted).sessions % 30), came: 0, said: SAID.map(([by, words], i) => ({ id: `sample:${i}`, by, text: words, at: at - i * 3_600_000 })),
    }] : [],
  };
}
