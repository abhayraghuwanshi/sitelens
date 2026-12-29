// The bar at the bottom. On Home it holds Home and Trends; inside Trends, Home and one icon for each
// number, which scroll sideways when they don't all fit. The owl opens sites, days and settings.
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Glyph, ICON, Owl } from './looks.jsx';
import { Slide, still } from './motion.jsx';
import { iconOf, tabName } from './trends.js';

export function Bar({ tab, go, numbers, metric, pick, site, panel, toggle }) {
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
      {tab !== 'settings' && <button type="button" class="owl" aria-expanded={panel} aria-label={`${site?.name || 'All sites'}, change site or dates, or open settings`} onClick={toggle}><Owl />{site && !trends && <span>{site.name}</span>}</button>}
    </nav>
  );
}

function Numbers({ numbers, metric, pick }) {
  const row = useRef(null);
  const seen = useRef(false);
  useLayoutEffect(() => {
    const b = row.current.querySelector('[aria-pressed=true]');
    if (b) row.current.scrollTo({ left: b.offsetLeft - (row.current.clientWidth - b.offsetWidth) / 2, behavior: seen.current && !still() ? 'smooth' : 'auto' });
    seen.current = true;
  }, [metric, numbers.length]);
  return (
    <div class="t-nums" ref={row} role="group" aria-label="Numbers">
      <Slide on={`${metric}${numbers.length}`} />
      {numbers.map((n) => <button type="button" key={n.id} aria-pressed={n.id === metric} aria-label={n.name} onClick={() => pick(n.id)}><Glyph d={iconOf(n)} size={24} width={1.7} /><span>{tabName(n.name)}</span></button>)}
    </div>
  );
}
