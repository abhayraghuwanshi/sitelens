import { BRAND_NAMES } from '../../shared/brand-marks.js';
import { DayLine } from '../src/components/PostCards.jsx';
import { Glyph, ICON } from './looks.jsx';

// Something nearly full: how much is used, the days up to now, what to do, and where that's done.
export function LimitSheet({ is, w, close }) {
  const f = w.figure;
  const place = BRAND_NAMES[w.logo] || 'where it’s hosted';
  return (
    <div class={`cover cover-${is}`} role="dialog" aria-modal="true" aria-label={w.title}>
      <button type="button" class="scrim dark" aria-label="Close" onClick={close} />
      <div class="card goals thing">
        <header><span class="grow"><h2 class="one">{f?.label || w.title}</h2><small class="one">{w.app}, for {w.product}</small></span><button type="button" class="round" aria-label="Close" onClick={close}><Glyph d={ICON.close} size={18} width={2} /></button></header>
        <div class={`scrolls limit-now${w.full ? ' down' : ''}`}>
          {f && <div class="facts"><p><b>{f.value}</b><small>{f.note}</small></p><p><b>{f.mark}%</b><small>is where it warns</small></p></div>}
          {f?.days.length > 1 && <><h3>Last {f.days.length} days</h3><DayLine days={f.days} mark={f.mark} from={`${f.days.length - 1} days ago`} to="Today" last={new Date().toISOString().slice(0, 10)} /></>}
          <p>{w.app} on {w.detail.split(' on ').slice(1).join(' on ')}</p>
        </div>
        {w.url && <div class="thing-to"><a class="wide main" draggable={false} href={w.url} target="_blank" rel="noopener">Open {place}</a></div>}
      </div>
    </div>
  );
}
