// Trends follows the phone's light or dark; Home is still light only. The page behind, Safari's bar
// and the iPhone app's clock change with the screen that is open.
import { useEffect, useState } from 'preact/hooks';

const HOME = '#c6ddfb';
const PAGE = { light: '#e4e7ea', dark: '#0e1016' };
const night = matchMedia('(prefers-color-scheme: dark)');

export function useSkin(trends) {
  const [dark, setDark] = useState(night.matches);
  useEffect(() => {
    const change = () => setDark(night.matches);
    night.addEventListener('change', change);
    return () => night.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('on-trends', trends);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', !trends ? HOME : dark ? PAGE.dark : PAGE.light);
    window.Capacitor?.nativePromise?.('SystemBars', 'setStyle', { style: trends && dark ? 'DARK' : 'LIGHT' }).catch(() => {});
  }, [trends, dark]);
}
