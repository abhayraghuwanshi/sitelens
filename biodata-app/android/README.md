# Lagna Biodata: Android app

Makes a Marathi marriage biodata as a PDF or a short reel, on the phone, without a login.
The contract with the server is in `../CONTRACT.md`.

**State:** `:core` compiles and its 48 tests pass (run with Gradle 8.14.9, because the wrapper's Gradle 9.6.0 couldn't be downloaded there). `:app` was written without an Android SDK and has not been
compiled or run yet. Expect to fix some compile errors the first time.

## Build

`:core` needs only a JDK (17 or newer):

```
./gradlew :core:test
```

`:app` joins the build when an Android SDK is found (`sdk.dir` in `local.properties`, `ANDROID_HOME` or
`ANDROID_SDK_ROOT`; force it with `-PwithApp=true` or `false`). It also needs Google's Maven repository
(`maven.google.com`, served from `dl.google.com`).

```
sdkmanager "platform-tools" "platforms;android-37.2" "build-tools;36.0.0"
sdkmanager --licenses
./gradlew :core:test :app:assembleDebug
```

Versions: Gradle 9.6.0, Android Gradle plugin 9.5.3, Kotlin 2.5.0, compile SDK 37.2, target SDK 37, min SDK 24.
All library versions are in `gradle/libs.versions.toml`.

### Settings

In `gradle.properties`, or with `-P` on the command line:

| Name | What |
|---|---|
| `lagna.apiBaseUrl` | The server's https address. |
| `lagna.receiptPublicKey` | The server's public key: 32 bytes in base64url (43 characters), printed by its keygen script. |
| `lagna.supportEmail` | Shown in Settings. Empty hides it. |

Release builds stop with an error while the first two are missing. Debug builds work without them, but nothing can be bought.

For a signed release, put `storeFile`, `storePassword`, `keyAlias` and `keyPassword` in `keystore.properties`
(ignored by git), then run `./gradlew :app:bundleRelease`.

After changing `../server/config/config.json`, copy it to `app/src/main/assets/config.json`. `:core:test` checks that copy.

## Where things are

| To change | Go to |
|---|---|
| Colours, letters, corners, spacing | `app/.../ui/theme/Theme.kt` (and `window_background` in `res/values/themes.xml`) |
| Shared pieces: buttons, panels, page frame | `app/.../ui/Parts.kt`, `ui/FieldEditor.kt` |
| Screens | `app/.../ui/screens`; which leads where is in `ui/Root.kt` |
| What screens show and do | `app/.../vm/ViewModels.kt` |
| The app's words, Marathi and English | `core/.../Strings.kt` |
| Biodata designs, form fields, prices | the config; no code |
| A new page layout or border pattern | `core/.../Document.kt` (`LayoutSpec`), `app/.../render/PagePainter.kt`, `render/Motifs.kt` |
| The reel's scenes, length, what is left out | `core/.../Reel.kt` |
| The reel's look | `app/.../render/ReelPainter.kt` |
| Payments | `core/.../Purchases.kt` (rules), `app/.../billing` (Google Play) |
| App icon | `res/drawable/ic_launcher_foreground.xml` (placeholder) |

## How payments are finished

1. The purchase is written down on the phone before Google's payment sheet opens.
2. Once Google says it is paid, the server checks it.
3. The receipt is saved, then the purchase is consumed. Google refunds purchases left unfinished for 3 days.

Unfinished steps are tried again whenever the app opens, and for about 20 minutes after. Only a clear answer from the server
(402 with `cancelled` or `not_purchased`) counts as "not completed". No network, 429 and 5xx all show
"payment received, confirming" and are tried again.

## Play Console

1. Create the app with package `app.lagnabiodata`. The package can't be changed after the first upload.
2. Upload a build to internal testing. Products can only be made after a build with billing is uploaded.
3. Under one-time products, make `clean_pdf` (₹49) and `pdf_reel` (₹99) and activate them.
4. Give the server's service account permission to view orders, as its README describes.
5. Add license testers. Google's test cards include slow ones that approve or decline after a few minutes: use them to try the pending UPI path.
6. Data safety form: biodatas and photos stay on the phone. The server gets the purchase token and a random biodata id. Check the form's current wording before answering.
7. A privacy policy address is needed.

## Not done

- `:app` has not been compiled or run. Try these first on real phones: the PDF in WhatsApp and Adobe Reader, a long Marathi biodata over two pages, and the reel on a cheap Android 7 to 10 phone.
- No screen tests, and no crash or usage reporting.
- The look is a neutral placeholder, light only, with a placeholder icon.
- Someone who bought the ₹49 PDF pays the full ₹99 for the reel later. The contract has no upgrade price.
- No cropping: the photo is cut to fit, keeping the upper part.
- Biodatas can't be brought back after the app is removed or the phone is lost, and neither can their purchases.
- No reminder when a pending UPI payment completes while the app is closed. It is finished the next time the app opens.
- `minAppVersion` keeps an old app on its last usable config. There is no "please update" screen.
- The reel is silent.

## Licences

The font is Mukta by Ek Type, under the SIL Open Font License (`app/src/main/assets/fonts/MUKTA-OFL.txt`). The files in `res/font`
were made from the npm package `@fontsource/mukta` 6.0.0 by joining its Devanagari and Latin parts into one TTF per weight.
BouncyCastle (MIT-style licence) checks receipts.
