# FocusFlow — 24/7 Desktop & Android Task + Focus Manager

A local-first **Windows, macOS, and Android** productivity app built with **Electron + Capacitor + React + TypeScript + Tailwind + Embedded SQLite + Gemini AI**. Zero sign-up, zero sign-in, and no external database server required.

- **Download & Docs:** [https://site-ten-pearl-97.vercel.app](https://site-ten-pearl-97.vercel.app)

## Key Features
- **Three Task Lifecycles (Auto-Rollover at Midnight):**
  - **Day-Bound (Today Only):** Expires cleanly into *History & Missed* if unfinished by midnight.
  - **Carry-Over (Persistent):** Automatically rolls over to tomorrow with an age badge (`Carried 2d`) until completed.
  - **Daily & Recurring:** Spawns fresh every day / Mon–Fri / weekly with streak tracking.
- **Upgraded Focus Timer:** Pomodoro, Countdown, and Stopwatch modes with 1-click presets (`15m`, `25m`, `45m`, `60m`), task picker, **Zen Focus circular ring overlay**, subtle chime, and live **macOS Menu Bar** countdown.
- **Gemini AI Assistant:** Chat with **Gemini 2.5 Flash** to add, prioritize, complete, and time-block tasks directly in SQLite. API key is stored encrypted in your macOS Keychain.
- **Desktop ↔ Android Live Wi-Fi Sync:** Pair your Android phone with your Mac via QR code / 6-digit pairing code over local Wi-Fi WebSockets — no cloud account needed.
- **Two-Way Google Calendar Sync:** Optional OAuth 2.0 connection (encrypted tokens). Pull meetings into Today's Schedule, convert events to tasks, and push time blocks back to Google Calendar.
- **Light & Dark Theme + Date Switcher + End-of-Day Shutdown Review + 7-Day Local Focus Insights.**

## Running Locally

```bash
cd frontend
npm install

# Run macOS Desktop app (production bundle)
npm run desktop:prod

# Run macOS Desktop app (hot-reload dev mode)
npm run desktop

# Build installable Android APK (outputs android/app/build/outputs/apk/debug/app-debug.apk)
npm run android:apk

# Run unit tests
npm test
```

## Optional Integrations
1. **Gemini AI:** Get a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and paste it into **Settings → Gemini AI**.
2. **Google Calendar:** Enable Google Calendar API in Google Cloud Console, create a **Desktop app** OAuth Client ID, and enter it in **Settings → Google Calendar**.
3. **Android Phone Sync:** Install the APK on your Android phone, make sure Mac and phone are on the same Wi-Fi, open **Phone Sync** on both, and enter the Desktop Address & 6-digit pairing code.

## License & Code Signing

- Licensed under the [MIT License](./LICENSE).
- Windows installer code signing policy: [docs/CODE_SIGNING.md](./docs/CODE_SIGNING.md) (free open-source code signing by [SignPath.io](https://signpath.io/) / [SignPath Foundation](https://signpath.org/)).
- Deployment & Store submission runbook: [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md).
