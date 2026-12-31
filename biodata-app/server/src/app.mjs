import { createServer } from 'node:http';
import { PlayUnavailable } from './play.mjs';
import { signReceipt } from './receipt.mjs';

const MAX_BODY = 8 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TOKEN = /^[\x21-\x7e]{8,2048}$/;

class HttpError extends Error {
  constructor(status, code, headers = {}) {
    super(code);
    Object.assign(this, { status, code, headers });
  }
}

/** Counts requests per client in one-minute windows; memory is freed at each new window. */
function rateLimiter(perMinute, now) {
  let window = 0;
  const hits = new Map();
  return (ip) => {
    const current = Math.floor(now() / 60_000);
    if (current !== window) { window = current; hits.clear(); }
    const n = (hits.get(ip) ?? 0) + 1;
    hits.set(ip, n);
    if (n > perMinute) throw new HttpError(429, 'rate_limited', { 'retry-after': '60' });
  };
}

async function readJson(req) {
  // The connection is closed after a refusal: the rest of the body is unread.
  const tooLarge = () => new HttpError(413, 'body_too_large', { connection: 'close' });
  if (Number(req.headers['content-length']) > MAX_BODY) throw tooLarge();
  const chunks = [];
  let size = 0;
  await new Promise((resolve, reject) => {
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { req.removeAllListeners('data'); req.pause(); reject(tooLarge()); } else chunks.push(chunk);
    });
    req.on('end', resolve);
    req.on('error', () => reject(new HttpError(400, 'bad_input')));
  });
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'bad_input');
  }
}

const etagMatches = (header, etag) =>
  header !== undefined && header.split(',').some((t) => ['*', etag].includes(t.trim().replace(/^W\//, '')));

/**
 * @param {object} o
 * @param o.config        result of loadConfig()
 * @param o.store         result of openStore()
 * @param o.verifier      see play.mjs
 * @param o.receiptKey    Ed25519 private key object
 * @param o.clientIpHeader header set by the host's proxy; unset = socket address
 */
export function createApp({
  config, store, verifier, receiptKey, clientIpHeader, ratePerMinute = 120, now = Date.now, log = () => {},
}) {
  const limit = rateLimiter(ratePerMinute, now);
  const products = new Map(config.data.products.map((p) => [p.id, p]));

  function clientIp(req) {
    // The last entry is the one that the nearest proxy added.
    const forwarded = clientIpHeader && req.headers[clientIpHeader.toLowerCase()];
    return forwarded ? forwarded.split(',').at(-1).trim() : req.socket.remoteAddress;
  }

  function getConfig(req) {
    const headers = { etag: config.etag, 'cache-control': 'no-cache' };
    if (etagMatches(req.headers['if-none-match'], config.etag)) return { status: 304, headers };
    return { status: 200, headers, raw: config.body };
  }

  async function verifyPurchase(req) {
    const input = await readJson(req);
    const { productId, purchaseToken, biodataId } = input ?? {};
    const product = products.get(productId);
    if (!product || typeof purchaseToken !== 'string' || !TOKEN.test(purchaseToken)
      || typeof biodataId !== 'string' || !UUID.test(biodataId)) throw new HttpError(400, 'bad_input');

    let row = store.find(purchaseToken);
    if (!row) {
      let state;
      try {
        state = await verifier({ productId, purchaseToken });
      } catch (err) {
        if (!(err instanceof PlayUnavailable)) throw err;
        log({ event: 'play_unavailable', reason: err.message });
        throw new HttpError(503, 'google_unavailable', { 'retry-after': '30' });
      }
      if (state !== 'purchased') return { status: 402, json: { valid: false, reason: state } };
      // Another request may have claimed the token meanwhile, so check what was stored.
      row = store.claim(purchaseToken, productId, biodataId, now());
    }
    if (row.biodataId !== biodataId) throw new HttpError(409, 'token_already_used');
    if (row.productId !== productId) return { status: 402, json: { valid: false, reason: 'not_purchased' } };

    const { includes } = product;
    const receipt = signReceipt({ v: 1, productId, biodataId, includes, issuedAt: row.verifiedAt }, receiptKey);
    return { status: 200, json: { valid: true, productId, biodataId, includes, receipt } };
  }

  const routes = {
    '/health': { method: 'GET', run: () => ({ status: 200, json: { ok: true } }) },
    '/v1/config': { method: 'GET', limited: true, run: getConfig },
    '/v1/purchases/verify': { method: 'POST', limited: true, run: verifyPurchase },
  };

  const server = createServer(async (req, res) => {
    const started = performance.now();
    const path = req.url.split('?')[0];
    const route = Object.hasOwn(routes, path) ? routes[path] : undefined;
    let out;
    try {
      if (!route) throw new HttpError(404, 'not_found');
      if (req.method !== route.method) throw new HttpError(405, 'method_not_allowed', { allow: route.method });
      if (route.limited) limit(clientIp(req));
      out = await route.run(req);
    } catch (err) {
      if (err instanceof HttpError) {
        out = { status: err.status, headers: err.headers, json: { error: err.code } };
      } else {
        log({ event: 'error', name: err?.name, code: err?.code });
        out = { status: 500, json: { error: 'internal' } };
      }
    }
    const body = out.raw ?? (out.json && JSON.stringify(out.json));
    res.writeHead(out.status, {
      ...(body && { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) }),
      'x-content-type-options': 'nosniff',
      ...(route?.method === 'POST' && { 'cache-control': 'no-store' }),
      ...out.headers,
    });
    res.end(body);
    // Only known route names are logged: never bodies, tokens, IPs or raw URLs.
    log({ event: 'request', route: route ? path : 'unknown', status: out.status, ms: Math.round(performance.now() - started) });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  return server;
}
