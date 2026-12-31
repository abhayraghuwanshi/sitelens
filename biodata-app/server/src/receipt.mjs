// Receipt = base64url(JSON payload) + "." + base64url(Ed25519 signature).
// The signature covers the raw JSON bytes, i.e. the decoded first part.
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

/** @param {string} base64 PKCS#8 DER private key, base64 (what keygen prints) */
export function parsePrivateKey(base64) {
  let key;
  try {
    key = createPrivateKey({ key: Buffer.from(base64, 'base64'), format: 'der', type: 'pkcs8' });
  } catch {
    // The original error is dropped so no part of the key can reach a log.
    throw new Error('RECEIPT_PRIVATE_KEY is not a base64 PKCS#8 key; make one with npm run keygen');
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('RECEIPT_PRIVATE_KEY must be an Ed25519 key');
  return key;
}

/** The 32-byte public key as base64url, the form bundled in the app. */
export const rawPublicKey = (key) =>
  createPublicKey(key).export({ format: 'jwk' }).x;

export function signReceipt(payload, privateKey) {
  const bytes = Buffer.from(JSON.stringify(payload), 'utf8');
  return `${bytes.toString('base64url')}.${sign(null, bytes, privateKey).toString('base64url')}`;
}

/** Returns the payload, or null when the signature does not match. */
export function readReceipt(receipt, publicKey) {
  const [payload, signature, ...rest] = String(receipt).split('.');
  if (!payload || !signature || rest.length) return null;
  const bytes = Buffer.from(payload, 'base64url');
  if (!verify(null, bytes, publicKey, Buffer.from(signature, 'base64url'))) return null;
  return JSON.parse(bytes.toString('utf8'));
}
