# Pulse — Zero-Cost Cloud Heart Rate Telemetry

Pulse is a cloud-hosted heart rate monitoring system for **Google Pixel Watch (Wear OS)** paired with an authenticated **Next.js App Router** dashboard. It operates at **$0/month** exclusively on the **Vercel Hobby** and **Supabase Free** tiers — requiring no home server, no port forwarding, no VPN, and no continuously powered personal computer.

> **Cloud Privacy Disclosure:** Personal heart rate measurements collected by your Wear OS watch are transmitted encrypted over HTTPS to Vercel Hobby serverless API routes and stored privately in your Supabase PostgreSQL database under user-isolated Row Level Security (RLS). See [`docs/PRIVACY.md`](./docs/PRIVACY.md) for full details.

---

## Architecture Overview

1. **Wear OS Native App (`wear-os/`)** — Written in Kotlin with Jetpack Compose for Wear OS, Android Health Services (`MeasureClient` active/high-frequency foreground service + `PassiveListenerService` background mode), `EncryptedSharedPreferences` (AES-256-GCM), persistent on-watch SQLite buffering, and OkHttp HTTPS batch uploads (default every **5 seconds**).
2. **Vercel Serverless API (`web/app/api/`)** — Validates hashed `pls_dev_...` bearer credentials, enforces configurable daily free-tier request budgets with automatic adaptive backoff, bulk-inserts measurements into Supabase PostgreSQL, advances `latest_device_readings`, and automatically compacts raw rows older than **7 days** into 1-minute `aggregated_heart_rate_stats` buckets.
3. **Supabase PostgreSQL + Realtime + Auth (`supabase/migrations/`)** — Protects every table with Row Level Security (`auth.uid() = user_id`), stores device/integration tokens exclusively as SHA-256/HMAC hashes, and publishes **only** `latest_device_readings` to Supabase Realtime.
4. **Next.js Dashboard (`web/`)** — Built with React, TypeScript, Tailwind CSS, Recharts, and Lucide icons. Subscribes only to `latest_device_readings` and automatically suspends Realtime WebSocket channels when the browser tab is hidden or idle.

---

## Project Structure

```text
pulse/
  web/                  # Next.js App Router web dashboard & Vercel serverless API routes
    app/                # Authenticated routes (/login, /dashboard, /overlay/obs, /api/*)
    components/         # Minimalist clinical UI, Recharts graphs, pairing modal, settings
    hooks/              # Visibility-aware Supabase Realtime hook (latest_device_readings)
    lib/                # Supabase clients, HMAC/SHA-256 crypto, privacy logger, free-tier math
    public/             # Static assets
    tests/              # Vitest database, security/privacy, and free-tier test suites
  wear-os/              # Native Kotlin + Jetpack Compose Wear OS project (Pixel Watch)
  supabase/
    migrations/         # Ordered PostgreSQL schema, RLS, Realtime, and compaction SQL
  docs/
    DEPLOYMENT.md       # End-to-end Supabase, GitHub, Vercel Hobby, APK build & ADB guide
    PRIVACY.md          # Cloud data flow, RLS isolation, log redaction, and retention policy
    BAYMAX_INTEGRATION.md # Future Baymax companion API & authenticated OBS overlay guide
  README.md
  .env.example
  .gitignore
```

---

## Free-Tier Optimization Summary ($0/Month)

| Mechanism | Behavior |
| :--- | :--- |
| **On-Watch Batching** | High-rate sensor samples buffer in local SQLite and upload every **5s** by default (configurable `1s–300s`), plus a temporary **15-minute High-Frequency** mode (`1.5s`) that auto-reverts. |
| **Zero Config Polling** | Every `/api/ingest` response piggybacks `syncConfig` (`uploadIntervalMs`, `backoffLevel`, `quotaRemaining`, `suspendUntil`) — eliminating separate config polling endpoints. |
| **Single-Table Realtime** | Only `public.latest_device_readings` (1 row per device) is added to `supabase_realtime`. Bulk inserts into `heart_rate_measurements` consume zero Realtime messages. |
| **Inactive Tab Suspension** | `useLatestHeartRateRealtime` disconnects the Realtime channel whenever `document.visibilityState === "hidden"` or after 15 minutes of inactivity, resuming cleanly on focus. |
| **7-Day Raw Compaction** | Routine ingestion throttled to once every 6 hours rolls up raw rows older than 7 days (configurable) into 1-minute `aggregated_heart_rate_stats` (`min`, `max`, `avg`, `sample_count`) and deletes expired raw rows. |
| **CSV Archive Exports** | One-click exports for Raw Measurements, 1-Minute Aggregated Statistics, and Monitoring Sessions before raw data ages out. |
| **Adaptive Quota Backoff** | Scales upload interval to `15s` at 70% daily budget, `30s` at 85%, and returns `429` (`DAILY_LIMIT_SUSPENDED`) at 100% so the watch buffers locally until UTC midnight instead of incurring charges. |

---

## Local Verification & Development

```powershell
cd web
cp ../.env.example .env.local
# Populate NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, PULSE_TOKEN_PEPPER

npm.cmd install
npm.cmd test        # Run Vitest database, security, and free-tier test suites
npm.cmd run lint    # Run strict TypeScript check (tsc --noEmit)
npm.cmd run build   # Verify production Next.js build
npm.cmd run dev     # Start local dev server at http://localhost:3000
```

For full cloud deployment and Pixel Watch sideloading instructions, follow **[`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md)**.
