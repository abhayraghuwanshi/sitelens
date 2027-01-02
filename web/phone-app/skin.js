// Light or dark: the phone's own setting, until you choose the other one in the owl's panel. The page
// wears it as <html data-look> (public/phone-look.js puts it on before the first drawing).
import { useEffect, useState } from 'preact/hooks';
import { still } from './motion.jsx';

const KEY = 'kauzl-phone-look';
const PAGE = { light: '#e4e7ea', dark: '#0e1016' };
const night = matchMedia('(prefers-color-scheme: dark)');
const phones = () => (night.matches ? 'dark' : 'light');
let mine = ''; // your choice, where it isn't the phone's
try { mine = localStorage.getItem(KEY) || ''; } catch { /* fine without it */ }

export const chosen = (want, phone) => (want === phone ? '' : want); // back to the phone's own: it follows again
const now = () => mine || phones();

const watchers = new Set();
function wear() {
  const look = now();
  document.documentElement.dataset.look = look;
  document.querySelector('meta[name=theme-color]').content = PAGE[look];
  // The iPhone app's clock has to be told.
  window.Capacitor?.nativePromise?.('SystemBars', 'setStyle', { style: look.toUpperCase() }).catch(() => {});
  watchers.forEach((fn) => fn(look));
}
export function choose(want) {
  mine = chosen(want, phones());
  try { if (mine) localStorage.setItem(KEY, mine); else localStorage.removeItem(KEY); } catch { /* until the app closes, then */ }
  // One look fades into the other, on phones that can.
  if (document.startViewTransition && !still()) document.startViewTransition(wear); else wear();
}

export function useSkin() {
  const [look, set] = useState(now);
  useEffect(() => {
    watchers.add(set);
    wear();
    night.addEventListener('change', wear);
    return () => { watchers.delete(set); night.removeEventListener('change', wear); };
  }, []);
  return look;
}
