# Kauzl on your iPhone

The iPhone app around Kauzl's phone page. You sign in with Google, and it shows your account on kauzl.com, on any network.

You need a Mac with Xcode 26 or newer, and Node.

## Put it on your phone

1. Open `ios/App/App.xcodeproj` in Xcode. The first time, it downloads Capacitor by itself.
2. Click **App** on the left, then **Signing & Capabilities**, and pick your team.
3. Plug in your iPhone, choose it at the top, and press Run.
4. Open the app and sign in with the Google account you use on kauzl.com.

The app also puts Kauzl in the iPhone's share menu (`ios/App/Share`): share a link to any post and it lands on your Timeline. It uses the app's sign-in, so open Kauzl once first.

To use the phone page with Kauzl on your own computer instead, run `npm run phone` and open the link it prints in Safari.

To try the app against a server on this Mac, launch a debug build with `-KauzlServer https://localhost`.

If you got this folder from GitHub, or changed anything in `www`, run `npm install` and `npm run sync` in this folder first.
