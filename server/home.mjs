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

// Sources people can connect to a product.
const CONNECTIONS = [
  [
    ['Analytics &amp; search', [['analytics', 'Google Analytics 4'], ['search', 'Search Console'], ['plausible', 'Plausible'], ['posthog', 'PostHog'], ['cloudflare', 'Cloudflare Web Analytics'], ['bing', 'Bing Webmaster Tools']]],
    ['GitHub', [['github', 'GitHub']]],
  ],
  [
    ['Hosting', [['vercel', 'Vercel'], ['netlify', 'Netlify'], ['cloudflarepages', 'Cloudflare Pages'], ['fly', 'Fly.io'], ['firebase', 'Firebase App Hosting']]],
    ['Payments', [['stripe', 'Stripe'], ['dodo', 'Dodo Payments'], ['polar', 'Polar'], ['paddle', 'Paddle']]],
    ['Databases', [['postgres', 'PostgreSQL'], ['mysql', 'MySQL'], ['cloudflare', 'Cloudflare D1']]],
  ],
  [
    ['Store listings', [['extensions', 'Chrome Web Store'], ['appstore', 'App Store']]],
    ['Apps', [['appstore', 'App Store Connect']]],
    ['Mentions', [['reddit', 'Reddit'], ['hn', 'Hacker News'], ['producthunt', 'Product Hunt']]],
  ],
];

export function mark(key) {
  const logo = HOME_LOGOS[key] || `<svg viewBox="0 0 24 24">${BRAND_MARKS[key]}</svg>`;
  return `<span class="lg" aria-hidden="true">${logo}</span>`;
}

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
section { padding: 128px 0 0; }
.kicker { margin: 0 0 12px; font: 600 13px var(--font); color: var(--muted); letter-spacing: .055em; text-transform: uppercase; }
h2.title { font-size: clamp(28px, 3.2vw, 38px); font-weight: 700; letter-spacing: -0.03em; margin: 0 0 14px; }
p.sub { color: var(--muted); margin: 0 0 40px; max-width: 36em; font-size: 17px; line-height: 1.6; }
section[id] { scroll-margin-top: 76px; }
.showcase { padding: 0 0 64px; }
.lg { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9px; background: #fff; color: #121211; }
.lg svg { width: 18px; height: 18px; }
${FEED_CSS}

/* Integrations and the example questions. */
.srcs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 26px; border-top: 1px solid var(--line); padding-top: 24px; }
.srcs ul + h3 { margin-top: 24px; }
.srcs h3 { margin: 0 0 12px; font-size: 15px; color: var(--muted); font-weight: 500; }
.srcs ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; font-size: 15.5px; font-weight: 500; color: var(--text); }
.srcs li { display: flex; align-items: center; gap: 10px; }
.srcs .lg { border: 1px solid var(--line); }
.follow-up { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 48px; }
.follow-up > div { display: flex; flex-direction: column; }
.follow-up h3 { margin: 0; font-size: 21px; }
.follow-up p { margin: 8px 0 24px; color: var(--text-2); }
.query { display: grid; align-content: center; gap: 16px; margin-top: auto; padding: 24px; min-height: 200px; background: var(--ink); border-radius: 16px; }
.query p { margin: 0; display: flex; gap: 10px; align-items: center; color: var(--ink-text); line-height: 1.45; }
.query > span { display: flex; align-items: center; gap: 10px; color: var(--paper); font-weight: 600; }
.query b { font: 700 24px/1 var(--font); font-variant-numeric: tabular-nums; }
.query p:first-of-type b { color: var(--accent-hi); }
.query p::after { content: ""; width: 18%; height: 10px; border-radius: 3px; background: #57746f; order: -1; }
.query p:first-of-type::after { width: 46.5%; background: var(--accent-hi); }
.referrals p::after { width: 27%; }
.attribution { color: var(--muted); font-size: 15px; margin: 24px 0 0; }
.attribution strong { color: var(--text); }
.attribution a { color: var(--accent-text); }

/* How it works: headline left, three numbered steps right on one rail; no cards. */
.how { display: grid; grid-template-columns: minmax(0, .85fr) minmax(0, 1.15fr); gap: 32px 72px; align-items: start; }
.how p.sub { margin-bottom: 0; }
.steps { list-style: none; margin: 0; padding: 0; counter-reset: s; position: relative; }
.steps li:not(:last-child)::after { content: ""; position: absolute; left: 21px; top: 44px; bottom: 0; width: 2px; background: var(--line); }
.steps li { position: relative; display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 0 20px; padding-bottom: 32px; }
.steps li:last-child { padding-bottom: 0; }
.steps li::before { counter-increment: s; content: counter(s); position: relative; display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: var(--surface); border: 2px solid var(--line); color: var(--text); font: 700 18px var(--font); }
.steps li:last-child::before { background: var(--ink); border-color: var(--ink); color: var(--paper); }
.steps h3 { margin: 9px 0 4px; font-size: 19px; }
.steps p { margin: 0; color: var(--muted); font-size: 15.5px; max-width: 32em; }
/* Follow-up questions on the sample feed. */
section.soft { margin-top: 128px; padding: 96px 0; background: var(--surface); border-block: 1px solid var(--line); }
/* FAQ: one centred column; each question opens in place (no script). */
.faq-wrap { max-width: 760px; }
.faq-head { text-align: center; margin-bottom: 32px; }
.faq-head h2.title { margin: 0; }
.faq-more { text-align: center; }
.faq { border-top: 1px solid var(--line); }
.faq details { border-bottom: 1px solid var(--line); }
.faq summary { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 18px 0; font-weight: 600; font-size: 17px; color: var(--text); cursor: pointer; list-style: none; }
.faq summary::-webkit-details-marker { display: none; }
.faq summary::after { content: "+"; flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--line); color: var(--muted); font: 500 18px/1 var(--font); transition: transform .2s, background .2s, color .2s; }
.faq summary:hover::after { color: var(--text); border-color: var(--muted); }
.faq details[open] summary::after { transform: rotate(45deg); background: var(--ink); border-color: var(--ink); color: var(--paper); }
.faq details p { margin: -6px 0 0; padding: 0 44px 20px 0; color: var(--muted); font-size: 15.5px; max-width: 40em; }
.faq-more { margin: 20px 0 0; color: var(--muted); font-size: 15px; } .faq-more a { color: var(--link); font-weight: 600; }

.final { position: relative; overflow: hidden; display: grid; justify-items: center; text-align: center; background: var(--ink); color: #F6F7F9; border-radius: 28px; padding: 56px 44px; }
.final > * { position: relative; z-index: 1; }
.final h2 { font-size: clamp(30px, 4vw, 44px); font-weight: 700; letter-spacing: -0.035em; margin: 16px 0 10px; }
.final h2 + .ctas { margin-top: 20px; }
.final p { color: var(--ink-text); margin: 0 auto 24px; max-width: 30em; }
.final .fine { margin: 14px auto 0; font-size: 14px; } .final .fine a { color: #F6F7F9; } .final .ctas { justify-content: center; } .final svg.owl { margin: 0 auto; }

footer { margin-top: 96px; padding: 48px 0 56px; border-top: 1px solid var(--line); color: var(--muted); font-size: 14px; }
footer .wrap { display: grid; grid-template-columns: minmax(0, 1.4fr) repeat(3, minmax(0, 1fr)); gap: 32px; align-items: start; }
.foot-brand { display: flex; gap: 12px; align-items: flex-start; }
.foot-brand p { margin: 0; } .foot-brand .foot-why { margin-top: 6px; max-width: 30em; font-size: 13px; } .foot-brand .word { font-size: 22px; color: var(--text); }
.foot-col h2 { margin: 0 0 12px; font: 600 14px var(--font); letter-spacing: 0; color: var(--text); }
.foot-col ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 9px; }
.foot-col a { color: var(--muted); text-decoration: none; } .foot-col a:hover { color: var(--text); }
@media (prefers-color-scheme: dark) {
  .final, .query { border: 1px solid var(--ink-line); }
  .steps li:last-child::before { border-color: #3A3C45; }
  /* Ink owls would vanish on dark cards: draw them light. */
  .foot-brand svg.owl path:first-child { fill: #F6F7F9; }
  .foot-brand svg.owl .eyes > circle { fill: var(--ink); }
}

@media (max-width: 900px) {
  .how, .follow-up { grid-template-columns: minmax(0, 1fr); }
  footer .wrap { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .foot-brand { grid-column: 1 / -1; }
  nav.links a:not(.keep) { display: none; }
  .top .wrap { gap: 16px; }
}
@media (max-width: 720px) {
  .srcs { grid-template-columns: 1fr; }
  .srcs ul { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
}
@media (max-width: 540px) {
  .wrap { padding-inline: 16px; }
  .final { padding: 28px 16px; }
  section { padding-top: 72px; }
  section.soft { margin-top: 72px; padding-block: 56px; }
  .query { padding: 16px; font-size: 14px; }
  .query p:first-of-type::after { width: 32%; }
  .query p::after { width: 12.4%; }
  .srcs ul { font-size: 14px; }
  .srcs li { gap: 6px; }

  .steps li { column-gap: 12px; }
}
@media (max-width: 380px) {
  nav.links .keep { display: none; }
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

  <section id="how"><div class="wrap how">
    <div><p class="kicker">How it works</p><h2 class="title">Build a feed for each product.</h2>
      <p class="sub">Kauzl checks your connected accounts for updates. Catch up on the web or in the iPhone app.</p>
    </div>
    <ol class="steps">
      <li><div><h3>Connect your accounts</h3><p>Open Account → Connections to link your services. In Sites &amp; products, choose the repository, hosting project and analytics property for each product.</p></div></li>
      <li><div><h3>Catch up on what changed</h3><p>Home shows updates across your products. Select Hosting to check deploys and server warnings, or Social to read posts and mentions.</p></div></li>
      <li><div><h3>See what followed a post</h3><p>Share a launch on Reddit. Kauzl compares visits on launch day and the day after with what you usually get.</p></div></li>
    </ol>
  </div></section>

  <section id="features" class="soft"><div class="wrap">
    <p class="kicker">Inside the Orbit Notes example</p>
    <h2 class="title">Did the traffic turn into sign-ups?</h2>
    <p class="sub">Orbit Notes usually gets 160 visits a day. On launch day it got 420. Here’s how you could investigate that spike.</p>
    <div class="follow-up">
      <div><h3>Find the source of the spike</h3>
        <p>Open the traffic update and scroll through the launch day numbers. Reddit sent 268 of the 420 visits, mostly to the new templates page.</p>
        <div class="query referrals">
          <span>${mark('analytics')} Launch day visits</span>
          <p><b>268</b> from Reddit</p>
          <p><b>152</b> from other sources</p>
        </div>
      </div>
      <div><h3>Check your own database</h3>
        <p>Save a read-only SQL query that counts sign-ups by campaign. Run it on demand or schedule it daily to track results in Trends.</p>
        <div class="query">
          <span>${mark('postgres')} Daily sign-ups</span>
          <p><b>31</b> on launch day</p>
          <p><b>12</b> on a typical day</p>
        </div>
      </div>
    </div>
    <p class="attribution"><strong>19 of those 31 sign-ups came through the Reddit post.</strong> Orbit Notes shared a ${tools ? '<a href="/tools/utm-builder/">tagged link</a>' : 'tagged link'} and saved the campaign with each new account.</p>
  </div></section>

  <section id="connects"><div class="wrap">
    <p class="kicker">Connections</p><h2 class="title">Connect the accounts behind each product.</h2>
    <p class="sub">Add a database for custom metrics, or use Reddit cycles to follow your posts. Here are some of the sources in Account → Connections.</p>
    <div class="srcs">
      ${CONNECTIONS.map(column => `<div>${column.map(([group, items]) => `
        <h3>${group}</h3>
        <ul>${items.map(([key, name]) => `<li>${mark(key)}${name}</li>`).join('')}</ul>`).join('')}
      </div>`).join('')}
    </div>
  </div></section>

  <section id="faq"><div class="wrap faq-wrap">
    <div class="faq-head"><p class="kicker">FAQ</p><h2 class="title">Questions, answered</h2></div>
    <div><div class="faq">
      ${FAQ.map(([q, a], i) => `<details${i ? '' : ' open'}><summary>${q}</summary><p>${a}</p></details>`).join('\n      ')}
    </div>
    <p class="faq-more"><a href="/tour/">Explore the full product tour →</a></p></div>
  </div></section>

  <section id="early-access"><div class="wrap">
    <div class="final">
      <div>${owl(56, { variant: 'paper' })}
        <h2>Build your product’s feed.</h2>
        <div class="ctas">
          <a class="btn accent" href="${enter}">Open web app</a>
          <a class="btn ghost" href="${phone}">Open phone view</a>
        </div>
        <p class="fine">${signedIn ? 'Sign in' : '<a href="/login">Sign in</a>'} with the same account on the web and in the iPhone app to see the same feed.</p>
      </div>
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
