import { useEffect, useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { Access, Section } from './ConnectionKit.jsx';

// Keywords, Product Hunt launches and the Reddit / Product Hunt credentials (Settings → Mentions).
export function MentionsSettings() {
  const data = useAsync(() => api.get('/mentions?range=7d'), []);
  const [keywords, setKeywords] = useState('');
  const [slugs, setSlugs] = useState('');
  const [minPoints, setMinPoints] = useState('0');
  const [reddit, setReddit] = useState({ id: '', secret: '' });
  const [phToken, setPhToken] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/mentions/settings').then((s) => {
      setKeywords(s.keywords.map((k) => (k.scope ? `${k.term} | ${k.scope}` : k.term)).join('\n'));
      setSlugs(s.phSlugs.join('\n'));
      setMinPoints(String(s.minPoints));
    }).catch(() => {});
  }, []);

  async function run(fn, ok) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      const errors = Object.values(r?.errors || {});
      setMsg(errors.length ? { ok: false, text: errors.join(' · ') } : { ok: true, text: ok });
      data.reload();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: err.message });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
  const saveSettings = (e) => {
    e.preventDefault();
    run(() => api.post('/mentions/settings', {
      keywords: lines(keywords).map((l) => {
        const [term, scope] = l.split('|').map((x) => x.trim());
        return scope ? { term, scope } : { term };
      }),
      phSlugs: lines(slugs),
      minPoints: Number(minPoints) || 0,
    }), 'Saved. The next sync picks up new terms.');
  };
  const saveReddit = (e) => {
    e.preventDefault();
    run(() => api.post('/mentions/credentials', { redditClientId: reddit.id, redditClientSecret: reddit.secret }), 'Reddit connected and synced.')
      .then((saved) => saved && setReddit({ id: '', secret: '' }));
  };
  const savePh = (e) => {
    e.preventDefault();
    run(() => api.post('/mentions/credentials', { productHuntToken: phToken }), 'Product Hunt token saved and synced.').then((saved) => saved && setPhToken(''));
  };

  const src = data.data?.sources;
  const ignored = data.data?.ignored || [];
  const derived = (data.data?.terms || []).filter((t) => !t.origins.every((o) => o === 'keyword') && !ignored.includes(t.term));

  return (
    <>
      <Section title="What to look for" sub="Your sites, repos and extensions are looked up by name already.">
        <Access keyed>
          {derived.length > 0 && <p class="row gap-6 m-0">{derived.map((t) => <span class="chip" key={t.term}>{t.term}</span>)}</p>}
          {ignored.length > 0 && (
            <p class="note m-0">
              Not searched, because {ignored.length === 1 ? 'it’s an everyday word' : 'they’re everyday words'}: {ignored.join(', ')}.
              Add a longer name below, like <code>k8s diagram</code>.
            </p>
          )}
          <form class="cx-key-form" onSubmit={saveSettings}>
            <label class="field m-0">More words to look for, one per line
              <textarea rows={3} value={keywords} onInput={(e) => setKeywords(e.currentTarget.value)} placeholder={'acme invoices\nacme for freelancers'} />
              <span class="note">Add <code>| site:&lt;id&gt;</code>, <code>| repo:owner/name</code> or <code>| ext:&lt;id&gt;</code> to tie one to a chart.</span>
            </label>
            <label class="field m-0">Product Hunt launches to follow, one per line
              <textarea rows={2} value={slugs} onInput={(e) => setSlugs(e.currentTarget.value)} placeholder="https://www.producthunt.com/posts/acme" />
            </label>
            <label class="field m-0">Points a post needs before you’re told
              <input type="number" min="0" value={minPoints} onInput={(e) => setMinPoints(e.currentTarget.value)} />
            </label>
            <div class="row"><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
          </form>
        </Access>
        {msg && <p class={`small m-0 ${msg.ok ? 'text-good' : 'text-bad'}`} role="status">{msg.text}</p>}
      </Section>

      <Section title="Where it looks" sub="Hacker News needs nothing. The other two each need a free key.">
        <div class="cx-access">
          <div class="cx-access-key">
            <Source name="Reddit" on={src?.reddit.ready} from={src?.reddit.credentialSource} env="REDDIT_CLIENT_ID" busy={busy}
              onRemove={() => run(() => api.post('/mentions/credentials', { redditClientId: '' }), 'Removed.')} />
            <form class="row" onSubmit={saveReddit}>
              <input autocomplete="off" placeholder="Client ID" value={reddit.id}
                onInput={(e) => setReddit({ ...reddit, id: e.currentTarget.value })} aria-label="Reddit client ID" />
              <input type="password" autocomplete="off" placeholder="Secret" value={reddit.secret}
                onInput={(e) => setReddit({ ...reddit, secret: e.currentTarget.value })} aria-label="Reddit secret" />
              <button class="btn" type="submit" disabled={busy || !reddit.id.trim()}>Connect</button>
            </form>
          </div>
          <div class="cx-access-key">
            <Source name="Product Hunt" on={src?.ph.hasToken} from={src?.ph.credentialSource} env="PRODUCTHUNT_TOKEN" busy={busy}
              onRemove={() => run(() => api.post('/mentions/credentials', { productHuntToken: '' }), 'Removed.')} />
            <form class="row" onSubmit={savePh}>
              <input type="password" autocomplete="off" placeholder="Developer token" value={phToken}
                onInput={(e) => setPhToken(e.currentTarget.value)} aria-label="Product Hunt token" />
              <button class="btn" type="submit" disabled={busy || !phToken.trim()}>Save</button>
            </form>
          </div>
        </div>
      </Section>
    </>
  );
}

// One place it looks: whether it's connected, and taking its key away again.
const Source = ({ name, on, from, env, busy, onRemove }) => (
  <div class="cx-section-head">
    <span class="cx-key-text"><b>{name}</b><span class="small muted">{!on ? 'Not connected' : from === 'env' ? <>Connected, from <code>{env}</code> in .env</> : 'Connected'}</span></span>
    {from === 'settings' && <button class="btn ghost danger" type="button" disabled={busy} onClick={onRemove}>Remove</button>}
  </div>
);
