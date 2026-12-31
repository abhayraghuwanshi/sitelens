// Loads config/config.json and refuses to start on a mistake, because phones
// pick the file up without an app update.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const LAYOUTS = ['bordered', 'editorial', 'photo'];
const MOTIFS = ['paithani', 'warli', 'toran', 'none'];
const FIELD_TYPES = ['text', 'date', 'time', 'choice', 'multiline', 'phone'];
const INCLUDES = ['pdf', 'reel'];
// Sold in Google Play, so old purchases must always resolve.
const REQUIRED_PRODUCTS = ['clean_pdf', 'pdf_reel'];

export function validateConfig(c) {
  const errors = [];
  const check = (ok, where, what) => { if (!ok) errors.push(`${where}: ${what}`); return ok; };
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const bool = (v, where) => check(typeof v === 'boolean', where, 'must be true or false');
  const oneOf = (v, list, where) => check(list.includes(v), where, `must be one of ${list.join(', ')}`);
  const posInt = (v, where) => check(Number.isInteger(v) && v > 0, where, 'must be a positive whole number');
  const label = (v, where) => {
    for (const lang of ['mr', 'en']) {
      check(typeof v?.[lang] === 'string' && v[lang].trim() !== '', `${where}.${lang}`, 'must be non-empty text');
    }
  };
  // Runs `each` on every object of a non-empty list whose ids are unique.
  const list = (items, where, each) => {
    if (!check(Array.isArray(items) && items.length > 0, where, 'must be a non-empty list')) return;
    const seen = new Set();
    items.forEach((item, i) => {
      if (!check(isObject(item), `${where}[${i}]`, 'must be an object')) return;
      const at = `${where}[${item.id ?? i}]`;
      check(typeof item.id === 'string' && /^[A-Za-z0-9_]+$/.test(item.id), at, 'needs an id of letters, digits or _');
      check(!seen.has(item.id), at, 'duplicate id');
      seen.add(item.id);
      each(item, at);
    });
  };

  if (!isObject(c)) throw new Error('config.json is not valid:\n- must be an object');
  posInt(c.version, 'version');
  posInt(c.minAppVersion, 'minAppVersion');

  list(c.products, 'products', (p, at) => {
    posInt(p.priceInr, `${at}.priceInr`);
    label(p.title, `${at}.title`);
    check(Array.isArray(p.includes) && p.includes.length > 0 && p.includes.every((x) => INCLUDES.includes(x)),
      `${at}.includes`, `must list ${INCLUDES.join(' or ')}`);
  });
  for (const id of REQUIRED_PRODUCTS) {
    check(Array.isArray(c.products) && c.products.some((p) => p?.id === id), 'products', `${id} is missing`);
  }

  list(c.templates, 'templates', (t, at) => {
    label(t.name, `${at}.name`);
    oneOf(t.layout, LAYOUTS, `${at}.layout`);
    oneOf(t.motif, MOTIFS, `${at}.motif`);
    bool(t.invocation, `${at}.invocation`);
    bool(t.reel, `${at}.reel`);
    for (const k of ['paper', 'ink', 'accent', 'accent2']) {
      check(/^#[0-9A-Fa-f]{6}$/.test(t.colors?.[k] ?? ''), `${at}.colors.${k}`, 'must look like #RRGGBB');
    }
  });

  const fieldIds = new Set();
  const required = [];
  list(c.sections, 'sections', (s, at) => {
    label(s.title, `${at}.title`);
    list(s.fields, `${at}.fields`, (f, fat) => {
      check(!fieldIds.has(f.id), fat, 'field id is used in another section');
      fieldIds.add(f.id);
      label(f.label, `${fat}.label`);
      oneOf(f.type, FIELD_TYPES, `${fat}.type`);
      bool(f.required, `${fat}.required`);
      bool(f.private, `${fat}.private`);
      if (f.required === true) required.push(f.id);
      if (f.type === 'phone') check(f.private === true, `${fat}.private`, 'phone fields must be private');
      if (f.type === 'choice') list(f.choices, `${fat}.choices`, (o, oat) => label(o.label, `${oat}.label`));
      else check(f.choices === undefined, `${fat}.choices`, 'only choice fields have choices');
    });
  });
  check(required.join() === 'fullName', 'sections', 'fullName must be the only required field');

  if (check(isObject(c.flags), 'flags', 'must be an object')) bool(c.flags.reelEnabled, 'flags.reelEnabled');

  if (errors.length) throw new Error(`config.json is not valid:\n- ${errors.join('\n- ')}`);
  return c;
}

export function loadConfig(path = new URL('../config/config.json', import.meta.url)) {
  const data = validateConfig(JSON.parse(readFileSync(path, 'utf8')));
  const body = JSON.stringify(data);
  const etag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 27)}"`;
  return { data, body, etag };
}
