// The app's first screen. It remembers your private link, checks that Kauzl
// answers, and opens it. Everything after that is Kauzl's own phone page.
(() => {
  const $ = (id) => document.getElementById(id);
  // Only an address on your own network, carrying the key `npm run phone` printed.
  const LINK = /https?:\/\/(?:192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[\w-]+\.local)(?::\d{2,5})?\/phone\?key=[a-f0-9]{24}(?![a-f0-9])/i;
  const kept = () => localStorage.getItem('link') || '';
  const show = (id) => { $('ask').hidden = id !== 'ask'; $('off').hidden = id !== 'off'; };
  const why = (text) => { $('why').textContent = text; $('why').hidden = !text; };

  // Asked through the iPhone itself, since a page can't read another address's answer.
  async function answer(link) {
    try {
      const res = await window.Capacitor.nativePromise('CapacitorHttp', 'request', { url: link, method: 'GET', headers: {}, disableRedirects: true, connectTimeout: 6000, readTimeout: 6000 });
      return res.status;
    } catch { return 0; }
  }

  async function open(link) {
    const status = await answer(link);
    if (status === 403) { localStorage.removeItem('link'); why('That link no longer works. Copy the new one from your computer.'); return show('ask'); }
    if (status < 200 || status >= 400) return show('off');
    localStorage.setItem('link', link);
    sessionStorage.setItem('opened', String(Date.now()));
    location.href = link;
  }
  const busy = (button, text, work) => async () => {
    const was = button.textContent;
    button.disabled = true; button.textContent = text;
    try { await work(); } finally { button.disabled = false; button.textContent = was; }
  };

  $('go').onclick = busy($('go'), 'Connecting', async () => {
    const link = $('link').value.match(LINK)?.[0];
    if (!link) return why('That doesn’t look like the link. It starts with http:// and has key= in it.');
    why('');
    localStorage.setItem('link', link);
    await open(link);
  });
  $('again').onclick = busy($('again'), 'Trying', () => open(kept()));
  $('change').onclick = () => { why(''); $('link').value = ''; show('ask'); };

  // Landing here right after opening Kauzl means it failed to load: don't bounce back and forth.
  const bounced = Date.now() - Number(sessionStorage.getItem('opened') || 0) < 8000;
  if (!kept()) show('ask');
  else if (bounced) show('off');
  else open(kept());
})();
