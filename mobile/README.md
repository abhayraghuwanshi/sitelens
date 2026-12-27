# Kauzl on your iPhone

The iPhone app around Kauzl's phone page. It reads from Kauzl on your own computer, over your Wi-Fi.

You need a Mac with Xcode 26 or newer, and Node.

## Put it on your phone

1. Open `ios/App/App.xcodeproj` in Xcode. The first time, it downloads Capacitor by itself.
2. Click **App** on the left, then **Signing & Capabilities**, and pick your team.
3. Plug in your iPhone, choose it at the top, and press Run.
4. In the Kauzl folder on your computer, run `npm run phone`.
5. Paste the link it prints into the app, and allow the local network when iPhone asks.

If you got this folder from GitHub, or changed anything in `www`, run `npm install` and `npm run sync` in this folder first.
