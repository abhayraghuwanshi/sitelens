// Kauzl's guides, written once. They're read at kauzl.com/docs (server/docs-pages.mjs), on the
// Docs page (#/docs), in the side panel (?panel=doc:<key>), and beside a connection while you
// set it up. A connection's guide has the same key as its settings panel (Settings.jsx → PANELS).
//   slug    its address, /docs/<slug>        intro   one or two sentences
//   gets    what shows up once it's on       sample  { title, text, line? } one post it could make
//   ways    ways to connect: { title, sub?, steps, signIn? }. `signIn` is the service in
//           /api/connect; a Kauzl that can't sign in there leaves that way out.
//   steps   for a guide that isn't about connecting
//   sees    what Kauzl may read, and how to stop it     fixes   when something's wrong
//   notes   good to know                                code    commands to copy
// Words only, so the server can use them too. `like this` is code.

const GOOGLE_COMMANDS = [
  '(',
  '  set -e',
  '  umask 077',
  '  PROJECT_ID="your-google-cloud-project-id"',
  '  SA_NAME="kauzl-analytics"',
  '  SA_EMAIL="$SA_NAME@$PROJECT_ID.iam.gserviceaccount.com"',
  '  KEY_FILE="$HOME/kauzl-analytics-key.json"',
  '',
  '  gcloud services enable analyticsadmin.googleapis.com analyticsdata.googleapis.com --project="$PROJECT_ID"',
  '  gcloud iam service-accounts create "$SA_NAME" --display-name="Kauzl Analytics" --project="$PROJECT_ID"',
  '  gcloud iam service-accounts keys create "$KEY_FILE" --iam-account="$SA_EMAIL" --project="$PROJECT_ID"',
  '  printf "Service account email: %s\\nJSON key: %s\\n" "$SA_EMAIL" "$KEY_FILE"',
  ')',
].join('\n');

const stop = (where, what = 'a sign-in') => ({ title: 'To stop it', text: `Press Disconnect or Remove on its page in Kauzl. Then take ${what} away in ${where} too.` });

// A payment service's guide: what differs between them is how to make the key.
const payments = ({ key, slug, title, steps, reads, fixes = [] }) => ({
  key, slug, group: 'Your numbers', brand: key, title,
  intro: `What people pay you each day through ${title}, next to the visits that led there.`,
  gets: [
    'Money that came in each day, less refunds, on Home and in Trends',
    'A post when a day brings far more than usual',
    'Each site’s own money, if you have several',
  ],
  sample: { title: 'You made $240', text: '$90 more than the week before.', line: [20, 25, 15, 30, 40, 50, 60] },
  ways: [{ title: 'With a read-only key', sub: 'About two minutes.', steps: [...steps, { title: 'Paste it in Kauzl', body: 'Kauzl checks the key, then reads the last 90 days.' }, { title: 'Say what each site sells', body: 'With one site, everything is its. With several, a product named like a site is matched to it, and you pick the rest.' }] }],
  sees: [
    { title: 'It reads', text: reads },
    { title: 'It keeps', text: 'How much came in each day, for each product and currency. Payments come with names and emails. Kauzl throws those away and never stores them.' },
    { title: 'To stop it', text: `Press Remove on this page: the key and its numbers are deleted from Kauzl. Then delete the key in ${title} too.` },
  ],
  fixes: [
    ...fixes,
    { title: `The total isn’t what ${title} pays out`, text: 'Kauzl shows what people paid, less refunds. Fees and tax come off later.' },
    { title: 'A payment is on another day', text: 'Days are counted in UTC, so a late-night payment can be on the day before or after yours.' },
  ],
});

export const DOC_GROUPS = ['Start here', 'Your numbers', 'What you ship', 'Search and AI', 'Everything else'];

export const DOCS = [
  {
    key: 'how', slug: 'how-kauzl-works', group: 'Start here', icon: 'sparkles', title: 'How Kauzl works',
    intro: 'Kauzl puts your traffic on a calendar, next to what you shipped, so you can see what caused what.',
    steps: [
      { title: 'It reads your numbers', body: 'Visits come from Google Analytics or another analytics tool, and search clicks from Google and Bing.' },
      { title: 'It adds what you did', body: 'Deploys, releases, posts and your own notes land on the day they happened.' },
      { title: 'It compares each day with a usual one', body: 'A usual Tuesday is worked out from your recent Tuesdays, so a quiet Sunday isn’t called a drop.' },
      { title: 'You open a day to see why', body: 'What happened, where people came from, where they landed and which goals they reached.' },
    ],
    notes: [
      { title: 'Why is a number missing today?', text: 'Google Search reports 2–3 days late. Goals and journeys come from the BigQuery export, usually a day late.' },
      { title: 'Do I need everything connected?', text: 'No. One analytics tool is enough to start. Each connection adds one more thing to the same calendar.' },
    ],
  },
  {
    key: 'timeline', slug: 'trends', group: 'Start here', icon: 'calendar', title: 'Reading Trends',
    intro: 'Every day of your site on one calendar. Darker days had more visits.',
    steps: [
      { title: 'Look for the days that stand out', body: 'A small icon marks a day when something happened: a deploy, a release, a post or an alert.' },
      { title: 'Click a day', body: 'It opens beside the calendar: what happened, where people came from, where they landed and which goals they reached.' },
      { title: 'Press “Full day” for more', body: 'The day hour by hour, the countries, and each visitor’s path.' },
      { title: 'Change what the days show', body: 'The menu at the top switches from all traffic to landing pages, sources, searches or goals.' },
    ],
    go: { href: '#/timeline?tour=1', label: 'Take the tour' },
  },
  {
    key: 'inbox', slug: 'notifications', group: 'Start here', icon: 'bell', title: 'How notifications work',
    intro: 'What moved, broke or was mentioned, from every site, in one list.',
    notes: [
      { title: 'What you’re told about', text: 'Something moved more than usual, is nearly full, broke or was mentioned. Choose what to watch in its settings.' },
      { title: 'Ask about one', text: 'Open one to see what Kauzl saw, then ask about it there.' },
    ],
    go: { href: '#/inbox', label: 'Open notifications' },
  },
  {
    key: 'safety', slug: 'data-safety', group: 'Start here', icon: 'lock', title: 'How your data is kept safe',
    intro: 'Kauzl reads your data to show it to you. It isn’t sold, used for ads or used to train AI.',
    notes: [
      { title: 'Reading, not changing', text: 'Kauzl reads your analytics, search and hosting accounts. There are two exceptions, and both wait for you to ask: opening a pull request on GitHub, and sending your page addresses to Bing.' },
      { title: 'Your keys', text: 'With an account, keys are encrypted with a key unique to you. Without sign-in, they’re sealed to your browser. If you run Kauzl yourself, they stay on your computer.' },
      { title: 'Give the smallest access', text: 'Every guide here asks for read-only access where the service offers it. Make a separate key for Kauzl, so you can cancel it without breaking anything else.' },
      { title: 'AI assistants', text: 'Claude and other AI tools see your data only if you connect them or add their key.' },
      { title: 'Stopping access', text: 'Remove a key on its connection page, then delete it at the service too. For Google sign-in, use your Google account’s permissions page.' },
    ],
    more: { href: 'https://kauzl.com/privacy', label: 'Read the full privacy policy' },
  },
  {
    key: 'google', slug: 'google-analytics', group: 'Your numbers', brand: 'google', title: 'Google Analytics, Search and BigQuery',
    intro: 'Visits, searches and goals from Google. One key file lets Kauzl read all of it, and you choose what the key can see.',
    gets: [
      'Visits and visitors for each day, with where people came from and where they landed',
      'Search clicks, positions and the words people searched for',
      'Goals and each visitor’s path, once GA4 is linked to BigQuery',
    ],
    sample: { title: '418 visits yesterday', text: 'Usually about 260 on a Tuesday. Most of the extra came from Reddit.', line: [240, 262, 251, 270, 248, 266, 418] },
    ways: [
      {
        title: 'With a key file', sub: 'About ten minutes. You choose exactly what it can see.',
        steps: [
          { title: 'Create a service account', body: 'In Google Cloud: IAM & Admin → Service Accounts → Create. It’s a robot user with its own email address.', href: 'https://console.cloud.google.com/iam-admin/serviceaccounts', cta: 'Google Cloud' },
          { title: 'Turn on two APIs', body: 'In the same project, enable the Google Analytics Admin API and the Google Analytics Data API.', href: 'https://console.cloud.google.com/apis/library', cta: 'API library' },
          { title: 'Download its key', body: 'Open the service account → Keys → Add key → Create new key → JSON.' },
          { title: 'Let it see Analytics', body: 'In GA4: Admin → Property access management. Add the robot’s email as a Viewer.', href: 'https://analytics.google.com/analytics/web/', cta: 'Google Analytics' },
          { title: 'Let it see Search Console', body: 'Settings → Users and permissions. Add the same email as Restricted.', href: 'https://search.google.com/search-console', cta: 'Search Console' },
          { title: 'Give Kauzl the file', body: 'On Kauzl’s Google page, choose the file and press “Use this key”. Then pick the property in your site’s settings.' },
        ],
      },
      {
        title: 'By signing in', sub: 'Quicker, with nothing to create.',
        steps: [
          { title: 'Press “Sign in with Google”', body: 'It’s on Kauzl’s Google page. Google may warn you first, because it hasn’t reviewed Kauzl yet.' },
          { title: 'Allow Analytics and Search Console', body: 'Tick both boxes on Google’s page. You can allow BigQuery and Cloud logs later, if you use them.' },
          { title: 'Pick the property', body: 'In your site’s settings, choose which Analytics property and which Search Console site it uses.' },
        ],
      },
    ],
    code: { title: 'Prefer a terminal?', text: 'This does the first three steps of the key file. Put your own project ID in, and run it in Google Cloud Shell or where you’ve signed in with gcloud.', value: GOOGLE_COMMANDS },
    sees: [
      { title: 'It can read', text: 'Analytics and Search Console. BigQuery and Cloud logs only if you allow them.' },
      { title: 'It can’t', text: 'Change your property, your site or anything in Google Cloud. A Viewer can’t.' },
      { title: 'To stop it', text: 'Remove the key here, then delete it under its service account. For a sign-in, remove Kauzl in your Google account’s third-party connections.' },
    ],
    fixes: [
      { title: 'My property isn’t in the list', text: 'The key’s email isn’t a Viewer on it yet. Add it in GA4 under Property access management, then reload Kauzl.' },
      { title: 'Google won’t let me create a key', text: 'Some organisations block it. Ask your Google Cloud admin, use a project outside the organisation, or sign in instead.' },
      { title: 'I don’t own the property', text: 'Viewer access is enough. Ask whoever does to add you, or the key’s email, as a Viewer.' },
    ],
    notes: [
      { title: 'For goals and journeys', text: 'Link GA4 to BigQuery (Admin → Product links → BigQuery links, Daily). Then give the robot BigQuery Data Viewer on the export dataset and BigQuery Job User on the project.' },
      { title: 'Keep the file private', text: 'Anyone with it can read what the robot can. Don’t put it in your code.' },
    ],
    more: { href: 'https://kauzl.com/guides/ga4-bigquery-export/', label: 'GA4 to BigQuery, step by step' },
  },
  {
    key: 'plausible', slug: 'plausible', group: 'Your numbers', brand: 'plausible', title: 'Plausible',
    intro: 'Visitors, page views and goals from Plausible, for a site that doesn’t use Google Analytics.',
    gets: [
      'Daily visitors, page views, visits and bounce rate for each site',
      'Top pages, the sources that sent people, and goals reached',
      'Alerts when traffic moves, for a site with no Google Analytics',
    ],
    sample: { title: '132 visitors yesterday', text: 'Usually about 80. Your new post brought 41 of them.', line: [78, 84, 71, 80, 88, 79, 132] },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute, on any Plausible plan.', signIn: 'plausible',
        steps: [
          { title: 'Press Connect Plausible', body: 'Plausible opens and asks which team Kauzl may read.' },
          { title: 'Allow it', body: 'You come back to Kauzl. Sites are matched to yours by domain.' },
        ],
      },
      {
        title: 'With an API key', sub: 'For your own Plausible server, or if you’d rather not sign in.',
        steps: [
          { title: 'Create a Stats API key', body: 'In Plausible: Settings → API keys → New API key, and choose Stats API. Some plans don’t have it.', href: 'https://plausible.io/settings/api-keys', cta: 'Plausible API keys' },
          { title: 'Paste it in Kauzl', body: 'With your own server, make the key there and give Kauzl its address as well.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'The list of your sites, and their numbers.' },
      { title: 'It can’t', text: 'Change your sites, goals or team.' },
      stop('Plausible', 'the sign-in or key'),
    ],
    fixes: [
      { title: 'A site says “Not in Plausible”', text: 'Its address in Kauzl and in Plausible are different. Pick the Plausible site by hand in the list.' },
      { title: 'I can’t find the API keys page', text: 'Your plan may not include the Stats API. Sign in instead: that works on every plan.' },
    ],
  },
  {
    key: 'posthog', slug: 'posthog', group: 'Your numbers', brand: 'posthog', title: 'PostHog',
    intro: 'Visitors, sessions, top pages and conversions from the page views PostHog already records.',
    gets: [
      'Daily visitors, page views, sessions and bounce rate for each site',
      'Top pages, where people came from, and your own conversion events',
      'Alerts when traffic moves, for a site with no Google Analytics',
    ],
    sample: { title: '96 visitors yesterday', text: 'About what you usually get. 7 of them signed up.', line: [88, 97, 92, 85, 101, 90, 96] },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute, on PostHog Cloud.', signIn: 'posthog',
        steps: [
          { title: 'Press Connect PostHog', body: 'PostHog opens and asks which project Kauzl may read. Pick one.' },
          { title: 'Allow it', body: 'You come back to Kauzl. Sites are matched by the address in your page views.' },
        ],
      },
      {
        title: 'With an API key', sub: 'For your own PostHog server, or if you’d rather not sign in.',
        steps: [
          { title: 'Create a personal API key', body: 'In PostHog: Settings → Personal API keys → Create personal API key. Reading queries is all Kauzl needs.', href: 'https://us.posthog.com/settings/user-api-keys', cta: 'PostHog API keys' },
          { title: 'Find your project ID', body: 'Settings → Project → Project ID.' },
          { title: 'Paste both in Kauzl', body: 'Give the US or EU address, or your own server’s.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'The one project you pick, by asking it questions. Kauzl asks for page views, sessions and conversions.' },
      { title: 'It can’t', text: 'Change events, flags, people or settings.' },
      stop('PostHog', 'the sign-in or key'),
    ],
    fixes: [
      { title: 'My site isn’t in the list', text: 'PostHog has no page view from it in the last 30 days. Open the site once with PostHog installed, then come back.' },
      { title: 'It’s reading the wrong project', text: 'Press Connect again and pick the other one. Kauzl reads one PostHog project at a time.' },
    ],
  },
  {
    key: 'cloudflare', slug: 'cloudflare-web-analytics', group: 'Your numbers', brand: 'cloudflare', title: 'Cloudflare Web Analytics',
    intro: 'Visits, pages and countries, for sites with Cloudflare’s Web Analytics on. No cookies needed.',
    gets: [
      'Visits and page views for each day, for a site with no Google Analytics',
      'Where people came from, where they landed, and their country, device and browser',
      'Alerts when traffic moves',
    ],
    sample: { title: '340 visits yesterday', text: 'Usually about 210. Most of the extra came from Germany.', line: [200, 220, 190, 210, 230, 210, 340] },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute.', signIn: 'cloudflare',
        steps: [
          { title: 'Press Connect Cloudflare', body: 'Cloudflare asks to let Kauzl read your analytics and your list of sites.' },
          { title: 'Allow it', body: 'You come back to Kauzl. Sites are matched to yours by domain.' },
        ],
      },
      {
        title: 'With an API token', sub: 'If Cloudflare turns the sign-in away, or you’d rather not use it.',
        steps: [
          { title: 'Create a custom token', body: 'My Profile → API Tokens → Create Token → Custom token.', href: 'https://dash.cloudflare.com/profile/api-tokens', cta: 'Cloudflare tokens' },
          { title: 'Give it two permissions', body: 'Account → Account Analytics → Read, and Account → Account Settings → Read. The second is how Kauzl finds your sites.' },
          { title: 'Paste it in Kauzl', body: 'Press Save. Kauzl says how many sites it found.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Your account’s analytics, and its name and list of sites.' },
      { title: 'It can’t', text: 'Change your DNS, your sites or any setting.' },
      stop('Cloudflare', 'the sign-in or token'),
    ],
    fixes: [
      { title: 'It’s connected, but there are no visits', text: 'Web Analytics is off for that site. In Cloudflare, open Web Analytics, add the site and wait a day.' },
      { title: 'The numbers are round', text: 'Cloudflare estimates them, so small ones come in tens. It counts visits, not people.' },
    ],
    notes: [
      { title: 'How far back it goes', text: 'Cloudflare keeps about six months. Kauzl keeps the days it has read for longer.' },
    ],
  },
  {
    key: 'metrics', slug: 'databases', group: 'Your numbers', icon: 'database', title: 'Your own database',
    intro: 'See how full each database is, get warned before it runs out, and put any number you store on the calendar.',
    gets: [
      'How full each database is, and a warning at 80% of its limit',
      'Any number you can write a query for, like sign-ups, one per day',
      'A place to ask it anything: pick a sample query or write your own, and see the rows',
      'An alert when a database is paused or stops answering',
    ],
    sample: { title: '12 people signed up yesterday', text: 'Usually about 5. It’s your best day this month.', line: [4, 6, 5, 3, 7, 5, 12] },
    ways: [
      {
        title: 'Supabase, by signing in', sub: 'Nothing to copy.', signIn: 'supabase',
        steps: [
          { title: 'Press Connect Supabase', body: 'It’s under Add database → Supabase. Choose an organization there.' },
          { title: 'Pick a project', body: 'Tick the sites that use it. Each one gets a Databases page.' },
        ],
      },
      {
        title: 'Any database, with its address', sub: 'Supabase, Neon, PlanetScale, Turso, Upstash, Cloudflare D1, Postgres or MySQL.',
        steps: [
          { title: 'Make a read-only user', body: 'Kauzl only needs to read, and a separate user can be cancelled later.' },
          { title: 'Copy the connection details', body: 'Where to find them for each service is listed below.' },
          { title: 'Add it in Kauzl', body: 'Tick the sites that use it. To chart a number, write a query that gives one per day.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'With a Supabase sign-in: your organizations, projects, usage and database, all read-only. With an address: whatever that user can.' },
      { title: 'What it does with it', text: 'Reads size and limits, and runs the queries you write. It never writes.' },
      stop('Supabase, or delete the user', 'the sign-in'),
    ],
    fixes: [
      { title: 'It can’t reach the database', text: 'It has to be open to the internet. For Supabase, use the Session pooler address, not the direct one.' },
      { title: 'My query saves, but the graph is empty', text: 'Return one row per day, with the date as `day` and the number as `value`.' },
      { title: 'When does it warn me?', text: 'At 80% of a limit, again when the limit is reached, and when a database is paused or stops answering. You can change this in the alert settings.' },
    ],
    notes: [
      { title: 'Asking it a question', text: 'Open Databases → Run a query. Pick a table and a sample, or write your own SQL. You see the first 200 rows, and a query with a `day` and a `value` can be saved as a daily number.' },
      { title: 'Supabase', text: 'Project → Connect → Session pooler → URI, with your database password in it. An access token is optional: it adds data sent out, requests, invoices, and whether the project is paused.' },
      { title: 'Upstash', text: 'Your database → REST API: the URL and the read-only token. An account key is optional: it adds commands used this month and your plan’s limits. Upstash doesn’t offer one for accounts made through Vercel or Fly.io.' },
      { title: 'Neon', text: 'Project dashboard → Connect → connection string.' },
      { title: 'PlanetScale', text: 'Database → Connect → General → the mysql:// address.' },
      { title: 'Turso', text: 'Run `turso db show <db> --url` for the address and `turso db tokens create <db> --read-only` for the token.' },
      { title: 'Cloudflare D1', text: 'An API token with Account → D1 → Read, plus your account ID and database ID.' },
      { title: 'Railway, Render, RDS or your own server', text: 'The postgresql:// or mysql:// address from its dashboard.' },
    ],
  },
  {
    key: 'github', slug: 'github', group: 'What you ship', brand: 'github', title: 'GitHub',
    intro: 'Releases on the calendar, plus stars, repo traffic and downloads.',
    gets: [
      'Releases, new stars and pull requests in your feed',
      'Views, clones and downloads for each repo, updated every hour',
      'History that keeps growing: GitHub itself forgets repo traffic after 14 days',
    ],
    sample: { title: '9 people starred your repo', text: 'The most in one day so far, after v1.4 came out.', line: [12, 13, 13, 15, 16, 18, 27] },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute. You pick the repos.', signIn: 'github',
        steps: [
          { title: 'Press Connect GitHub', body: 'GitHub asks which repos Kauzl may see. Pick some, or all.' },
          { title: 'Switch on the ones for Home', body: 'Repos you switch on show on Home as open source, and their news is in its feed.' },
        ],
      },
      {
        title: 'With a token', sub: 'If you’d rather not sign in.',
        steps: [
          { title: 'Create a fine-grained token', body: 'Pick your repos. Under permissions, set Administration, Metadata, Issues and Pull requests to read. Repo traffic needs the first one.', href: 'https://github.com/settings/personal-access-tokens/new', cta: 'New GitHub token' },
          { title: 'Paste it in Kauzl', body: 'The first read starts right away.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'The repos you choose: traffic, stars, releases, issues and pull requests.' },
      { title: 'The one thing it can change', text: 'It opens a pull request when you ask for one from the article editor. You decide whether to merge it.' },
      stop('GitHub’s settings, under Applications', 'the sign-in or token'),
    ],
    fixes: [
      { title: 'A repo is missing', text: 'Press Choose repos on this page and tick it on GitHub. With a token, edit the token’s list of repos.' },
      { title: 'There’s no traffic for a repo', text: 'GitHub shows traffic only to people who can push to it. Ask for write access, or connect as its owner.' },
    ],
  },
  {
    key: 'vercel', slug: 'vercel', group: 'What you ship', brand: 'vercel', title: 'Vercel',
    intro: 'Every production deploy, next to the traffic that followed. With a token, visits and charges too.',
    gets: [
      'Production deploys as moments in each site’s Trends',
      'Failed deploys, so you notice before your visitors do',
      'With an access token: visits from Web Analytics, and what each project was charged on paid plans',
    ],
    sample: { title: 'Your site was deployed', text: '“Shorter sign-up form” went live at 14:02. Visits stayed as usual afterwards.' },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute. Shows deploys.', signIn: 'vercel',
        steps: [
          { title: 'Press Connect Vercel', body: 'Pick the account or team that owns your projects, then all projects or some of them.' },
          { title: 'Add your projects', body: 'They’re listed right after, with a button to add each one as a site.' },
        ],
      },
      {
        title: 'With an access token', sub: 'Shows visits and charges too. Vercel doesn’t share those with a sign-in.',
        steps: [
          { title: 'Create a token', body: 'Set its scope to the team that owns your projects.', href: 'https://vercel.com/account/settings/tokens', cta: 'Vercel tokens' },
          { title: 'Paste it in Kauzl', body: 'Add the team ID too if your projects aren’t in your default team.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'With a sign-in: projects, deploys and domains, read-only. With a token: visits and charges as well.' },
      { title: 'It doesn’t', text: 'Deploy, or change anything. A token could do more than read, but Kauzl never uses that.' },
      stop('Vercel', 'the integration or token'),
    ],
    fixes: [
      { title: 'I see deploys but no visits', text: 'Visits need an access token, and Web Analytics turned on for that project in Vercel.' },
      { title: 'Visits stop after a month', text: 'Vercel’s free plan only answers for the last 31 days.' },
      { title: 'My projects aren’t there', text: 'They’re in another team. Connect again and pick it, or add that team’s ID with your token.' },
    ],
  },
  {
    key: 'cloudflarepages', slug: 'cloudflare-pages', group: 'What you ship', brand: 'cloudflarepages', title: 'Cloudflare Pages',
    intro: 'Production deploys, including the ones that failed, next to the traffic that followed.',
    gets: [
      'Every production deploy as a moment in the site’s Trends',
      'Failed deploys too, so you notice before your visitors do',
      'Your Pages projects, matched to your sites by domain',
    ],
    sample: { title: 'A deploy failed', text: '“Update the pricing page” didn’t build. Your site still shows the version before it.' },
    ways: [
      {
        title: 'With an API token', sub: 'About two minutes.',
        steps: [
          { title: 'Create a custom token', body: 'My Profile → API Tokens → Create Token → Custom token.', href: 'https://dash.cloudflare.com/profile/api-tokens', cta: 'Cloudflare tokens' },
          { title: 'Give it two permissions', body: 'Account → Cloudflare Pages → Read, and Account → Account Settings → Read. The second is how Kauzl finds your projects.' },
          { title: 'Paste it in Kauzl', body: 'Press Save. Each project is matched to a site by domain. Pick one by hand if it guessed wrong.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Your accounts’ names, and your Pages projects and their deploys.' },
      { title: 'It can’t', text: 'Deploy, or change a project, your DNS or any setting. Both permissions are read-only.' },
      stop('Cloudflare', 'the token'),
    ],
    fixes: [
      { title: 'I already connected Cloudflare', text: 'That one is for Web Analytics, and can’t read Pages. Add the Cloudflare Pages permission to its token and you can use the same one here.' },
      { title: 'My previews don’t show', text: 'Only production deploys do. Previews stay out, so Trends shows what visitors saw.' },
    ],
  },
  {
    key: 'netlify', slug: 'netlify', group: 'What you ship', brand: 'netlify', title: 'Netlify',
    intro: 'Production deploys, including the ones that failed, next to the traffic that followed.',
    gets: [
      'Every production deploy as a moment in the site’s Trends',
      'Failed deploys too, so you notice before your visitors do',
      'Your Netlify sites, matched to yours by domain',
    ],
    sample: { title: 'A deploy failed', text: '“Update the pricing page” didn’t build. Your site still shows the version before it.' },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute.', signIn: 'netlify',
        steps: [
          { title: 'Press Connect Netlify', body: 'Netlify asks to let Kauzl in. Allow it.' },
          { title: 'Check the matches', body: 'Each Netlify site is matched to yours by domain. Pick one by hand if it guessed wrong.' },
        ],
      },
      {
        title: 'With a token', sub: 'If you’d rather not sign in.',
        steps: [
          { title: 'Create a personal access token', body: 'User settings → Applications → Personal access tokens → New access token.', href: 'https://app.netlify.com/user/applications#personal-access-tokens', cta: 'Netlify tokens' },
          { title: 'Paste it in Kauzl', body: 'Press Save. Your sites are listed right after.' },
        ],
      },
    ],
    sees: [
      { title: 'What Kauzl reads', text: 'Your name, sites, deploys and the name of your plan.' },
      { title: 'It doesn’t', text: 'Build, publish or change anything. Netlify has no read-only choice, so access may allow more, but Kauzl never uses that.' },
      stop('Netlify, under User settings → Applications', 'the sign-in or token'),
    ],
    fixes: [
      { title: 'My previews don’t show', text: 'Only production deploys do. Previews and branch deploys stay out, so the calendar shows what visitors saw.' },
      { title: 'There’s no cost', text: 'Netlify doesn’t share what a site costs.' },
    ],
  },
  {
    key: 'fly', slug: 'fly-io', group: 'What you ship', brand: 'fly', title: 'Fly.io',
    intro: 'Releases, requests, memory, disk and an estimated cost for each app.',
    gets: [
      'Every release as a moment in the site’s Trends',
      'Requests, server errors and response time for each app',
      'Memory and disk each day, and what the app costs a month at Fly’s list prices',
    ],
    sample: { title: 'Release 42 is live', text: 'Your app restarted once and has answered every request since.' },
    ways: [
      {
        title: 'With a read-only token', sub: 'About two minutes. Fly has no sign-in for other apps.',
        steps: [
          { title: 'Create the token', body: 'In a terminal, run `fly tokens create readonly personal`. Use your organisation’s name in place of “personal” if you have one.', href: 'https://fly.io/dashboard/personal/tokens', cta: 'Fly tokens' },
          { title: 'Paste it in Kauzl', body: 'Copy all of it, from `FlyV1` to the end. Kauzl lists your apps and matches them to your sites by domain.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Apps, releases, machines, disks and metrics. Not your bill, which Fly doesn’t share.' },
      { title: 'It can’t', text: 'Deploy, scale or change anything: the token is read-only.' },
      stop('Fly, under Tokens', 'the token'),
    ],
    fixes: [
      { title: 'It’s saved, but there are no apps', text: 'A token only sees the organisation it was made for. Make one for the organisation your apps are in.' },
      { title: 'The history is short', text: 'Fly keeps about two weeks. Kauzl saves one reading a day for a site linked to an app, so it grows from there.' },
    ],
  },
  {
    key: 'firebase', slug: 'firebase', group: 'What you ship', brand: 'firebase', title: 'Firebase App Hosting',
    intro: 'Deploys, errors and AI crawler visits, from your server’s own log.',
    gets: [
      'Deploys as moments in the site’s Trends',
      'Pages your server sent, and the errors it answered with',
      'Which AI crawlers came by, and what they read',
    ],
    sample: { title: 'ChatGPT read 14 of your pages', text: 'Mostly your guides. Last week it read 3.', line: [2, 1, 3, 2, 4, 3, 14] },
    ways: [
      {
        title: 'Through your Google connection', sub: 'About three minutes.',
        steps: [
          { title: 'Connect Google first', body: 'Firebase uses the same connection.' },
          { title: 'Allow reading logs', body: 'With a key file, give the robot’s email the Logs Viewer role in your Firebase project. With Google sign-in, allow Cloud logs.' },
          { title: 'Press “Find my backends”', body: 'Kauzl looks for the backend that serves your site and links it.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'The request log of your Google Cloud projects, read-only.' },
      { title: 'Visitors’ IP addresses', text: 'They’re scrambled with a code that changes daily, and never stored.' },
      { title: 'To stop it', text: 'Press Unlink on this page. That also removes the requests Kauzl had read.' },
    ],
    fixes: [
      { title: 'No backend was found', text: 'Kauzl looks for traffic in the last 3 days. Open your site once and try again, or link the backend by hand.' },
      { title: 'It says log access is missing', text: 'Sign in with Google again and allow “View log data”, or give the key’s email the Logs Viewer role.' },
    ],
  },
  {
    key: 'appstore', slug: 'app-store-connect', group: 'What you ship', brand: 'appstore', title: 'App Store Connect',
    intro: 'Your iPhone or Mac app’s daily downloads, countries and sales, from Apple’s own reports.',
    gets: [
      'New downloads for each day, with the past year filled in',
      'Downloads by country, updates and sales',
      'Downloads as a goal on Home and in Trends',
    ],
    sample: { title: '31 people downloaded your app', text: 'Usually about 12. Most were in India and the US.', line: [11, 14, 9, 12, 13, 12, 31] },
    ways: [
      {
        title: 'With a team key', sub: 'About five minutes. Apple has no sign-in for this.',
        steps: [
          { title: 'Create a team key', body: 'Users and Access → Integrations → Team Keys. Give it the Sales and Reports role. Only the Account Holder or an Admin can.', href: 'https://appstoreconnect.apple.com/access/integrations/api', cta: 'App Store Connect' },
          { title: 'Download the .p8 file', body: 'Apple lets you download it once, so keep it somewhere safe.' },
          { title: 'Copy the issuer ID', body: 'It’s on the same page, above the list of keys.' },
          { title: 'Find your vendor number', body: 'In Payments and Financial Reports, at the top left.', href: 'https://appstoreconnect.apple.com/itc/payments_and_financial_reports', cta: 'Financial reports' },
          { title: 'Give Kauzl all three, then pick your apps', body: 'Kauzl lists the apps in your account. Press Add on the ones you want to follow.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Sales reports: downloads, updates and sales by country.' },
      { title: 'It can’t', text: 'Change your apps, reviews, builds or prices. The Sales and Reports role can’t.' },
      { title: 'To stop it', text: 'Press Disconnect on this page: the key and its numbers are deleted from Kauzl. Then revoke the key in App Store Connect.' },
    ],
    fixes: [
      { title: 'Yesterday is empty', text: 'Apple publishes each day’s report the day after. Until then Kauzl leaves the day blank, not zero.' },
      { title: 'My app isn’t listed', text: 'It shows up the day after its first download from the App Store.' },
      { title: 'TestFlight installs are missing', text: 'Apple’s sales reports leave them out, so numbers start when the app is on the App Store.' },
    ],
    notes: [
      { title: 'Only want ratings?', text: 'Ratings and versions need no key. Add your app by its App Store link under Stores.' },
    ],
    more: { href: 'https://kauzl.com/guides/multiple-apps-app-store-connect/', label: 'Seeing all your apps in one place' },
  },
  payments({
    key: 'stripe', slug: 'stripe', title: 'Stripe', reads: 'Charges, refunds, paid invoices, checkouts and your list of products.',
    steps: [{ title: 'Create a restricted key', body: 'Developers → API keys → Create restricted key, with test mode off. Set Charges and Refunds, Invoices, Checkout Sessions, and Products to Read.', href: 'https://dashboard.stripe.com/apikeys', cta: 'Stripe API keys' }],
    fixes: [{ title: 'Money isn’t on the right product', text: 'A payment made without an invoice or a checkout doesn’t say what it was for. It counts for the site that has everything in Stripe.' }],
  }),
  payments({
    key: 'dodo', slug: 'dodo-payments', title: 'Dodo Payments', reads: 'Payments, refunds and your list of products.',
    steps: [{ title: 'Create an API key', body: 'Switch to Live Mode, then Developer → API Keys. Choose Read-only reporting.', href: 'https://app.dodopayments.com/developer/api-keys', cta: 'Dodo Payments keys' }],
    fixes: [{ title: 'It says the key isn’t accepted', text: 'Keys made in Test Mode don’t work here. Make one in Live Mode.' }],
  }),
  payments({
    key: 'polar', slug: 'polar', title: 'Polar', reads: 'Orders, refunds and your list of products.',
    steps: [{ title: 'Create an access token', body: 'In your organization’s settings. Turn on `orders:read`, `products:read` and `refunds:read`.', href: 'https://polar.sh/to/dashboard/settings/access-tokens', cta: 'Polar tokens' }],
  }),
  payments({
    key: 'paddle', slug: 'paddle', title: 'Paddle', reads: 'Transactions, refunds, chargebacks and your list of products.',
    steps: [{ title: 'Create an API key', body: 'Developer Tools → Authentication → API keys, in your live account. Set Transactions, Adjustments and Products to Read.', href: 'https://vendors.paddle.com', cta: 'Paddle' }],
    fixes: [{ title: 'It stopped working after a while', text: 'Paddle’s keys have an expiry date. Make a new key and press Replace here. Your numbers stay.' }],
  }),
  {
    key: 'bing', slug: 'bing-webmaster-tools', group: 'Search and AI', brand: 'bing', title: 'Bing Webmaster Tools',
    intro: 'Bing clicks and searches. DuckDuckGo, Copilot and ChatGPT search use Bing’s index too.',
    gets: [
      'Clicks and appearances in Bing, and the searches behind them',
      'Which pages Bing shows, and problems it had reading your site',
      'An idea of how you do in DuckDuckGo, Copilot and ChatGPT search',
    ],
    sample: { title: '18 clicks from Bing', text: 'Up from 11 the week before. “simple invoice template” brought the most.', line: [9, 10, 12, 11, 13, 15, 18] },
    ways: [
      {
        title: 'By signing in', sub: 'Under a minute, if your sites are in Bing already.', signIn: 'bing',
        steps: [
          { title: 'Add your sites to Bing', body: '“Import from Google Search Console” adds them all in one click.', href: 'https://www.bing.com/webmasters', cta: 'Bing Webmaster Tools' },
          { title: 'Press Connect Bing', body: 'Sign in with the Microsoft, Google or Facebook account you use there.' },
        ],
      },
      {
        title: 'With an API key', sub: 'If you’d rather not sign in.',
        steps: [
          { title: 'Add your sites to Bing', body: '“Import from Google Search Console” adds them all in one click.', href: 'https://www.bing.com/webmasters', cta: 'Bing Webmaster Tools' },
          { title: 'Create the key', body: 'Settings (the gear) → API access → API key → Generate.' },
          { title: 'Paste it in Kauzl', body: 'Kauzl matches Bing’s sites to yours by domain.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Your sites in Bing: clicks, searches, pages and crawling.' },
      { title: 'The one thing it can send', text: 'Page addresses you ask it to submit to Bing. A sign-in is read-only, so that needs an API key.' },
      stop('Bing Webmaster Tools', 'the sign-in or key'),
    ],
    fixes: [
      { title: 'My site says “Not in Bing”', text: 'Add it in Bing Webmaster Tools and verify it, then reload this page.' },
      { title: 'The last few days are missing', text: 'Bing reports 1–3 days late.' },
    ],
    more: { href: 'https://kauzl.com/guides/bing-webmaster-tools/', label: 'Setting up Bing Webmaster Tools' },
  },
  {
    key: 'anthropic', slug: 'claude-answer-checks', group: 'Search and AI', brand: 'claude', title: 'Claude, for AI answer checks',
    intro: 'Asks Claude the questions your customers ask, and shows whether it mentions you.',
    gets: [
      'Claude’s answer to each question, using live web search',
      'Whether it names you, and which pages it links to',
      'A history for each question, so you see when you start or stop showing up',
    ],
    sample: { title: 'Claude now mentions you', text: 'Asked for “a simple invoice app”, it named you third and linked to your pricing page.' },
    ways: [
      {
        title: 'With an API key', sub: 'About two minutes. You pay Anthropic for each check.',
        steps: [
          { title: 'Create an API key', body: 'In the Claude Console, under API keys. The account needs some credit.', href: 'https://console.anthropic.com/settings/keys', cta: 'Claude Console' },
          { title: 'Paste it in Kauzl', body: 'Press Save.' },
          { title: 'Add your questions', body: 'In your site’s AI answers view. Then press Run.' },
        ],
      },
    ],
    sees: [
      { title: 'What’s sent to Claude', text: 'The questions you write, and nothing else from your account.' },
      { title: 'What it costs', text: 'About $0.05–0.20 for each question, each time it runs. Anthropic bills your own account.' },
      stop('the Claude Console', 'the key'),
    ],
    fixes: [
      { title: 'It says web search is off', text: 'An admin of your organisation can allow it in the Claude Console, under Settings → Privacy.' },
      { title: 'It says there’s no credit', text: 'Add some in the Claude Console, under Billing.' },
    ],
  },
  {
    key: 'openrouter', slug: 'openrouter', group: 'Search and AI', brand: 'openrouter', title: 'ChatGPT, Gemini, Perplexity and Grok',
    intro: 'One OpenRouter account asks your customers’ questions in all four.',
    gets: [
      'The same questions asked in ChatGPT, Gemini, Perplexity and Grok',
      'Answers that use each one’s own web search, as your customers see them',
      'Whether each names you and links to your pages, side by side',
    ],
    sample: { title: 'Perplexity links to you', text: 'Two of your four questions now link to your site. ChatGPT names you, without a link.' },
    ways: [
      {
        title: 'By signing in', sub: 'About two minutes, with a little credit.',
        steps: [
          { title: 'Press Connect OpenRouter', body: 'Sign in there and press Authorize. You can set a spending limit for Kauzl on the same page.' },
          { title: 'Add a few dollars of credit', body: 'You pay for each question.', href: 'https://openrouter.ai/credits', cta: 'Credits' },
          { title: 'Choose the assistants', body: 'Switch off the ones you don’t need. Then press Run in your site’s AI answers view.' },
        ],
      },
      {
        title: 'With an API key', sub: 'If you’d rather paste one.',
        steps: [
          { title: 'Create a key', body: 'Give it a spending limit if you like.', href: 'https://openrouter.ai/keys', cta: 'OpenRouter keys' },
          { title: 'Paste it in Kauzl', body: 'Press Save.' },
        ],
      },
    ],
    sees: [
      { title: 'What’s sent to them', text: 'The questions you write, and nothing else from your account.' },
      { title: 'What it costs', text: 'About $0.01–0.05 for each question to each assistant, from your OpenRouter credit.' },
      stop('OpenRouter, under Keys', 'Kauzl’s key'),
    ],
    fixes: [
      { title: 'It says there’s no credit', text: 'Add some at OpenRouter, or raise the spending limit you set for Kauzl.' },
    ],
  },
  {
    key: 'mcp', slug: 'ask-claude', group: 'Search and AI', brand: 'claude', title: 'Claude and ChatGPT',
    intro: 'Ask about your sites where you already chat, and have the answer posted in your Kauzl feed.',
    gets: [
      'Answers from your own numbers: “Why did traffic drop last Tuesday?”',
      'Posts in your feed, with labels like Good news or Problem, big numbers, graphs and people',
      'Help setting up goals: it reads your site’s code and writes them for you',
    ],
    sample: { title: 'Your guide brought 3 times the visits', text: 'Claude looked at the week and posted what it found, with the numbers drawn.' },
    ways: [
      {
        title: 'Claude, on the web, computer or phone', sub: 'About a minute. Needs an invited Kauzl account.',
        steps: [
          { title: 'Add a custom connector', body: 'In Claude, open Connectors and press Add custom connector.', href: 'https://claude.ai/customize/connectors', cta: 'Claude’s connectors' },
          { title: 'Paste Kauzl’s address', body: '`https://kauzl.com/mcp`' },
          { title: 'Press Connect and sign in', body: 'Kauzl shows who’s asking and what it could do. Press Allow.' },
        ],
      },
      {
        title: 'Claude Code', sub: 'One command.',
        steps: [
          { title: 'Run this in a terminal', body: '`claude mcp add --transport http kauzl https://kauzl.com/mcp -s user`' },
          { title: 'Sign in', body: 'Type `/mcp` in Claude Code, pick kauzl, and press Allow in the page that opens.' },
        ],
      },
      {
        title: 'ChatGPT', sub: 'On the web. Which plans can add one is up to OpenAI.',
        steps: [
          { title: 'Create an MCP app', body: 'In ChatGPT, open Plugins, press Add, then Create MCP App.', href: 'https://chatgpt.com/plugins', cta: 'ChatGPT’s plugins' },
          { title: 'Paste Kauzl’s address', body: '`https://kauzl.com/mcp`, with OAuth as the way to sign in.' },
          { title: 'Sign in', body: 'Press Allow on Kauzl’s page.' },
        ],
      },
      {
        title: 'Anything else, with an access token', sub: 'For an assistant that can’t sign in, like Cursor.',
        steps: [
          { title: 'Create an access token in Kauzl', body: 'Account → Claude & agents. Make one per computer, so you can cancel one without the others.' },
          { title: 'Paste it in the assistant', body: 'As the header `Authorization: Bearer <your token>`, with the address `https://kauzl.com/mcp`.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Your products, their numbers, your posts and notes. Never your keys.' },
      { title: 'It can change', text: 'Posts in your feed that it wrote, and a site’s goals file in Kauzl. It can’t touch your accounts elsewhere.' },
      { title: 'To stop it', text: 'Press Disconnect next to it in Account → Claude & agents. It stops at once.' },
    ],
    fixes: [
      { title: 'It asks me to sign in again', text: 'That happens after 60 days without using it, or when you disconnected it.' },
      { title: 'It says my account can only look', text: 'Someone shared a site with you, and you have no Kauzl account of your own yet. Ask for early access.' },
    ],
  },
  {
    key: 'mentions', slug: 'reddit-and-product-hunt', group: 'Everything else', brand: 'reddit', title: 'Reddit and Product Hunt',
    intro: 'Posts that mention your sites, repos and extensions. Hacker News works without a key.',
    gets: [
      'Posts and comments that name you, in your feed',
      'Votes and comments on the Product Hunt launches you name',
      'Hacker News from the start, with nothing to set up',
    ],
    sample: { title: 'Someone mentioned you on Reddit', text: '“I moved to this last month and it’s been great.” 23 points, 8 comments.' },
    ways: [
      {
        title: 'Reddit', sub: 'Reddit may ask you to register for its API first.',
        steps: [
          { title: 'Create an app', body: 'Choose “script”, and use `http://localhost` as the redirect address.', href: 'https://www.reddit.com/prefs/apps', cta: 'Reddit apps' },
          { title: 'Paste its client ID and secret in Kauzl', body: 'Kauzl looks for mentions right away.' },
        ],
      },
      {
        title: 'Product Hunt', sub: 'About two minutes.',
        steps: [
          { title: 'Create an app', body: 'Copy its developer token and paste it in Kauzl.', href: 'https://www.producthunt.com/v2/oauth/applications', cta: 'Product Hunt apps' },
          { title: 'List your launches', body: 'Product Hunt has no search, so Kauzl watches the launches you name.' },
        ],
      },
    ],
    sees: [
      { title: 'It can read', text: 'Public posts and comments. It never posts, votes or replies.' },
      stop('Reddit or Product Hunt', 'the app'),
    ],
    fixes: [
      { title: 'It finds things that aren’t about me', text: 'Your name is also an everyday word. Add a longer one, like your name and what it does.' },
    ],
  },
  {
    key: 'pagespeed', slug: 'page-speed', group: 'Everything else', brand: 'pagespeed', title: 'Page speed',
    intro: 'How fast your pages load, and how that changes.',
    gets: [
      'A speed test of your pages each day',
      'How fast they were for real people in Chrome, when Google has enough visits to say',
      'Whether your site is up, checked every 5 minutes',
    ],
    sample: { title: 'Your home page got faster', text: 'It now shows in 1.8 seconds on a phone. Last week it took 2.9.' },
    ways: [
      {
        title: 'Through your Google connection', sub: 'Most people need nothing else.',
        steps: [
          { title: 'Connect Google first', body: 'Page speed runs on your Google sign-in.' },
        ],
      },
      {
        title: 'With its own key', sub: 'Gives you Chrome’s history every week, not every month.',
        steps: [
          { title: 'Create an API key', body: 'In Google Cloud, for the PageSpeed Insights and Chrome UX Report APIs.', href: 'https://console.cloud.google.com/apis/credentials', cta: 'Google API keys' },
          { title: 'Paste it in Kauzl', body: 'Press Save key. Kauzl checks that it works.' },
        ],
      },
    ],
    sees: [
      { title: 'What’s sent to Google', text: 'The addresses of your public pages, so it can test them.' },
    ],
  },
];

const ALIAS = { 'cloudflare-analytics': 'cloudflare' };
export const docOf = (key) => DOCS.find((d) => d.key === (ALIAS[key] || key)) || null;
export const docUrl = (doc) => `https://kauzl.com/docs/${doc.slug}`;

// The ways to connect that work on this Kauzl. `can` is /api/connect; without it, all of them.
export const waysOf = (doc, can) => (doc.ways || []).filter((w) => !w.signIn || !can || can[w.signIn]);

// `like this` → pieces, so each side can draw the code its own way.
export const pieces = (text) => String(text).split('`').map((t, i) => ({ code: i % 2 === 1, text: t })).filter((p) => p.text);

// The example post's line, as points in a w × h box.
export function samplePoints(line, w, h, pad = 3) {
  const hi = Math.max(...line), lo = Math.min(...line), span = hi - lo || 1;
  return line.map((v, i) => [pad + (i * (w - pad * 2)) / (line.length - 1), pad + (1 - (v - lo) / span) * (h - pad * 2)]);
}
