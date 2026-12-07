# Pulse — Cloud Privacy & Security Architecture

## Cloud Hosting & Health Data Disclosure

Because Pulse operates as a cloud-hosted application without a local home server:

1. **In Transit (Vercel Hobby):** Authenticated heart rate measurements recorded by your Wear OS watch are transmitted encrypted over **HTTPS (TLS 1.2/1.3)** to serverless API routes hosted on **Vercel**.
2. **At Rest (Supabase PostgreSQL):** Validated measurements, 1-minute aggregated statistics, monitoring sessions, and device metadata are stored within your private **Supabase PostgreSQL** project.

Do not share your account credentials or pairing codes with untrusted parties.

---

## Technical Privacy Safeguards

- **Mandatory Authentication:** Every dashboard page (`/dashboard`) and user API route (`/api/history`, `/api/export/csv`, `/api/preferences`, `/api/devices/*`) requires an authenticated Supabase user session enforced in both Next.js Middleware and Server Components. No health data is ever exposed publicly.
- **Row Level Security (RLS):** Every table in PostgreSQL (`user_profiles`, `user_preferences`, `registered_devices`, `device_pairing_codes`, `monitoring_sessions`, `heart_rate_measurements`, `latest_device_readings`, `aggregated_heart_rate_stats`) has Row Level Security enabled with strict `(select auth.uid()) = user_id` policies.
- **Hashed Credential Storage:** Device authentication tokens (`pls_dev_...`), single-use pairing codes, OBS overlay keys (`pls_obs_...`), and Baymax integration keys (`pls_bmx_...`) are **never** stored in plaintext. Only HMAC-SHA-256 hex digests (`token_hash`, `code_hash`) are persisted in PostgreSQL, and verification uses constant-time comparison (`timingSafeEqual`).
- **Service-Role Isolation:** `SUPABASE_SERVICE_ROLE_KEY` is used strictly on the server inside Vercel API routes (`lib/supabase/admin.ts` includes a runtime browser guard that throws immediately if imported client-side) and is never embedded in frontend bundles or the Wear OS APK.
- **HTTPS-Only Transport:** Next.js responses include `Strict-Transport-Security` (HSTS), and the Wear OS app enforces `<base-config cleartextTrafficPermitted="false" />` via `network_security_config.xml` plus explicit `https://` URL validation.
- **Zero Health Data or Credentials in Logs:** `web/lib/logger.ts` automatically strips and redacts `bpm`, `min_bpm`, `max_bpm`, `avg_bpm`, `measurements`, `readings`, `token`, `code`, and `Authorization: Bearer ...` strings. The Wear OS app emits zero log lines containing sensor values or tokens.
- **Disabled Telemetry & Analytics:** No third-party analytics, tracking pixels, or telemetry SDKs are included. `NEXT_TELEMETRY_DISABLED=1` disables Next.js build telemetry, and `robots` metadata blocks search engine indexing (`noindex, nofollow`).
- **7-Day Raw Data Retention & Export:** Raw heart rate samples are automatically compacted into 1-minute summary statistics after 7 days (configurable 1–30 days) and deleted from `heart_rate_measurements`. Full CSV exports are available at any time from the dashboard.
