# Stock & Simmer for Android

This Android app opens the production site as a Trusted Web Activity. It uses the same accounts and shared kitchens as the website. Open the shopping list while connected once to make it available offline on that browser profile.

## Build

Install JDK 17, Android SDK Platform 36, and Build Tools 36.0.0. Set `ANDROID_HOME` to the SDK directory or set `sdk.dir` in `local.properties`. Use the included Gradle wrapper from this directory.

```powershell
.\gradlew.bat assembleDebug
.\gradlew.bat assembleRelease
```

`assembleRelease` produces an unsigned APK under `app/build/outputs/apk/release/`. For distribution, align and sign that APK with the Stock & Simmer release key using the Android SDK tools. Keep the same key and increase `versionCode` for updates. Never commit signing credentials.

The website's Digital Asset Links file associates the application ID with the release certificate. Debug builds can open in a browser tab because they use a different certificate. Play App Signing uses a separate app-signing certificate that must be added to the website association before a Play release.
