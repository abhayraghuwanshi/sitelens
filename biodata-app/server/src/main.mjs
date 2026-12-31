import { join } from 'node:path';
import { createApp } from './app.mjs';
import { loadConfig } from './config.mjs';
import { createPlayVerifier, fakeVerifier, parseServiceAccount } from './play.mjs';
import { parsePrivateKey, rawPublicKey } from './receipt.mjs';
import { openStore } from './store.mjs';

const log = (entry) => console.log(JSON.stringify({ at: new Date().toISOString(), ...entry }));

function wholeNumber(env, name, fallback) {
  const value = env[name] ? Number(env[name]) : fallback;
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a positive whole number`);
  return value;
}

function pickVerifier(env) {
  if (env.FAKE_PLAY_VERIFIER === '1') {
    if (env.NODE_ENV === 'production') throw new Error('FAKE_PLAY_VERIFIER is not allowed with NODE_ENV=production');
    log({ event: 'warning', message: 'fake purchase verifier is on: no payment is checked' });
    return fakeVerifier;
  }
  if (!env.GOOGLE_SERVICE_ACCOUNT_JSON) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not set');
  return createPlayVerifier({
    account: parseServiceAccount(env.GOOGLE_SERVICE_ACCOUNT_JSON),
    packageName: env.ANDROID_PACKAGE || 'app.lagnabiodata',
  });
}

try {
  const { env } = process;
  const verifier = pickVerifier(env);
  if (!env.RECEIPT_PRIVATE_KEY) throw new Error('RECEIPT_PRIVATE_KEY is not set; make one with npm run keygen');
  const receiptKey = parsePrivateKey(env.RECEIPT_PRIVATE_KEY);
  const port = wholeNumber(env, 'PORT', 8080);
  const ratePerMinute = wholeNumber(env, 'RATE_LIMIT_PER_MINUTE', 120);
  const config = loadConfig();
  const store = openStore(join(env.DATA_DIR || 'data', 'purchases.sqlite'));

  const server = createApp({
    config, store, verifier, receiptKey, ratePerMinute, clientIpHeader: env.CLIENT_IP_HEADER, log,
  });
  server.listen(port, () => log({ event: 'listening', port, receiptPublicKey: rawPublicKey(receiptKey) }));

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, () => server.close(() => { store.close(); process.exit(0); }));
  }
} catch (err) {
  console.error(`Cannot start: ${err.message}`);
  process.exit(1);
}
