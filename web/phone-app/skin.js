// The app follows the phone's light or dark by itself (phone.css, and theme-color in phone.html).
// Only the iPhone app's clock has to be told.
import { useEffect } from 'preact/hooks';

const night = matchMedia('(prefers-color-scheme: dark)');

export function useSkin() {
  useEffect(() => {
    const tell = () => { window.Capacitor?.nativePromise?.('SystemBars', 'setStyle', { style: night.matches ? 'DARK' : 'LIGHT' }).catch(() => {}); };
    tell();
    night.addEventListener('change', tell);
    return () => night.removeEventListener('change', tell);
  }, []);
}
