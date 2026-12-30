// What the pages in Settings are made of.
import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND_MARKS } from '../../shared/brand-marks.js';
import { SiteIcon } from '../src/components/SiteIcon.jsx';
import { Glyph, ICON } from './looks.jsx';
import { Slide } from './motion.jsx';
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

export const Fail = ({ say }) => (say ? <p class="note bad" role="alert">{say}</p> : null);

// A service's own logo.
export const Mark = ({ name, big }) => (
  <span class={big ? 'set-mark lg' : 'set-mark'} aria-hidden="true">{Object.hasOwn(BRAND_MARKS, name) && <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: BRAND_MARKS[name] }} />}</span>
);

// One thing to fill in: words, a key (hidden as you type), a file, or a choice. `say` and `href`: where to find it.
export function Field({ f, value, file, set }) {
  const id = `set-${f.key}`;
  const read = async (e) => { const it = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (it) set(await it.text(), it.name); };
  return (
    <>
      <h2 id={id}>{f.label}</h2>
      {f.say && <p class="note">{f.say}</p>}
      {f.href && <a class="wide" href={f.href} target="_blank" rel="noopener">{f.open}</a>}
      {f.pick ? <div class="strip set-of" role="group" aria-labelledby={id}><Slide on={value} />{f.pick.map(([key, name]) => <button type="button" key={key} class="site" aria-pressed={value === key} onClick={() => set(key)}>{name}</button>)}</div>
        : f.file ? <label class="wide set-file"><span class="one">{file || 'Choose the file'}</span><input type="file" aria-labelledby={id} accept={f.file} onChange={read} /></label>
          : <input class="set-input" type={f.secret ? 'password' : 'text'} inputmode={f.number ? 'numeric' : undefined} aria-labelledby={id} placeholder={f.hint} autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck={false} value={value} onInput={(e) => set(e.currentTarget.value)} maxLength={4000} />}
    </>
  );
}

// An app's own icon: from its store page, else its website, else its first letter.
export function AppIcon({ app, big }) {
  const src = app.icon ?? iconOfApp(app);
  const [bad, setBad] = useState(false);
  // Google's pictures are refused (429) when asked for with the page's address.
  if (src && !bad) return <img referrerpolicy="no-referrer" class={big ? 'site-icon lg' : 'site-icon'} src={src} alt="" onError={() => setBad(true)} />;
  return <SiteIcon key={app.site || app.key} site={{ id: app.site, label: app.name, host: app.site && app.host }} large={big} />;
}
