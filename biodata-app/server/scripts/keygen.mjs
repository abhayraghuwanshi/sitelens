// Makes the Ed25519 key pair for receipts and prints it. Nothing is written to
// disk: put the private key straight into the host's secret store.
import { generateKeyPairSync } from 'node:crypto';
import { rawPublicKey } from '../src/receipt.mjs';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
console.log(`Secret, for the server only. Never commit it:
RECEIPT_PRIVATE_KEY=${privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')}

Public, to bundle in the Android app:
raw 32 bytes, base64url:   ${rawPublicKey(privateKey)}
X.509 SPKI DER, base64:    ${publicKey.export({ format: 'der', type: 'spki' }).toString('base64')}`);
