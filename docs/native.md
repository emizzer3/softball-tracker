# Native development builds

The iOS and Android shells package the React application with Capacitor 9.2. The temporary identifier is `uk.co.softballtracker.app`. Confirm ownership before registering either app or distributing test builds. Update both native projects and `capacitor.config.json` together if it changes. The generated icons and launch artwork are placeholders.

## Build the shared app

Use Node 24 or newer. From a clean checkout run the following commands.

```sh
npm ci
npm run native:sync
```

Run `npm run native:sync` again after changing web code or native plugins. It builds the web bundle with relative URLs and copies it into each native project. A regular `npm run build` restores the GitHub Pages web bundle. Keep generated web assets out of Git. Never include a server secret in the client.

## iOS

Use Xcode with an installed iOS SDK. Swift Package Manager uses the locally installed Capacitor package. The minimum deployment target is iOS 16. Use `npm run native:ios` to open the project. To compile without signing on a Mac with Xcode in Applications, run the following command.

```sh
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild \
  -project ios/App/App.xcodeproj -scheme App \
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

## Android

Use a JDK supporting Java 21 and Android SDK platform 37. Configure the local SDK location through Android Studio or ANDROID_HOME. The minimum API level is 26. Use `npm run native:android` to open the project. To compile a debug build, run the following commands.

```sh
cd android
./gradlew assembleDebug
```

## Before distribution

- Test the installed app in airplane mode from first launch, then stop and reopen during an inning. Verify scores, runners, substitutions and undo.
- Web and native storage are separate. Use a validated backup or verified team sync to transfer records. Keep the source copy until player and game counts and historical totals agree.
- Verify keyboard, safe areas, system back navigation, invitation links, backup sharing, privacy disclosures and update recovery on physical phones.
- Set up signing and release identities separately. Never store signing credentials in source control.
