// The bar at the bottom. On Home it holds Home and Trends; inside Trends, Home and one icon for each
// number, which scroll sideways when they don't all fit. The owl opens the panel: products, days and settings.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { useData } from './data.js';
import { homePath } from './home.js';
import { Glyph, ICON, Owl } from './looks.jsx';
import { Slide, still } from './motion.jsx';
import { choose, useSkin } from './skin.js';
import { iconOf, RANGES, tabNames } from './trends.js';

export function Bar({ tab, go, numbers, metric, pick, name, panel, toggle }) {
  const trends = tab === 'timeline' && numbers.length > 0;
  const home = <button type="button" aria-current={tab === 'home' ? 'page' : undefined} onClick={() => go('home')}><Glyph d={ICON.home} size={24} width={2} /><span>Home</span></button>;
  return (
    <nav class="bar" aria-label="Main">
      {trends ? <div class="tabs-pill t-pill">{home}<i class="t-divide" /><Numbers numbers={numbers} metric={metric} pick={pick} /></div> : (
        <div class="tabs-pill">
          <Slide on={tab} />
          {home}
          <button type="button" aria-current={tab === 'timeline' ? 'page' : undefined} onClick={() => go('timeline')}><Glyph d={ICON.time} size={24} width={1.6} /><span>Trends</span></button>
        </div>
      )}
      {tab !== 'settings' && <button type="button" class="owl" aria-expanded={panel} aria-label={`${name}, change ${tab === 'home' ? 'product' : 'site or dates'}, or open settings`} onClick={toggle}><Owl /></button>}
    </nav>
  );
}

function Numbers({ numbers, metric, pick }) {
  const row = useRef(null);
  const seen = useRef(false);
  const names = tabNames(numbers);
  useLayoutEffect(() => {
    const b = row.current.querySelector('[aria-pressed=true]');
    if (b) row.current.scrollTo({ left: b.offsetLeft - (row.current.clientWidth - b.offsetWidth) / 2, behavior: seen.current && !still() ? 'smooth' : 'auto' });
    seen.current = true;
  }, [metric, numbers.length]);
  return (
    <div class="t-nums" ref={row} role="group" aria-label="Numbers">
      <Slide on={`${metric}${numbers.length}`} />
      {numbers.map((n) => <button type="button" key={n.id} aria-pressed={n.id === metric} aria-label={n.name} onClick={() => pick(n.id)}><Glyph d={iconOf(n)} size={24} width={1.7} /><span>{names[n.id]}</span></button>)}
    </div>
  );
}

// Out of the owl: whose day or numbers you see, which days, and the few things you set. Home has every
// product and repo, Trends the sites with numbers.
export function Panel({ is, home, of, site, sites, look, range, setSite, setRange, add, settings, goals }) {
  const products = useData(home ? homePath(of) : '').data?.products || sites.map((s) => ({ key: `site:${s.id}`, name: s.name }));
  const all = home ? [{ id: '', name: 'All products' }, ...products.map((p) => ({ id: p.key, name: p.name }))] : [{ id: 'all', name: 'All sites' }, ...sites];
  const on = home ? of : site;
  const skin = useSkin();
  return (
    <div class={`panel panel-${is}`} role="group" aria-label={home ? 'Products and settings' : 'Sites, dates and settings'}>
      <div class="strip">
        <Slide on={`${on}${all.length}`} />
        {all.map((s) => <button type="button" key={s.id} class="site" aria-pressed={on === s.id} onClick={() => (home ? look : setSite)(s.id)}>{s.name}</button>)}
      </div>
      {setRange && <div class="ranges"><Slide on={range} />{RANGES.map(([id, label]) => <button type="button" key={id} aria-pressed={range === id} onClick={() => setRange(id)}>{label}</button>)}</div>}
      <div class="panel-end">
        {add && <Item icon="plus" text="Add something you did" onClick={add} wide />}
        <Item icon="settings" text="Settings" onClick={settings} />
        {goals && <Item icon="goal" text="Goals" onClick={goals} />}
        <Item icon={skin === 'dark' ? 'sun' : 'moon'} text={skin === 'dark' ? 'Light' : 'Dark'} label={`Change to ${skin === 'dark' ? 'light' : 'dark'}`} onClick={() => choose(skin === 'dark' ? 'light' : 'dark')} />
      </div>
    </div>
  );
}
const Item = ({ icon, text, label, onClick, wide }) => <button type="button" aria-label={label} class={wide ? 'to-settings to-add' : 'to-settings'} onClick={onClick}><Glyph d={ICON[icon]} size={22} width={1.6} />{text}</button>;
