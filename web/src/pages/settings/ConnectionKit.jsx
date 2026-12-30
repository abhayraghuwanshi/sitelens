import { useState } from 'preact/hooks';
import { api } from '../../api.js';
import { useAsync } from '../../hooks.js';
import { BrandIcon } from '../../components/BrandIcon.jsx';
import { Icon } from '../../components/icons.jsx';
import { Loading } from '../../components/ui.jsx';

// The parts every connection's own page is made of, top to bottom:
//   ConnectionHero  logo, name, status pill, what it gives, a link to the service
//   Access          connecting it: the sign-in first, with the key folded under it
//   SecretField     the key: a masked "saved" row, or a field with show/hide
//   SiteMatches     which of your sites is which over there
//   Section, Facts  titled blocks and label/value lines for the rest
// What you get and what Kauzl can see follow from its guide (Settings.jsx → ConnectionDetail).

// Sent after a key is saved or removed, so the page header's status refreshes.
export const CHANGED = 'kauzl:connection-changed';

// status: { on, warn, text } (same shape as the Connections rows).
export function ConnectionHero({ brand, name, tagline, status, link }) {
  const tone = status ? (status.warn ? 'warn' : status.on ? 'on' : 'off') : '';
  // The pill already says whether it's connected; the line under it is for anything more.
  const more = status && (status.warn || (status.on && status.text !== 'Connected')) ? status.text : '';
  return (
    <header class="cx-hero">
      {brand ? <BrandIcon name={brand} large title={name} /> : <span class="brand-tile lg"><Icon name="plug" size={22} /></span>}
      <div class="cx-hero-text">
        <div class="cx-hero-top">
          <h2 class="cx-name">{name}</h2>
          {status && (
            <span class={`cx-pill ${tone}`}>
              <span class={`dot${status.on && !status.warn ? ' on' : ''}`} />
              {status.warn ? 'Needs attention' : status.on ? 'Connected' : 'Not connected'}
            </span>
          )}
        </div>
        {tagline && <p class="cx-tagline">{tagline}</p>}
        {more && <p class={`cx-status-line ${status.warn ? 'text-bad' : 'muted'}`}>{more}</p>}
      </div>
      {link && <a class="btn ghost cx-open" href={link.href} target="_blank" rel="noreferrer">{link.label} ↗</a>}
    </header>
  );
}

export function Section({ title, sub, children, actions }) {
  return (
    <section class="cx-section">
      {(title || actions) && (
        <div class="cx-section-head">
          <div>
            {title && <h3 class="cx-h3">{title}</h3>}
            {sub && <p class="small muted m-0">{sub}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

// items: [{ label, value }] — value may be a node; empty values are skipped.
export function Facts({ items }) {
  const shown = items.filter((f) => f.value !== undefined && f.value !== null && f.value !== '');
  if (!shown.length) return null;
  return (
    <dl class="cx-facts">
      {shown.map((f) => (
        <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>
      ))}
    </dl>
  );
}

// Signing in to a service in place of pasting its key.
export function SignInRow({ to, name, on, title, sub, onDisconnect }) {
  return (
    <div class="cx-key-saved">
      <div class="cx-key-text"><b>{title}</b><span class="small muted">{sub}</span></div>
      <div class="row gap-6">
        <a class={`btn ${on ? 'ghost' : 'primary'}`} href={`/auth/${to}`}>{on ? 'Connect again' : `Connect ${name}`}</a>
        {on && <button class="btn ghost danger" type="button" onClick={onDisconnect}>Disconnect</button>}
      </div>
    </div>
  );
}

// Another way in, folded under the main one inside the same card.
export const AccessMore = ({ label, sub, children }) => (
  <details class="cx-access-more">
    <summary>{label}</summary>
    <div>{sub && <p class="small muted m-0">{sub}</p>}{children}</div>
  </details>
);

// Connecting, in one card. With a sign-in, that's the first thing and the key is folded under it;
// without one, or with a key in use, the key is. `signIn` is SignInRow's props, null where there's
// none, undefined while Kauzl is still being asked. `keyed`: a key is what connects it now.
export function Access({ signIn = null, keyed = false, keyName = 'an API key', keySub, error, children }) {
  if (signIn === undefined) return <Loading height={96} />;
  const row = signIn && <SignInRow {...signIn} />;
  return (
    <section class="cx-access" aria-label="Connection">
      {row && !keyed && row}
      {children && (row && !keyed ? (
        <AccessMore label={`Or use ${keyName} instead`} sub={keySub}>{children}</AccessMore>
      ) : <div class="cx-access-key">{keySub && !keyed && <p class="small muted m-0">{keySub}</p>}{children}</div>)}
      {row && keyed && row}
      {error && <p class="cx-access-error" role="alert">{error}</p>}
    </section>
  );
}

// Your sites, each with what it's matched to over there.
//   rows: [{ id, label, host, manual, value, end? }]   options: [{ value, label }]
// `end` takes the picker's place, for a site that uses several.
export function SiteMatches({ service, title = `Your sites in ${service}`, sub, rows, options, none = `Not in ${service}`, onPick, actions }) {
  const [error, setError] = useState('');
  const pick = async (id, value) => {
    setError('');
    try { await onPick(id, value); } catch (err) { setError(`${err.message}${err.hint ? ` ${err.hint}` : ''}`); }
  };
  return (
    <Section title={title} sub={sub || 'Matched by domain. Pick one by hand if it guessed wrong.'} actions={actions}>
      {rows.length ? (
        <div class="cx-list">
          {rows.map((m) => (
            <div key={m.id} class="cx-list-row">
              <span class="cx-list-name">
                <b>{m.label}</b>
                <span class="small muted">{m.host || 'no address'}{m.manual ? ' · picked by hand' : ''}</span>
              </span>
              {m.end || (
                <select value={m.value} aria-label={`${service} site for ${m.label}`} onChange={(e) => pick(m.id, e.currentTarget.value)}>
                  <option value="">{none}</option>
                  {options.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                </select>
              )}
            </div>
          ))}
        </div>
      ) : <p class="muted m-0">No sites yet. <a href="#/account?tab=sites&edit=new">Add your first one</a>, and it’s matched here.</p>}
      {error && <p class="small text-bad m-0" role="alert">{error}</p>}
    </Section>
  );
}

// A key or token. `source` says where the saved one comes from: 'settings'
// (saved here), 'env' (.env, can't be removed here), 'oauth', or '' (none).
// onSave(value) resolves to a message (or throws); onRemove() likewise.
// Where a saved key lives, asked once: on this computer (local Kauzl), in the
// account's encrypted folder (hosted), or sealed to this browser (no sign-in).
let whereAsked = null;
const keyHome = () => (whereAsked ||= api.get('/state').then((st) => (st.browser ? 'browser' : st.hosted ? 'hosted' : 'local'), () => 'local'));
const SAVED = { local: 'Saved on this computer', hosted: 'Saved in your account, encrypted', browser: 'Saved in this browser, encrypted' };
const STORED = {
  local: <>Stored on this computer in <code>.data/studio.json</code>, readable only by your user account. Kauzl uses it only to read from this service, and never sends it anywhere else.</>,
  hosted: <>Stored encrypted in your Kauzl account. Kauzl uses it only to read from this service.</>,
  browser: <>Stored encrypted with a secret only this browser holds. Kauzl uses it only to read from this service; <b>Forget this browser</b> deletes it.</>,
};

export function SecretField({ label, placeholder, source, envName, onSave, onRemove, busyText = 'Checking…', extra = null, canSaveEmpty = false }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const open = editing || !source;
  const home = useAsync(keyHome, []).data || 'local';

  async function run(fn) {
    setBusy(true);
    setMsg(null);
    try {
      const text = await fn();
      setMsg({ ok: true, text: text || 'Saved.' });
      window.dispatchEvent(new Event(CHANGED));
      setValue('');
      setEditing(false);
    } catch (err) {
      setMsg({ ok: false, text: `${err.message}${err.hint ? ` ${err.hint}` : ''}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="cx-secret">
      {!open ? (
        <div class="cx-key-saved">
          <span class="cx-key-icon"><Icon name="lock" size={15} /></span>
          <div class="cx-key-text">
            <b>{label}</b>
            <span class="small muted">
              {source === 'env' ? <>From <code>{envName}</code> in .env</> : source === 'oauth' ? 'Signed in, no key needed' : SAVED[home]} · <span class="mono">••••••••••••</span>
            </span>
          </div>
          <div class="row gap-6">
            <button class="btn ghost" type="button" disabled={busy} onClick={() => { setEditing(true); setMsg(null); }}>Replace</button>
            {source === 'settings' && onRemove && <button class="btn ghost danger" type="button" disabled={busy} onClick={() => run(onRemove)}>Remove</button>}
          </div>
        </div>
      ) : (
        <form class="cx-key-form" onSubmit={(e) => { e.preventDefault(); run(() => onSave(value.trim())); }}>
          <label class="field m-0">{label}
            <span class="cx-key-input">
              <input type={shown ? 'text' : 'password'} class="mono" autocomplete="off" spellcheck={false} placeholder={placeholder}
                value={value} onInput={(e) => setValue(e.currentTarget.value)} />
              <button type="button" class="cx-eye" aria-label={shown ? 'Hide' : 'Show'} title={shown ? 'Hide' : 'Show'} onClick={() => setShown(!shown)}>
                <Icon name="eye" size={15} />
              </button>
            </span>
          </label>
          {extra}
          <div class="row gap-6">
            <button class="btn primary" type="submit" disabled={busy || (!value.trim() && !canSaveEmpty)}>{busy ? busyText : 'Save'}</button>
            {source && <button class="btn ghost" type="button" disabled={busy} onClick={() => { setEditing(false); setValue(''); }}>Cancel</button>}
          </div>
        </form>
      )}
      {msg && <p class={`small m-0 ${msg.ok ? 'text-good' : 'text-bad'}`}>{msg.text}</p>}
      {source !== 'env' && source !== 'oauth' && <p class="small muted m-0">{STORED[home]}</p>}
      {envName && source !== 'env' && home === 'local' && <p class="small muted m-0">Or set <code>{envName}</code> in <code>.env</code> and restart Kauzl.</p>}
    </div>
  );
}

// A site that uses several of a host's projects: their names, changed on the site's own page.
export const SeveralPicked = ({ names, site }) => (
  <span class="row gap-6"><span class="small">{names.join(', ')}</span><a class="btn ghost" href={`#/account?tab=sites&edit=${encodeURIComponent(site)}&part=hosting`}>Change</a></span>
);
