// The sample site's money. Its ads add up to what its Traffic page says, over any 28 days.
import { addDays, demoDay } from './calendar.mjs';

const CYCLE = 28;
export const SAMPLE_ADS = { currency: 'USD', google: 182.4, entered: 120, earned: 41.7 };

const cycleDay = (date) => ((Date.parse(date) / 864e5) % CYCLE + CYCLE) % CYCLE;
// `total` spread unevenly over the 28 days, to the cent.
function spread(total, step) {
  const weights = Array.from({ length: CYCLE }, (_, i) => 1 + ((i * step) % CYCLE) / 14);
  const all = weights.reduce((a, b) => a + b, 0);
  let upTo = 0;
  return weights.map((w) => {
    const before = Math.round((upTo / all) * total * 100);
    upTo += w;
    return (Math.round((upTo / all) * total * 100) - before) / 100;
  });
}
const SPENT = spread(SAMPLE_ADS.google + SAMPLE_ADS.entered, 11);
const EARNED = spread(SAMPLE_ADS.earned, 5);

const daysOf = (from, to, value) => {
  const out = new Map();
  for (let d = from; d <= to; d = addDays(d, 1)) out.set(d, value(d));
  return out;
};

// Like createAdDays (campaigns.mjs), up to `last`: today isn't over.
export const sampleAdDays = (from, to, last) => {
  const end = to < last ? to : last;
  return { currency: SAMPLE_ADS.currency, spent: daysOf(from, end, (d) => SPENT[cycleDay(d)]), earned: daysOf(from, end, (d) => EARNED[cycleDay(d)]) };
};

const PLAN = 9; // dollars
// People pay on most days, more of them on the days a post brought visitors.
const paid = (site, date) => {
  const day = demoDay(site, date);
  return PLAN * (day.event?.lift > 1 ? Math.round(day.event.lift * 3) : (day.sessions * 7) % 3);
};

// What it's paid and what runs it, for feed-money.mjs. They have no page of their own to open.
export function sampleMoney(card, { from, last }) {
  const billed = `${last.slice(0, 8)}03`;
  const day = billed <= last ? billed : `${addDays(`${last.slice(0, 8)}01`, -1).slice(0, 8)}03`;
  return {
    flows: [{ id: `sample:${card.key}`, dir: 'in', name: 'Payments', sub: card.label, product: card, currency: 'USD', source: 'web', via: [], days: daysOf(from, last, (d) => paid(card.site, d)), through: last, link: '' }],
    costs: [
      { id: 'sample:fly', name: 'Fly.io', sub: '', amount: 7, currency: 'USD', kind: 'estimate', via: ['fly'], link: '', siteId: card.site },
      { id: 'sample:supabase', name: 'Supabase', sub: '', amount: 25, currency: 'USD', kind: 'invoice', day, via: ['supabase'], link: '', siteId: card.site },
    ],
  };
}
