// What the phone says about each service: what it's for, how to sign in, and where its key is.
// Order here is the order in the list. `server/phone-connect.mjs` does the rest.
const token = (label = 'Access token', more = {}) => ({ key: 'token', label, secret: true, ...more });

export const SERVICES = {
  plausible: {
    group: 'Visits', about: 'Visits, for websites that use Plausible', gives: 'See who visits your websites, where they come from and what they read, for websites without Google Analytics.', signIn: 'Continue with Plausible', after: 'Plausible asks if Kauzl may read your websites and their numbers.',
    key: { steps: ['In Plausible, open Settings, then API keys.', 'Make a new key and choose Stats API.'], href: 'https://plausible.io/settings/api-keys', open: 'Open Plausible', fields: [token('API key')] },
  },
  posthog: {
    group: 'Visits', about: 'Visits, for websites that use PostHog', gives: 'See who visits your websites, where they come from and what they read, for websites without Google Analytics.', signIn: 'Continue with PostHog', after: 'PostHog asks which project Kauzl may read.',
    key: { steps: ['In PostHog, open Settings, then Personal API keys, and make one.', 'Your project ID is in Settings, under Project.'], href: 'https://us.posthog.com/settings/user-api-keys', open: 'Open PostHog', fields: [token('Personal API key', { hint: 'phx_…' }), { key: 'project', label: 'Project ID', hint: '12345', number: true }, { key: 'region', label: 'Where is your PostHog?', pick: [['us', 'US'], ['eu', 'EU']] }] },
  },
  cloudflare: {
    group: 'Visits', about: 'Visits, for websites on Cloudflare', gives: 'See how many visits your websites get, where they come from and what they read, for websites without Google Analytics. Web Analytics has to be on for them in Cloudflare.', signIn: 'Continue with Cloudflare', after: 'Cloudflare asks which account Kauzl may read.',
    key: { steps: ['In Cloudflare, open My Profile, then API Tokens, and create a custom token.', 'Give it two permissions, both Read: Account Analytics and Account Settings.'], href: 'https://dash.cloudflare.com/profile/api-tokens', open: 'Open Cloudflare', fields: [token('API token')] },
    none: 'Cloudflare isn’t counting visits for any website yet. In Cloudflare, open Web Analytics and add yours.',
  },
  bing: {
    group: 'Search', about: 'Clicks and searches on Bing', gives: 'See what people search for on Bing before they reach you. ChatGPT search, Copilot and DuckDuckGo use Bing too.', signIn: 'Continue with Microsoft', after: 'Bing asks if Kauzl may read your websites.',
    key: { steps: ['In Bing Webmaster Tools, open Settings, then API access.', 'Choose API key, then Generate.'], href: 'https://www.bing.com/webmasters', open: 'Open Bing', fields: [token('API key')] },
    none: 'Bing has no websites for this account yet. In Bing Webmaster Tools, import them from Google Search Console.',
  },
  vercel: {
    group: 'Hosting', about: 'When your website went live', gives: 'Each time you put out a new version, it shows up beside your numbers, so you can see what it changed.', signIn: 'Continue with Vercel', after: 'Vercel asks which team and projects Kauzl may see.',
    key: { steps: ['In Vercel, open Account settings, then Tokens.', 'Make one for the team that owns your projects.'], href: 'https://vercel.com/account/settings/tokens', open: 'Open Vercel', fields: [token(), { key: 'team', label: 'Team ID, if you use a team', hint: 'team_…', free: true }] },
  },
  netlify: {
    group: 'Hosting', about: 'When your website went live', gives: 'Each time you put out a new version, it shows up beside your numbers, so you can see what it changed.', signIn: 'Continue with Netlify', after: 'Netlify asks if Kauzl may see your websites.',
    key: { steps: ['In Netlify, open User settings, then Applications.', 'Under Personal access tokens, make a new one.'], href: 'https://app.netlify.com/user/applications#personal-access-tokens', open: 'Open Netlify', fields: [token()] },
  },
  fly: {
    group: 'Hosting', about: 'When your app went live', gives: 'Each time you put out a new version, it shows up beside your numbers, so you can see what it changed.',
    key: { steps: ['In Fly.io, open Tokens and make one.', 'A read-only token is enough. In a terminal: fly tokens create readonly personal'], href: 'https://fly.io/dashboard/personal/tokens', open: 'Open Fly.io', fields: [token('Token')] },
  },
  appstore: {
    group: 'Stores', about: 'Downloads and sales from Apple', gives: 'See how many people download your iPhone apps each day. Apple sends each day’s number the day after.',
    none: 'Apple’s reports have no apps yet. An app shows up here the day after its first download.',
    // Apple has no sign-in for this, so each thing it wants comes with where to find it.
    key: {
      steps: [], intro: 'Apple has no sign-in for this, so it takes three things. It’s easiest on the computer where you use App Store Connect. Only an Admin or the Account Holder can make the key.',
      fields: [
        { key: 'key', label: '1. Key file', file: '.p8', say: 'Under Team Keys, make a key with the Sales and Reports role and download it. Apple lets you download it only once.', href: 'https://appstoreconnect.apple.com/access/integrations/api', open: 'Open Team Keys' },
        { key: 'keyId', label: 'Key ID', hint: '10 letters and digits', say: 'It’s beside the key you just made.', when: (v) => Boolean(v.key && !keyIdOf(v.keyName)) },
        { key: 'issuerId', label: '2. Issuer ID', hint: '57246542-96fe-…', say: 'On the same page, above the list of keys. Press Copy there.' },
        { key: 'vendor', label: '3. Vendor number', hint: '85012345', number: true, say: 'At the top left, under your name.', href: 'https://appstoreconnect.apple.com/itc/payments_and_financial_reports', open: 'Open Payments' },
      ],
    },
  },
};
export const GROUPS = [...new Set(Object.values(SERVICES).map((s) => s.group))];

// Apple names the file after the key: AuthKey_2X9R4HXF34.p8
export const keyIdOf = (name) => /AuthKey_([A-Z0-9]{8,14})(?![A-Z0-9])/i.exec(name || '')?.[1] || '';

export const stateOf = (s, about) => (s.on ? (s.error ? 'Needs another look' : 'Connected') : about);

// What one of your websites is over there: "tabs", "tabs and 1 more", or that it isn't.
export const thereAs = (site) => (!site.as.length ? 'Not found there' : site.as.length === 1 ? site.as[0] : `${site.as[0]} and ${site.as.length - 1} more`);

// What's asked for now: some things only when nothing else answers them.
export const asked = (fields, values) => fields.filter((f) => !f.when || f.when(values));
// Everything asked for is filled in.
export const ready = (fields, values) => asked(fields, values).every((f) => f.free || f.pick || String(values[f.key] || '').trim());

// A sign-in opens the browser. In the iPhone app that's Safari, with a sign-in of its own, so it goes
// through Kauzl's first. `me` is null on your own computer.
export function signInLink(to, me, inApp) {
  if (!me) return `/auth/${to}`;
  if (me.email) return `/login/google?then=${to}`;
  return inApp ? '' : `/auth/${to}`; // no account: only this very browser has their data
}

// Repos an app may be made of: the ones it has, then ones named like it, then the rest as GitHub has them.
export function reposFor(app, repos) {
  const plain = (t) => String(t || '').toLowerCase().replace(/^www\./, '').replace(/[^\p{L}\p{N}]+/gu, '');
  const names = [plain(app.name), plain((app.host || '').replace(/\.[a-z.]+$/, ''))].filter((n) => n.length > 3);
  const place = (r) => (app.repos.includes(r.name) ? 0 : names.some((n) => plain(r.name.split('/')[1]).includes(n)) ? 1 : 2);
  return [...repos].sort((a, b) => place(a) - place(b));
}
