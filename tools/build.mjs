// Builds Kauzl's free tools and guides into static HTML: one page per tool
// (tools/pages) and per article (tools/guides), each with its own title,
// description, FAQ and structured data, plus indexes and one sitemap for the
// whole of kauzl.com. No framework and no server: the output in tools/dist can go on
// any static host (Vercel, Netlify, Cloudflare Pages, GitHub Pages, Fly).
//
//   node tools/build.mjs            -> tools/dist/tools/...
//   SITE=https://kauzl.com BASE=/tools node tools/build.mjs
//   npx serve tools/dist            -> http://localhost:3000/tools/

import { readdir, rm, mkdir, writeFile, cp } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { checkPage, checkGuide, checkSite, describe } from './seo-rules.mjs';
import { owl } from './assets/lib/owl.js';
import { MODULES, moduleOf } from './course.mjs';
import { DOCS, docUrl } from '../shared/sitelens/docs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// Asset URLs carry a hash of the assets folder, so a deploy never pairs new
// pages with a stylesheet or script the browser cached from the last one.
const ASSET_V = await (async function hashDir(dir, h = createHash('sha256')) {
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) await hashDir(f, h); else h.update(e.name).update(await readFile(f));
  }
  return h;
})(path.join(here, 'assets')).then((h) => h.digest('hex').slice(0, 10));
const SITE = (process.env.SITE || 'https://kauzl.com').replace(/\/$/, '');
const BASE = `/${(process.env.BASE ?? '/tools').replace(/^\/|\/$/g, '')}`.replace(/^\/$/, '');
const APP = process.env.APP_URL || 'https://kauzl.com';
// Google tag for these public pages: a Tag Manager (GTM-…) or GA4 (G-…) ID,
// from tools/site.config.json or GOOGLE_TAG_ID.
const CONFIG = JSON.parse(await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), 'site.config.json'), 'utf8').catch(() => '{}'));
const TAG = process.env.GOOGLE_TAG_ID || CONFIG.googleTagId || '';
const GA = /^(GTM|G)-[A-Z0-9]+$/.test(TAG) ? TAG : '';
const OUT = path.join(here, 'dist', BASE);
const GUIDES = '/guides';
const GOUT = path.join(here, 'dist', GUIDES);

// Order shown on the index page and in the footer.
const ORDER = [
  'utm-builder', 'did-it-work', 'ab-test-calculator', 'sample-size-calculator',
  'ai-robots-txt-generator', 'ai-crawler-log-analyzer', 'llms-txt-generator',
  'serp-preview', 'open-graph-preview', 'schema-generator',
];



// 24px line icons, drawn with currentColor (no emoji).
const ICON_PATHS = {
  'utm-builder': '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  'did-it-work': '<path d="M4 19h16"/><path d="M7 15v-3"/><path d="M11 15V9"/><path d="M15 15V6"/><path d="M19 15V4"/>',
  'ab-test-calculator': '<path d="M9 3h6"/><path d="M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/>',
  'sample-size-calculator': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M10 2h4"/>',
  'ai-robots-txt-generator': '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  'ai-crawler-log-analyzer': '<path d="M4 6h10"/><path d="M4 11h7"/><path d="M4 16h5"/><circle cx="16" cy="15" r="4"/><path d="M19 18l2.5 2.5"/>',
  'llms-txt-generator': '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h4"/>',
  'serp-preview': '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/><path d="M8 9h6"/><path d="M8 13h4"/>',
  'open-graph-preview': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/><circle cx="16" cy="8.5" r="1.5"/>',
  'schema-generator': '<path d="M8 4c-2 0-3 1-3 3v2c0 1.5-1 3-2 3 1 0 2 1.5 2 3v2c0 2 1 3 3 3"/><path d="M16 4c2 0 3 1 3 3v2c0 1.5 1 3 2 3-1 0-2 1.5-2 3v2c0 2-1 3-3 3"/>',
};
const icon = (slug) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[slug] || '<circle cx="12" cy="12" r="8"/>'}</svg>`;
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

const FAVICON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect x="2" y="2" width="60" height="60" rx="15" fill="#121522"/><path d="M14 30 L15 9 L27 18 L37 18 L49 9 L50 30 L50 41 Q50 56 32 56 Q14 56 14 41 Z" fill="#F6F7F9"/><circle cx="25" cy="35" r="7" fill="#F5A524"/><circle cx="39" cy="35" r="7" fill="#F5A524"/></svg>')}`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const strip = (html) => String(html).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const url = (slug) => `${SITE}${BASE}/${slug ? `${slug}/` : ''}`;
const href = (slug) => `${BASE}/${slug ? `${slug}/` : ''}`;
const gurl = (slug) => `${SITE}${GUIDES}/${slug ? `${slug}/` : ''}`;
const ghref = (slug) => `${GUIDES}/${slug ? `${slug}/` : ''}`;
const fmtDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const jsonLd = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

async function loadGuides() {
  const dir = path.join(here, 'guides');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.mjs'));
  const guides = await Promise.all(files.map(async (f) => ({ slug: f.replace(/\.mjs$/, ''), ...(await import(pathToFileURL(path.join(dir, f)))).default })));
  for (const g of guides) g.minutes = Math.max(3, Math.round(strip([g.body, ...(g.inShort || []), ...(g.faq || []).flat()].join(' ')).split(' ').length / 200));
  const bad = guides.map((g) => describe(`guides/${g.slug}`, checkGuide(g))).filter(Boolean);
  if (bad.length) throw new Error(`Guides break the GEO rules (tools/seo-rules.mjs, docs/seo-rules.md):\n${bad.join('\n')}`);
  return guides.sort((a, b) => b.published.localeCompare(a.published) || a.slug.localeCompare(b.slug));
}

async function loadPages() {
  const dir = path.join(here, 'pages');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.mjs'));
  const pages = await Promise.all(files.map(async (f) => ({ slug: f.replace(/\.mjs$/, ''), ...(await import(pathToFileURL(path.join(dir, f)))).default })));
  const rank = (p) => (ORDER.includes(p.slug) ? ORDER.indexOf(p.slug) : 99);
  return pages.sort((a, b) => rank(a) - rank(b));
}

let footer = '';

// Every page the build writes, so tools/seo-rules.mjs can check it (and the
// site as a whole) before the build counts as done.
const BUILT = [];
// The link preview image for every page (Reddit, X, LinkedIn, Slack).
const OG_IMAGE = `${SITE}${BASE}/assets/og.png`;
const OG_ALT = 'Kauzl, the analytics calendar: an owl over a month of website traffic, one day picked and explained.';

function layout({ slug, page = 'page:', canonical = url(slug), ogType = 'website', skip = 'Skip to the tool', title, description, band, body, ld = [], scripts = [] }) {
  const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="${ogType}"><meta property="og:site_name" content="Kauzl">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${canonical}">
<meta property="og:image" content="${OG_IMAGE}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(OG_ALT)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#121522">
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Host+Grotesk:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="${BASE}/assets/site.css?v=${ASSET_V}">
${ld.map(jsonLd).join('\n')}
</head><body data-page="${page}">
<a class="skip" href="#main">${skip}</a>
<header class="top"><div class="wrap">
  <div class="brand"><a class="home-link" href="${APP}/home" aria-label="Kauzl home">${owl(30, { variant: 'paper' })}<span class="word">kauzl</span></a><a class="tag" href="${href('')}">free tools</a></div>
  <nav aria-label="Main"><a href="${href('')}">Tools</a><a href="${ghref('')}">Blog</a><a href="${APP}/tour/">Look inside</a><a class="btn amber small" href="${APP}/start">Open Kauzl</a></nav>
</div></header>
${band}
<main class="wrap" id="main">${body}</main>
${footer}
<script type="module" src="${BASE}/assets/site.js?v=${ASSET_V}"></script>
${GA ? `<script defer src="${BASE}/assets/ga.js?v=${ASSET_V}" data-ga="${GA}"></script>` : ''}
${scripts.map((s) => `<script type="module" src="${BASE}/assets/${s}?v=${ASSET_V}"></script>`).join('\n')}
</body></html>
`;
  BUILT.push({ url: canonical, html });
  return html;
}

// An article body cut into its h2 sections, each shaped by what it holds, so
// they don't all read as the same block: a number per section, "Choose X if /
// Choose Y if" side by side, tables and code in their own frame.
const anchor = (t) => strip(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
function sectionize(html) {
  const parts = html.split(/(?=<h2[\s>])/);
  const intro = /^\s*<h2[\s>]/.test(parts[0]) ? '' : parts.shift();
  const secs = parts.map((p) => {
    const m = p.match(/^<h2[^>]*>([\s\S]*?)<\/h2>/);
    // A heading that already starts with "3. " keeps its own number, shown in the badge.
    const own = m ? m[1].match(/^\s*(\d+)\.\s+/) : null;
    const title = m ? (own ? m[1].slice(own[0].length) : m[1]) : '';
    const rest = m ? p.slice(m[0].length) : p;
    const kind = /<table/i.test(rest) ? 'table' : /<pre/i.test(rest) ? 'code' : /class="steps-list"/.test(rest) ? 'steps' : /^\s*choose\b/i.test(strip(title)) ? 'choose' : 'text';
    return { title, rest, kind, id: anchor(title), no: own ? Number(own[1]) : null };
  });
  let n = 0;
  const one = (s) => {
    n = s.no ?? n + 1;
    return `<section class="ls ls-${s.kind}" id="${s.id}"><h2><span class="ls-no">${String(n).padStart(2, '0')}<span class="sr"> </span></span>${s.title}</h2>${s.rest}</section>`;
  };
  let out = intro;
  for (let i = 0; i < secs.length; i++) {
    // Two "Choose …" sections in a row: one comparison, two cards.
    if (secs[i].kind === 'choose' && secs[i + 1]?.kind === 'choose') {
      out += `<div class="ls-pair">${one(secs[i])}${one(secs[i + 1])}</div>`;
      i++;
    } else out += one(secs[i]);
  }
  return { html: out, toc: secs.map((s) => ({ id: s.id, title: strip(s.title) })) };
}

function ctaCompact() {
  return `<aside class="cta-mini" id="early-access"><div><b>Follow your product</b><p>Get releases, alerts and traffic changes in one feed on the web or in the iPhone app.</p></div><a class="btn amber" href="${APP}/start">Open Kauzl</a></aside>`;
}

function cta(c = {}) {
  return `<aside class="app-cta" id="early-access" aria-label="Kauzl on the web and iPhone">
${owl(54, { variant: 'paper' })}
<div><h2>${c.title || 'See what changed after your launch.'}</h2>
<p>${c.text || 'Follow releases, campaigns and changes in traffic and sign-ups in one feed.'}</p></div>
<div class="app-action"><a class="btn amber" href="${APP}/start">Open web app</a>
<a href="${APP}/start?view=phone">Open phone view</a></div>
</aside>`;
}

const perks = `<ul class="perks"><li>${CHECK}Free</li><li>${CHECK}No sign-up</li><li>${CHECK}Runs in your browser</li></ul>`;

function toolPage(p, pages, guides = []) {
  const reading = guides.filter((g) => (g.tools || []).includes(p.slug)).slice(0, 3);
  const related = pages.filter((o) => o.slug !== p.slug && (p.related || []).includes(o.slug));
  const more = related.length ? related : pages.filter((o) => o.slug !== p.slug).slice(0, 3);
  const band = `<section class="band"><div class="wrap band-in">
<div class="band-copy"><p class="crumbs"><a href="${href('')}">Free tools</a><span aria-hidden="true"> / </span>${esc(p.name)}</p>
<h1>${p.h1}</h1><p class="lead">${p.intro}</p>${perks}</div>
<div class="perch" aria-hidden="true">${owl(150, { variant: 'paper', className: 'hero-owl' })}<span class="branch"></span></div>
</div></section>`;
  const body = `
${p.tool}
${cta(p.cta)}
<article class="content">${p.content || ''}
${p.faq?.length ? `<h2>Questions</h2><div class="faq">${p.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div>` : ''}
</article>
${reading.length ? `<h2 class="section-title">Related articles</h2><ol class="clist">${reading.map(postRow).join('')}</ol>` : ''}
<h2 class="section-title">More free tools</h2>
<div class="grid">${more.map(tile).join('')}</div>`;
  const ld = [{
    '@context': 'https://schema.org', '@type': 'WebApplication', name: p.name, url: url(p.slug),
    description: p.description, applicationCategory: 'BusinessApplication', operatingSystem: 'Any',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    publisher: { '@type': 'Organization', name: 'Kauzl', url: APP },
  }, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Free tools', item: url('') },
      { '@type': 'ListItem', position: 2, name: p.name, item: url(p.slug) },
    ],
  }];
  if (p.faq?.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: strip(q), acceptedAnswer: { '@type': 'Answer', text: strip(a) } })) });
  return layout({ slug: p.slug, page: `tool:${p.slug}`, title: p.title, description: p.description, band, body, ld, scripts: p.script ? [p.script] : [] });
}

const topic = (g) => MODULES[moduleOf(g.slug)]?.name || 'Analytics';
const postRow = (g) => `<li><a class="lrow" href="${ghref(g.slug)}"><span class="ltitle">${esc(g.h1 || g.title)}</span><span class="lmin">${g.minutes} min read</span></a></li>`;

function guidePage(g, guides, pages) {
  const tools = pages.filter((p) => (g.tools || []).includes(p.slug));
  const related = guides.filter((post) => post !== g && topic(post) === topic(g)).slice(0, 3);
  const band = `<section class="band article-band"><div class="wrap band-in">
<div class="band-copy"><p class="crumbs"><a href="${ghref('')}">Blog</a><span aria-hidden="true"> / </span>${esc(topic(g))}</p>
<h1>${esc(g.h1 || g.title)}</h1><p class="lead">${g.lead || g.description}</p>
<p class="article-meta">By the Kauzl team · Updated <time datetime="${g.updated || g.published}">${fmtDate(g.updated || g.published)}</time> · ${g.minutes} min read</p></div>
</div></section>`;
  const sec = sectionize(g.body);
  const toc = g.faq?.length ? [...sec.toc, { id: 'questions', title: 'Questions' }] : sec.toc;
  const body = `
<div class="lesson-wrap">
${toc.length > 2 ? `<nav class="toc" aria-label="On this page"><div><p>On this page</p><ol>${toc.map((t) => `<li><a href="#${t.id}">${esc(t.title)}</a></li>`).join('')}</ol></div></nav>` : ''}
<article class="content article">
${g.inShort?.length ? `<aside class="in-short"><p class="lbl">In short</p><ul>${g.inShort.map((x) => `<li>${x}</li>`).join('')}</ul></aside>` : ''}
${sec.html}
${g.faq?.length ? `<section class="ls-wrap ls-faq" id="questions"><h2>Questions</h2><div class="faq">${g.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</div></section>` : ''}
</article>
</div>
${related.length ? `<section class="blog-related"><h2>Related articles</h2><ul class="clist">${related.map(postRow).join('')}</ul></section>` : ''}
${tools.length ? `<section class="try"><h2>Try it with a free tool</h2><ul>${tools.map((p) => `<li><a href="${href(p.slug)}"><b>${esc(p.name)}</b><span>${esc(p.blurb || p.description)}</span></a></li>`).join('')}</ul></section>` : ''}
${ctaCompact('guides')}`;
  const ld = [{
    '@context': 'https://schema.org', '@type': 'BlogPosting', '@id': `${gurl(g.slug)}#article`,
    headline: g.h1 || g.title, description: g.description,
    datePublished: g.published, dateModified: g.updated || g.published, mainEntityOfPage: gurl(g.slug),
    author: { '@type': 'Organization', name: 'Kauzl', url: APP }, publisher: { '@type': 'Organization', name: 'Kauzl', url: APP },
    isPartOf: { '@type': 'Blog', '@id': `${gurl('')}#blog`, name: 'Kauzl Blog', url: gurl('') },
    articleSection: topic(g),
  }, {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Kauzl Blog', item: gurl('') },
      { '@type': 'ListItem', position: 2, name: g.h1 || g.title, item: gurl(g.slug) },
    ],
  }];
  if (g.faq?.length) ld.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: g.faq.map(([q, a]) => ({ '@type': 'Question', name: strip(q), acceptedAnswer: { '@type': 'Answer', text: strip(a) } })) });
  return layout({ canonical: gurl(g.slug), page: `guide:${g.slug}`, ogType: 'article', skip: 'Skip to the article', title: g.title, description: g.description, band, body, ld });
}

function guidesIndex(guides) {
  const description = 'Practical articles on web analytics, search traffic, product launches and AI referrals from the Kauzl team.';
  const band = `<section class="band blog-head"><div class="wrap"><h1>Kauzl Blog</h1>
<p class="lead">How people find your site, what they do there and which changes make a difference.</p></div></section>`;
  const topics = [...new Set(guides.map(topic))];
  const body = `<div class="blog-feed">
<div class="blog-topics" role="group" aria-label="Filter articles by topic" hidden>
<button type="button" data-topic="" aria-pressed="true">All articles</button>
${topics.map(t => `<button type="button" data-topic="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('')}
</div>
<p class="blog-count" role="status">${guides.length} articles</p>
${guides.map(g => `<article data-category="${esc(topic(g))}"><a href="${ghref(g.slug)}">
<div class="post-date"><time datetime="${g.published}">${fmtDate(g.published)}</time><span>${g.minutes} min read</span></div>
<div><span class="post-topic">${esc(topic(g))}</span><h2>${esc(g.h1 || g.title)}</h2><p>${esc(g.description)}</p></div>
<span aria-hidden="true" class="post-arrow">↗</span></a></article>`).join('')}
</div>${ctaCompact()}`;
  const ld = [{ '@context': 'https://schema.org', '@type': 'Blog', '@id': `${gurl('')}#blog`, name: 'Kauzl Blog', description, url: gurl(''),
    blogPost: guides.map(g => ({ '@type': 'BlogPosting', '@id': `${gurl(g.slug)}#article`, headline: g.h1 || g.title, url: gurl(g.slug), datePublished: g.published })) }];
  return layout({ canonical: gurl(''), page: 'index:guides', skip: 'Skip to articles', title: 'Kauzl Blog | Web Analytics, Search and AI Traffic', description, band, body, ld });
}

const tile = (p) => `<a class="tile" href="${href(p.slug)}"><span class="ic">${icon(p.slug)}</span><h3>${esc(p.name)}</h3><p>${esc(p.blurb || p.description)}</p><span class="go" aria-hidden="true">Open →</span></a>`;

// The index page: two featured tools with a small picture of what they do,
// then everything else as short lists under three headings.
const SHORT = {
  'did-it-work': 'Did it work?', 'ab-test-calculator': 'A/B test significance', 'sample-size-calculator': 'A/B test sample size',
  'ai-robots-txt-generator': 'AI robots.txt', 'ai-crawler-log-analyzer': 'AI crawler log analyzer', 'open-graph-preview': 'Open Graph preview',
  'serp-preview': 'Google snippet preview', 'schema-generator': 'Schema markup',
};
const FEATURED = {
  'did-it-work': {
    kick: 'Launch analysis', line: 'Compare daily numbers before and after a launch to see if the change stands out.',
    visual: `<div class="fv-ba"><span>Before</span><span class="t"><i style="width:62%"></i></span><b>412/day</b><span>After</span><span class="t a"><i style="width:84%"></i></span><b>538/day</b></div><p class="fv-foot"><b class="good">+31%</b> · very likely real</p>`,
  },
  'utm-builder': {
    kick: 'Campaigns', line: 'Tag campaign links in bulk and catch naming mistakes before they reach GA4.',
    visual: `<p class="fv-url">kauzl.com/pricing<span>?utm_source=</span><b>reddit</b><span>&amp;utm_medium=</span><b>social</b><span>&amp;utm_campaign=</span><b>launch</b></p><p class="fv-foot">3 links tagged · names checked</p>`,
  },
};
const feature = (p) => `<a class="feature" id="${p.slug}" href="${href(p.slug)}"><div><p class="kick">${FEATURED[p.slug].kick}</p><h3>${esc(SHORT[p.slug] || p.name)}</h3><p>${FEATURED[p.slug].line}</p><span class="go" aria-hidden="true">↗</span></div><div class="fv" aria-hidden="true">${FEATURED[p.slug].visual}</div></a>`;
const row = (p) => `<li><a class="row" href="${href(p.slug)}"><span class="ic">${icon(p.slug)}</span><span><b>${esc(SHORT[p.slug] || p.name)}</b><small>${esc(p.blurb || p.description)}</small></span></a></li>`;

function indexPage(pages) {
  const groups = [
    ['experiments', 'Experiments', 'Plan a test and check the result.', ['ab-test-calculator', 'sample-size-calculator']],
    ['ai-search', 'AI search', 'Manage crawler access and inspect bot visits.', ['ai-robots-txt-generator', 'ai-crawler-log-analyzer', 'llms-txt-generator']],
    ['publishing', 'Publishing', 'Preview search results and shared links.', ['serp-preview', 'open-graph-preview', 'schema-generator']],
  ];
  const bySlug = Object.fromEntries(pages.map((p) => [p.slug, p]));
  const listed = new Set([...Object.keys(FEATURED), ...groups.flatMap(([, , , s]) => s)]);
  const rest = pages.filter((p) => !listed.has(p.slug));
  const band = `<section class="directory-head"><div class="wrap">
<div><h1>Free website tools.</h1>
<p>Measure launches, build campaign links and check your search visibility. Everything runs in your browser, no account required.</p></div>
${owl(108, { variant: 'paper', className: 'hero-owl' })}
<nav aria-label="Jump to tools"><a href="#did-it-work">Launches</a><a href="#utm-builder">UTM Builder</a>${groups.map(([id, name]) => `<a href="#${id}">${name}</a>`).join('')}</nav>
</div></section>`;
  const body = `
<section class="group"><h2 class="sr">Featured tools</h2>
<div class="features">${Object.keys(FEATURED).filter((s) => bySlug[s]).map((s) => feature(bySlug[s])).join('')}</div></section>
<section class="group"><h2 class="sr">More tools</h2>
<div class="cols">${groups.map(([id, name, sub, slugs]) => `<div class="col" id="${id}" tabindex="-1"><h3>${name}</h3><p class="col-sub">${sub}</p><ul>${slugs.filter((s) => bySlug[s]).map((s) => row(bySlug[s])).join('')}</ul></div>`).join('')}
${rest.length ? `<div class="col"><h3>More</h3><ul>${rest.map(row).join('')}</ul></div>` : ''}</div></section>
${cta()}`;
  return layout({
    slug: '', page: 'index:tools', title: 'Free Marketing & Analytics Tools | Kauzl',
    description: 'Free browser tools for marketers and founders: UTM builder, A/B test calculators, launch checker, AI robots.txt and llms.txt, SERP and OG previews.',
    band, body, ld: [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Kauzl free tools', url: url(''), hasPart: pages.map((p) => ({ '@type': 'WebApplication', name: p.name, url: url(p.slug) })) }],
  });
}

const pages = await loadPages();
const guides = await loadGuides();
footer = `<footer class="foot"><div class="wrap">
<div class="foot-brand">${owl(40)}<div><p class="word">kauzl</p><p>The owl that watches your site, day by day.</p></div></div>
<div class="foot-lists"><p class="foot-h">Free tools</p><ul>${pages.map((p) => `<li><a href="${href(p.slug)}">${esc(p.name)}</a></li>`).join('')}</ul>
<p class="foot-h">Blog</p><ul><li><a href="${ghref('')}">All ${guides.length} articles →</a></li></ul></div>
<p class="small">© ${new Date().getFullYear()} Kauzl · Free tools that run in your browser · <a href="${APP}">kauzl.com</a></p>
</div></footer>`;

await rm(path.join(here, 'dist'), { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
await cp(path.join(here, 'assets'), path.join(OUT, 'assets'), { recursive: true });
// Every page's link preview points here; a missing file is a broken preview everywhere.
await readFile(path.join(OUT, 'assets', 'og.png')).catch(() => { throw new Error('tools/assets/og.png is missing: every page uses it as og:image (1200×630).'); });
await writeFile(path.join(OUT, 'index.html'), indexPage(pages));
for (const p of pages) {
  await mkdir(path.join(OUT, p.slug), { recursive: true });
  await writeFile(path.join(OUT, p.slug, 'index.html'), toolPage(p, pages, guides));
}
await mkdir(GOUT, { recursive: true });
await writeFile(path.join(GOUT, 'index.html'), guidesIndex(guides));
for (const g of guides) {
  await mkdir(path.join(GOUT, g.slug), { recursive: true });
  await writeFile(path.join(GOUT, g.slug, 'index.html'), guidePage(g, guides, pages));
}
// One sitemap for kauzl.com (served at /sitemap.xml; the app's robots.txt points here).
const today = new Date().toISOString().slice(0, 10);
const entries = [
  [`${SITE}/`, today],
  [url(''), today], ...pages.map((p) => [url(p.slug), today]),
  [gurl(''), today], ...guides.map((g) => [gurl(g.slug), g.updated || g.published]),
  // The app serves these itself (server/docs-pages.mjs).
  [`${SITE}/docs`, today], ...DOCS.map((d) => [docUrl(d), today]),
];
await writeFile(path.join(here, 'dist', 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.map(([loc, mod]) => `  <url><loc>${loc}</loc><lastmod>${mod}</lastmod></url>`).join('\n')}
</urlset>
`);
// llms.txt (llmstxt.org): a Markdown map of the site for AI assistants, served
// at kauzl.com/llms.txt.
const llms = `# Kauzl

> Kauzl is an analytics calendar for your website. It reads Google Analytics 4, Plausible, PostHog, Cloudflare Web Analytics, Search Console and Bing, shows each day next to your releases, posts and campaigns, and says what changed, why, and whether it is real. These are its free guides and browser tools.

## Kauzl Blog

All articles: ${gurl('')}

${guides.map(g => `- [${g.h1 || g.title}](${gurl(g.slug)}): ${g.description}`).join('\n')}

## Docs

${DOCS.map((d) => `- [${d.title}](${docUrl(d)}): ${d.intro}`).join('\n')}

## Free tools

${pages.map((p) => `- [${p.name}](${url(p.slug)}): ${p.description}`).join('\n')}

## Kauzl

- [Home](${SITE}/): what Kauzl does
- [Look inside](${SITE}/tour/): the Kauzl app with sample data, no sign-up
`;
await writeFile(path.join(here, 'dist', 'llms.txt'), llms);

// The SEO and GEO rules, on every page and on the site as a whole.
const sitemapXml = await readFile(path.join(here, 'dist', 'sitemap.xml'), 'utf8');
const failures = [
  ...BUILT.map((p) => describe(p.url.replace(SITE, ''), checkPage(p.html, { url: p.url }))),
  describe('site', checkSite({ pages: BUILT.map((p) => ({ ...p, inLlms: p.url !== url('') && p.url !== gurl('') })), sitemap: sitemapXml, llms })),
].filter(Boolean);
if (failures.length) {
  console.error(`The site breaks the SEO/GEO rules (tools/seo-rules.mjs, docs/seo-rules.md):\n${failures.join('\n')}`);
  process.exit(1);
}

// Only meaningful when the tools are the site root; otherwise add the
// sitemap line to the main site's robots.txt.
if (!BASE) await writeFile(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
console.log(`${GA ? `Google tag ${GA} on every page. ` : 'No Google tag set (tools/site.config.json). '}Built ${pages.length} tools and ${guides.length} guides into ${path.relative(process.cwd(), path.join(here, 'dist'))} for ${SITE}`);
