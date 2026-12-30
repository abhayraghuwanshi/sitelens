// Targets: "one dashboard for multiple side projects", "track all my side
// projects", "indie hacker dashboard", "analytics for multiple websites in one
// place". For makers with several small products. Re-check each tool's own page
// before editing; no prices here, they change.
export default {
  order: 2.7,
  kicker: 'Compare',
  short: 'One dashboard for several products',
  title: 'One Dashboard for All Your Side Projects | Kauzl',
  h1: 'One dashboard for all your side projects: what works',
  description: 'Several small products, and a tab for each number. Four ways to see them together, from a free report to ready-made tools, and which one fits you.',
  blurb: 'Several products, a tab for each number. Four ways to see them together.',
  lead: 'A website, an app, an extension, a repo: each has its own place to check. This is how to bring them together without spending a weekend on it. We make Kauzl, one of the options, so read that part with this in mind.',
  published: '2026-12-31',
  tools: ['did-it-work', 'utm-builder'],
  inShort: [
    '<strong>Only websites?</strong> A tracker that shows several sites, like Plausible or Umami, is enough.',
    '<strong>Mostly paid subscriptions?</strong> Shorttags puts Stripe, sign-ups and traffic for each project on one page.',
    '<strong>Mostly mobile apps?</strong> AppHQ or Appfigures. Both read the App Store and Google Play.',
    '<strong>A mix of sites, apps, extensions and repos?</strong> Kauzl puts their news in one feed. It has no Stripe connection yet.',
  ],
  body: `
<h2>First, decide what you’d look at</h2>
<p>Most all-in-one dashboards are abandoned because they show everything. For a small product, three numbers are usually enough:</p>
<ol>
<li><strong>Did people come?</strong> Visits, store page views or repo views.</li>
<li><strong>Did they take it?</strong> Sign-ups, downloads, installs or stars.</li>
<li><strong>Is it still working?</strong> Failed deploys, a site that’s down, or a bad review.</li>
</ol>
<p>Write those three down for each product, with where each number lives today. If they all live in one or two places, you don’t need a new tool. If it’s five or more, you do.</p>

<h2>1. One tracker for all your sites</h2>
<p>If everything you make is a website, use one analytics tool that lists them together. <a href="/guides/plausible-alternatives/">Plausible and its alternatives</a> do this, and several <a href="/guides/open-source-web-analytics/">open-source ones</a> can be run on your own server.</p>
<p><strong>Good:</strong> one script, one page. <strong>Not so good:</strong> apps, stores and GitHub aren’t in it.</p>

<h2>2. A report you build yourself</h2>
<p>Google’s <strong>Data Studio</strong> (called Looker Studio until April 2026) is free and reads Google Analytics and Search Console directly. Add one page per product and a first page with one row for each.</p>
<p><strong>Good:</strong> free and flexible. <strong>Not so good:</strong> the App Store and GitHub need another connector or a spreadsheet, and you’re the one who fixes it.</p>

<h2>3. A dashboard made for several projects</h2>
<p><strong><a href="https://shorttags.com/indie-hackers">Shorttags</a></strong> is built for this. It connects to Stripe for revenue, and Cloudflare or Plausible for traffic. You send it anything else with one line of code. It also emails a daily summary and has a free plan.</p>
<p><strong><a href="https://github.com/notJust-dev/AppHQ">AppHQ</a></strong> does the same for mobile apps: social posts, downloads and revenue for each one. It’s open source, and you run it.</p>
<p><strong>Good:</strong> a number for every project on one screen. <strong>Not so good:</strong> you still have to notice what changed, and why.</p>

<h2>4. A feed instead of a dashboard</h2>
<p>With five products, most numbers on most days are normal. <strong>Kauzl</strong> (ours) starts from that. It reads each product’s sources, compares each day with a usual one, and posts only what happened: a busy day, a new release, stars, a failed deploy, a comment waiting for you.</p>
<p>It reads Google Analytics, Plausible, PostHog, Search Console, Bing, the App Store, the Chrome Web Store, GitHub, Vercel, Netlify, Cloudflare, Fly.io, and numbers from your own database. You can open it without an account, on a computer or a phone.</p>
<p><strong>Good:</strong> you read news, not charts. <strong>Not so good:</strong> no Stripe or Google Play, and you can’t host it yourself. It’s also new, and in early access.</p>

<h2>Side by side</h2>
<table>
<thead><tr><th></th><th>Websites</th><th>App Store</th><th>GitHub</th><th>Stripe</th><th>Setup</th></tr></thead>
<tbody>
<tr><td>Plausible</td><td>Yes</td><td>No</td><td>No</td><td>No</td><td>A script on each site</td></tr>
<tr><td>Data Studio</td><td>Yes</td><td>Through a connector</td><td>Through a connector</td><td>Through a connector</td><td>You build it</td></tr>
<tr><td>Shorttags</td><td>Cloudflare, Plausible</td><td>Not listed</td><td>Not listed</td><td>Yes</td><td>Connect, plus a line of code</td></tr>
<tr><td>AppHQ</td><td>Search Console only</td><td>Yes</td><td>No</td><td>RevenueCat instead</td><td>You run a server</td></tr>
<tr><td>Kauzl</td><td>Yes</td><td>Yes</td><td>Yes</td><td>No</td><td>Connect your accounts</td></tr>
</tbody>
</table>
<p>Taken from each product’s own page in December 2026. “Not listed” means we didn’t find it there.</p>

<h2>Whichever you pick, do these two things</h2>
<ul>
<li><strong>Tag your links.</strong> If you post about four products, untagged visits all look the same. The free <a href="/tools/utm-builder/">UTM builder</a> keeps names consistent.</li>
<li><strong>Compare with a usual week.</strong> Small products jump around. Twelve visits after eight isn’t growth. The <a href="/tools/did-it-work/">Did it work? checker</a> tells you if a change is bigger than normal.</li>
</ul>
`,
  faq: [
    ['What is the best dashboard for several side projects?', 'The best one depends on what you make. Shorttags suits projects paid through Stripe, AppHQ or Appfigures suit mobile apps, Plausible suits websites, and Kauzl suits a mix of sites, apps, extensions and repos.'],
    ['Can Google Analytics show several websites together?', 'Google Analytics keeps each property separate, so you switch between them. To see several on one page, add each property to a free Data Studio report or use a tool that reads them all.'],
    ['How many numbers should I track for a small product?', 'Three is usually enough: whether people came, whether they signed up or downloaded, and whether the product is still working. Add another only when you know what you would do differently because of it.'],
    ['Is there a free way to track several projects?', 'Data Studio is free, Shorttags has a free plan, and AppHQ and Umami are open source, so you can run them yourself.'],
  ],
};
