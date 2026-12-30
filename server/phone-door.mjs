// Lets a phone on the same Wi-Fi open the phone app, and nothing else.
//
// Kauzl itself only answers this computer. `npm run phone` opens a second door
// that serves the phone's page, its data, and adding to the timeline. It needs
// the private link printed at start: the key in it becomes a cookie. Settings,
// sign-ins and every other route stay closed. Off unless you start it.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { encode } from 'uqr';

const OPEN = [/^\/phone\/?$/, /^\/assets\/[\w.-]+$/, /^\/phone-icon\.png$/, /^\/phone-look\.js$/, /^\/api\/phone(\/(sites|home|news|link|number|live|trend|why|lens|row|post|item))?$/];
const COOKIE = 'kauzl_phone';

// Kept between starts, so the link on your phone keeps working. Delete the file to lock every phone out.
export function phoneKey(dir) {
  const file = join(dir, 'phone-key');
  try {
    const key = readFileSync(file, 'utf8').trim();
    if (/^[a-f0-9]{24}$/.test(key)) return key;
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const key = randomBytes(12).toString('hex');
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, key, { mode: 0o600 });
  return key;
}

const same = (a, b) => { const [x, y] = [Buffer.from(String(a || '')), Buffer.from(b)]; return x.length === y.length && timingSafeEqual(x, y); };

export function createPhoneDoor({ handle, key, port }) {
  const say = (res, status, text) => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };
  return (req, res) => {
    const url = new URL(req.url, 'http://phone');
    if (req.method === 'GET' && url.pathname === '/phone' && same(url.searchParams.get('key'), key)) {
      res.writeHead(302, { Location: '/phone', 'Set-Cookie': `${COOKIE}=${key}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      return res.end();
    }
    const cookie = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    if (!same(cookie, key)) return say(res, 403, 'Open the private link Kauzl printed on your computer.');
    // The Home Screen icon opens with the key, because iPhone keeps its cookies apart from Safari's.
    if (req.method === 'GET' && url.pathname === '/phone.webmanifest') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ name: 'Kauzl', short_name: 'Kauzl', start_url: `/phone?key=${key}`, scope: '/', display: 'standalone', background_color: '#e4e7ea', theme_color: '#e4e7ea', icons: [{ src: '/phone-icon.png', sizes: '512x512', type: 'image/png' }] }));
    }
    const fine = (req.method === 'GET' && OPEN.some((re) => re.test(url.pathname))) || (req.method === 'POST' && url.pathname === '/api/timeline');
    if (!fine) return say(res, 404, 'Not on the phone.');
    // The key has been checked; Kauzl's own check expects this computer's name.
    req.headers.host = `127.0.0.1:${port}`;
    delete req.headers.origin;
    return handle(req, res);
  };
}

export function phoneLinks(port, key) {
  // Wi-Fi first (en0 on a Mac): a VPN or a virtual machine adds addresses a phone can't reach.
  return Object.entries(networkInterfaces()).flatMap(([name, list]) => list.map((n) => ({ ...n, name })))
    .filter((n) => n.family === 'IPv4' && !n.internal && !/^(utun|bridge|vmnet|docker|feth)/.test(n.name))
    .sort((a, b) => a.name.localeCompare(b.name)).map((n) => `http://${n.address}:${port}/phone?key=${key}`);
}

// The link as a code a camera can read: two rows per line, always black on white, whatever the window's colours.
export function phoneCode(link) {
  const { data, size } = encode(link, { border: 2 });
  const ink = (y, x) => (data[y]?.[x] ? 16 : 231);
  return Array.from({ length: Math.ceil(size / 2) }, (_, r) => `  ${Array.from({ length: size }, (_, x) => `\x1b[38;5;${ink(r * 2, x)};48;5;${ink(r * 2 + 1, x)}m▀`).join('')}\x1b[0m`).join('\n');
}
