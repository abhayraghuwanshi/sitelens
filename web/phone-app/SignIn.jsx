// Signing in to another service from the phone. It opens the browser; what it changed shows when
// you come back.
import { useEffect } from 'preact/hooks';
import { signInLink } from './connections.js';
import { useData } from './data.js';
import { Wait } from './SettingsParts.jsx';
import { HOSTED } from './states.jsx';

const IN_APP = Boolean(globalThis.Capacitor);

export function useReturn(again) {
  useEffect(() => {
    const seen = () => { if (document.visibilityState === 'visible') again(); };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
}

export function SignIn({ to, label, after }) {
  const me = useData(HOSTED ? '/me' : '');
  if (HOSTED && !me.data) return <Wait of={me} what="your account" />;
  const href = signInLink(to, HOSTED ? me.data : null, IN_APP);
  if (!href) return <><p class="note">To connect this in the app, sign in to Kauzl first.</p><a class="main set-save" href="/login">Sign in</a></>;
  return (
    <>
      <a class="main set-save" href={href} target="_blank" rel="noopener">{label}</a>
      <p class="note">This opens your browser. {HOSTED && me.data.email ? `If it asks who you are, choose ${me.data.email}. ` : ''}{after} Then come back here.</p>
    </>
  );
}
