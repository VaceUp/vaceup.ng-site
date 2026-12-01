# VaceUp adult mobile web wrapper

This is the regular web-to-Android build for the adult VaceUp academy. It
packages the existing Next.js static export in a native Capacitor WebView. The
screens and API behavior come from `frontend/`; this project does not create a
second React Native interface and does not include Kids Academy.

The static frontend keeps its production API base at `https://api.vaceup.ng`
and the Capacitor hostname is `vaceup.ng`, which matches the backend's existing
CORS origin. The mobile bundle redirects `/` to `/login/`, so the public web
landing page is not the first screen in the app.

## Local preparation

```powershell
cd mobile-capacitor
npm ci
npm run web:build
npm run cap:sync
```

Open `android/` in Android Studio or run the generated Gradle wrapper. The
release build creates:

- `android/app/build/outputs/apk/debug/app-debug.apk`
- `android/app/build/outputs/bundle/release/app-release.aab`

The APK is debug-signed for direct device installation. The AAB is an unsigned
release bundle until a production upload keystore is supplied; do not upload it
to Play Console until that signing step is configured. The launcher icon and
splash assets are generated from `assets/icon.png`, which is the adult VaceUp
logo.

The release uses Android version code 4 and version name 1.1.0 so it can be
uploaded after the earlier Expo-based package without colliding with its store
version.
