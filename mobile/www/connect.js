// The app's first screen: sign in once, and from then on it goes straight to your
// numbers at kauzl.com. The sign-in itself is in KauzlViewController.swift.
(async () => {
  const $ = (id) => document.getElementById(id);
  const kauzl = (method) => window.Capacitor.nativePromise('Kauzl', method, {});
  const show = (id) => { $('in').hidden = id !== 'in'; $('off').hidden = id !== 'off'; };
  const why = (text) => { $('why').textContent = text; $('why').hidden = !text; };
  const busy = (button, text, work) => async () => {
    const was = button.textContent;
    button.disabled = true; button.textContent = text;
    try { await work(); } finally { button.disabled = false; button.textContent = was; }
  };

  async function open() {
    sessionStorage.setItem('opened', String(Date.now()));
    try { await kauzl('open'); } catch { show('off'); }
  }

  $('google').onclick = busy($('google'), 'Signing in', async () => {
    why('');
    try {
      const { cancelled } = await kauzl('signIn');
      if (cancelled) return;
      localStorage.setItem('signed-in', '1');
      sessionStorage.setItem('opened', String(Date.now()));
    } catch (err) { why(err.message); }
  });
  $('again').onclick = busy($('again'), 'Trying', open);

  // Sent back here by Kauzl: signed out, or the session ran out.
  const back = await kauzl('sentBack').catch(() => ({}));
  if (back.out) {
    localStorage.removeItem('signed-in');
    why(back.error);
  }
  // Landing here right after opening Kauzl means it failed to load: don't bounce back and forth.
  const bounced = Date.now() - Number(sessionStorage.getItem('opened') || 0) < 8000;
  if (!localStorage.getItem('signed-in')) show('in');
  else if (bounced) show('off');
  else open();
})();
