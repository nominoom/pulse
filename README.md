# Personal Live Health Integration

A minimal, zero-cost ($0/month) personal live health statistics widget and companion system for **Google Pixel Watch + Google Pixel Phone**, hosted on **Vercel Hobby** and **Supabase Free**.

- **No visitor accounts or authentication** — public visitors see only the compact live widget.
- **Single-row storage (`< 1 KB`)** — stores only your latest explicitly approved public snapshot (`id = 1`), never historical medical logs, GPS data, Google account details, or device identifiers.
- **Immediate kill switch** — turning off Public Sharing (or any individual metric toggle) on your Pixel phone immediately clears that data from Supabase and removes it from the public endpoint.

---

## Repository Layout

```text
pulse/
  web/                  # Next.js website, reusable <LiveHealthWidget />, and /api/health/* routes
    app/
      api/health/
        update/route.ts # POST /api/health/update (Bearer PULSE_SYNC_SECRET required)
        latest/route.ts # GET  /api/health/latest (Public, Edge-cached, sanitized)
      page.tsx          # Minimal single-page host rendering <LiveHealthWidget />
    components/
      LiveHealthWidget.tsx # Drop-in reusable React widget component
    lib/                # Constant-time token auth, Zod validation, snapshot merge & staleness logic
    tests/              # Vitest security, kill-switch, and outdated-rejection tests
  android-companion/    # Native Kotlin Pixel phone app (Health Connect + WorkManager + Wear Data Layer)
  wear-os/              # Optional minimal Kotlin Pixel Watch app (Health Services -> Wear Data Layer)
  supabase/
    migrations/
      20261207000001_public_health_snapshot.sql
```

---

## Complete Setup & Verification Guide

### 1. Enabling Health Data Synchronization on Your Pixel Phone

Your Google Pixel Watch records sensor measurements through **Fitbit** on the watch and syncs them to the Fitbit app on your Pixel phone, which bridges into **Android Health Connect**:

1. Open the **Fitbit** app on your Google Pixel phone and confirm your Pixel Watch syncs normally when you pull down to refresh.
2. In the Fitbit app, tap **You → Settings → Health Connect** (or **Manage data and privacy → Health Connect**) and enable **Sync with Health Connect**.
3. Grant Fitbit permission to **write** Heart Rate, Resting Heart Rate, Steps, Calories, Sleep, Heart Rate Variability, and Oxygen Saturation into Health Connect.

---

### 2. Configuring Health Connect Permissions

1. On your Pixel phone (Android 14+ includes Health Connect built into system settings), open **Settings → Security & privacy → Privacy controls → Health Connect**.
2. Once you install **Pulse Companion** (Step 5 below), tap **Grant Health Connect Permissions** inside the app (or open **Health Connect → App permissions → Pulse Companion**).
3. Enable **Read** access for the metrics you want the app to inspect:
   - Heart rate *(start with Heart rate alone first)*
   - Resting heart rate, Steps, Total calories burned, Sleep, Heart rate variability, Oxygen saturation *(optional)*
4. Pulse Companion verifies whether Fitbit/Health Connect actually wrote real records for each metric and displays the detected source (for example, `72 bpm · Fitbit` or `Not exposed in Health Connect`). It **never** fabricates or zero-fills unavailable measurements.

---

### 3. Creating the Free Supabase Database

1. Open your Supabase Free project dashboard (`https://supabase.com/dashboard`).
2. Go to **SQL Editor → New Query**.
3. Paste and run [`supabase/migrations/20261207000001_public_health_snapshot.sql`](./supabase/migrations/20261207000001_public_health_snapshot.sql).
   - This creates `public.public_health_snapshot` constrained to a single row (`id = 1`), enables Row Level Security (revoking direct public table writes), and seeds `sharing_enabled = false`.
4. Under **Project Settings → API**, note your **Project URL** (`SUPABASE_URL`) and **`service_role` secret key** (`SUPABASE_SERVICE_ROLE_KEY`).

---

### 4. Configuring Vercel Environment Variables

1. Import this GitHub repository into **Vercel** (Hobby — Free plan).
2. Set **Root Directory** to **`web`** (`Framework Preset: Next.js`).
3. Add these three server-only **Environment Variables** (Production, Preview, and Development):

| Name | Value | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` | Your Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | `<your-service-role-key>` | Server-only DB access (never shipped to browsers) |
| `PULSE_SYNC_SECRET` | `<random-32+-char-secret>` | Bearer token required by `POST /api/health/update` |

Generate a strong `PULSE_SYNC_SECRET` locally with:

```powershell
node -e "console.log('pls_sync_' + require('crypto').randomBytes(24).toString('hex'))"
```

4. Click **Deploy**. Note your live HTTPS URL (for example, `https://your-site.vercel.app`).

---

### 5. Building and Installing the Android Companion APK

No Google Play account or publication is required:

1. Open **Android Studio** → **Open** → select the [`android-companion`](./android-companion) folder.
2. Wait for Gradle sync to finish.
3. On your Google Pixel phone, enable **Settings → About phone → tap Build number 7 times**, then enable **Settings → System → Developer options → USB debugging** (or **Wireless debugging**).
4. Connect your Pixel phone via USB and click **Run ▶** in Android Studio — or build a standalone installable APK via **Build → Build Bundle(s) / APK(s) → Build APK(s)** (`android-companion/app/build/outputs/apk/debug/app-debug.apk`) and copy/install it on your phone.

---

### 6. Connecting the Companion Application to Your Website

1. Open **Pulse Companion** on your Pixel phone.
2. Tap **Grant Health Connect Permissions** and allow **Heart rate** (and any optional metrics you want to verify).
3. Under **API Endpoint & Authentication**:
   - **Vercel Website URL:** `https://<your-deployed-domain>.vercel.app`
   - **PULSE_SYNC_SECRET Token:** Paste the exact `PULSE_SYNC_SECRET` you configured in Vercel.
4. Under **Approved Public Metrics**, keep **Heart Rate (BPM)** toggled **ON** (leave secondary metrics off initially until you confirm live heart rate appears).
5. Toggle **Public Sharing** **ON**.
   - This immediately uploads your verified heart rate to `POST /api/health/update` and schedules battery-efficient 15-minute `WorkManager` background syncs.

---

### 7. Standalone Direct Watch-to-Website App (`wear-os/` — No Health Connect & No Phone App Needed)

If you want to skip Health Connect and skip the phone app completely, [`wear-os`](./wear-os) runs **100% standalone on your Google Pixel Watch** and uploads your Heart Rate, Daily Steps, and Daily Calories directly over HTTPS (`POST /api/health/update`) via your watch's Wi-Fi / Bluetooth internet connection:

1. Open `wear-os/local.properties` (gitignored so your token stays private) and set your Vercel URL:
   ```properties
   PULSE_API_BASE_URL=https://<your-deployed-domain>.vercel.app
   PULSE_SYNC_SECRET=<your-pulse-sync-secret>
   ```
2. Open **Android Studio** → **Open** → select [`wear-os`](./wear-os).
3. Pair your Google Pixel Watch over Wi-Fi:
   - On the watch: **Settings → System → About → Versions → tap Build number 7 times**.
   - Open **Settings → Developer options → Wireless debugging**, turn it ON, and tap **Pair new device**.
   - In Android Studio: **Device Manager → Pair Devices Using Wi-Fi** and enter the watch's pairing code.
4. Click **Run ▶** in Android Studio to install **Pulse Watch** directly onto your Pixel Watch.
5. On the watch, tap **Active (~5s live)** (or **Background (Batched)**), grant sensor permission, and watch the status say **`Synced (HTTP 200)`**.
   - **Public Sharing** toggle on the watch acts as an immediate kill switch (wipes public data right away when toggled off).
   - *Note: Active mode targets ~5-second live website updates; Background mode uses Wear OS `PassiveMonitoringClient` batching alongside native Fitbit tracking and does not guarantee 5-second background updates.*

---

### 8. Verifying Actual Health Data Synchronization

1. **Verify Heart Rate First:**
   - Open the Fitbit app on your phone (or tap **Active (~5s target)** on the optional watch app), then tap **Sync Now** in **Pulse Companion**.
   - Confirm **Server Status** displays `Connected (HTTP 200)` and the Heart Rate row displays your real reading (for example, `74 bpm · Fitbit` or `74 bpm · Wear Data Layer`).
2. **Verify Public API Response:**
   - Visit `https://<your-deployed-domain>.vercel.app/api/health/latest` in any unauthenticated browser window.
   - Confirm JSON returns `sharingEnabled: true`, `status: "live"` (measured ≤ 90s ago) or `"delayed"` (background Health Connect sync), `measuredAt` (actual sensor timestamp), `syncedAt` (phone upload timestamp), and only `metrics.heartRate`.
3. **Verify Live Website Widget & Kill Switch:**
   - Open `https://<your-deployed-domain>.vercel.app` and verify the heart icon, BPM value, and timestamp update automatically without refreshing the page.
   - Toggle **Public Sharing** **OFF** in **Pulse Companion** and wait ~3–5 seconds: confirm the website automatically switches to `Sharing disabled` and `/api/health/latest` returns `metrics: null`.
   - Toggle **Public Sharing** back **ON** and enable any additional verified statistics (Resting HR, Steps, Calories, Sleep, HRV, or SpO2) one by one.

---

## Embedding `<LiveHealthWidget />` in Another React / Next.js Page

[`web/components/LiveHealthWidget.tsx`](./web/components/LiveHealthWidget.tsx) is self-contained and supports cross-origin polling:

```tsx
import { LiveHealthWidget } from "@/components/LiveHealthWidget";

export function FooterHealthBadge() {
  return <LiveHealthWidget endpoint="https://your-site.vercel.app/api/health/latest" />;
}
```
