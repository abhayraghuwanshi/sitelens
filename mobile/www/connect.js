// The app's first screen: sign in once, and from then on it goes straight to your
// numbers at kauzl.com. The sign-in itself is in KauzlViewController.swift.
(async () => {
  const $ = (id) => document.getElementById(id);
  const kauzl = (method) => window.Capacitor.nativePromise('Kauzl', method, {});
  // The owl glides from where it is to its next place: beside the words, or the middle.
  const owl = $('owl');
  const glide = (mid) => {
    if (owl.classList.contains('mid') === mid) return;
    const a = owl.getBoundingClientRect();
    owl.classList.toggle('mid', mid);
    const b = owl.getBoundingClientRect();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    owl.animate([{ transform: `translate(${a.left + a.width / 2 - b.left - b.width / 2}px, ${a.top + a.height / 2 - b.top - b.height / 2}px) scale(${a.width / b.width})` }, { transform: 'none' }], { duration: 560, easing: 'cubic-bezier(.32, .72, 0, 1)' });
  };
  const show = (id) => {
    for (const s of ['in', 'off']) { $(s).hidden = s !== id; $(s).classList.remove('leaving'); }
    document.body.classList.add('shown');
    glide(false);
  };
  // Your numbers are on their way: only the owl stays, as on Kauzl's own page.
  const leave = () => {
    for (const s of ['in', 'off']) $(s).classList.add('leaving');
    document.body.classList.remove('shown');
    glide(true);
  };
  const why = (text) => { $('why').textContent = text; $('why').hidden = !text; };
  const busy = (button, text, work) => async () => {
    const was = button.textContent;
    button.disabled = true; button.textContent = text;
    try { await work(); } finally { button.disabled = false; button.textContent = was; }
  };

  async function open() {
    sessionStorage.setItem('opened', String(Date.now()));
    try { await kauzl('open'); leave(); } catch { show('off'); }
  }

  $('google').onclick = busy($('google'), 'Signing in', async () => {
    why('');
    try {
      const { cancelled } = await kauzl('signIn');
      if (cancelled) return;
      localStorage.setItem('signed-in', '1');
      sessionStorage.setItem('opened', String(Date.now()));
      leave();
    } catch (err) { why(err.message); }
  });
  $('again').onclick = busy($('again'), 'Trying', open);

  // Two frames: the owl here is drawn before the launch screen over it goes.
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  await kauzl('drawn').catch(() => {});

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
