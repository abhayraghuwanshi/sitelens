# Hosting SiteLens Studio on Fly.io

The hosted version is invite-only and serves `https://kauzl.com`. The gateway, `server/hosted.mjs`, signs people in and gives each user their own copy of the app with its own data folder. The desktop app and `npm start` are unchanged.

## How it keeps users apart

- **Sign-in.** Users sign in with Google. The same consent connects their GA4, Search Console and BigQuery, so the app needs no second Google step. The email must be in `ALLOWED_EMAILS`. Removing someone from the list locks them out on their next request.
- **Sessions.** A random 256-bit ID goes in an `HttpOnly; Secure; SameSite=Lax` cookie, `__Host-sitelens`. The server stores only its SHA-256, in `/data/gateway.db`.
- **The iPhone app** opens `/login/google?app=<challenge>` in iPhone's sign-in sheet, since Google refuses sign-in inside an app's web view. The sheet returns a one-time code (2 minutes, one use), and `POST /login/app` swaps it for a normal session with a verifier only the app holds. Google needs no new redirect URI.
- **One folder per user.** Each user's app reads and writes only `/data/users/<id>/`. The user ID comes from the session, never from the request.
- **Sealed credentials.** Each user's `studio.json` holds their Google refresh token and API keys, and is sealed with AES-256-GCM. The key is derived from `MASTER_KEY` and the user ID. A copy of the volume without `MASTER_KEY` is unreadable.
- **No server keys for users.** A user's app only sees `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the environment. It never falls back to the server's Anthropic, OpenRouter, GitHub or other keys.
- **No internal fetches.** Every outgoing fetch is refused if the address is private, loopback, link-local or on Fly's internal network. This holds for redirects and DNS answers too.
- **Browser protections.** Requests must use our domain as the Host. Writes must come from our own Origin and also carry the app's `X-Studio` header. Every response gets HSTS, CSP, `X-Frame-Options: DENY` and `nosniff`. Sign-in is limited to 20 attempts per IP every 10 minutes.
- **Desktop-only routes are off.** MCP setup and desktop notifications don't run in hosted mode.
- **Assistants sign in.** Claude, ChatGPT and others connect to `/mcp` by signing in (`server/mcp-oauth.mjs`): nothing to register or set. To list Kauzl in ChatGPT, OpenAI checks the domain with a token it gives you: set it with `fly secrets set OPENAI_APPS_CHALLENGE=…` and Kauzl answers with it at `/.well-known/openai-apps-challenge`.

`test/hosted.test.js` checks all of this. That includes calling every GET route with fake secrets saved and checking that none of them comes back.

## One-time setup

1. **Google OAuth client.** In Google Cloud Console, go to APIs & Services → Credentials → Create OAuth client ID → *Web application*.
   - Authorized redirect URIs:
     - `https://kauzl.com/login/callback` (signing in to Studio)
     - `https://kauzl.com/auth/callback` (connecting GA4 and Search Console inside the app)
   - On the OAuth consent screen, set **Publishing status: In production**. Signing in to Studio needs no review. Connecting Google Analytics uses a sensitive scope (`analytics.readonly`): until Google verifies it, people see an "unverified app" warning and at most 100 accounts can ever connect. A service account key works without either.
   - Enable the Google Analytics Admin, Google Analytics Data, Search Console, BigQuery and Cloud Logging APIs on the project.

2. **Fly app and volume.**
   ```sh
   fly apps create sitelens-studio
   fly volumes create sitelens_data --region sin --size 3 --app sitelens-studio
   ```

3. **Secrets.** These are never kept in the repo or the image.
   ```sh
   fly secrets set --app sitelens-studio \
     MASTER_KEY="$(openssl rand -base64 32)" \
     GOOGLE_CLIENT_ID="…" \
     GOOGLE_CLIENT_SECRET="…" \
     ALLOWED_EMAILS="you@example.com,friend@example.com"
   ```
   **Save `MASTER_KEY` in your password manager.** Without it, every user's saved settings and tokens are gone for good. Fly can't show it back to you.

4. **Deploy:** `fly deploy`

5. **Domain.** Run `fly certs add kauzl.com`. Then in Cloudflare DNS for kauzl.com, add a `CNAME` record from `@` to `sitelens-studio.fly.dev` with **Proxy status: DNS only** (grey cloud), so Fly can issue the certificate. Check it with `fly certs check kauzl.com`. Other names in `STUDIO_OLD_HOSTS` (the old sitelens.kazekit.com, www.kauzl.com) send people to the same page on kauzl.com, and keep answering agents at `/mcp`.

## Optional: Connect Bing, Connect Vercel and Connect Supabase buttons

Users can paste a Bing API key, a Vercel token or a Supabase connection string without any of this. Registering these OAuth apps once swaps the paste box for a **Connect** button.

**Bing.** In [Bing Webmaster Tools](https://www.bing.com/webmasters), go to Settings → API Access → **OAuth Client**.
- Name: `SiteLens Studio`
- Redirect URI: `https://kauzl.com/auth/bing/callback`

Copy the client ID and secret, then run:
```sh
fly secrets set --app sitelens-studio BING_CLIENT_ID="…" BING_CLIENT_SECRET="…"
```

**Vercel.** Go to [Integrations Console](https://vercel.com/dashboard/integrations/console) → **Create**.
- Name `Kauzl`, URL slug `sitelens-studio`
- Redirect URL: `https://kauzl.com/auth/vercel/callback`
- Scopes: read-only **Integration Configuration**, **Deployments**, **Projects** and **Domains**
- A sign-in shows deploys only. Vercel has no scope for Web Analytics, so visits need a pasted token, and so do charges.
- Its tokens last an hour. Kauzl asks for a new one when it needs it, so people connect once.

Copy the client ID (`oac_…`) and secret, then run:
```sh
fly secrets set --app sitelens-studio VERCEL_CLIENT_ID="oac_…" VERCEL_CLIENT_SECRET="…" VERCEL_INTEGRATION_SLUG="sitelens-studio"
```

**Supabase.** In your organization's [OAuth Apps](https://supabase.com/dashboard/org/_/apps), press **Publish OAuth app**.
- Name `Kauzl`, website `https://kauzl.com`
- Redirect URL: `https://kauzl.com/auth/supabase/callback`
- Scopes, all **Read** and nothing with Write: **Analytics**, **Database**, **Organizations**, **Projects**. People who signed in before a change of scopes have to sign in again.

Copy the client ID and secret, then run:
```sh
fly secrets set --app sitelens-studio SUPABASE_CLIENT_ID="…" SUPABASE_CLIENT_SECRET="…"
```

**Netlify.** In [User settings → Applications](https://app.netlify.com/user/applications), under **OAuth**, press **New app**.
- Name `Kauzl`, redirect URI `https://kauzl.com/auth/netlify/callback`

Copy the client ID and secret, then run:
```sh
fly secrets set --app sitelens-studio NETLIFY_CLIENT_ID="…" NETLIFY_CLIENT_SECRET="…"
```
On Fly's website a pasted value can keep a line break from Netlify's page; Kauzl leaves it out.

**Cloudflare** (Web Analytics). In the dashboard, open **Manage account → OAuth clients** and press **Create client**.
- Name `Kauzl`, response type **Code**, grant types **Authorization Code** and **Refresh Token**, token authentication method **Client Secret POST**
- Redirect URL: `https://kauzl.com/auth/cloudflare/callback`, client URL `https://kauzl.com`
- Permission scopes, both **Read**: **Account Analytics** and **Account Settings**. `offline_access` keeps people signed in.

Copy the client ID and secret (it's shown once), then run:
```sh
fly secrets set --app sitelens-studio CLOUDFLARE_CLIENT_ID="…" CLOUDFLARE_CLIENT_SECRET="…"
```
A new client is private: only members of the Cloudflare account that made it can sign in. Making it public needs a logo (`https://kauzl.com/phone-icon.png`) and a DNS record that proves the domain is yours, and can't be undone.

## The public tour

`kauzl.com/tour/` (and the "Look inside" frame on the home page) is the design
prototype (`docs/redesign/prototype.html`) with its sample data: no app, no
account, nothing real. `npm run tour:build` regenerates `server/tour/` from the
prototype; rerun it and deploy whenever the prototype changes. The old live
demo is gone: `/demo?to=<screen>` redirects to `/tour/?to=<screen>`, and the
`DEMO_SITE` secret is no longer read (`fly secrets unset DEMO_SITE` to tidy up).

For traffic to show, kauzl.com's public pages carry a Google tag: a Tag
Manager container (`GTM-…`) or a GA4 ID (`G-…`), in `GOOGLE_TAG_ID` (fly.toml
`[env]`, for the home page) and in `tools/site.config.json` (for the tools and
guides, then `npm run tools:deploy`). It loads from `tools/assets/ga.js`, since
the CSP allows no inline scripts.
The Studio app itself is never tracked.

## Day to day

- **Invite someone.** Run `fly secrets set ALLOWED_EMAILS="…,new@example.com"`. Setting a secret restarts the app, which takes a few seconds.
- **Remove someone.** Take their email out of `ALLOWED_EMAILS`. Their data stays in `/data/users/<id>/` until you delete it.
- **Logs:** `fly logs`.
- **Backups.** Fly snapshots the volume daily and keeps 14 days (`fly volumes snapshots list`). Snapshots are useless without `MASTER_KEY`.
- **Stay on one machine.** SQLite lives on the volume, so never scale past one machine (`fly scale count 1`).
