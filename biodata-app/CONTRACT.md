# Marathi biodata app: contract between the app and its server

Working name: "Lagna Biodata" (लग्न बायोडाटा). Package `app.lagnabiodata`. Kotlin + Jetpack Compose, minSdk 24.

## Rules
- No login. Biodata, photos, PDFs and reels are made and kept on the phone. The server never receives them.
- The price is shown before the form starts.
- A free PDF (small watermark) always works, even offline.
- Phone number and address are left out of reels unless the person turns them on.
- A purchase belongs to one biodata: edits and re-downloads of it stay free.
- The server can change templates, prices, words and flags without an app update. The app ships with the same config bundled and falls back to it.

## Products (Google Play one-time, consumable)
| id | price | gives |
|---|---|---|
| `clean_pdf` | ₹49 | PDF without watermark |
| `pdf_reel` | ₹99 | clean PDF and an HD reel (1080x1920 MP4) |

Play's localized price wins over `priceInr` when billing is available.

## API (JSON)
`GET /health` -> `{ "ok": true }`

`GET /v1/config` -> with an ETag; `If-None-Match` gives 304
```
{ "version": 1, "minAppVersion": 1,
  "products": [{ "id": "clean_pdf", "priceInr": 49, "title": {"mr":"","en":""}, "includes": ["pdf"] },
               { "id": "pdf_reel", "priceInr": 99, "title": {"mr":"","en":""}, "includes": ["pdf","reel"] }],
  "templates": [{ "id": "paithani", "name": {"mr":"पैठणी","en":"Paithani"}, "layout": "bordered|editorial|photo",
                  "colors": {"paper":"#","ink":"#","accent":"#","accent2":"#"},
                  "motif": "paithani|warli|toran|none", "invocation": true, "reel": true }],
  "sections": [{ "id": "personal", "title": {"mr":"","en":""},
                 "fields": [{ "id": "fullName", "label": {"mr":"","en":""}, "type": "text|date|time|choice|multiline|phone",
                              "required": true, "private": false, "choices": [{"id":"","label":{"mr":"","en":""}}] }] }],
  "flags": { "reelEnabled": true } }
```
Every section and field is optional to fill except `fullName`. `private: true` fields are never in a reel by default.

`POST /v1/purchases/verify` `{ "productId", "purchaseToken", "biodataId" }` (biodataId is a random UUID made on the phone)
-> 200 `{ "valid": true, "productId", "biodataId", "includes": ["pdf"], "receipt": "<signed>" }`
-> 402 `{ "valid": false, "reason": "not_purchased|pending|cancelled" }`, 400 bad input, 409 token already used for another biodata, 503 Google unreachable (the app retries; it must never tell the person that payment failed).
Verifying the same token and biodata again returns the same answer.
The receipt is `base64url(payload).base64url(Ed25519 signature)`; the app checks it with a bundled public key, so an unlock works offline afterwards.
