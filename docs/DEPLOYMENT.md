# FocusFlow Deployment Guide (Windows + Google Play Store)

This runbook explains what is already automated in the repository and the exact owner-side steps required to distribute **FocusFlow** on **Windows** and publish it on the **Google Play Store**.

---

## 1. Live URLs & Automated Pipeline

- **Landing Page & Legal Docs (`docs/site/`):** Live on Vercel:
  - Download Page: `https://site-ten-pearl-97.vercel.app`
  - Privacy Policy (for Play Console): `https://site-ten-pearl-97.vercel.app/privacy`
  - Data Deletion Policy (for Play Console): `https://site-ten-pearl-97.vercel.app/data-deletion`
- **Automated Release CI ([.github/workflows/release.yml](../.github/workflows/release.yml)):**
  Pushing any git tag matching `v*` (e.g. `v1.0.0`) or triggering **Actions → Build & Release FocusFlow** builds and attaches:
  - `FocusFlow-Setup.exe` & `FocusFlow-Setup-<version>.exe` (Windows 10/11 NSIS installer)
  - `FocusFlow-PlayStore.aab` (Google Play Android App Bundle, `io.github.abhi0049k.focusflow`)
  - `FocusFlow-Android.apk` (Direct sideload APK)
  - `FocusFlow-macOS.dmg` (macOS Apple Disk Image)

---

## 2. Windows Distribution (Landing Page + GitHub Releases)

### Do you need a landing page?
Yes — Windows users expect a clean product page with a single **Download for Windows (.exe)** button rather than navigating raw GitHub release asset lists. The static site in `docs/site/`:
1. Automatically detects the visitor's OS and highlights the Windows `.exe`, Android, or macOS download.
2. Fetches the latest release version and file sizes from the GitHub Releases API.
3. Links directly to `https://github.com/Abhi0049k/TodoApp/releases/latest/download/FocusFlow-Setup.exe`.

### Current Windows Setup (Live via CI)
- Single-instance lock (`app.requestSingleInstanceLock()`), 36px Windows `titleBarOverlay` clearance, single-click system tray restore, `Ctrl+K` shortcut label, and NSIS Desktop + Start Menu shortcuts are all configured.
- **SmartScreen note:** Unsigned `.exe` installers show *"Windows protected your PC"* until you attach an Authenticode certificate. Our download page includes clear instructions (*More info → Run anyway*) so users are not surprised.

### Optional Upgrades (Recommended Before Broad Public Launch)
1. **Remove Windows SmartScreen Warning (Code Signing):**
   - **Azure Trusted Signing** (~$9.99/month) or an OV/EV Code Signing Certificate (e.g. DigiCert, Sectigo, SSL.com).
   - Add the certificate secrets (`CSC_LINK`, `CSC_KEY_PASSWORD`) or Azure Trusted Signing step in `.github/workflows/release.yml` under `build-windows`.
2. **Microsoft Store / Winget (Optional):**
   - Register a Microsoft Partner Center account ($19 one-time individual fee) to publish an `.msix` / `.appx` or submit the GitHub Release `.exe` manifest to `microsoft/winget-pkgs` so users can install via `winget install FocusFlow`.

---

## 3. Android Google Play Store Submission (Step-by-Step)

Because Google Play Console requires your personal identity verification, $25 registration fee, and private upload signing key, follow these steps in order:

### Step 1: Register a Google Play Developer Account
1. Go to [play.google.com/console](https://play.google.com/console) and sign in with the Google account you want to own the app.
2. Pay the one-time **$25 USD** registration fee and complete Google's identity verification (takes 1–3 business days).

### Step 2: Generate Your Private Upload Keystore (Once)
Never lose or commit your upload keystore—Google Play rejects future app updates signed with a different key.

```bash
./scripts/generate-android-keystore.sh
```

This creates `~/.focusflow-keys/upload-keystore.jks` (2048-bit RSA PKCS12) and prints the `base64` command. Back up `upload-keystore.jks` and your passwords in a secure password manager.

### Step 3: Add Keystore Secrets to GitHub Actions
In your GitHub repository (**Settings → Secrets and variables → Actions → New repository secret**), add these 4 secrets so CI signs `FocusFlow-PlayStore.aab` automatically:

| Secret Name | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Output of `base64 -i ~/.focusflow-keys/upload-keystore.jks \| tr -d '\n'` |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password you entered |
| `ANDROID_KEY_ALIAS` | `focusflow-upload` (default from script) |
| `ANDROID_KEY_PASSWORD` | Key password you entered |

After adding these secrets, re-run **Build & Release FocusFlow** (or push tag `v1.0.1`) so `FocusFlow-PlayStore.aab` is signed with your upload key.

> You can also build a signed `.aab` locally (requires JDK 17 or 21) via `npm --prefix frontend run android:aab:release`.

### Step 4: Create the App in Google Play Console
1. Click **Create app**:
   - **App name:** `FocusFlow`
   - **Default language:** English (United States)
   - **App or game:** App
   - **Free or paid:** Free
2. Note the package ID configured in the codebase: `io.github.abhi0049k.focusflow`.

### Step 5: Complete App Content Declarations
Open **Policy and programs → App content** in Play Console:

1. **Privacy policy:** Paste `https://site-ten-pearl-97.vercel.app/privacy`
2. **Ads:** Select **No, my app does not contain ads**.
3. **App access:** Select **All functionality is available without special access** (FocusFlow requires no login; Gemini/Calendar are optional user-configured settings).
4. **Content rating:** Complete the IARC questionnaire (Productivity utility, no violence/mature content → Everyone / PEGI 3).
5. **Target audience:** Select **13–15, 16–17, 18 and over** (or **18 and over**) so you are not subject to Families Policy certification.
6. **Data safety:**
   - **Does your app collect or share any of the required user data types?**
     - If you ship without pre-configured Supabase keys in `.env`, select **No** (or declare optional user-initiated sync/AI processing as encrypted in transit and user-deletable).
     - **Delete account / data URL:** Paste `https://site-ten-pearl-97.vercel.app/data-deletion`.
7. **Permissions justification (if prompted):**
   - `CAMERA`: Scans QR pairing code displayed by FocusFlow Desktop for local Wi-Fi sync.
   - `RECORD_AUDIO`: Optional push-to-talk voice transcription via user's Gemini API key.
   - `ACCESS_NOTIFICATION_POLICY`: Toggles Do Not Disturb during active Focus Mode sessions.
   - `POST_NOTIFICATIONS`: Scheduled task reminders and lock-screen focus timer controls.

### Step 6: Store Listing Assets & Ready-to-Paste Copy
Under **Grow → Store presence → Main store listing**:

- **App icon:** 512 × 512 px PNG (resize `frontend/assets/app-icon.png` from 1024×1024 to 512×512).
- **Feature graphic:** 1024 × 500 px PNG/JPEG banner.
- **Phone screenshots:** Upload at least 2 (recommended 4–8) screenshots from your Android emulator or physical device showing Today View, Focus Mode, Calendar, and Phone Sync.

**Short description (80 chars max):**
> Local-first task & Pomodoro focus manager with midnight rollover & Desktop sync.

**Full description:**
> FocusFlow is a fast, local-first daily task manager and Pomodoro focus timer designed to keep today's priorities crisp without dragging stale chores forever.
>
> KEY FEATURES
> • Three Explicit Task Lifecycles:
>   - Today Only (Day-Bound): Automatically clears unfinished day-bound items into History & Missed at midnight.
>   - Carry-Over: Persistent priorities roll forward with an age badge (e.g. "Carried 2d") until finished.
>   - Daily & Recurring: Habits spawn automatically every day, weekdays, or weekly with streak tracking.
> • Distraction-Free Focus Mode: Full-screen focus ring, Pomodoro/Countdown/Stopwatch presets, lock-screen timer controls, and optional Do Not Disturb toggling.
> • Desktop ↔ Phone Live Sync: Pair directly with FocusFlow Desktop over local Wi-Fi via QR code—or use optional Supabase Cloud sync when away from Wi-Fi.
> • Optional Gemini AI & Google Calendar: Bring your own Gemini API key for voice/text task planning, or connect Google Calendar for two-way schedule blocking.
>
> PRIVACY FIRST
> No forced account creation, no ads, and no tracking SDKs. Your data stays on your device.

### Step 7: Upload `.aab` to Closed Testing → Production
1. Go to **Testing → Closed testing** (for personal developer accounts created after Nov 2023, Google requires **12 testers opted-in continuously for 14 days** before unlocking Production access; organization accounts with D-U-N-S verification can go straight to Production).
2. Create a release, upload the signed **`FocusFlow-PlayStore.aab`** from GitHub Release artifacts, add release notes, and submit for review.
3. Once Closed Testing requirements are met, click **Apply for production** and promote the release.

### Step 8: Link the Live Play Store URL on Your Landing Page
Once Google approves your Play Store listing:
1. Open `docs/site/app.js` and set:
   ```js
   const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=io.github.abhi0049k.focusflow';
   ```
2. Redeploy `docs/site/` to Vercel (`vercel deploy --prod --yes`).
