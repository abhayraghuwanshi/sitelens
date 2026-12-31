# Lagna Biodata server

Serves the app's config and checks Google Play purchases, as described in
`../CONTRACT.md`. Node 22, no dependencies. It never receives biodata, photos,
PDFs or reels.

## Run it locally

```sh
npm run keygen                 # prints a key pair; writes nothing to disk
export RECEIPT_PRIVATE_KEY=... # from keygen
FAKE_PLAY_VERIFIER=1 npm start # http://localhost:8080
npm test
```

With the fake verifier, the start of `purchaseToken` picks the answer:
`fake-ok-`, `fake-pending`, `fake-cancelled` or `fake-down`. Anything else is
`not_purchased`. The server refuses to start with it when `NODE_ENV=production`.

## Environment variables

| name | needed | meaning |
|---|---|---|
| `RECEIPT_PRIVATE_KEY` | yes | Ed25519 private key from `npm run keygen`. **Secret** |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | yes, unless fake | Service-account key file contents, plain or base64. **Secret** |
| `ANDROID_PACKAGE` | no | default `app.lagnabiodata` |
| `PORT` | no | default `8080` |
| `DATA_DIR` | no | folder for `purchases.sqlite`, default `data` (`/data` in Docker) |
| `RATE_LIMIT_PER_MINUTE` | no | per IP, default `120`. Indian mobile networks share IPs, so keep it generous |
| `CLIENT_IP_HEADER` | behind a proxy | header holding the caller's IP, e.g. `fly-client-ip`. Unset, everyone behind the proxy shares one limit. Set it only if the proxy overwrites the header |
| `FAKE_PLAY_VERIFIER` | no | `1` for local development only |

## Answers beyond the contract

- Errors other than 402 have the body `{ "error": "<code>" }`.
- 413 `body_too_large` (over 8 KB) and 429 `rate_limited`. The app should treat
  429 and any 5xx like 503: retry, and never say that the payment failed.
- `biodataId` must be a lowercase UUID, which is what `UUID.toString()` gives.
- The token is tied to its product too: asking for another product with the
  same token gives 402 `not_purchased`.

## Receipt

`base64url(payload).base64url(signature)`, both without padding. The Ed25519
signature covers the **decoded payload bytes**, not the base64 text. Payload:

```json
{"v":1,"productId":"clean_pdf","biodataId":"<uuid>","includes":["pdf"],"issuedAt":1798700000000}
```

`issuedAt` is in milliseconds. The app must also check that `biodataId` is the
one being unlocked. If the private key is lost or changed, old receipts stop
matching a new public key, so back it up; an app update must then carry both keys.

## Changing templates, prices or words

Edit `config/config.json`, raise `version`, run `npm test` and deploy. The server
checks the file at start-up and names each mistake. Copy the file into the
Android app's bundled fallback too. `priceInr` is only a display fallback; the
amount charged is set in Play Console.

## Deploying

1. In Play Console, create the in-app products `clean_pdf` and `pdf_reel`.
2. In Google Cloud, enable the Google Play Android Developer API and create a
   service account. Invite its email in Play Console under Users and permissions,
   with permission to view orders. New permissions can take a while to work.
3. Build the `Dockerfile`, mount a persistent volume at `/data` that the `node`
   user (uid 1000) can write to, and set the two secrets.
4. Run **one** instance: SQLite lives on that volume. Back it up, since it is
   what stops one purchase being used for two biodatas.
5. Put HTTPS in front and use `/health` for the health check.

## Not done

- Not tried against the real Google Play API; the tests use a stand-in for it.
- The server does not acknowledge or consume purchases. The app must consume each
  one after saving its receipt, because Google refunds purchases left
  unacknowledged for three days.
- Refunds after a successful check are not noticed; the receipt keeps working.
- Licence-tester purchases count as real ones.
- No deployment, monitoring or backups are set up.
