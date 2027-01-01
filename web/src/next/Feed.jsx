import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { tidyDeploy } from '@shared/deploy.js';
import { aroundText, afterText, brandOf, figuresOf, isMoney, limitSaid, logosOf, lookOf, newsLook, placesOf, toneOf, whatText } from '@shared/news.js';
import { BrandIcon as BrandTile, brandName, brandNames, hasBrand } from '../components/BrandIcon.jsx';
import { Crowd } from '../components/crowd/Crowd.jsx';
import { usePersistent } from '../hooks.js';
import { NumberCard } from '../components/PostCards.jsx';
import { Labels, PostParts } from '../components/PostParts.jsx';
import { SiteIcon } from '../components/SiteIcon.jsx';
import { Icon } from '../components/icons.jsx';
import { pushPanel } from './Panel.jsx';
import { hrefWith } from './Drawer.jsx';
import { go, useKept } from './trail.js';
import { hrefFor } from './nav.js';
import { GitHubState, ghKey } from './GitHubItem.jsx';
import { linkKey } from './LinkItem.jsx';
import { remember } from './AskPost.jsx';

// Home's feed (server/feed.mjs): one entry per product, day and kind of news, newest first.
// Each kind has its own shape: results are figures, a change is a line of two weeks, what
// shipped is a line, an issue or pull request has its state, and a mention is quoted.
// The sources meet inside an entry too: a change says what went out around it, and a post or a
// release what followed it. Icons, colours and the people behind a number are the phone's as well
// (shared/sitelens/news.js, components/crowd).
// In one column the products come after the feed, so it starts shorter.
const oneColumn = () => matchMedia('(max-width: 980px)').matches;
const DAYS_AT_ONCE = oneColumn() ? 4 : 7;
const num = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
const plural = (n, one) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;
// The places a piece of news came from, by their logo. Money is only in its own.
const cameFrom = (e) => (isMoney(e) ? ['money'] : logosOf(e.via).filter(hasBrand));
const placeName = (k) => (k === 'money' ? 'Money' : brandName(k));
// One place's part of an entry, or null when it has none.
function only(item, place) {
  const entries = item.entries.filter((e) => cameFrom(e).includes(place));
  return !entries.length ? null : entries.length === item.entries.length ? item : { ...item, entries };
}

// One listing's figures (people using it, its rating) are one post, not one each.
function oneEach(apps) {
  const out = [];
  for (const a of apps) {
    const same = a.figure && !a.quote && out.find((x) => x.figures.length && !x.quote && x.link === a.link && x.product.key === a.product.key);
    if (same) { same.figures.push(a.figure); same.also.push(a.title); } else out.push({ ...a, figures: a.figure ? [a.figure] : [], also: [] });
  }
  return out;
}

// The days' posts in one list: in a day each product's are together, in the order the products first
// come up. Only the first of a product's posts in a row says whose they are (`more` on the rest), so
// a name isn't repeated down the page. What Claude wrote that day comes first, each post on its own.
function inRows(days, apps, items, weekly) {
  const on = (date) => (x) => x.date === date;
  const posts = days.flatMap((date) => {
    const by = new Map();
    const byClaude = items.filter((x) => x.date === date && x.kind === 'claude');
    for (const post of [...oneEach(apps.filter(on(date))).map((app) => ({ date, app, of: app.product.key })), ...items.filter((x) => x.date === date && x.kind !== 'claude').map((item) => ({ date, item, of: item.product.key }))]) by.set(post.of, [...(by.get(post.of) || []), post]);
    return [...byClaude.map((item) => [{ date, item, of: item.id }]), ...by.values(), ...(weekly?.date === date ? [[{ date, money: weekly, of: 'money' }]] : [])].flat();
  });
  return posts.map((post, i) => ({ ...post, more: posts[i - 1]?.of === post.of, last: posts[i + 1]?.of !== post.of }));
}

function dayName(date, today) {
  const back = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  const as = (o) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
  return [back <= 0 ? 'Today' : back === 1 ? 'Yesterday' : as({ weekday: 'long' }), as({ day: 'numeric', month: 'short' })];
}

const filterNow = () => new URLSearchParams(location.hash.split('?')[1] || '').get('show') || 'all';

// Reads like a social feed, the same for All sites and for one product (ProductFeed.jsx, `own`):
// one column of posts, each with what you can do about it under it. `children` go above the posts.
export function Feed({ feed, own = false, children }) {
  // The filter is in the address, so going back or reloading keeps it, and Home clears it.
  const [asked, setFilter] = useState(filterNow);
  useEffect(() => {
    const read = () => setFilter(filterNow());
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, []);
  const [shown, setShown] = useKept('days', DAYS_AT_ONCE);
  const items = feed.data?.items || [];
  const warnings = feed.data?.warnings || [];
  const known = feed.data?.apps || [];
  const news = feed.data?.news || [];
  const money = feed.data?.money || null;
  const soFar = feed.data?.soFar || [];
  const places = placesIn([...items.flatMap((x) => x.entries), ...warnings, ...known, ...news, ...soFar, ...(money ? [money] : [])]);
  const filter = places.includes(asked) ? asked : 'all';
  const shows = (x) => filter === 'all' || cameFrom(x).includes(filter);
  const pick = (k) => {
    setFilter(k);
    setShown(DAYS_AT_ONCE);
    go(hrefWith('show', k === 'all' ? '' : k));
    toTop();
  };
  const nearlyFull = warnings.filter(shows);
  const today = soFar.filter(shows);
  const toldToday = new Set(today.map((r) => r.item));
  const fresh = [...news, ...(money && !money.weekly ? [money] : [])].filter(shows);
  const weekly = money?.weekly && shows(money) ? money : null;
  const picked = filter === 'all' ? items : items.map((x) => only(x, filter)).filter(Boolean);
  const apps = known.filter(shows);
  // The newest of what Claude wrote stands above the week's cards; the rest is first in its own day.
  const whenOf = (date) => { const [name, on] = dayName(date, feed.data.today); return [Date.parse(feed.data.today) - Date.parse(date) > 6 * 864e5 ? on : name, on]; };
  const onTop = picked.filter((x) => x.kind === 'claude' && Date.parse(feed.data.today) - Date.parse(x.date) <= 864e5).slice(0, 2);
  const byDay = picked.filter((x) => !onTop.includes(x) && !toldToday.has(x.id));
  const days = [...new Set([...byDay, ...apps, ...(weekly ? [weekly] : [])].map((x) => x.date))].sort().reverse();
  return (
    <section class="nx-stream" aria-label="What’s new">
      {places.length > 1 && <Places places={places} picked={filter} onPick={pick} />}
      {children}
      {nearlyFull.map((w) => <Warning key={w.id} w={w} own={own} />)}
      {today.length > 0 && <Today rows={today} items={items} />}
      {onTop.map((x) => <Written key={x.id} item={x} own={own} when={whenOf(x.date)} />)}
      {fresh.map((x) => (x === money ? <Money key={x.id} x={x} /> : <News key={x.id} x={x} own={own} />))}
      {!feed.data ? <p class="nx-stream-say">{feed.error ? `Couldn’t load what’s new: ${feed.error.message}` : 'Reading…'}</p>
        : !items.length && !known.length && !news.length && !money && !soFar.length ? <p class="nx-stream-say">Nothing yet. Goals reached, UTM links, installs, deploys, releases, issues, posts and mentions show up here. <a href={`#/${feed.data.product?.site ? `site/${feed.data.product.site}/` : ''}jobs`}>Choose what comes in →</a></p>
        : !days.length ? !nearlyFull.length && !fresh.length && !onTop.length && !today.length && <p class="nx-stream-say">Nothing from here in the last 8 weeks.</p>
        : inRows(days.slice(0, shown), apps, byDay, weekly).map(({ date, app, item, money: x, more, last }) => {
          if (x) return <Money key={x.id} x={x} />;
          if (app) return <AppPost key={app.id} a={app} own={own} more={more} last={last} />;
          const when = whenOf(date);
          return item.kind === 'claude' ? <Written key={item.id} item={item} own={own} when={when} /> : <Entry key={item.id} item={item} own={own} more={more} last={last} when={when} />;
        })}
      {days.length > shown && <Earlier key={shown} auto={own || !oneColumn()} onMore={() => setShown(shown + DAYS_AT_ONCE)} />}
      {feed.data?.errors?.length > 0 && <p class="nx-stream-say">Some of this couldn’t be read just now: {feed.data.errors.join('; ')}</p>}
    </section>
  );
}

// Every place in the feed: money, then the one with the most news first.
function placesIn(entries) {
  const n = new Map();
  for (const place of entries.flatMap(cameFrom)) n.set(place, (n.get(place) || 0) + 1);
  return [...n.keys()].sort((a, b) => (b === 'money') - (a === 'money') || n.get(b) - n.get(a) || placeName(a).localeCompare(placeName(b)));
}

// The feed's filter: the logos its posts carry. The picked one says its name, and pressing it again shows everything.
function Places({ places, picked, onPick }) {
  return (
    <div class="nx-stream-places" role="group" aria-label="Show news from">
      <button type="button" aria-pressed={picked === 'all'} onClick={() => onPick('all')}>All</button>
      {places.map((k) => (
        <button key={k} type="button" class="logo" aria-pressed={picked === k} aria-label={placeName(k)} title={picked === k ? 'Show everything' : `Only ${placeName(k)}`} onClick={() => onPick(picked === k ? 'all' : k)}>
          {k === 'money' ? <Icon name="coin" size={20} /> : <BrandTile name={k} title={brandName(k)} />}{picked === k && <span>{placeName(k)}</span>}
        </button>
      ))}
    </div>
  );
}

// A post's first line: whose news it is, then where it came from. In one product's own feed its name would only
// repeat, so the place stands there. What you wrote says so in its tag.
function whoIs(product, entries, own) {
  const [first = 'Kauzl', ...rest] = placesOf(entries, brandNames);
  if (own) return [first, rest.join(', ')];
  return [product.label, entries.every((e) => (e.via || []).every((h) => h === 'you')) ? '' : [first, ...rest].join(', ')];
}

const big = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The people behind a number, as the phone draws them; `say`: what one figure stands for.
const People = ({ art, say }) => (art ? <div class="nx-fe-people"><Crowd art={art} />{say && <small>{say}</small>}</div> : null);

// Somebody did something: gave a star this week, or wrote under your post. It's above the days, with who under it.
function News({ x, own }) {
  const brand = brandOf([x]);
  const [name, others] = x.product ? whoIs(x.product, [x], own) : [x.name, ''];
  const away = x.link ? {} : { target: '_blank', rel: 'noopener noreferrer' };
  const href = x.link || x.url;
  return (
    <article class="nx-fe k-news">
      {href && <a class="nx-fe-open" href={href} {...away} aria-label={x.title} />}
      <From brand={brand} look={x.source === 'github' ? 'star' : 'post'} />
      <div class="nx-fe-main">
        <span class="nx-fe-top"><b>{name}</b> {others && `${others} · `}<span>{big(x.when)}</span></span>
        <h3 class="nx-fe-title">{x.title}</h3>
        {x.text && <p>{x.text}</p>}
        {x.quote && <p class="nx-fe-said">“{x.quote}”</p>}
        <People art={x.art} />
        {x.under.length > 0 && <ul class="nx-fe-under">{x.under.map((r) => <li key={r.id}><b>{r.title}</b>{r.sub && <span>{r.sub}</span>}</li>)}</ul>}
      </div>
    </article>
  );
}

// The day that's still going: each site's visits, which open its traffic, and today's results, which open as posts.
function Today({ rows, items }) {
  return (
    <article class="nx-fe k-news k-rows">
      <From look="up" />
      <div class="nx-fe-main">
        <h3 class="nx-fe-title">Today so far</h3>
        <ul class="nx-fe-under">{rows.map((r) => (
          <li key={r.id}><a href={r.link || pushPanel({ kind: 'ask', key: r.item })} onClick={() => { const item = items.find((x) => x.id === r.item); if (item) remember(item); }}><span><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span>{r.value && <b>{r.value}</b>}</a></li>
        ))}</ul>
      </div>
    </article>
  );
}

// The week's money: what came in, as coins, then each place it came from or went to, which opens its own page.
function Money({ x }) {
  return (
    <article class="nx-fe k-news k-money k-rows">
      <From look="money" />
      <div class="nx-fe-main">
        <span class="nx-fe-top"><b>Money</b> <span>{big(x.when)}</span></span>
        <h3 class="nx-fe-title">{x.title}</h3>
        {x.text && <p>{x.text}</p>}
        <People art={x.art} say={x.say} />
        <ul class="nx-fe-under">{x.under.map((r) => { const Row = r.link ? 'a' : 'div'; return <li key={r.id}><Row href={r.link || undefined}><span><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span><b>{r.value}</b></Row></li>; })}</ul>
      </div>
    </article>
  );
}

// Nearly full: above the posts until it's fixed, and it opens the numbers behind it.
function Warning({ w, own }) {
  const { product } = w;
  const { title, text, art } = limitSaid(w);
  const [name, others] = whoIs(product, [w], own);
  return (
    <article class="nx-fe k-warn">
      <a class="nx-fe-open" href={w.link} aria-label={`${product.label}: ${w.title}, ${w.app}`} />
      <From brand={brandOf([w])} look="alert" />
      <div class="nx-fe-main">
        <span class="nx-fe-top"><b>{name}</b> {others && `${others} · `}<span>Now</span><span class={`nx-pill ${w.full ? 'down' : 'warn'}`}>{w.full ? 'Full' : 'Nearly full'}</span></span>
        <h3 class="nx-fe-title">{title}</h3>
        <p>{text}</p>
        <People art={art} />
      </div>
    </article>
  );
}

// What the stores say about an app: when it first came out, who uses it, its newest version, its ratings.
// Who uses it and who rated it are people, so they're said and drawn as people.
const APP_LOOK = { first: ['First release', 'release'], users: ['In use', 'download'], version: ['Newest version', 'extension'], ratings: ['Ratings', 'star'], stars: ['Stars', 'star'] };
function AppPost({ a, own, more, last }) {
  const [what, look] = APP_LOOK[a.about];
  const [name, others] = whoIs(a.product, [a], own || more);
  return (
    <article class={`nx-fe k-app${a.url ? ' has-out' : ''}${!own && !last ? ' goes-on' : ''}`}>
      <a class="nx-fe-open" href={a.link} aria-label={`${a.product.label}: ${a.title}`} />
      <From brand={brandOf([a])} look={look} />
      <div class="nx-fe-main">
        <span class="nx-fe-top"><b>{name}</b> {others && `${others} · `}<span>{big(a.when)}</span>{!a.art && a.figures.length < 2 && a.figures[0]?.label !== what && <span class="nx-pill">{what}</span>}</span>
        {a.art ? <><h3 class="nx-fe-title">{a.title}</h3>{a.also.map((t) => <p key={t}>{t}</p>)}<People art={a.art} say={a.say} /></>
          : a.figures.length ? <NumberCard figures={a.figures} /> : <span class="nx-fe-line">{a.title}</span>}
        {a.quote && <span class="nx-fe-quote"><span>{a.quote}</span></span>}
        {a.text && <small>{a.text}</small>}
      </div>
      {a.url && <Out url={a.url} />}
    </article>
  );
}

// Older days load by themselves as you get near the end (`auto`), except where Home is one column:
// your products come after the feed there, and would keep moving out of reach.
function Earlier({ auto, onMore }) {
  const at = useRef(null);
  useEffect(() => {
    if (!auto || typeof IntersectionObserver !== 'function') return undefined;
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) onMore(); }, { rootMargin: '400px' });
    seen.observe(at.current);
    return () => seen.disconnect();
  }, []);
  return <button ref={at} type="button" class="nx-stream-more" onClick={onMore}>Show earlier</button>;
}
// Another filter starts from its newest news, not from halfway down.
const toTop = () => { if (scrollY > 0) scrollTo({ top: 0 }); };

// The coloured mark that says what kind of news it is.
export function NewsMark({ name, size = 11 }) {
  const { icon, bg, ink, flip } = newsLook(name);
  return <i class={flip ? 'nx-mark down' : 'nx-mark'} style={{ '--w-bg': bg, '--w-ink': ink }}><Icon name={icon} size={size} /></i>;
}

// Where a post came from: its one icon, plain as on the phone. Whose it is stands beside it in words.
const From = ({ brand, look }) => <span class="nx-fe-who">{hasBrand(brand) ? <span class="nx-fe-logo"><BrandTile name={brand} /></span> : <NewsMark name={look} size={18} />}</span>;

function Entry({ item, own, more, last, when: [name, on] }) {
  const { product, kind, entries, date } = item;
  const alert = entries.find((e) => e.alert);
  const money = entries.every(isMoney);
  const brand = money ? '' : brandOf(entries);
  const Body = BODY[kind];
  // An issue, pull request or UTM link opens itself; with several, each line is its own link.
  const gh = kind === 'issue' || kind === 'pull';
  const utm = kind === 'link';
  const href = (gh || utm) && entries.length > 1 ? '' : gh ? pushPanel({ kind: 'gh', key: ghKey(entries[0].repo, entries[0].number) })
    : utm ? pushPanel({ kind: 'link', key: linkKey(product.site, entries[0].name) })
    : alert ? `#/inbox?tab=alerts&open=${encodeURIComponent(alert.alert)}` : pushPanel({ kind: 'ask', key: item.id });
  const tie = aroundText(item.around) || afterText(item.after);
  const what = whatText(kind, entries);
  const [who, others] = money ? [own || more ? 'Money' : product.label, own || more ? '' : 'Money'] : whoIs(product, entries, own || more);
  const from = placesOf(entries, brandNames).join(', ');
  const figures = figuresOf(kind, entries);
  const url = out(entries);
  return (
    <article class={`nx-fe k-${kind}${url ? ' has-out' : ''}${!own && !last ? ' goes-on' : ''}`}>
      {href && <a class="nx-fe-open" href={href} onClick={() => remember(item)} aria-label={`${product.label}: ${what}${from && `, ${from}`}, ${name}`} />}
      <From brand={brand} look={lookOf(kind, entries)} />
      <div class="nx-fe-main">
        <span class="nx-fe-top"><b>{who}</b> {others && `${others} · `}<span title={on}>{name}</span>{!money && <span class={`nx-pill ${toneOf(kind, entries)}`}>{what}</span>}{entries.some((e) => e.unread) && <em>New</em>}</span>
        {money ? <Paid entries={entries} figures={figures} /> : figures.length ? <NumberCard figures={figures} tone={kind === 'link' && !entries[0].first ? 'up' : toneOf(kind, entries)} day={name} date={date} /> : <Body entries={entries} product={product} />}
        <People art={item.art} say={item.say} />
        {tie && <span class="nx-fe-tie"><Icon name="link" size={13} />{tie}</span>}
      </div>
      {url && <Out url={url} />}
    </article>
  );
}

// A post Claude wrote: its labels, what it found said large, its numbers drawn, and how the text starts.
// Pressing it opens all of it, and a chat about it.
function Written({ item, own, when: [name, on] }) {
  const { product, entries: [post], art, say } = item;
  const [day, short] = dayName(post.about, item.date);
  const href = pushPanel({ kind: 'ask', key: item.id });
  const about = post.about === item.date ? '' : `about ${short}`;
  return (
    <article class="nx-fe k-claude">
      <a class="nx-fe-open" href={href} onClick={() => remember(item)} aria-label={`Claude, ${product.label}: ${post.text}`} />
      <From brand="claude" look="note" />
      <div class="nx-fe-main">
        <span class="nx-fe-top"><b>Claude</b> {!own && `${product.label} · `}<span title={on}>{[`${name}${post.edited ? ', edited' : ''}`, about].filter(Boolean).join(' · ')}</span></span>
        <Labels post={post} />
        <h3 class="nx-fe-title">{post.text}</h3>
        <PostParts post={post} art={art} say={say} day={about ? short : day} date={post.about} short more={<a class="nx-fe-all" href={href} onClick={() => remember(item)}>Read all of it</a>} />
      </div>
    </article>
  );
}

// Money that came in on a day, or a bill.
function Paid({ entries, figures }) {
  return figures.length ? figures.map((f) => <Fragment key={f.label}><h3 class="nx-fe-title">{f.value} from {f.label}</h3>{f.note && <p>{f.note}.</p>}</Fragment>)
    : entries.map((e) => <h3 key={e.text} class="nx-fe-title">{e.text}</h3>);
}

const Out = ({ url }) => (
  <div class="nx-fe-acts">
    <a class="nx-fe-act" href={url} target="_blank" rel="noopener noreferrer" aria-label="Open where it lives" title="Open where it lives"><Icon name="external" size={14} /></a>
  </div>
);

// A post about one thing links to it where it lives.
function out([e, more]) {
  if (more) return '';
  if (e.number) return `https://github.com/${e.repo}/issues/${e.number}`;
  return /^https?:\/\//.test(e.url || '') ? e.url : '';
}

function Raised({ entries }) {
  const [all, setAll] = useState(false);
  const Line = entries.length > 1 ? 'a' : 'span';
  return <>
    {entries.slice(0, all ? undefined : 3).map((e) => (
      <Line key={e.number + e.repo} class="nx-fe-pull" href={Line === 'a' ? pushPanel({ kind: 'gh', key: ghKey(e.repo, e.number) }) : undefined}>
        <span><span class="nx-fe-line">{e.text || `#${e.number}`}</span><small>#{e.number}{e.by && ` by ${e.by}`}</small></span><GitHubState item={e} />
      </Line>
    ))}
    {!all && entries.length > 3 && <button type="button" class="nx-fe-all" onClick={() => setAll(true)}>{entries.length - 3} more</button>}
  </>;
}

const usualDay = (n) => (n === null ? 'Its busiest day yet' : n < 1 ? 'Usually less than 1 a day' : `Usually ${num(Math.round(n))} a day`);
function Links({ entries, site }) {
  const [all, setAll] = useState(false);
  const Line = entries.length > 1 ? 'a' : 'span';
  return <>
    {entries.slice(0, all ? undefined : 3).map((e) => (
      <Line key={e.name} class="nx-fe-pull" href={Line === 'a' ? pushPanel({ kind: 'link', key: linkKey(site, e.name) }) : undefined}>
        <span>
          <span class="nx-fe-line">{!e.first ? `${e.name} brought ${plural(e.value, 'visit')}` : e.value === 1 ? `First visit from ${e.name}` : `${e.name} brought its first ${num(e.value)} visits`}</span>
          <small>{e.first ? !/^(\(.*|direct|unknown)$/i.test(e.from) && `From ${e.from}` : usualDay(e.usual)}</small>
        </span>
      </Line>
    ))}
    {!all && entries.length > 3 && <button type="button" class="nx-fe-all" onClick={() => setAll(true)}>{entries.length - 3} more</button>}
  </>;
}

const BODY = {
  // Each link's first visits, or its busy day against the two weeks before it.
  link: ({ entries, product }) => <Links entries={entries} site={product.site} />,
  ship: ({ entries }) => {
    const deploys = entries.filter((e) => e.type === 'deploy').map((e) => tidyDeploy(e.text));
    const other = entries.filter((e) => e.type !== 'deploy');
    const versions = deploys.map((d) => d.version).filter(Boolean);
    const said = deploys.filter((d) => d.text).map((d) => d.text);
    return <>
      {other.map((e) => <span key={e.text} class="nx-fe-line">{e.text}</span>)}
      {deploys.length === 1 && <span class="nx-fe-line">{said[0] || versions[0]}</span>}
      {deploys.length > 1 && <span class="nx-fe-line">{plural(deploys.length, 'deploy')}</span>}
      {deploys.length > 1 && <small>{said.length ? some(said.reverse()) : versions.length > 1 ? `${versions[0]} to ${versions.at(-1)}` : ''}</small>}
    </>;
  },
  issue: ({ entries }) => <Raised entries={entries} />,
  pull: ({ entries }) => <Raised entries={entries} />,
  talk: ({ entries }) => <>
    {entries.slice(0, 2).map((e) => <span key={e.text} class="nx-fe-quote"><span>{e.text.replace(/^Your .+? post: |^(Reddit|Hacker News|Product Hunt|DEV|Lobsters|X|LinkedIn|Bluesky)( r\/\S+)?: /, '')}</span></span>)}
    {entries.length > 2 && <small>and {entries.length - 2} more</small>}
  </>,
  note: ({ entries }) => <>
    {entries.slice(0, 2).map((e) => <span key={e.text} class="nx-fe-line">{e.text}</span>)}
    {entries.length === 1 && entries[0].detail && <small>{entries[0].detail}</small>}
    {entries.length > 2 && <small>and {entries.length - 2} more</small>}
  </>,
};
BODY.said = BODY.note;
const some = (list) => list.slice(0, 2).join(' · ') + (list.length > 2 ? ` and ${list.length - 2} more` : '');

/* ---------- Beside the feed ---------- */

// Your products, one line each: visits under the name, the main result at the end. Never
// added together. Each opens to what it's made of: its store listings and the public repos you show.
// Repos of no product are a line of their own, last. What you opened stays open.
// `stories`: site id → its 28-day story, for the visits.
// "Desktop downloads" in the middle of a line, but "App Store downloads".
const plainLabel = (s) => s.replace(/^[A-Z](?=[a-z])(?!pp Store)/, (c) => c.toLowerCase());

export function Products({ sites, stories, loading, feed, viewer }) {
  const known = feed.data?.products || [];
  const repos = feed.data?.openSource || [];
  const [open, setOpen] = usePersistent('products-open', {});
  const flip = (key) => setOpen({ ...open, [key]: !open[key] });
  const rows = [
    ...sites.map((s) => {
      const p = known.find((x) => x.site === s.id);
      const story = stories[s.id];
      const visits = story ? { value: story.value, label: story.metric === 'sessions' ? 'visits' : 'search clicks', previous: story.change === null ? null : story.previous } : null;
      return { key: `site:${s.id}`, site: s, label: p?.label || s.label, note: s.demo ? 'Sample data' : s.shared ? `Shared by ${s.shared.by}` : s.host, href: hrefFor(s.id, s.shared ? 'timeline' : 'story'), visits, stores: p?.stores, result: p?.result, reading: loading && !story };
    }),
    ...known.filter((p) => !p.site).map((p) => ({ key: p.key, site: { label: p.label }, label: p.label, note: 'No website', href: `#/feed?of=${encodeURIComponent(p.key)}`, stores: p.stores, result: p.result })),
  ];
  const loose = repos.filter((x) => !rows.some((r) => r.key === x.owner));
  return (
    <section class="nx-home-sec k-sites" aria-label="Your products">
      <h2>Your products <span class="nx-home-note">last 28 days</span>{!viewer && <a class="nx-home-add" href="#/account?tab=sites&edit=new"><Icon name="plus" size={13} />Add</a>}</h2>
      <div class="nx-side-list">
        {rows.map((r) => {
          const main = [r.result, r.visits].find((x) => x?.value > 0);
          const what = main && plainLabel(main.label);
          const was = main?.previous === null || main?.previous === undefined ? '' : `, was ${num(main.previous)}`;
          return (
            <Product key={r.key} id={r.key} label={r.label} open={open[r.key]} onFlip={() => flip(r.key)} stores={r.stores} repos={repos.filter((x) => x.owner === r.key)}>
              <a class="nx-side-row" href={r.href} title={[r.note, main && `${num(main.value)} ${what} in 28 days${was}`].filter(Boolean).join('. ') || undefined}>
                <SiteIcon site={r.site} />
                <span class="nx-side-name"><b>{r.label}</b></span>
                {main ? <span class="nx-side-n"><b>{num(main.value)}</b> <small>{what}</small></span> : r.reading && <small class="nx-side-end">Reading…</small>}
              </a>
            </Product>
          );
        })}
        {loose.length > 0 && (
          <Product id="open-source" label="Open source" open={open['open-source']} onFlip={() => flip('open-source')} repos={loose.slice(0, 5)}>
            <button type="button" class="nx-side-row" onClick={() => flip('open-source')} tabIndex={-1} aria-hidden="true">
              <BrandTile name="github" />
              <span class="nx-side-name"><b>Open source</b></span>
              <small class="nx-side-end">{plural(loose.length, 'repo')}</small>
            </button>
          </Product>
        )}
      </div>
      {feed.data?.github && !viewer && <p class="nx-side-links">
        {loose.length > 5 && <a class="nx-home-more" href="#/github">All your repos →</a>}
        <a class="nx-home-more" href="#/account?i=github">{repos.length ? 'Choose repos →' : 'Choose open-source repos →'}</a>
      </p>}
    </section>
  );
}

// A product's line and, when it has parts, the button that opens them under it.
function Product({ id, label, open, onFlip, stores = [], repos = [], children }) {
  const parts = stores.length + repos.length > 0;
  const list = `parts-${id}`;
  return (
    <div class="nx-side-item">
      {children}
      {parts && <button type="button" class="nx-side-flip" aria-expanded={Boolean(open)} aria-controls={list} aria-label={`What’s in ${label}`} title={open ? 'Hide what’s in it' : 'Show what’s in it'} onClick={onFlip}><Icon name="chevron" size={14} /></button>}
      {parts && open && (
        <div class="nx-side-parts" id={list}>
          {stores.map((x) => <Listing key={x.id} x={x} twice={stores.some((y) => y !== x && y.via[0] === x.via[0])} />)}
          {repos.map((r) => <Repo key={r.name} r={r} of={label} />)}
        </div>
      )}
    </div>
  );
}

// What's behind it (its rating, its open issues) is in its tip and on its own page.
function Part({ href, title, brand, name, under, end }) {
  return (
    <a class="nx-side-row sub" href={href} title={[title, under].filter(Boolean).join('. ')}>
      <BrandTile name={brand} small />
      <span class="nx-side-name"><span>{name}</span></span>
      {end && <small class="nx-side-end">{end}</small>}
    </a>
  );
}

// A store it's in, by the store's name; two in one store go by their own (`twice`).
function Listing({ x, twice }) {
  const rated = x.ratings > 0 && x.rating !== null && `${num(x.rating)} out of 5, ${plural(x.ratings, 'rating')}`;
  const used = x.users > 0 && `${num(x.users)}${x.usersPlus ? '+' : ''} ${x.users === 1 ? 'user' : 'users'}`;
  return <Part href={`#/extensions?item=${encodeURIComponent(x.id)}`} title={x.name} brand={brandOf([x])} name={twice ? x.name : placesOf([x], brandNames)[0]} under={used && rated} end={used || rated} />;
}

// A public repo you show on Home (Account → GitHub): its stars, and what's open or was downloaded.
// Under a product of the same name (`of`), that name would only repeat.
const plainName = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function Repo({ r, of }) {
  const moved = [r.downloads > 0 && plural(r.downloads, 'download'), r.issuesOpen > 0 && plural(r.issuesOpen, 'open issue'), r.pullsOpen > 0 && plural(r.pullsOpen, 'open pull request')].filter(Boolean).join(' · ');
  return <Part href={`#/github?repo=${encodeURIComponent(r.name)}`} title={[r.name, r.description].filter(Boolean).join(': ')} brand="github" name={plainName(of) === plainName(r.short) ? 'GitHub' : r.short}
    under={moved} end={`${plural(r.stars, 'star')}${r.starsGained > 0 ? `, ${num(r.starsGained)} new` : ''}`} />;
}
