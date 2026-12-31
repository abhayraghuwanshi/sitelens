// Purchase verifiers. A verifier is
//   ({ productId, purchaseToken }) => 'purchased' | 'pending' | 'cancelled' | 'not_purchased'
// and throws PlayUnavailable whenever Google gave no clear answer, so a fault
// on our side is never reported to a buyer as a failed payment.
import { createPrivateKey, sign } from 'node:crypto';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://androidpublisher.googleapis.com/androidpublisher/v3';
const SCOPE = 'https://www.googleapis.com/auth/androidpublisher';

export class PlayUnavailable extends Error {}

/** Accepts the service-account key file's JSON, as is or base64-encoded. */
export function parseServiceAccount(value) {
  try {
    const text = value.trim().startsWith('{') ? value : Buffer.from(value, 'base64').toString('utf8');
    const { client_email: email, private_key: pem } = JSON.parse(text);
    if (!email) throw new Error();
    return { email, privateKey: createPrivateKey(pem) };
  } catch {
    // The original error is dropped so no part of the key can reach a log.
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not a valid service-account key');
  }
}

export function signJwt({ email, privateKey }, nowSeconds) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: email, scope: SCOPE, aud: TOKEN_URL, iat: nowSeconds, exp: nowSeconds + 3600,
  })}`;
  return `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url')}`;
}

export function createPlayVerifier({ account, packageName, fetch = globalThis.fetch, timeoutMs = 8000, now = Date.now }) {
  let cached = null; // { value, expiresAt }

  async function call(url, options) {
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
      return { status: res.status, body: await res.json().catch(() => null) };
    } catch (err) {
      // err.message may hold the URL, which holds the purchase token.
      throw new PlayUnavailable(`request failed (${err?.name ?? 'Error'})`);
    }
  }

  async function accessToken() {
    if (cached && cached.expiresAt > now()) return cached.value;
    const { status, body } = await call(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signJwt(account, Math.floor(now() / 1000)),
      }),
    });
    if (status !== 200 || !body?.access_token) throw new PlayUnavailable(`sign-in to Google failed (${status})`);
    cached = { value: body.access_token, expiresAt: now() + ((body.expires_in ?? 3600) - 60) * 1000 };
    return cached.value;
  }

  return async function verify({ productId, purchaseToken }) {
    const url = `${API}/applications/${encodeURIComponent(packageName)}/purchases/products/`
      + `${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}`;
    const { status, body } = await call(url, { headers: { authorization: `Bearer ${await accessToken()}` } });

    if (status === 200) {
      switch (body?.purchaseState) {
        case 0: return 'purchased';
        case 1: return 'cancelled';
        case 2: return 'pending';
        default: throw new PlayUnavailable('answer without a known purchaseState');
      }
    }
    const reason = body?.error?.errors?.[0]?.reason;
    // Unknown, malformed or expired token. A 404 can also mean that our own
    // package name is wrong or not published yet, which is not the buyer's fault.
    if ([400, 404, 410].includes(status) && body?.error && reason !== 'applicationNotFound') return 'not_purchased';
    if (status === 401) cached = null;
    throw new PlayUnavailable(`Google answered ${status}`);
  };
}

/** Local development only; main.mjs refuses it in production. */
export async function fakeVerifier({ purchaseToken }) {
  if (purchaseToken.startsWith('fake-ok-')) return 'purchased';
  if (purchaseToken.startsWith('fake-pending')) return 'pending';
  if (purchaseToken.startsWith('fake-cancelled')) return 'cancelled';
  if (purchaseToken.startsWith('fake-down')) throw new PlayUnavailable('fake outage');
  return 'not_purchased';
}
