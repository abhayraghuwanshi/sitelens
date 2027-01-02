import { useEffect, useState } from 'preact/hooks';
import { Add } from './Add.jsx';
import { Ask } from './Ask.jsx';
import { Bar, Panel } from './Bar.jsx';
import { forgetNumbers, useData, useOld, warm } from './data.js';
import { Goals } from './Goals.jsx';
import { homePath } from './home.js';
import { Home } from './Home.jsx';
import { Leaving, still } from './motion.jsx';
import { LimitSheet } from './LimitSheet.jsx';
import { LinkSheet } from './LinkSheet.jsx';
import { useNav, Views } from './nav.jsx';
import { Settings, SETUP } from './Settings.jsx';
import { back, covers, cross, edit, isSetting, pageOf, pagesOf, push, root, set, shut, siteOf, start, stillOn, swap } from './stack.js';
import { CAN_SET, DESK, Empty, Trouble } from './states.jsx';
import { useSkin } from './skin.js';
import { ThingSheet } from './ThingSheet.jsx';
import { Deep } from './TrendDeep.jsx';
import { trendPath, Trends, useMenu } from './Trends.jsx';
import { RANGES } from './trends.js';
import { since } from './words.js';

// What each tab was about, so the app opens on the same products. Private windows may refuse storage.
const kept = () => { try { return JSON.parse(localStorage.getItem('kauzl-phone')) || {}; } catch { return {}; } };
const keep = (v) => { try { localStorage.setItem('kauzl-phone', JSON.stringify(v)); } catch { /* fine without it */ } };
function opening() {
  const { of = '', site = 'all', metric = '', range } = kept();
  return start({ of }, { site, metric, range: RANGES.some(([id]) => id === range) ? range : '28d' });
}

// A limit and a link have sheets of their own; a post, a GitHub issue or anything else is read in one.
const kindOf = (it) => (it.limit ? 'limit' : it.post || it.item || it.thing ? 'thing' : 'link');
const top = (smooth) => scrollTo({ top: 0, behavior: smooth && !still() ? 'smooth' : 'auto' });

export function Phone() {
  const { nav, page, sheet, go, root: me, slide } = useNav(opening);
  const [fresh, setFresh] = useState(0);
  const [home, trends] = [nav.home[0], nav.timeline[0]];
  // Home is asked for with the menu, not after it: the app opens on it.
  useState(() => warm(homePath(home.of)));
  const menu = useData('/phone?site=all');
  const setup = useData(CAN_SET && isSetting(page) ? SETUP : '');
  // A product has one name, the one it has on Home.
  const names = useData(homePath(home.of)).data?.products || [];
  const named = (s) => ({ ...s, name: names.find((p) => p.key === `site:${s.id}` || p.key === s.id)?.name || s.name });
  const sites = (menu.data?.sites || []).map(named);
  const webs = sites.filter((s) => !s.alone); // goals and posts belong to a website
  useSkin();
  useEffect(() => keep({ of: home.of, site: trends.site, metric: trends.metric, range: trends.range }), [home.of, trends.site, trends.metric, trends.range]);

  // The bar and the panel are about the page they're on, also while Settings covers it.
  const base = pagesOf(nav).findLast((e) => !covers(e)) || home;
  const at = useMenu(base, menu.data);
  const site = sites.find((s) => s.id === (base.page === 'trends' ? base.site : siteOf(base.of, sites)));
  const web = webs.find((s) => s.id === site?.id);
  const next = pageOf(cross(nav, nav.tab === 'home' ? 'timeline' : 'home', sites));
  useEffect(() => {
    // The other tab loads early, so changing to it is instant.
    if (covers(page) || !menu.data) return undefined;
    const id = setTimeout(() => {
      if (next.page === 'home') { warm(homePath(next.of)); return; }
      warm(`/phone?${new URLSearchParams({ site: next.site })}`);
      if (next.metric) warm(trendPath(next));
    }, 900);
    return () => clearTimeout(id);
  }, [nav.tab, page.id, next.of, next.site, Boolean(menu.data)]);

  const close = () => go(shut);
  const goBack = () => go(back);
  const open = (entry) => go((s) => push(s, entry));
  const show = (it) => open({ sheet: kindOf(it), it });
  // A number opens as a page over the one you're on, never as the other tab.
  // `asked`: it shows that number also when Trends has it turned off.
  const graph = (to) => open({ page: 'trends', metric: 'visits', range: trends.range, ...to, asked: to.metric || 'visits' });
  // Turned off while it's the number on screen: on to the first one left.
  const turnedOff = (places, id) => go((s) => edit(s, (e) => (e.page === 'trends' && e.asked === id && places.includes(e.site || 'all') ? { ...e, asked: '', metric: e.metric === id ? '' : e.metric } : e)));
  const ask = (topic) => open({ sheet: 'ask', topic, site: web?.id || 'all', name: site?.name || 'All sites' });
  // Other choices on the page you're on start at its top.
  const choose = (patch) => { top(); go((s) => set(s, patch)); };
  const pick = (metric) => { top(); go((s) => set(shut(s), { metric })); };
  const tap = (tab) => {
    if (tab !== nav.tab) go((s) => cross(s, tab, sites));
    else if (pagesOf(nav).length > 1) go(root);
    else if (sheet) close();
    else top(true);
  };
  // Added, connected or removed something: the numbers are asked for again. What's gone isn't looked at any more.
  const changed = (gone) => {
    forgetNumbers();
    setFresh((n) => n + 1);
    menu.retry();
    if (gone) go((s) => edit(s, (e) => (e.of === gone ? { ...e, of: '' } : e.site === gone || `site:${e.site}` === gone ? { ...e, site: 'all' } : e)));
  };
  const start_ = CAN_SET ? () => open({ page: 'add' }) : null;

  const draw = (e) => {
    if (isSetting(e)) return <Settings here={e} canSet={CAN_SET} setup={setup} go={go} goals={(s) => open({ sheet: 'goals', site: s })} changed={changed} />;
    if (e.page === 'deep') return <Deep {...e} sites={sites} show={show} back={goBack} go={(id, list) => graph({ site: id, list })} />;
    if (menu.error && !menu.data) return <Trouble error={menu.error} retry={menu.retry} />;
    if (!menu.data) return <div class="wait" role="status" aria-label="Loading" />;
    if (e.page === 'home' && sites.length) return <Home of={e.of} sites={sites} look={(of) => choose({ of })} open={open} graph={graph} show={show} ask={ask} fresh={fresh} back={e.id === home.id ? null : goBack} add={sites.every((s) => s.id === 'demo') ? start_ : null} />;
    if (!sites.length && !menu.data.numbers.length) return <Empty add={start_} />;
    return (
      <Trends here={e} all={menu.data} named={named} pick={pick} change={(patch) => go((s) => set(s, patch, e.id))} ask={ask} show={show} open={open}
        back={e.id === trends.id || e.id === home.id ? null : goBack} every={e.id === page.id && sheet?.sheet === 'every'} setEvery={(on) => (on ? open({ sheet: 'every' }) : close())} />
    );
  };
  const panel = sheet?.sheet === 'panel';
  const of = (kind) => (sheet?.sheet === kind ? sheet : null);

  return (
    <div class="phone" ref={me}>
      <Views nav={nav} slide={slide} draw={draw} />
      {panel && <button type="button" class="scrim" aria-label="Close" onClick={close} />}
      <Leaving on={of('panel')} ms={180}>{(_, is) => (
        <Panel is={is} home={base.page === 'home'} of={base.of} site={base.site} sites={sites} look={(key) => choose({ of: key })} range={base.range}
          setSite={(id) => choose({ site: id })} setRange={base.page === 'trends' && at.metric !== 'live' ? (range) => go((s) => set(s, { range })) : null}
          add={base.page === 'home' && sites.length > 0 ? () => go((s) => swap(s, { sheet: 'add', site: web?.id })) : null} settings={() => go((s) => swap(s, { page: 'main' }))}
          goals={CAN_SET && sites.length > 0 ? () => go((s) => swap(s, { sheet: 'goals', site: site || (sites.length === 1 ? sites[0] : null) })) : null} />
      )}</Leaving>
      {!isSetting(page) && <Old />}
      <Bar tab={nav.tab} go={tap} numbers={base.page === 'trends' ? at.numbers : []} metric={at.metric} pick={pick} covered={covers(page)}
        name={site?.name || (base.page === 'trends' ? 'All sites' : 'All products')} panel={panel} toggle={() => (panel ? close() : open({ sheet: 'panel' }))} />
      <Leaving on={of('ask')}>{(e, is) => <Ask key={e.id} is={is} topic={e.topic} site={e.site} name={e.name} close={close} />}</Leaving>
      <Leaving on={of('limit')}>{(e, is) => <LimitSheet is={is} w={e.it.limit} close={close} />}</Leaving>
      <Leaving on={of('thing')}>{(e, is) => <ThingSheet key={e.id} is={is} open={e.it} close={close} />}</Leaving>
      {/* The list it links to may be the one you came from. */}
      <Leaving on={of('link')}>{(e, is) => <LinkSheet key={e.id} is={is} link={e.it} graph={(to) => (page.page === 'trends' && page.site === to.site ? close() : graph(to))} close={close} />}</Leaving>
      <Leaving on={of('goals')}>{(e, is) => (
        <Goals is={is} sites={sites} site={e.site} turnedOff={turnedOff} pick={(s) => open({ sheet: 'goals', site: s, listed: true })} back={e.listed ? goBack : null} close={close}
          saved={() => { menu.retry(); go(stillOn(e.id, shut)); }} />
      )}</Leaving>
      <Leaving on={of('add')}>{(e, is) => (
        <Add is={is} sites={webs} site={e.site} close={close}
          done={(got) => { setFresh((n) => n + 1); go(stillOn(e.id, (s) => (got.kind === 'post' ? swap(s, { sheet: 'thing', it: { post: got.id } }) : back(s)))); }} />
      )}</Leaving>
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
