// Public, fictional data only. Use the same labels, source filters and comparisons
// as the web and phone feeds, without fetching anything from a visitor's account.
import { feedLine } from '../shared/sitelens/feed-line.js';
import { curve } from '../shared/sitelens/graph.js';
import { SOURCES, afterText, aroundText, brandOf, figuresOf, fromText, toneOf, whatText } from '../shared/sitelens/news.js';
import { BRAND_MARKS, BRAND_NAMES } from '../shared/brand-marks.js';

const products = [
  {
    id: 'orbit', name: 'Orbit Notes', result: ['Sign-ups', 355, 'was 312'],
    sources: { web: ['analytics', 'visits', '4,740'], github: ['github', 'releases', 3], hosting: ['fly', 'deploys', 12], social: ['reddit', 'posts and mentions', 8] },
  },
  {
    id: 'frame', name: 'Framekit', result: ['Downloads', 680, 'was 540'],
    sources: { web: ['analytics', 'visits', '1,640'], app: ['appstore', 'downloads', 680], hosting: ['vercel', 'deploys', 18] },
  },
];

const posts = [
  {
    product: 'orbit', day: 'Now', kind: 'warning',
    entry: { source: 'hosting', via: ['fly'], memory: [52, 54, 53, 59, 58, 62, 71, 67, 69, 77, 76, 84, 91, 92, 94, 92, 91, 93, 95, 94, 92, 92, 94, 93, 91] },
    detail: 'Memory use has stayed above 90% for the past 30 minutes. Check which process on orbit-api is using the most memory.',
  },
  {
    product: 'frame', day: 'Today', kind: 'ship',
    entry: { source: 'hosting', via: ['vercel'], type: 'deploy', text: 'Failed deploy of framekit-web' },
    detail: 'The production build stopped after 42 seconds. The previous version is still live.',
  },
  {
    product: 'orbit', day: 'Yesterday', kind: 'change',
    entry: { source: 'web', via: ['googleanalytics'], up: true, value: 420, what: 'Visits', usual: 160,
      days: [135, 164, 177, 153, 143, 195, 140, 165, 185, 175, 136, 150, 168, 420] },
    around: [{ type: 'post', n: 1 }, { type: 'release', n: 1, before: true }],
    detail: 'Orbit Notes had 260 more visits than usual on launch day. The templates page was the top landing page.',
    metrics: [['Visits', 420, 'usually 160'], ['Sign-ups', 31, 'usually 12'], ['Reddit visits', 268, 'of 420 visits'], ['Reddit sign-ups', 19, 'of 31 sign-ups']],
  },
  {
    product: 'orbit', day: 'Yesterday', kind: 'talk',
    entry: { source: 'social', via: ['reddit'], type: 'post', text: 'I built a way to turn meeting notes into tasks.' },
    after: { value: 420, usual: 160, label: 'visits', days: 1 },
    detail: 'You shared a tagged link to the new templates page in r/SideProject. The site had 31 sign-ups that day.',
  },
  {
    product: 'frame', day: 'Yesterday', kind: 'result',
    entry: { source: 'app', via: ['appstore'], value: 46, label: 'App Store downloads', usual: 24,
      days: [12, 20, 19, 25, 18, 27, 20, 22, 28, 22, 29, 33, 37, 46] },
    detail: 'Framekit had 22 more downloads than usual. This was its busiest day in the past two weeks.',
  },
  {
    product: 'orbit', day: '2 days ago', kind: 'ship',
    entry: { source: 'github', via: ['github'], type: 'release', text: 'Orbit Notes 2.3 released' },
    after: { value: 588, usual: 320, label: 'visits', days: 2 },
    detail: 'This release added meeting templates and one-click task creation. You shared the new templates on Reddit the next day.',
  },
];

function avatar(product, brand) {
  return `<span class="product-icon" aria-hidden="true">${product.name[0]}${brand ? `<span><svg viewBox="0 0 24 24">${BRAND_MARKS[brand]}</svg></span>` : ''}</span>`;
}

const visitsToday = [0, 12, 20, 23, 39, 47, 64, 66, 90, 113, 131, 179, 209, 220, 247, 273, 304, 312];
const searchClicks = [34, 38, 30, 45, 39, 47, 42, 35, 49, 39, 45, 42, 51, 38, 41, 50, 40, 54, 48, 52, 42, 45, 54, 53, 57, 51, 59, 64];
const clicksTotal = searchClicks.reduce((sum, n) => sum + n, 0);

function chartData(label, values, period) {
  return `data-chart="${label}" data-values="${values.join(',')}" data-period="${period}"`;
}

function spark(label, values, period) {
  const peak = Math.max(...values);
  const line = curve(values.map((v, i) => [100 * i / (values.length - 1), 26 - v / peak * 24]));
  return `<span ${chartData(label, values, period)}>
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path vector-effect="non-scaling-stroke" d="${line}"/></svg>
  </span>`;
}

// One layout and one smooth line for every chart in the feed. The dashed guide is the alert
// level or a typical day.
function feedChart({ label, value, note, values, reference, usage = false }) {
  const floor = usage ? 40 : 0;
  const line = feedLine(values, { usual: reference, floor, top: usage ? 100 : null });
  const unit = usage ? '%' : '';
  const told = usage ? `Memory rose from ${values[0]}% to ${values.at(-1)}% in the last hour, peaking at ${Math.max(...values)}%`
    : `${label} on each of the last ${values.length} days: ${values.join(', ')}. Usually ${reference}`;
  return `<span class="figure">
    <span class="measure"><span>${label}</span><b>${value}</b><small>${note}</small></span>
    <span class="plot" style="--reference:${line.usual.toFixed(2)}%">
      <span class="scale" aria-hidden="true">
        ${usage ? '' : `<span>${line.high}</span>`}
        <span class="reference">${reference}${unit}</span>
        <span>${floor}${unit}</span>
      </span>
      <span class="history" ${chartData(label, values, usage ? 'hour' : 'days')}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="${told}">
          <path d="${line.path}" stroke="currentColor" stroke-width="2.25" vector-effect="non-scaling-stroke" fill="none" stroke-linejoin="round"/>
        </svg>
        <i style="bottom:${line.last}%"></i>
      </span>
      <small><span>${usage ? '1h ago' : values.length + ' days ago'}</span><span>${usage ? 'Now' : 'Yesterday'}</span></small>
    </span>
  </span>`;
}

function postBody(kind, entry) {
  if (kind === 'warning') {
    const current = entry.memory.at(-1);
    return feedChart({ label: 'Memory used', value: current + '%', values: entry.memory, usage: true, reference: 90,
      note: Math.round(current * 1024 / 100) + ' MB of 1 GB' }) + '<small>orbit-api · Above 90% for 30 minutes</small>';
  }
  const [figure] = figuresOf(kind, [entry]);
  if (!figure) return `<span class="headline">${entry.text}</span>`;
  return feedChart({ ...figure, values: figure.days, reference: entry.usual });
}

function postCard(post) {
  const { kind, day, entry, detail } = post;
  const product = products.find(p => p.id === post.product);
  const warning = kind === 'warning';
  const tag = warning ? 'Nearly full' : whatText(kind, [entry]);
  const tone = warning ? 'warn' : toneOf(kind, [entry]);
  const tie = aroundText(post.around) || afterText(post.after);
  const brand = brandOf([entry]);
  return `<article class="post ${kind}" data-product="${product.id}" data-source="${entry.source}">
    <details>
      <summary>
        ${avatar(product, brand)}
        <span class="post-main">
          <span class="post-meta"><b>${product.name}</b> <span>${fromText([entry], BRAND_NAMES)}</span> · ${day} <span class="post-tag ${tone}">${tag}</span></span>
          ${postBody(kind, entry)}
          ${tie ? `<small class="tie"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 14l4-4M8.5 11.5l-2 2a3 3 0 0 0 4 4l2-2M15.5 12.5l2-2a3 3 0 0 0-4-4l-2 2"/></svg>${tie}</small>` : ''}
        </span>
      </summary>
      <p>${detail}</p>
      ${post.metrics ? metricStrip('Launch day', post.metrics) : ''}
    </details>
  </article>`;
}

function metricStrip(name, metrics, product) {
  return `<div class="metric-strip">
    <div class="metric-heading">
      ${product ? `<button type="button" class="product" value="${product.id}" data-name="${name}" disabled>
        ${avatar(product)}${name}<svg aria-hidden="true" viewBox="0 0 20 20"><path d="m7 4 6 6-6 6"/></svg>
      </button>` : `<b>${name}</b>`}
      <span class="metric-controls" hidden>
        <button type="button" aria-label="Previous ${name} metrics"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m13 4-6 6 6 6"/></svg></button>
        <button type="button" aria-label="Next ${name} metrics"><svg aria-hidden="true" viewBox="0 0 20 20"><path d="m7 4 6 6-6 6"/></svg></button>
      </span>
    </div>
    <div class="metrics" role="group" aria-label="${name} metrics" tabindex="0">
      ${metrics.map(([label, value, context]) => `<span>${label}<b>${value}</b><small>${context}</small></span>`).join('')}
    </div>
  </div>`;
}

function productStrip(product) {
  const { web, ...other } = product.sources;
  const metrics = [['Visits', web[2], BRAND_NAMES[web[0]]], product.result];
  for (const [brand, label, value] of Object.values(other)) {
    if (label === product.result[0].toLowerCase()) continue;
    metrics.push([label === 'posts and mentions' ? 'Social updates' : label, value, BRAND_NAMES[brand]]);
  }
  return metricStrip(product.name, metrics, product);
}

function sourcePanel(product) {
  return `<div class="widget source-list" data-for="${product.id}" hidden>
    <h3>Its sources <small>last 28 days</small></h3>
    ${SOURCES.map(([key, label]) => {
      const [brand, metric, value] = product.sources[key] || [];
      return `<div>
        ${brand ? `<svg aria-hidden="true" viewBox="0 0 24 24">${BRAND_MARKS[brand]}</svg>` : '<span></span>'}
        <span>${label}<small>${brand ? BRAND_NAMES[brand] + ' · ' + metric : 'Not connected'}</small></span>
        <b>${value ?? ''}</b>
      </div>`;
    }).join('')}
  </div>`;
}

export const SAMPLE_FEED = `
  <div class="preview">
    <div class="overview">
      <header><h2>Good morning</h2><small>Sample feed</small><button class="reset" type="button" hidden>All products</button></header>
      <div class="widget product-list">
        <h3>Your products <small>last 28 days</small></h3>
        ${products.map(productStrip).join('')}
      </div>
      ${products.map(sourcePanel).join('')}
      <div class="widget numbers" role="group" aria-label="Your numbers">
        <div class="today">
          <span><b>${visitsToday.at(-1)}</b> visits today</span>
          ${spark('Visits today', visitsToday, 'today')}
          <small>84 more than usual</small>
        </div>
        <details class="searches">
          <summary><span>Search clicks<small>186 more than before</small></span>
            ${spark('Search clicks', searchClicks, 'days')}<b>${clicksTotal.toLocaleString('en-US')}</b>
          </summary>
          <small>Last 28 days · Google Search Console</small>
          <div>Orbit Notes <b>926</b></div><div>Framekit <b>358</b></div>
        </details>
      </div>
      <div class="widget waiting">
        <h3>Waiting on you</h3>
        <span>Reach 750 downloads<small>Framekit · Goal behind</small></span>
      </div>
      <nav><a href="#connects">Connections</a><a href="#how">How Kauzl works</a></nav>
    </div>
    <div class="feed">
      <div class="filters" role="group" aria-label="Show" hidden>
        ${[['all', 'All'], ...SOURCES].map(([key, name]) => `<button type="button" value="${key}" aria-pressed="${key === 'all'}"><span>${name}</span></button>`).join('')}
      </div>
      <form class="compose" hidden>
        <label><span aria-hidden="true">+</span><input placeholder="What did you do today?" aria-label="What did you do today?" maxlength="140" autocomplete="off" required></label>
        <div><small>Only in this preview</small><button type="submit">Add</button></div>
      </form>
      <div class="posts">${posts.map(postCard).join('')}</div>
    </div>
  </div>`;

export const HOME_JS = `
const demo = document.querySelector('.preview');
const filters = demo.querySelector('.filters');
const reset = demo.querySelector('.reset');
const greeting = demo.querySelector('h2');
const hour = new Date().getHours();
const hello = hour < 5 || hour >= 18 ? 'Good evening' : hour < 12 ? 'Good morning' : 'Good afternoon';
greeting.textContent = hello;
const posts = demo.querySelector('.posts');
const compose = demo.querySelector('.compose');
let product = '';

function filter(source) {
  const available = new Set(['all']);
  for (const item of posts.children) {
    const matches = !product || item.dataset.product === product;
    if (matches && item.dataset.source) available.add(item.dataset.source);
    item.hidden = !matches || (source !== 'all' && item.dataset.source !== source);
  }
  for (const button of filters.children) {
    button.hidden = !available.has(button.value);
    button.setAttribute('aria-pressed', button.value === source);
  }
}

filters.hidden = false;
for (const button of filters.children) {
  button.onclick = () => filter(button.value);
}
function showProduct(button) {
  product = button?.value || '';
  greeting.textContent = button?.dataset.name || hello;
  reset.hidden = !product;
  for (const panel of demo.querySelectorAll('.widget')) {
    panel.hidden = (panel.dataset.for || '') !== product;
  }
  filter('all');
  demo.scrollIntoView({ block: 'start' });
}
reset.onclick = () => showProduct(null);
for (const strip of demo.querySelectorAll('.metric-strip')) {
  const row = strip.querySelector('.metrics');
  const controls = strip.querySelector('.metric-controls');
  const [back, next] = controls.children;
  function update() {
    controls.hidden = row.scrollWidth <= row.clientWidth;
    back.disabled = row.scrollLeft <= 1;
    next.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1;
  }
  const step = direction => row.scrollBy({ left: direction * (row.children[1].offsetLeft - row.children[0].offsetLeft) });
  back.onclick = () => step(-1);
  next.onclick = () => step(1);
  row.addEventListener('scroll', update);
  new ResizeObserver(update).observe(row);
  update();
}
for (const button of demo.querySelectorAll('.product')) {
  button.disabled = false;
  button.onclick = () => showProduct(button);
}

// Native ranges provide keyboard and touch scrubbing. Hovering previews the
// nearest sample without changing the headline value or opening the post.
for (const chart of demo.querySelectorAll('[data-chart]')) {
  const { chart: label, period, values } = chart.dataset;
  const samples = values.split(',').map(Number);
  const last = samples.length - 1;
  const unit = label === 'App Store downloads' ? 'downloads' : label.toLowerCase();
  const range = document.createElement('input');
  range.type = 'range';
  range.min = 0;
  range.max = last;
  range.value = last;
  range.setAttribute('aria-label', label);
  const tip = document.createElement('span');
  tip.className = 'reading';
  tip.setAttribute('aria-hidden', 'true');
  chart.append(range, tip);
  function reading(i) {
    const ago = last - i;
    if (period === 'hour') return (ago ? ago * 60 / last + ' min ago' : 'Now') + ' · ' + samples[i] + '%';
    if (period === 'today') return String(i).padStart(2, '0') + ':00 · ' + samples[i] + ' visits';
    return (ago ? (ago + 1) + ' days ago' : 'Yesterday') + ' · ' + samples[i] + ' ' + unit;
  }
  function show(i) {
    range.value = i;
    tip.textContent = reading(i);
    range.setAttribute('aria-valuetext', tip.textContent);
    const x = i / last;
    chart.style.setProperty('--point', (x * 100) + '%');
    chart.classList.add('inspecting');
    const bounds = chart.closest('.feed, .widget').getBoundingClientRect();
    const rect = chart.getBoundingClientRect();
    const half = tip.offsetWidth / 2 + 6;
    const anchor = Math.max(bounds.left + half, Math.min(bounds.right - half, rect.left + x * rect.width));
    tip.style.left = (anchor - rect.left) + 'px';
  }
  const hide = () => chart.classList.remove('inspecting');
  range.setAttribute('aria-valuetext', reading(last));
  range.oninput = range.onfocus = () => show(range.valueAsNumber);
  range.onpointermove = e => {
    if (e.pointerType !== 'mouse' || e.buttons) return;
    const rect = chart.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    show(Math.min(last, Math.max(0, Math.round(x * last))));
  };
  range.onpointerleave = e => { if (e.pointerType === 'mouse') hide(); };
  range.onblur = hide;
  range.onkeydown = e => { if (e.key === 'Escape') hide(); };
}

// Notes stay in this page. No account or server request is involved.
compose.hidden = false;
const input = compose.querySelector('input');
compose.onsubmit = event => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  const note = document.createElement('article');
  note.className = 'sample-note';
  note.dataset.product = product;
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Remove';
  remove.onclick = () => note.remove();
  const label = document.createElement('small');
  label.textContent = 'You noted · Today';
  note.append(remove, label, text);
  posts.insertBefore(note, posts.querySelector('.post:not(.warning)'));
  filter('all');
  input.value = '';
  compose.querySelector(':focus')?.blur();
};
`;

// Match the two-column Home layout at the width of the public page.
export const FEED_CSS = `
.preview { display: grid; grid-template-columns: minmax(290px, 340px) minmax(0, 640px); justify-content: center; align-items: start; gap: 32px; color-scheme: dark; font: 14px/1.45 var(--font); scroll-margin-top: 76px; }
.preview [hidden] { display: none; }
.preview button { border: 0; background: none; color: inherit; font: inherit; cursor: pointer; padding: 0; }
.preview button:focus-visible, .preview summary:focus-visible { outline-offset: -3px; }
.preview small { display: block; font-size: 12px; color: var(--ink-text); font-weight: 400; }
.overview { display: grid; min-width: 0; gap: 16px; padding-top: 14px; }
.overview header, .overview h3 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px; }
.overview h2 { margin: 0; font: 700 18px/1.4 var(--font); }
.overview h3 { font-size: 15px; margin: 0 0 12px; }
.overview nav { display: flex; gap: 16px; margin: 0 18px; font-size: 14px; }
.overview a { color: var(--ink-text); text-decoration: none; }
.overview a:hover { color: var(--accent-hi); }
.widget, .feed { border: 1px solid var(--ink-line); border-radius: 16px; background: var(--ink-2); overflow: hidden; }
.widget { padding: 16px 18px; }
.metric-strip + .metric-strip { margin-top: 16px; }
.metric-heading, .preview .product, .metric-controls { display: flex; align-items: center; }
.metric-heading { justify-content: space-between; margin-bottom: 8px; }
.metric-heading svg { width: 16px; height: 16px; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; fill: none; }
.preview .product { gap: 8px; border-radius: 9px; font-weight: 600; }
.product svg { color: var(--before); width: 13px; }
.metric-controls { gap: 4px; }
.metric-controls button { display: grid; place-items: center; width: 30px; height: 30px; border: 1px solid #41413e; border-radius: 50%; }
.metric-controls button:disabled { opacity: .35; cursor: default; }
.metric-controls button:enabled:hover { color: var(--accent-hi); background: #293634; }
.metrics { display: flex; gap: 8px; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; overscroll-behavior-x: contain; border-radius: 10px; }
.metrics::-webkit-scrollbar { display: none; }
.metrics > span { flex: 0 0 calc(50% - 4px); padding: 10px 12px; border-radius: 10px; background: #252524; color: var(--ink-text); font-size: 13px; scroll-snap-align: start; }
.metrics > span::first-letter { text-transform: uppercase; }
.metrics b { display: block; font-size: 23px; font-weight: 650; color: var(--paper); font-variant-numeric: tabular-nums; line-height: 1.3; }
.metrics small { font-size: 11px; }
.post .metric-strip { padding: 0 18px 16px 70px; }
@media (prefers-reduced-motion: no-preference) { .metrics { scroll-behavior: smooth; } }
.preview .product:disabled { cursor: auto; }
.preview .reset { font-size: 14px; color: var(--accent-hi); margin-left: auto; }
.source-list > div { display: grid; grid-template-columns: 24px 1fr auto; align-items: center; gap: 10px; padding: 9px 0; }
.source-list svg { width: 21px; height: 21px; }
.product-icon { display: grid; place-items: center; width: 32px; height: 32px; background: #242423; border: 1px solid #343432; color: var(--ink-text); border-radius: 10px; font-weight: 600; position: relative; }
.numbers { padding: 0; }
.today { display: grid; gap: 10px; padding: 16px 18px 14px; color: white; background: #2467e3; }
.today b { font-size: 28px; line-height: 1; }
.today small { color: #fff; }
.numbers svg { display: block; width: 100%; height: 44px; stroke: currentColor; stroke-width: 2; fill: none; stroke-linejoin: round; }
.searches { padding: 6px 18px; }
.searches summary { display: grid; grid-template-columns: minmax(0, 1fr) 56px minmax(40px, auto); list-style: none; cursor: pointer; gap: 12px; align-items: center; padding: 10px 8px; margin: 0 -8px; border-radius: 9px; font-weight: 500; }
.searches summary:hover { background: #252524; }
.searches summary::-webkit-details-marker { display: none; }
.searches summary b { font-size: 15px; font-weight: 650; text-align: right; }
.searches summary small { color: var(--ink-text); }
.searches svg { height: 24px; color: #83afff; }
.searches div { display: flex; justify-content: space-between; padding: 6px 0; }
.filters { display: flex; overflow-x: auto; scrollbar-width: none; border-bottom: 1px solid var(--ink-line); }
.filters button { font-size: 13px; flex: 1 0 auto; display: grid; justify-items: center; color: var(--ink-text); }
.filters span { padding: 14px 0 12px; border-bottom: 3px solid transparent; }
.filters button[aria-pressed=true] span { color: var(--paper); font-weight: 600; border-color: var(--accent); }
.filters button:hover, .product:enabled:hover, .post summary:hover { background: #212120; }
.compose, .sample-note { padding: 0 18px; border-bottom: 1px solid var(--ink-line); }
.compose label, .compose div { display: flex; align-items: center; gap: 10px; color: var(--before); }
.compose label { font-size: 20px; }
.compose input { flex: 1; min-width: 0; padding: 13px 0; border: 0; background: none; font: inherit; font-size: 15px; color: var(--paper); }
.compose input::placeholder { color: var(--before); }
.compose div { justify-content: space-between; padding: 0 0 12px; }
.compose:not(:focus-within):has(:placeholder-shown) div { display: none; }
.compose button { background: var(--accent-hi); color: var(--ink); padding: 5px 16px; border-radius: 8px; }
.sample-note { overflow-wrap: anywhere; padding-block: 14px; }
.sample-note button { float: right; color: var(--accent-hi); }
.post { position: relative; border-bottom: 1px solid var(--ink-line); }
.post:last-child { border-bottom: 0; }
.post summary { list-style: none; cursor: pointer; display: grid; grid-template-columns: 38px minmax(0, 1fr); gap: 14px; padding: 16px 18px 14px; }
.post summary::-webkit-details-marker { display: none; }
.post .product-icon { width: 36px; height: 36px; }
.post .product-icon span { display: grid; place-items: center; position: absolute; bottom: -6px; right: -6px; width: 22px; height: 22px; background: var(--ink-2); border-radius: 50%; color: white; }
.product-icon svg { width: 16px; height: 16px; }
.post-main { display: grid; gap: 6px; }
.post-meta { color: var(--ink-text); font-size: 13px; }
.post-meta b { font-weight: 600; color: var(--paper); margin-right: 4px; }
.post-tag { display: inline-block; background: #272725; margin-left: 5px; padding: 1px 8px; font-size: 11px; font-weight: 600; border-radius: 12px; white-space: nowrap; }
.post-tag.warn { color: #ffd397; background: #413828; }
.post-tag.up { color: #b7d2ff; background: #263348; }
.tie svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.post .tie { display: flex; gap: 5px; align-items: center; }
.tie svg { color: var(--accent-hi); }
.post details p { color: var(--ink-text); margin: 0; padding: 0 18px 16px 70px; }
.headline { font-size: 15px; }
.figure { --series: #79a9ff; display: grid; grid-template-columns: 32% minmax(0, 1fr); align-items: center; gap: 14px; margin: 5px 0; padding: 16px; background: #151514; border: 1px solid #333331; border-radius: 12px; font-variant-numeric: tabular-nums; }
.warning .figure { --series: var(--amber); }
.measure { display: grid; gap: 4px; font-size: 14px; font-weight: 500; }
.measure b { font-size: 32px; font-weight: 650; line-height: 1.12; letter-spacing: -.025em; }
.plot { display: grid; grid-template-columns: 30px minmax(0,1fr); gap: 6px 9px; padding: 5px 4px 0 0; }
.plot small, .scale { color: var(--before); font-size: 11px; line-height: 1.2; }
.plot small { grid-column: 2; display: flex; justify-content: space-between; }
.scale { position: relative; }
.scale span { position: absolute; bottom: 100%; transform: translateY(50%); right: 0; }
.scale .reference { bottom: var(--reference); color: var(--ink-text); }
.scale span:last-child { bottom: 0; }
.plot [data-chart] { height: 76px; color: var(--series); border-block: 1px solid #343432; }
.plot [data-chart]::before { content: ""; position: absolute; inset: auto 0 var(--reference); border-top: 1px dashed #96968d; pointer-events: none; }
.history svg { display: block; width: 100%; height: 100%; position: relative; }
.history i { position: absolute; right: 0; transform: translate(50%,50%); width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
[data-chart] { display: block; position: relative; min-width: 0; }
[data-chart] input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: crosshair; touch-action: pan-y; }
[data-chart]:has(:focus-visible) { outline: 2px solid var(--paper); outline-offset: 3px; }
.reading { display: none; position: absolute; z-index: 2; transform: translateX(-50%); bottom: calc(100% + 5px); padding: 4px 9px; border-radius: 7px; white-space: nowrap; background: var(--paper); color: var(--ink); font: 600 12px/1.4 var(--font); font-variant-numeric: tabular-nums; box-shadow: 0 2px 8px #0004; pointer-events: none; }
.inspecting .reading { display: block; }
.inspecting::after { content: ""; position: absolute; inset: 0 auto 0 var(--point); border-left: 1px dashed currentColor; pointer-events: none; }
/* The feed is the longer column: the side panel stays beside it on screens tall enough to show it whole. */
@media (min-width: 821px) and (min-height: 860px) { .overview { position: sticky; top: 64px; } }
@media (max-width: 980px) {
  .preview { grid-template-columns: 290px minmax(0, 1fr); gap: 16px; }
  .widget:not(.numbers) { padding-inline: 12px; }
}
@media (max-width: 820px) {
  .preview { grid-template-columns: minmax(0, 640px); }
  .overview { display: contents; }
  .overview header { order: -1; justify-content: space-between; }
  .overview header:has(.reset:not([hidden])) small { display: none; }
  .overview > :not(header) { order: 1; }
}
@media (max-width: 640px) {
  .hero { padding: 36px 0 28px; }
  .hero h1 { font-size: clamp(40px, 11vw, 62px); }
  .lead { margin: 16px auto 20px; }
  .showcase { padding-bottom: 32px; }
  .filters button { font-size: clamp(12px, 3.5vw, 13px); }
  .post summary { grid-template-columns: 30px minmax(0, 1fr); padding: 14px 12px; gap: 10px; }
  .post .product-icon { width: 29px; height: 29px; }
  .post-tag { margin-left: 0; }
  .post details p, .post .metric-strip { padding-left: 52px; }
  .metrics > span { padding-inline: 8px; }
  .figure { padding: 12px; gap: 10px; }
  .measure b { font-size: 28px; }
}
/* Phones: finger-sized targets, readable small text, and a badge that leaves the letter visible. */
@media (max-width: 820px) {
  .preview .metrics small, .post-tag, .plot small, .scale { font-size: 12px; }
  .plot { grid-template-columns: 30px minmax(0, 1fr); }
  .filters button { min-width: 44px; }
  .compose input { font-size: 16px; }
  .compose input:focus-visible { outline-offset: -5px; padding-inline: 12px; }
  .compose button, .sample-note button, .preview .reset, .overview nav a, .preview .product { min-height: 44px; }
  .sample-note button { min-width: 44px; margin: -12px 0 0 8px; }
  .overview nav a { display: inline-flex; align-items: center; }
  .overview header { align-items: center; }
  .preview .product { margin-block: -6px; }
  .metric-controls { gap: 0; margin: -7px -7px -7px 0; }
  .metric-controls button { position: relative; width: 44px; height: 44px; border: 0; }
  .metric-controls button::after { content: ""; position: absolute; inset: 7px; border: 1px solid #41413e; border-radius: 50%; }
  .metric-controls button:enabled:hover { background: none; }
}
@media (max-width: 640px) {
  .post .product-icon span { width: 18px; height: 18px; right: -8px; bottom: -8px; }
  .post .product-icon svg { width: 14px; height: 14px; }
  .post-meta { word-spacing: .12em; }
  .post-meta > * { word-spacing: 0; }
}
/* On touch, a tap on the small graph opens Search clicks like the rest of its row. */
@media (pointer: coarse) { .searches [data-chart] input { pointer-events: none; } }
@media (max-width: 530px) {
  .figure { grid-template-columns: minmax(0, 1fr); margin-left: -40px; margin-top: 12px; }
  .measure { grid-template-columns: 1fr auto; align-items: center; gap: 0 8px; }
  .measure b { grid-row: 1 / 3; grid-column: 2; }
  .plot [data-chart] { height: 66px; }
}
`;
