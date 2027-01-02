// The public home page of hosted Kauzl: what it is, and Open Kauzl.
// Served at / to visitors without a session (signed-in people get the app
// there) and at /home for everyone. HTML and CSS with no inline script; the
// owl's eye-tracking comes from the free tools' site.js when those are served
// (same origin), and the page works without it. Styled like the free tools
// (tools/assets/site.css): ink, the owl, dark feed and teal actions.

// Same drawing and class names as tools/assets/lib/owl.js, so the tools'
// site.js can move its eyes. Kept here because the server image ships without tools/.
const BODY = 'M11 26 L12 6 L25 15 Q32 13 39 15 L52 6 L53 26 Q56 34 56 38 Q56 58 32 58 Q8 58 8 38 Q8 34 11 26 Z';
export function owl(size = 64, { variant = 'ink', className = '' } = {}) {
  const body = variant === 'paper' ? '#F6F7F9' : '#121522';
  const white = variant === 'paper' ? '#121522' : '#FFFFFF';
  return `<svg class="owl ${className}" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><path d="${BODY}" fill="${body}"/><g class="eyes"><circle cx="22.5" cy="34" r="9.5" fill="${white}"/><circle cx="41.5" cy="34" r="9.5" fill="${white}"/><g class="pupils"><circle class="before" cx="22.5" cy="34" r="4.2" fill="none" stroke="#F5A524" stroke-width="2.6"/><circle cx="41.5" cy="34" r="5" fill="#F5A524"/></g></g><path d="M32 44 L28.8 47.6 L32 52 L35.2 47.6 Z" fill="#F5A524"/></svg>`;
}

export const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="15" fill="#121522"/><path d="M14 30 L15 9 L27 18 L37 18 L49 9 L50 30 L50 41 Q50 56 32 56 Q14 56 14 41 Z" fill="#F6F7F9"/><circle cx="25" cy="35" r="7" fill="#F5A524"/><circle cx="39" cy="35" r="7" fill="#F5A524"/></svg>')}`;

export const FONTS = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Host+Grotesk:wght@400;500;600;700&display=swap';

import { feedLine } from '../shared/sitelens/feed-line.js';
import { MODULES } from '../tools/course.mjs';
import { HOME_LOGOS } from './home-logos.mjs';
import { BRAND_MARKS } from '../shared/brand-marks.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { FEED_CSS, HOME_JS as FEED_JS, SAMPLE_FEED } from './home-feed.mjs';
import { FILM_CSS, FILM_JS, HOME_FILM } from './home-film.mjs';
export const HOME_JS = FILM_JS + FEED_JS;
const FEED_VERSION = createHash('sha256').update(HOME_JS).digest('hex').slice(0, 12);

const TITLE = 'Kauzl · One feed for all your products';
const DESCRIPTION = 'Connect your tools to Kauzl. Follow releases, hosting alerts, traffic changes and mentions in one feed on your phone or the web.';

// Shared by the visible FAQ and its structured data.
const FAQ = [
  ['What is Kauzl?', 'Kauzl is a news feed for your product. Connect the accounts you use to build, run and promote it. Kauzl pulls in new updates and groups them by product and day.'],
  ['Can I follow more than one product?', 'Yes. Home brings together updates from all your products. Open a product to read just its feed, or filter by source to catch up on hosting, social posts or analytics.'],
  ['Do I need Google Analytics?', 'No. Start with the tools you use. For traffic, Kauzl can read Google Analytics, Plausible, PostHog, Cloudflare or Vercel Web Analytics. You can also follow search clicks with Search Console.'],
  ['Do I need to add a tracking script?', 'No. Kauzl reads from your connected accounts. You choose which projects, sites and repositories belong to each product.'],
  ['Can I tell which visits came from a post?', 'Kauzl shows how visits changed after you posted. Check referral traffic to see where people came from, or share a tagged link to track visits from a specific post.'],
  ['Can I track numbers from my own database?', 'Yes. Save a read-only SQL query as a custom metric, then run it on demand or daily. You can track sign-ups, trial starts or another number your product records.'],
  ['Where can I read my feed?', 'Kauzl has a web app and an iPhone app. Sign in with the same account to see your products on both. You can also open the phone view in your mobile browser.'],
];

// What Kauzl is, for search engines and AI assistants (tools/seo-rules.mjs checks it).
const LD = JSON.stringify([
  { '@context': 'https://schema.org', '@type': 'Organization', name: 'Kauzl', url: 'https://kauzl.com/', logo: 'https://kauzl.com/tools/assets/og.png' },
  { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Kauzl', url: 'https://kauzl.com/' },
  { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Kauzl', applicationCategory: 'BusinessApplication', operatingSystem: 'Web, iOS',
    url: 'https://kauzl.com/', description: DESCRIPTION },
  { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
]).replace(/</g, '\\u003c');

// Sources people can connect to a product, in the order a launch meets them. `lines`: how many
// lines the group takes on a wide screen, so its thread can start level with it.
const CONNECTIONS = [
  ['Code', 1, [['github', 'GitHub']]],
  ['Hosting', 2, [['vercel', 'Vercel'], ['netlify', 'Netlify'], ['cloudflarepages', 'Cloudflare Pages'], ['fly', 'Fly.io'], ['firebase', 'Firebase App Hosting']]],
  ['Mentions', 1, [['reddit', 'Reddit'], ['hn', 'Hacker News'], ['producthunt', 'Product Hunt']]],
  ['Analytics &amp; search', 2, [['analytics', 'Google Analytics 4'], ['search', 'Search Console'], ['plausible', 'Plausible'], ['posthog', 'PostHog'], ['cloudflare', 'Cloudflare Web Analytics'], ['bing', 'Bing Webmaster Tools']]],
  ['Databases', 1, [['postgres', 'PostgreSQL'], ['mysql', 'MySQL'], ['cloudflare', 'Cloudflare D1']]],
  ['Payments', 1, [['stripe', 'Stripe'], ['dodo', 'Dodo Payments'], ['polar', 'Polar'], ['paddle', 'Paddle']]],
  ['Apps &amp; store listings', 1, [['extensions', 'Chrome Web Store'], ['appstore', 'App Store'], ['appstore', 'App Store Connect']]],
];

export function mark(key) {
  const logo = HOME_LOGOS[key] || `<svg viewBox="0 0 24 24">${BRAND_MARKS[key]}</svg>`;
  return `<span class="lg" aria-hidden="true">${logo}</span>`;
}

// Orbit Notes' two weeks up to launch day: the same made-up days as the sample feed and the film.
const LAUNCH = { days: [135, 164, 177, 153, 143, 195, 140, 165, 185, 175, 136, 150, 168, 420], usual: 160 };
const launchLine = feedLine(LAUNCH.days, { usual: LAUNCH.usual });

// The launch graph: grey for the usual days, green for the day that changed.
const LAUNCH_GRAPH = `<div class="climb" style="--usual:${launchLine.usual}%">
        <div class="drawn">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Orbit Notes visits on each of the last 14 days: ${LAUNCH.days.join(', ')}. Usually ${LAUNCH.usual}">
            <defs><linearGradient id="turn" gradientUnits="userSpaceOnUse" x1="0" x2="100" y1="0" y2="0"><stop offset=".92" stop-color="var(--then)"/><stop offset=".955" stop-color="var(--now)"/></linearGradient></defs>
            <path d="${launchLine.path}" stroke="url(#turn)" vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          <i class="dot"></i>
        </div>
        <p class="usual">Usually ${LAUNCH.usual} visits a day</p>
        <p class="posted">${mark('reddit')}<span>You posted on Reddit</span></p>
        <div class="peak">
          <p class="total"><b>420</b> <span>visits on launch day</span></p>
          <p class="part from"><b>268</b> from Reddit</p>
          <p class="part rest"><b>152</b> from other sources</p>
        </div>
      </div>`;

// A day's 31 sign-ups, drawn like the owl's eyes: a ring for before, filled for after.
const pips = (n, when = '') => `<div class="pips ${when}" aria-hidden="true">${'<i></i>'.repeat(n)}</div>`;

// The owl with its eyes shut. It keeps an empty .pupils group for the tools' site.js.
const asleep = (size) => owl(size).replace(/<g class="eyes">.*<\/g><\/g>/, '<g class="pupils"></g><path d="M15.5 35.5q7 6 14 0M34.5 35.5q7 6 14 0" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>');

// Both eyes still on "before": watching, with nothing to compare yet.
const watching = (size, options) => owl(size, options).replace(/<circle cx="41.5" cy="34" r="5" fill="#F5A524"\/>/, '<circle cx="41.5" cy="34" r="4.2" fill="none" stroke="#F5A524" stroke-width="2.6"/>');

// On a wide screen every group's thread runs into the same line.
const THREADS = (() => {
  const total = CONNECTIONS.reduce((sum, [, lines]) => sum + lines + 1, 0);
  let seen = 0;
  const d = CONNECTIONS.map(([, lines]) => {
    const y = +(100 * (seen + (lines + 1) / 2) / total).toFixed(2);
    seen += lines + 1;
    return `M0 ${y}C55 ${y} 45 50 100 50`;
  }).join('');
  return `<svg class="threads" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" vector-effect="non-scaling-stroke"/></svg>`;
})();

const FREE_TOOLS = [
  ['did-it-work', 'Did it work?'],
  ['utm-builder', 'UTM Builder'],
  ['ai-robots-txt-generator', 'AI robots.txt'],
];

// The app imports this same stylesheet through Vite. Serve its font subsets
// directly so the public page can use them before a visitor opens the app.
const fontSheet = import.meta.resolve('@fontsource-variable/google-sans');
export const HOME_FONTS = new Map();
// The page is in English, so only the scripts a name in it could need.
const fontFaces = readFileSync(new URL(fontSheet), 'utf8').match(/@font-face \{[^}]*\}/g).filter((face) => /google-sans-(latin|latin-ext)-wght/.test(face)).join('\n').replace(/\.\/files\/([\w-]+\.woff2)/g, (relative, name) => {
  const path = '/fonts/' + name;
  HOME_FONTS.set(path, readFileSync(new URL(relative, fontSheet)));
  return path;
});

// What every public page starts from: the font, colours, owl, buttons and header (docs-pages.mjs too).
export const SITE_CSS = `
${fontFaces}
/* Keep the masthead and the sample feed on the app's warm neutrals. */
:root { color-scheme: light; --ink: #121211; --ink-2: #1a1a19; --ink-line: #2d2d2a; --ink-text: #c3c2b7; --paper: #f0efec;
  --amber: #efbd72; --accent: #2fa596; --accent-hi: #7fd1c4; --before: #aaa99f;
  --bg: #f6f6f4; --surface: #fcfcfb; --sunk: #f0efec; --text: #0b0b0b; --text-2: #52514e; --muted: #62615d; --line: #e3e2dd; --link: var(--text); --accent-text: #0f766e;
  --font: "Google Sans Variable", "Google Sans", ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
@media (prefers-color-scheme: dark) { :root { color-scheme: dark; --bg: var(--ink); --surface: var(--ink-2); --sunk: #232321; --text: var(--paper); --text-2: var(--ink-text); --muted: #aaa99f; --line: var(--ink-line); --accent-text: var(--accent-hi); } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 var(--font); -webkit-font-smoothing: antialiased; }
a { color: var(--link); }
h1, h2 { font-family: var(--font); letter-spacing: -0.02em; line-height: 1.1; }
h3 { font-family: var(--font); font-weight: 600; letter-spacing: -0.01em; line-height: 1.3; }
.wrap { max-width: 1120px; margin: 0 auto; padding-inline: 24px; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

svg.owl { display: block; flex: none; overflow: visible; }
svg.owl .pupils { transition: transform .18s ease-out; }
svg.owl .eyes { transform-box: fill-box; transform-origin: center; animation: blink 7s infinite; }
@keyframes blink { 0%, 94%, 100% { transform: scaleY(1); } 95.5% { transform: scaleY(.08); } 97% { transform: scaleY(1); } }
@media (prefers-reduced-motion: reduce) { svg.owl .eyes { animation: none; } }

.btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 10px 18px; border-radius: 8px; font: 600 15px var(--font); text-decoration: none; border: 1px solid transparent; white-space: nowrap; transition: background .16s, border-color .16s, transform .16s; }
.btn.accent { background: var(--accent-hi); color: #06201c; }
.btn.accent:hover { background: #9de4d9; }
.btn.ghost { border-color: #484843; color: var(--paper); }
.btn.ghost:hover { border-color: var(--ink-text); background: var(--ink-2); }
.btn.small { min-height: 44px; padding: 8px 16px; font-size: 14px; }
@media (prefers-reduced-motion: no-preference) {
  .btn:hover { transform: translateY(-1px); }
  .btn:active { transform: translateY(1px); }
}

/* header */
.top { background: var(--ink); color: var(--paper); position: sticky; top: 0; z-index: 10; border-bottom: 1px solid var(--ink-line); }
.top .wrap { display: flex; align-items: center; gap: 24px; height: 64px; }
.brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: inherit; }
.word { font: 700 26px/1 var(--font); letter-spacing: -0.045em; }
nav.links { display: flex; gap: 22px; margin-left: auto; font-size: 15px; }
nav.links a { color: var(--ink-text); text-decoration: none; }
nav.links a:hover, nav.links a[aria-current] { color: #fff; }
`;

const CSS = `${SITE_CSS}
.hero, .showcase { background: var(--ink); color: var(--paper); }
.hero { padding-block: clamp(38px, 4vw, 60px) 36px; text-align: center; }
.hero h1 { margin: 0; font-size: clamp(46px, 6.8vw, 86px); font-weight: 700; line-height: 1.05; letter-spacing: -.032em; text-wrap: balance; }
.hero h1 span { color: var(--accent-hi); }
.lead { max-width: 34em; font-size: clamp(17px, 1.6vw, 20px); line-height: 1.45; color: var(--ink-text); margin: 20px auto 26px; text-wrap: balance; }
.ctas { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
.hero .ctas { align-items: center; gap: 24px; }
.demo-link { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; font-weight: 500; color: var(--paper); text-decoration: none; }
.demo-link:hover { color: var(--accent-hi); }
${FILM_CSS}
/* sections */
section { padding: 104px 0 0; }
h2.title { font-size: clamp(32px, 4.2vw, 52px); font-weight: 700; line-height: 1.06; letter-spacing: -0.035em; margin: 0 0 18px; text-wrap: balance; }
p.sub { color: var(--text-2); margin: 0; max-width: 34em; font-size: 17px; line-height: 1.55; }
section[id] { scroll-margin-top: 64px; }
.showcase { padding: 0 0 64px; }
.lg { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9px; background: #fff; color: #121211; }
.lg svg { width: 18px; height: 18px; }
${FEED_CSS}

/* Before and after, in every picture below: strong enough to read on the light page too. */
:root { --then: #85847b; --now: var(--accent-text); }
@media (prefers-color-scheme: dark) { :root { --then: var(--before); --now: var(--accent); } }

/* Launch day: one line from the left edge of the page up to the day it changed.
   The heading stands in the space above the usual days. */
.launch { overflow-x: clip; padding-bottom: 96px; }
.launch .stage { position: relative; }
.launch .say { position: relative; z-index: 1; }
.launch .say h2 { max-width: 12em; }
.launch .say p.sub { max-width: 29em; text-wrap: balance; }
.climb { position: relative; height: 420px; width: calc(50% + 214px); margin-top: -124px; }
.drawn { position: absolute; inset: 0; }
.drawn svg { display: block; width: 100%; height: 100%; overflow: visible; }
.drawn path { stroke-width: 4; }
.climb .dot { position: absolute; right: -9px; top: -9px; width: 18px; height: 18px; border-radius: 50%; background: var(--now); box-shadow: 0 0 0 7px color-mix(in srgb, var(--now) 20%, transparent); }
.climb::before { content: ""; position: absolute; inset: auto 0 var(--usual) 0; border-top: 1.5px dashed var(--then); opacity: .7; }
.climb::after { content: ""; position: absolute; inset: auto -999px 0 0; border-top: 1px solid var(--line); }
.climb p { margin: 0; }
.climb .usual { position: absolute; left: max(24px, calc(100% - 214px - 536px)); bottom: calc(var(--usual) - 58px); color: var(--muted); }
.climb .posted { position: absolute; right: 2.05%; bottom: 81.2%; transform: translateY(50%); padding-right: 24px; display: flex; align-items: center; gap: 10px; font-weight: 600; }
.climb .posted::after { content: ""; position: absolute; right: -8px; width: 16px; height: 16px; border-radius: 50%; border: 3.5px solid var(--now); background: var(--bg); }
.climb .posted .lg { border: 1px solid var(--line); }
/* Drawn to the graph's own scale: the two parts add up to the day's point. */
.peak { position: absolute; left: calc(100% + 28px); top: 0; bottom: 0; width: 284px; }
.peak p { position: absolute; left: 26px; line-height: 1.25; color: var(--text-2); }
.peak b { display: block; color: var(--text); font-weight: 700; line-height: 1; letter-spacing: -.035em; font-variant-numeric: tabular-nums; }
.peak .total { bottom: calc(100% + 4px); left: 0; display: flex; align-items: flex-end; gap: 14px; font-size: 18px; }
.peak .total span { width: 5em; padding-bottom: 10px; }
.peak .total b { font-size: 104px; letter-spacing: -.055em; color: var(--accent-text); }
.peak .part { left: 0; padding-left: 26px; display: flex; flex-direction: column; justify-content: center; font-size: 17px; }
.peak .part b { font-size: 40px; margin-bottom: 4px; }
.peak .part::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 9px; border: 2px solid var(--then); border-left: 0; }
.peak .from { bottom: 36.2%; top: 0; }
.peak .from::before { border-color: var(--now); }
.peak .rest { top: 63.8%; bottom: 0; margin-top: 7px; }

/* The answer, and how to get it. */
.answer { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr); gap: 32px 88px; margin-top: 88px; align-items: start; }
.answer .yes { margin: 0; font-size: clamp(26px, 2.9vw, 36px); font-weight: 600; line-height: 1.18; letter-spacing: -.028em; text-wrap: balance; }
.answer .yes b { color: var(--accent-text); font-weight: 700; }
.pips-row { display: grid; grid-template-columns: 12fr 19fr; gap: 0 20px; max-width: 600px; margin: 30px 0 22px; }
.pips-row p { margin: 10px 0 0; color: var(--muted); font-size: 15px; line-height: 1.35; }
.pips-row p.new { color: var(--text); font-weight: 600; }
.pips { display: flex; align-items: center; justify-content: space-between; }
.pips i { flex: none; width: clamp(8px, 1.1vw, 14px); aspect-ratio: 1; border-radius: 50%; border: clamp(1.5px, .17vw, 2.5px) solid var(--then); }
.pips.new i { background: var(--now); border-color: var(--now); }
.attribution { margin: 0; color: var(--text-2); max-width: 34em; }
.attribution strong { color: var(--text); }
.attribution a { color: var(--accent-text); }
.ways { display: grid; gap: 26px; }
.ways h3 { margin: 0 0 6px; font-size: 18px; }
.ways p { margin: 0; color: var(--text-2); font-size: 15.5px; }

/* How it works: an owl on a wire, before, during and after the launch. */
.how { overflow-x: clip; background: var(--surface); padding: 96px 0; border-block: 1px solid var(--line); }
.how-head { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, .85fr); gap: 16px 88px; align-items: end; }
.how-head h2.title { margin: 0; max-width: 10em; }
.steps { list-style: none; margin: 56px 0 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 48px; position: relative; }
.steps::before { content: ""; position: absolute; left: calc(50% - 50vw); width: 100vw; top: 116px; height: 4px; background: linear-gradient(90deg, var(--then) 62%, var(--now) 68%); }
.perch { position: relative; display: flex; align-items: flex-end; gap: 16px; height: 118px; }
.perch svg.owl { margin: 0 0 -10px -14px; }
.perch span { padding-bottom: 14px; color: var(--muted); font-weight: 500; }
.hung { position: relative; display: flex; gap: 12px; height: 84px; padding-top: 26px; }
.hung > * { position: relative; }
.hung > *::before { content: ""; position: absolute; left: 16px; bottom: 100%; height: 26px; border-left: 1.5px solid var(--then); }
.hung .lg { border: 1px solid var(--line); overflow: visible; }
.hung .tag { display: flex; align-items: center; gap: 10px; height: 32px; white-space: nowrap; font-weight: 600; font-size: 15px; }
.hung .tag.num { align-items: baseline; gap: 7px; font-weight: 500; color: var(--text-2); line-height: 1; padding-top: 4px; }
.hung .tag.num b { font-size: 30px; letter-spacing: -.035em; color: var(--accent-text); }
.hung .tag.num::before { border-color: var(--now); }
.steps h3 { margin: 6px 0 6px; font-size: 21px; }
.steps p { margin: 0; color: var(--text-2); font-size: 15.5px; }

/* Connections: every source's thread runs into one line. */
.connects { overflow-x: clip; }
.streams { display: grid; grid-template-columns: minmax(0, 728px) minmax(0, 1fr) 150px; margin-top: 36px; height: 460px; }
.groups { display: grid; grid-template-rows: var(--rows); }
.groups > div { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 16px; align-items: center; }
.groups h3 { margin: 0; color: var(--muted); font-size: 15px; font-weight: 400; letter-spacing: 0; line-height: 1.3; }
.streams ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px 20px; font-weight: 500; font-size: 15.5px; }
.streams li { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
.streams .lg { width: 26px; height: 26px; border-radius: 8px; border: 1px solid var(--line); }
.streams .lg svg { width: 15px; height: 15px; }
.threads { display: block; width: 100%; height: 100%; overflow: visible; }
.threads path { fill: none; stroke: var(--then); stroke-width: 1.5; }
.one { position: relative; }
.one::before { content: ""; position: absolute; left: 0; width: 100vw; top: calc(50% - 2px); height: 4px; background: var(--now); border-radius: 2px; }
.one p { position: absolute; margin: 0; left: 20px; bottom: calc(50% + 12px); font-size: 24px; font-weight: 700; letter-spacing: -.03em; white-space: nowrap; }

/* FAQ: the questions are points on a line. A ring is a question; it fills in once it's answered (no script). */
.faq-wrap { display: grid; grid-template-columns: minmax(0, .62fr) minmax(0, 1fr); gap: 32px 88px; align-items: start; }
.faq-head { position: sticky; top: 104px; }
.faq-more { margin: 0; } .faq-more a { color: var(--accent-text); font-weight: 600; }
.faq { --eye: 18px; }
.faq details { position: relative; }
.faq details:not(:last-child)::after { content: ""; position: absolute; left: calc(var(--eye) / 2 - 1.5px); top: calc(29px + var(--eye) / 2); bottom: calc(var(--eye) / 2 - 29px); width: 3px; background: var(--line); }
.faq summary { position: relative; z-index: 1; display: flex; align-items: center; gap: 22px; min-height: 58px; padding: 8px 0; font-weight: 600; font-size: 18px; line-height: 1.35; color: var(--text); cursor: pointer; list-style: none; }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::before { content: ""; box-sizing: border-box; flex: none; width: var(--eye); height: var(--eye); border-radius: 50%; border: 3.5px solid var(--then); background: var(--bg); transition: background .2s, border-color .2s, box-shadow .2s; }
.faq summary:hover::before { border-color: var(--now); }
.faq details[open] summary::before { background: var(--now); border-color: var(--now); box-shadow: 0 0 0 6px color-mix(in srgb, var(--now) 20%, var(--bg)); }
.faq summary::after { content: ""; flex: none; width: 8px; height: 8px; margin: -4px 4px 0 auto; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(45deg); transition: transform .2s; }
.faq details[open] summary::after { transform: translateY(4px) rotate(225deg); }
.faq details p { margin: 0; padding: 0 32px 18px calc(var(--eye) + 22px); color: var(--text-2); max-width: 40em; }

/* The last graph is an empty one: only the usual line, and room for the reader's own launch. */
.final { overflow-x: clip; margin-top: 104px; padding: 88px 0 80px; background: var(--ink); color: var(--paper); }
.final .wrap { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 48px; align-items: center; }
.final h2.title { max-width: 9em; margin-bottom: 28px; }
.final .ctas { justify-content: flex-start; }
.final .fine { margin: 20px 0 0; font-size: 14.5px; color: var(--ink-text); max-width: 32em; } .final .fine a { color: var(--paper); }
.empty-day { position: relative; height: 250px; }
.empty-day::before { content: ""; position: absolute; left: 0; width: 100vw; bottom: 64px; border-top: 2.5px dashed #6b6a62; }
.empty-day svg.owl { position: absolute; left: 24px; bottom: 54px; }
.empty-day p { position: absolute; margin: 0; left: 150px; bottom: 148px; white-space: nowrap; padding: 14px 20px; background: var(--ink-2); border: 1px solid var(--ink-line); border-radius: 20px 20px 20px 5px; font-size: 18px; line-height: 1.4; font-weight: 500; }
.empty-day .next { position: absolute; right: 60px; bottom: 54px; width: 22px; height: 22px; border-radius: 50%; background: var(--ink); border: 3px solid var(--accent-hi); }
.empty-day small { position: absolute; right: 71px; bottom: 20px; transform: translateX(50%); font-size: 14.5px; color: var(--ink-text); white-space: nowrap; }

/* The line draws itself as you scroll to it. */
@supports (animation-timeline: view()) {
  @media (prefers-reduced-motion: no-preference) {
    .drawn { animation: draw linear both; animation-timeline: view(); animation-range: entry 10% entry 75%; }
  }
}
@keyframes draw { from { clip-path: inset(-20px 100% -20px -20px); } to { clip-path: inset(-20px -20px -20px -20px); } }

/* Line breaks, focus and tap sizes. */
.nb { white-space: nowrap; }
.faq summary { text-wrap: balance; }
p { text-wrap: pretty; }
:focus-visible { outline-color: var(--focus, var(--accent-text)); }
.top, .hero, .showcase, .final { --focus: var(--accent-hi); }
.brand, nav.links a { min-height: 44px; }
nav.links a { display: inline-flex; align-items: center; justify-content: center; min-width: 44px; white-space: nowrap; }
.faq summary:focus-visible { outline-offset: -2px; border-radius: 8px; }
.faq-more a { display: inline-flex; align-items: center; min-height: 44px; }

@media (max-width: 1070px) {
  .climb { width: 62%; margin-top: 124px; height: 360px; }
  .faq-head { position: static; }
  .climb .usual { left: 24px; }
  .peak { width: 30vw; }
  .answer, .how-head, .faq-wrap { grid-template-columns: minmax(0, 1fr); }
  .streams { height: auto; grid-template-columns: minmax(0, 1fr); margin-top: 32px; }
  .groups { grid-template-rows: none; gap: 20px; }
  .threads { display: none; }
  .one { height: 92px; margin-top: 20px; }
  .one::before { left: 11px; width: 4px; height: 56px; top: 0; background: linear-gradient(var(--then), var(--now) 70%); }
  .one p { left: 0; bottom: 0; }
}
@media (max-width: 900px) {
  .launch { padding-bottom: 64px; }
  .climb { width: calc(100% - 168px); height: 290px; margin-top: 108px; }
  .climb .usual { left: 16px; bottom: calc(var(--usual) - 46px); font-size: 14px; }
  .climb .posted { font-size: 14px; gap: 8px; padding-right: 16px; }
  .climb .posted::after { width: 12px; height: 12px; right: -6px; border-width: 2.5px; }
  .climb .posted .lg { width: 26px; height: 26px; } .climb .posted .lg svg { width: 15px; height: 15px; }
  .climb .dot { width: 15px; height: 15px; right: -7px; top: -7px; }
  .drawn path { stroke-width: 3; }
  .peak { left: calc(100% + 20px); width: 140px; }
  .peak .total { display: block; font-size: 14.5px; } .peak .total b { font-size: 62px; } .peak .total span { display: block; width: auto; padding: 2px 0 6px; }
  .peak .part { font-size: 14.5px; padding-left: 20px; } .peak .part b { font-size: 30px; }
  .answer { margin-top: 48px; }
  .pips-row { gap: 0 14px; margin: 24px 0 18px; }
  .pips-row p { font-size: 14px; }
  .how { padding: 64px 0; }
  .steps { grid-template-columns: minmax(0, 1fr); gap: 32px; margin-top: 28px; }
  .steps::before { display: none; }
  .steps li { position: relative; }
  .steps li::before { content: ""; position: absolute; left: calc(50% - 50vw); width: 100vw; top: 76px; height: 3px; background: var(--then); }
  .steps li:last-child::before { background: var(--now); }
  .perch { height: 77px; gap: 12px; } .perch svg.owl { width: 72px; height: 72px; margin: 0 0 -7px -9px; } .perch span { padding-bottom: 10px; }
  .hung { height: 58px; padding-top: 16px; } .hung > *::before { height: 16px; }
  .steps h3 { font-size: 19px; margin-bottom: 4px; }
  .streams { margin-top: 26px; } .groups { gap: 16px; }
  .groups > div { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .groups h3 { font-size: 14px; }
  .streams ul { gap: 7px 14px; font-size: 14.5px; }
  .streams li { gap: 6px; }
  .streams .lg { width: 24px; height: 24px; }
  .one p { font-size: 20px; }
  .faq-wrap { gap: 20px; }
  .faq { --eye: 16px; } .faq summary { font-size: 16px; gap: 14px; min-height: 52px; }
  .faq details:not(:last-child)::after { top: 34px; bottom: -18px; }
  .faq details p { padding: 0 20px 14px 30px; font-size: 15.5px; }
  .final { margin-top: 72px; padding: 60px 0 40px; }
  .final .wrap { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .empty-day { height: 210px; }
  .empty-day::before { left: calc(50% - 50vw); }
  .empty-day svg.owl { left: -4px; width: 88px; height: 88px; bottom: 56px; }
  .empty-day p { left: 84px; bottom: 138px; font-size: 16px; padding: 11px 16px; }
  .empty-day .next { right: 44px; } .empty-day small { right: 55px; }
}

@media (max-width: 380px) {
  .climb { width: calc(100% - 156px); } .peak { width: 134px; }
  .climb .posted { font-size: 13px; gap: 6px; line-height: 1.3; }
  .climb .posted span:last-child { max-width: 5.6em; }
}

footer { padding: 56px 0; color: var(--muted); font-size: 14px; }
footer .wrap { display: grid; grid-template-columns: minmax(0, 1.4fr) repeat(3, minmax(0, 1fr)); gap: 32px; align-items: start; }
.foot-brand { display: flex; gap: 12px; align-items: flex-start; }
.foot-brand p { margin: 0; } .foot-brand .foot-why { margin-top: 6px; max-width: 30em; font-size: 13px; } .foot-brand .word { font-size: 22px; color: var(--text); }
.foot-col h2 { margin: 0 0 12px; font: 600 14px var(--font); letter-spacing: 0; color: var(--text); }
.foot-col ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; }
.foot-col a { color: var(--muted); text-decoration: none; } .foot-col a:hover { color: var(--text); }
@media (prefers-color-scheme: dark) {
  /* Ink owls would vanish on dark cards: draw them light. */
  .foot-brand svg.owl path:first-child, .how svg.owl path:first-child { fill: #F6F7F9; }
  .foot-brand svg.owl .eyes > circle, .how svg.owl .eyes > circle { fill: var(--ink); }
  .how svg.owl path[stroke] { stroke: var(--ink); }
  footer { border-top: 1px solid var(--line); }
}

@media (max-width: 900px) {
  footer .wrap { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .foot-brand { grid-column: 1 / -1; }
  .foot-col:first-of-type { grid-column: 1 / -1; }
  .foot-col:first-of-type ul { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 24px; }
  .foot-col ul { gap: 0; }
  .foot-col h2 { margin-bottom: 4px; }
  .foot-col a { display: flex; align-items: center; min-height: 44px; line-height: 1.35; }
  nav.links a:not(.keep) { display: none; }
  .top .wrap { gap: 16px; }
}
@media (max-width: 540px) {
  .wrap { padding-inline: 16px; }
  section { padding-top: 68px; }
  .top .wrap, nav.links { gap: 12px; }
  .top .btn { padding-inline: 12px; }
  footer { padding: 32px 0; }
}
@media (max-width: 380px) {
  nav.links a[href="/tools/"] { display: none; }
  .hero .ctas { gap: 12px; font-size: 14px; }
}
`;

// When tools are hosted here, link to them and use their script for the owl’s eyes.
export function homePage({ signedIn = false, tools = false, ga = '', v = '' } = {}) {
  const q = v ? `?v=${encodeURIComponent(v)}` : '';
  // No sign-in needed: /start opens Kauzl in this browser.
  const enter = signedIn ? '/' : '/start';
  const phone = signedIn ? '/phone' : '/start?view=phone';
  const toolsLink = (html) => (tools ? html : '');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<link rel="canonical" href="https://kauzl.com/">
<meta property="og:title" content="${TITLE}"><meta property="og:description" content="${DESCRIPTION}"><meta property="og:type" content="website">
<meta property="og:url" content="https://kauzl.com/"><meta property="og:site_name" content="Kauzl">
<meta property="og:image" content="https://kauzl.com/tools/assets/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="The Kauzl owl above a month of website traffic with one day highlighted.">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${LD}</script>
<meta name="theme-color" content="#121211">
<!-- Site ownership: Google Search Console and Bing Webmaster Tools -->
<meta name="google-site-verification" content="qnLsBOH7W_9FmBJnJ5bKtOJWl1kb0Xk0DHUlPoOr2cs">
<meta name="msvalidate.01" content="C64479D40ED0CEA5FE903AFE5EBF9C42">
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<link rel="preload" href="/fonts/google-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style></head>
<body data-page="home:">
<header class="top"><div class="wrap">
  <a class="brand" href="/home" aria-label="Kauzl home">${owl(30, { variant: 'paper' })}<span class="word">kauzl</span></a>
  <nav class="links" aria-label="Sections"><a href="#inside">Feed demo</a><a href="#how">How it works</a><a href="#connects">Connections</a><a class="keep" href="/docs">Docs</a>${toolsLink('<a class="keep" href="/tools/">Free tools</a><a href="/guides/">Blog</a>')}</nav>
  <a class="btn ghost small" href="${enter}">Open Kauzl</a>
</div></header>

<main>
  <div class="hero"><div class="wrap">
    <h1>Your products, <span>one feed.</span></h1>
    <p class="lead">Connect GitHub, your hosting provider, social accounts and analytics. See what shipped, what broke and how your numbers changed.</p>
    <div class="ctas">
      <a class="btn accent" href="${enter}">${signedIn ? 'Open my feed' : 'Build my feed'}</a>
      <a class="demo-link" href="#inside">Try the demo<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M8 2v12m-5-5 5 5 5-5"/></svg></a>
    </div>
    ${HOME_FILM}
  </div></div>

  <section id="inside" class="showcase" aria-label="Interactive feed demo"><div class="wrap">
    ${SAMPLE_FEED}
  </div></section>

  <section id="features" class="launch">
    <div class="stage">
      <div class="wrap say">
        <h2 class="title">Did the traffic turn into <span class="nb">sign-ups?</span></h2>
        <p class="sub">In the example above, Orbit Notes usually gets 160 visits a day. On launch day it got 420. Here’s how you could investigate that spike.</p>
      </div>
      ${LAUNCH_GRAPH}
    </div>
    <div class="wrap answer">
      <div>
        <p class="yes"><b>31 people signed up</b> that day. On a typical day it’s 12.</p>
        <div class="pips-row">
          <div>${pips(12)}<p>12, as usual</p></div>
          <div>${pips(19, 'new')}<p class="new">19 through the Reddit post</p></div>
        </div>
        <p class="attribution">Orbit Notes shared a ${tools ? '<a href="/tools/utm-builder/">tagged link</a>' : 'tagged link'} and saved the campaign with each new account, so it can tell them apart.</p>
      </div>
      <div class="ways">
        <div><h3>Find the source of the spike</h3><p>Open the traffic update and scroll through the launch day numbers. Reddit sent 268 of the 420 visits, mostly to the new templates page.</p></div>
        <div><h3>Check your own database</h3><p>Save a read-only SQL query that counts sign-ups by campaign. Run it on demand or schedule it daily to track results in Trends.</p></div>
      </div>
    </div>
  </section>

  <section id="how" class="how"><div class="wrap">
    <div class="how-head">
      <h2 class="title">Build a feed for each product.</h2>
      <p class="sub">How it works: Kauzl checks your connected accounts for updates. Catch up on the web or in the iPhone app.</p>
    </div>
    <ol class="steps">
      <li><div class="perch">${asleep(104)}<span>Before you launch</span></div>
        <div class="hung" aria-hidden="true">${mark('github')}${mark('fly')}${mark('analytics')}</div>
        <h3>Connect your accounts</h3><p>Open Account → Connections to link your services. In Sites &amp; products, choose the repository, hosting project and analytics property for each product.</p></li>
      <li><div class="perch">${watching(104)}<span>On launch day</span></div>
        <div class="hung"><span class="tag">${mark('reddit')}You posted on Reddit</span></div>
        <h3>Catch up on what changed</h3><p>Home shows updates across your products. Select Hosting to check deploys and server warnings, or Social to read posts and mentions.</p></li>
      <li><div class="perch">${owl(104)}<span>What followed</span></div>
        <div class="hung"><span class="tag num"><b>420</b> visits, usually 160</span></div>
        <h3>See what followed a post</h3><p>Share a launch on Reddit. Kauzl compares visits on launch day and the day after with what you usually get.</p></li>
    </ol>
  </div></section>

  <section id="connects" class="connects"><div class="wrap">
    <h2 class="title">Connect the accounts behind each product.</h2>
    <p class="sub">Add a database for custom metrics, or use Reddit cycles to follow your posts. Here are some of the sources in <span class="nb">Account → Connections.</span></p>
    <div class="streams" style="--rows:${CONNECTIONS.map(([, lines]) => `minmax(0,${lines + 1}fr)`).join(' ')}">
      <div class="groups">${CONNECTIONS.map(([group, , items]) => `
        <div><h3>${group}</h3><ul>${items.map(([key, name]) => `<li>${mark(key)}${name}</li>`).join('')}</ul></div>`).join('')}
      </div>
      ${THREADS}
      <div class="one"><p>One feed</p></div>
    </div>
  </div></section>

  <section id="faq"><div class="wrap faq-wrap">
    <div class="faq-head"><h2 class="title">Questions, answered</h2>
      <p class="faq-more"><a href="/tour/">Explore the full product tour →</a></p></div>
    <div class="faq">
      ${FAQ.map(([q, a], i) => `<details${i ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('\n      ')}
    </div>
  </div></section>

  <section id="early-access" class="final"><div class="wrap">
    <div>
      <h2 class="title">Build your product’s feed.</h2>
      <div class="ctas">
        <a class="btn accent" href="${enter}">Open web app</a>
        <a class="btn ghost" href="${phone}">Open phone view</a>
      </div>
      <p class="fine">${signedIn ? 'Sign in' : '<a href="/login">Sign in</a>'} with the same account on the web and in the iPhone app to see the same feed.</p>
    </div>
    <div class="empty-day">
      ${watching(124, { variant: 'paper' })}
      <p>Nothing here yet.<br>What are you launching?</p>
      <i class="next"></i><small>Your launch day</small>
    </div>
  </div></section>
</main>

<footer><div class="wrap">
  <div class="foot-brand">${owl(40)}<div><p class="word">kauzl</p><p>A news feed for your product.</p><p class="foot-why"><b>Why an owl</b> · <em>Kauz</em> is German for a small owl, and Kauzl sounds like “causal”. Its left eye is before you shipped, the right one after.</p></div></div>
  <nav class="foot-col" aria-label="Kauzl"><h2>Kauzl</h2><ul><li><a href="#inside">Try the demo</a></li><li><a href="#features">Traffic and sign-ups</a></li><li><a href="#how">How it works</a></li><li><a href="#faq">FAQ</a></li><li><a href="/docs">Docs</a></li><li><a href="${enter}">Open Kauzl</a></li><li><a href="/privacy">Privacy policy</a></li><li><a href="/terms">Terms of service</a></li></ul></nav>
${tools ? `  <nav class="foot-col" aria-label="Free tools"><h2>Free tools</h2><ul>${FREE_TOOLS.map(([slug, name]) => `<li><a href="/tools/${slug}/">${name}</a></li>`).join('')}<li><a href="/tools/">All tools →</a></li></ul></nav>
  <nav class="foot-col" aria-label="Blog"><h2>Blog</h2><ul>${MODULES.flatMap(m => m.lessons).slice(0, 4).map(post => `<li><a href="/guides/${post.slug}/">${post.name}</a></li>`).join('')}<li><a href="/guides/">All articles →</a></li></ul></nav>
` : ''}</div></footer>
<script src="/home.js?v=${FEED_VERSION}" defer></script>
${tools ? `<script type="module" src="/tools/assets/site.js${q}"></script>` : ''}
${tools && /^(GTM|G)-[A-Z0-9]+$/.test(ga) ? `<script defer src="/tools/assets/ga.js${q}" data-ga="${ga}"></script>` : ''}
</body></html>`;
}
