import { Fragment } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { api } from '../src/api.js';
import { Ask, AskButton } from './Ask.jsx';
import { signOut, useData, useOld, warm } from './data.js';
import { Goals } from './Goals.jsx';
import { Badge, Glyph, ICON, kindOf, Owl, skyOf } from './looks.jsx';
import { Line, liveLine } from './Line.jsx';
import { looksFor, Looked, Posts, Tabs } from './Look.jsx';
import { Roll, Rows, Slide, useLeaving } from './motion.jsx';
import { News, newsPath } from './News.jsx';
import { LimitSheet } from './LimitSheet.jsx';
import { LinkSheet } from './LinkSheet.jsx';
import { usePager } from './pager.js';
import { ago, gap, say, since } from './words.js';

const RANGES = [['today', 'Today'], ['7d', '7 days'], ['28d', '28 days'], ['90d', '3 months'], ['1y', '1 year']];
const LIVE_EVERY = 30_000;
// On kauzl.com there is no computer to keep running.
const HOSTED = location.protocol === 'https:';
// `npm run phone` over Wi-Fi only lets a phone look and add to the timeline (server/phone-door.mjs).
const CAN_SET = HOSTED || ['127.0.0.1', 'localhost'].includes(location.hostname);
const DESK = HOSTED ? 'kauzl.com' : 'Kauzl';

// The last view, so the app opens where you left it. Private windows may refuse storage.
const kept = () => { try { return JSON.parse(localStorage.getItem('kauzl-phone')) || {}; } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem('kauzl-phone', JSON.stringify(v)); } catch { /* fine without it */ } };

// "Went live" reads as "26 went live"; a name like "GA signup" keeps its capitals.
const lower = (s = '') => (/^(?!App Store)[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const q = (o) => new URLSearchParams(o).toString();

export function Phone() {
  const [view, setView] = useState(() => ({ site: 'all', metric: '', range: 'today', tab: 'home', ...kept() }));
  const [panel, setPanel] = useState(false);
  const [adding, setAdding] = useState(false);
  const [goaling, setGoaling] = useState(false);
  const [asking, setAsking] = useState(null);
  const [link, setLink] = useState(null);
  const [shown, setShown] = useState(null); // stays while the sheet slides away
  const [fresh, setFresh] = useState(0);
  const set = (patch) => setView((v) => { const next = { ...v, ...patch }; keep({ site: next.site, metric: next.metric, range: next.range }); return next; });
  // Home's feed is asked for with the menu, not after it: the app opens on it.
  useState(() => { if (view.tab === 'home') warm(newsPath(view.site === 'all' ? '' : `site:${view.site}`)); });
  const menu = useData(`/phone?${q({ site: view.site })}`);

  // A site that was removed, or a menu that no longer has the chosen number.
  useEffect(() => { if (!menu.waiting && menu.error?.kind === 'validation' && view.site !== 'all') set({ site: 'all' }); }, [menu.error]);
  const [last, setLast] = useState(null);
  useEffect(() => { if (menu.data) setLast(menu.data); }, [menu.data]);
  const numbers = menu.data?.numbers || last?.numbers || [];
  const sites = menu.data?.sites || last?.sites || [];
  // Opens on what matters: your first goal, else visits.
  const metric = numbers.some((n) => n.id === view.metric) ? view.metric
    : (numbers.find((n) => n.id.startsWith('goal:') && !n.quiet) || numbers.find((n) => n.id === 'visits') || numbers[0])?.id || '';
  const [top, low, ink] = skyOf(view.tab === 'timeline' ? metric : 'visits');
  useEffect(() => {
    // The other tab loads early, so changing to it is instant.
    if (!metric || view.tab === 'settings') return undefined;
    const next = view.tab === 'timeline' ? newsPath(view.site === 'all' ? '' : `site:${view.site}`)
      : metric === 'live' ? `/phone/live?${q({ site: view.site })}` : `/phone/number?${q({ site: view.site, metric, range: view.range })}`;
    const id = setTimeout(() => warm(next), 900);
    return () => clearTimeout(id);
  }, [metric, view.range, view.site, view.tab]);
  const panelIs = useLeaving(panel, 180);
  const addIs = useLeaving(adding, 260);
  const goalsIs = useLeaving(goaling, 260);
  const linkIs = useLeaving(Boolean(link), 260);
  const askIs = useLeaving(Boolean(asking), 260);
  // A row on Home opens its own site's number; going back to Home shows the sites you had there.
  const open = (to) => { scrollTo(0, 0); set({ tab: 'timeline', look: '', ...to, from: view.site }); };
  const show = (it) => { setShown(it); setLink(it); };
  // A product on Home is the site you're looking at, on Trends too. One without a website, or a
  // repo, is only on Home (`of`).
  const look = (key) => { scrollTo(0, 0); set(key.startsWith('site:') ? { site: key.slice(5), of: '', from: '' } : { site: 'all', of: key, from: '' }); };
  const go = (tab) => { if (tab !== view.tab) scrollTo(0, 0); set({ tab, look: '', ...(tab === 'home' && view.from ? { site: view.from, from: '' } : {}) }); setPanel(false); };
  useEffect(() => { document.querySelector('meta[name=theme-color]')?.setAttribute('content', top); }, [top]);
  const site = sites.find((s) => s.id === view.site);

  return (
    <div class="phone" style={{ '--sky-top': top, '--sky-low': low, '--ink-line': ink }}>
      <div class="sky" />
      {view.tab === 'settings' ? <Settings />
        : menu.error && !numbers.length ? <Trouble error={menu.error} retry={menu.retry} />
        : view.tab === 'home' && sites.length ? <News of={view.site === 'all' ? view.of || '' : `site:${view.site}`} sites={sites} look={look} open={open} show={show} add={() => setAdding(true)} ask={setAsking} fresh={fresh} />
          : !numbers.length ? (menu.data && !menu.waiting ? <Empty /> : <div class="wait" role="status" aria-label="Loading" />)
            : <Timeline site={view.site} metric={metric} range={view.range} numbers={numbers} first={view.look} pick={(id) => set({ metric: id })} ask={setAsking} />}
      {panel && <button type="button" class="scrim" aria-label="Close" onClick={() => setPanel(false)} />}
      {panelIs && (
        <div class={`panel panel-${panelIs}`} role="group" aria-label="Sites, dates and settings">
          <div class="strip">
            <Slide on={`${view.site}${sites.length}`} />
            {[{ id: 'all', name: 'All sites' }, ...sites].map((s) => <button type="button" key={s.id} class="site" aria-pressed={view.site === s.id} onClick={() => set({ site: s.id, of: '', from: '' })}>{s.name}</button>)}
          </div>
          {view.tab === 'timeline' && metric !== 'live' && (
            <div class="ranges"><Slide on={view.range} />{RANGES.map(([id, label]) => <button type="button" key={id} aria-pressed={view.range === id} onClick={() => set({ range: id })}>{label}</button>)}</div>
          )}
          <div class="panel-end">
            <button type="button" class="to-settings" onClick={() => go('settings')}><Glyph d={ICON.settings} size={22} width={1.6} />Settings</button>
            {CAN_SET && sites.length > 0 && <button type="button" class="to-settings" onClick={() => { setPanel(false); setGoaling(true); }}><Glyph d={ICON.goal} size={22} width={1.6} />Goals</button>}
          </div>
        </div>
      )}
      {view.tab !== 'settings' && <Old />}
      <nav class="bar" aria-label="Main">
        <div class="tabs-pill">
          <Slide on={view.tab} />
          <button type="button" aria-current={view.tab === 'home' ? 'page' : undefined} onClick={() => go('home')}><Glyph d={ICON.home} size={24} width={2} /><span>Home</span></button>
          <button type="button" aria-current={view.tab === 'timeline' ? 'page' : undefined} onClick={() => go('timeline')}><Glyph d={ICON.time} size={24} width={1.6} /><span>Trends</span></button>
        </div>
        {view.tab !== 'settings' && <button type="button" class="owl" aria-expanded={panel} aria-label={`${site?.name || 'All sites'}, change site or dates, or open settings`} onClick={() => setPanel(!panel)}><Owl />{site && <span>{site.name}</span>}</button>}
      </nav>
      {askIs && <Ask is={askIs} topic={asking} site={view.site} name={site?.name || 'All sites'} close={() => setAsking(null)} />}
      {linkIs && shown.limit && <LimitSheet is={linkIs} w={shown.limit} close={() => setLink(null)} />}
      {linkIs && !shown.limit && <LinkSheet is={linkIs} link={shown} graph={(to) => { setLink(null); open(to); }} close={() => setLink(null)} />}
      {goalsIs && <Goals is={goalsIs} sites={sites} site={goaling?.id ? goaling : site} close={() => setGoaling(false)} saved={menu.retry} />}
      {addIs && <Add is={addIs} sites={sites} site={view.site} close={() => setAdding(false)} done={() => { setAdding(false); setFresh((n) => n + 1); }} />}
    </div>
  );
}

// The numbers on screen are the last ones saved. Shows only if newer ones take a moment.
function Old() {
  const old = useOld();
  if (!old) return null;
  const { at, error, retry } = old;
  return (
    <p class={error ? 'old old-stuck' : 'old'} role="status">
      <span>{error?.kind === 'auth' ? 'Google needs you to sign in again on kauzl.com. ' : error ? `Can’t reach ${DESK} just now. ` : ''}These are from {since(at)}</span>
      {error ? <button type="button" onClick={retry}>Try again</button> : <small>Updating</small>}
    </p>
  );
}

export function Names({ numbers, metric, pick, label = 'Numbers' }) {
  const row = useRef(null);
  useEffect(() => {
    const b = row.current?.querySelector('[aria-pressed=true]');
    if (b) row.current.scrollTo({ left: b.offsetLeft - 90, behavior: 'smooth' });
  }, [metric, numbers.length]);
  return (
    <div class="names" ref={row} role="group" aria-label={label}>
      <Slide on={`${metric}${numbers.length}`} />
      {numbers.map((n) => <button type="button" key={n.id} aria-pressed={n.id === metric} onClick={() => pick(n.id)}>{n.id === 'live' && <i class="pulse" />}{n.name}</button>)}
    </div>
  );
}

// The Timeline is one number and its line, why it changed, and what you did around it.
// Whatever you pick, they change in place.
function Timeline({ site, metric, range, numbers, first, pick, ask }) {
  const pathOf = (id) => (id === 'live' ? `/phone/live?${q({ site })}` : `/phone/number?${q({ site, metric: id, range })}`);
  const path = pathOf(metric);
  const got = useData(path, { every: metric === 'live' ? LIVE_EVERY : 0 });
  const [tip, setTip] = useState(null);
  const [look, setLook] = useState(first || 'why');
  useEffect(() => setTip(null), [path]);
  const { data, error, waiting, retry } = got;
  const live = got.of.startsWith('/phone/live');
  const { root, page, turn } = usePager({ tabs: numbers.map((n) => n.id), on: metric, pick });
  // The numbers on either side load early, so a swipe has something to show.
  const near = numbers.findIndex((n) => n.id === metric);
  useEffect(() => {
    const id = setTimeout(() => [numbers[near + 1], numbers[near - 1]].forEach((n) => n && warm(pathOf(n.id))), 500);
    return () => clearTimeout(id);
  }, [site, metric, range, numbers.length]);
  const body = () => {
    if (error) return <Trouble error={error} retry={retry} />;
    if (!data) return <div class="wait" role="status" aria-label="Loading" />;
    if (data.value === null && !waiting) {
      if (live) return <p class="quiet">Google Analytics didn’t answer. It will try again in a moment.</p>;
      if (data.blocked && data.blocked.why !== 'later') return <Blocked {...data.blocked} />;
      return data.errors.length ? <Trouble error={{ status: 502, message: 'Google didn’t answer. It usually works again in a minute.' }} retry={retry} /> : <p class="quiet">No numbers here yet. Google can take a day or two to send the first ones.</p>;
    }
    const line = live ? liveLine(data.points.length ? data.points : [0, 0]) : data.line;
    const at = tip === null || !line ? null : line.points[tip];
    const value = at ? at.v : data.value;
    const name = numbers.find((n) => n.id === data.metric)?.name;
    const unit = live ? (at ? 'came that minute' : value === 1 ? 'person here now' : 'people here now') : data.unit[value === 1 ? 0 : 1] || lower(name);
    const looks = live ? [] : looksFor(data.metric);
    // The same tab stays open from one number to the next, when both have it.
    const on = looks.some(([id]) => id === look) ? look : looks[0]?.[0] || 'why';
    const text = at ? at.say : live ? 'In the last few minutes' : data.sentence.text;
    return (
      <div class={waiting ? 'now now-wait' : 'now'} aria-busy={waiting}>
        <Hero value={value} show={say(live ? Math.round(value) : value, data)} unit={unit} text={text} tone={at || live ? 'plain' : data.sentence.tone} touched={tip !== null} />
        {line && <Line line={line} color="var(--ink-line)" money={data.money} currency={data.currency} tip={tip} onTip={setTip} label={`${say(data.value, data)} ${unit}. ${text}`} />}
        <section class="sheet">
          <div class={looks.length ? 'look' : 'look look-none'}>
            {looks.length > 0 && <Tabs looks={looks} on={on} pick={setLook} />}
            <AskButton onClick={() => ask({ kind: data.metric || 'live', about: `${name || 'Live'}: ${say(data.value, data)} ${unit}. ${live ? '' : data.sentence.text}${data.days ? ` (${data.days.from} to ${data.days.to})` : ''}` })} />
          </div>
          <div class="fill">
            {live ? <LiveMore data={data} /> : on === 'why' ? <><Reasons data={data} /><Did site={data.site} metric={data.metric} name={name} />{data.errors.length > 0 && <p class="note">{[...new Set(data.errors)].join(', ')} didn’t answer, so this may be low.</p>}</> : on === 'posts' ? <><Behind {...data} /><Posts data={data} /></>
              : <><Behind {...data} /><Looked site={data.site} metric={data.metric} by={on} days={data.days} /></>}
          </div>
        </section>
      </div>
    );
  };
  return (
    <main class="home" ref={root}>
      <Names numbers={numbers} metric={metric} pick={pick} />
      <div class="page" ref={page}><Fragment key={turn}>{body()}</Fragment></div>
    </main>
  );
}

// An installs goal that's set but can't be read: what's in the way, and what to do.
function Blocked({ why }) {
  const [title, text] = {
    access: ['Sign in to see your installs', `Google only shares these with the account that publishes your extension. Open ${DESK} on your computer, go to Stores, and choose Sign in with Google. Installs show up here after that.`],
    off: ['Turn on install counts', 'In the Chrome Web Store Developer Dashboard, open your extension, then Store listing, and turn on Google Analytics. Installs are counted from that day.'],
    appkey: ['Add a key to see downloads', `Apple shares these only with a key from App Store Connect. Open ${DESK} on your computer, go to Connections, and choose App Store Connect.`],
    unlinked: ['No app or extension linked to this site', `Open ${DESK} on your computer, go to this site’s settings, and tick it under Distribution.`],
  }[why];
  return <section class="sheet blocked"><h2>{title}</h2><p>{text}</p></section>;
}

function Hero({ value, show, unit, text, tone, touched }) {
  return (
    <div class="hero">
      <p><Roll text={show} value={value} quick={touched} /> <span key={touched ? 'touch' : unit} class="swap">{unit}</span></p>
      <p key={touched ? 'touch' : text} class={`said said-${tone} swap`}>{text}</p>
    </div>
  );
}

function Reasons({ data }) {
  return (
    <>
      <Behind {...data} />
      {data.changes.length > 0 && (
        <>
          <h2>What changed</h2>
          <Rows items={data.changes} id={(c) => c.name} row={(c) => (
            <><Badge kind={c.place} /><span class="grow"><span class="one">{c.query ? `“${c.name}”` : c.name}</span>{c.hint && <small class="one">You posted there: {c.hint}</small>}</span><b class={c.place === 'rest' ? 'plain' : c.by > 0 ? 'good' : 'bad'}>{gap(c.by)}</b></>
          )} />
        </>
      )}
    </>
  );
}

// Old numbers never pass for new ones.
function Behind({ since, signIn }) {
  if (!since) return null;
  return <div class="behind"><b>No new numbers since {since}</b><p>{signIn ? `Google signed you out. Open ${DESK} on your computer, go to Settings and sign in to Google again.` : 'Google hasn’t answered since then. Kauzl keeps trying.'}</p></div>;
}

function LiveMore({ data }) {
  // The same visit keeps its row as it gets older: count repeats from the oldest up.
  const times = new Map();
  const feed = [...data.feed].reverse().map((x) => { const k = `${x.title}|${x.detail}`; times.set(k, (times.get(k) || 0) + 1); return { ...x, id: `${k}|${times.get(k)}` }; }).reverse();
  return (
    <>
      {data.facts.length > 0 && <h2>Last half hour</h2>}
      {data.facts.length > 0 && <div class="facts">{data.facts.map((x) => <p key={x.text}><b>{say(x.n)}</b><small>{x.text}</small></p>)}</div>}
      <h2>Just now</h2>
      <Rows className="two" items={feed} id={(x) => x.id} row={(x) => <><Badge kind={x.kind === 'win' ? 'win' : x.place} /><span class="grow"><span class="one">{x.title}</span><small class="one">{x.detail}</small></span><small>{ago(x.ago)}</small></>} />
      {!data.feed.length && <p class="quiet">Nobody in the last half hour.</p>}
    </>
  );
}

// What you put out in the last 3 months, and what this number did after each.
const FIRST = 6;
function Did({ site, metric, name }) {
  const { data, error, waiting } = useData(`/phone/timeline?${q({ site, metric })}`);
  const [all, setAll] = useState(false);
  const items = data && !waiting ? data.items : [];
  const groups = [];
  for (const i of all ? items : items.slice(0, FIRST)) { if (groups.at(-1)?.month !== i.month) groups.push({ month: i.month, items: [] }); groups.at(-1).items.push(i); }
  return (
    <div class="did">
      <h2>What you did lately</h2>
      {error ? <p class="quiet">Couldn’t load what you did.</p>
        : !data || waiting ? <p class="quiet" role="status">Loading</p>
        : !items.length ? <p class="quiet">Nothing yet. Add a post with the plus on Home, or connect GitHub on your computer to see releases here.</p>
        : <p class="note">{name} over 2 days, against usual</p>}
      {groups.map((g, i) => (
        <div key={g.month}>
          {i > 0 && <h3>{g.month}</h3>}
          <Rows className="two" items={g.items} id={(e) => e.id} row={(e) => <><Badge kind={kindOf(e)} /><span class="grow"><span class="one">{e.title}</span><small class="one">{e.when}{e.url ? `, ${new URL(e.url).hostname.replace(/^www\./, '')}` : ''}</small></span><b class={e.effect.tone}>{e.effect.text}</b></>} />
        </div>
      ))}
      {items.length > FIRST && !all && <button type="button" class="more" onClick={() => setAll(true)}>Show {items.length - FIRST} more</button>}
    </div>
  );
}

// Add a post or a note. A link to a known site becomes a post, so its visits can be matched.
function Add({ is, sites, site, close, done }) {
  const [text, setText] = useState('');
  const [to, setTo] = useState(site === 'all' ? sites[0]?.id : site);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const link = text.match(/https?:\/\/\S+/)?.[0] || '';
  const save = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const d = new Date();
      await api.post('/timeline', { url: link, text: text.replace(link, '').trim(), site: to, date: d.toLocaleDateString('en-CA') });
      done();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label="Add something you did">
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <form class="card" onSubmit={save}>
        <h2>What did you do?</h2>
        <textarea rows="3" value={text} onInput={(e) => setText(e.currentTarget.value)} placeholder="Paste a link to your post, or write a note" aria-label="A link or a note" autofocus />
        {sites.length > 1 && <div class="strip"><Slide on={to} />{sites.map((s) => <button type="button" key={s.id} class="site" aria-pressed={to === s.id} onClick={() => setTo(s.id)}>{s.name}</button>)}</div>}
        {error && <p class="note bad">{error}</p>}
        <button type="submit" class="main" disabled={!text.trim() || busy}>{busy ? 'Adding' : 'Add'}</button>
      </form>
    </div>
  );
}

// Always reachable, even when the numbers aren't: it's where you sign out.
function Settings() {
  return (
    <main class="home settings">
      <h1>Settings</h1>
      <section class="sheet">
        <h2>Account</h2>
        {HOSTED ? <Account /> : <p class="note">This is Kauzl on your own computer, so there’s no account to sign out of.</p>}
        <h2>Sites and Google</h2>
        {/* target=_blank leaves the iPhone app for the browser, which has its own sign-in. */}
        {HOSTED ? <><p class="note">Add a site or connect Google on the web. You may need to sign in there once.</p><a class="wide" href="/#/account?tab=sites" target="_blank" rel="noopener">Open kauzl.com</a></>
          : <p class="note">To add a site or connect Google, open {DESK} on your computer.</p>}
      </section>
    </main>
  );
}
function Account() {
  const { data, error, retry } = useData('/me');
  if (error) return <><p class="note bad">Couldn’t load your account.</p><button type="button" class="wide" onClick={retry}>Try again</button></>;
  if (!data) return <p class="note" role="status">Loading</p>;
  // Using Kauzl in this browser without an account: signing out there would delete its data.
  if (!data.email) return <><p class="note">You’re using Kauzl in this browser without an account.</p><a class="wide" href="/login">Sign in</a></>;
  return <><p class="note">Signed in as</p><p class="who">{data.email}</p><p class="note">Your last numbers are kept on this phone so the app opens with them. Signing out removes them.</p><SignOut /></>;
}

function SignOut() {
  const go = async (e) => { e.preventDefault(); const form = e.currentTarget; await signOut(); form.submit(); };
  return <form method="post" action="/logout" onSubmit={go}><button type="submit" class="wide bad">Sign out</button></form>;
}

function Empty() {
  return <div class="middle"><Owl size={44} /><h1>Nothing connected yet</h1><p>Open {DESK} on your computer and connect Google. Your numbers show up here by themselves.</p></div>;
}
function Trouble({ error, retry }) {
  const signIn = error.kind === 'auth' || error.status === 401;
  return (
    <div class="middle">
      <Owl size={44} />
      <h1>{signIn ? 'Google needs you to sign in again' : 'Couldn’t get your numbers'}</h1>
      <p>{signIn ? `Open ${DESK} on your computer and connect Google again. This page picks it up from there.` : error.status ? error.message : HOSTED ? 'Check that this phone is online, then try again.' : 'Check that Kauzl is running, then try again.'}</p>
      <button type="button" class="main" onClick={retry}>Try again</button>
    </div>
  );
}
