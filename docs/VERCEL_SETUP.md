# Deploying Pulse to a Vercel Website ($0/Month Hobby Plan)

This step-by-step guide walks through publishing the **Pulse** web dashboard and serverless API onto a live `https://*.vercel.app` website connected to Supabase Free.

---

## Step 1 — Set Up Your Free Supabase Backend

Before deploying to Vercel, create the database that Vercel's serverless routes will talk to:

1. Go to [https://supabase.com/dashboard](https://supabase.com/dashboard) and click **New Project** on the **Free Plan** ($0/month, no auto-upgrade).
2. Name the project `pulse`, choose a strong database password, pick the region closest to you, and click **Create new project**.
3. Once the project finishes provisioning, open **SQL Editor → New Query** in the left sidebar and run the three SQL files from `supabase/migrations/` in order:
   1. `supabase/migrations/20261207000001_core_schema.sql`
   2. `supabase/migrations/20261207000002_rls_and_realtime.sql`
   3. `supabase/migrations/20261207000003_ingestion_and_retention_functions.sql`
4. Open **Project Settings → API** and copy these three values for Step 4:
   - **Project URL** (`https://<project-ref>.supabase.co`)
   - **`anon` `public` key**
   - **`service_role` `secret` key** *(Keep private — never prefix with `NEXT_PUBLIC_`)*

---

## Step 2 — Push the Project to GitHub

1. Create a new **Private** repository named `pulse` at [https://github.com/new](https://github.com/new) (leave *"Initialize with a README"* unchecked).
2. Open PowerShell and run:

```powershell
Set-Location "C:\Users\satrudel\.gemini\antigravity\scratch\pulse"
git init
git add .
git commit -m "Initial Pulse cloud application"
git branch -M main
git remote add origin https://github.com/<YOUR_GITHUB_USERNAME>/pulse.git
git push -u origin main
```

---

## Step 3 — Import the Repository into Vercel Hobby

1. Sign in to [https://vercel.com](https://vercel.com) with your GitHub account (select the **Hobby — Free** plan).
2. From the Vercel dashboard, click **Add New… → Project**.
3. Find your `pulse` GitHub repository and click **Import**.
4. Configure the **Project Settings** exactly as follows:
   - **Framework Preset:** `Next.js`
   - **Root Directory:** Click **Edit** and select **`web`** *(critical — the Next.js app lives inside `pulse/web`)*
   - **Build and Output Settings:** Leave defaults (`next build`)

Do **not** click Deploy yet — expand **Environment Variables** first.

---

## Step 4 — Add Vercel Environment Variables

1. Generate a random 64-character hex string for `PULSE_TOKEN_PEPPER` in PowerShell:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

2. In Vercel's **Environment Variables** section, add each variable below (enabled for **Production**, **Preview**, and **Development**):

| Key | Value | Notes |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<project-ref>.supabase.co` | From Supabase **Project Settings → API** |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `<your-anon-public-key>` | From Supabase **Project Settings → API** |
| `SUPABASE_SERVICE_ROLE_KEY` | `<your-service-role-secret-key>` | **Server-only** — never use `NEXT_PUBLIC_` |
| `PULSE_TOKEN_PEPPER` | `<64-char-hex-from-step-1>` | **Server-only** — hardens SHA-256 token hashes |
| `NEXT_PUBLIC_APP_URL` | `https://<your-project-name>.vercel.app` | Update if Vercel assigns a different subdomain |
| `NEXT_TELEMETRY_DISABLED` | `1` | Disables Next.js build telemetry |

3. Click **Deploy** and wait ~45–60 seconds for Vercel to finish building.

---

## Step 5 — Connect Your Live Vercel URL to Supabase Auth

Once Vercel shows your live production URL (for example, `https://pulse-telemetry.vercel.app`):

1. If your assigned Vercel domain differs from what you typed in `NEXT_PUBLIC_APP_URL`, update `NEXT_PUBLIC_APP_URL` in **Vercel → Project → Settings → Environment Variables** and click **Redeploy**.
2. Open your **Supabase Dashboard → Authentication → URL Configuration**:
   - Set **Site URL** to:
     `https://<your-assigned-domain>.vercel.app`
   - Under **Redirect URLs**, click **Add URL** and add:
     `https://<your-assigned-domain>.vercel.app/auth/callback`
   - Click **Save**.

---

## Step 6 — Verify the Live Website

1. Visit `https://<your-assigned-domain>.vercel.app` in your browser — it will automatically redirect over HTTPS to `/login`.
2. Switch to **Create Account**, enter your email and password, check the cloud privacy acknowledgement box, and create your account.
3. Once inside `/dashboard`:
   - Confirm the top-right status pill displays **Realtime Subscribed**.
   - Click **Add Device** under **Paired Wear OS Devices** to verify a single-use 6-character pairing code generates cleanly.
4. Set `PULSE_API_BASE_URL=https://<your-assigned-domain>.vercel.app` in `wear-os/gradle.properties` before building the Pixel Watch APK so your watch connects directly to your live Vercel website.
