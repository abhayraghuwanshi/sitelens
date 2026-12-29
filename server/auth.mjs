// Google credentials. Three ways in:
//  - OAuth (GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET set): a real consent flow
//    with a refresh token, so sessions never expire mid-analysis.
//  - Service account key: the JSON key file of a Google service account, no
//    sign-in. Kauzl signs a JWT with it for a 1-hour token whenever it needs
//    one, so it never expires. The account's email must be added as a viewer
//    in GA4 and as a user in Search Console (and given BigQuery roles).
//  - Pasted access token: the extension's model, ~1 hour lifetime.
//
// Beside any of them, a second sign-in just for extension installs (installsAuth):
// Google keeps a store listing's Analytics property to the people who publish the
// extension, so a service account can't be added to it.

import { randomBytes, createSign, createPrivateKey } from 'node:crypto';
import { cleanToken } from '../shared/sitelens/ga4.js';

// What signing in with Google asks for every time.
export const BASE_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
];
// Asked for only when you turn them on (Account → Google): each is one more
// sensitive permission Google has to verify before a published app may ask for it.
export const EXTRA_SCOPES = {
  // Query jobs need the full BigQuery scope; .readonly cannot always create jobs.
  bigquery: 'https://www.googleapis.com/auth/bigquery',
  // Firebase App Hosting request logs and rollouts (read-only).
  logging: 'https://www.googleapis.com/auth/logging.read',
};
export const SCOPES = [...BASE_SCOPES, ...Object.values(EXTRA_SCOPES)];
// The base scopes plus the extras named (unknown names are ignored).
export function scopesFor(extras = []) {
  return [...BASE_SCOPES, ...[...new Set(extras)].filter((k) => EXTRA_SCOPES[k]).map((k) => EXTRA_SCOPES[k])];
}

// The second sign-in reads Analytics and nothing else.
const ANALYTICS = 'https://www.googleapis.com/auth/analytics.readonly';
const INSTALLS_SCOPES = ['openid', 'email', ANALYTICS];

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const INFO_URL = 'https://oauth2.googleapis.com/tokeninfo';
// What a service account asks for: the data scopes (openid/email are for people).
export const SERVICE_SCOPES = SCOPES.filter((s) => s.startsWith('https://'));

// The key file Google Cloud downloads (IAM → Service accounts → Keys → JSON).
// Its token_uri is ignored: tokens only ever come from Google's own endpoint.
export function parseServiceAccount(raw) {
  let key;
  try {
    key = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    throw new AuthError('Paste the whole JSON key file, from { to }.');
  }
  if (!key || key.type !== 'service_account' || typeof key.client_email !== 'string' || typeof key.private_key !== 'string') {
    throw new AuthError('That isn’t a service account key. In Google Cloud: IAM → Service accounts → your account → Keys → Add key → JSON.');
  }
  try {
    createPrivateKey(key.private_key);
  } catch {
    throw new AuthError('The key’s private_key can’t be read. Paste the file exactly as downloaded.');
  }
  return { clientEmail: key.client_email.trim(), privateKey: key.private_key, projectId: String(key.project_id || '') };
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
export function serviceAssertion(sa, nowSec = Math.floor(Date.now() / 1000)) {
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iss: sa.clientEmail, scope: SERVICE_SCOPES.join(' '), aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 })}`;
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(sa.privateKey).toString('base64url')}`;
}

export class AuthError extends Error {
  constructor(message) {
    super(message);
    this.kind = 'auth';
  }
}

// Signing in over a service account key sets the key aside; signing out brings it back.
export const keepKey = (s) => {
  if (s.auth?.mode === 'service') s.savedKey = s.auth;
};

export function createAuth({ store, port, env = process.env, fetchImpl = fetch }) {
  const clientId = env.GOOGLE_CLIENT_ID || '';
  const clientSecret = env.GOOGLE_CLIENT_SECRET || '';
  const redirectUri = env.GOOGLE_REDIRECT_URI || `http://127.0.0.1:${port}/auth/callback`;
  const pendingStates = new Map();
  let refreshing = null;
  let refreshingInstalls = null;

  async function tokenInfo(accessToken) {
    const res = await fetchImpl(`${INFO_URL}?access_token=${encodeURIComponent(accessToken)}`);
    if (!res.ok) throw new AuthError('Google rejected the token. It may have expired or been copied incorrectly.');
    const info = await res.json();
    return {
      email: info.email || '',
      scopes: String(info.scope || '').split(/\s+/).filter(Boolean),
      expiresAt: Date.now() + (Number(info.expires_in) || 3000) * 1000,
    };
  }

  // field: which saved sign-in it is, `auth` or `installsAuth`.
  async function refresh(auth, field = 'auth') {
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: auth.refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = `Google refused to refresh the session (${payload.error || res.status}). Sign in again.`;
      // A refused refresh token won't recover by itself: remember it, so the app can ask for a new sign-in.
      if (res.status === 400 || res.status === 401) {
        await store.update((s) => {
          if (s[field] && s[field].refreshToken === auth.refreshToken) s[field] = { ...s[field], broken: { message, at: Date.now() } };
        });
      }
      throw new AuthError(message);
    }
    await store.update((s) => {
      // Signed out, or in again, while Google was answering: that stands.
      if (field === 'installsAuth' && s[field]?.refreshToken !== auth.refreshToken) return;
      const { broken, ...rest } = s[field] || {};
      s[field] = {
        ...rest,
        accessToken: payload.access_token,
        expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000,
      };
    });
    return payload.access_token;
  }

  async function mintService(sa) {
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: serviceAssertion(sa) }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload.access_token) {
      throw new AuthError(`Google refused the service account key (${payload.error_description || payload.error || res.status}). It may have been deleted or disabled.`);
    }
    return { accessToken: payload.access_token, expiresAt: Date.now() + (Number(payload.expires_in) || 3600) * 1000 };
  }

  async function refreshService(auth) {
    const fresh = await mintService(auth.serviceAccount);
    await store.update((s) => {
      if (s.auth?.mode === 'service') s.auth = { ...s.auth, ...fresh };
    });
    return fresh.accessToken;
  }

  return {
    oauthAvailable: Boolean(clientId && clientSecret),

    async status() {
      const { auth, installsAuth, savedKey } = await store.get();
      const installs = installsAuth ? { installs: { email: installsAuth.email || '', ...(installsAuth.broken ? { broken: true } : {}) } } : {};
      if (!auth) return { connected: false, oauthAvailable: this.oauthAvailable, ...installs };
      return {
        connected: true,
        mode: auth.mode,
        email: auth.email || '',
        scopes: auth.scopes || [],
        expiresAt: auth.mode === 'token' ? auth.expiresAt : null,
        expired: auth.mode === 'token' && auth.expiresAt < Date.now(),
        // Google refused the saved sign-in: it needs signing in again.
        ...(auth.broken ? { broken: auth.broken.message } : {}),
        oauthAvailable: this.oauthAvailable,
        ...(savedKey ? { savedKey: savedKey.email } : {}),
        ...installs,
      };
    },

    // For an extension's store-listing property: the second sign-in when there is one.
    async installsToken() {
      const { installsAuth } = await store.get();
      if (!installsAuth) return this.token();
      if (installsAuth.expiresAt - 60_000 > Date.now()) return installsAuth.accessToken;
      refreshingInstalls ||= refresh(installsAuth, 'installsAuth').catch((err) => {
        // Refused, not just offline: only signing in again helps.
        if (err instanceof AuthError) err.kind = 'installs-auth';
        throw err;
      }).finally(() => {
        refreshingInstalls = null;
      });
      return refreshingInstalls;
    },

    async signOutInstalls() {
      await store.update((s) => {
        s.installsAuth = null;
      });
    },

    // Returns a usable access token or throws AuthError.
    async token() {
      const { auth } = await store.get();
      if (!auth) throw new AuthError('Connect a Google account in Settings first.');
      if (auth.mode === 'oauth') {
        if (auth.expiresAt - 60_000 > Date.now()) return auth.accessToken;
        refreshing ||= refresh(auth).finally(() => {
          refreshing = null;
        });
        return refreshing;
      }
      if (auth.mode === 'service') {
        if (auth.accessToken && auth.expiresAt - 60_000 > Date.now()) return auth.accessToken;
        refreshing ||= refreshService(auth).finally(() => {
          refreshing = null;
        });
        return refreshing;
      }
      if (auth.expiresAt < Date.now()) {
        throw new AuthError('The pasted token has expired. Paste a fresh one in Settings.');
      }
      return auth.accessToken;
    },

    async usePastedToken(raw) {
      const accessToken = cleanToken(raw);
      if (!accessToken) throw new AuthError('Paste an access token (it starts with ya29.).');
      const info = await tokenInfo(accessToken);
      await store.update((s) => {
        keepKey(s);
        s.auth = { mode: 'token', accessToken, ...info };
      });
      return info;
    },

    // A service account key instead of signing in: checked with Google once, then kept.
    async useServiceAccount(raw) {
      const sa = parseServiceAccount(raw);
      const fresh = await mintService(sa);
      await store.update((s) => {
        s.auth = { mode: 'service', email: sa.clientEmail, scopes: SERVICE_SCOPES, serviceAccount: sa, ...fresh };
        s.savedKey = null;
      });
      return { email: sa.clientEmail, scopes: SERVICE_SCOPES };
    },

    // extras: names from EXTRA_SCOPES to ask for on top of the base. Ones granted
    // before stay granted (include_granted_scopes), so signing in again loses nothing.
    // installs: the second sign-in, for extension installs only.
    startUrl(extras = [], { installs = false } = {}) {
      if (!this.oauthAvailable) throw new AuthError('Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to enable Google sign-in.');
      const state = randomBytes(18).toString('base64url');
      pendingStates.set(state, { expires: Date.now() + 10 * 60_000, installs });
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: (installs ? INSTALLS_SCOPES : scopesFor(extras)).join(' '),
        access_type: 'offline',
        prompt: installs ? 'consent select_account' : 'consent',
        ...(installs ? {} : { include_granted_scopes: 'true' }),
        state,
      });
      return `${AUTH_URL}?${params}`;
    },

    async finish({ code, state }) {
      const pending = pendingStates.get(state);
      pendingStates.delete(state);
      if (!pending || pending.expires < Date.now()) throw new AuthError('Sign-in link expired or was not started here. Try again.');
      const res = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new AuthError(`Google sign-in failed (${payload.error || res.status}).`);
      const info = await tokenInfo(payload.access_token);
      if (pending.installs) {
        if (!info.scopes.includes(ANALYTICS)) throw new AuthError('Google didn’t share Analytics. Sign in again and tick the Google Analytics box.');
        await store.update((s) => {
          s.installsAuth = { mode: 'oauth', accessToken: payload.access_token, refreshToken: payload.refresh_token || '', ...info };
        });
        return { installs: true };
      }
      const previous = (await store.get()).auth;
      await store.update((s) => {
        keepKey(s);
        s.auth = {
          mode: 'oauth',
          accessToken: payload.access_token,
          // Google only returns a refresh token on first consent; keep the old one otherwise.
          refreshToken: payload.refresh_token || (previous?.mode === 'oauth' ? previous.refreshToken : ''),
          ...info,
        };
      });
      return { installs: false };
    },

    async signOut() {
      await store.update((s) => {
        s.auth = s.savedKey || null;
        s.savedKey = null;
      });
    },
  };
}
