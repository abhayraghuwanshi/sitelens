// What the pages in Settings are made of.
import { useEffect, useRef, useState } from 'preact/hooks';
import { SiteIcon } from '../src/components/SiteIcon.jsx';
import { Glyph, ICON } from './looks.jsx';
import { iconOfApp } from './setup.js';

// A page inside Settings: a way back, a title, and a sheet.
export function Page({ title, icon, back, top, children }) {
  const head = useRef(null);
  useEffect(() => { if (!document.activeElement?.matches('input')) head.current?.focus({ preventScroll: true }); }, []);
  return (
    <>
      <header class="set-top">
        <button type="button" class="round" aria-label="Back" onClick={back}><Glyph d={ICON.back} size={20} width={2.2} /></button>
      </header>
      <div class="set-title">{icon}<h1 ref={head} tabIndex={-1}>{title}</h1></div>
      {top}
      <section class="sheet">{children}</section>
    </>
  );
}

export function Wait({ of, what = 'your apps' }) {
  if (of.error) return <><p class="note bad">{of.error.message || `Couldn’t load ${what}.`}</p><button type="button" class="wide" onClick={of.retry}>Try again</button></>;
  return <p class="note" role="status">Loading {what}</p>;
}

export const Row = ({ icon, name, sub, end, ...p }) => (
  <li><button type="button" class="set-row" {...p}>{icon}<span class="grow"><span class="one">{name}</span>{sub && <small class="one">{sub}</small>}</span>{end || <Glyph d={ICON.go} size={18} width={2.2} />}</button></li>
);

// An app's own icon: from its store page, else its website, else its first letter.
export function AppIcon({ app, big }) {
  const src = app.icon ?? iconOfApp(app);
  const [bad, setBad] = useState(false);
  // Google's pictures are refused (429) when asked for with the page's address.
  if (src && !bad) return <img referrerpolicy="no-referrer" class={big ? 'site-icon lg' : 'site-icon'} src={src} alt="" onError={() => setBad(true)} />;
  return <SiteIcon key={app.site || app.key} site={{ id: app.site, label: app.name, host: app.site && app.host }} large={big} />;
}
