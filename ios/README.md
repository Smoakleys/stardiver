# Stardiver for iPhone

A small native app around the game in the repo root. Every build copies the current game in, so there is no second copy to maintain. No third-party code. iPhone only, portrait, iOS 16.4 and later.

What the app adds to the web game: haptics (`navigator.vibrate(ms)` or `SDNative.haptic('light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error')`), a second copy of the save that iOS will not clear, a screen that stays on during a run, and a Privacy row in the menu. Developer options (`dev.js`) are always off in it.

## Run it
With a Mac: open `Stardiver.xcodeproj` in Xcode 26 or later and press Run.
Without one: the "iOS app" workflow builds it, runs it in a simulator, checks it and leaves the App Store screenshots as an artifact.

## Send it to TestFlight without a Mac
Once, after joining the Apple Developer Program:
1. App Store Connect, Apps, +, New App: iOS, name "Stardiver: Planet Defense", bundle ID `com.smoakleys.stardiver` (register it first at developer.apple.com, Identifiers), any SKU.
2. App Store Connect, Users and Access, Integrations, App Store Connect API: make a team key with the Admin role and download the `.p8` (Apple lets you download it once).
3. GitHub repo, Settings, Secrets and variables, Actions. Secrets: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (the whole file's text). Variable: `APPLE_TEAM_ID`.

Then for each build: Actions, "Send to TestFlight", Run workflow. The bundle ID can't change after the first upload.

## Listing
Text and answers for App Store Connect: [store/listing.md](store/listing.md). Icon: `node tools/appstore/icon.js`. Screenshot preview: `node tools/appstore/shots.js`.
