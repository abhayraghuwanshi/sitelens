// What the feed says and draws the same way on the web and the phone (server/feed.mjs).
import { claudeFigures, labelsOf } from './claude-post.js';
import { moneyText } from './money.js';

// Where news comes from: every feed is these five, together, and each is a filter on it.
//   web      visits, search, UTM links and goals on your site, ads
//   app      installs, store downloads, extension versions
//   github   issues, pull requests, releases, stars
//   hosting  deploys, and hosts and databases that need a look
//   social   posts, mentions, and visits a social site sent
export const SOURCES = [['web', 'Web'], ['app', 'App'], ['github', 'GitHub'], ['hosting', 'Hosting'], ['social', 'Social']];
// A Reddit link's visits are web news and social news (`also`).
export const isFrom = (entry, source) => entry.source === source || entry.also === source;

// kind of news → its icon (web/src/components/icons.jsx) and colours.
const HUES = {
  blue: ['#2467e3', '#ffffff'], ink: ['#0b3140', '#ffffff'], lilac: ['#d8cbff', '#260f63'],
  mint: ['#bdebcb', '#07331c'], amber: ['#f5a524', '#2b1a00'], coral: ['#ffb9a5', '#5a1503'],
};
const LOOKS = {
  up: ['trend', 'mint'], down: ['trend', 'coral'], goal: ['target', 'lilac'], download: ['download', 'lilac'], star: ['star', 'lilac'], link: ['link', 'lilac'],
  hosting: ['rocket', 'blue'], deploy: ['rocket', 'blue'], release: ['rocket', 'blue'], extension: ['puzzle', 'blue'], issue: ['github', 'ink'], pull: ['github', 'ink'], github: ['github', 'ink'],
  money: ['coin', 'mint'], post: ['megaphone', 'mint'], mention: ['chat', 'mint'], ad: ['bolt', 'amber'], alert: ['bell', 'amber'], note: ['pages', 'amber'],
};
export const newsLook = (name) => {
  const [icon, hue] = LOOKS[name] || LOOKS.note;
  return { icon, bg: HUES[hue][0], ink: HUES[hue][1], flip: name === 'down' };
};

// The logo for where it came from: its name in BrandIcon.jsx, which may not have one (a newsletter).
const LOGO = { googleanalytics: 'analytics', googlesearch: 'google', chromewebstore: 'extensions', edgeaddons: 'edge', firefoxaddons: 'firefox', hackernews: 'hn', redditads: 'reddit', xads: 'x', metaads: 'meta', linkedinads: 'linkedin', postgresql: 'postgres' };
export const logosOf = (via) => (via || []).map((h) => LOGO[h] || h);
// Close to a limit, in words and as a jar that full. `w`: a warning (server/feed.mjs).
export function limitSaid(w) {
  const f = w.figure;
  return {
    title: `${w.app} is ${w.full ? 'full' : 'nearly full'}`,
    text: f ? `${f.label}: ${f.value}${f.note ? `, ${f.note.replace(/\.$/, '')}` : ''}.` : w.detail || '',
    art: { kind: 'thing', thing: 'jar', n: 1, fill: Math.min(1, (parseFloat(f?.value) || (w.full ? 100 : 80)) / 100), dark: false },
  };
}

// Money is a place of its own in the feed, whoever it came from: what you're paid, what you spend, a bill.
export const isMoney = (e) => Boolean(e.currency) || e.type === 'bill' || e.about === 'money';
export const brandOf = (entries) => logosOf(entries.flatMap((e) => e.via || []))[0] || '';

// Where it came from (server/handles.mjs), by the names people know: "Google Analytics", each once. `names` has
// each logo's name (BrandIcon.jsx, brand-marks.js); a place without one is said as it is.
const SAID = { googlesearch: 'Google Search', redditads: 'Reddit Ads', xads: 'X Ads', metaads: 'Meta Ads', linkedinads: 'LinkedIn Ads' };
const nameOf = (h, names) => SAID[h] || names[LOGO[h] || h] || h.charAt(0).toUpperCase() + h.slice(1);
export const placesOf = (entries, names) => [...new Set(entries.flatMap((e) => e.via || []).map((h) => nameOf(h, names)))];
export const fromText = (entries, names) => placesOf(entries, names).join(', ');

// What kind of news it is: the post's tag.
const failed = (e) => e.type === 'deploy' && /^Failed /.test(e.text || '');
export function whatText(kind, entries) {
  if (kind === 'result') return entries.every((e) => e.currency) ? 'Money' : 'Results';
  if (kind === 'link') return entries.length === 1 ? 'UTM link' : `${entries.length} UTM links`;
  if (kind === 'change') return entries[0].up ? 'Higher than usual' : 'Lower than usual';
  if (kind === 'ship' && entries.every(failed)) return entries.length === 1 ? 'Deploy failed' : `${entries.length} deploys failed`;
  if (kind === 'ship') return entries.every((e) => e.type === 'deploy') ? 'Deployed' : 'Released';
  if (kind === 'issue') return entries.length === 1 ? 'Issue raised' : `${entries.length} issues raised`;
  if (kind === 'pull') return entries.length === 1 ? 'Pull request' : `${entries.length} pull requests`;
  if (kind === 'talk') return entries.some((e) => e.type === 'post') ? 'You posted' : entries.length === 1 ? 'Mentioned' : `${entries.length} mentions`;
  if (kind === 'claude') return labelsOf(entries[0]).map((l) => l.text).join(', ');
  if (kind === 'said') return 'You noted';
  return entries.some((e) => e.alert) ? 'Alert' : entries.every((e) => e.type === 'ad') ? 'Ad started' : entries.every((e) => e.type === 'bill') ? 'Bill' : 'Note';
}

const usualDay = (n) => (n < 1 ? 'Usually less than 1 a day' : `Usually ${num(n >= 10 ? Math.round(n) : n)} a day`);
const known = (n) => Number.isFinite(n);
// A number, or money when it's counted in a currency.
export const amount = (e, v = e.value) => (e.currency ? moneyText(v, e.currency) : num(v));
const usualMoney = (e) => (e.usual ? `Usually ${amount(e, e.usual)} a day` : 'Nothing in the two weeks before');

// The numbers of a post, for its card: [{ value, label, note, days, usual }], or [] when it isn't about one.
// Several UTM links are a list, as each opens its own numbers.
export function figuresOf(kind, entries) {
  const [e, ...rest] = entries;
  if (kind === 'claude') return claudeFigures(e.figures);
  if (kind === 'result') return entries.map((x) => ({ value: amount(x), label: x.label, note: known(x.usual) ? (x.currency ? usualMoney(x) : usualDay(x.usual)) : known(x.was) ? `Was ${amount(x, x.was)} before` : '', days: x.days, usual: x.usual,
    ...(x.currency ? { currency: x.currency } : {}) }));
  if (kind === 'change') {
    const too = rest.length ? `. ${rest.map((x) => `“${x.what}”`).join(' and ')} ${rest[0].up ? 'rose' : 'fell'} too` : '';
    return [{ value: num(e.value), label: e.what, note: `${usualDay(e.usual)}${too}`, days: e.days, usual: e.usual }];
  }
  if (kind !== 'link' || rest.length) return [];
  return [{ value: num(e.value), label: `${e.first ? 'first ' : ''}${e.value === 1 ? 'visit' : 'visits'} from ${e.name}`, note: e.first ? '' : known(e.usual) ? usualDay(e.usual) : 'Its busiest day yet', days: e.days, usual: e.first ? undefined : e.usual }];
}

// The news itself in one line, for a question about it.
export function postText(kind, entries) {
  const [e] = entries;
  if (kind === 'result') return entries.map((x) => `${amount(x)} ${x.label}`).join(', ');
  if (kind === 'link') return `UTM link ${e.name} brought ${num(e.value)} visits`;
  if (kind === 'change') return `${e.what} ${e.up ? 'rose' : 'fell'} to ${num(e.value)}, usually ${num(e.usual)} a day`;
  const more = entries.length > 2 ? ` and ${entries.length - 2} more` : '';
  return `${whatText(kind, entries)}: ${entries.slice(0, 2).map((x) => x.text || `#${x.number}`).join('; ')}${more}`;
}

// Questions to start with.
const IDEAS = {
  change: ['Why did this change?', 'Has this happened before?', 'What should I do about it?'],
  ship: ['Did this change anything?', 'What should I watch now?'],
  result: ['Is this good for me?', 'Where did these people come from?', 'What should I do next?'],
  link: ['Did these visitors do anything?', 'Is this better than my other links?', 'Should I do more of this?'],
  talk: ['Did this bring visits?', 'What should I post next?'],
  issue: ['Does this affect my numbers?', 'What should I do first?'],
  pull: ['Does this affect my numbers?', 'What should I watch after it ships?'],
  note: ['What should I do about this?', 'Is this serious?'],
  claude: ['Is this good for me?', 'What should I do about it?', 'What would change this?'],
  said: ['Did this change anything?', 'What should I do next?'],
};
export const ideasOf = (kind) => IDEAS[kind] || IDEAS.said;

// Its tag's colour: only what may need you, and a day that went up or down, has one.
export const toneOf = (kind, entries) => (kind === 'change' ? (entries[0].up ? 'up' : 'down') : (kind === 'note' && entries.some((e) => e.alert)) || (kind === 'ship' && entries.every(failed)) ? 'warn' : '');

// The look of one feed entry, by what's in it.
export function lookOf(kind, entries) {
  const [first] = entries;
  if (kind === 'result' && first.currency) return 'money';
  if (kind === 'result') return first.source === 'app' || /download|install/i.test(first.label) ? 'download' : /star/i.test(first.label) && first.source === 'github' ? 'star' : 'goal';
  if (kind === 'change') return first.up ? 'up' : 'down';
  if (kind === 'ship') return ['release', 'extension'].find((t) => entries.some((e) => e.type === t)) || 'deploy';
  if (kind === 'talk') return entries.some((e) => e.type === 'post') ? 'post' : 'mention';
  if (kind === 'note') return entries.some((e) => e.alert) ? 'alert' : entries.every((e) => e.type === 'ad') ? 'ad' : entries.every((e) => e.type === 'bill') ? 'money' : 'note';
  if (kind === 'said' || kind === 'claude') return 'note';
  return kind; // link, issue, pull
}

const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const NAMES = { post: ['you posted', 'you posted'], release: ['a release', 'releases'], extension: ['a new version', 'new versions'], deploy: ['a deploy', 'deploys'], mention: ['a mention', 'mentions'], ad: ['an ad started', 'ads started'] };
const said = ({ type, n }) => (type === 'post' && n > 1 ? `you posted ${n} times` : n === 1 ? NAMES[type][0] : `${n} ${NAMES[type][1]}`);
const list = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]);

// "Same day: you posted and 2 deploys. Day before: a release" — what went out around a change.
// It says when, never that one caused the other.
export function aroundText(went) {
  const around = went || [];
  return [['Same day', false], ['Day before', true]]
    .map(([name, before]) => [name, around.filter((x) => Boolean(x.before) === before).map(said)])
    .filter(([, parts]) => parts.length).map(([name, parts]) => `${name}: ${list(parts)}`).join('. ');
}

// "60 visits that day and the next, usually 24" — what followed a post or a release.
export function afterText(after) {
  if (!after) return '';
  return `${num(after.value)} ${after.value === 1 ? after.label.replace(/s$/, '') : after.label} that day${after.days > 1 ? ' and the next' : ''}, usually ${after.usual > 0 && after.usual < 1 ? 'less than 1' : num(after.usual >= 10 ? Math.round(after.usual) : after.usual)}`;
}
