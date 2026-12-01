# VaceUp adult mobile web wrapper

This is the regular web-to-Android build for the adult VaceUp academy. It
packages the existing Next.js static export in a native Capacitor WebView. The
screens and API behavior come from `frontend/`; this project does not create a
second React Native interface and does not include Kids Academy.

The static frontend keeps its production API base at `https://api.vaceup.ng`
and the Capacitor hostname is `vaceup.ng`, which matches the backend's existing
CORS origin. The mobile bundle opens directly on `/login/`, so the public web
landing page is not the first screen. After sign-in, portal navigation stays
inside the student, tutor, staff or administrator workspace.

## Local preparation

```powershell
cd mobile-capacitor
npm ci
npm run web:build
npm run cap:sync
```

Open `android/` in Android Studio or run the generated Gradle wrapper. The
release build creates:

- `android/app/build/outputs/apk/release/app-release.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

Set `VACEUP_KEYSTORE_PATH`, `VACEUP_KEYSTORE_PASSWORD`, `VACEUP_KEY_ALIAS` and
`VACEUP_KEY_PASSWORD`, then run `npm run android:release:signed` to create both
signed files. Keep the keystore and passwords out of GitHub and source control.
The launcher icon and splash assets are generated from `assets/icon.png`, which
is the adult VaceUp logo.

The current release uses Android version code 5 and version name 1.2.0. A
release-signed build cannot upgrade an APK signed with a different key; uninstall
the old debug build if Android reports a signature mismatch.
