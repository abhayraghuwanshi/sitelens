// The public guides at kauzl.com/docs: a list, and one page each, from the same words the app
// shows beside a connection (shared/sitelens/docs.js). HTML and CSS, no script of their own,
// in the home page's look.

import { DOCS, DOC_GROUPS, docUrl, pieces, samplePoints } from '../shared/sitelens/docs.js';
import { curve } from '../shared/sitelens/graph.js';
import { FAVICON, SITE_CSS, mark, owl } from './home.mjs';
import { escapeHtml as esc } from './pages.mjs';

// The guides with no service's logo, drawn like the app's own icons.
const ICONS = {
  sparkles: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 1 1 8 0v4',
  database: 'M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
};
const logo = (doc) => (doc.brand ? mark(doc.brand)
  : `<span class="lg own" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${ICONS[doc.icon]}"/></svg></span>`);
const words = (text) => pieces(text).map((p) => (p.code ? `<code>${esc(p.text)}</code>` : esc(p.text))).join('');
const path = (doc) => `/docs/${doc.slug}`;

// Where a request for a guide belongs: its address, '/docs', or '' when there's no such guide.
export function docPath(pathname) {
  const name = pathname.replace(/^\/docs\/?/, '').replace(/\/$/, '');
  if (!name) return '/docs';
  const doc = DOCS.find((d) => d.slug === name) || DOCS.find((d) => d.key === name);
  return doc ? path(doc) : '';
}

const CSS = `${SITE_CSS}
.lg { display: inline-grid; place-items: center; flex: none; width: 32px; height: 32px; border-radius: 9px; background: #fff; color: #121211; border: 1px solid var(--line); }
.lg svg { width: 18px; height: 18px; }
.lg.own { background: var(--sunk); color: var(--accent-text); }
.lg.own svg { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
code { padding: 1px 6px; border-radius: 6px; background: var(--sunk); font-size: .88em; overflow-wrap: anywhere; }

.head { background: var(--ink); color: var(--paper); }
.head .wrap { display: flex; align-items: center; justify-content: space-between; gap: 32px; padding-block: 56px; }
.head h1 { margin: 0 0 12px; font-size: clamp(36px, 5vw, 56px); font-weight: 700; letter-spacing: -.03em; }
.head h1 span { color: var(--accent-hi); }
.head p { max-width: 34em; margin: 0; color: var(--ink-text); font-size: 18px; line-height: 1.5; }
.groups { display: grid; gap: 48px; padding-block: 48px 0; }
.groups h2 { margin: 0 0 16px; font-size: 20px; font-weight: 650; }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.cards a { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px 14px; height: 100%; align-content: start; padding: 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--surface); text-decoration: none; transition: border-color .16s; }
.cards a:hover { border-color: var(--accent); }
.cards .lg { grid-row: span 2; }
.cards b { padding: 5px 0 2px; font-weight: 600; line-height: 1.4; }
.cards p { margin: 0; color: var(--text-2); font-size: 15px; line-height: 1.5; }

.guide { display: grid; grid-template-columns: 232px minmax(0, 720px); gap: 64px; align-items: start; padding-block: 40px 0; }
.guide > nav { margin-left: -10px; position: sticky; top: 88px; display: grid; gap: 22px; max-height: calc(100vh - 112px); overflow-y: auto; font-size: 14px; }
.guide > nav h2 { margin: 0 0 6px 10px; color: var(--muted); font-size: 13px; font-weight: 500; letter-spacing: 0; }
.guide > nav ul { display: grid; gap: 1px; margin: 0; padding: 0; list-style: none; }
.guide > nav a { display: block; padding: 5px 10px; border-radius: 8px; color: var(--text-2); line-height: 1.4; text-decoration: none; }
.guide > nav a:hover { background: var(--sunk); color: var(--text); }
.guide > nav a[aria-current] { background: var(--sunk); color: var(--text); font-weight: 600; }
.crumb { margin: 0 0 20px; font-size: 14px; } .crumb a { color: var(--muted); text-decoration: none; } .crumb a:hover { color: var(--text); }
article > header { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 18px; align-items: center; }
article > header .lg { width: 52px; height: 52px; border-radius: 14px; } article > header .lg svg { width: 28px; height: 28px; }
article h1 { margin: 0; font-size: clamp(30px, 4vw, 42px); font-weight: 700; letter-spacing: -.03em; text-wrap: balance; }
article .intro { margin: 18px 0 0; color: var(--text-2); font-size: 18px; line-height: 1.55; }
article h2 { margin: 48px 0 16px; font-size: 24px; font-weight: 650; scroll-margin-top: 88px; }
article h3 { margin: 28px 0 4px; font-size: 18px; } article h3 + p { margin: 0 0 14px; color: var(--muted); }
.get { display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 24px 32px; align-items: start; }
.get ul { display: grid; gap: 10px; margin: 0; padding: 0; list-style: none; }
.get li { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 10px; }
.get li svg { width: 16px; height: 16px; margin-top: 5px; fill: none; stroke: var(--accent); stroke-width: 2.4; }
figure { display: grid; gap: 8px; margin: 0; } figcaption { color: var(--muted); font-size: 14px; }
.post { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px 14px; padding: 16px 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--surface); overflow: hidden; }
.post p { margin: 2px 0 0; color: var(--text-2); font-size: 15px; line-height: 1.45; }
.post > svg { grid-column: 1 / -1; width: calc(100% + 36px); height: 60px; margin: 8px -18px -16px; }
.post .line { fill: none; stroke: var(--accent); stroke-width: 2; vector-effect: non-scaling-stroke; } .post .area { fill: var(--accent); opacity: .12; }
ol.do { display: grid; gap: 18px; margin: 0; padding: 0; list-style: none; counter-reset: n; }
ol.do li { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 0 14px; counter-increment: n; }
ol.do li::before { content: counter(n); display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: var(--sunk); color: var(--accent-text); font-size: 14px; font-weight: 700; }
ol.do b { line-height: 28px; font-weight: 600; } ol.do p { margin: 0; color: var(--text-2); } ol.do a { display: inline-block; margin-top: 4px; color: var(--accent-text); }
dl { display: grid; gap: 18px; margin: 0; } dt { font-weight: 600; } dd { margin: 2px 0 0; color: var(--text-2); overflow-wrap: anywhere; }
details { margin-top: 20px; } summary { cursor: pointer; font-weight: 600; } details p { color: var(--text-2); }
pre { margin: 0; padding: 16px; border-radius: 12px; background: var(--ink); color: var(--paper); font-size: 13px; line-height: 1.6; overflow-x: auto; } pre code { padding: 0; background: none; }
.go { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: 48px; } .go > a:not(.btn) { color: var(--accent-text); }
.answers { margin-top: 36px; }
.next { display: flex; justify-content: space-between; gap: 20px; margin-top: 56px; padding-top: 24px; border-top: 1px solid var(--line); }
.next a { display: grid; color: var(--text); font-weight: 600; text-decoration: none; } .next a:last-child:not(:first-child) { text-align: right; } .next a:hover { color: var(--accent-text); } .next span { color: var(--muted); font-size: 14px; font-weight: 400; }
footer { margin-top: 96px; padding: 32px 0 48px; border-top: 1px solid var(--line); color: var(--muted); font-size: 14px; }
footer .wrap { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px; } footer a { color: var(--muted); text-decoration: none; } footer a:hover { color: var(--text); }
@media (prefers-color-scheme: dark) { footer svg.owl path:first-child { fill: #F6F7F9; } footer svg.owl .eyes > circle { fill: var(--ink); } }
@media (max-width: 900px) { .guide { grid-template-columns: minmax(0, 720px); padding-top: 28px; } .guide > nav { display: none; } nav.links a:not(.keep) { display: none; } .top .wrap { gap: 16px; } }
@media (max-width: 540px) { .wrap { padding-inline: 16px; } .head .wrap { padding-block: 36px; } .head svg.owl { display: none; } .cards { grid-template-columns: minmax(0, 1fr); } article h2 { margin-top: 40px; } }
@media (max-width: 380px) { nav.links .tools { display: none; } }
`;

function page({ at, title, description, ld, body, signedIn, tools, ga = '', v = '', index = true }) {
  const q = v ? `?v=${encodeURIComponent(v)}` : '';
  const url = `https://kauzl.com${at}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${index ? `<link rel="canonical" href="${url}">` : '<meta name="robots" content="noindex">'}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="article">
<meta property="og:url" content="${url}"><meta property="og:site_name" content="Kauzl"><meta property="og:image" content="https://kauzl.com/tools/assets/og.png">
<meta name="twitter:card" content="summary_large_image">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}
<meta name="theme-color" content="#121211">
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<link rel="preload" href="/fonts/google-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style></head>
<body data-page="docs:">
<header class="top"><div class="wrap">
  <a class="brand" href="/home" aria-label="Kauzl home">${owl(30, { variant: 'paper' })}<span class="word">kauzl</span></a>
  <nav class="links" aria-label="Kauzl"><a href="/home">Home</a><a class="keep" href="/docs"${at === '/docs' ? ' aria-current="page"' : ''}>Docs</a>${tools ? '<a class="keep tools" href="/tools/">Free tools</a><a href="/guides/">Blog</a>' : ''}</nav>
  <a class="btn ghost small" href="${signedIn ? '/' : '/start'}">Open Kauzl</a>
</div></header>
<main>
${body}
</main>
<footer><div class="wrap">${owl(28)}<span>Kauzl</span><a href="/home">Home</a><a href="/docs">Docs</a><a href="/privacy">Privacy policy</a><a href="/terms">Terms of service</a><a href="mailto:hello@kauzl.com">hello@kauzl.com</a></div></footer>
${tools ? `<script type="module" src="/tools/assets/site.js${q}"></script>` : ''}
${tools && /^(GTM|G)-[A-Z0-9]+$/.test(ga) ? `<script defer src="/tools/assets/ga.js${q}" data-ga="${ga}"></script>` : ''}
</body></html>`;
}

const grouped = DOC_GROUPS.map((group) => ({ group, docs: DOCS.filter((d) => d.group === group) }));

export function docsIndexPage({ missing = false, ...site } = {}) {
  return page({
    ...site,
    at: '/docs',
    index: !missing,
    title: missing ? 'No such guide · Kauzl' : 'Kauzl docs · How it works, and how to connect everything',
    description: 'Short guides to Kauzl: how the feed works, how to connect Google Analytics, GitHub, Vercel, Cloudflare, your database and more, and what Kauzl can see.',
    body: `<div class="head"><div class="wrap"><div>
<h1>${missing ? 'That guide isn’t here.' : 'Learn Kauzl, <span>one thing at a time.</span>'}</h1>
<p>${missing ? 'It may have moved. These are all of them.' : 'How to connect each tool you use, what shows up in your feed once you do, and what Kauzl can and can’t see.'}</p>
</div>${owl(120, { variant: 'paper' })}</div></div>
<div class="wrap groups">${grouped.map(({ group, docs }) => `
<div><h2>${esc(group)}</h2><ul class="cards">${docs.map((d) => `<li><a href="${path(d)}">${logo(d)}<b>${esc(d.title)}</b><p>${esc(d.intro)}</p></a></li>`).join('')}</ul></div>`).join('')}
</div>`,
  });
}

const steps = (items) => `<ol class="do">${items.map((s) => `<li><div><b>${esc(s.title)}</b>${s.body ? `<p>${words(s.body)}</p>` : ''}${s.href ? `<a href="${esc(s.href)}" target="_blank" rel="noopener">${esc(s.cta || 'Open')} ↗</a>` : ''}</div></li>`).join('')}</ol>`;
const said = (items) => `<dl>${items.map((n) => `<div><dt>${esc(n.title)}</dt><dd>${words(n.text)}</dd></div>`).join('')}</dl>`;

const W = 300, H = 64;
function sample(doc) {
  const { title, text, line } = doc.sample;
  const points = line && samplePoints(line, W, H);
  const graph = points ? `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path class="area" d="${curve(points)}L${points.at(-1)[0]} ${H}L${points[0][0]} ${H}Z"/><path class="line" d="${curve(points)}"/></svg>` : '';
  return `<figure><figcaption>An example from your feed</figcaption><div class="post">${logo(doc)}<div><b>${esc(title)}</b><p>${esc(text)}</p></div>${graph}</div></figure>`;
}

// at: '/docs/<slug>', as docPath gives it.
export function docPage(at, site = {}) {
  const doc = DOCS.find((d) => path(d) === at);
  const i = DOCS.indexOf(doc);
  const near = [DOCS[i - 1], DOCS[i + 1]];
  const setup = Boolean(doc.ways);
  const title = setup ? `Connect ${doc.title} to Kauzl` : doc.title;
  // The address after # survives the redirect from /start, so this lands on the same page either way.
  const open = `${site.signedIn ? '/' : '/start'}${setup ? `#/account?tab=integrations&i=${doc.key}` : doc.go?.href || '#/'}`;
  const part = (name, html) => `<h2>${name}</h2>${html}`;
  return page({
    ...site,
    at,
    title: `${title} · Kauzl docs`,
    description: doc.intro,
    ld: [
      { '@context': 'https://schema.org', '@type': 'TechArticle', headline: title, description: doc.intro, url: docUrl(doc), inLanguage: 'en', publisher: { '@type': 'Organization', name: 'Kauzl', url: 'https://kauzl.com/' } },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Docs', item: 'https://kauzl.com/docs' }, { '@type': 'ListItem', position: 2, name: doc.title, item: docUrl(doc) }] },
    ],
    body: `<div class="wrap guide">
<nav aria-label="Guides">${grouped.map(({ group, docs }) => `<div><h2>${esc(group)}</h2><ul>${docs.map((d) => `<li><a href="${path(d)}"${d === doc ? ' aria-current="page"' : ''}>${esc(d.title)}</a></li>`).join('')}</ul></div>`).join('')}</nav>
<article>
<p class="crumb"><a href="/docs">← All guides</a></p>
<header>${logo(doc)}<h1>${esc(doc.title)}</h1></header>
<p class="intro">${esc(doc.intro)}</p>
${doc.gets ? part('What you get', `<div class="get"><ul>${doc.gets.map((t) => `<li><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-11"/></svg><span>${esc(t)}</span></li>`).join('')}</ul>${sample(doc)}</div>`) : ''}
${setup ? part('How to connect it', doc.ways.map((w) => `<h3>${esc(w.title)}</h3>${w.sub ? `<p>${esc(w.sub)}</p>` : ''}${steps(w.steps)}`).join('')) : ''}
${doc.steps ? `<h2>In short</h2>${steps(doc.steps)}` : ''}
${doc.code ? `<details><summary>${esc(doc.code.title)}</summary><p>${esc(doc.code.text)}</p><pre><code>${esc(doc.code.value)}</code></pre></details>` : ''}
${doc.sees ? part('What Kauzl can see', said(doc.sees)) : ''}
${doc.fixes ? part('If something’s wrong', said(doc.fixes)) : ''}
${doc.notes ? (setup || doc.steps ? part('Good to know', said(doc.notes)) : `<div class="answers">${said(doc.notes)}</div>`) : ''}
<div class="go"><a class="btn accent" href="${open}">${setup ? 'Connect it in Kauzl' : esc(doc.go?.label || 'Open Kauzl')}</a>${doc.more ? `<a href="${esc(doc.more.href)}">${esc(doc.more.label)} ↗</a>` : ''}</div>
<nav class="next" aria-label="More guides">${near.map((d, n) => (d ? `<a href="${path(d)}"><span>${n ? 'Next' : 'Before'}</span>${esc(d.title)}</a>` : '<i></i>')).join('')}</nav>
</article>
</div>`,
  });
}
