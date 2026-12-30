// Targets: "how to see stats of multiple apps in one place", "app store connect
// all apps downloads", "app store connect multiple apps dashboard". For people
// with two or more App Store apps. Apple reshaped App Store Connect's analytics
// in March 2026: re-check Apple's help and each tool's own page before editing.
export default {
  order: 2.6,
  kicker: 'Compare',
  short: 'All your App Store apps in one place',
  title: 'See All Your App Store Apps in One Place | Kauzl',
  h1: 'How to see all your App Store apps in one place',
  description: 'Downloads, sales and ratings for every app you ship, without opening them one by one. What Apple gives you, free open-source dashboards, and hosted tools.',
  blurb: 'Downloads, sales and ratings for every app, without opening them one by one.',
  lead: 'App Store Connect’s analytics open one app at a time, which gets slow once you have three or four. Here are the ways to see them together. We make Kauzl, one of the tools below, and we say where the others are better.',
  published: '2026-12-31',
  tools: ['did-it-work', 'utm-builder'],
  inShort: [
    '<strong>Check Apple first.</strong> Its help describes a <em>Trends</em> page with your top apps together. Some developers say it left their account in 2026, so look at yours.',
    '<strong>Happy to run a server?</strong> AppHQ, Upsideboard and AppRankly are open source and put App Store and Google Play apps side by side.',
    '<strong>Want store numbers in depth?</strong> Appfigures is hosted and also tracks rankings, reviews and keywords.',
    '<strong>Have websites and repos too?</strong> Kauzl puts App Store downloads in one feed with your visits, GitHub and deploys. It doesn’t read Google Play.',
  ],
  body: `
<h2>What App Store Connect shows by itself</h2>
<p>Apple has two places for numbers, and they answer different questions:</p>
<ul>
<li><strong>Analytics</strong> belongs to one app: page views, downloads, sessions, retention and, since March 2026, many more. To compare three apps you open three pages.</li>
<li><strong>Trends</strong> covers downloads and sales across apps. <a href="https://developer.apple.com/help/app-store-connect/view-sales-and-trends/view-units-proceeds-sales-and-pre-orders/">Apple’s help</a> says it opens on your top apps and in-app purchases, with units, proceeds and saved views.</li>
</ul>
<p>As of December 2026 Apple’s help still describes Trends, while <a href="https://asomaniac.com/blog/appstore-app-analytics">some developers report</a> that it went away with the March update. If you see it in the menu, it’s free and may be all you need: pick a date range, choose <em>Units</em>, and save the view.</p>

<h2>Free, if you’ll run a server</h2>
<p>All of these read your numbers with an App Store Connect API key that you create, and keep them on your own machine. The first three are open source.</p>
<ul>
<li><strong><a href="https://github.com/notJust-dev/AppHQ">AppHQ</a></strong> shows each app from social post to download to revenue. It reads App Store Connect, Google Play, RevenueCat and several social networks, and collects reviews from both stores in one inbox.</li>
<li><strong><a href="https://github.com/Kimeur/upsideboard">Upsideboard</a></strong> puts every app on one board and ranks the weak step in each one’s funnel. It’s in early access.</li>
<li><strong><a href="https://github.com/zmsp/AppRankly">AppRankly</a></strong> covers both stores, with retention and keyword research.</li>
<li><strong><a href="https://github.com/igorkulman/app-store-connect-dashboard">App Store Connect Dashboard</a></strong> is the smallest: daily downloads, revenue, ratings and reviews for your App Store apps. It needs only Node. Its code is public but has no licence, so ask before you build on it.</li>
</ul>

<h2>Hosted, if you’d rather not</h2>
<p><strong><a href="https://appfigures.com/pricing">Appfigures</a></strong> brings downloads, revenue, subscriptions, ratings and reviews together for all your apps. It has a free starter plan, and paid ones for keywords and rankings. If the stores are your whole business, start here.</p>
<p><strong>Kauzl</strong> (ours) is for people whose apps are only part of what they make. It reads daily App Store downloads, countries and sales, then shows the days that stood out in one feed with your website visits, GitHub releases and deploys. Ratings and versions need no key, only the app’s App Store link.</p>

<h2>Side by side</h2>
<table>
<thead><tr><th></th><th>App Store</th><th>Google Play</th><th>Reviews</th><th>Websites and GitHub</th><th>You run it</th></tr></thead>
<tbody>
<tr><td>AppHQ</td><td>Yes</td><td>Yes</td><td>Yes, with replies</td><td>Search Console only</td><td>Yes</td></tr>
<tr><td>Upsideboard</td><td>Yes</td><td>Yes</td><td>Not listed</td><td>No</td><td>Yes, or join its waitlist</td></tr>
<tr><td>AppRankly</td><td>Yes</td><td>Yes</td><td>Not listed</td><td>No</td><td>Yes</td></tr>
<tr><td>App Store Connect Dashboard</td><td>Yes</td><td>No</td><td>Yes</td><td>No</td><td>Yes</td></tr>
<tr><td>Appfigures</td><td>Yes</td><td>Yes</td><td>Yes</td><td>No</td><td>No</td></tr>
<tr><td>Kauzl</td><td>Yes</td><td>No</td><td>Ratings only</td><td>Yes</td><td>No</td></tr>
</tbody>
</table>
<p>Taken from each project’s own page in December 2026. “Not listed” means we didn’t find it there.</p>

<h2>The key almost every tool asks for</h2>
<p>You can make one in about five minutes. Only the Account Holder or an Admin can:</p>
<ol>
<li>In App Store Connect, open <strong>Users and Access → Integrations → Team Keys</strong>.</li>
<li>Create a key with the <strong>Sales and Reports</strong> role. It can read sales, and can’t change your apps. Tools that show written reviews ask for a wider role.</li>
<li>Download the <strong>.p8 file</strong>. Apple lets you do that once.</li>
<li>Copy the <strong>Issuer ID</strong> from the same page, and your <strong>vendor number</strong> from Payments and Financial Reports.</li>
</ol>
<p>Make a separate key for each tool, so you can cancel one without breaking the rest. <a href="https://kauzl.com/docs/app-store-connect">Our App Store Connect guide</a> has the links.</p>

<h2>Three things that make apps look different when they aren’t</h2>
<ul>
<li><strong>Yesterday isn’t zero.</strong> Apple publishes each day’s sales report the day after. A good tool leaves that day blank.</li>
<li><strong>Units and Total Downloads differ.</strong> Units leave out redownloads and updates unless you add them. Total Downloads in Analytics counts redownloads. Compare the same one across apps.</li>
<li><strong>Small apps have gaps.</strong> Apple hides some analytics until enough people are in them, so a missing number can mean “too few”, not “none”.</li>
</ul>
`,
  faq: [
    ['Can App Store Connect show all my apps together?', 'Apple’s help describes a Trends page with units and sales across your top apps. Analytics is separate and opens one app at a time. Some developers say Trends left their account in 2026, so check your own menu.'],
    ['Is there a free dashboard for several iOS apps?', 'AppHQ, Upsideboard and AppRankly are open source and free to run yourself. Appfigures has a free starter plan if you’d rather not run a server.'],
    ['Is it safe to give a tool my App Store Connect key?', 'A team key with the Sales and Reports role can read sales reports and can’t change your apps, builds or prices. Use a separate key for each tool, and revoke it in App Store Connect when you stop.'],
    ['Why don’t my TestFlight installs show up?', 'Apple’s sales reports cover the App Store only, so TestFlight installs are left out. Numbers start once the app is on the App Store.'],
  ],
};
