# PharmaConnect Android app

The app is the web project (`../web/src`) in an Android shell, plus what only a phone can do: push notifications, QR scanning, secure
sign-in storage, printing and opening bill links. Change a screen in `web/src` and both the website and the app get it.

Keep the folders side by side: `backend/`, `web/`, `mobile/`.

## Build it the first time

You need Node 22 or newer, JDK 21 and a current Android Studio with SDK 36. Works on Windows, Mac and Linux.

```
cd mobile
npm install
npm run android      # builds the screens, copies them into the Android project, opens Android Studio
```

Press Run in Android Studio. For an APK to share: Build > Generate App Bundles or APKs > Generate APKs.
After any later change, run `npm run sync` and build again.

## Set these before a release

1. **Your addresses.** The app uses `pharmaconnect.appslin.com`. If that changes, change all of them:
   - `mobile/src/environment.ts`: `apiUrl`
   - `backend/src/PharmaConnect.Api/appsettings.json`: `App:PublicUrl` (goes into every QR) and `Cors:Origins` (keep `https://localhost`, the app needs it)
   - `mobile/android/app/src/main/AndroidManifest.xml`: `android:host`

   Decide `App:PublicUrl` before printing bills. It can't be changed on paper.
2. **App ID.** `in.pharmaconnect.app` can't change after the first Play Store release. If you want another, change it in `capacitor.config.ts`,
   `android/app/build.gradle`, `strings.xml`, `web/src/app/core/connect.ts` and `assetlinks.json`, and move the two Java files to match.
3. **Push notifications.** Create a Firebase project, add an Android app with this app ID, and save `google-services.json` in `android/app/`.
   Put the service account JSON in the API's `Push:Fcm:ServiceAccountJson`. Without this file the app works, with no notifications.
4. **Signing.** Create the key once and back it up:
   ```
   cd android
   keytool -genkeypair -v -keystore pharmaconnect.jks -alias pharmaconnect -keyalg RSA -keysize 2048 -validity 10000
   ```
   Copy `keystore.properties.example` to `keystore.properties` and fill it in. Then run `gradlew bundleRelease` (Windows) or `./gradlew bundleRelease`
   and upload `app/build/outputs/bundle/release/app-release.aab`.
5. **Bill links open the app.** In Play Console > App signing, copy the SHA-256 fingerprint into `web/public/.well-known/assetlinks.json` and publish
   the website. Check that `https://<your web address>/.well-known/assetlinks.json` opens and shows that file.
6. **Each release:** `versionCode` must rise. GitHub builds do this by themselves; by hand, add `-PbuildNumber=2` and so on.

## QR on Marg bills

`GET /api/v1/erp/sync/bill-qr` with the agent's `X-Connector-Key` returns:

```json
{ "code": "ABCD2345", "url": "https://pharmaconnect.appslin.com/d/ABCD2345",
  "urlTemplate": "https://pharmaconnect.appslin.com/d/ABCD2345?p={partyCode}", "caption": "Scan to order, see bills and pay" }
```

Print a QR of `urlTemplate`, with `{partyCode}` replaced by the bill's party code (URL-encoded). At least 2 cm wide, error correction M,
and well away from the UPI QR. The code never changes for a distributor, so the agent can store it.

What the chemist sees: scan > distributor's page > Play Store > the app opens on that distributor > OTP > add store > connected.

The party code is only a hint, because anyone can photograph a bill. Bills are shared at once only if the Marg mobile number is the one the
owner proved by OTP. Otherwise the distributor approves it on the Bill QR page.

## Test on a phone

- Sign in, close the app fully, reopen: still signed in. Turn off internet, reopen: "No internet", not the sign-in page.
- Photo order, voice order, voice note, a call, UPI payment, print a bill, share a statement.
- Lock the phone and send a message from the web: a notification arrives and opens that chat.
- Back button: closes a dialog, then the menu, then goes back.
- Scan a bill with the phone camera, with the app installed and not installed. The Play Store step works only after the app is on a Play track.
