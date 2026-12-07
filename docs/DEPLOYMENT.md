# Pulse — Complete Free-Tier Cloud Deployment Guide

This guide walks through deploying Pulse end-to-end using **Supabase Free**, **GitHub**, **Vercel Hobby**, and **Android Studio / ADB** at **$0.00/month** with no credit card required.

---

## 1. Create a Free Supabase Project

1. Sign in at [https://supabase.com/dashboard](https://supabase.com/dashboard).
2. Click **New Project** and select your organization on the **Free Plan ($0/month)** (Supabase Free never auto-upgrades to a paid plan).
3. Name the project `pulse`, generate a strong database password, choose the region closest to you, and click **Create new project**.
4. Once provisioned, open **Project Settings → API** and note:
   - **Project URL** (`https://<project-ref>.supabase.co`) → `NEXT_PUBLIC_SUPABASE_URL`
   - **Project API Keys → `anon` `public`** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **Project API Keys → `service_role` `secret`** → `SUPABASE_SERVICE_ROLE_KEY`
     > **Security Warning:** Never expose `SUPABASE_SERVICE_ROLE_KEY` in `NEXT_PUBLIC_*` variables, frontend code, or the Wear OS app. It goes **only** into Vercel server environment variables.

---

## 2. Apply Database Migrations

Open **SQL Editor → New Query** in the Supabase Dashboard and run the three migration files in numerical order:

1. `supabase/migrations/20261207000001_core_schema.sql` — Creates `user_profiles`, `user_preferences`, `registered_devices`, `device_pairing_codes`, `monitoring_sessions`, `heart_rate_measurements`, `latest_device_readings`, `aggregated_heart_rate_stats`, indexes, foreign keys, and automatic user-provisioning trigger.
2. `supabase/migrations/20261207000002_rls_and_realtime.sql` — Enables Row Level Security (`auth.uid() = user_id`) on every table and adds **only** `public.latest_device_readings` to the `supabase_realtime` publication.
3. `supabase/migrations/20261207000003_ingestion_and_retention_functions.sql` — Installs `public.compact_and_prune_user_measurements` (restricted to `service_role`) for automatic 7-day 1-minute compaction.

*(Alternative using Supabase CLI)*:
```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

---

## 3. Configure Supabase Authentication

1. In Supabase Dashboard, navigate to **Authentication → Providers → Email** and ensure **Enable Email provider** is turned **ON**.
   - For immediate personal sign-in without configuring external SMTP, you may optionally toggle **Confirm email** off during initial account creation, or use Supabase's built-in confirmation email to verify your personal account.
2. After deploying Vercel in Step 5, return to **Authentication → URL Configuration**:
   - Set **Site URL** to `https://<your-vercel-domain>.vercel.app`
   - Under **Redirect URLs**, add:
     `https://<your-vercel-domain>.vercel.app/auth/callback`

---

## 4. Create a GitHub Repository

From the `pulse/` project root:

```bash
git init
git add .
git commit -m "Initial Pulse cloud architecture (Vercel Hobby + Supabase Free)"
git branch -M main
git remote add origin https://github.com/<your-username>/pulse.git
git push -u origin main
```

Verify `.gitignore` prevented any `.env*` or `.apk` files from being staged.

---

## 5. Deploy to Vercel Hobby ($0/Month)

1. Sign in at [https://vercel.com](https://vercel.com) using a **Hobby (Free)** account (no credit card required; hard free limits ensure $0/month).
2. Click **Add New… → Project** and import your `pulse` GitHub repository.
3. Under **Framework Preset**, ensure **Next.js** is selected.
4. Set **Root Directory** to **`web`**.
5. Expand **Environment Variables** before clicking Deploy.

---

## 6. Configure Vercel Environment Variables

Add the following variables in Vercel (**Settings → Environment Variables** for Production, Preview, and Development):

| Variable | Value | Scope / Visibility |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` | Public (RLS-protected) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Your Supabase `anon` public key | Public (RLS-protected) |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase `service_role` secret key | **Server-Only** (Never `NEXT_PUBLIC_`) |
| `NEXT_PUBLIC_APP_URL` | `https://<your-project>.vercel.app` | Public |
| `PULSE_TOKEN_PEPPER` | 64 random hex chars (e.g., `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) | **Server-Only** |
| `NEXT_TELEMETRY_DISABLED` | `1` | Build / Server |

Click **Deploy**. Once live, update your Supabase **Site URL** and **Redirect URLs** (Step 3) with your deployed `https://...vercel.app` URL.

---

## 7. Build the Wear OS APK

1. Install **Android Studio** (Ladybug or newer) with **Android SDK Platform 34** and **JDK 17**.
2. Open the `pulse/wear-os` folder in Android Studio.
3. Open `wear-os/gradle.properties` and set your deployed Vercel HTTPS URL so it is pre-filled on the watch:
   ```properties
   PULSE_API_BASE_URL=https://<your-project>.vercel.app
   ```
4. Build the APK:
   - **Via Android Studio:** Select **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   - **Via Command Line:**
     ```bash
     cd wear-os
     ./gradlew assembleDebug -PPULSE_API_BASE_URL=https://<your-project>.vercel.app
     ```
5. Locate the generated APK at:
   `wear-os/app/build/outputs/apk/debug/app-debug.apk`

---

## 8. Sideload the APK onto Google Pixel Watch via ADB

1. On your Google Pixel Watch, go to **Settings → System → About → Versions** and tap **Build number** 7 times until *"You are now a developer"* appears.
2. Go back to **Settings → Developer options**:
   - Enable **ADB debugging**.
   - Tap **Wireless debugging** and turn it **ON** (ensure the watch is connected to Wi-Fi).
3. Tap **Pair new device** on the watch to display the **Wi-Fi pairing code** and `<IP>:<PAIR_PORT>`.
4. On your computer (with Android `platform-tools` installed), run:
   ```bash
   adb pair <WATCH_IP>:<PAIR_PORT>
   # Enter the 6-digit Wi-Fi ADB pairing code shown on the watch

   adb connect <WATCH_IP>:<CONNECT_PORT>
   # Use the IP & port shown on the main Wireless Debugging screen

   adb devices
   # Confirm your Pixel Watch is listed as `device`

   adb install -r wear-os/app/build/outputs/apk/debug/app-debug.apk
   ```
5. Turn **Wireless debugging** back **OFF** on your Pixel Watch after installation to conserve watch battery. From this point onward, your computer does **not** need to be running!

---

## 9. Pair the Watch with Your Deployed Cloud Dashboard

1. Open `https://<your-project>.vercel.app` in your browser and **Create Account / Sign In**.
2. In the **Paired Wear OS Devices** card, click **Add Device**, enter a label (e.g., `Google Pixel Watch`), and click **Generate Single-Use Pairing Code**.
3. A 6-character code (e.g., `K7P-9M2`) appears with a 10-minute expiration countdown.
4. Launch **Pulse** on your Google Pixel Watch and grant **Body Sensors** and **Notifications** permissions when prompted.
5. Verify the **Cloud URL** shows your `https://<your-project>.vercel.app` domain, tap **Enter Code**, enter the 6-character code, and tap **Pair Watch**.
6. The watch exchanges the single-use code over HTTPS for a unique device authentication token (`pls_dev_...`), saves it in `EncryptedSharedPreferences`, and transitions to the live monitoring screen.
7. Tap **Active** (continuous 5-second batched uploads) or **Passive** (background Health Services tracking). Within 5 seconds, your live BPM and waveform will stream into the web dashboard via Supabase Realtime!
