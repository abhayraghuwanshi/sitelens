// Targets: "app store connect google analytics github dashboard", "see app
// downloads and website traffic together", "did my website bring app downloads".
// For someone with an app, its website and maybe a repo. Re-check Apple's
// campaign links and each source's delay before editing.
export default {
  order: 2.8,
  kicker: 'Several products',
  short: 'App Store, Analytics and GitHub together',
  title: 'App Store, Analytics and GitHub in One Place | Kauzl',
  h1: 'Put App Store, Google Analytics and GitHub in one place',
  description: 'See app downloads, website visits and GitHub releases on the same days. What each number means, how late each one is, and how to line them up.',
  blurb: 'Downloads, visits and releases on the same days, and how to read them.',
  lead: 'Your site’s visits are in Google Analytics, your downloads in App Store Connect, and your releases on GitHub. Put on the same days, they answer one question none of them can alone: what did that release, or that post, actually do?',
  published: '2026-12-31',
  tools: ['did-it-work', 'utm-builder'],
  inShort: [
    '<strong>Line them up by day</strong>, not by total. The three count different things, so they never add up.',
    '<strong>Wait three days</strong> before judging one. App Store numbers come a day late, and Search Console two or three.',
    '<strong>UTM tags stop at the App Store.</strong> Use Apple’s campaign links to see which page or post brought a download.',
    '<strong>Three ways to do it:</strong> a spreadsheet, your own small script, or a tool that reads all three, like Kauzl (ours).',
  ],
  body: `
<h2>What each one really counts</h2>
<table>
<thead><tr><th></th><th>What it counts</th><th>How late</th><th>What to watch for</th></tr></thead>
<tbody>
<tr><td>Google Analytics</td><td>Visits to your site</td><td>Up to a day or two</td><td>People who refuse cookies or block it are missing</td></tr>
<tr><td>Search Console</td><td>Clicks from Google</td><td>Two to three days</td><td>Clicks and visits never match exactly</td></tr>
<tr><td>App Store sales reports</td><td>Downloads and sales</td><td>The next day</td><td>TestFlight installs aren’t in them</td></tr>
<tr><td>GitHub</td><td>Releases, stars, repo views, file downloads</td><td>Within hours</td><td>Repo views disappear after 14 days</td></tr>
</tbody>
</table>
<p>Two of these catch people out. GitHub keeps repo views and clones for only 14 days, so <strong>save them now</strong> if you’ll want them later. And each service has its own idea of when a day starts, so a late-night launch can land on two different dates.</p>

<h2>Way 1: a spreadsheet, once a week</h2>
<p>Make one row per day and five columns: visits, search clicks, downloads, stars, and <strong>what you did</strong>. Fill the last one by hand: “v1.4”, “posted on Reddit”, “new screenshots”. That column is the one that makes the others useful.</p>
<p><strong>Good:</strong> free, and ready in twenty minutes. <strong>Not so good:</strong> you’ll stop doing it by the third week.</p>

<h2>Way 2: your own script</h2>
<p>All of them have an API: the Google Analytics Data API, the Search Console API, the App Store Connect API and GitHub’s. Run a script once a day, save one row for each product, day and number, and draw it however you like.</p>
<p>Two rules save trouble. Leave a day <strong>blank until its source reports</strong>, because a zero looks like a crash. And fetch the last few days again each time, since recent numbers change.</p>

<h2>Way 3: a tool that reads all three</h2>
<p><strong>Kauzl</strong> (ours) connects to Google Analytics, Search Console, App Store Connect and GitHub, and puts what happened in one feed: “31 people downloaded your app, usually about 12”, next to the release that came out that morning. Days a source hasn’t reported stay blank.</p>
<p>It doesn’t read Google Play or Stripe. If you need those, see <a href="/guides/dashboard-for-multiple-products/">the other dashboards for several products</a>, or <a href="/guides/multiple-apps-app-store-connect/">tools made for app stores</a>.</p>

<h2>Find out which page brought the downloads</h2>
<p>A UTM tag tells Google Analytics where a visitor to your <em>site</em> came from. When they tap through to the App Store, that trail ends. To join the two halves:</p>
<ol>
<li><strong>Tag links to your site</strong> with UTM tags. The free <a href="/tools/utm-builder/">UTM builder</a> does it.</li>
<li><strong>Count the App Store button</strong> on your site as a click event in Google Analytics.</li>
<li><strong>Use an <a href="https://developer.apple.com/help/app-store-connect-analytics/acquisition/campaign-links/">Apple campaign link</a></strong> on that button. You make one under Acquisition in the app’s Analytics. Apple shows it after a day, once it has brought at least five first-time downloads.</li>
</ol>
<p>Now a post has three numbers: visits it sent, taps on the button, and downloads.</p>

<h2>Read them together, once a week</h2>
<ul>
<li><strong>Visits up, downloads flat.</strong> The site gets attention but doesn’t sell the app. Look at the page people land on.</li>
<li><strong>Downloads up, visits flat.</strong> People found you inside the App Store: search, a feature or a chart.</li>
<li><strong>Stars up, nothing else.</strong> Developers noticed your repo. That’s nice, and it’s a different crowd from your users.</li>
<li><strong>Everything up on one day.</strong> Check the “what you did” column before you celebrate, then see if it’s still up a week later. The <a href="/tools/did-it-work/">Did it work? checker</a> compares it with a usual week.</li>
</ul>
`,
  faq: [
    ['Can Google Analytics show App Store downloads?', 'Google Analytics can count taps on your App Store button, but not the downloads that follow. Those are in App Store Connect. An app with Firebase can report first opens, which is a different number.'],
    ['Do UTM tags work for App Store links?', 'UTM tags aren’t carried through the App Store. Apple has its own campaign links, made in App Store Connect, which show the downloads that came from each link.'],
    ['How long does GitHub keep repo traffic?', 'GitHub keeps views and clones for the last 14 days. To see further back, save them regularly with GitHub’s API or a tool that does it for you.'],
    ['Why don’t clicks, visits and downloads match?', 'Each one counts a different moment. A person can click in Google, block analytics on your site, and download the app a day later. Compare how each moves from its usual level, not the totals.'],
  ],
};
