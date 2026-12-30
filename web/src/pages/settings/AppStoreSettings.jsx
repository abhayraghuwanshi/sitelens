import { useEffect, useState } from 'preact/hooks';
import { formatRelative } from '@shared/format.js';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { dayLabel } from '../GitHub.jsx';
import { CHANGED, Section, Gets, Facts } from './ConnectionKit.jsx';

const AGAIN = 4000; // how often to ask while reports are being read

// App Store Connect: a team key (issuer ID, key ID, .p8 file) and the vendor
// number its sales reports are filed under, then the apps found in those
// reports. Built with ConnectionKit.
export function AppStoreSettings() {
  const status = useAsync(() => api.get('/app-store/status'), []);
  const s = status.data || {};
  const connected = Boolean(s.source);
  const [form, setForm] = useState({});
  const [key, setKey] = useState('');
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const value = (k) => form[k] ?? s[k] ?? '';
  const set = (k) => (e) => setForm({ ...form, [k]: e.currentTarget.value });
  useEffect(() => {
    if (!s.syncing) return undefined;
    const id = setTimeout(() => status.reload(), AGAIN);
    return () => clearTimeout(id);
  }, [status.data]);
  const ready = value('issuerId').trim() && value('keyId').trim() && value('vendor').trim() && (key.trim() || connected);

  async function act(fn, done) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setForm({});
      setKey('');
      setFile('');
      setMsg({ ok: true, text: done });
      status.reload();
      dispatchEvent(new Event(CHANGED));
    } catch (err) {
      setMsg({ ok: false, text: `${err.message}${err.hint ? ` ${err.hint}` : ''}` });
    } finally {
      setBusy(false);
    }
  }

  async function pick(input) {
    const chosen = input.files[0];
    if (!chosen) return;
    if (chosen.size > 5000) {
      setMsg({ ok: false, text: 'That file is too big to be a key. Pick the AuthKey_….p8 file.' });
      return;
    }
    setKey(await chosen.text());
    setFile(chosen.name);
    // Apple names the file after the key (AuthKey_2X9R4HXF34.p8), so its ID is only asked for when that was changed.
    const id = /AuthKey_([A-Z0-9]+)\.p8$/i.exec(chosen.name)?.[1];
    setForm((f) => ({ ...f, keyId: id || '', askKeyId: !id }));
  }

  return (
    <>
      <Section title="What you get">
        <Gets items={[
          'New downloads per day, with the past year filled in',
          'Downloads by country, updates and sales',
          'Downloads as a goal on Trends and Home',
        ]} />
      </Section>

      {connected && <Found apps={s.found || []} looking={s.syncing} have={s.apps} onAdded={status.reload} />}

      <Section title="Your key" sub="Apple has no sign-in for this, so it takes three things. Ratings and versions need no key.">
        <form class="cx-key-form" onSubmit={(e) => { e.preventDefault(); act(() => api.post('/app-store/connect', { issuerId: value('issuerId'), keyId: value('keyId'), vendor: value('vendor'), key }), 'Connected. Kauzl is reading Apple’s reports now.'); }}>
          <div class="stack" style={{ gap: '5px' }}>
            <span class="small">Private key</span>
            <span class="row gap-6">
              <label class="btn" style={{ cursor: 'pointer' }}>{file || connected ? 'Choose another file' : 'Choose the .p8 file'}
                <input type="file" accept=".p8" class="sr-only" onChange={(e) => { pick(e.currentTarget); e.currentTarget.value = ''; }} />
              </label>
              {file && <span class="mono small">{file}</span>}
            </span>
            <small class="muted">{connected ? 'A key is saved. Choose a file only to replace it.' : <>Under <a href="https://appstoreconnect.apple.com/access/integrations/api" target="_blank" rel="noreferrer">Team Keys ↗</a>, make a key with the Sales and Reports role and download it. Only an Admin or the Account Holder can.</>}</small>
          </div>
          {form.askKeyId && (
            <label class="field m-0">Key ID
              <input class="mono" autocomplete="off" spellcheck={false} placeholder="2X9R4HXF34" value={value('keyId')} onInput={set('keyId')} />
              <small>Beside the key in App Store Connect.</small>
            </label>
          )}
          <label class="field m-0">Issuer ID
            <input class="mono" autocomplete="off" spellcheck={false} placeholder="57246542-96fe-1a63-e053-0824d011072a" value={value('issuerId')} onInput={set('issuerId')} />
            <small>On the same page, above the list of keys.</small>
          </label>
          <label class="field m-0">Vendor number
            <input class="mono" autocomplete="off" inputmode="numeric" placeholder="85012345" value={value('vendor')} onInput={set('vendor')} />
            <small><a href="https://appstoreconnect.apple.com/itc/payments_and_financial_reports" target="_blank" rel="noreferrer">Payments and Financial Reports ↗</a>, at the top left.</small>
          </label>
          <div class="row gap-6">
            <button class="btn primary" type="submit" disabled={busy || !ready}>{busy ? 'Checking with Apple…' : connected ? 'Save' : 'Connect'}</button>
            {connected && <button class="btn ghost danger" type="button" disabled={busy} onClick={() => act(() => api.post('/app-store/disconnect'), 'Disconnected. The key and its numbers are deleted from Kauzl.')}>Disconnect</button>}
          </div>
        </form>
        {msg && <p class={`small m-0 ${msg.ok ? 'text-good' : 'text-bad'}`} role="status">{msg.text}</p>}
        {!msg && s.error && <p class="small text-bad m-0">{s.error}</p>}
      </Section>

      {connected && (
        <Section title="What’s been read">
          <Facts items={[
            { label: 'Apps', value: s.apps ? `${s.apps} tracked` : <>None yet. <a href="#/extensions?add=appstore">Add one by its link</a></> },
            { label: 'Days', value: s.syncing ? `${s.days} so far, still reading` : s.days || '' },
            { label: 'Newest day', value: s.through && dayLabel(s.through) },
            { label: 'Last checked', value: s.syncedAt ? formatRelative(s.syncedAt) : '' },
          ]} />
        </Section>
      )}
    </>
  );
}

// Apps in the account that aren't in Kauzl yet, each one button away.
function Found({ apps, looking, have, onAdded }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function add(app) {
    setBusy(app.id);
    setError('');
    try {
      await api.post('/extensions', { id: app.link, store: 'appstore' });
      onAdded();
      dispatchEvent(new Event(CHANGED));
    } catch (err) {
      setError(`${err.message}${err.hint ? ` ${err.hint}` : ''}`);
    } finally {
      setBusy('');
    }
  }
  if (!apps.length && have) return null;
  return (
    <Section title="Your apps" sub={apps.length ? 'In your account, not in Kauzl yet.' : ''}>
      {apps.length > 0 && (
        <div class="cx-list">
          {apps.map((a) => (
            <div key={a.id} class="cx-list-row">
              <span class="cx-list-name"><b>{a.name}</b></span>
              <button class="btn ghost" type="button" disabled={Boolean(busy)} aria-label={`Add ${a.name}`} onClick={() => add(a)}>{busy === a.id ? 'Adding…' : 'Add'}</button>
            </div>
          ))}
        </div>
      )}
      {!apps.length && <p class="muted m-0" role="status">{looking ? 'Looking for your apps. This can take a minute.' : 'Apple’s reports have no apps yet. An app shows up here the day after its first download.'}</p>}
      {error && <p class="small text-bad m-0" role="alert">{error}</p>}
    </Section>
  );
}
