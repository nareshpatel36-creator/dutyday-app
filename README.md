# DutyDay — Class Timetable, Exam Supervision & To-Do App

Mobile-first PWA and Capacitor Android app for tracking day-wise lectures, exam supervision rosters, reminders, and to-do work.

## Get Your Android APK Automatically (No Android Studio Needed)

1. Create a new repository on GitHub (public or private).
2. Upload/push this entire folder (`faculty-timetable-pwa`) to the `main` (or `master`) branch.
3. Open your GitHub repository → **Actions** tab → click **Build Android APK** (it starts automatically on push, or you can click **Run workflow**).
4. Once the job turns green (~2–3 minutes), open the completed run and download **`dutyday-debug-apk`** under **Artifacts**.
5. Unzip it to get `app-debug.apk`, transfer it to your Android phone, and tap it to install (allow "Install unknown apps" when prompted).

## Local Build (Optional, if Node.js + Java 17 + Android SDK are installed)

```bash
npm install
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK will be generated at `android/app/build/outputs/apk/debug/app-debug.apk`.
