import { BrandIcon } from '../components/BrandIcon.jsx';
import { Icon } from '../components/icons.jsx';
import { Steps } from '../pages/settings/ConnectionKit.jsx';

// Kauzl's docs, written once. They're read on the Docs page (#/docs), in the side panel
// (?panel=doc:<key>), and beside a connection while you set it up. A connection's doc has
// the same key as its settings panel (Settings.jsx → PANELS).
//   steps  what to do, in order      code   commands to copy, under the steps
//   notes  { title, text } facts     more   a longer read elsewhere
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

export const DOC_GROUPS = ['Start here', 'Your numbers', 'What you ship', 'Search and AI', 'Everything else'];

export const DOCS = [
  {
    key: 'how', group: 'Start here', icon: 'sparkles', title: 'How Kauzl works',
    intro: 'Kauzl puts your traffic on a calendar, next to what you shipped, so you can see what caused what.',
    steps: [
      { title: 'It reads your numbers', body: 'Visits come from Google Analytics or another analytics tool, and search clicks from Google and Bing.' },
      { title: 'It adds what you did', body: 'Deploys, releases, posts and your own notes land on the day they happened.' },
      { title: 'It compares each day with a usual one', body: 'A usual Tuesday is worked out from your recent Tuesdays, so a quiet Sunday isn’t called a drop.' },
      { title: 'You open a day to see why', body: 'What happened, where people came from, where they landed and which goals they reached.' },
    ],
    notes: [
      { title: 'Why is a number missing today?', text: 'Google Search reports 2–3 days late. Goals and journeys come from the BigQuery export, usually a day late.' },
      { title: 'Do I need everything connected?', text: 'No. Google Analytics alone is enough to start. Each connection adds one more thing to the same calendar.' },
    ],
  },
  {
    key: 'timeline', group: 'Start here', icon: 'calendar', title: 'Reading Trends',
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
    key: 'inbox', group: 'Start here', icon: 'bell', title: 'How notifications work',
    intro: 'What moved, broke or was mentioned, from every site, in one list.',
    notes: [
      { title: 'What you’re told about', text: 'Something moved more than usual, is nearly full, broke or was mentioned. Choose what to watch in its settings.' },
      { title: 'Ask about one', text: 'Open one to see what Kauzl saw, then ask about it there.' },
    ],
    go: { href: '#/inbox', label: 'Open notifications' },
  },
  {
    key: 'safety', group: 'Start here', icon: 'lock', title: 'How your data is kept safe',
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
    key: 'google', group: 'Your numbers', brand: 'google', title: 'Google Analytics, Search and BigQuery',
    intro: 'One key file lets Kauzl read all three. You create it, and choose what it can see.',
    steps: [
      { title: 'Create a service account', body: 'In Google Cloud: IAM & Admin → Service Accounts → Create. It’s a robot user with its own email address.', href: 'https://console.cloud.google.com/iam-admin/serviceaccounts', cta: 'Google Cloud' },
      { title: 'Turn on two APIs', body: 'In the same project, enable the Google Analytics Admin API and the Google Analytics Data API.', href: 'https://console.cloud.google.com/apis/library', cta: 'API library' },
      { title: 'Download its key', body: 'Open the service account → Keys → Add key → Create new key → JSON.' },
      { title: 'Let it see Analytics', body: 'In GA4: Admin → Property access management. Add the robot’s email as a Viewer.', href: 'https://analytics.google.com/analytics/web/', cta: 'Google Analytics' },
      { title: 'Let it see Search Console', body: 'Settings → Users and permissions. Add the same email as Restricted.', href: 'https://search.google.com/search-console', cta: 'Search Console' },
      { title: 'Give Kauzl the file', body: 'On Kauzl’s Google page, choose the file and press “Use this key”. Then pick the property in your site’s settings.' },
    ],
    code: { title: 'Prefer a terminal?', text: 'This does the first three steps. Put your own project ID in, and run it in Google Cloud Shell or where you’ve signed in with gcloud.', value: GOOGLE_COMMANDS },
    notes: [
      { title: 'For goals and journeys', text: 'Link GA4 to BigQuery (Admin → Product links → BigQuery links, Daily). Then give the robot BigQuery Data Viewer on the export dataset and BigQuery Job User on the project.' },
      { title: 'Google won’t let me create a key', text: 'Some organisations block it. Ask your Google Cloud admin, or use a project outside the organisation.' },
      { title: 'Keep the file private', text: 'Anyone with it can read what the robot can. Don’t put it in your code.' },
    ],
    more: { href: 'https://kauzl.com/guides/ga4-bigquery-export/', label: 'GA4 to BigQuery, step by step' },
  },
  {
    key: 'plausible', group: 'Your numbers', brand: 'plausible', title: 'Plausible',
    intro: 'Visitors, page views and goals from Plausible. The quickest way is Connect Plausible, on any plan; with your own Plausible server, use a key.',
    steps: [
      { title: 'Create a Stats API key', body: 'Settings → API keys → New API key, and choose Stats API. Some plans don’t have it; signing in works without.', href: 'https://plausible.io/settings/api-keys', cta: 'Plausible API keys' },
      { title: 'Paste it in Kauzl', body: 'Kauzl matches Plausible’s sites to yours by domain.' },
    ],
    notes: [{ title: 'Self-hosted Plausible', text: 'Make the key on your own server and give Kauzl its address as well.' }],
  },
  {
    key: 'posthog', group: 'Your numbers', brand: 'posthog', title: 'PostHog',
    intro: 'Visitors, sessions, top pages and conversions from PostHog. The quickest way is Connect PostHog; with your own PostHog server, use a key.',
    steps: [
      { title: 'Create a personal API key', body: 'Settings → Personal API keys → Create personal API key.', href: 'https://us.posthog.com/settings/user-api-keys', cta: 'PostHog API keys' },
      { title: 'Find your project ID', body: 'Settings → Project → Project ID.' },
      { title: 'Paste both in Kauzl', body: 'Pick US or EU cloud, or enter your own PostHog address.' },
    ],
  },
  {
    key: 'cloudflare', group: 'Your numbers', brand: 'cloudflare', title: 'Cloudflare Web Analytics',
    intro: 'Visits, pages, countries and where people came from, for sites with Cloudflare’s Web Analytics on. Used for a site that has no Google Analytics.',
    steps: [
      { title: 'Use Connect Cloudflare if you see it', body: 'Cloudflare asks to let Kauzl read your analytics and your list of sites. Allow it and you’re done. If the button isn’t there, or Cloudflare turns you away, make a token.' },
      { title: 'Create an API token', body: 'My Profile → API Tokens → Create Token → Custom token. Give it two permissions: Account → Account Analytics → Read, and Account → Account Settings → Read, which is how Kauzl finds your sites.', href: 'https://dash.cloudflare.com/profile/api-tokens', cta: 'Cloudflare tokens' },
      { title: 'Paste it in Kauzl', body: 'Give it on Kauzl’s Cloudflare page and press Save.' },
    ],
    notes: [
      { title: 'Which site is which', text: 'Kauzl matches the sites in your Cloudflare account to yours by domain. You can pick another by hand.' },
      { title: 'What Cloudflare counts', text: 'Visits, not people. Its numbers are estimates, so small ones come in tens, and it keeps about six months of them.' },
    ],
  },
  {
    key: 'metrics', group: 'Your numbers', icon: 'database', title: 'Your own database',
    intro: 'See how full each database is, get warned before it runs out, and put any number you store on the calendar.',
    steps: [
      { title: 'Supabase: sign in', body: 'Press Connect Supabase, choose an organization and pick a project. There’s nothing to copy, so skip the next step.' },
      { title: 'Any other: make a read-only user', body: 'Kauzl only needs to read, and a separate user can be cancelled later. Then copy the connection details. Where to find them is listed below.' },
      { title: 'Add it in Kauzl', body: 'Tick the sites that use it. Each one gets a Databases page. To chart a number, write a query that gives one per day.' },
    ],
    notes: [
      { title: 'Supabase', text: 'Press Connect Supabase, choose an organization, then pick a project. There’s nothing to copy, and Kauzl can only read. Or use a connection string: Project → Connect → Session pooler → URI, with your database password in it. With a connection string, an access token is optional: it adds data sent out, requests, invoices, and whether the project is paused.' },
      { title: 'Upstash', text: 'Your database → REST API: the URL and the read-only token. An account key is optional: it adds commands used this month and your plan’s limits. Upstash doesn’t offer one for accounts made through Vercel or Fly.io.' },
      { title: 'Neon', text: 'Project dashboard → Connect → connection string.' },
      { title: 'PlanetScale', text: 'Database → Connect → General → the mysql:// address.' },
      { title: 'Turso', text: <>Run <code>turso db show &lt;db&gt; --url</code> for the address and <code>turso db tokens create &lt;db&gt; --read-only</code> for the token.</> },
      { title: 'Cloudflare D1', text: 'An API token with Account → D1 → Read, plus your account ID and database ID.' },
      { title: 'Railway, Render, RDS or your own server', text: 'The postgresql:// or mysql:// address from its dashboard.' },
      { title: 'When does it warn me?', text: 'At 80% of a limit, again when the limit is reached, and when a database is paused or stops answering. You can change this in the alert settings.' },
    ],
  },
  {
    key: 'github', group: 'What you ship', brand: 'github', title: 'GitHub',
    intro: 'Releases on the calendar, plus repo traffic and stars.',
    steps: [
      { title: 'Use Connect GitHub if you see it', body: 'GitHub asks which repos Kauzl may see, and you’re done. Otherwise, make a token.' },
      { title: 'Create a fine-grained token', body: 'Pick your repos. Under permissions, set Administration, Metadata, Issues and Pull requests to read. Repo traffic needs the first one.', href: 'https://github.com/settings/personal-access-tokens/new', cta: 'New GitHub token' },
      { title: 'Paste it in Kauzl', body: 'Kauzl updates every hour.' },
    ],
    notes: [{ title: 'Does Kauzl change my code?', text: 'Only by opening a pull request when you ask for one from the article editor. You decide whether to merge it.' }],
  },
  {
    key: 'vercel', group: 'What you ship', brand: 'vercel', title: 'Vercel',
    intro: 'Every production deploy. With an access token, visits and what each project was charged too.',
    steps: [
      { title: 'Use Connect Vercel if you see it', body: 'Pick the account or team that owns your projects. They’re listed right after, with a button to add each one. It shows deploys.' },
      { title: 'Or create an access token', body: 'It shows visits and charges too. Set its scope to the team that owns your projects.', href: 'https://vercel.com/account/settings/tokens', cta: 'Vercel tokens' },
      { title: 'Paste it in Kauzl', body: 'Add the team ID too if your projects aren’t in your default team.' },
    ],
  },
  {
    key: 'netlify', group: 'What you ship', brand: 'netlify', title: 'Netlify',
    intro: 'Production deploys, including the ones that failed.',
    steps: [
      { title: 'Use Connect Netlify if you see it', body: 'Netlify asks to let Kauzl in. Allow it and you’re done. Otherwise, make a token.' },
      { title: 'Create a personal access token', body: 'User settings → Applications → Personal access tokens → New access token.', href: 'https://app.netlify.com/user/applications#personal-access-tokens', cta: 'Netlify tokens' },
      { title: 'Paste it in Kauzl', body: 'Kauzl matches each Netlify site to yours by domain.' },
    ],
    notes: [
      { title: 'What can Kauzl do there?', text: 'It only reads your sites and deploys. Netlify doesn’t list a read-only choice, so a sign-in or a token may allow more, but Kauzl never uses that. You can take it away in Netlify whenever you like.' },
    ],
  },
  {
    key: 'fly', group: 'What you ship', brand: 'fly', title: 'Fly.io',
    intro: 'Releases, requests, memory, disk and an estimated cost for each app.',
    steps: [
      { title: 'Create a read-only token', body: <>In a terminal, run <code>fly tokens create readonly personal</code>. Use your organisation’s name in place of “personal” if you have one.</>, href: 'https://fly.io/dashboard/personal/tokens', cta: 'Fly tokens' },
      { title: 'Paste it in Kauzl', body: 'Kauzl lists your apps and matches them to your sites by domain.' },
    ],
  },
  {
    key: 'firebase', group: 'What you ship', brand: 'firebase', title: 'Firebase App Hosting',
    intro: 'Deploys, errors and AI crawler visits from your server’s own log.',
    steps: [
      { title: 'Connect Google first', body: 'Firebase uses the same Google connection.' },
      { title: 'Allow reading logs', body: 'With a key file, give the robot’s email the Logs Viewer role in your Firebase project. With Google sign-in, allow Cloud logs.' },
      { title: 'Press “Find my backends”', body: 'Kauzl looks for the backend that serves your site and links it.' },
    ],
    notes: [{ title: 'What about visitors’ IP addresses?', text: 'They’re scrambled with a code that changes daily, and never stored.' }],
  },
  {
    key: 'appstore', group: 'What you ship', brand: 'appstore', title: 'App Store Connect',
    intro: 'Your iPhone or Mac app’s daily downloads, countries and sales.',
    steps: [
      { title: 'Create a team key', body: 'In App Store Connect: Users and Access → Integrations → Team Keys. Give it the Sales and Reports role and download the .p8 file.', href: 'https://appstoreconnect.apple.com/access/integrations/api', cta: 'App Store Connect' },
      { title: 'Add it in Kauzl', body: 'Choose the file, then paste the issuer ID and your vendor number. The vendor number is in Payments and Financial Reports, at the top left.' },
      { title: 'Pick your apps', body: 'Kauzl lists the apps in your account. Press Add on the ones you want to follow.' },
    ],
    notes: [
      { title: 'Why is yesterday empty?', text: 'Apple publishes each day’s report the day after. Until then Kauzl leaves the day blank, not zero.' },
      { title: 'Can I use it with TestFlight?', text: 'Apple’s sales reports leave out TestFlight installs, so numbers start when the app is on the App Store.' },
    ],
  },
  {
    key: 'bing', group: 'Search and AI', brand: 'bing', title: 'Bing Webmaster Tools',
    intro: 'Bing clicks and searches. Bing also feeds DuckDuckGo, Copilot and ChatGPT search.',
    steps: [
      { title: 'Add your sites to Bing', body: '“Import from Google Search Console” adds them all in one click.', href: 'https://www.bing.com/webmasters', cta: 'Bing Webmaster Tools' },
      { title: 'Use Connect Bing if you see it', body: 'Otherwise, in Bing: Settings (the gear) → API access → API key → Generate.' },
      { title: 'Paste the key in Kauzl', body: 'Kauzl matches Bing’s sites to yours by domain.' },
    ],
    more: { href: 'https://kauzl.com/guides/bing-webmaster-tools/', label: 'Setting up Bing Webmaster Tools' },
  },
  {
    key: 'anthropic', group: 'Search and AI', brand: 'claude', title: 'Claude, for AI answer checks',
    intro: 'Asks Claude the questions your customers ask, and shows whether it mentions you.',
    steps: [
      { title: 'Create an API key', body: 'In the Claude Console, under API keys.', href: 'https://console.anthropic.com/settings/keys', cta: 'Claude Console' },
      { title: 'Paste it in Kauzl', body: 'Kauzl checks that it works.' },
      { title: 'Add your questions', body: 'In your site’s AI answers view. Then press Run.' },
    ],
    notes: [{ title: 'What does it cost?', text: 'Anthropic bills your own account for each check.' }],
  },
  {
    key: 'openrouter', group: 'Search and AI', brand: 'openrouter', title: 'ChatGPT, Gemini, Perplexity and Grok',
    intro: 'One OpenRouter account asks the same questions in all four.',
    steps: [
      { title: 'Press Connect OpenRouter', body: 'Sign in there and press Authorize. You can set a spending limit for Kauzl on the same page.' },
      { title: 'Add a few dollars of credit', body: 'You pay per question.', href: 'https://openrouter.ai/credits', cta: 'Credits' },
    ],
    notes: [{ title: 'Would you rather paste a key?', text: 'Create one at openrouter.ai/keys and paste it on the same page in Kauzl.' }],
  },
  {
    key: 'mcp', group: 'Search and AI', brand: 'claude', title: 'Ask Claude about your sites',
    intro: 'Connect Claude Code, Claude Desktop or another assistant to your Kauzl data.',
    steps: [
      { title: 'Create an access token in Kauzl', body: 'Account → Claude & agents. Make one per computer, so you can cancel one without the others.' },
      { title: 'Run the command it gives you', body: 'In a terminal for Claude Code, or in Claude Desktop’s config file.' },
      { title: 'Ask a question', body: 'Try “Why did traffic drop last Tuesday?”' },
    ],
    notes: [{ title: 'What can it change?', text: 'It can add notes, and update a site’s goals file in Kauzl. It can’t touch your accounts elsewhere.' }],
  },
  {
    key: 'mentions', group: 'Everything else', brand: 'reddit', title: 'Reddit and Product Hunt',
    intro: 'Posts that mention your sites. Hacker News works without a key.',
    steps: [
      { title: 'Reddit: create an app', body: <>Choose “script”, and use <code>http://localhost</code> as the redirect address. Reddit may ask you to register first.</>, href: 'https://www.reddit.com/prefs/apps', cta: 'Reddit apps' },
      { title: 'Paste its client ID and secret in Kauzl' },
      { title: 'Product Hunt: create an app', body: 'Copy its developer token and paste it in Kauzl.', href: 'https://www.producthunt.com/v2/oauth/applications', cta: 'Product Hunt apps' },
      { title: 'List your launches', body: 'Product Hunt has no search, so Kauzl watches the launches you name.' },
    ],
  },
  {
    key: 'pagespeed', group: 'Everything else', brand: 'pagespeed', title: 'Page speed',
    intro: 'How fast your pages load, and how that changes.',
    steps: [
      { title: 'Connect Google first', body: 'Page speed runs on your Google sign-in, so most people need no key.' },
      { title: 'Only if you want a separate key', body: 'Create an API key in Google Cloud and paste it in Kauzl.', href: 'https://console.cloud.google.com/apis/credentials', cta: 'Google API keys' },
    ],
  },
];

export const docOf = (key) => DOCS.find((d) => d.key === (key === 'cloudflare-analytics' ? 'cloudflare' : key)) || null;

export const DocMark = ({ doc }) => (doc.brand ? <BrandIcon name={doc.brand} /> : <span class="doc-mark"><Icon name={doc.icon} size={15} /></span>);

// One doc, without its title: whatever holds it (page, side panel, connection) shows that.
export function DocBody({ doc }) {
  return (
    <div class="doc">
      <p class="doc-intro">{doc.intro}</p>
      {doc.steps && <Steps items={doc.steps} />}
      {doc.code && (
        <details class="doc-code">
          <summary>{doc.code.title}</summary>
          <p>{doc.code.text}</p>
          <div class="snippet"><pre><code>{doc.code.value}</code></pre></div>
        </details>
      )}
      {doc.notes && <dl class="doc-notes">{doc.notes.map((n) => <div key={n.title}><dt>{n.title}</dt><dd>{n.text}</dd></div>)}</dl>}
      {doc.go && <a class="btn doc-more" href={doc.go.href}>{doc.go.label}</a>}
      {doc.more && <a class="doc-more" href={doc.more.href} target="_blank" rel="noreferrer">{doc.more.label} ↗</a>}
    </div>
  );
}
