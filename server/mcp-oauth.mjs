// "Sign in with Kauzl": how Claude, ChatGPT and other assistants connect to /mcp
// without a pasted token. Kauzl is both the server they read and the place that
// signs people in (OAuth 2.1, as the MCP spec asks for it):
//
//  1. /mcp says 401 and points to /.well-known/oauth-protected-resource, which
//     points to /.well-known/oauth-authorization-server.
//  2. The assistant says who it is, one of two ways:
//     - its client_id is the address of a public document about it (Claude Code,
//       ChatGPT). Read only once someone is signed in, so nobody else can make
//       this server fetch things.
//     - it registers at /oauth/register. Nothing is stored: the client_id it gets
//       back holds its name and addresses, signed.
//  3. /oauth/authorize asks the signed-in person. Allow sends them back with a code
//     that works once, for two minutes, with the verifier only that assistant has (PKCE).
//  4. /oauth/token swaps it for an access token (an hour) and a refresh token (60 days,
//     new with every use). Only their fingerprints are kept, in gateway.db.
//
// Every connection is a row in mcp_apps; disconnecting deletes it and its tokens.

import { createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

const CODE_MS = 2 * 60_000;
const ACCESS_MS = 60 * 60_000;
const REFRESH_MS = 60 * 86_400_000;
// A refresh token used twice within this is a lost answer or two windows at once; later, it was copied.
const REUSE_GRACE_MS = 60_000;
const REPLACED_KEPT_MS = 86_400_000;
const MAX_APPS = 20;
const DOCUMENT_BYTES = 20_000;
const DOCUMENT_MS = 60 * 60_000;
const SCOPE = 'kauzl';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const s256 = (text) => createHash('sha256').update(text).digest('base64url');
const secret = (prefix) => `${prefix}_${randomBytes(32).toString('base64url')}`;
const LOOPBACK = new Set(['localhost', '127.0.0.1']);

export class OAuthError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function parsed(address) {
  try { return new URL(address); } catch { return null; }
}
const onThisComputer = (url) => url.protocol === 'http:' && LOOPBACK.has(url.hostname);

// Where people may be sent back to: a web address, or a program on their own computer.
export function redirectAllowed(address) {
  const url = typeof address === 'string' && address.length <= 500 ? parsed(address) : null;
  return Boolean(url) && !url.username && !url.password && !address.includes('#') && (url.protocol === 'https:' || onThisComputer(url));
}

// The same address exactly; a program on their computer picks a new port each time.
export function sameRedirect(asked, listed) {
  if (asked === listed) return true;
  const [a, b] = [parsed(asked), parsed(listed)];
  return Boolean(a && b) && onThisComputer(a) && onThisComputer(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
}

const cleanName = (name) => String(name || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 60);
export const redirectPlace = (address) => {
  const url = new URL(address);
  return onThisComputer(url) ? '' : url.hostname;
};

export function createMcpOAuth({ db, origin, masterKey, fetchImpl = fetch, now = Date.now, stillInvited }) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS mcp_apps (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), client_id TEXT NOT NULL,
      name TEXT NOT NULL, place TEXT NOT NULL, created_at INTEGER NOT NULL, last_used INTEGER);
    CREATE TABLE IF NOT EXISTS mcp_app_tokens (hash TEXT PRIMARY KEY, app_id TEXT NOT NULL, kind TEXT NOT NULL,
      expires_at INTEGER NOT NULL, replaced_at INTEGER);
    CREATE INDEX IF NOT EXISTS mcp_app_tokens_app ON mcp_app_tokens (app_id);
  `);
  const resource = `${origin}/mcp`;
  const signingKey = Buffer.from(hkdfSync('sha256', masterKey, 'sitelens-studio', 'mcp-clients', 32));
  const codes = new Map(); // hash of the code → what it was given for
  const documents = new Map(); // client address → { client, expires }

  /* ---------- What assistants read first ---------- */

  const resourceDocument = { resource, authorization_servers: [origin], scopes_supported: [SCOPE], bearer_methods_supported: ['header'], resource_name: 'Kauzl', resource_documentation: `${origin}/docs/ask-claude`, resource_policy_uri: `${origin}/privacy`, resource_tos_uri: `${origin}/terms` };
  const serverDocument = {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/docs/ask-claude`,
  };
  const WELL_KNOWN = {
    '/.well-known/oauth-protected-resource': resourceDocument,
    '/.well-known/oauth-protected-resource/mcp': resourceDocument,
    '/.well-known/oauth-authorization-server': serverDocument,
  };
  const wellKnown = (path) => (Object.hasOwn(WELL_KNOWN, path) ? WELL_KNOWN[path] : null);
  // On a 401: where to sign in, and whether the token sent was the problem.
  const challenge = (sentToken) => `Bearer ${sentToken ? 'error="invalid_token", ' : ''}resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`;

  /* ---------- Who is asking ---------- */

  function clientFrom(id, doc) {
    const redirects = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.filter(redirectAllowed).slice(0, 20) : [];
    if (!redirects.length) throw new OAuthError('invalid_client_metadata', 'This app didn’t say where to send you back to.');
    return { id, name: cleanName(doc.client_name) || 'An app', redirects };
  }

  const sign = (body) => createHmac('sha256', signingKey).update(body).digest('base64url');

  // The answer to /oauth/register.
  function register(doc) {
    const uris = doc?.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every(redirectAllowed)) throw new OAuthError('invalid_redirect_uri', 'Send redirect_uris: one to five https addresses, or http://localhost.');
    const name = cleanName(doc.client_name) || 'An app';
    const body = Buffer.from(JSON.stringify({ n: name, r: uris })).toString('base64url');
    return {
      client_id: `kc_${body}.${sign(body)}`,
      client_id_issued_at: Math.floor(now() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPE,
    };
  }

  function registered(id) {
    const [, body, signature] = id.match(/^kc_([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/) || [];
    if (!body || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(body)))) return null;
    const { n, r } = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return { id, name: n, redirects: r };
  }

  async function readDocument(id) {
    const kept = documents.get(id);
    if (kept && kept.expires > now()) return kept.client;
    const unreadable = () => new OAuthError('invalid_client', 'Kauzl couldn’t read who this app is. Try connecting again from the app.');
    let doc;
    try {
      const res = await fetchImpl(id, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw unreadable();
      let text = '';
      const decoder = new TextDecoder();
      for await (const chunk of res.body) {
        text += decoder.decode(chunk, { stream: true });
        if (text.length > DOCUMENT_BYTES) throw unreadable();
      }
      doc = JSON.parse(text);
    } catch {
      throw unreadable();
    }
    // The document must be about this very address, and allow an app that holds no secret.
    if (!doc || doc.client_id !== id) throw unreadable();
    const methods = doc.token_endpoint_auth_methods_supported || [doc.token_endpoint_auth_method || 'none'];
    if (!Array.isArray(methods) || !methods.includes('none')) throw unreadable();
    const client = clientFrom(id, doc);
    if (documents.size >= 100) documents.delete(documents.keys().next().value);
    documents.set(id, { client, expires: now() + DOCUMENT_MS });
    return client;
  }

  async function clientFor(id) {
    if (id.startsWith('kc_')) {
      const client = registered(id);
      if (client) return client;
    } else {
      const url = id.length <= 500 ? parsed(id) : null;
      if (url && url.protocol === 'https:' && url.href === id && url.pathname !== '/' && !url.hash && !url.username && !url.password) return readDocument(id);
    }
    throw new OAuthError('invalid_client', 'Kauzl doesn’t know this app. Try connecting again from the app.');
  }

  /* ---------- Asking the person ---------- */

  // The answer, on the address the assistant is waiting at.
  function backTo(ask, params) {
    const url = new URL(ask.redirect);
    for (const [k, v] of Object.entries({ ...params, ...(ask.state ? { state: ask.state } : {}), iss: origin })) url.searchParams.set(k, v);
    return url.href;
  }

  // What was asked for, checked. A wrong request ends on a page here, never on the address
  // it names: anyone can register one, and a link to Kauzl shouldn't lead there by itself.
  async function readAsk(params) {
    const one = (k) => (params.getAll(k).length === 1 ? params.get(k) : '');
    const client = await clientFor(one('client_id'));
    const redirect = one('redirect_uri');
    if (!redirectAllowed(redirect) || !client.redirects.some((r) => sameRedirect(redirect, r))) throw new OAuthError('invalid_request', `${client.name} asked to send you somewhere it hasn’t listed, so Kauzl stopped here.`);
    const ask = { client, redirect, state: one('state').slice(0, 2000), challenge: one('code_challenge'), place: redirectPlace(redirect) };
    if (one('response_type') !== 'code') throw new OAuthError('unsupported_response_type', 'The app asked in a way Kauzl doesn’t support (response_type must be code).');
    if (one('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(ask.challenge)) throw new OAuthError('invalid_request', 'The app asked in a way Kauzl doesn’t support (PKCE with S256 is required).');
    if (params.has('resource') && one('resource') !== resource) throw new OAuthError('invalid_target', `The app asked for another address. Kauzl’s is ${resource}.`);
    return ask;
  }

  function allow(ask, user) {
    for (const [hash, c] of codes) if (c.expires < now()) codes.delete(hash);
    const code = randomBytes(32).toString('base64url');
    codes.set(sha256(code), { ...ask, userId: user.id, expires: now() + CODE_MS });
    return backTo(ask, { code });
  }
  const deny = (ask) => backTo(ask, { error: 'access_denied', error_description: 'The person said no.' });

  /* ---------- Tokens ---------- */

  function disconnect(appId) {
    db.prepare('DELETE FROM mcp_app_tokens WHERE app_id = ?').run(appId);
    db.prepare('DELETE FROM mcp_apps WHERE id = ?').run(appId);
  }

  function issue(appId) {
    const at = now();
    const [access, refresh] = [secret('koa'), secret('kor')];
    db.prepare('DELETE FROM mcp_app_tokens WHERE app_id = ? AND (expires_at <= ? OR replaced_at <= ?)').run(appId, at, at - REPLACED_KEPT_MS);
    const add = db.prepare('INSERT INTO mcp_app_tokens (hash, app_id, kind, expires_at) VALUES (?, ?, ?, ?)');
    add.run(sha256(access), appId, 'access', at + ACCESS_MS);
    add.run(sha256(refresh), appId, 'refresh', at + REFRESH_MS);
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_MS / 1000, refresh_token: refresh, scope: SCOPE };
  }

  // Connections nobody can use any more go, then the longest unused past the limit.
  function makeRoom(userId) {
    const gone = db.prepare('SELECT id FROM mcp_apps a WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM mcp_app_tokens t WHERE t.app_id = a.id AND t.expires_at > ?)').all(userId, now());
    for (const { id } of gone) disconnect(id);
    const kept = db.prepare('SELECT id FROM mcp_apps WHERE user_id = ? ORDER BY COALESCE(last_used, created_at) DESC').all(userId);
    for (const { id } of kept.slice(MAX_APPS - 1)) disconnect(id);
  }

  const invalid = (message) => new OAuthError('invalid_grant', message);

  function swapCode(form) {
    const given = codes.get(sha256(form.get('code') || ''));
    if (!given || given.expires < now()) throw invalid('That code expired. Connect again.');
    // A code used twice may have been copied: what it gave out stops working too.
    if (given.appId) {
      disconnect(given.appId);
      throw invalid('That code was already used. Connect again.');
    }
    const verifier = form.get('code_verifier') || '';
    if (form.get('client_id') !== given.client.id || form.get('redirect_uri') !== given.redirect || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || s256(verifier) !== given.challenge) {
      codes.delete(sha256(form.get('code')));
      throw invalid('That code was made for another app. Connect again.');
    }
    if (!stillInvited(given.userId)) throw invalid('This account can’t connect apps.');
    makeRoom(given.userId);
    given.appId = randomBytes(6).toString('hex');
    db.prepare('INSERT INTO mcp_apps (id, user_id, client_id, name, place, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(given.appId, given.userId, given.client.id, given.client.name, given.place, now());
    return issue(given.appId);
  }

  const find = (token, kind) => db.prepare('SELECT t.hash, t.app_id, t.expires_at, t.replaced_at, a.client_id, a.user_id, a.last_used FROM mcp_app_tokens t JOIN mcp_apps a ON a.id = t.app_id WHERE t.hash = ? AND t.kind = ?').get(sha256(token), kind);

  function refresh(form) {
    const row = find(form.get('refresh_token') || '', 'refresh');
    if (!row || row.expires_at <= now() || row.client_id !== form.get('client_id')) throw invalid('Connect again.');
    if (row.replaced_at !== null && now() - row.replaced_at > REUSE_GRACE_MS) {
      disconnect(row.app_id);
      throw invalid('That refresh token was already used. Connect again.');
    }
    if (!stillInvited(row.user_id)) throw invalid('This account can’t connect apps.');
    if (row.replaced_at === null) db.prepare('UPDATE mcp_app_tokens SET replaced_at = ? WHERE hash = ?').run(now(), row.hash);
    return issue(row.app_id);
  }

  function token(form) {
    if (form.has('resource') && form.get('resource') !== resource) throw new OAuthError('invalid_target', `The resource is ${resource}.`);
    if (form.get('grant_type') === 'authorization_code') return swapCode(form);
    if (form.get('grant_type') === 'refresh_token') return refresh(form);
    throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }

  // An assistant signing itself out: its whole connection ends.
  function revoke(form) {
    const given = form.get('token') || '';
    const row = find(given, 'refresh') || find(given, 'access');
    if (row) disconnect(row.app_id);
  }

  // The user behind an access token, or null.
  function userIdFor(accessToken) {
    const row = find(accessToken, 'access');
    if (!row || row.expires_at <= now()) return null;
    if (!row.last_used || now() - row.last_used > 60_000) db.prepare('UPDATE mcp_apps SET last_used = ? WHERE id = ?').run(now(), row.app_id);
    return row.user_id;
  }

  /* ---------- Connected apps, for Account → Claude & agents ---------- */

  const list = (userId) => db.prepare(`SELECT id, name, place, created_at AS createdAt, last_used AS lastUsed FROM mcp_apps a
    WHERE user_id = ? AND EXISTS (SELECT 1 FROM mcp_app_tokens t WHERE t.app_id = a.id AND t.expires_at > ?) ORDER BY created_at DESC`).all(userId, now());
  function remove(id, userId) {
    if (db.prepare('SELECT 1 FROM mcp_apps WHERE id = ? AND user_id = ?').get(id, userId)) disconnect(id);
  }

  // On every tool, for ChatGPT: which sign-in it needs.
  const securitySchemes = [{ type: 'oauth2', scopes: [SCOPE] }];

  return { securitySchemes, wellKnown, challenge, register, readAsk, allow, deny, token, revoke, userIdFor, list, remove };
}
